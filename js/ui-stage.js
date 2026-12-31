(function () {
  const MR = (window.MR = window.MR || {});
  const U = MR.util, db = MR.db;
  const actions = (MR.actions = MR.actions || {});
  const icon = MR.icon;
  let lastSig = '';

  function st() { return MR.app.state; }
  function uid() { return db.currentUserId(); }
  function curGroup() { return db.getGroup(st().groupId); }
  function curChannel() {
    const g = curGroup();
    const c = g && g.channels[st().channelKey];
    return c && c.type === 'stage' ? c : null;
  }
  function isStageVisible() {
    const c = curChannel();
    return !!(c && document.getElementById('stagePanel'));
  }

  function renderView() {
    const main = document.getElementById('main');
    if (!main) return;
    const g = curGroup(), ch = curChannel();
    if (!g || !ch) return;
    const mutedSt = !!(MR.notify && MR.notify.isChannelMuted(ch.id));
    const actionsHTML =
      '<button type="button" class="icon-btn ' + (mutedSt ? 'active' : '') + '" data-channel-mute-btn="' + ch.id + '" data-action="toggle-channel-mute" data-channel-id="' + ch.id + '" title="' + (mutedSt ? 'اعلان این استیج بی‌صدا است — روشن کردن' : 'بی‌صدا کردن اعلان این استیج') + '">' + icon(mutedSt ? 'bellOff' : 'bell', 19) + '</button>' +
      '<button type="button" class="icon-btn" data-action="open-pins" title="پیام‌های سنجاق‌شده">' + icon('pin', 19) + '</button>' +
      '<button type="button" class="icon-btn" data-action="toggle-members" title="اعضای گروه">' + icon('users', 19) + '</button>';
    main.innerHTML =
      MR.shell.headerHTML({ icon: 'radio', title: ch.name, topic: ch.topic || 'استیج پخش زنده موسیقی', actions: actionsHTML }) +
      '<div class="stage-view">' +
        '<div class="stage-scroll" id="stageScroll">' +
          '<div id="stagePanel"></div>' +
          '<div class="stage-chat">' +
            '<div class="stage-chat-head">' + icon('hash', 14) + ' گفتگوی استیج «' + U.esc(ch.name) + '»</div>' +
            '<div class="messages-list" id="messagesList"></div>' +
          '</div>' +
        '</div>' +
        '<div class="typing-bar" id="typingBar"></div>' +
        '<div class="composer-area" id="composerArea"></div>' +
      '</div>';
    lastSig = '';
    renderPanel();
    MR.chat.renderMessages({});
    MR.chat.renderComposer();
    MR.chat.renderTyping();
  }

  function listenersHTML(list, uidVal) {
    if (!list.length) return '<span class="sl-label">' + icon('users', 14) + ' هنوز کسی در استیج نیست</span>';
    return '<span class="sl-label">' + icon('headphones', 14) + ' در استیج (' + list.length + ')</span>' +
      list.slice(0, 8).map(function (u) {
        return '<button type="button" class="listener-chip" data-action="open-user" data-user-id="' + u.id + '" title="پروفایل ' + U.esc(u.displayName) + '">' +
          U.avatarHTML(u, 'xs') + '<span>' + U.esc(u.displayName) + (u.id === uidVal ? ' (تو)' : '') + '</span></button>';
      }).join('') +
      (list.length > 8 ? '<span class="sl-label">+' + (list.length - 8) + ' نفر</span>' : '');
  }

  function reactionsHTML() {
    const emojis = ['🔥', '❤️', '🎉', '👏', '🎧'];
    return '<div class="stage-reactions">' + emojis.map(function (e) {
      return '<button type="button" class="stage-react-btn" data-action="stage-react" data-emoji="' + e + '" title="واکنش زنده">' + e + '</button>';
    }).join('') + '</div>';
  }

  function renderPanel() {
    const panel = document.getElementById('stagePanel');
    if (!panel) return;
    const g = curGroup(), ch = curChannel();
    if (!g || !ch) { panel.innerHTML = ''; return; }
    const me = uid();
    const pst = MR.player.getState();
    const connected = !!(pst.connection && pst.connection.channelId === ch.id);
    const live = pst.live;
    const isHost = !!(connected && live && pst.isHost);
    const listeners = MR.presence.stageUsers(ch.id);
    const meInListeners = listeners.some(function (u) { return u.id === me; });
    if (connected && !meInListeners) {
      const u = db.currentUser();
      if (u) listeners.push(u);
    }
    const dur = pst.duration || 0;
    const time = pst.currentTime || 0;
    const pct = dur > 0 ? Math.min(100, Math.max(0, time / dur * 100)) : 0;
    let html = '';

    if (!connected) {
      const active = db.getLive(ch.id);
      html += '<div class="stage-panel ' + (active ? 'live-on' : '') + '">' +
        '<div class="stage-top">' +
          (active ? '<span class="stage-badge live"><span class="dot"></span>پخش زنده در جریان است</span>' : '<span class="stage-badge">' + icon('radio', 13) + ' استیج زنده</span>') +
          '<span class="stage-badge">' + icon('users', 13) + ' ' + listeners.length + ' نفر در استیج</span>' +
        '</div>' +
        '<h3 class="stage-title">' + (active ? U.esc(active.track.title) + ' در حال پخشه' : 'به استیج زنده خوش اومدی') + '</h3>' +
        '<p class="stage-sub">' + (active ? 'میزبان: ' + U.esc(active.hostName) + ' — وارد استیج شو تا هم‌زمان با بقیه گوش بدی.' : 'وارد استیج شو تا موسیقی زنده گروه رو هم‌زمان بشنوی؛ هر عضو می‌تونه پخش رو شروع کنه.') + '</p>' +
        '<div class="stage-empty">' +
          '<button type="button" class="btn btn-primary btn-lg" data-action="connect-stage">' + icon('headphones', 19) + (active ? ' ورود و شنیدن زنده' : ' ورود به استیج') + '</button>' +
        '</div>' +
        '<div class="stage-listeners">' + listenersHTML(listeners, me) + '</div>' +
      '</div>';
      panel.innerHTML = html;
      lastSig = signature(pst, ch, listeners);
      return;
    }

    if (live) {
      const hostAva = live.hostAvatar || { emoji: '🎧', color: '#5865F2' };
      html += '<div class="stage-panel live-on">' +
        '<div class="stage-top">' +
          (isHost ? '<span class="stage-badge you">' + icon('crown', 13) + ' میزبان اجرا • تو</span>' : '<span class="stage-badge live"><span class="dot"></span>پخش زنده</span>') +
          '<span class="stage-badge">' + icon('headphones', 13) + ' ' + listeners.length + ' شنونده</span>' +
        '</div>' +
        '<div class="stage-now">' +
          U.trackArt(live.track, 'xl') +
          '<div class="stage-now-info">' +
            '<div class="st-title">' + U.esc(live.track.title) + '</div>' +
            '<div class="st-artist">' + U.esc(live.track.artist) + '</div>' +
            '<div class="st-host">' +
              '<span class="avatar avatar-xs" style="--av-bg:' + U.safeColor(hostAva.color) + '">' + U.esc(hostAva.emoji || '🎧') + '</span>' +
              (isHost ? 'کنترل پخش دست توست' : 'میزبان: ' + U.esc(live.hostName || '—')) +
              ((live.controllerId && live.controllerId !== live.hostId)
                ? ' • کنترل پخش: ' + U.esc((db.getUser(live.controllerId) || {}).displayName || 'عضو دیگر')
                : '') +
              (pst.syncing ? ' • شروع همگام در ' + Math.max(0, pst.syncRemaining || 0).toFixed(1) + ' ثانیه…' : '') +
              ' • آهنگ ' + (pst.index + 1) + ' از ' + pst.queue.length +
            '</div>' +
          '</div>' +
        '</div>' +
        '<div class="stage-progress">' +
          '<div class="progress-track"><div class="progress-fill" data-live-progress style="width:' + pct.toFixed(2) + '%"></div></div>' +
          '<div class="stage-time-row"><span data-live-cur>' + U.fmtTime(time) + '</span><span data-live-dur>' + (dur > 0 ? U.fmtTime(dur) : '--:--') + '</span></div>' +
        '</div>' +
        '<div class="stage-controls">';
      if (isHost) {
        html += '<button type="button" class="pd-btn" data-action="player-prev" title="آهنگ قبلی" ' + (pst.loading ? 'disabled' : '') + '>' + icon('prev', 18) + '</button>' +
          '<button type="button" class="pd-btn pd-play ' + (pst.needsGesture ? 'needs' : '') + '" data-action="' + (pst.needsGesture ? 'player-retry' : 'player-toggle') + '" title="' + (pst.needsGesture ? 'برای شنیدن بزن' : 'پخش / توقف') + '" ' + (pst.loading ? 'disabled' : '') + '>' + (pst.loading ? icon('disc', 19, 'spin') : icon(pst.playing ? 'pause' : 'play', 19)) + '</button>' +
          '<button type="button" class="pd-btn" data-action="player-next" title="آهنگ بعدی" ' + (pst.loading ? 'disabled' : '') + '>' + icon('next', 18) + '</button>' +
          '<button type="button" class="btn btn-danger btn-sm" data-action="end-live" style="margin-inline-start:6px">' + icon('leave', 15) + ' پایان اجرا</button>' +
          '<button type="button" class="btn btn-ghost btn-sm" data-action="give-control" title="واگذاری کنترل پخش به عضو دیگر استیج">' + icon('users', 15) + ' واگذاری پخش</button>';
      } else {
        if (pst.needsGesture) {
          html += '<button type="button" class="btn btn-primary" data-action="player-retry">' + icon('play', 17) + ' برای شنیدن بزن</button>';
        } else {
          html += '<span class="chip" style="padding:7px 12px;font-size:12px">' + icon('headphones', 14) + (pst.playing ? ' در حال شنیدن هم‌زمان با استیج' : ' استیج در حالت توقف است') + '</span>';
        }
        html += '<button type="button" class="btn btn-ghost btn-sm" data-action="disconnect-stage">' + icon('leave', 15) + ' قطع از استیج</button>';
      }
      html += '</div>' + reactionsHTML() +
        '<div class="stage-listeners">' + listenersHTML(listeners, me) + '</div>' +
        '<div class="stage-float-layer" id="stageFloatLayer"></div>' +
      '</div>';
      panel.innerHTML = html;
      lastSig = signature(pst, ch, listeners);
      return;
    }

    // connected, no live session
    const tracks = db.getTracks(g.id);
    html += '<div class="stage-panel">' +
      '<div class="stage-top">' +
        '<span class="stage-badge wait">' + icon('radio', 13) + ' استیج آماده اجراست</span>' +
        '<span class="stage-badge">' + icon('headphones', 13) + ' ' + listeners.length + ' نفر در استیج</span>' +
      '</div>' +
      '<h3 class="stage-title">اولین نفر باش که استیج رو روشن می‌کنه 🎙️</h3>' +
      '<p class="stage-sub">یک آهنگ از کتابخانه گروه انتخاب کن تا برای همه‌ی کسانی که در استیج هستن پخش بشه. بعد از شروع، هر عضو دیگه‌ای که وارد استیج بشه هم‌زمان با تو گوش می‌ده.</p>';
    if (tracks.length) {
      const ordered = tracks.slice().sort(function (a, b) { return (a.addedAt || 0) - (b.addedAt || 0); });
      html += '<div class="stage-track-picker">' + ordered.map(function (t) {
        return '<button type="button" class="pick-track" data-action="start-live" data-track-id="' + t.id + '" title="شروع پخش زنده با ' + U.esc(t.title) + '">' +
          U.trackArt(t) +
          '<span class="pt-meta"><span class="pt-title">' + U.esc(t.title) + '</span><span class="pt-sub">' + U.esc(t.artist) + ' • ' + U.fmtDuration(t.duration) + '</span></span>' +
          '<span class="btn btn-primary btn-sm">' + icon('play', 14) + ' پخش زنده</span></button>';
      }).join('') + '</div>';
    } else {
      html += '<div class="stage-empty"><p>کتابخانه این گروه هنوز آهنگی نداره. اول یک آهنگ اضافه کن، بعد برگرد و استیج رو روشن کن.</p>' +
        '<button type="button" class="btn btn-primary" data-action="go-library">' + icon('music', 17) + ' رفتن به کتابخانه آهنگ‌ها</button></div>';
    }
    html += '<div class="stage-controls"><button type="button" class="btn btn-ghost btn-sm" data-action="disconnect-stage">' + icon('leave', 15) + ' قطع از استیج</button></div>' +
      reactionsHTML() +
      '<div class="stage-listeners">' + listenersHTML(listeners, me) + '</div>' +
      '<div class="stage-float-layer" id="stageFloatLayer"></div>' +
    '</div>';
    panel.innerHTML = html;
    lastSig = signature(pst, ch, listeners);
  }

  function signature(pst, ch, listeners) {
    return JSON.stringify({
      c: !!(pst.connection && pst.connection.channelId === ch.id),
      l: pst.live ? pst.live.id : null,
      t: pst.live ? pst.live.track.id : null,
      p: pst.playing, n: pst.needsGesture, r: pst.role, m: pst.mode, ld: pst.loading,
      sy: pst.syncing, i: pst.index, q: pst.queue.length,
      u: listeners.map(function (u) { return u.id; }).sort()
    });
  }

  function refreshIfNeeded() {
    if (!isStageVisible()) return;
    const g = curGroup(), ch = curChannel();
    if (!g || !ch) return;
    const pst = MR.player.getState();
    const listeners = MR.presence.stageUsers(ch.id);
    const me = uid();
    if (pst.connection && pst.connection.channelId === ch.id && !listeners.some(function (u) { return u.id === me; })) {
      const u = db.currentUser(); if (u) listeners.push(u);
    }
    if (signature(pst, ch, listeners) !== lastSig) renderPanel();
  }

  function showFloatingReaction(payload) {
    if (!payload) return;
    const ch = curChannel();
    if (!ch || payload.stageId !== ch.id) return;
    const layer = document.getElementById('stageFloatLayer');
    if (!layer) return;
    const span = document.createElement('span');
    span.className = 'float-emoji';
    span.textContent = payload.emoji || '🎉';
    span.style.setProperty('--x', (14 + Math.random() * 72).toFixed(1) + '%');
    span.style.setProperty('--dx', Math.round((Math.random() - 0.5) * 90) + 'px');
    layer.appendChild(span);
    setTimeout(function () { span.remove(); }, 2600);
  }

  // =========================================================================
  // ACTIONS
  // =========================================================================
  actions['connect-stage'] = function () {
    const g = curGroup(), ch = curChannel();
    if (!g || !ch) return;
    MR.player.connectStage(g.id, ch.id);
    renderPanel();
    MR.app.refreshChrome();
  };

  actions['disconnect-stage'] = function () {
    MR.player.disconnectStage();
    renderPanel();
    MR.app.refreshChrome();
  };

  actions['end-live'] = function () {
    MR.player.endLive();
    renderPanel();
    MR.app.refreshChrome();
    U.toast('اجرای زنده پایان یافت.', 'info');
  };

  actions['start-live'] = async function (el) {
    const g = curGroup(), ch = curChannel();
    if (!g || !ch) return;
    const track = db.getTracks(g.id).find(function (t) { return t.id === el.dataset.trackId; });
    if (!track) { U.toast('آهنگ پیدا نشد.', 'error'); return; }
    try {
      const pst = MR.player.getState();
      if (!pst.connection || pst.connection.channelId !== ch.id) MR.player.connectStage(g.id, ch.id);
      await MR.player.startLive(track);
      renderPanel();
      MR.app.refreshChrome();
    } catch (ex) {
      U.toast(ex.message || 'شروع پخش زنده ممکن نشد.', 'error');
      renderPanel();
    }
  };

  actions['stage-react'] = function (el) {
    MR.player.sendReaction(el.dataset.emoji || '🔥');
  };

  actions['give-control'] = function () {
    const g = curGroup(), ch = curChannel();
    if (!g || !ch) return;
    const pst = MR.player.getState();
    if (!pst.isHost) { U.toast('فقط کسی که کنترل پخش را دارد می‌تواند آن را واگذار کند.', 'info'); return; }
    const me = uid();
    const seen = {};
    const candidates = [];
    MR.presence.stageUsers(ch.id).forEach(function (u) {
      if (u && u.id !== me && !seen[u.id]) { seen[u.id] = 1; candidates.push(u); }
    });
    db.getMembers(g).forEach(function (m) {
      if (m.user.id !== me && !seen[m.user.id]) { seen[m.user.id] = 1; candidates.push(m.user); }
    });
    const body = candidates.length
      ? '<div class="menu-list">' + candidates.map(function (u) {
          return '<button type="button" class="menu-item" data-give-user="' + U.esc(u.id) + '">' + U.avatarHTML(u, 'sm') +
            '<span style="min-width:0"><strong style="display:block;font-size:13.5px">' + U.esc(u.displayName) + '</strong>' +
            '<span class="mi-sub">' + (MR.presence.stageUsers(ch.id).some(function (x) { return x.id === u.id; }) ? 'در استیج حاضر است' : 'عضو گروه') + ' • انتخاب به‌عنوان کنترل‌کنندهٔ پخش</span></span></button>';
        }).join('') + '</div>' +
        '<p class="form-hint" style="margin:10px 0 0">بعد از واگذاری، کنترل پخش (توقف، قبلی/بعدی و تغییر آهنگ) دست این عضو می‌شود و تو شنونده می‌شوی.</p>'
      : '<div class="empty-panel">عضو دیگری در این گروه نیست.</div>';
    U.openModal({
      title: 'واگذاری کنترل پخش', subtitle: 'چه کسی پخش زنده را کنترل کند؟', size: 'sm', body: body,
      footer: '<button type="button" class="btn btn-ghost" data-modal-close>انصراف</button>',
      onMount: function (el, close) {
        el.querySelectorAll('[data-give-user]').forEach(function (b) {
          b.addEventListener('click', async function () {
            const targetId = b.dataset.giveUser;
            close();
            const ok = await MR.player.giveControl(targetId);
            if (ok) {
              const u = db.getUser(targetId);
              U.toast('کنترل پخش به ' + (u ? u.displayName : 'عضو') + ' واگذار شد.', 'success');
              renderPanel();
              MR.app.refreshChrome();
            }
          });
        });
      }
    });
  };

  actions['go-library'] = function () {
    const g = curGroup();
    if (g) MR.app.navigate(g.id, 'library');
  };

  MR.stage = {
    renderView: renderView,
    renderPanel: renderPanel,
    renderPanelIfVisible: function () { if (isStageVisible()) renderPanel(); },
    refreshIfNeeded: refreshIfNeeded,
    showFloatingReaction: showFloatingReaction
  };
})();
