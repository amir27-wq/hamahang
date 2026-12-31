(function () {
  const MR = (window.MR = window.MR || {});
  const U = MR.util, db = MR.db, events = MR.events;
  const actions = (MR.actions = MR.actions || {});
  const icon = MR.icon;

  const KEY = 'hamahang_notify_v1';
  const ST = { enabled: false, muted: {} };
  try {
    const p = JSON.parse(localStorage.getItem(KEY) || '{}') || {};
    ST.enabled = !!p.enabled;
    ST.muted = (p && p.muted && typeof p.muted === 'object') ? p.muted : {};
  } catch (e) { /* ignore */ }

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify({ enabled: ST.enabled, muted: ST.muted })); } catch (e) { /* ignore */ }
  }

  function supported() { return typeof window.Notification !== 'undefined'; }
  function permission() { return supported() ? Notification.permission : 'unsupported'; }
  function isOn() { return supported() && Notification.permission === 'granted' && ST.enabled; }

  function channelKey(id) { return 'ch:' + id; }
  function groupKey(id) { return 'g:' + id; }
  function dmKey(id) { return 'dm:' + id; }

  function isChannelMuted(id) { return !!ST.muted[channelKey(id)]; }
  function isGroupMuted(id) { return !!ST.muted[groupKey(id)]; }
  function isDmMuted(id) { return !!ST.muted[dmKey(id)]; }

  function setMuted(key, muted) {
    if (muted) ST.muted[key] = true; else delete ST.muted[key];
    save();
    refreshUI();
  }

  function mentionsMe(content, me) {
    const c = String(content || '');
    if (!c) return false;
    const uname = String(me.username || '').toLowerCase();
    if (uname && c.toLowerCase().indexOf('@' + uname) !== -1) return true;
    if (me.displayName && c.indexOf('@' + me.displayName) !== -1) return true;
    return false;
  }

  function iconUrl() {
    try {
      const l = document.querySelector('link[rel="icon"]');
      return l && l.href ? l.href : undefined;
    } catch (e) { return undefined; }
  }

  function show(title, body, data, tag) {
    if (!isOn()) return;
    try {
      const url = iconUrl();
      const n = new Notification(title, { body: body || '', tag: tag, data: data || {}, icon: url, badge: url });
      n.onclick = function () {
        try { window.focus(); } catch (e) { /* ignore */ }
        const d = data || {};
        try {
          if (d.dmId && MR.app && MR.app.openDm) {
            Promise.resolve(MR.app.openDm(d.dmId)).then(function () {
              if (d.messageId) setTimeout(function () { try { actions['pm-jump']({ dataset: { msgId: d.messageId } }); } catch (e) { /* ignore */ } }, 450);
            }).catch(function () { /* ignore */ });
          } else if (d.groupId && d.channelId && MR.app && MR.app.navigate) {
            Promise.resolve(MR.app.navigate(d.groupId, d.channelId)).then(function () {
              if (d.messageId) setTimeout(function () { try { actions['jump-message']({ dataset: { msgId: d.messageId } }); } catch (e) { /* ignore */ } }, 450);
            }).catch(function () { /* ignore */ });
          }
        } catch (e) { /* ignore */ }
        try { n.close(); } catch (e) { /* ignore */ }
      };
    } catch (e) { /* ignore */ }
  }

  // اعلان پیام‌های تازه و منشن‌ها
  events.on('db:remote', function (ev) {
    if (!ev || !isOn()) return;
    const me = db.currentUser();
    if (!me) return;
    const appState = MR.app && MR.app.state;

    if (ev.scope === 'messages' && ev.kind === 'new' && ev.message) {
      const m = ev.message;
      if (!m.authorId || m.authorId === me.id || m.system) return;
      const gid = ev.groupId;
      const g = gid ? db.getGroup(gid) : null;
      if (!g || !g.members[me.id]) return;
      if (isChannelMuted(ev.channelId) || isGroupMuted(gid)) return;
      const viewing = !document.hidden && appState && appState.view === 'group' && appState.groupId === gid && appState.channelKey === ev.channelId;
      if (viewing) return;
      const ch = g.channels[ev.channelId];
      const author = db.getUser(m.authorId);
      const authorName = author ? author.displayName : 'یک عضو';
      const mention = mentionsMe(m.content, me);
      const text = U.excerpt(m.content || (m.attachment ? 'تصویر' : 'پیام تازه'), 140);
      const title = mention
        ? '🔔 ' + authorName + ' تو را منشن کرد — ' + g.name
        : authorName + ' — ' + g.name;
      const body = '#' + (ch ? ch.name : 'کانال') + ': ' + text;
      show(title, body, { groupId: gid, channelId: ev.channelId, messageId: m.id }, 'msg-' + ev.channelId);
      return;
    }

    if (ev.scope === 'dm' && ev.kind === 'new' && ev.message) {
      const m = ev.message;
      if (!m.authorId || m.authorId === me.id) return;
      if (isDmMuted(ev.dmId)) return;
      const viewing = !document.hidden && appState && appState.view === 'dm' && appState.dmId === ev.dmId;
      if (viewing) return;
      const author = db.getUser(m.authorId);
      const authorName = author ? author.displayName : 'پیام مستقیم';
      const text = U.excerpt(m.content || (m.attachment ? 'تصویر' : 'پیام تازه'), 140);
      show(authorName + ' — پیام خصوصی', text, { dmId: ev.dmId, messageId: m.id }, 'dm-' + ev.dmId);
    }
  });

  function refreshUI() {
    const on = isOn();
    const title = !supported()
      ? 'اعلان مرورگر در این مرورگر پشتیبانی نمی‌شود'
      : (on ? 'اعلان‌ها روشن است — برای خاموش کردن بزن' : 'روشن کردن اعلان پیام‌ها و منشن‌ها');
    document.querySelectorAll('[data-notify-btn]').forEach(function (b) {
      b.classList.toggle('active', on);
      b.title = title;
      b.innerHTML = icon('bell', 19);
    });
    document.querySelectorAll('[data-channel-mute-btn]').forEach(function (b) {
      const id = b.dataset.channelMuteBtn;
      const muted = isChannelMuted(id);
      b.classList.toggle('active', muted);
      b.title = muted ? 'اعلان این کانال بی‌صدا است — روشن کردن' : 'بی‌صدا کردن اعلان این کانال';
      b.innerHTML = icon(muted ? 'bellOff' : 'bell', 19);
    });
    document.querySelectorAll('[data-dm-mute-btn]').forEach(function (b) {
      const id = b.dataset.dmMuteBtn;
      const muted = isDmMuted(id);
      b.classList.toggle('active', muted);
      b.title = muted ? 'اعلان این گفتگو بی‌صدا است — روشن کردن' : 'بی‌صدا کردن اعلان این گفتگو';
      b.innerHTML = icon(muted ? 'bellOff' : 'bell', 19);
    });
    if (MR.app && MR.app.refreshChrome) MR.app.refreshChrome();
  }

  async function toggleNotify() {
    if (!supported()) { U.toast('این مرورگر اعلان مرورگر را پشتیبانی نمی‌کند.', 'info'); return; }
    if (Notification.permission === 'granted') {
      ST.enabled = !ST.enabled;
      save();
      refreshUI();
      U.toast(ST.enabled ? 'اعلان‌ها روشن شد.' : 'اعلان‌ها خاموش شد.', 'info');
      return;
    }
    if (Notification.permission === 'denied') {
      U.toast('اعلان در تنظیمات مرورگر مسدود شده؛ برای این سایت اجازهٔ اعلان را فعال کن.', 'info');
      return;
    }
    try {
      const p = await Notification.requestPermission();
      if (p === 'granted') {
        ST.enabled = true;
        save();
        refreshUI();
        U.toast('اعلان‌ها روشن شد؛ پیام‌ها و منشن‌های تازه را خبر می‌دهد.', 'success');
        show('اعلان‌های هم‌آهنگ روشن شد 🎧', 'از این به بعد پیام‌ها و منشن‌های تازه را خبر می‌دهیم.', null, 'notify-on');
      } else {
        U.toast('اجازهٔ اعلان داده نشد.', 'info');
      }
    } catch (e) {
      U.toast('درخواست اجازهٔ اعلان ممکن نشد.', 'error');
    }
  }

  function toggleChannelMute(channelId) {
    if (!channelId) return;
    const next = !isChannelMuted(channelId);
    setMuted(channelKey(channelId), next);
    U.toast(next ? 'اعلان این کانال بی‌صدا شد.' : 'اعلان این کانال روشن شد.', 'info');
  }

  function toggleGroupMute(groupId) {
    if (!groupId) return;
    const next = !isGroupMuted(groupId);
    setMuted(groupKey(groupId), next);
    U.toast(next ? 'اعلان‌های این گروه بی‌صدا شد.' : 'اعلان‌های این گروه روشن شد.', 'info');
  }

  function toggleDmMute(dmId) {
    if (!dmId) return;
    const next = !isDmMuted(dmId);
    setMuted(dmKey(dmId), next);
    U.toast(next ? 'اعلان این گفتگو بی‌صدا شد.' : 'اعلان این گفتگو روشن شد.', 'info');
  }

  actions['toggle-notify'] = function () { return toggleNotify(); };
  actions['toggle-channel-mute'] = function (el) { toggleChannelMute(el.dataset.channelId); };
  actions['toggle-dm-mute'] = function (el) { toggleDmMute(el.dataset.dmId); };

  MR.notify = {
    supported: supported,
    permission: permission,
    on: isOn,
    enabled: function () { return ST.enabled; },
    toggle: toggleNotify,
    isChannelMuted: isChannelMuted,
    isGroupMuted: isGroupMuted,
    isDmMuted: isDmMuted,
    toggleChannelMute: toggleChannelMute,
    toggleGroupMute: toggleGroupMute,
    toggleDmMute: toggleDmMute,
    refreshUI: refreshUI
  };
})();
