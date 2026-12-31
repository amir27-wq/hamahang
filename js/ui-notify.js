(function () {
  const MR = (window.MR = window.MR || {});
  const U = MR.util, db = MR.db, events = MR.events;
  const actions = (MR.actions = MR.actions || {});
  const icon = MR.icon;

  const KEY = 'hamahang_notify_v1';
  const ST = { enabled: true, muted: {} };
  try {
    const p = JSON.parse(localStorage.getItem(KEY) || '{}') || {};
    if (typeof p.enabled === 'boolean') ST.enabled = p.enabled;
    ST.muted = (p && p.muted && typeof p.muted === 'object') ? p.muted : {};
  } catch (e) { /* ignore */ }

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify({ enabled: ST.enabled, muted: ST.muted })); } catch (e) { /* ignore */ }
  }

  function supported() { return typeof window.Notification !== 'undefined'; }
  function permission() { return supported() ? Notification.permission : 'unsupported'; }
  function deviceReady() { return supported() && Notification.permission === 'granted'; }
  function isOn() { return ST.enabled; }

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

  // ---------------- service worker (برای اعلان دستگاه در اندروید/کروم) ----------------
  let swReg = null;
  let swTried = false;
  function ensureSw() {
    if (swTried) return Promise.resolve(swReg);
    swTried = true;
    if (!('serviceWorker' in navigator)) return Promise.resolve(null);
    return navigator.serviceWorker.register('/sw.js').then(function (reg) {
      swReg = reg;
      return reg;
    }).catch(function () { return null; });
  }
  if ('serviceWorker' in navigator) {
    try {
      navigator.serviceWorker.addEventListener('message', function (ev) {
        const m = ev && ev.data;
        if (m && m.type === 'notify-click' && m.data) handleClick(m.data);
      });
    } catch (e) { /* ignore */ }
  }

  // ---------------- کلیک روی اعلان ----------------
  function handleClick(d) {
    d = d || {};
    try { window.focus(); } catch (e) { /* ignore */ }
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
  }

  // ---------------- اعلان داخل سایت ----------------
  function siteRoot() {
    let r = document.getElementById('siteNotifyRoot');
    if (!r) {
      r = document.createElement('div');
      r.id = 'siteNotifyRoot';
      r.className = 'site-notify-root';
      r.setAttribute('aria-live', 'polite');
      document.body.appendChild(r);
    }
    return r;
  }

  function showSite(emoji, title, body, data) {
    try {
      const root = siteRoot();
      while (root.children.length >= 3) root.removeChild(root.firstChild);
      const el = document.createElement('div');
      el.className = 'site-notify';
      el.setAttribute('role', 'status');
      el.innerHTML =
        '<span class="site-notify-ico">' + U.esc(emoji || '💬') + '</span>' +
        '<span class="site-notify-main"><span class="site-notify-title">' + U.esc(title) + '</span>' +
        '<span class="site-notify-body">' + U.esc(body || '') + '</span></span>' +
        '<button type="button" class="site-notify-x" aria-label="بستن">' + icon('x', 14) + '</button>';
      let closed = false;
      function close() {
        if (closed) return;
        closed = true;
        el.classList.add('out');
        setTimeout(function () { try { el.remove(); } catch (e) { /* ignore */ } }, 260);
      }
      el.addEventListener('click', function (ev) {
        if (ev.target && ev.target.closest && ev.target.closest('.site-notify-x')) { close(); return; }
        close();
        handleClick(data);
      });
      root.appendChild(el);
      setTimeout(close, 6500);
    } catch (e) { /* ignore */ }
  }

  // ---------------- اعلان دستگاه ----------------
  function showDevice(title, body, data, tag) {
    if (!deviceReady()) return;
    try {
      const url = iconUrl();
      const opts = { body: body || '', tag: tag, data: data || {}, icon: url, badge: url };
      if (swReg && typeof swReg.showNotification === 'function') {
        swReg.showNotification(title, opts).catch(function () { showDeviceNative(title, opts); });
        return;
      }
      showDeviceNative(title, opts);
    } catch (e) { /* ignore */ }
  }
  function showDeviceNative(title, opts) {
    try {
      const n = new Notification(title, opts);
      n.onclick = function () {
        handleClick(opts.data || {});
        try { n.close(); } catch (e) { /* ignore */ }
      };
    } catch (e) { /* ignore */ }
  }

  function notify(emoji, title, body, data, tag, deviceOk) {
    if (!ST.enabled) return;
    showSite(emoji, title, body, data);
    if (deviceOk) {
      ensureSw().then(function () { showDevice(title, body, data, tag); });
    }
  }

  // اعلان پیام‌های تازه و منشن‌ها
  events.on('db:remote', function (ev) {
    if (!ev || !ST.enabled) return;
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
      const mention = mentionsMe(m.content, me);
      // منشن حتی وقتی همان کانال را می‌بینی هم اعلان می‌دهد
      if (viewing && !mention) return;
      const ch = g.channels[ev.channelId];
      const author = db.getUser(m.authorId);
      const authorName = author ? author.displayName : 'یک عضو';
      const text = U.excerpt(m.content || (m.attachment ? 'تصویر' : 'پیام تازه'), 140);
      const title = mention
        ? '🔔 ' + authorName + ' تو را منشن کرد — ' + g.name
        : authorName + ' — ' + g.name;
      const body = '#' + (ch ? ch.name : 'کانال') + ': ' + text;
      const data = { groupId: gid, channelId: ev.channelId, messageId: m.id };
      notify(mention ? '🔔' : '💬', title, body, data, 'msg-' + ev.channelId, document.hidden || !viewing);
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
      notify('✉️', authorName + ' — پیام خصوصی', text, { dmId: ev.dmId, messageId: m.id }, 'dm-' + ev.dmId, document.hidden || !viewing);
    }
  });

  function refreshUI() {
    const on = ST.enabled;
    const title = on
      ? (deviceReady() ? 'اعلان‌ها روشن است — برای خاموش کردن بزن' : 'اعلان‌های داخل سایت روشن است — برای اعلان دستگاه روی زنگ بزن')
      : 'روشن کردن اعلان پیام‌ها و منشن‌ها';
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
    if (ST.enabled) {
      ST.enabled = false;
      save();
      refreshUI();
      U.toast('اعلان‌ها خاموش شد.', 'info');
      return;
    }
    // روشن کردن: اگر اجازهٔ اعلان مرورگر داده نشده باشد درخواست می‌دهیم
    if (supported() && Notification.permission === 'default') {
      try { await Notification.requestPermission(); } catch (e) { /* ignore */ }
    }
    const granted = deviceReady();
    ST.enabled = true;
    save();
    refreshUI();
    if (granted) {
      ensureSw().then(function () {
        showDevice('اعلان‌های هم‌آهنگ روشن شد 🎧', 'از این به بعد پیام‌ها و منشن‌های تازه را خبر می‌دهیم.', null, 'notify-on');
      });
      U.toast('اعلان‌ها روشن شد؛ پیام‌ها و منشن‌های تازه را هم در سایت و هم روی دستگاه خبر می‌دهد.', 'success');
    } else if (!supported()) {
      U.toast('اعلان‌های داخل سایت روشن شد. مرورگر تو اعلان دستگاه را پشتیبانی نمی‌کند (در آیفون بعد از «افزودن به صفحهٔ اصلی» فعال می‌شود).', 'info');
    } else {
      U.toast('اعلان‌های داخل سایت روشن شد؛ اجازهٔ اعلان مرورگر داده نشد، پس فعلاً فقط داخل سایت خبر می‌دهد.', 'info');
    }
    showSite('🔔', 'اعلان‌ها روشن شد', 'پیام‌ها و منشن‌های تازه را این‌جا خبر می‌دهیم.', null);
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

  if (deviceReady()) ensureSw();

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
