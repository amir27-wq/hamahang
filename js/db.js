(function () {
  const MR = (window.MR = window.MR || {});
  const U = MR.util;

  const LIVE_STALE = 20000;
  const TAB_ID = U.uid('tab');

  // ---------------- events ----------------
  const listeners = {};
  const events = (MR.events = {
    on: function (name, fn) { (listeners[name] = listeners[name] || []).push(fn); return fn; },
    off: function (name, fn) {
      if (!listeners[name]) return;
      listeners[name] = listeners[name].filter(function (f) { return f !== fn; });
    },
    emit: function (name, data) {
      (listeners[name] || []).slice().forEach(function (fn) {
        try { fn(data); } catch (e) { console.error('event handler error', name, e); }
      });
    }
  });

  // ---------------- cache (mirrors the old local DB shape) ----------------
  const state = {
    me: null,
    users: {},
    groups: {},
    tracks: {},
    playlists: {},
    messages: {},
    loadedGroups: {},
    dms: {},
    dmMessages: {},
    dmLoaded: {},
    reads: {},
    favs: [],
    unread: {},
    lives: {},
    presence: { users: {}, stages: {} },
    connected: false
  };

  function resetState() {
    state.me = null;
    state.users = {};
    state.groups = {};
    state.tracks = {};
    state.playlists = {};
    state.messages = {};
    state.loadedGroups = {};
    state.dms = {};
    state.dmMessages = {};
    state.dmLoaded = {};
    state.reads = {};
    state.favs = [];
    state.unread = {};
    state.lives = {};
    state.presence = { users: {}, stages: {} };
  }

  // ---------------- http helpers ----------------
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function isRetryableStatus(s) {
    return s === 502 || s === 503 || s === 504 || s === 521 || s === 522 || s === 524;
  }

  async function api(method, path, body, opts) {
    opts = opts || {};
    const methodU = String(method || 'GET').toUpperCase();
    const init = { method: methodU, credentials: 'same-origin', headers: {} };
    if (body !== undefined) {
      init.headers['content-type'] = 'application/json';
      init.body = JSON.stringify(body);
    }
    const maxAttempts = opts.attempts || 3;
    let lastErr = null;
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      let res = null;
      try {
        res = await fetch(path, init);
      } catch (e) {
        lastErr = new Error('ارتباط با سرور برقرار نشد. اتصال رو بررسی کن.');
        lastErr.status = 0;
        if (attempt < maxAttempts - 1) { await sleep(900 + attempt * 1400); continue; }
        throw lastErr;
      }
      let data = null;
      try { data = await res.json(); } catch (e) { data = null; }
      if (res.ok) return data || {};
      if (isRetryableStatus(res.status) && attempt < maxAttempts - 1) {
        // سرویس رایگان بعد از مدتی بی‌کاری می‌خوابد؛ اولین درخواست‌ها ممکن است تا بیدار شدن خطای موقت بدهند
        await sleep(1200 + attempt * 1600);
        continue;
      }
      const err = new Error((data && data.error) || 'درخواست به سرور ناموفق بود.');
      err.status = res.status;
      if (res.status === 401 && path.indexOf('/api/auth/') !== 0 && path !== '/api/me') {
        events.emit('session:expired');
      }
      throw err;
    }
    throw lastErr || new Error('درخواست به سرور ناموفق بود.');
  }

  async function uploadFile(file) {
    let lastErr = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      let res;
      try {
        res = await fetch('/api/upload', {
          method: 'POST',
          credentials: 'same-origin',
          headers: {
            'content-type': file.type || 'application/octet-stream',
            'x-file-name': encodeURIComponent(file.name || 'file')
          },
          body: file
        });
      } catch (e) {
        lastErr = new Error('ارتباط با سرور برقرار نشد. اتصال رو بررسی کن.');
        lastErr.status = 0;
        if (attempt === 0) { await sleep(900); continue; }
        throw lastErr;
      }
      let data = null;
      try { data = await res.json(); } catch (e) { data = null; }
      if (res.ok) return data || {};
      if (isRetryableStatus(res.status) && attempt === 0) { await sleep(1500); continue; }
      const err = new Error((data && data.error) || 'آپلود فایل ممکن نشد.');
      err.status = res.status;
      throw err;
    }
    throw lastErr || new Error('آپلود فایل ممکن نشد.');
  }

  // ---------------- bootstrap / bootstrap merge ----------------
  function applyBootstrap(b, opts) {
    opts = opts || {};
    if (!b) return;
    if (b.user) state.me = b.user;
    state.users = b.users || {};
    state.groups = b.groups || {};
    state.tracks = b.tracks || {};
    state.playlists = b.playlists || {};
    state.reads = b.reads || {};
    state.favs = Array.isArray(b.favs) ? b.favs : [];
    state.unread = b.unread || {};
    state.dms = {};
    (b.dms || []).forEach(function (d) { if (d && d.id) state.dms[d.id] = d; });
    state.lives = b.lives || {};
    if (!opts.keepMessages) {
      state.messages = {};
      state.loadedGroups = {};
      state.dmMessages = {};
      state.dmLoaded = {};
    }
    if (state.me) state.users[state.me.id] = state.me;
  }

  async function refreshBootstrap(keepMessages) {
    const b = await api('GET', '/api/bootstrap');
    applyBootstrap(b, { keepMessages: !!keepMessages });
    return b;
  }

  function init() {
    return api('GET', '/api/me').then(function (r) {
      state.me = r.user;
      return api('GET', '/api/bootstrap');
    }).then(function (b) {
      applyBootstrap(b);
      connectSocket();
    }).catch(function (e) {
      if (e && e.status === 401) { state.me = null; return; }
      throw e;
    });
  }

  // ---------------- auth ----------------
  function currentUserId() { return state.me ? state.me.id : null; }
  function currentUser() {
    if (!state.me) return null;
    return state.users[state.me.id] || state.me;
  }

  function setSession(userId) {
    if (userId) return;
    resetState();
    disconnectSocket();
    api('POST', '/api/auth/logout', {}).catch(function () { /* ignore */ });
  }

  async function login(username, password) {
    const r = await api('POST', '/api/auth/login', { username: username, password: password });
    state.me = r.user;
    applyBootstrap(r.bootstrap);
    connectSocket();
    return r.user;
  }

  async function register(data) {
    const r = await api('POST', '/api/auth/register', {
      username: data.username, displayName: data.displayName, password: data.password,
      avatarEmoji: data.avatarEmoji
    });
    state.me = r.user;
    applyBootstrap(r.bootstrap);
    connectSocket();
    return r.user;
  }

  async function changePassword(userId, currentPw, newPw) {
    if (String(newPw || '').length < 6) throw new Error('رمز عبور جدید باید حداقل ۶ نویسه باشد.');
    await api('POST', '/api/me/password', { current: String(currentPw || ''), next: String(newPw) });
    return true;
  }

  async function updateProfile(userId, patch) {
    const r = await api('PATCH', '/api/me', patch || {});
    if (r.user) {
      state.users[r.user.id] = r.user;
      if (state.me && state.me.id === r.user.id) state.me = r.user;
    }
    sendPresence();
    return r.user;
  }

  function getUser(id) { return (id && state.users && state.users[id]) || null; }
  function getGroup(id) { return (id && state.groups && state.groups[id]) || null; }
  function roleOf(group, userId) { return group && group.members && group.members[userId] ? group.members[userId].role : null; }
  function isAdmin(group, userId) { const r = roleOf(group, userId); return r === 'owner' || r === 'admin'; }
  function memberCount(group) { return group && group.members ? Object.keys(group.members).length : 0; }
  function getMembers(group) {
    if (!group) return [];
    const order = { owner: 0, admin: 1, member: 2 };
    return Object.keys(group.members).map(function (uid) {
      const u = state.users[uid];
      if (!u) return null;
      return { user: u, role: group.members[uid].role, joinedAt: group.members[uid].joinedAt || 0 };
    }).filter(Boolean).sort(function (a, b) {
      return (order[a.role] - order[b.role]) || a.user.displayName.localeCompare(b.user.displayName, 'fa');
    });
  }
  function userGroups(userId) {
    return Object.keys(state.groups).map(function (id) { return state.groups[id]; })
      .filter(function (g) { return !!roleOf(g, userId); })
      .sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0); });
  }
  function publicGroups(userId) {
    return Object.keys(state.groups).map(function (id) { return state.groups[id]; })
      .filter(function (g) { return g.visibility === 'public' && !roleOf(g, userId); })
      .sort(function (a, b) { return memberCount(b) - memberCount(a); });
  }
  function findGroupByInvite(code) {
    const c = String(code || '').trim().toUpperCase();
    if (!c) return null;
    return Object.keys(state.groups).map(function (id) { return state.groups[id]; })
      .find(function (g) { return String(g.inviteCode || '').toUpperCase() === c; }) || null;
  }

  // ---------------- group loading ----------------
  function mergeMessagesMap(map) {
    if (!map) return;
    Object.keys(map).forEach(function (cid) { state.messages[cid] = map[cid] || []; });
  }

  async function ensureGroup(groupId) {
    if (!groupId) return null;
    if (state.loadedGroups[groupId] && state.groups[groupId]) return state.groups[groupId];
    const r = await api('GET', '/api/groups/' + encodeURIComponent(groupId) + '/data');
    if (r.group) state.groups[r.group.id] = r.group;
    if (r.tracks) state.tracks[groupId] = r.tracks;
    if (r.playlists) state.playlists[groupId] = r.playlists;
    mergeMessagesMap(r.messages);
    state.loadedGroups[groupId] = true;
    return state.groups[groupId];
  }

  // ---------------- groups ----------------
  async function createGroup(ownerId, data) {
    const r = await api('POST', '/api/groups', {
      id: U.uid('g'), name: data.name, icon: data.icon, color: data.color,
      description: data.description, visibility: data.visibility
    });
    if (r.bootstrap) applyBootstrap(r.bootstrap, { keepMessages: true });
    if (r.group) state.groups[r.group.id] = r.group;
    if (r.messages) mergeMessagesMap(r.messages);
    if (r.group) {
      state.tracks[r.group.id] = r.tracks || [];
      state.loadedGroups[r.group.id] = true;
    }
    return r.group;
  }

  async function updateGroup(groupId, actorId, patch) {
    const r = await api('PATCH', '/api/groups/' + encodeURIComponent(groupId), patch || {});
    if (r.group) state.groups[r.group.id] = r.group;
    return state.groups[groupId];
  }

  async function joinGroup(groupId, userId) {
    const r = await api('POST', '/api/groups/' + encodeURIComponent(groupId) + '/join', {});
    if (r.group) state.groups[r.group.id] = r.group;
    if (r.tracks) state.tracks[r.group.id] = r.tracks;
    if (r.playlists) state.playlists[r.group.id] = r.playlists;
    if (r.messages) { mergeMessagesMap(r.messages); state.loadedGroups[r.group.id] = true; }
    return r.group;
  }

  async function joinByInvite(code, userId) {
    const r = await api('POST', '/api/groups/join', { code: String(code || '').trim() });
    if (r.group) state.groups[r.group.id] = r.group;
    if (r.tracks) state.tracks[r.group.id] = r.tracks;
    if (r.playlists) state.playlists[r.group.id] = r.playlists;
    if (r.messages) { mergeMessagesMap(r.messages); state.loadedGroups[r.group.id] = true; }
    return { group: r.group, already: !!r.already };
  }

  async function regenerateInvite(groupId, actorId) {
    const r = await api('POST', '/api/groups/' + encodeURIComponent(groupId) + '/invite/regenerate', {});
    if (r.group) state.groups[r.group.id] = r.group;
    return r.code;
  }

  async function leaveGroup(groupId, userId) {
    await api('POST', '/api/groups/' + encodeURIComponent(groupId) + '/leave', {});
    delete state.groups[groupId];
  }

  async function deleteGroup(groupId, actorId) {
    await api('DELETE', '/api/groups/' + encodeURIComponent(groupId));
    delete state.groups[groupId];
    delete state.tracks[groupId];
    delete state.playlists[groupId];
  }

  async function setMemberRole(groupId, actorId, targetId, role) {
    const r = await api('POST', '/api/groups/' + encodeURIComponent(groupId) + '/members/' + encodeURIComponent(targetId) + '/role', { role: role });
    if (r.group) state.groups[r.group.id] = r.group;
  }

  async function kickMember(groupId, actorId, targetId) {
    const r = await api('DELETE', '/api/groups/' + encodeURIComponent(groupId) + '/members/' + encodeURIComponent(targetId));
    if (r.group) state.groups[r.group.id] = r.group;
  }

  async function transferOwnership(groupId, actorId, targetId) {
    const r = await api('POST', '/api/groups/' + encodeURIComponent(groupId) + '/members/' + encodeURIComponent(targetId) + '/owner', {});
    if (r.group) state.groups[r.group.id] = r.group;
    return r.group;
  }

  async function createChannel(groupId, actorId, data) {
    const r = await api('POST', '/api/groups/' + encodeURIComponent(groupId) + '/channels', {
      id: U.uid('ch'), name: data.name, type: data.type, topic: data.topic
    });
    if (r.group) state.groups[r.group.id] = r.group;
    if (r.messages) mergeMessagesMap(r.messages);
    return r.channel;
  }

  async function updateChannel(groupId, channelId, actorId, patch) {
    const r = await api('PATCH', '/api/groups/' + encodeURIComponent(groupId) + '/channels/' + encodeURIComponent(channelId), patch || {});
    if (r.group) state.groups[r.group.id] = r.group;
    return r.channel;
  }

  async function deleteChannel(groupId, channelId, actorId) {
    const r = await api('DELETE', '/api/groups/' + encodeURIComponent(groupId) + '/channels/' + encodeURIComponent(channelId));
    if (r.group) state.groups[r.group.id] = r.group;
    delete state.messages[channelId];
  }

  // ---------------- messages ----------------
  function getMessages(channelId) { return state.messages[channelId] || []; }
  function getMessage(channelId, msgId) {
    return getMessages(channelId).find(function (m) { return m.id === msgId; }) || null;
  }

  function upsertMessage(m) {
    if (!m || !m.channelId) return;
    const list = state.messages[m.channelId] = state.messages[m.channelId] || [];
    const i = list.findIndex(function (x) { return x.id === m.id; });
    if (i === -1) list.push(m); else list[i] = m;
    if (MR.gaming && MR.gaming.on && list.length > 160) list.splice(0, list.length - 140);
  }

  // در حالت گیمینگ حافظهٔ پیام‌های قدیمی آزاد می‌شود
  function trimForGaming() {
    Object.keys(state.messages).forEach(function (cid) {
      const list = state.messages[cid];
      if (list && list.length > 120) state.messages[cid] = list.slice(-120);
    });
  }

  function removeMessage(channelId, msgId) {
    const list = state.messages[channelId];
    if (!list) return;
    const i = list.findIndex(function (x) { return x.id === msgId; });
    if (i !== -1) list.splice(i, 1);
  }

  async function sendMessage(channelId, groupId, authorId, data) {
    data = data || {};
    const content = String(data.content || '').trim();
    if (!content && !data.attachment) throw new Error('پیام خالی است.');
    if (content.length > 2000) throw new Error('پیام خیلی طولانی است (حداکثر ۲۰۰۰ نویسه).');
    const r = await api('POST', '/api/channels/' + encodeURIComponent(channelId) + '/messages', {
      id: U.uid('m'), content: content, replyTo: data.replyTo || null, attachment: data.attachment || null
    });
    upsertMessage(r.message);
    events.emit('db:remote', { scope: 'messages', groupId: groupId, channelId: channelId, message: r.message, kind: 'new' });
    return r.message;
  }

  async function editMessage(channelId, msgId, actorId, content) {
    content = String(content || '').trim();
    if (!content) throw new Error('متن پیام نمی‌تواند خالی باشد.');
    const r = await api('PATCH', '/api/channels/' + encodeURIComponent(channelId) + '/messages/' + encodeURIComponent(msgId), { content: content });
    upsertMessage(r.message);
    if (r.message) events.emit('db:remote', { scope: 'messages', groupId: r.message.groupId, channelId: channelId, message: r.message, kind: 'update' });
    return r.message;
  }

  async function deleteMessage(channelId, msgId, actorId) {
    const m = getMessage(channelId, msgId);
    await api('DELETE', '/api/channels/' + encodeURIComponent(channelId) + '/messages/' + encodeURIComponent(msgId));
    removeMessage(channelId, msgId);
    events.emit('db:remote', { scope: 'messages', groupId: m ? m.groupId : null, channelId: channelId, messageId: msgId, kind: 'delete' });
  }

  async function toggleReaction(channelId, msgId, userId, emoji) {
    const cur = getMessage(channelId, msgId);
    const list = cur && cur.reactions && cur.reactions[emoji] ? cur.reactions[emoji] : [];
    const active = list.indexOf(userId) === -1;
    const r = await api('POST', '/api/channels/' + encodeURIComponent(channelId) + '/messages/' + encodeURIComponent(msgId) + '/reactions', { emoji: emoji, active: active });
    upsertMessage(r.message);
    if (r.message) events.emit('db:remote', { scope: 'messages', groupId: r.message.groupId, channelId: channelId, message: r.message, kind: 'update' });
    return r.message;
  }

  async function togglePin(channelId, msgId, actorId) {
    const cur = getMessage(channelId, msgId);
    const desired = !(cur && cur.pinned);
    const r = await api('POST', '/api/channels/' + encodeURIComponent(channelId) + '/messages/' + encodeURIComponent(msgId) + '/pin', { pinned: desired });
    const m = getMessage(channelId, msgId);
    if (m) { m.pinned = !!r.pinned; if (!r.pinned) delete m.pinned; }
    events.emit('db:remote', { scope: 'messages', groupId: m ? m.groupId : null, channelId: channelId, message: m, kind: 'update' });
    return !!r.pinned;
  }

  // ---------------- direct messages (پیام مستقیم) ----------------
  function getDms() {
    return Object.keys(state.dms).map(function (id) { return state.dms[id]; })
      .filter(Boolean)
      .sort(function (a, b) {
        const ta = Math.max(a.updatedAt || 0, a.lastMessage ? a.lastMessage.createdAt || 0 : 0);
        const tb = Math.max(b.updatedAt || 0, b.lastMessage ? b.lastMessage.createdAt || 0 : 0);
        return tb - ta;
      });
  }
  function getDm(id) { return (id && state.dms[id]) || null; }
  function dmUnreadTotal() {
    let n = 0;
    Object.keys(state.dms).forEach(function (id) { n += (state.dms[id] && state.dms[id].unread) || 0; });
    return n;
  }
  function searchUsers(query) {
    const me = currentUserId();
    let q = String(query || '').trim().toLowerCase();
    if (q.charAt(0) === '@' || q.charAt(0) === '#') q = q.slice(1);
    const list = Object.keys(state.users).map(function (id) { return state.users[id]; }).filter(function (u) {
      return u && u.id !== me;
    });
    const matched = q ? list.filter(function (u) {
      return String(u.username || '').toLowerCase().indexOf(q) !== -1 ||
        String(u.displayName || '').toLowerCase().indexOf(q) !== -1 ||
        String(u.id || '').toLowerCase().indexOf(q) !== -1;
    }) : list;
    return matched.sort(function (a, b) {
      const an = String(a.displayName || a.username || ''), bn = String(b.displayName || b.username || '');
      return an.localeCompare(bn, 'fa');
    }).slice(0, 30);
  }
  async function searchUsersRemote(query) {
    const r = await api('GET', '/api/users/search?q=' + encodeURIComponent(String(query || '')));
    const list = (r.users || []).filter(function (u) { return u && u.id && u.id !== currentUserId(); });
    list.forEach(function (u) { state.users[u.id] = u; });
    return list;
  }
  function upsertDmMessage(m) {
    if (!m || !m.channelId) return;
    const list = state.dmMessages[m.channelId] = state.dmMessages[m.channelId] || [];
    const i = list.findIndex(function (x) { return x.id === m.id; });
    if (i === -1) list.push(m); else list[i] = m;
  }
  function removeDmMessage(dmId, msgId) {
    const list = state.dmMessages[dmId];
    if (!list) return;
    const i = list.findIndex(function (x) { return x.id === msgId; });
    if (i !== -1) list.splice(i, 1);
  }
  function isDmLoaded(dmId) { return !!state.dmLoaded[dmId]; }
  function getDmMessages(dmId) { return state.dmMessages[dmId] || []; }
  function getDmMessage(dmId, msgId) {
    return getDmMessages(dmId).find(function (m) { return m.id === msgId; }) || null;
  }
  async function refreshDms() {
    const r = await api('GET', '/api/dms');
    state.dms = {};
    (r.dms || []).forEach(function (d) { if (d && d.id) state.dms[d.id] = d; });
    events.emit('db:remote', { scope: 'dm-list' });
    return getDms();
  }
  async function openDm(otherId) {
    const r = await api('POST', '/api/dms', { userId: otherId });
    if (r.dm) state.dms[r.dm.id] = r.dm;
    if (r.dm && r.messages) {
      state.dmMessages[r.dm.id] = r.messages;
      state.dmLoaded[r.dm.id] = true;
    }
    return r.dm;
  }
  async function ensureDm(dmId) {
    if (!dmId) return null;
    if (state.dmLoaded[dmId]) return state.dms[dmId] || null;
    const r = await api('GET', '/api/dms/' + encodeURIComponent(dmId) + '/messages');
    if (r.dm) state.dms[r.dm.id] = r.dm;
    state.dmMessages[dmId] = r.messages || [];
    state.dmLoaded[dmId] = true;
    return state.dms[dmId] || r.dm || null;
  }
  function touchDmMeta(dmId, message, mine) {
    const dm = state.dms[dmId];
    if (!dm) return;
    if (message) {
      dm.lastMessage = { id: message.id, authorId: message.authorId, content: message.content, createdAt: message.createdAt };
      if (message.attachment) dm.lastMessage.attachment = { name: message.attachment.name || 'file', type: message.attachment.type || '' };
    }
    dm.updatedAt = Date.now();
    if (mine === false) dm.unread = (dm.unread || 0) + 1;
  }
  async function dmSend(dmId, data) {
    data = data || {};
    const content = String(data.content || '').trim();
    if (!content && !data.attachment) throw new Error('پیام خالی است.');
    if (content.length > 2000) throw new Error('پیام خیلی طولانی است (حداکثر ۲۰۰۰ نویسه).');
    const r = await api('POST', '/api/dms/' + encodeURIComponent(dmId) + '/messages', {
      id: U.uid('m'), content: content, replyTo: data.replyTo || null, attachment: data.attachment || null
    });
    if (r.message) {
      upsertDmMessage(r.message);
      touchDmMeta(dmId, r.message, true);
    }
    return r.message;
  }
  async function dmEdit(dmId, msgId, content) {
    content = String(content || '').trim();
    if (!content) throw new Error('متن پیام نمی‌تواند خالی باشد.');
    const r = await api('PATCH', '/api/dms/' + encodeURIComponent(dmId) + '/messages/' + encodeURIComponent(msgId), { content: content });
    if (r.message) upsertDmMessage(r.message);
    return r.message;
  }
  async function dmDelete(dmId, msgId) {
    await api('DELETE', '/api/dms/' + encodeURIComponent(dmId) + '/messages/' + encodeURIComponent(msgId));
    removeDmMessage(dmId, msgId);
  }
  async function dmToggleReaction(dmId, msgId, userId, emoji) {
    const cur = getDmMessage(dmId, msgId);
    const list = cur && cur.reactions && cur.reactions[emoji] ? cur.reactions[emoji] : [];
    const active = list.indexOf(userId) === -1;
    const r = await api('POST', '/api/dms/' + encodeURIComponent(dmId) + '/messages/' + encodeURIComponent(msgId) + '/reactions', { emoji: emoji, active: active });
    if (r.message) upsertDmMessage(r.message);
    return r.message;
  }
  function dmMarkRead(dmId) {
    if (!dmId) return;
    const dm = state.dms[dmId];
    if (dm) dm.unread = 0;
    api('POST', '/api/dms/' + encodeURIComponent(dmId) + '/read', {}).catch(function () { /* ignore */ });
  }

  // ---------------- tracks ----------------
  function getTracks(groupId) { return state.tracks[groupId] || []; }

  async function addTrack(groupId, userId, data) {
    const r = await api('POST', '/api/groups/' + encodeURIComponent(groupId) + '/tracks', {
      id: U.uid('t'), title: data.title, artist: data.artist, url: data.url || '',
      blobKey: data.blobKey || '', fileName: data.fileName || '', duration: data.duration || 0,
      cover: typeof data.cover === 'number' ? data.cover : undefined, emoji: data.emoji || '🎵'
    });
    state.tracks[groupId] = r.tracks || [];
    events.emit('db:remote', { scope: 'tracks', groupId: groupId });
    return r.track;
  }

  async function updateTrack(groupId, trackId, actorId, patch) {
    const r = await api('PATCH', '/api/groups/' + encodeURIComponent(groupId) + '/tracks/' + encodeURIComponent(trackId), patch || {});
    state.tracks[groupId] = r.tracks || [];
    events.emit('db:remote', { scope: 'tracks', groupId: groupId });
    return r.track;
  }

  async function deleteTrack(groupId, trackId, actorId) {
    const r = await api('DELETE', '/api/groups/' + encodeURIComponent(groupId) + '/tracks/' + encodeURIComponent(trackId));
    state.tracks[groupId] = r.tracks || [];
    events.emit('db:remote', { scope: 'tracks', groupId: groupId });
  }

  function canEditTrack(group, track, userId) {
    return !!group && (track.addedBy === userId || isAdmin(group, userId));
  }

  // ---------------- playlists ----------------
  function getPlaylists(groupId) { return state.playlists[groupId] || []; }
  function getPlaylist(groupId, playlistId) {
    return getPlaylists(groupId).find(function (p) { return p.id === playlistId; }) || null;
  }

  async function createPlaylist(groupId, userId, data) {
    const r = await api('POST', '/api/groups/' + encodeURIComponent(groupId) + '/playlists', {
      id: U.uid('pl'), name: data.name, cover: typeof data.cover === 'number' ? data.cover : 0, emoji: data.emoji || '🎵'
    });
    state.playlists[groupId] = r.playlists || [];
    events.emit('db:remote', { scope: 'playlists', groupId: groupId });
    return r.playlist;
  }

  async function updatePlaylist(groupId, playlistId, userId, patch) {
    const r = await api('PATCH', '/api/groups/' + encodeURIComponent(groupId) + '/playlists/' + encodeURIComponent(playlistId), patch || {});
    state.playlists[groupId] = r.playlists || [];
    events.emit('db:remote', { scope: 'playlists', groupId: groupId });
    return r.playlist;
  }

  async function deletePlaylist(groupId, playlistId, userId) {
    const r = await api('DELETE', '/api/groups/' + encodeURIComponent(groupId) + '/playlists/' + encodeURIComponent(playlistId));
    state.playlists[groupId] = r.playlists || [];
    events.emit('db:remote', { scope: 'playlists', groupId: groupId });
  }

  async function addTrackToPlaylist(groupId, playlistId, userId, trackId) {
    const r = await api('POST', '/api/groups/' + encodeURIComponent(groupId) + '/playlists/' + encodeURIComponent(playlistId) + '/tracks', { trackId: trackId });
    state.playlists[groupId] = r.playlists || [];
    events.emit('db:remote', { scope: 'playlists', groupId: groupId });
    return r.playlist;
  }

  async function removeTrackFromPlaylist(groupId, playlistId, userId, trackId) {
    const r = await api('DELETE', '/api/groups/' + encodeURIComponent(groupId) + '/playlists/' + encodeURIComponent(playlistId) + '/tracks/' + encodeURIComponent(trackId));
    state.playlists[groupId] = r.playlists || [];
    events.emit('db:remote', { scope: 'playlists', groupId: groupId });
    return r.playlist;
  }

  // ---------------- reads / favorites ----------------
  function getReads(userId) { return state.reads; }

  function markRead(userId, channelId) {
    if (!userId || !channelId) return;
    const now = Date.now();
    if (state.reads[channelId] && now - state.reads[channelId] < 1500) return;
    state.reads[channelId] = now;
    state.unread[channelId] = { count: 0, mentions: 0 };
    api('POST', '/api/reads', { channelId: channelId }).catch(function () { /* ignore */ });
  }

  function getUnread(userId, channelId, user) {
    const r = state.unread[channelId];
    return r ? { count: r.count || 0, mentions: r.mentions || 0 } : { count: 0, mentions: 0 };
  }
  function getGroupUnread(userId, group, user) {
    let count = 0, mentions = 0;
    if (!group) return { count: 0, mentions: 0 };
    Object.keys(group.channels || {}).forEach(function (cid) {
      const r = getUnread(userId, cid, user);
      count += r.count; mentions += r.mentions;
    });
    return { count: count, mentions: mentions };
  }
  function getFavs(userId) { return state.favs || []; }
  function toggleFav(userId, trackId) {
    const list = state.favs || (state.favs = []);
    const i = list.indexOf(trackId);
    let added;
    if (i === -1) { list.push(trackId); added = true; } else { list.splice(i, 1); added = false; }
    api('POST', '/api/favs', { trackId: trackId, value: added }).catch(function (e) {
      U.toast((e && e.message) || 'ثبت علاقه‌مندی ممکن نشد.', 'error');
    });
    return added;
  }

  // ---------------- live sessions ----------------
  function getLive(stageId) {
    const s = state.lives[stageId];
    if (!s) return null;
    if (Date.now() - (s.updatedAt || 0) > LIVE_STALE) return null;
    return s;
  }
  function setLive(stageId, session) {
    state.lives[stageId] = session;
    if (wsOpen()) wsSend({ t: 'live:update', stageId: stageId, session: session });
    else api('POST', '/api/stages/' + encodeURIComponent(stageId) + '/live', { session: session }).catch(function () { /* ignore */ });
  }
  async function claimLive(stageId, session) {
    const r = await api('POST', '/api/stages/' + encodeURIComponent(stageId) + '/live', { session: session });
    if (r.session) state.lives[stageId] = r.session;
    return r.session || session;
  }
  async function setLiveController(stageId, targetUserId) {
    const r = await api('POST', '/api/stages/' + encodeURIComponent(stageId) + '/controller', { userId: targetUserId });
    if (r.session) state.lives[stageId] = r.session;
    return r.session;
  }
  function endLive(stageId) {
    const existed = !!state.lives[stageId];
    delete state.lives[stageId];
    if (wsOpen()) wsSend({ t: 'live:end', stageId: stageId });
    else api('DELETE', '/api/stages/' + encodeURIComponent(stageId) + '/live').catch(function () { /* ignore */ });
    return existed;
  }
  function activeLives() {
    const out = {};
    const now = Date.now();
    Object.keys(state.lives).forEach(function (sid) {
      const s = state.lives[sid];
      if (s && now - (s.updatedAt || 0) <= LIVE_STALE) out[sid] = s;
    });
    return out;
  }

  // ---------------- presence ----------------
  let localStageId = null;

  function currentStatusForPresence() {
    const u = currentUser();
    if (!u) return null;
    return u.status || 'online';
  }
  function sendPresence() {
    if (!state.me) return;
    wsSend({ t: 'presence', status: currentStatusForPresence() || 'online', stageId: localStageId });
  }
  const presence = (MR.presence = {
    kick: function () { sendPresence(); },
    setStage: function (stageId) {
      const next = stageId || null;
      if (localStageId === next) return;
      localStageId = next;
      sendPresence();
    },
    getStage: function () { return localStageId; },
    statusOf: function (userId) {
      const u = getUser(userId);
      if (!u) return 'offline';
      if (userId === currentUserId()) return u.status === 'invisible' ? 'offline' : (u.status || 'online');
      return state.presence.users[userId] || 'offline';
    },
    isOnline: function (userId) { return presence.statusOf(userId) !== 'offline'; },
    stageUsers: function (stageId) {
      const ids = state.presence.stages[stageId] || [];
      return ids.map(function (id) { return getUser(id); }).filter(Boolean);
    }
  });

  // ---------------- websocket ----------------
  let ws = null;
  let wsRetryTimer = null;
  let pingTimer = null;
  let wsQueue = [];

  function wsOpen() { return !!(ws && ws.readyState === 1); }
  function wsSend(obj) {
    if (wsOpen()) {
      try { ws.send(JSON.stringify(obj)); return true; } catch (e) { return false; }
    }
    if (ws && ws.readyState === 0) { wsQueue.push(obj); return true; }
    return false;
  }

  function connectSocket() {
    if (!state.me) return;
    if (ws && (ws.readyState === 0 || ws.readyState === 1)) return;
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    let sock;
    try { sock = new WebSocket(proto + '//' + location.host + '/ws'); }
    catch (e) { scheduleReconnect(); return; }
    ws = sock;
    sock.onopen = function () {
      state.connected = true;
      const q = wsQueue;
      wsQueue = [];
      q.forEach(function (m) { try { sock.send(JSON.stringify(m)); } catch (e) { /* ignore */ } });
      sendPresence();
      events.emit('conn:state', true);
    };
    sock.onmessage = function (ev) {
      let m = null;
      try { m = JSON.parse(ev.data); } catch (e) { return; }
      if (m) handleSocket(m);
    };
    sock.onclose = function () {
      if (ws === sock) ws = null;
      const was = state.connected;
      state.connected = false;
      if (was) events.emit('conn:state', false);
      if (state.me) scheduleReconnect();
    };
    sock.onerror = function () { /* handled by onclose */ };
    if (!pingTimer) {
      let pingN = 0;
      pingTimer = setInterval(function () {
        if (!wsOpen()) return;
        pingN++;
        if (MR.gaming && MR.gaming.on && (pingN % 3) !== 0) return;
        wsSend({ t: 'ping', ts: Date.now() });
      }, 20000);
    }
  }

  function disconnectSocket() {
    clearTimeout(wsRetryTimer);
    if (ws) {
      try { ws.onclose = null; ws.close(); } catch (e) { /* ignore */ }
      ws = null;
    }
    state.connected = false;
  }

  function scheduleReconnect() {
    clearTimeout(wsRetryTimer);
    wsRetryTimer = setTimeout(function () {
      if (!state.me) return;
      refreshBootstrap(true).then(function () {
        events.emit('db:remote', { scope: 'all' });
        connectSocket();
      }).catch(function (err) {
        if (err && err.status === 401) {
          // نشست بعد از ری‌استارت سرور باطل شده؛ کاربر باید دوباره وارد شود
          events.emit('session:expired');
          return;
        }
        connectSocket();
      });
    }, 2500);
  }

  function maybeBumpUnread(ev) {
    if (!ev || ev.kind !== 'new') return;
    const me = state.me;
    const m = ev.message;
    if (!me || !m || m.authorId === me.id || m.system) return;
    const appState = MR.app && MR.app.state;
    if (appState && appState.view === 'group' && appState.channelKey === m.channelId) return;
    const entry = state.unread[m.channelId] = state.unread[m.channelId] || { count: 0, mentions: 0 };
    entry.count++;
    const c = String(m.content || '');
    const uname = String(me.username || '').toLowerCase();
    if ((uname && c.toLowerCase().indexOf('@' + uname) !== -1) || (me.displayName && c.indexOf('@' + me.displayName) !== -1)) entry.mentions++;
  }

  function applyRemote(ev) {
    if (!ev) return;
    const scope = ev.scope;
    if (scope === 'dm') {
      const dmId = ev.dmId;
      if (!dmId) return;
      if (ev.kind === 'delete') removeDmMessage(dmId, ev.messageId);
      else if (ev.message && state.dmLoaded[dmId]) upsertDmMessage(ev.message);
      const dm = state.dms[dmId];
      const me = state.me;
      if (ev.kind === 'new' && ev.message && me && ev.message.authorId !== me.id) {
        const appState = MR.app && MR.app.state;
        const active = document.visibilityState !== 'hidden' && appState && appState.view === 'dm' && appState.dmId === dmId;
        if (dm) touchDmMeta(dmId, ev.message, active ? true : false);
      } else if (dm) {
        touchDmMeta(dmId, ev.message || null, true);
      }
      if (!state.dms[dmId] && ev.kind === 'new') {
        refreshDms().catch(function () { /* ignore */ });
      }
      events.emit('db:remote', ev);
      return;
    }
    if (scope === 'messages') {
      if (ev.kind === 'delete') removeMessage(ev.channelId, ev.messageId);
      else upsertMessage(ev.message);
      maybeBumpUnread(ev);
      events.emit('db:remote', ev);
      return;
    }
    if (scope === 'tracks') {
      state.tracks[ev.groupId] = ev.tracks || [];
      events.emit('db:remote', { scope: 'tracks', groupId: ev.groupId });
      return;
    }
    if (scope === 'playlists') {
      state.playlists[ev.groupId] = ev.playlists || [];
      events.emit('db:remote', { scope: 'playlists', groupId: ev.groupId });
      return;
    }
    if (scope === 'group') {
      if (ev.group) state.groups[ev.groupId] = ev.group;
      events.emit('db:remote', { scope: 'group', groupId: ev.groupId });
      return;
    }
    if (scope === 'group-deleted') {
      delete state.groups[ev.groupId];
      events.emit('db:remote', { scope: 'all', groupId: ev.groupId });
      return;
    }
    if (scope === 'users') {
      if (ev.user) state.users[ev.user.id] = ev.user;
      if (state.me && ev.user && ev.user.id === state.me.id) state.me = ev.user;
      events.emit('db:remote', { scope: 'users' });
      return;
    }
    if (scope === 'public') {
      refreshBootstrap(true).then(function () {
        events.emit('db:remote', { scope: 'all' });
      }).catch(function () { /* ignore */ });
    }
  }

  function handleSocket(m) {
    if (!m || !m.t) return;
    if (m.t.indexOf('meet:') === 0 || m.t === 'rtc:signal') { events.emit(m.t, m); return; }
    if (m.t === 'pong') {
      if (m.ts) state.wsRtt = Math.max(0, Date.now() - m.ts);
      return;
    }
    if (m.t === 'presence') {
      state.presence = { users: m.users || {}, stages: m.stages || {} };
      events.emit('presence');
      return;
    }
    if (m.t === 'typing') { events.emit('typing', m); return; }
    if (m.t === 'event') { applyRemote(m); return; }
    if (m.t === 'live:update') {
      if (m.session) state.lives[m.stageId] = m.session;
      events.emit('live:update', m);
      return;
    }
    if (m.t === 'live:end') {
      delete state.lives[m.stageId];
      events.emit('live:end', m);
      events.emit('live:changed', { stageId: m.stageId, ended: true });
      return;
    }
    if (m.t === 'live:reaction') { events.emit('live:reaction', m); return; }
    if (m.t === 'live:rejected') {
      if (m.error) U.toast(m.error, 'error');
      events.emit('live:rejected', m);
    }
  }

  // ---------------- bus bridge (typing / reactions) ----------------
  function sendBus(obj) {
    if (!obj || !obj.type) return;
    if (obj.type === 'typing') {
      wsSend({ t: 'typing', channelId: obj.channelId, groupId: obj.groupId });
      return;
    }
    if (obj.type === 'live:reaction') {
      wsSend({ t: 'live:reaction', stageId: obj.stageId, groupId: obj.groupId, emoji: obj.emoji });
    }
  }

  function makeInviteCode(name) {
    let prefix = String(name || 'ROOM').replace(/[^a-zA-Z0-9]/g, '').slice(0, 4).toUpperCase();
    if (prefix.length < 2) prefix = 'ROOM';
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let tail = '';
    for (let i = 0; i < 4; i++) tail += chars.charAt(Math.floor(Math.random() * chars.length));
    return prefix + '-' + tail;
  }

  // keepalive presence (stage membership) while connected
  if (typeof setInterval !== 'undefined') {
    let presenceN = 0;
    setInterval(function () {
      if (!state.me || !wsOpen()) return;
      presenceN++;
      if (MR.gaming && MR.gaming.on && (presenceN % 3) !== 0) return;
      sendPresence();
    }, 10000);
  }

  // خروج از صفحه/برنامه پخش زنده را قطع نمی‌کند؛ فقط با پایان اجرا یا قطع از استیج تمام می‌شود
  window.addEventListener('pagehide', function () {
    try {
      wsSend({ t: 'presence', status: currentStatusForPresence() || 'online', stageId: localStageId });
    } catch (e) { /* ignore */ }
  });

  // وقتی کاربر به برنامه/مرورگر برمی‌گردد و اتصال زنده قطع شده، دوباره وصل شو و داده‌ها را تازه کن
  document.addEventListener('visibilitychange', function () {
    if (document.hidden || !state.me || wsOpen()) return;
    refreshBootstrap(true).then(function () {
      events.emit('db:remote', { scope: 'all' });
      connectSocket();
    }).catch(function (err) {
      if (err && err.status === 401) { events.emit('session:expired'); return; }
      connectSocket();
    });
  });

  // ---------------- media (server uploads) ----------------
  const media = (MR.media = {
    putAudio: function (file) { return uploadFile(file).then(function (r) { return r.blobKey; }); },
    uploadFile: uploadFile,
    getAudioUrl: function (key) {
      if (!key) return Promise.reject(new Error('فایل صوتی پیدا نشد.'));
      return Promise.resolve('/media/' + encodeURIComponent(key));
    },
    removeAudio: function () { return Promise.resolve(); }
  });

  function get() {
    return { users: state.users, groups: state.groups, messages: state.messages, tracks: state.tracks };
  }
  function fresh() { return get(); }

  MR.db = {
    TAB_ID: TAB_ID, LIVE_STALE: LIVE_STALE,
    init: init, get: get, fresh: fresh,
    currentUserId: currentUserId, currentUser: currentUser, setSession: setSession,
    register: register, login: login, changePassword: changePassword, updateProfile: updateProfile,
    getUser: getUser, getGroup: getGroup, roleOf: roleOf, isAdmin: isAdmin, memberCount: memberCount,
    getMembers: getMembers, userGroups: userGroups, publicGroups: publicGroups, findGroupByInvite: findGroupByInvite,
    ensureGroup: ensureGroup, refreshBootstrap: refreshBootstrap,
    createGroup: createGroup, updateGroup: updateGroup, joinGroup: joinGroup, joinByInvite: joinByInvite,
    regenerateInvite: regenerateInvite, leaveGroup: leaveGroup, deleteGroup: deleteGroup,
    setMemberRole: setMemberRole, kickMember: kickMember, transferOwnership: transferOwnership,
    createChannel: createChannel, updateChannel: updateChannel, deleteChannel: deleteChannel,
    getMessages: getMessages, getMessage: getMessage, sendMessage: sendMessage, editMessage: editMessage,
    deleteMessage: deleteMessage, toggleReaction: toggleReaction, togglePin: togglePin,
    getTracks: getTracks, addTrack: addTrack, updateTrack: updateTrack, deleteTrack: deleteTrack, canEditTrack: canEditTrack,
    getPlaylists: getPlaylists, getPlaylist: getPlaylist,
    createPlaylist: createPlaylist, updatePlaylist: updatePlaylist, deletePlaylist: deletePlaylist,
    addTrackToPlaylist: addTrackToPlaylist, removeTrackFromPlaylist: removeTrackFromPlaylist,
    getReads: getReads, markRead: markRead, getUnread: getUnread, getGroupUnread: getGroupUnread,
    getDms: getDms, getDm: getDm, dmUnreadTotal: dmUnreadTotal, searchUsers: searchUsers, searchUsersRemote: searchUsersRemote,
    openDm: openDm, ensureDm: ensureDm, isDmLoaded: isDmLoaded, refreshDms: refreshDms,
    getDmMessages: getDmMessages, getDmMessage: getDmMessage,
    dmSend: dmSend, dmEdit: dmEdit, dmDelete: dmDelete, dmToggleReaction: dmToggleReaction, dmMarkRead: dmMarkRead,
    getFavs: getFavs, toggleFav: toggleFav,
    getLive: getLive, setLive: setLive, claimLive: claimLive, setLiveController: setLiveController, endLive: endLive, activeLives: activeLives,
    wsSend: wsSend, isSocketOpen: wsOpen, sendBus: sendBus, makeInviteCode: makeInviteCode, uploadFile: uploadFile,
    trimForGaming: trimForGaming,
    getWsRtt: function () { return state.wsRtt || 0; }
  };
})();
