(function () {
  const MR = (window.MR = window.MR || {});
  const U = MR.util, db = MR.db, events = MR.events;
  const actions = (MR.actions = MR.actions || {});
  const icon = MR.icon;

  const CHAT_TTL = 5 * 60 * 1000;
  const AUDIO_PREF_KEY = 'hamahang_meet_audio_v1';

  // سرورهای ICE: چند STUN + TURNهای رایگان تا وقتی اتصال مستقیم بین دو شبکه ممکن نیست، صدا از مسیر رله رد شود
  const ICE_SERVERS = [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
    { urls: 'stun:stun3.l.google.com:19302' },
    { urls: 'stun:stun.cloudflare.com:3478' },
    { urls: 'turn:openrelay.metered.ca:80', username: 'openrelayproject', credential: 'openrelayproject' },
    { urls: 'turn:openrelay.metered.ca:443', username: 'openrelayproject', credential: 'openrelayproject' },
    { urls: 'turn:openrelay.metered.ca:443?transport=tcp', username: 'openrelayproject', credential: 'openrelayproject' },
    { urls: 'turns:openrelay.metered.ca:443?transport=tcp', username: 'openrelayproject', credential: 'openrelayproject' }
  ];

  // ساخت خودکار اعتبارنامهٔ TURN با static auth (کلید عمومی Open Relay) در کنار لیست بالا
  function buildIceServers() {
    return Promise.resolve().then(function () {
      if (!window.crypto || !crypto.subtle || typeof TextEncoder === 'undefined') return ST.iceServers;
      const secret = 'openrelayprojectsecret';
      const ts = Math.floor(Date.now() / 1000) + 12 * 3600;
      const username = ts + ':hamahang';
      const enc = new TextEncoder();
      return crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-1' }, false, ['sign'])
        .then(function (key) { return crypto.subtle.sign('HMAC', key, enc.encode(username)); })
        .then(function (sig) {
          let bin = '';
          new Uint8Array(sig).forEach(function (b) { bin += String.fromCharCode(b); });
          const credential = btoa(bin);
          const list = ICE_SERVERS.slice();
          list.push({ urls: 'turn:staticauth.openrelay.metered.ca:80', username: username, credential: credential });
          list.push({ urls: 'turn:staticauth.openrelay.metered.ca:443', username: username, credential: credential });
          list.push({ urls: 'turn:staticauth.openrelay.metered.ca:443?transport=tcp', username: username, credential: credential });
          ST.iceServers = list;
          return list;
        });
    }).catch(function () { return ST.iceServers; });
  }
  function currentIceServers() {
    return (ST.iceServers && ST.iceServers.length) ? ST.iceServers : ICE_SERVERS;
  }

  const ST = {
    joined: false,
    room: null,
    selfId: null,
    rooms: [],
    micOn: false,
    camOn: false,
    sharing: false,
    hand: false,
    pendingMicReq: false,
    micGain: 1,
    micBoost: false,
    zeroDelay: false,
    denoise: true,
    denoiseLevel: 60,
    enhance: false,
    micDeviceId: '',
    speakerDeviceId: '',
    micPipeline: null,
    rawMic: null,
    camTrack: null,
    screenTrack: null,
    relayCap: null,
    relayAcc: null,
    relayRecv: {},
    relayPeers: {},
    audioCtx: null,
    localVideoEl: null,
    peers: {},
    peerPrefs: {},
    knownPeers: {},
    peerRetries: {},
    peerSeen: {},
    iceServers: null,
    micRequests: {},
    settings: { micMode: 'open' },
    panel: 'people',
    sideOpen: false,
    draft: '',
    rejoining: false,
    dropTimer: 0,
    speakingAt: 0,
    quality: 'good',
    lastSentQuality: '',
    localPeerQuality: {},
    lastCount: 0,
    needsTapNotified: false,
    timers: { hb: 0, tick: 0, speak: 0, relay: 0 },
    screenSupported: !!(navigator.mediaDevices && navigator.mediaDevices.getDisplayMedia),
    webrtcSupported: !!window.RTCPeerConnection,
    speakerSupported: !!(window.HTMLMediaElement && typeof HTMLMediaElement.prototype.setSinkId === 'function')
  };

  let sinkEl = null;

  function loadAudioPrefs() {
    try {
      const p = JSON.parse(localStorage.getItem(AUDIO_PREF_KEY) || '{}') || {};
      if (typeof p.micGain === 'number') ST.micGain = Math.max(0, Math.min(2.5, p.micGain));
      if (typeof p.micBoost === 'boolean') ST.micBoost = p.micBoost;
      if (typeof p.denoiseLevel === 'number') ST.denoiseLevel = Math.max(0, Math.min(100, p.denoiseLevel));
      else if (typeof p.denoise === 'boolean' && !p.denoise) ST.denoiseLevel = 0;
      if (typeof p.enhance === 'boolean') ST.enhance = p.enhance;
      if (typeof p.zeroDelay === 'boolean') ST.zeroDelay = p.zeroDelay;
      if (typeof p.micDeviceId === 'string') ST.micDeviceId = p.micDeviceId;
      if (typeof p.speakerDeviceId === 'string') ST.speakerDeviceId = p.speakerDeviceId;
    } catch (e) { /* ignore */ }
  }
  function saveAudioPrefs() {
    try {
      localStorage.setItem(AUDIO_PREF_KEY, JSON.stringify({
        micGain: ST.micGain, micBoost: ST.micBoost, denoiseLevel: ST.denoiseLevel,
        enhance: ST.enhance, zeroDelay: ST.zeroDelay, micDeviceId: ST.micDeviceId, speakerDeviceId: ST.speakerDeviceId
      }));
    } catch (e) { /* ignore */ }
  }
  loadAudioPrefs();

  function send(obj) { try { return db.wsSend(obj); } catch (e) { return false; } }
  function currentView() { return MR.app && MR.app.state ? MR.app.state.view : null; }
  function isGaming() { return !!(MR.gaming && MR.gaming.on); }
  function denoiseActive() { return ST.denoiseLevel > 0; }
  function gateThreshold() { return 0.003 + (ST.denoiseLevel / 100) * 0.016; }
  function hpFreq() { return 40 + (ST.denoiseLevel / 100) * 130; }
  function lpFreq() { return 9000 - (ST.denoiseLevel / 100) * 3000; }
  let gateOpenUntil = 0;
  let agcValue = 1;

  // =========================================================================
  // audio helpers (unlock + persistent sink + speaker output)
  // =========================================================================
  function audioSink() {
    if (!sinkEl) {
      sinkEl = document.createElement('div');
      sinkEl.id = 'meetAudioSinks';
      sinkEl.style.cssText = 'position:fixed;width:0;height:0;overflow:hidden;opacity:0;pointer-events:none;';
      document.body.appendChild(sinkEl);
    }
    return sinkEl;
  }

  function ensureMeetAudioSync() {
    if (!ST.audioCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      try { ST.audioCtx = new AC({ latencyHint: 'interactive' }); } catch (e) { return null; }
    }
    return ST.audioCtx;
  }

  async function ensureMeetAudio() {
    const ctx = ensureMeetAudioSync();
    if (!ctx) throw new Error('Web Audio در این مرورگر پشتیبانی نمی‌شود.');
    if (ctx.state === 'suspended') {
      try { await ctx.resume(); } catch (e) { /* ignore */ }
    }
    return ctx;
  }

  function notifyNeedsTap() {
    if (ST.needsTapNotified) return;
    ST.needsTapNotified = true;
    U.toast('برای پخش صدای جلسه یک بار روی صفحه بزن.', 'info');
  }

  function retryPlayMedia() {
    Object.keys(ST.peers).forEach(function (uid) {
      const p = ST.peers[uid];
      if (p && p.audioEl) {
        try {
          const pr = p.audioEl.play();
          if (pr && pr.catch) pr.catch(function () { notifyNeedsTap(); });
        } catch (e) { /* ignore */ }
      }
    });
    try {
      if (ST.localVideoEl && ST.localVideoEl.srcObject) {
        const pr = ST.localVideoEl.play();
        if (pr && pr.catch) pr.catch(function () {});
      }
    } catch (e) { /* ignore */ }
  }

  function afterAudioUnlocked() {
    if (!ST.joined) return;
    ensurePipelineTrack();
    attachAllAnalysers();
    Object.keys(ST.peers).forEach(function (uid) {
      routePeerAudio(ST.peers[uid]);
      if (ST.peers[uid] && ST.peers[uid].relay) ensureRelayCapture();
    });
    retryPlayMedia();
  }

  function unlockAudio() {
    const ctx = ensureMeetAudioSync();
    if (ctx && ctx.state === 'suspended') {
      try {
        const p = ctx.resume();
        if (p && p.then) p.then(afterAudioUnlocked).catch(function () {});
      } catch (e) { /* ignore */ }
    }
    afterAudioUnlocked();
    setTimeout(afterAudioUnlocked, 350);
  }

  document.addEventListener('pointerdown', function () { if (ST.joined) unlockAudio(); }, { passive: true });
  document.addEventListener('touchstart', function () { if (ST.joined) unlockAudio(); }, { passive: true });
  document.addEventListener('visibilitychange', function () {
    if (document.hidden || !ST.joined) return;
    unlockAudio();
    send({ t: 'meet:heartbeat' });
    attachAllAnalysers();
    retryPlayMedia();
  });

  function applySpeakerToAll() {
    const id = ST.speakerDeviceId || '';
    const els = [];
    Object.keys(ST.peers).forEach(function (uid) {
      const p = ST.peers[uid];
      if (p && p.audioEl) els.push(p.audioEl);
    });
    try { const mus = MR.player && MR.player._audio; if (mus) els.push(mus); } catch (e) { /* ignore */ }
    els.forEach(function (el) {
      if (el && typeof el.setSinkId === 'function') {
        try { const pr = el.setSinkId(id); if (pr && pr.catch) pr.catch(function () {}); } catch (e) { /* ignore */ }
      }
    });
  }

  // =========================================================================
  // state helpers
  // =========================================================================
  function participantById(id) {
    const r = ST.room;
    if (!r) return null;
    return (r.participants || []).find(function (p) { return p.userId === id; }) || null;
  }
  function meParticipant() { return participantById(ST.selfId); }
  function isHost() { return !!(ST.room && ST.room.hostId === ST.selfId); }
  function peerPref(uid) {
    if (!ST.peerPrefs[uid]) ST.peerPrefs[uid] = { volume: 1, muted: false };
    return ST.peerPrefs[uid];
  }
  function qLabel(q) { return q === 'poor' ? 'ضعیف' : (q === 'fair' ? 'متوسط' : 'خوب'); }

  // =========================================================================
  // rendering
  // =========================================================================
  let renderScheduled = false;
  function scheduleRender() {
    if (renderScheduled) return;
    renderScheduled = true;
    requestAnimationFrame(function () {
      renderScheduled = false;
      if (currentView() !== 'didar') return;
      const active = document.activeElement;
      const chatFocused = !!(active && active.id === 'meetChatInput');
      if (chatFocused) ST.draft = active.value;
      const dragging = !!(active && active.matches && active.matches('input[type="range"]'));
      if (dragging) return;
      renderView();
      if (chatFocused) {
        const inp = document.getElementById('meetChatInput');
        if (inp) { inp.focus(); inp.value = ST.draft || ''; }
      }
      if (MR.mediacontrol && MR.mediacontrol.refresh) MR.mediacontrol.refresh();
    });
  }

  function renderView() {
    const main = document.getElementById('main');
    if (!main) return;
    if (ST.joined && ST.room) renderRoom(main);
    else renderLobby(main);
  }

  function requestRooms(force) {
    const now = Date.now();
    if (!force && requestRooms._last && now - requestRooms._last < 900) return;
    requestRooms._last = now;
    send({ t: 'meet:list' });
  }

  function renderLobby(main) {
    const rooms = ST.rooms || [];
    const cards = rooms.length ? rooms.map(function (r) {
      return '<article class="meet-room-card">' +
        '<h3>' + U.esc(r.title) + '</h3>' +
        '<div class="meet-room-meta">' +
          '<span class="meet-pill live">' + icon('users', 11) + ' ' + r.count + ' نفر</span>' +
          '<span class="meet-code">' + U.esc(r.id) + '</span>' +
          (r.hostName ? '<span>میزبان: ' + U.esc(r.hostName) + '</span>' : '') +
        '</div>' +
        '<button type="button" class="btn btn-primary btn-sm" data-action="didar-join" data-room-id="' + U.esc(r.id) + '">' + icon('video', 15) + ' ورود به جلسه</button>' +
        '</article>';
    }).join('') : '<div class="empty-panel" style="grid-column:1/-1"><div class="big">🎥</div>جلسهٔ فعالی نیست.<br>یک جلسهٔ جدید بساز و کدش را با دوست‌هات به اشتراک بگذار.</div>';

    main.innerHTML =
      MR.shell.headerHTML({ icon: 'video', title: 'دیدار', topic: 'جلسهٔ صوتی/تصویری و اشتراک صفحه' }) +
      '<div class="meet-view"><div class="meet-lobby">' +
        '<section class="meet-lobby-hero">' +
          '<h2>دیدار — جلسهٔ زندهٔ هم‌آهنگ 🎥</h2>' +
          '<p>مثل یک میت تصویری: با اعضا صحبت کن، دوربین و میکروفون را روشن کن، صفحه را به اشتراک بگذار و صدای هر عضو را جدا کم یا زیاد کن. صدای موسیقی گروه قطع نمی‌شود و با صدای جلسه ترکیب می‌شود، و اگر به صفحه یا برنامهٔ دیگری بروی جلسه و پخش ادامه دارد.</p>' +
          '<div class="meet-hero-actions">' +
            '<button type="button" class="btn btn-primary btn-lg" data-action="didar-create">' + icon('video', 18) + ' ساخت جلسهٔ جدید</button>' +
            '<div class="meet-join-row">' +
              '<input id="meetJoinCode" maxlength="6" placeholder="کد جلسه" autocomplete="off" aria-label="کد جلسه">' +
              '<button type="button" class="btn btn-ghost" data-action="didar-join-code">' + icon('invite', 16) + ' ورود با کد</button>' +
            '</div>' +
            '<button type="button" class="icon-btn" data-action="didar-refresh" title="تازه‌سازی فهرست">' + icon('repeat', 18) + '</button>' +
          '</div>' +
        '</section>' +
        '<div class="section-head"><h3>' + icon('radio', 18) + ' جلسه‌های فعال <span class="count-pill">' + rooms.length + '</span></h3>' +
        '<span class="sec-sub">اطلاعات جلسه‌ها ۵ دقیقه بعد از پایان یا قطع ارتباط خودکار پاک می‌شود</span></div>' +
        '<div class="meet-rooms">' + cards + '</div>' +
      '</div></div>';

    const inp = document.getElementById('meetJoinCode');
    if (inp) inp.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); actions['didar-join-code'](); }
    });
    requestRooms();
  }

  function tileHTML(p) {
    const isSelf = p.userId === ST.selfId;
    const hasVideo = isSelf ? (ST.camOn || ST.sharing) : (p.cam || p.screen);
    const avUser = { id: p.userId, displayName: p.name, color: p.color, avatarEmoji: p.avatar };
    const micOff = !p.mic;
    const waiting = !p.micAllowed && ST.room.micMode === 'approval' && !isSelf && !p.host;
    const q = p.quality || 'good';
    let icos = '';
    icos += '<span class="meet-tile-ico ' + (micOff ? 'off' : '') + '" title="' + (micOff ? 'میکروفون بسته' : 'میکروفون باز') + '">' + icon(micOff ? 'micOff' : 'mic', 14) + '</span>';
    if (p.hand) icos += '<span class="meet-tile-ico hand" title="دست بالا">✋</span>';
    if (waiting) icos += '<span class="meet-tile-ico wait" title="در انتظار اجازهٔ میزبان">' + icon('lock', 13) + '</span>';
    return '<div class="meet-tile ' + (isSelf ? 'self ' : '') + (p.screen ? 'sharing ' : '') + (hasVideo ? '' : 'no-video') + '" data-user-id="' + U.esc(p.userId) + '">' +
      (p.screen ? '<span class="meet-share-tag">' + (isSelf ? 'در حال اشتراک صفحه' : 'اشتراک صفحه') + '</span>' : '') +
      '<span class="meet-tile-q ' + q + '" data-q-user="' + U.esc(p.userId) + '" title="کیفیت اتصال: ' + qLabel(q) + '"></span>' +
      '<div class="meet-video-slot" data-video-slot="' + U.esc(p.userId) + '" style="position:absolute;inset:0"></div>' +
      (hasVideo ? '' : U.avatarHTML(avUser, 'xl', { cls: 'meet-avatar' })) +
      '<div class="meet-tile-foot"><span class="meet-tile-name">' + U.esc(p.name) + (isSelf ? ' (تو)' : '') + (p.host ? ' 👑' : '') + '</span>' + icos + '</div>' +
      '</div>';
  }

  function escAttr(s) { return String(s == null ? '' : s).replace(/\\/g, '\\\\').replace(/"/g, '\\"'); }

  function mountVideos() {
    if (!ST.room) return;
    const selfSlot = document.querySelector('[data-video-slot="' + escAttr(ST.selfId) + '"]');
    if (selfSlot) {
      if (!ST.localVideoEl) {
        const v = document.createElement('video');
        v.autoplay = true; v.playsInline = true; v.muted = true; v.setAttribute('playsinline', '');
        v.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;object-fit:cover;background:#05060f;';
        ST.localVideoEl = v;
      }
      const track = ST.sharing && ST.screenTrack ? ST.screenTrack : (ST.camOn && ST.camTrack ? ST.camTrack : null);
      if (track) {
        const stream = new MediaStream([track]);
        if (ST.localVideoEl.srcObject !== stream) ST.localVideoEl.srcObject = stream;
        ST.localVideoEl.style.display = '';
        ST.localVideoEl.style.objectFit = ST.sharing ? 'contain' : 'cover';
        try { const pr = ST.localVideoEl.play(); if (pr && pr.catch) pr.catch(function () {}); } catch (e) { /* ignore */ }
        if (ST.localVideoEl.parentNode !== selfSlot) { selfSlot.innerHTML = ''; selfSlot.appendChild(ST.localVideoEl); }
      } else if (ST.localVideoEl && ST.localVideoEl.parentNode) {
        try { ST.localVideoEl.pause(); } catch (e) { /* ignore */ }
        ST.localVideoEl.srcObject = null;
        ST.localVideoEl.remove();
      }
    }
    Object.keys(ST.peers).forEach(function (uid) {
      const peer = ST.peers[uid];
      const slot = document.querySelector('[data-video-slot="' + escAttr(uid) + '"]');
      if (!slot || !peer.videoEl) return;
      const p = participantById(uid);
      const show = !!(p && (p.cam || p.screen)) && !!peer.hasVideo;
      if (show) {
        peer.videoEl.style.display = '';
        peer.videoEl.style.objectFit = (p && p.screen) ? 'contain' : 'cover';
        if (peer.videoEl.parentNode !== slot) { slot.innerHTML = ''; slot.appendChild(peer.videoEl); }
      } else {
        peer.videoEl.style.display = 'none';
      }
    });
  }

  function controlsHTML() {
    const me = meParticipant();
    const allowed = !!(me && me.micAllowed);
    const approval = ST.room && ST.room.micMode === 'approval';
    const reqCount = isHost() ? Object.keys(ST.micRequests).length : 0;
    let micCls = 'meet-ctl ' + (ST.micOn ? 'active' : 'off');
    if (ST.pendingMicReq && !ST.micOn) micCls += ' waiting';
    const micTitle = ST.micOn ? 'بستن میکروفون' : (approval && !allowed ? 'درخواست باز کردن میکروفون از میزبان' : 'باز کردن میکروفون');
    const micLabel = ST.micOn ? 'میکروفون' : (ST.pendingMicReq ? 'در انتظار' : (approval && !allowed ? 'درخواست میکروفون' : 'میکروفون'));
    return '' +
      '<button type="button" class="' + micCls + '" data-action="meet-toggle-mic" title="' + micTitle + '">' +
        '<span class="meet-ctl-ico">' + icon(ST.micOn ? 'mic' : 'micOff', 20) + '</span><span class="meet-ctl-label">' + micLabel + '</span></button>' +
      '<button type="button" class="meet-ctl ' + (ST.camOn ? 'active' : 'off') + '" data-action="meet-toggle-cam" title="' + (ST.camOn ? 'خاموش کردن دوربین' : 'روشن کردن دوربین') + '">' +
        '<span class="meet-ctl-ico">' + icon(ST.camOn ? 'video' : 'videoOff', 20) + '</span><span class="meet-ctl-label">دوربین</span></button>' +
      '<button type="button" class="meet-ctl ' + (ST.sharing ? 'active' : '') + '" data-action="meet-toggle-screen" title="' + (ST.screenSupported ? 'اشتراک صفحه' : 'اشتراک صفحه در این دستگاه پشتیبانی نمی‌شود') + '" ' + (ST.screenSupported ? '' : 'disabled') + '>' +
        '<span class="meet-ctl-ico">' + icon(ST.sharing ? 'screenOff' : 'screen', 20) + '</span><span class="meet-ctl-label">اشتراک صفحه</span></button>' +
      '<button type="button" class="meet-ctl ' + (ST.hand ? 'active' : '') + '" data-action="meet-toggle-hand" title="بالا بردن دست">' +
        '<span class="meet-ctl-ico">' + icon('hand', 20) + '</span><span class="meet-ctl-label">دست</span></button>' +
      '<button type="button" class="meet-ctl ' + (ST.zeroDelay ? 'active' : '') + '" data-action="meet-toggle-zerodelay" title="Zero Delay Game Mode — کمترین تأخیر صدا برای بازی (بهترین نتیجه با هدفون)">' +
        '<span class="meet-ctl-ico">' + icon('zap', 20) + '</span><span class="meet-ctl-label">Zero Delay</span></button>' +
      '<button type="button" class="meet-ctl ' + (ST.panel === 'people' && ST.sideOpen ? 'active' : '') + '" data-action="meet-toggle-panel" data-panel="people" title="اعضای جلسه">' +
        '<span class="meet-ctl-ico">' + icon('users', 20) + '</span><span class="meet-ctl-label">اعضا</span>' + (reqCount ? '<span class="meet-ctl-badge">' + reqCount + '</span>' : '') + '</button>' +
      '<button type="button" class="meet-ctl ' + (ST.panel === 'chat' && ST.sideOpen ? 'active' : '') + '" data-action="meet-toggle-panel" data-panel="chat" title="گفتگوی متنی">' +
        '<span class="meet-ctl-ico">' + icon('smile', 20) + '</span><span class="meet-ctl-label">گفتگو</span></button>' +
      '<button type="button" class="meet-ctl" data-action="meet-open-settings" title="تنظیمات، دستگاه‌ها و اجازه‌های جلسه">' +
        '<span class="meet-ctl-ico">' + icon('settings', 20) + '</span><span class="meet-ctl-label">تنظیمات</span></button>' +
      '<button type="button" class="meet-ctl danger" data-action="meet-leave" title="خروج از جلسه">' +
        '<span class="meet-ctl-ico">' + icon('leave', 20) + '</span><span class="meet-ctl-label">خروج</span></button>';
  }

  function personRowHTML(p) {
    const isSelf = p.userId === ST.selfId;
    const pref = peerPref(p.userId);
    const hostP = p.host || p.userId === ST.room.hostId;
    const waiting = !p.micAllowed && ST.room.micMode === 'approval';
    const requested = !!ST.micRequests[p.userId];
    const q = p.quality || 'good';
    let controls = '';
    if (isHost() && !isSelf) {
      if (!p.micAllowed || requested) controls += '<button type="button" class="meet-mini-btn grant" data-action="meet-peer-grant" data-user-id="' + U.esc(p.userId) + '" title="دادن اجازهٔ میکروفون">' + icon('check', 12) + ' اجازه</button>';
      if (p.mic && !hostP) controls += '<button type="button" class="meet-mini-btn" data-action="meet-peer-mute" data-user-id="' + U.esc(p.userId) + '" title="بستن میکروفون این عضو">' + icon('micOff', 14) + '</button>';
      if (!hostP) controls += '<button type="button" class="meet-mini-btn danger" data-action="meet-peer-kick" data-user-id="' + U.esc(p.userId) + '" title="اخراج از جلسه">' + icon('x', 14) + '</button>';
    }
    let sub = isSelf ? 'تو' : (p.screen ? 'در حال اشتراک صفحه' : (p.cam ? 'دوربین روشن' : (p.mic ? 'میکروفون باز' : 'میکروفون بسته')));
    if (waiting) sub = requested ? 'درخواست میکروفون داده — منتظر اجازهٔ میزبان' : 'میکروفون فقط با اجازهٔ میزبان';
    if (p.hand) sub += ' • ✋ دست بالا';

    let selfAudio = '';
    if (isSelf) {
      const gainPct = Math.round(ST.micGain * 100);
      const dnPct = Math.round(ST.denoiseLevel);
      selfAudio =
        '<div class="meet-self-audio">' +
          '<div class="meet-audio-line"><span>صدای میکروفون</span>' +
            '<input type="range" class="range" data-self-mic-gain min="0" max="250" step="5" value="' + gainPct + '" style="--fill:' + Math.round(gainPct / 2.5) + '%" aria-label="صدای میکروفون">' +
            '<b data-self-gain-val>' + gainPct + '%</b></div>' +
          '<div class="meet-audio-line"><span>حذف نویز (Denoise)</span>' +
            '<input type="range" class="range" data-self-denoise min="0" max="100" step="5" value="' + dnPct + '" style="--fill:' + dnPct + '%" aria-label="میزان حذف نویز">' +
            '<b data-self-denoise-val>' + dnPct + '%</b></div>' +
          '<div class="meet-self-chips">' +
            '<button type="button" class="meet-chip-btn ' + (ST.micBoost ? 'on' : '') + '" data-action="meet-toggle-micboost" title="فشرده‌سازی و تقویت صدای میکروفون">' + icon('volume', 13) + ' Voice Boost</button>' +
            '<button type="button" class="meet-chip-btn ' + (ST.enhance ? 'on' : '') + '" data-action="meet-toggle-enhance" title="بهبود کیفیت و شفافیت صدا">' + icon('sparkles', 13) + ' بهبود کیفیت صدا</button>' +
          '</div>' +
        '</div>';
    }

    return '<div class="meet-person">' +
      '<div class="meet-person-head">' + U.avatarHTML({ id: p.userId, displayName: p.name, color: p.color, avatarEmoji: p.avatar }, 'sm') +
        '<span class="meet-person-name">' + U.esc(p.name) + (isSelf ? ' (تو)' : '') + (hostP ? ' <span class="meet-pill live" style="padding:1px 6px;font-size:9px">میزبان</span>' : '') + '</span>' +
        '<i class="meet-q-dot ' + q + '" data-q-user="' + U.esc(p.userId) + '" title="کیفیت اتصال: ' + qLabel(q) + '"></i>' +
        (p.mic ? '<span style="display:inline-flex;color:#9df2b6">' + icon('mic', 14) + '</span>' : '<span style="display:inline-flex;color:#ff8a80">' + icon('micOff', 14) + '</span>') +
        controls +
      '</div>' +
      '<div class="meet-person-sub">' + sub + '</div>' +
      (!isSelf ? '<div class="meet-person-vol">' +
        '<button type="button" class="meet-mini-btn" data-action="meet-peer-sound" data-user-id="' + U.esc(p.userId) + '" title="' + (pref.muted ? 'پخش صدای این عضو' : 'بی‌صدا کردن این عضو') + '">' + icon(pref.muted ? 'volumeX' : 'volume', 14) + '</button>' +
        '<input type="range" class="range" data-meet-vol="' + U.esc(p.userId) + '" min="0" max="200" step="5" value="' + Math.round(pref.volume * 100) + '" style="--fill:' + Math.round(pref.volume * 50) + '%" aria-label="صدای ' + U.esc(p.name) + ' (تا ۲۰۰٪ تقویت)">' +
        '<span class="meet-vol-val" data-meet-vol-val="' + U.esc(p.userId) + '">' + Math.round(pref.volume * 100) + '%</span>' +
      '</div>' : '') +
      selfAudio +
      '</div>';
  }

  function chatPanelHTML() {
    const now = Date.now();
    const msgs = ((ST.room && ST.room.chat) || []).filter(function (m) { return now - m.at < CHAT_TTL; });
    const list = msgs.length ? msgs.map(function (m) {
      return '<div class="meet-chat-msg ' + (m.userId === ST.selfId ? 'mine' : '') + '">' +
        '<strong>' + (m.system ? 'سیستم' : U.esc(m.name)) + '</strong>' + U.esc(m.text) + '</div>';
    }).join('') : '<div class="meet-note">پیامی نیست؛ پیام‌ها ۵ دقیقه بعد از ارسال خودکار پاک می‌شوند.</div>';
    return '<div class="meet-chat-list" id="meetChatList">' + list + '</div>' +
      '<form class="meet-chat-form" id="meetChatForm" autocomplete="off">' +
        '<input id="meetChatInput" maxlength="500" placeholder="پیام کوتاه به جلسه…">' +
        '<button type="submit" class="meet-mini-btn" title="ارسال">' + icon('send', 15) + '</button>' +
      '</form>';
  }

  function renderRoom(main) {
    const room = ST.room;
    if (!room) { renderLobby(main); return; }
    const parts = (room.participants || []).slice().sort(function (a, b) { return (b.host ? 1 : 0) - (a.host ? 1 : 0); });
    const tiles = parts.map(tileHTML).join('');
    const reqCount = isHost() ? Object.keys(ST.micRequests).length : 0;
    const selfQ = ST.quality || 'good';
    const muteAllBtn = isHost()
      ? '<button type="button" class="btn btn-ghost btn-sm meet-mute-all" data-action="meet-mute-all">' + icon('micOff', 14) + ' قطع صدای همه</button>'
      : '';
    const sideBody = ST.panel === 'chat'
      ? chatPanelHTML()
      : (muteAllBtn +
        '<div class="meet-note">صدای جلسه و موسیقی گروه با هم پخش می‌شوند و همدیگر را قطع نمی‌کنند. صدای هر عضو را جدا (تا ۲۰۰٪) تنظیم کن؛ میکروفون، دینویز و کیفیت صدای خودت را در کارت خودت ببین.</div>' +
        parts.map(personRowHTML).join(''));
    main.innerHTML =
      MR.shell.headerHTML({ icon: 'video', title: 'دیدار', topic: room.title }) +
      '<div class="meet-view">' +
        '<div class="meet-top">' +
          '<div class="meet-top-title"><h2>' + U.esc(room.title) + '</h2>' +
            '<span class="meet-code" title="کد جلسه">' + U.esc(room.id) + '</span>' +
            '<button type="button" class="meet-mini-btn" data-action="meet-copy-code" title="کپی کد جلسه">' + icon('copy', 13) + '</button>' +
          '</div>' +
          '<span class="meet-pill live">' + icon('users', 12) + ' ' + parts.length + ' نفر</span>' +
          '<span class="meet-pill meet-q-pill" title="کیفیت اتصال تو"><i class="meet-q-dot ' + selfQ + '" data-self-q></i> کیفیت اتصال: <b data-self-q-text>' + qLabel(selfQ) + '</b></span>' +
          '<span class="meet-pill optional">' + (room.micMode === 'approval' ? 'میکروفون با اجازهٔ میزبان' : 'میکروفون آزاد برای همه') + '</span>' +
          '<span class="meet-pill optional warn" title="اطلاعات جلسه ۵ دقیقه بعد از پایان یا بی‌فعالیتی خودکار پاک می‌شود">' + icon('clock', 12) + ' پاک‌سازی ۵ دقیقه‌ای</span>' +
        '</div>' +
        '<div class="meet-stage">' +
          '<div class="meet-grid" id="meetGrid">' + tiles + '</div>' +
          '<div class="meet-side ' + (ST.sideOpen ? 'open ' : '') + '" id="meetSide">' +
            '<div class="meet-tabs">' +
              '<button type="button" class="meet-tab ' + (ST.panel === 'people' ? 'active' : '') + '" data-action="meet-toggle-panel" data-panel="people">' + icon('users', 14) + ' اعضا (' + parts.length + ')' + (reqCount ? '<span class="meet-badge-mini">' + reqCount + '</span>' : '') + '</button>' +
              '<button type="button" class="meet-tab ' + (ST.panel === 'chat' ? 'active' : '') + '" data-action="meet-toggle-panel" data-panel="chat">' + icon('smile', 14) + ' گفتگو</button>' +
            '</div>' +
            '<div class="meet-side-body" id="meetSideBody">' + sideBody + '</div>' +
          '</div>' +
        '</div>' +
        '<div class="meet-controls">' + controlsHTML() + '</div>' +
      '</div>';
    mountVideos();
    wireRoomInputs();
    updateSpeakingUI();
    updateQualityUI();
  }

  function wireRoomInputs() {
    const chatForm = document.getElementById('meetChatForm');
    if (chatForm) {
      const inp = document.getElementById('meetChatInput');
      if (inp) {
        inp.value = ST.draft || '';
        inp.addEventListener('input', function () { ST.draft = inp.value; });
      }
      chatForm.addEventListener('submit', function (e) {
        e.preventDefault();
        const text = inp ? inp.value.trim() : '';
        if (!text) return;
        send({ t: 'meet:chat', text: text });
        ST.draft = '';
        if (inp) inp.value = '';
      });
    }
    document.querySelectorAll('[data-meet-vol]').forEach(function (el) {
      const setFill = function () {
        const v = Number(el.value) || 0;
        el.style.setProperty('--fill', Math.round(Math.min(100, v / 2)) + '%');
      };
      setFill();
      el.addEventListener('input', function () {
        const uid = el.dataset.meetVol;
        const v = Math.max(0, Math.min(2, (Number(el.value) || 0) / 100));
        setPeerVolume(uid, v);
        setFill();
        const val = document.querySelector('[data-meet-vol-val="' + escAttr(uid) + '"]');
        if (val) val.textContent = Math.round(v * 100) + '%';
      });
    });
    const gainEl = document.querySelector('[data-self-mic-gain]');
    if (gainEl) {
      const setGFill = function () { gainEl.style.setProperty('--fill', Math.round((Number(gainEl.value) || 0) / 2.5) + '%'); };
      setGFill();
      gainEl.addEventListener('input', function () {
        ST.micGain = Math.max(0, Math.min(2.5, (Number(gainEl.value) || 0) / 100));
        const lbl = document.querySelector('[data-self-gain-val]');
        if (lbl) lbl.textContent = Math.round(ST.micGain * 100) + '%';
        setGFill();
        if (ST.micPipeline) {
          try { ST.micPipeline.gain.gain.value = ST.micGain * (ST.micBoost ? 1.8 : 1); } catch (e) { /* ignore */ }
        }
        saveAudioPrefs();
      });
    }
    const dnEl = document.querySelector('[data-self-denoise]');
    if (dnEl) {
      const setDFill = function () { dnEl.style.setProperty('--fill', Math.round(Number(dnEl.value) || 0) + '%'); };
      setDFill();
      dnEl.addEventListener('input', function () {
        ST.denoiseLevel = Math.max(0, Math.min(100, Number(dnEl.value) || 0));
        const lbl = document.querySelector('[data-self-denoise-val]');
        if (lbl) lbl.textContent = ST.denoiseLevel + '%';
        setDFill();
        if (ST.micPipeline) {
          try {
            ST.micPipeline.hp.frequency.value = denoiseActive() ? hpFreq() : 20;
            ST.micPipeline.lp.frequency.value = denoiseActive() ? lpFreq() : 20000;
          } catch (e) { /* ignore */ }
        }
        saveAudioPrefs();
      });
    }
  }

  // =========================================================================
  // speaking indicator (mic animation) + noise gate
  // =========================================================================
  const rmsBuf = new Uint8Array(256);
  function rmsOf(analyser) {
    if (!analyser) return 0;
    try {
      const arr = rmsBuf.length === analyser.fftSize ? rmsBuf : new Uint8Array(analyser.fftSize);
      analyser.getByteTimeDomainData(arr);
      let sum = 0;
      for (let i = 0; i < arr.length; i++) { const v = (arr[i] - 128) / 128; sum += v * v; }
      return Math.sqrt(sum / arr.length);
    } catch (e) { return 0; }
  }

  function speakLoop() {
    if (!ST.joined) return;
    const now = Date.now();
    let localRms = 0;
    if (ST.micPipeline && ST.micPipeline.an) localRms = rmsOf(ST.micPipeline.an);
    if (ST.micOn && localRms > 0.03) ST.speakingAt = now;
    const p = ST.micPipeline;
    if (p) {
      const ctx = ST.audioCtx;
      // گیت نویز با نگه‌دارندهٔ کوتاه تا انتهای کلمات بریده نشود
      if (localRms > gateThreshold()) gateOpenUntil = now + 380;
      const gateTarget = (denoiseActive() && now > gateOpenUntil) ? 0.16 : 1;
      try {
        const g = p.gate.gain;
        if (ctx && typeof g.setTargetAtTime === 'function') g.setTargetAtTime(gateTarget, ctx.currentTime, gateTarget < 1 ? 0.09 : 0.03);
        else g.value = gateTarget;
      } catch (e) { /* ignore */ }
      // تقویت خودکار (AGC): میکروفون‌های کم‌صدا (مثل بعضی میکروفون‌های کامپیوتر) را بالا می‌آورد
      if (ST.micOn && p.agc) {
        try {
          if (localRms > 0.006) {
            const desired = Math.max(0.55, Math.min(5, 0.13 / localRms));
            agcValue += (desired - agcValue) * 0.09;
          } else {
            agcValue += (1 - agcValue) * 0.01;
          }
          const g2 = p.agc.gain;
          if (ctx && typeof g2.setTargetAtTime === 'function') g2.setTargetAtTime(agcValue, ctx.currentTime, 0.12);
          else g2.value = agcValue;
        } catch (e) { /* ignore */ }
      }
      // بررسی زنده بودن مسیر پردازش: اگر خروجی پردازش‌شده (گین/دنویز/بوست) واقعاً صدا نداشت،
      // ترک خام میکروفون فرستاده می‌شود تا صدا قطع نشود
      if (ST.micOn && p.outAn && !p.forceRaw) {
        const gainAmt = ST.micGain * (ST.micBoost ? 1.8 : 1);
        if (ctx && ctx.state === 'running' && gainAmt > 0.05) {
          const outRms = rmsOf(p.outAn);
          if (localRms > 0.04 && outRms < 0.0015) {
            p.deadTicks = (p.deadTicks || 0) + 1;
            if (p.deadTicks >= 5) {
              p.forceRaw = true;
              ensurePipelineTrack();
              if (ST.relayCap) {
                destroyRelayCapture();
                if (Object.keys(ST.relayPeers).length) ensureRelayCapture();
              }
            }
          } else if (outRms > 0.004 || localRms < 0.02) {
            p.deadTicks = 0;
          }
        }
      }
    }
    Object.keys(ST.peers).forEach(function (uid) {
      const peer = ST.peers[uid];
      if (!peer.analyser) return;
      const r = rmsOf(peer.analyser);
      if (r > 0.026) peer.speakingAt = now;
    });
    updateSpeakingUI(now);
  }

  function updateSpeakingUI(now) {
    now = now || Date.now();
    const meSpeaking = !!(ST.micOn && now - (ST.speakingAt || 0) < 650);
    document.querySelectorAll('.meet-tile').forEach(function (el) {
      const uid = el.dataset.userId;
      let sp = false;
      if (uid === ST.selfId) sp = meSpeaking;
      else {
        const p = ST.peers[uid];
        sp = !!(p && now - (p.speakingAt || 0) < 650);
      }
      if (el.classList.contains('speaking') !== sp) el.classList.toggle('speaking', sp);
    });
    const micBtn = document.querySelector('[data-action="meet-toggle-mic"]');
    if (micBtn && micBtn.classList.contains('speaking') !== meSpeaking) micBtn.classList.toggle('speaking', meSpeaking);
  }

  // =========================================================================
  // connection quality (green / yellow / red) for self and every member
  // =========================================================================
  function classifyQuality(rtt, loss) {
    if ((rtt != null && rtt > 0.45) || loss > 0.08) return 'poor';
    if ((rtt != null && rtt > 0.2) || loss > 0.03) return 'fair';
    return 'good';
  }

  let qRunning = false;
  async function evaluateQuality() {
    if (qRunning || !ST.joined) return;
    qRunning = true;
    try {
      const uids = Object.keys(ST.peers);
      let sumRtt = 0, nRtt = 0, maxLoss = 0, anyPeer = false;
      for (let i = 0; i < uids.length; i++) {
        const uid = uids[i];
        const peer = ST.peers[uid];
        if (!peer) continue;
        anyPeer = true;
        const cs = peer.pc.connectionState;
        if (cs === 'failed' || cs === 'disconnected') {
          ST.localPeerQuality[uid] = 'poor';
          continue;
        }
        try {
          const stats = await peer.pc.getStats();
          let rtt = null, loss = 0, audioIn = 0, audioOut = 0;
          stats.forEach(function (r) {
            if (r.type === 'candidate-pair' && r.state === 'succeeded' && r.nominated) {
              if (typeof r.currentRoundTripTime === 'number') rtt = r.currentRoundTripTime;
            }
            if (r.type === 'inbound-rtp' && (r.kind === 'audio' || r.mediaType === 'audio')) {
              const recv = r.packetsReceived || 0, lost = r.packetsLost || 0;
              if (recv + lost > 20) loss = Math.max(loss, lost / (recv + lost));
              audioIn = Math.max(audioIn, r.bytesReceived || 0);
            }
            if (r.type === 'outbound-rtp' && (r.kind === 'audio' || r.mediaType === 'audio')) {
              audioOut = Math.max(audioOut, r.bytesSent || 0);
            }
          });
          // اگر اتصال مستقیم «وصل» است ولی بسته‌های صوتی رد و بدل نمی‌شوند، صدا روی رله می‌رود
          const nowQ = Date.now();
          if (!peer.mediaProbe) peer.mediaProbe = { in: 0, out: 0, inAt: nowQ, outAt: nowQ };
          const mp = peer.mediaProbe;
          const inGrew = audioIn > mp.in, outGrew = audioOut > mp.out;
          if (inGrew) { mp.in = audioIn; mp.inAt = nowQ; }
          if (outGrew) { mp.out = audioOut; mp.outAt = nowQ; }
          if (ST.zeroDelay && ST.relayPeers[uid] && cs === 'connected') {
            // اگر اتصال مستقیم واقعاً صدا رد و بدل می‌کند، برای تأخیر کمتر به همان مسیر مستقیم برگرد
            if (inGrew || outGrew) peer.p2pGood = (peer.p2pGood || 0) + 1;
            else peer.p2pGood = 0;
            if (peer.p2pGood >= 2) { peer.p2pGood = 0; switchPeerToP2P(uid); }
          }
          if (cs === 'connected' && !ST.relayPeers[uid]) {
            const rp = participantById(uid);
            if (rp && rp.mic && nowQ - mp.inAt > 5500) enableRelayFor(uid);
            else if (ST.micOn && nowQ - mp.outAt > 5500) enableRelayFor(uid);
          }
          ST.localPeerQuality[uid] = classifyQuality(rtt, loss);
          if (rtt != null) { sumRtt += rtt; nRtt++; }
          maxLoss = Math.max(maxLoss, loss);
        } catch (e) { /* ignore */ }
      }
      let q;
      if (anyPeer) {
        q = classifyQuality(nRtt ? sumRtt / nRtt : null, maxLoss);
      } else {
        const wsR = db.getWsRtt ? db.getWsRtt() : 0;
        const open = db.isSocketOpen ? db.isSocketOpen() : true;
        q = !open ? 'poor' : (wsR > 700 ? 'poor' : (wsR > 250 ? 'fair' : 'good'));
      }
      ST.quality = q;
      if (q !== ST.lastSentQuality) {
        ST.lastSentQuality = q;
        send({ t: 'meet:update', quality: q, mic: ST.micOn, cam: ST.camOn, screen: ST.sharing, hand: ST.hand });
      }
      updateQualityUI();
    } finally {
      qRunning = false;
    }
  }

  function updateQualityUI() {
    const selfQ = ST.quality || 'good';
    document.querySelectorAll('[data-self-q]').forEach(function (el) {
      el.className = 'meet-q-dot ' + selfQ;
      const pill = el.closest('.meet-pill');
      if (pill) { const b = pill.querySelector('[data-self-q-text]'); if (b) b.textContent = qLabel(selfQ); }
    });
    document.querySelectorAll('[data-q-user]').forEach(function (el) {
      const uid = el.dataset.qUser;
      const p = participantById(uid);
      const q = uid === ST.selfId ? selfQ : ((p && p.quality) || 'good');
      const base = el.classList.contains('meet-tile-q') ? 'meet-tile-q' : 'meet-q-dot';
      el.className = base + ' ' + q;
      el.title = 'کیفیت اتصال: ' + qLabel(q);
    });
  }

  // =========================================================================
  // join / leave chime
  // =========================================================================
  function playTone(kind) {
    const ctx = ST.audioCtx;
    if (!ctx) return;
    try {
      if (ctx.state === 'suspended') { ctx.resume().catch(function () {}); }
      const now = ctx.currentTime;
      const seq = kind === 'leave' ? [[640, 0], [420, 0.16]] : [[520, 0], [790, 0.16]];
      seq.forEach(function (pair) {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = pair[0];
        g.gain.value = 0.0001;
        osc.connect(g); g.connect(ctx.destination);
        const t0 = now + pair[1];
        try {
          g.gain.setValueAtTime(0.0001, t0);
          g.gain.exponentialRampToValueAtTime(0.085, t0 + 0.03);
          g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.22);
        } catch (e) { /* ignore */ }
        osc.start(t0);
        osc.stop(t0 + 0.26);
      });
    } catch (e) { /* ignore */ }
  }

  // =========================================================================
  // meet room state events
  // =========================================================================
  function onJoined(m) {
    ST.room = m.room;
    ST.selfId = m.selfId || db.currentUserId();
    ST.joined = true;
    ST.rejoining = false;
    clearTimeout(ST.dropTimer);
    ST.knownPeers = {};
    ST.peerRetries = {};
    ST.peerSeen = {};
    try { destroyRelay(); } catch (e) { /* ignore */ }
    (m.room.participants || []).forEach(function (p) { if (p.userId !== ST.selfId) ST.knownPeers[p.userId] = true; });
    ST.micRequests = {};
    ST.micOn = false; ST.camOn = false; ST.sharing = false; ST.hand = false; ST.pendingMicReq = false;
    ST.panel = 'people';
    ST.sideOpen = window.innerWidth > 860;
    ST.draft = '';
    ST.settings.micMode = m.room.micMode;
    ST.lastCount = (m.room.participants || []).length;
    ST.lastSentQuality = '';
    ST.needsTapNotified = false;
    audioSink();
    unlockAudio();
    playTone('join');
    startTimers();
    buildIceServers();
    send({ t: 'meet:heartbeat' });
    U.toast('وارد جلسهٔ «' + ST.room.title + '» شدی.', 'success');
    if (MR.app && MR.app.refreshChrome) MR.app.refreshChrome();
    scheduleRender();
    setTimeout(evaluateQuality, 1200);
  }

  function onRoom(room) {
    if (!ST.joined || !room || !ST.room || room.id !== ST.room.id) return;
    const prevCount = ST.lastCount;
    ST.room = room;
    ST.settings.micMode = room.micMode;
    const count = (room.participants || []).length;
    if (prevCount && count !== prevCount) {
      playTone(count > prevCount ? 'join' : 'leave');
    }
    ST.lastCount = count;
    const selfP = meParticipant();
    if (!selfP) { leaveRoom({ silent: true }); U.toast('از جلسه خارج شدی.', 'info'); scheduleRender(); return; }
    if (!selfP.micAllowed && ST.micOn) disableMic();
    if (selfP.micAllowed) ST.pendingMicReq = false;
    Object.keys(ST.micRequests).forEach(function (uid) {
      const p = participantById(uid);
      if (!p || p.micAllowed) delete ST.micRequests[uid];
    });
    (room.participants || []).forEach(function (p) {
      if (p.userId === ST.selfId) return;
      if (!ST.knownPeers[p.userId]) {
        ST.knownPeers[p.userId] = true;
        if (!ST.peers[p.userId] && ST.webrtcSupported) startPeerAsOfferer(p.userId);
      }
    });
    Object.keys(ST.peers).forEach(function (uid) {
      if (!(room.participants || []).some(function (p) { return p.userId === uid; })) closePeer(uid);
    });
    Object.keys(ST.knownPeers).forEach(function (uid) {
      if (!(room.participants || []).some(function (p) { return p.userId === uid; })) delete ST.knownPeers[uid];
    });
    scheduleRender();
  }

  // =========================================================================
  // WebRTC mesh
  // =========================================================================
  function startPeerAsOfferer(uid) {
    if (!ST.webrtcSupported) return;
    const peer = createPeer(uid, true);
    if (!peer) return;
    (async function () {
      try {
        const offer = await peer.pc.createOffer();
        await peer.pc.setLocalDescription(offer);
        send({ t: 'rtc:signal', to: uid, data: { type: 'offer', sdp: peer.pc.localDescription } });
      } catch (e) { /* ignore */ }
    })();
  }

  function createPeer(uid, initiator) {
    if (!ST.webrtcSupported) return null;
    if (ST.peers[uid]) return ST.peers[uid];
    let pc;
    try {
      pc = new RTCPeerConnection({
        iceServers: currentIceServers(),
        bundlePolicy: 'max-bundle',
        iceCandidatePoolSize: 2
      });
    } catch (e) { return null; }
    const pref = peerPref(uid);
    const peer = {
      userId: uid, pc: pc, initiator: !!initiator, pendingIce: [],
      audioSender: null, videoSender: null,
      videoEl: null, audioEl: null,
      analyserSource: null, analyser: null, gainSource: null, gain: null,
      remoteAudioTrack: null,
      useWebAudio: false, playFail: 0, lastCheckAt: 0, lastElTime: -1,
      createdAt: Date.now(), relay: !!ST.relayPeers[uid], relayGain: null,
      muted: pref.muted, volume: pref.volume, hasVideo: false, speakingAt: 0
    };
    ST.peers[uid] = peer;
    if (initiator) {
      try {
        const at = pc.addTransceiver('audio', { direction: 'sendrecv' });
        const vt = pc.addTransceiver('video', { direction: 'sendrecv' });
        peer.audioSender = at.sender;
        peer.videoSender = vt.sender;
      } catch (e) { /* ignore */ }
    }
    pc.onicecandidate = function (ev) {
      if (ev.candidate) send({ t: 'rtc:signal', to: uid, data: { type: 'ice', candidate: ev.candidate } });
    };
    pc.ontrack = function (ev) {
      const track = ev.track;
      if (!track) return;
      if (track.kind === 'audio') {
        setupRemoteAudio(peer, track);
        return;
      }
      if (track.kind === 'video') {
        try { if (peer.videoEl) peer.videoEl.remove(); } catch (e) { /* ignore */ }
        const v = document.createElement('video');
        v.autoplay = true; v.playsInline = true; v.muted = true; v.setAttribute('playsinline', '');
        v.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;object-fit:cover;background:#05060f;display:none;';
        try { v.srcObject = new MediaStream([track]); } catch (e) { /* ignore */ }
        try { const pr = v.play(); if (pr && pr.catch) pr.catch(function () {}); } catch (e) { /* ignore */ }
        peer.videoEl = v;
        peer.hasVideo = !track.muted;
        track.onunmute = function () { peer.hasVideo = true; mountVideos(); scheduleRender(); };
        track.onmute = function () { peer.hasVideo = false; mountVideos(); };
        scheduleRender();
      }
    };
    pc.onconnectionstatechange = function () {
      const cs = pc.connectionState;
      if (cs === 'connected') {
        peer.connectedAt = Date.now();
        peer.stuckSince = 0;
        ST.peerRetries[uid] = 0;
        tuneReceiverLowLatency(peer);
        if (ST.zeroDelay && peer.relay) switchPeerToP2P(uid);
        return;
      }
      if (cs === 'failed') { schedulePeerRetry(peer); return; }
      if (cs === 'disconnected') {
        setTimeout(function () {
          if (ST.peers[uid] === peer && peer.pc && peer.pc.connectionState === 'disconnected') schedulePeerRetry(peer);
        }, 3500);
      }
    };
    attachLocalTracks(peer);
    tuneReceiverLowLatency(peer);
    return peer;
  }

  function bindTransceivers(peer) {
    if (!peer) return;
    try {
      peer.pc.getTransceivers().forEach(function (t) {
        try { t.direction = 'sendrecv'; } catch (e) { /* ignore */ }
        const kind = (t.receiver && t.receiver.track && t.receiver.track.kind) || '';
        if (kind === 'audio' && !peer.audioSender) peer.audioSender = t.sender;
        if (kind === 'video' && !peer.videoSender) peer.videoSender = t.sender;
      });
    } catch (e) { /* ignore */ }
    attachLocalTracks(peer);
    tuneReceiverLowLatency(peer);
  }

  function audioSenderOf(peer) {
    if (!peer) return null;
    if (peer.audioSender) return peer.audioSender;
    try {
      const t = peer.pc.getTransceivers().find(function (tr) {
        const kind = (tr.receiver && tr.receiver.track && tr.receiver.track.kind) || (tr.sender && tr.sender.track && tr.sender.track.kind) || '';
        return kind === 'audio';
      });
      if (t) {
        try { t.direction = 'sendrecv'; } catch (e) { /* ignore */ }
        peer.audioSender = t.sender;
      }
    } catch (e) { /* ignore */ }
    return peer.audioSender;
  }

  function attachLocalTracks(peer) {
    if (!peer) return;
    try {
      const aSender = audioSenderOf(peer);
      if (aSender) {
        const atrack = ST.micPipeline ? ST.micPipeline.track : null;
        // ترک همیشه به فرستنده وصل می‌ماند و خاموش/روشن کردن میکروفون فقط enabled را عوض می‌کند
        if (atrack) { try { atrack.enabled = !!ST.micOn; } catch (e) { /* ignore */ } }
        aSender.replaceTrack(atrack).catch(function () {});
      }
      if (peer.videoSender) {
        const track = ST.sharing && ST.screenTrack ? ST.screenTrack : (ST.camOn && ST.camTrack ? ST.camTrack : null);
        peer.videoSender.replaceTrack(track).catch(function () {});
      }
    } catch (e) { /* ignore */ }
  }

  // =========================================================================
  // رلهٔ صدای WebSocket — وقتی اتصال مستقیم WebRTC بین دو شبکه برقرار نمی‌شود
  // (وای‌فای/دیتا، اپراتورها و کشورهای مختلف) صدا از همان WebSocket سایت رد می‌شود
  // =========================================================================
  const RELAY_RATE = 16000;
  const RELAY_FRAME = 1280; // ~80ms at 16kHz

  function pcm16FromFloat(float32, rate) {
    const ratio = rate / RELAY_RATE;
    const outLen = Math.max(1, Math.floor(float32.length / ratio));
    const out = new Int16Array(outLen);
    for (let i = 0; i < outLen; i++) {
      const start = Math.floor(i * ratio);
      const end = Math.min(float32.length, Math.max(start + 1, Math.floor((i + 1) * ratio)));
      let sum = 0, n = 0;
      for (let k = start; k < end; k++) { sum += float32[k]; n++; }
      let v = n ? sum / n : 0;
      v = Math.max(-1, Math.min(1, v));
      out[i] = v < 0 ? Math.round(v * 0x8000) : Math.round(v * 0x7fff);
    }
    return out;
  }

  function b64FromInt16(i16) {
    const bytes = new Uint8Array(i16.buffer, i16.byteOffset, i16.byteLength);
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, Math.min(bytes.length, i + 0x8000)));
    }
    return btoa(bin);
  }

  function int16FromB64(b64) {
    const bin = atob(b64);
    const len = bin.length - (bin.length % 2);
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) bytes[i] = bin.charCodeAt(i);
    return new Int16Array(bytes.buffer, 0, len / 2);
  }

  function destroyRelayCapture() {
    const rc = ST.relayCap;
    ST.relayCap = null;
    ST.relayAcc = null;
    if (!rc) return;
    try { rc.proc.onaudioprocess = null; } catch (e) { /* ignore */ }
    try { if (rc.srcNode) rc.srcNode.disconnect(rc.proc); } catch (e) { /* ignore */ }
    try { rc.proc.disconnect(); } catch (e) { /* ignore */ }
    try { rc.mute.disconnect(); } catch (e) { /* ignore */ }
  }

  function relayFrame() {
    // در حالت Zero Delay فریم‌های ۲۰ میلی‌ثانیه‌ای تا تأخیر رله کم شود
    return ST.zeroDelay ? 320 : RELAY_FRAME;
  }

  function ensureRelayCapture() {
    if (ST.relayCap) return;
    const ctx = ST.audioCtx;
    const p = ST.micPipeline;
    if (!ctx || !p || !p.src) return;
    try {
      const proc = ctx.createScriptProcessor(ST.zeroDelay ? 1024 : 2048, 1, 1);
      const mute = ctx.createGain();
      mute.gain.value = 0;
      ST.relayAcc = new Int16Array(0);
      proc.onaudioprocess = function (ev) {
        if (!ST.micOn || !ST.relayCap) return;
        const targets = Object.keys(ST.peers).filter(function (u) { return ST.peers[u] && ST.peers[u].relay; });
        if (!targets.length) return;
        try {
          const input = ev.inputBuffer.getChannelData(0);
          const i16 = pcm16FromFloat(input, ctx.sampleRate);
          const prev = ST.relayAcc || new Int16Array(0);
          const merged = new Int16Array(prev.length + i16.length);
          merged.set(prev, 0);
          merged.set(i16, prev.length);
          ST.relayAcc = merged;
          if (ST.relayAcc.length < relayFrame()) return;
          const useLen = ST.relayAcc.length - (ST.relayAcc.length % 2);
          const chunk = ST.relayAcc.subarray(0, useLen);
          const b64 = b64FromInt16(chunk);
          ST.relayAcc = new Int16Array(0);
          targets.forEach(function (u) { send({ t: 'meet:relay', to: u, data: b64 }); });
        } catch (e) { ST.relayAcc = new Int16Array(0); }
      };
      // صدای رله هم از خروجی پردازش‌شده گرفته می‌شود تا گین/دنویز/بوست روی آن هم اعمال شود
      const srcNode = p.forceRaw ? p.src : (p.gain || p.src);
      srcNode.connect(proc);
      proc.connect(mute);
      mute.connect(ctx.destination);
      ST.relayCap = { proc: proc, mute: mute, srcNode: srcNode };
    } catch (e) {
      ST.relayCap = null;
    }
  }

  function relayGainFor(peer) {
    if (!peer) return null;
    if (peer.relayGain) return peer.relayGain;
    const ctx = ST.audioCtx;
    if (!ctx) return null;
    try {
      const g = ctx.createGain();
      g.gain.value = peer.muted ? 0 : peer.volume;
      g.connect(ctx.destination);
      peer.relayGain = g;
      return g;
    } catch (e) { return null; }
  }

  function enableRelayFor(uid) {
    if (!uid) return;
    const peer = ST.peers[uid];
    ST.relayPeers[uid] = true;
    if (!peer || peer.relay) return;
    peer.relay = true;
    try { if (peer.audioEl) peer.audioEl.muted = true; } catch (e) { /* ignore */ }
    if (peer.gain) { try { peer.gain.gain.value = 0; } catch (e) { /* ignore */ } }
    relayGainFor(peer);
    ensureRelayCapture();
    scheduleRender();
  }

  function playRelayChunk(uid, b64) {
    const peer = ST.peers[uid];
    const ctx = ST.audioCtx;
    if (!peer || !ctx || !b64) return;
    let i16;
    try { i16 = int16FromB64(b64); } catch (e) { return; }
    if (!i16.length) return;
    const f32 = new Float32Array(i16.length);
    let sum = 0;
    for (let i = 0; i < i16.length; i++) {
      const v = i16[i] / 32768;
      f32[i] = v;
      sum += v * v;
    }
    const rms = Math.sqrt(sum / i16.length);
    if (rms > 0.018) peer.speakingAt = Date.now();
    if (ctx.state === 'suspended') { try { const pr = ctx.resume(); if (pr && pr.catch) pr.catch(function () {}); } catch (e) { /* ignore */ } }
    const g = relayGainFor(peer);
    if (!g) return;
    try {
      const buf = ctx.createBuffer(1, f32.length, RELAY_RATE);
      buf.getChannelData(0).set(f32);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(g);
      const rs = ST.relayRecv[uid] = ST.relayRecv[uid] || { nextAt: 0, sources: [] };
      const nowT = ctx.currentTime;
      // در حالت Zero Delay بافر پخش تا حد امکان کوچک نگه داشته می‌شود
      const zd = ST.zeroDelay;
      if (!rs.nextAt || rs.nextAt < nowT + (zd ? 0.006 : 0.02)) rs.nextAt = nowT + (zd ? 0.022 : 0.08);
      if (rs.nextAt > nowT + (zd ? 0.16 : 0.6)) rs.nextAt = nowT + (zd ? 0.03 : 0.12);
      src.start(rs.nextAt);
      rs.nextAt += buf.duration;
      rs.sources.push(src);
      if (rs.sources.length > 50) {
        const old = rs.sources.shift();
        try { old.stop(); old.disconnect(); } catch (e) { /* ignore */ }
      }
      src.onended = function () {
        const i = rs.sources.indexOf(src);
        if (i !== -1) rs.sources.splice(i, 1);
        try { src.disconnect(); } catch (e) { /* ignore */ }
      };
    } catch (e) { /* ignore */ }
  }

  function destroyRelay() {
    destroyRelayCapture();
    Object.keys(ST.relayRecv || {}).forEach(function (uid) {
      const rs = ST.relayRecv[uid];
      (rs.sources || []).forEach(function (s) { try { s.stop(); s.disconnect(); } catch (e) { /* ignore */ } });
    });
    ST.relayRecv = {};
    ST.relayPeers = {};
    Object.keys(ST.peers).forEach(function (uid) {
      const p = ST.peers[uid];
      if (p && p.relayGain) { try { p.relayGain.disconnect(); } catch (e) { /* ignore */ } p.relayGain = null; }
    });
  }

  // =========================================================================
  // Zero Delay Game Mode — کمترین تأخیر ممکن برای صدای جلسه
  // =========================================================================
  // بافر پخش WebRTC هر گیرنده را به کمترین مقدار می‌برد (Chrome/Edge/اندروید و مرورگرهای جدید)
  function tuneReceiverLowLatency(peer) {
    if (!peer || !peer.pc) return;
    try {
      peer.pc.getReceivers().forEach(function (rcv) {
        if (!rcv) return;
        try {
          const kind = rcv.track && rcv.track.kind;
          if (kind && kind !== 'audio') return;
        } catch (e) { /* ignore */ }
        try { rcv.jitterBufferTarget = ST.zeroDelay ? 10 : 0; } catch (e) { /* ignore */ }
        try { rcv.playoutDelayHint = ST.zeroDelay ? 0 : null; } catch (e) { /* ignore */ }
      });
    } catch (e) { /* ignore */ }
  }

  // اگر رله فعال است ولی اتصال مستقیم واقعاً برقرار شده، برای تأخیر کمتر به مسیر مستقیم برمی‌گردیم
  function switchPeerToP2P(uid) {
    const peer = ST.peers[uid];
    delete ST.relayPeers[uid];
    const rr = ST.relayRecv[uid];
    if (rr) {
      (rr.sources || []).forEach(function (s) { try { s.stop(); s.disconnect(); } catch (e) { /* ignore */ } });
      delete ST.relayRecv[uid];
    }
    if (!peer) return;
    peer.relay = false;
    peer.mediaProbe = null;
    tuneReceiverLowLatency(peer);
    routePeerAudio(peer);
  }

  function applyZeroDelay() {
    Object.keys(ST.peers).forEach(function (uid) {
      const peer = ST.peers[uid];
      if (!peer) return;
      tuneReceiverLowLatency(peer);
      if (ST.zeroDelay && peer.relay && peer.pc && peer.pc.connectionState === 'connected') switchPeerToP2P(uid);
    });
    // اندازهٔ فریم‌های رله و محدودیت‌های میکروفون را با حالت جدید هماهنگ کن
    if (ST.relayCap) {
      destroyRelayCapture();
      if (ST.micOn && Object.keys(ST.relayPeers).length) ensureRelayCapture();
    }
    if (ST.micPipeline) {
      if (ST.micOn) rebuildMic();
      else destroyMicPipeline();
    }
    scheduleRender();
  }

  events.on('meet:relay', function (m) {
    if (!ST.joined || !m || m.from === ST.selfId || !m.data) return;
    const fromId = m.from;
    if (!fromId) return;
    const peer = ST.peers[fromId];
    if (!peer) return;
    if (!peer.relay) {
      // در Zero Delay اگر مستقیم وصل است، همان مستقیم می‌مانیم
      if (ST.zeroDelay && peer.pc && peer.pc.connectionState === 'connected') return;
      enableRelayFor(fromId);
      peer.relay = true;
    }
    playRelayChunk(fromId, m.data);
  });

  // صدای اعضا از طریق یک عنصر <video> مخفی پخش می‌شود (پایدارترین راه در کروم دسکتاپ و سافاری)
  function setupRemoteAudio(peer, track) {
    peer.remoteAudioTrack = track;
    try {
      if (!peer.audioEl) {
        const v = document.createElement('video');
        v.autoplay = true;
        v.playsInline = true;
        v.setAttribute('playsinline', '');
        v.muted = false;
        v.style.cssText = 'position:fixed;width:2px;height:2px;left:-10px;bottom:-10px;opacity:0;pointer-events:none;';
        audioSink().appendChild(v);
        peer.audioEl = v;
      }
      peer.audioEl.srcObject = new MediaStream([track]);
      if (ST.speakerDeviceId && typeof peer.audioEl.setSinkId === 'function') {
        try { const p2 = peer.audioEl.setSinkId(ST.speakerDeviceId); if (p2 && p2.catch) p2.catch(function () {}); } catch (e) { /* ignore */ }
      }
      routePeerAudio(peer);
    } catch (e) { /* ignore */ }
    attachAnalyser(peer);
  }

  // مسیر پخش: عادی از عنصر مدیا (بدون محدودیت)، برای تقویت بالای ۱۰۰٪ یا وقتی عنصر پخش نمی‌کند از گین WebAudio استفاده می‌شود
  function routePeerAudio(peer) {
    if (!peer) return;
    if (peer.relay) {
      const rg = relayGainFor(peer);
      if (rg) { try { rg.gain.value = peer.muted ? 0 : peer.volume; } catch (e) { /* ignore */ } }
      if (peer.audioEl) { try { peer.audioEl.muted = true; } catch (e) { /* ignore */ } }
      if (peer.gain) { try { peer.gain.gain.value = 0; } catch (e) { /* ignore */ } }
      return;
    }
    const ctx = ST.audioCtx;
    const canGain = !!(peer.remoteAudioTrack && ctx && ctx.state === 'running');
    const wantGain = canGain && !peer.muted && (peer.volume > 1 || peer.useWebAudio);
    if (wantGain) {
      try {
        if (!peer.gainSource || !peer.gain) {
          const src = ctx.createMediaStreamSource(new MediaStream([peer.remoteAudioTrack]));
          const g = ctx.createGain();
          src.connect(g);
          g.connect(ctx.destination);
          peer.gainSource = src;
          peer.gain = g;
        }
        peer.gain.gain.value = peer.muted ? 0 : peer.volume;
        if (peer.audioEl) { try { peer.audioEl.muted = true; } catch (e) { /* ignore */ } }
        return;
      } catch (e) { /* fallthrough */ }
    }
    if (peer.gain) { try { peer.gain.gain.value = 0; } catch (e) { /* ignore */ } }
    if (peer.audioEl) {
      try {
        const v = peer.muted ? 0 : Math.max(0, Math.min(1, peer.volume));
        peer.audioEl.volume = v;
        peer.audioEl.muted = (v === 0);
        const pr = peer.audioEl.play();
        if (pr && pr.catch) pr.catch(function () { notifyNeedsTap(); });
      } catch (e) { /* ignore */ }
    }
  }

  // اگر عنصر پخش صدای عضو واقعاً جلو نمی‌رود، بعد از دو تلاش مسیر WebAudio جایگزین می‌شود
  function checkPeerPlayback() {
    const now = Date.now();
    const ctx = ST.audioCtx;
    Object.keys(ST.peers).forEach(function (uid) {
      const peer = ST.peers[uid];
      if (!peer || !peer.remoteAudioTrack || !peer.audioEl) return;
      if (peer.relay) return;
      if (peer.muted || peer.volume === 0) { peer.playFail = 0; return; }
      if (peer.useWebAudio) {
        if (!ctx || ctx.state !== 'running') { peer.useWebAudio = false; routePeerAudio(peer); }
        return;
      }
      if (peer.lastCheckAt && now - peer.lastCheckAt < 1800) return;
      const el = peer.audioEl;
      const t = Number(el.currentTime) || 0;
      if (peer.lastCheckAt) {
        const advanced = (t - (peer.lastElTime || 0)) > 0.05;
        if (!advanced) {
          peer.playFail = (peer.playFail || 0) + 1;
          if (peer.playFail >= 2 && ctx && ctx.state === 'running' && ST.audioCtx) {
            peer.useWebAudio = true;
            routePeerAudio(peer);
          } else {
            try { const pr = el.play(); if (pr && pr.catch) pr.catch(function () { /* ignore */ }); } catch (e) { /* ignore */ }
          }
        } else {
          peer.playFail = 0;
        }
      }
      peer.lastElTime = t;
      peer.lastCheckAt = now;
    });
  }

  function attachAnalyser(peer) {
    if (!peer || !peer.remoteAudioTrack || peer.analyser) return;
    const ctx = ST.audioCtx;
    if (!ctx || ctx.state !== 'running') return;
    try {
      if (peer.analyserSource) { try { peer.analyserSource.disconnect(); } catch (e) { /* ignore */ } }
      const src = ctx.createMediaStreamSource(new MediaStream([peer.remoteAudioTrack]));
      const an = ctx.createAnalyser();
      an.fftSize = 256;
      an.smoothingTimeConstant = 0.6;
      src.connect(an);
      peer.analyserSource = src;
      peer.analyser = an;
    } catch (e) { /* ignore */ }
  }

  function attachAllAnalysers() {
    Object.keys(ST.peers).forEach(function (uid) { attachAnalyser(ST.peers[uid]); });
  }

  function setPeerVolume(uid, vol) {
    const pref = peerPref(uid);
    pref.volume = Math.max(0, Math.min(2, vol));
    const peer = ST.peers[uid];
    if (peer) { peer.volume = pref.volume; routePeerAudio(peer); }
  }

  function flushIce(peer) {
    if (!peer || !peer.pendingIce.length) return;
    const list = peer.pendingIce.splice(0);
    list.forEach(function (c) {
      try { const pr = peer.pc.addIceCandidate(c); if (pr && pr.catch) pr.catch(function () {}); } catch (e) { /* ignore */ }
    });
  }

  function closePeer(uid) {
    const peer = ST.peers[uid];
    if (!peer) return;
    try { peer.pc.onicecandidate = null; peer.pc.ontrack = null; peer.pc.onconnectionstatechange = null; peer.pc.close(); } catch (e) { /* ignore */ }
    try { if (peer.analyserSource) peer.analyserSource.disconnect(); } catch (e) { /* ignore */ }
    try { if (peer.gainSource) peer.gainSource.disconnect(); } catch (e) { /* ignore */ }
    try { if (peer.gain) peer.gain.disconnect(); } catch (e) { /* ignore */ }
    try { if (peer.videoEl) { peer.videoEl.srcObject = null; peer.videoEl.remove(); } } catch (e) { /* ignore */ }
    try { if (peer.audioEl) { peer.audioEl.srcObject = null; peer.audioEl.remove(); } } catch (e) { /* ignore */ }
    try { if (peer.relayGain) { peer.relayGain.disconnect(); peer.relayGain = null; } } catch (e) { /* ignore */ }
    const rr = ST.relayRecv ? ST.relayRecv[uid] : null;
    if (rr) {
      (rr.sources || []).forEach(function (s) { try { s.stop(); s.disconnect(); } catch (e) { /* ignore */ } });
      delete ST.relayRecv[uid];
    }
    delete ST.relayPeers[uid];
    delete ST.peers[uid];
    delete ST.localPeerQuality[uid];
    scheduleRender();
  }

  // وقتی اتصال مستقیم WebRTC برقرار نشد یا قطع شد، صدا خودکار روی رلهٔ WebSocket می‌رود
  function schedulePeerRetry(peer) {
    if (!peer || !peer.userId) return;
    const uid = peer.userId;
    if (!ST.joined || !participantById(uid)) return;
    if (ST.peers[uid] !== peer) return;
    enableRelayFor(uid);
  }

  // عضوهایی که در جلسه هستند ولی اتصالشان برقرار نشده: اول اتصال مستقیم، بعد از چند ثانیه رلهٔ صدا
  function checkPeerConnections() {
    if (!ST.joined || !ST.room) return;
    const now = Date.now();
    (ST.room.participants || []).forEach(function (p) {
      const uid = p.userId;
      if (!uid || uid === ST.selfId) return;
      const peer = ST.peers[uid];
      if (!peer || !peer.pc) {
        if (!ST.peerSeen[uid]) ST.peerSeen[uid] = now;
        // اگر بعد از چند ثانیه هنوز هیچ پیشنهادی نرسیده، طرف با شناسهٔ کوچکتر خودش شروع می‌کند
        if (String(ST.selfId) < String(uid) && now - ST.peerSeen[uid] > 4000 && (ST.peerRetries[uid] || 0) < 4) {
          ST.peerRetries[uid] = (ST.peerRetries[uid] || 0) + 1;
          startPeerAsOfferer(uid);
        }
        return;
      }
      ST.peerSeen[uid] = 0;
      const cs = peer.pc.connectionState;
      if (cs === 'connected') { peer.stuckSince = 0; ST.peerRetries[uid] = 0; return; }
      if (ST.relayPeers[uid]) return;
      if (!peer.stuckSince) peer.stuckSince = now;
      if (now - (peer.createdAt || now) > 6000) enableRelayFor(uid);
    });
  }

  async function handleSignal(m) {
    if (!m || !ST.joined || !ST.room || !m.from || m.from === ST.selfId) return;
    if (!participantById(m.from)) return;
    const d = m.data || {};
    if (d.type === 'bye') { closePeer(m.from); return; }
    if (d.type === 'need-offer') {
      const cur = ST.peers[m.from];
      if (cur && cur.pc && cur.pc.connectionState === 'connected') return;
      if (cur) closePeer(m.from);
      startPeerAsOfferer(m.from);
      return;
    }
    if (d.type === 'offer') {
      let peer = ST.peers[m.from];
      if (peer && peer.pc && peer.pc.connectionState !== 'connected' && peer.pc.signalingState === 'stable') {
        // اتصال قبلی برقرار نشده بود؛ از نو به‌عنوان پاسخ‌دهنده شروع کن
        closePeer(m.from);
        peer = null;
      }
      if (!peer) peer = createPeer(m.from, false);
      if (!peer) return;
      try {
        // باز کردن AudioContext نباید مسدودکنندهٔ پاسخ به offer باشد
        ensureMeetAudio().catch(function () { /* ignore */ });
        await peer.pc.setRemoteDescription(new RTCSessionDescription(d.sdp));
        bindTransceivers(peer);
        flushIce(peer);
        const ans = await peer.pc.createAnswer();
        await peer.pc.setLocalDescription(ans);
        tuneReceiverLowLatency(peer);
        send({ t: 'rtc:signal', to: m.from, data: { type: 'answer', sdp: peer.pc.localDescription } });
      } catch (e) { /* ignore */ }
      return;
    }
    if (d.type === 'answer') {
      const peer = ST.peers[m.from];
      if (!peer) return;
      try {
        await peer.pc.setRemoteDescription(new RTCSessionDescription(d.sdp));
        bindTransceivers(peer);
        flushIce(peer);
        tuneReceiverLowLatency(peer);
      } catch (e) { /* ignore */ }
      return;
    }
    if (d.type === 'ice') {
      const peer = ST.peers[m.from];
      if (!peer || !d.candidate) return;
      if (peer.pc.remoteDescription && peer.pc.remoteDescription.type) {
        try { const pr = peer.pc.addIceCandidate(d.candidate); if (pr && pr.catch) pr.catch(function () {}); } catch (e) { /* ignore */ }
      } else {
        peer.pendingIce.push(d.candidate);
      }
    }
  }

  // =========================================================================
  // local media: mic pipeline (gain / boost / denoise + gate / enhance / devices)
  // =========================================================================
  function pickMicTrack() {
    const p = ST.micPipeline;
    if (!p) return null;
    const ctx = ST.audioCtx;
    // مسیر پردازش‌شده (گین میکروفون، حذف نویز، Voice Boost، بهبود کیفیت) پیش‌فرض فرستاده می‌شود؛
    // فقط اگر خروجی آن واقعاً ساکت بود، ترک خام میکروفون جایگزین می‌شود
    if (!p.forceRaw && ctx && ctx.state === 'running' && p.destTrack) return p.destTrack;
    return p.rawTrack || p.destTrack;
  }

  function ensurePipelineTrack() {
    const p = ST.micPipeline;
    if (!p) return;
    const next = pickMicTrack();
    if (next && next !== p.track) {
      p.track = next;
      if (ST.micOn) Object.keys(ST.peers).forEach(function (uid) { attachLocalTracks(ST.peers[uid]); });
    }
  }

  function destroyMicPipeline() {
    destroyRelayCapture();
    if (ST.rawMic) {
      try { ST.rawMic.getTracks().forEach(function (t) { t.stop(); }); } catch (e) { /* ignore */ }
      ST.rawMic = null;
    }
    if (ST.micPipeline) {
      const p = ST.micPipeline;
      try { p.src.disconnect(); p.hp.disconnect(); p.lp.disconnect(); p.gate.disconnect(); p.agc.disconnect(); p.comp.disconnect(); p.presence.disconnect(); p.shelf.disconnect(); p.gain.disconnect(); p.silent.disconnect(); } catch (e) { /* ignore */ }
      try { if (p.destSrc) p.destSrc.disconnect(); } catch (e) { /* ignore */ }
      try { if (p.destTrack) p.destTrack.stop(); } catch (e) { /* ignore */ }
      ST.micPipeline = null;
    }
  }

  async function buildMicPipeline() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('دسترسی به میکروفون ممکن نیست.');
    destroyMicPipeline();
    // در Zero Delay پردازش‌های اضافهٔ مرورگر (حذف اکو/نویز) خاموش می‌شوند تا تأخیر ضبط کم شود
    const audio = ST.zeroDelay
      ? { echoCancellation: false, noiseSuppression: false, autoGainControl: true, channelCount: 1 }
      : { echoCancellation: true, noiseSuppression: denoiseActive(), autoGainControl: true, channelCount: 1 };
    if (ST.micDeviceId) audio.deviceId = { ideal: ST.micDeviceId };
    const raw = await navigator.mediaDevices.getUserMedia({ audio: audio, video: false });
    ST.rawMic = raw;
    await ensureMeetAudio();
    const ctx = ST.audioCtx;
    const src = ctx.createMediaStreamSource(raw);
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = denoiseActive() ? hpFreq() : 20; hp.Q.value = 0.7;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = denoiseActive() ? lpFreq() : 20000; lp.Q.value = 0.7;
    const gate = ctx.createGain(); gate.gain.value = 1;
    const agc = ctx.createGain(); agc.gain.value = 1;
    const an = ctx.createAnalyser(); an.fftSize = 256; an.smoothingTimeConstant = 0.6;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = ST.micBoost ? -30 : -20;
    comp.knee.value = 20;
    comp.ratio.value = ST.micBoost ? 7 : 3.2;
    comp.attack.value = 0.003;
    comp.release.value = 0.22;
    const presence = ctx.createBiquadFilter(); presence.type = 'peaking'; presence.frequency.value = 2800; presence.Q.value = 1.1; presence.gain.value = ST.enhance ? 4.5 : 0;
    const shelf = ctx.createBiquadFilter(); shelf.type = 'highshelf'; shelf.frequency.value = 6200; shelf.gain.value = ST.enhance ? 2.5 : 0;
    const gain = ctx.createGain();
    gain.gain.value = ST.micGain * (ST.micBoost ? 1.8 : 1);
    const dest = ctx.createMediaStreamDestination();
    const destTrack = dest.stream.getAudioTracks()[0];
    // اتصال ساکت به خروجی تا موتور صدا همیشه گراف را پردازش کند
    const silent = ctx.createGain(); silent.gain.value = 0;
    // آنالایزر خروجی پردازش برای اطمینان از زنده بودن صدا
    const outAn = ctx.createAnalyser(); outAn.fftSize = 256; outAn.smoothingTimeConstant = 0.6;
    src.connect(an);
    src.connect(hp); hp.connect(lp); lp.connect(gate); gate.connect(agc); agc.connect(comp); comp.connect(presence); presence.connect(shelf); shelf.connect(gain);
    gain.connect(dest);
    gain.connect(outAn);
    gain.connect(silent); silent.connect(ctx.destination);
    const rawTrack = raw.getAudioTracks()[0] || null;
    gateOpenUntil = 0;
    agcValue = 1;
    ST.micPipeline = { src: src, hp: hp, lp: lp, gate: gate, agc: agc, an: an, comp: comp, presence: presence, shelf: shelf, gain: gain, dest: dest, outAn: outAn, destAn: null, silent: silent, forceRaw: false, deadTicks: 0, rawTrack: rawTrack, destTrack: destTrack, track: null };
    ST.micPipeline.track = pickMicTrack();
    return ST.micPipeline;
  }

  async function rebuildMic() {
    const wasOn = ST.micOn;
    try {
      await buildMicPipeline();
      if (ST.micPipeline && ST.micPipeline.track) ST.micPipeline.track.enabled = wasOn;
      Object.keys(ST.peers).forEach(function (uid) { attachLocalTracks(ST.peers[uid]); });
      if (Object.keys(ST.peers).some(function (u) { return ST.peers[u] && ST.peers[u].relay; })) ensureRelayCapture();
    } catch (e) {
      U.toast('تغییر میکروفون ممکن نشد: ' + ((e && e.message) || ''), 'error');
    }
  }

  async function enableMic() {
    const me = meParticipant();
    if (!me) return;
    if (!me.micAllowed) {
      ST.pendingMicReq = true;
      send({ t: 'meet:mic-request' });
      U.toast('درخواست باز کردن میکروفون برای میزبان فرستاده شد؛ منتظر اجازه باش.', 'info');
      scheduleRender();
      return;
    }
    try {
      await ensureMeetAudio();
      if (!ST.micPipeline) await buildMicPipeline();
      ensurePipelineTrack();
      if (ST.micPipeline && ST.micPipeline.track) ST.micPipeline.track.enabled = true;
      ST.micOn = true;
      ST.pendingMicReq = false;
      Object.keys(ST.peers).forEach(function (uid) {
        const peer = ST.peers[uid];
        attachLocalTracks(peer);
        // مطمئن شو فرستنده ترک میکروفون را واقعاً گرفته باشد
        setTimeout(function () {
          try {
            const snd = audioSenderOf(peer);
            if (snd && ST.micOn && ST.micPipeline && snd.track !== ST.micPipeline.track) {
              snd.replaceTrack(ST.micPipeline.track).catch(function () {});
            }
          } catch (e) { /* ignore */ }
        }, 400);
      });
      send({ t: 'meet:update', mic: true });
      attachAllAnalysers();
      if (Object.keys(ST.peers).some(function (u) { return ST.peers[u] && ST.peers[u].relay; })) ensureRelayCapture();
    } catch (e) {
      ST.micOn = false;
      U.toast('دسترسی به میکروفون ممکن نشد: ' + ((e && e.message) || 'اجازهٔ میکروفون را بده'), 'error');
    }
    scheduleRender();
  }

  function disableMic(notify) {
    ST.micOn = false;
    if (ST.micPipeline && ST.micPipeline.track) {
      try { ST.micPipeline.track.enabled = false; } catch (e) { /* ignore */ }
    }
    Object.keys(ST.peers).forEach(function (uid) { attachLocalTracks(ST.peers[uid]); });
    if (notify !== false) send({ t: 'meet:update', mic: false });
    scheduleRender();
  }

  async function enableCam() {
    try {
      if (!ST.camTrack) {
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('دسترسی به دوربین ممکن نیست.');
        const video = isGaming()
          ? { width: { ideal: 640 }, height: { ideal: 360 }, frameRate: { ideal: 15 }, facingMode: 'user' }
          : { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' };
        const s = await navigator.mediaDevices.getUserMedia({ video: video, audio: false });
        ST.camTrack = s.getVideoTracks()[0] || null;
      }
      ST.camOn = true;
      Object.keys(ST.peers).forEach(function (uid) { attachLocalTracks(ST.peers[uid]); });
      send({ t: 'meet:update', cam: true });
    } catch (e) {
      ST.camOn = false;
      U.toast('دسترسی به دوربین ممکن نشد: ' + ((e && e.message) || 'اجازهٔ دوربین را بده'), 'error');
    }
    scheduleRender();
  }

  function disableCam() {
    ST.camOn = false;
    if (ST.camTrack) { try { ST.camTrack.stop(); } catch (e) { /* ignore */ } ST.camTrack = null; }
    Object.keys(ST.peers).forEach(function (uid) { attachLocalTracks(ST.peers[uid]); });
    send({ t: 'meet:update', cam: false });
    scheduleRender();
  }

  async function toggleScreen() {
    if (ST.sharing) { stopScreen(); return; }
    if (!ST.screenSupported) { U.toast('مرورگر این دستگاه از اشتراک صفحه پشتیبانی نمی‌کند (در کامپیوتر یا اندروید امتحان کن).', 'info'); return; }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: isGaming() ? 10 : 15 } }, audio: false });
      const track = stream.getVideoTracks()[0];
      if (!track) return;
      ST.screenTrack = track;
      ST.sharing = true;
      track.onended = function () { stopScreen(); };
      Object.keys(ST.peers).forEach(function (uid) { attachLocalTracks(ST.peers[uid]); });
      send({ t: 'meet:update', screen: true });
    } catch (e) { /* کاربر لغو کرد */ }
    scheduleRender();
  }

  // توقف اشتراک صفحه — همیشه وضعیت را به همه اعلام می‌کند تا کاشی به اندازهٔ عادی برگردد
  function stopScreen() {
    ST.sharing = false;
    if (ST.screenTrack) {
      try { ST.screenTrack.onended = null; ST.screenTrack.stop(); } catch (e) { /* ignore */ }
      ST.screenTrack = null;
    }
    Object.keys(ST.peers).forEach(function (uid) { attachLocalTracks(ST.peers[uid]); });
    send({ t: 'meet:update', screen: false });
    scheduleRender();
  }

  // =========================================================================
  // timers + join/leave
  // =========================================================================
  let hbN = 0, qTick = 0;
  function startTimers() {
    stopTimers();
    ST.timers.hb = setInterval(function () {
      if (!ST.joined) return;
      hbN++;
      if (isGaming() && (hbN % 3) !== 0) return;
      send({ t: 'meet:heartbeat' });
    }, 2000);
    ST.timers.tick = setInterval(tick, 1000);
    // بررسی سریع: اگر اتصال مستقیم در ~۱.۵ ثانیه برقرار نشد، صدا فوراً روی رله می‌رود
    ST.timers.relay = setInterval(function () {
      if (!ST.joined || !ST.room) return;
      const now = Date.now();
      if (ST.micOn && Object.keys(ST.relayPeers).length) ensureRelayCapture();
      (ST.room.participants || []).forEach(function (p) {
        const uid = p.userId;
        if (!uid || uid === ST.selfId || ST.relayPeers[uid]) return;
        const peer = ST.peers[uid];
        if (!peer || !peer.pc) return;
        if (peer.pc.connectionState === 'connected') return;
        if (now - (peer.createdAt || now) > 1800) enableRelayFor(uid);
      });
    }, 600);
    ST.timers.speak = setInterval(function () {
      if (!ST.joined) return;
      if (isGaming() && document.hidden) return;
      speakLoop();
    }, 220);
  }
  function stopTimers() {
    clearInterval(ST.timers.hb);
    clearInterval(ST.timers.tick);
    clearInterval(ST.timers.relay);
    clearInterval(ST.timers.speak);
    ST.timers.hb = 0;
    ST.timers.tick = 0;
    ST.timers.relay = 0;
    ST.timers.speak = 0;
  }
  function tick() {
    if (!ST.joined) {
      if (currentView() === 'didar') requestRooms();
      return;
    }
    qTick++;
    if (qTick % 3 === 0) evaluateQuality();
    if (qTick % 2 === 1) checkPeerPlayback();
    if (qTick % 2 === 0) checkPeerConnections();
    if (ST.room && ST.room.chat) {
      const cutoff = Date.now() - CHAT_TTL;
      const before = ST.room.chat.length;
      const kept = ST.room.chat.filter(function (m) { return m.at >= cutoff; });
      if (kept.length !== before) {
        ST.room.chat = kept;
        if (ST.panel === 'chat') scheduleRender();
      }
    }
  }

  function cleanupMedia() {
    try { destroyRelay(); } catch (e) { /* ignore */ }
    Object.keys(ST.peers).forEach(function (uid) {
      try { send({ t: 'rtc:signal', to: uid, data: { type: 'bye' } }); } catch (e) { /* ignore */ }
      const peer = ST.peers[uid];
      try { peer.pc.close(); } catch (e) { /* ignore */ }
      try { if (peer.videoEl) { peer.videoEl.srcObject = null; peer.videoEl.remove(); } } catch (e) { /* ignore */ }
      try { if (peer.audioEl) { peer.audioEl.srcObject = null; peer.audioEl.remove(); } } catch (e) { /* ignore */ }
    });
    ST.peers = {};
    destroyMicPipeline();
    if (ST.camTrack) { try { ST.camTrack.stop(); } catch (e) { /* ignore */ } ST.camTrack = null; }
    if (ST.screenTrack) { try { ST.screenTrack.stop(); } catch (e) { /* ignore */ } ST.screenTrack = null; }
    if (ST.localVideoEl) {
      try { ST.localVideoEl.pause(); ST.localVideoEl.srcObject = null; ST.localVideoEl.remove(); } catch (e) { /* ignore */ }
      ST.localVideoEl = null;
    }
    if (ST.audioCtx) {
      try { ST.audioCtx.close(); } catch (e) { /* ignore */ }
      ST.audioCtx = null;
    }
    if (sinkEl) {
      try { sinkEl.innerHTML = ''; sinkEl.remove(); } catch (e) { /* ignore */ }
      sinkEl = null;
    }
  }

  function leaveRoom(opts) {
    opts = opts || {};
    if (!ST.joined) return;
    clearTimeout(ST.dropTimer);
    ST.rejoining = false;
    try { playTone('leave'); } catch (e) { /* ignore */ }
    try { cleanupMedia(); } catch (e) { /* ignore */ }
    try { send({ t: 'meet:leave' }); } catch (e) { /* ignore */ }
    ST.joined = false;
    ST.room = null;
    ST.knownPeers = {};
    ST.peerRetries = {};
    ST.peerSeen = {};
    ST.micOn = false; ST.camOn = false; ST.sharing = false; ST.hand = false;
    ST.pendingMicReq = false;
    ST.micRequests = {};
    ST.draft = '';
    ST.speakingAt = 0;
    ST.lastCount = 0;
    ST.lastSentQuality = '';
    stopTimers();
    if (!opts.silent) U.toast(opts.disconnected ? 'ارتباط قطع شد؛ از دیدار خارج شدی.' : 'از جلسه خارج شدی.', 'info');
    if (MR.app && MR.app.refreshChrome) MR.app.refreshChrome();
    if (MR.mediacontrol && MR.mediacontrol.refresh) MR.mediacontrol.refresh();
    if (currentView() === 'didar') scheduleRender();
  }

  // =========================================================================
  // actions
  // =========================================================================
  actions['go-didar'] = function () { if (MR.app && MR.app.goDidar) MR.app.goDidar(); };
  actions['didar-create'] = function () {
    unlockAudio();
    if (!send({ t: 'meet:create' })) U.toast('اتصال به سرور برقرار نیست؛ چند لحظه بعد دوباره تلاش کن.', 'error');
  };
  actions['didar-join'] = function (el) { unlockAudio(); joinById(el.dataset.roomId); };
  actions['didar-join-code'] = function () {
    unlockAudio();
    const inp = document.getElementById('meetJoinCode');
    const code = inp ? inp.value.trim().toUpperCase() : '';
    if (!code) { U.toast('کد جلسه را وارد کن.', 'info'); return; }
    joinById(code);
  };
  actions['didar-refresh'] = function () { requestRooms(true); };
  function joinById(id) {
    if (!id) return;
    if (!send({ t: 'meet:join', roomId: String(id).toUpperCase() })) U.toast('اتصال به سرور برقرار نیست.', 'error');
  }

  actions['meet-copy-code'] = function () { if (ST.room) U.copy(ST.room.id, 'کد جلسه کپی شد'); };
  actions['meet-toggle-mic'] = function () { unlockAudio(); if (!ST.joined) return; if (ST.micOn) disableMic(); else enableMic(); };
  actions['meet-toggle-cam'] = function () { unlockAudio(); if (!ST.joined) return; if (ST.camOn) disableCam(); else enableCam(); };
  actions['meet-toggle-screen'] = function () { unlockAudio(); if (!ST.joined) return; toggleScreen(); };
  actions['meet-toggle-hand'] = function () {
    if (!ST.joined) return;
    ST.hand = !ST.hand;
    send({ t: 'meet:update', hand: ST.hand });
    scheduleRender();
  };
  actions['meet-toggle-zerodelay'] = function () {
    ST.zeroDelay = !ST.zeroDelay;
    saveAudioPrefs();
    try { applyZeroDelay(); } catch (e) { /* ignore */ }
    U.toast(ST.zeroDelay
      ? 'Zero Delay Game Mode روشن شد: تأخیر صدا به کمترین مقدار رسید. برای بهترین نتیجه از هدفون استفاده کن.'
      : 'Zero Delay Game Mode خاموش شد.', ST.zeroDelay ? 'success' : 'info');
    if (typeof playTone === 'function') { try { playTone(ST.zeroDelay ? 'join' : 'leave'); } catch (e) { /* ignore */ } }
  };
  actions['meet-toggle-micboost'] = function () {
    ST.micBoost = !ST.micBoost;
    saveAudioPrefs();
    if (ST.micPipeline) {
      try {
        ST.micPipeline.comp.threshold.value = ST.micBoost ? -32 : -22;
        ST.micPipeline.comp.ratio.value = ST.micBoost ? 8 : 3;
        ST.micPipeline.gain.gain.value = ST.micGain * (ST.micBoost ? 1.8 : 1);
      } catch (e) { /* ignore */ }
    }
    scheduleRender();
  };
  actions['meet-toggle-enhance'] = function () {
    ST.enhance = !ST.enhance;
    saveAudioPrefs();
    if (ST.micPipeline) {
      try {
        ST.micPipeline.presence.gain.value = ST.enhance ? 4.5 : 0;
        ST.micPipeline.shelf.gain.value = ST.enhance ? 2.5 : 0;
      } catch (e) { /* ignore */ }
    }
    U.toast(ST.enhance ? 'بهبود کیفیت صدا روشن شد؛ صدایت شفاف‌تر می‌شود.' : 'بهبود کیفیت صدا خاموش شد.', 'info');
    scheduleRender();
  };
  actions['meet-toggle-panel'] = function (el) {
    if (!ST.joined) return;
    const panel = el.dataset.panel;
    const narrow = window.innerWidth <= 860;
    if (narrow) {
      if (ST.sideOpen && ST.panel === panel) ST.sideOpen = false;
      else { ST.panel = panel; ST.sideOpen = true; }
    } else {
      ST.panel = panel;
      ST.sideOpen = true;
    }
    scheduleRender();
  };
  actions['meet-leave'] = function () { leaveRoom({}); };
  actions['meet-mute-all'] = function () {
    if (!isHost()) return;
    send({ t: 'meet:mute-all' });
    U.toast('میکروفون همه بسته شد.', 'info');
  };
  actions['meet-peer-sound'] = function (el) {
    const uid = el.dataset.userId;
    const pref = peerPref(uid);
    pref.muted = !pref.muted;
    const peer = ST.peers[uid];
    if (peer) { peer.muted = pref.muted; routePeerAudio(peer); }
    scheduleRender();
  };
  actions['meet-peer-grant'] = function (el) {
    if (!isHost()) return;
    const uid = el.dataset.userId;
    send({ t: 'meet:mic-grant', userId: uid, allow: true });
    delete ST.micRequests[uid];
    scheduleRender();
  };
  actions['meet-peer-mute'] = function (el) {
    if (!isHost()) return;
    send({ t: 'meet:force-mute', userId: el.dataset.userId });
  };
  actions['meet-peer-kick'] = function (el) {
    if (!isHost()) return;
    const uid = el.dataset.userId;
    const p = participantById(uid);
    U.confirm({
      title: 'اخراج از جلسه',
      message: (p ? p.name : 'این عضو') + ' از جلسه اخراج شود؟',
      confirmText: 'اخراج', danger: true
    }).then(function (ok) { if (ok) send({ t: 'meet:kick', userId: uid }); });
  };

  async function listDevices() {
    const out = { mics: [], speakers: [], labels: false };
    if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return out;
    try {
      const list = await navigator.mediaDevices.enumerateDevices();
      let mi = 0, sp = 0;
      list.forEach(function (d) {
        if (d.kind === 'audioinput') { mi++; out.mics.push({ id: d.deviceId, label: d.label || ('میکروفون ' + mi) }); if (d.label) out.labels = true; }
        if (d.kind === 'audiooutput') { sp++; out.speakers.push({ id: d.deviceId, label: d.label || ('اسپیکر ' + sp) }); }
      });
    } catch (e) { /* ignore */ }
    return out;
  }

  actions['meet-open-settings'] = function () {
    if (!ST.joined) return;
    const host = isHost();
    const body =
      (host
        ? '<div class="modal-section-title" style="margin-top:0">' + icon('shield', 13) + ' تنظیمات میزبان</div>' +
          '<div class="field"><span>اجازهٔ میکروفون اعضا</span><div class="choice-row">' +
            '<label class="choice-card ' + (ST.room.micMode === 'open' ? 'selected' : '') + '"><input type="radio" name="micMode" value="open" ' + (ST.room.micMode === 'open' ? 'checked' : '') + '><span><strong>همه بتوانند</strong><small>هر عضو هر وقت خواست میکروفون را باز می‌کند.</small></span></label>' +
            '<label class="choice-card ' + (ST.room.micMode === 'approval' ? 'selected' : '') + '"><input type="radio" name="micMode" value="approval" ' + (ST.room.micMode === 'approval' ? 'checked' : '') + '><span><strong>با اجازهٔ میزبان</strong><small>باز کردن میکروفون اعضا نیاز به تأیید تو دارد.</small></span></label>' +
          '</div></div>'
        : '') +
      '<div class="modal-section-title"' + (host ? '' : ' style="margin-top:0"') + '>' + icon('sliders', 13) + ' دستگاه‌های صدا</div>' +
      '<label class="field"><span>میکروفون (ورودی صدا)</span><select id="meetMicDevice"><option value="">پیش‌فرض سیستم</option></select></label>' +
      '<label class="field"><span>اسپیکر (خروجی صدا)</span><select id="meetSpeakerDevice"><option value="">پیش‌فرض سیستم</option></select></label>' +
      '<div class="form-hint" id="meetDeviceHint" style="margin-top:-4px;line-height:1.9"></div>' +
      '<p class="form-hint" style="margin:4px 0 0">صدای میکروفون، Voice Boost، میزان حذف نویز (Denoise) و «بهبود کیفیت صدا» برای هر نفر جداگانه است و در کارت خودت در لیست اعضا تنظیم می‌شود. اطلاعات جلسه هم حداکثر ۵ دقیقه بعد از پایان یا بی‌فعالیتی خودکار پاک می‌شود.</p>';
    U.openModal({
      title: 'تنظیمات دیدار', subtitle: 'دستگاه‌های صدا و اجازه‌های جلسه.', size: 'md', body: body,
      footer: '<button type="button" class="btn btn-primary" data-modal-close>باشه</button>',
      onMount: function (el) {
        el.querySelectorAll('input[name="micMode"]').forEach(function (inp) {
          inp.addEventListener('change', function () {
            el.querySelectorAll('.choice-card').forEach(function (c) {
              if (c.querySelector('input[name="micMode"]')) c.classList.remove('selected');
            });
            const card = inp.closest('.choice-card');
            if (card) card.classList.add('selected');
            send({ t: 'meet:settings', micMode: inp.value });
          });
        });
        const micSel = el.querySelector('#meetMicDevice');
        const spkSel = el.querySelector('#meetSpeakerDevice');
        const hint = el.querySelector('#meetDeviceHint');
        listDevices().then(function (devs) {
          if (micSel) {
            micSel.innerHTML = '<option value="">پیش‌فرض سیستم</option>' + devs.mics.map(function (d) {
              return '<option value="' + U.esc(d.id) + '" ' + (d.id === ST.micDeviceId ? 'selected' : '') + '>' + U.esc(d.label) + '</option>';
            }).join('');
          }
          if (spkSel) {
            if (!ST.speakerSupported) {
              spkSel.innerHTML = '<option value="">در این مرورگر پشتیبانی نمی‌شود</option>';
              spkSel.disabled = true;
            } else {
              spkSel.innerHTML = '<option value="">پیش‌فرض سیستم</option>' + devs.speakers.map(function (d) {
                return '<option value="' + U.esc(d.id) + '" ' + (d.id === ST.speakerDeviceId ? 'selected' : '') + '>' + U.esc(d.label) + '</option>';
              }).join('');
            }
          }
          if (hint) {
            hint.textContent = (devs.labels ? '' : 'نام دستگاه‌ها بعد از اجازهٔ میکروفون نمایش داده می‌شود؛ فعلاً با شماره انتخاب کن. ') +
              (ST.speakerSupported ? '' : 'تغییر اسپیکر در این مرورگر پشتیبانی نمی‌شود (در کروم دسکتاپ فعال است).');
          }
        });
        if (micSel) micSel.addEventListener('change', function () {
          ST.micDeviceId = micSel.value || '';
          saveAudioPrefs();
          if (ST.micPipeline) {
            rebuildMic().then(function () { U.toast('میکروفون عوض شد.', 'success'); });
          } else {
            U.toast('میکروفون انتخابی برای بار بعد ذخیره شد.', 'info');
          }
        });
        if (spkSel) spkSel.addEventListener('change', function () {
          ST.speakerDeviceId = spkSel.value || '';
          saveAudioPrefs();
          applySpeakerToAll();
          U.toast('اسپیکر عوض شد.', 'info');
        });
      }
    });
  };

  // =========================================================================
  // server event bindings
  // =========================================================================
  events.on('meet:rooms', function (m) {
    ST.rooms = (m && m.rooms) || [];
    if (currentView() === 'didar' && !ST.joined) scheduleRender();
  });
  events.on('meet:joined', function (m) { if (m && m.room) onJoined(m); });
  events.on('meet:room', function (m) { if (m) onRoom(m.room); });
  events.on('meet:error', function (m) {
    const msg = (m && m.error) || 'خطا در جلسه.';
    if (ST.rejoining) {
      ST.rejoining = false;
      leaveRoom({ silent: true });
    }
    U.toast(msg, 'error');
  });
  events.on('meet:left', function () { /* خروج محلی از قبل انجام شده */ });
  events.on('meet:kicked', function (m) {
    if (!ST.joined) return;
    leaveRoom({ silent: true });
    U.toast('توسط ' + ((m && m.by) || 'میزبان') + ' از جلسه اخراج شدی.', 'info');
  });
  events.on('meet:chat', function (m) {
    if (!ST.joined || !ST.room || !m || !m.msg) return;
    if (!ST.room.chat) ST.room.chat = [];
    if (!ST.room.chat.some(function (x) { return x.id === m.msg.id; })) ST.room.chat.push(m.msg);
    if (ST.panel === 'chat') scheduleRender();
  });
  events.on('meet:mic-request', function (m) {
    if (!isHost() || !m) return;
    ST.micRequests[m.userId] = m.name || 'یک عضو';
    U.toast((m.name || 'یک عضو') + ' درخواست باز کردن میکروفون دارد.', 'info');
    scheduleRender();
  });
  events.on('meet:force', function (m) {
    if (!m) return;
    if (m.action === 'mic-off' && ST.micOn) {
      disableMic(false);
      U.toast('میزبان میکروفون تو را بست.', 'info');
    }
  });
  events.on('rtc:signal', function (m) { handleSignal(m); });
  events.on('conn:state', function (online) {
    if (!ST.joined) {
      if (online && currentView() === 'didar') requestRooms(true);
      return;
    }
    if (!online) {
      U.toast('ارتباط قطع شد؛ در حال اتصال دوباره…', 'info');
      clearTimeout(ST.dropTimer);
      ST.dropTimer = setTimeout(function () {
        if (ST.joined && (!db.isSocketOpen || !db.isSocketOpen())) leaveRoom({ disconnected: true });
      }, 15000);
      return;
    }
    clearTimeout(ST.dropTimer);
    const roomId = ST.room ? ST.room.id : null;
    if (!roomId) return;
    ST.rejoining = true;
    try { cleanupMedia(); } catch (e) { /* ignore */ }
    ST.peers = {};
    ST.knownPeers = {};
    ST.peerRetries = {};
    ST.peerSeen = {};
    ST.micOn = false; ST.camOn = false; ST.sharing = false; ST.hand = false;
    audioSink();
    scheduleRender();
    send({ t: 'meet:join', roomId: roomId });
  });

  MR.meet = {
    renderView: renderView,
    leaveRoom: leaveRoom,
    isInRoom: function () { return ST.joined; },
    requestRooms: requestRooms,
    _state: ST,
    _quality: function () { return ST.quality; }
  };
})();
