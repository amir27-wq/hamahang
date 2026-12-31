(function () {
  const MR = (window.MR = window.MR || {});
  const U = MR.util, db = MR.db, events = MR.events;

  let audio = document.getElementById('globalAudio');
  if (!audio) {
    audio = document.createElement('audio');
    audio.id = 'globalAudio';
    audio.preload = 'metadata';
    document.body.appendChild(audio);
  }

  const PREF_KEY = 'hamahang_player_prefs_v1';
  const prefs = (function () {
    try { return JSON.parse(localStorage.getItem(PREF_KEY) || '{}') || {}; } catch (e) { return {}; }
  })();

  const state = {
    connection: null, // {groupId, channelId}
    role: null,       // 'host' | 'listener' | null
    live: null,       // live session snapshot
    current: null,    // {track, groupId}
    queue: [],        // [{track, groupId}]
    index: -1,
    shuffle: !!prefs.shuffle,
    repeat: ['off', 'all', 'one'].includes(prefs.repeat) ? prefs.repeat : 'off',
    rate: [0.75, 1, 1.25, 1.5].includes(Number(prefs.rate)) ? Number(prefs.rate) : 1,
    volume: typeof prefs.volume === 'number' ? U.clamp(prefs.volume, 0, 1) : 0.8,
    muted: !!prefs.muted,
    boost: !!prefs.boost,
    loading: false,
    needsGesture: false,
    duration: 0,
    failedKey: ''
  };

  let loadToken = 0;
  let lastErrorAt = 0;
  const knownLiveIds = {};
  let liveRecvStamp = 0;
  let liveRecvAt = 0;
  let syncTimer = null;
  let boostCtx = null, boostGainNode = null, boostSourceNode = null;

  function cancelSync() {
    if (syncTimer) { clearTimeout(syncTimer); syncTimer = null; }
    state.syncUntil = 0;
  }

  // شروع همگام: تا ۳ ثانیه پخش میزبان را عقب می‌اندازد تا بقیه آهنگ را لود کنند،
  // و اگر میزبان زودتر بخواهد (زدن دکمهٔ پخش یا بعدی) فوراً شروع می‌شود.
  function scheduleLiveStart(waitFor) {
    if (!state.connection || state.role !== 'host' || !state.live || !state.current) return;
    cancelSync();
    const delay = 3000;
    state.syncUntil = Date.now() + delay;
    publishLive();
    emitChange();
    syncTimer = setTimeout(function () {
      syncTimer = null;
      state.syncUntil = 0;
      Promise.resolve(waitFor).then(function (ok) {
        if (ok === false) { emitChange(); return; }
        if (!state.connection || state.role !== 'host' || !state.live || !state.current) { emitChange(); return; }
        attemptPlay().then(function () {
          publishLive();
          emitChange();
        });
      });
    }, delay);
  }

  function savePrefs() {
    try {
      localStorage.setItem(PREF_KEY, JSON.stringify({ shuffle: state.shuffle, repeat: state.repeat, rate: state.rate, volume: state.volume, muted: state.muted, boost: state.boost }));
    } catch (e) { /* ignore */ }
  }

  function currentUserId() { return db.currentUserId(); }

  function trackKey(t) {
    if (!t) return '';
    return t.id + '|' + (t.url ? 'u:' + t.url : 'b:' + (t.blobKey || ''));
  }

  function snapshotTrack(t) {
    return {
      id: t.id, groupId: t.groupId || '', title: t.title || 'بدون نام', artist: t.artist || 'هنرمند ناشناس',
      url: t.url || '', blobKey: t.blobKey || '', fileName: t.fileName || '',
      duration: Number(t.duration) || 0, cover: typeof t.cover === 'number' ? t.cover : U.pickCover(t), emoji: t.emoji || '🎵'
    };
  }

  function currentMode() {
    if (state.connection) return state.live ? 'live' : 'stage';
    return state.current ? 'solo' : 'idle';
  }

  function isHostNow() {
    return !!(state.connection && state.role === 'host' && state.live && (state.live.controllerId || state.live.hostId) === currentUserId());
  }

  function effectiveDuration() {
    if (isFinite(audio.duration) && audio.duration > 0) return audio.duration;
    return (state.current && state.current.track && state.current.track.duration) || 0;
  }

  function getState() {
    const mode = currentMode();
    const uid = currentUserId();
    const cur = state.current;
    const favs = uid && cur ? db.getFavs(uid) : [];
    return {
      mode: mode,
      connection: state.connection,
      role: state.role,
      live: state.live,
      isHost: isHostNow(),
      hostName: state.live ? state.live.hostName : null,
      current: cur,
      queue: state.queue,
      index: state.index,
      playing: !audio.paused && !audio.ended,
      shuffle: state.shuffle,
      repeat: state.repeat,
      rate: state.rate,
      volume: state.volume,
      muted: state.muted,
      boost: state.boost,
      loading: state.loading,
      needsGesture: state.needsGesture,
      duration: effectiveDuration(),
      currentTime: isFinite(audio.currentTime) ? audio.currentTime : 0,
      favorite: !!(cur && favs.includes(cur.track.id)),
      canSeek: mode === 'solo' || (mode === 'live' && state.role === 'host'),
      canNextPrev: mode === 'solo' || (mode === 'live' && state.role === 'host'),
      canShuffleRepeat: mode === 'solo',
      syncing: state.syncUntil > Date.now(),
      syncRemaining: state.syncUntil > Date.now() ? Math.max(0, (state.syncUntil - Date.now()) / 1000) : 0
    };
  }

  function emitChange() {
    events.emit('player:change', getState());
  }

  function emitProgress() {
    events.emit('player:progress', { time: isFinite(audio.currentTime) ? audio.currentTime : 0, duration: effectiveDuration(), loading: state.loading });
  }

  function ensureBoostGraph() {
    if (boostGainNode) return true;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    try {
      boostCtx = new AC();
      boostSourceNode = boostCtx.createMediaElementSource(audio);
      boostGainNode = boostCtx.createGain();
      boostSourceNode.connect(boostGainNode);
      boostGainNode.connect(boostCtx.destination);
      return true;
    } catch (e) {
      boostCtx = null; boostGainNode = null; boostSourceNode = null;
      return false;
    }
  }

  function resumeBoostCtx() {
    try {
      if (boostCtx && boostCtx.state === 'suspended') {
        const pr = boostCtx.resume();
        if (pr && pr.catch) pr.catch(function () { /* ignore */ });
      }
    } catch (e) { /* ignore */ }
  }
  document.addEventListener('pointerdown', resumeBoostCtx, { passive: true });
  document.addEventListener('touchstart', resumeBoostCtx, { passive: true });
  // اگر تقویت صدا از قبل روشن مانده باشد، گراف صدا از همان ابتدا ساخته می‌شود تا واقعاً اعمال شود
  try { if (state.boost) ensureBoostGraph(); } catch (e) { /* ignore */ }

  function applyVolume() {
    try {
      if (boostGainNode) {
        audio.muted = false;
        audio.volume = 1;
        boostGainNode.gain.value = state.muted ? 0 : U.clamp(state.volume, 0, 1) * (state.boost ? 1.8 : 1);
        if (state.boost) resumeBoostCtx();
      } else {
        audio.muted = state.muted;
        audio.volume = U.clamp(state.volume * (state.boost ? 1.8 : 1), 0, 1);
      }
    } catch (e) { /* ignore */ }
    events.emit('player:volume', { volume: state.volume, muted: state.muted, boost: state.boost });
  }

  function toggleBoost() {
    if (!state.boost) {
      if (!ensureBoostGraph()) { U.toast('تقویت صدا در این مرورگر پشتیبانی نمی‌شود.', 'info'); return; }
      resumeBoostCtx();
    }
    state.boost = !state.boost;
    savePrefs();
    applyVolume();
    emitChange();
    U.toast(state.boost ? 'تقویت صدای آهنگ روشن شد (Sound Boost ×1.8).' : 'تقویت صدای آهنگ خاموش شد.', 'info');
  }

  function toastError(msg) {
    const now = Date.now();
    if (now - lastErrorAt < 1800) return;
    lastErrorAt = now;
    U.toast(msg || 'پخش این آهنگ ممکن نشد. لینک یا فایل صوتی را بررسی کن.', 'error');
  }

  function resolveUrl(track) {
    if (track.url) return Promise.resolve(proxiedUrl(track.url));
    if (track.blobKey) return MR.media.getAudioUrl(track.blobKey).catch(function () { throw new Error('فایل صوتی آپلودشده پیدا نشد.'); });
    return Promise.reject(new Error('منبع صوتی این آهنگ در دسترس نیست.'));
  }

  // لینک‌های بیرونی از مسیر خود سرور پخش می‌شوند تا همسان‌مبدأ باشند و Sound Boost (WebAudio) روی همه کار کند
  function proxiedUrl(url) {
    try {
      const abs = new URL(url, location.href);
      if (abs.protocol !== 'http:' && abs.protocol !== 'https:') return url;
      if (abs.origin === location.origin) return url;
      return '/api/audio-stream?url=' + encodeURIComponent(abs.href);
    } catch (e) { return url; }
  }

  function waitMetadata(timeout) {
    if (audio.readyState >= 1) return Promise.resolve();
    return new Promise(function (resolve) {
      let done = false;
      function finish() {
        if (done) return;
        done = true;
        clearTimeout(t);
        audio.removeEventListener('loadedmetadata', finish);
        audio.removeEventListener('error', finish);
        resolve();
      }
      const t = setTimeout(finish, timeout || 6000);
      audio.addEventListener('loadedmetadata', finish);
      audio.addEventListener('error', finish);
    });
  }

  function stopAudio(clearSrc) {
    loadToken++;
    state.loading = false;
    try { audio.pause(); } catch (e) { /* ignore */ }
    if (clearSrc) {
      try { audio.removeAttribute('src'); audio.load(); } catch (e) { /* ignore */ }
    }
  }

  async function loadTrack(track, opts) {
    const token = ++loadToken;
    state.loading = true;
    state.needsGesture = false;
    state.duration = Number(track.duration) || 0;
    emitChange();
    let url;
    try {
      url = await resolveUrl(track);
    } catch (e) {
      if (token === loadToken) {
        state.loading = false;
        toastError(e && e.message);
        emitChange();
      }
      return false;
    }
    if (token !== loadToken) return false;
    try {
      if (state.boost && !boostGainNode) ensureBoostGraph();
      if (state.boost) resumeBoostCtx();
      audio.src = url;
      audio.load();
      audio.playbackRate = state.connection ? 1 : state.rate;
    } catch (e) {
      state.loading = false;
      toastError('این فایل صوتی قابل پخش نیست.');
      emitChange();
      return false;
    }
    applyVolume();
    // در پخش زنده منتظر ماندن طولانی برای متادیتا باعث تأخیر و ناهماهنگی می‌شود؛ کوتاه صبر می‌کنیم
    const waitMs = (opts && opts.fast) ? 1100 : 7000;
    await waitMetadata(waitMs);
    if (token !== loadToken) return false;
    state.loading = false;
    if (audio.error) {
      state.failedKey = trackKey(track);
      toastError('فایل صوتی پیدا نشد یا قابل پخش نیست. لینک یا فایل را بررسی کن.');
      emitChange();
      return false;
    }
    state.failedKey = '';
    state.duration = effectiveDuration();
    emitChange();
    return true;
  }

  function attemptPlay() {
    state.needsGesture = false;
    let p;
    try { p = audio.play(); }
    catch (e) {
      state.needsGesture = true;
      emitChange();
      return Promise.resolve(false);
    }
    if (!p || typeof p.then !== 'function') {
      emitChange();
      return Promise.resolve(!audio.paused);
    }
    return p.then(function () {
      state.needsGesture = false;
      emitChange();
      return true;
    }).catch(function (err) {
      const name = err && err.name;
      if (name === 'NotAllowedError') {
        state.needsGesture = true;
      } else if (name !== 'AbortError') {
        toastError();
      }
      emitChange();
      return false;
    });
  }

  // ---------------- audio events ----------------
  audio.addEventListener('play', function () {
    state.needsGesture = false;
    emitChange();
  });
  audio.addEventListener('pause', function () {
    emitChange();
  });
  audio.addEventListener('timeupdate', function () {
    emitProgress();
  });
  audio.addEventListener('loadedmetadata', function () {
    state.duration = effectiveDuration();
    emitProgress();
    emitChange();
  });
  audio.addEventListener('canplay', function () {
    if (!state.connection || !state.live) return;
    if (state.role !== 'listener') return;
    if (state.pendingLiveSync) {
      state.pendingLiveSync = false;
      syncToSession(state.live, true);
    } else {
      syncToSession(state.live, false);
    }
  });
  audio.addEventListener('error', function () {
    if (!audio.getAttribute('src') || !audio.src) return;
    if (state.loading) return;
    toastError();
    emitChange();
  });
  audio.addEventListener('ended', function () {
    handleEnded();
  });

  // ---------------- solo playback ----------------
  function nextSolo(auto) {
    const len = state.queue.length;
    if (!len) return;
    if (auto && state.repeat === 'one') {
      try { audio.currentTime = 0; } catch (e) { /* ignore */ }
      attemptPlay();
      return;
    }
    let n = -1;
    if (state.shuffle && len > 1) {
      let guard = 0;
      do { n = Math.floor(Math.random() * len); } while (n === state.index && guard++ < 20);
    } else {
      n = state.index + 1;
      if (n >= len) {
        if (state.repeat === 'all' || !auto) n = 0;
        else {
          try { audio.pause(); audio.currentTime = 0; } catch (e) { /* ignore */ }
          emitChange();
          return;
        }
      }
    }
    playSoloItem(n);
  }

  function prevSolo() {
    const len = state.queue.length;
    if (!len) return;
    if (audio.currentTime > 3) {
      try { audio.currentTime = 0; } catch (e) { /* ignore */ }
      emitProgress();
      return;
    }
    let n;
    if (state.shuffle && len > 1) {
      do { n = Math.floor(Math.random() * len); } while (n === state.index);
    } else {
      n = state.index - 1;
      if (n < 0) n = state.repeat === 'all' ? len - 1 : 0;
    }
    if (n === state.index) {
      try { audio.currentTime = 0; } catch (e) { /* ignore */ }
      if (audio.paused) attemptPlay();
      emitProgress();
      return;
    }
    playSoloItem(n);
  }

  function playSoloItem(i) {
    const item = state.queue[i];
    if (!item) return;
    state.index = i;
    state.current = { track: item.track, groupId: item.groupId };
    state.needsGesture = false;
    emitChange();
    loadTrack(item.track).then(function (ok) {
      if (ok && !state.connection && state.current && state.current.track.id === item.track.id) attemptPlay();
    });
  }

  function handleEnded() {
    if (state.connection) {
      if (state.role === 'host' && state.live) {
        liveNext(true);
      } else if (state.role === 'listener' && state.live) {
        const sid = state.connection.channelId;
        const sessionId = state.live.id;
        const trackId = state.live.track.id;
        setTimeout(function () {
          if (!state.connection || state.connection.channelId !== sid || state.role !== 'listener' || !state.live) return;
          const fresh = db.getLive(sid);
          if (!fresh) { handleLiveEnded(sid); return; }
            if (fresh.id === sessionId && fresh.track.id === trackId) {
            if (fresh.updatedAt > (state.live.updatedAt || 0)) applyLiveSession(fresh, { force: true });
          }
        }, 450);
      }
      return;
    }
    nextSolo(true);
  }

  // ---------------- live stage ----------------
  function teardownStage(endSession) {
    cancelSync();
    if (endSession && state.connection && state.role === 'host' && state.live) {
      try { db.endLive(state.connection.channelId); } catch (e) { /* ignore */ }
      events.emit('live:changed', { stageId: state.connection.channelId, ended: true });
    }
    stopAudio(true);
    state.connection = null;
    state.live = null;
    state.role = null;
    state.current = null;
    state.queue = [];
    state.index = -1;
    state.needsGesture = false;
    state.pendingLiveSync = false;
    state.shuffle = !!prefs.shuffle;
    MR.presence.setStage(null);
  }

  function connectStage(groupId, stageId) {
    if (state.connection && state.connection.channelId === stageId) return;
    if (state.connection) teardownStage(true);
    else stopAudio(true);
    state.live = null; state.role = null; state.current = null; state.queue = []; state.index = -1; state.needsGesture = false;
    state.connection = { groupId: groupId, channelId: stageId };
    MR.presence.setStage(stageId);
    emitChange();
    const session = db.getLive(stageId);
    if (session) applyLiveSession(session, { force: true, fromConnect: true });
  }

  function disconnectStage() {
    if (!state.connection) return;
    const stageId = state.connection.channelId;
    const wasHost = state.role === 'host' && state.live;
    if (wasHost) {
      try { db.endLive(stageId); } catch (e) { /* ignore */ }
      events.emit('live:changed', { stageId: stageId, ended: true });
    }
    teardownStage(false);
    emitChange();
    if (wasHost) U.toast('اجرای زنده پایان یافت و از استیج خارج شدی.', 'info');
  }

  function handleLiveEnded(stageId, opts) {
    opts = opts || {};
    if (!state.connection || state.connection.channelId !== stageId) return;
    cancelSync();
    const wasListening = !!(state.live && state.role === 'listener');
    stopAudio(true);
    state.live = null;
    state.role = null;
    state.current = null;
    state.queue = [];
    state.index = -1;
    state.needsGesture = false;
    state.pendingLiveSync = false;
    emitChange();
    if (wasListening && !opts.silent) U.toast('اجرای زنده تمام شد. حالا می‌تونی خودت پخش رو شروع کنی.', 'info');
  }

  function publishLive() {
    if (!state.connection || state.role !== 'host' || !state.live || !state.current) return;
    const user = db.currentUser();
    const s = state.live;
    s.track = snapshotTrack(state.current.track);
    s.index = state.index;
    s.queue = state.queue.map(function (it) { return it.track.id; });
    s.isPlaying = !audio.paused && !audio.ended && !state.loading;
    s.position = isFinite(audio.currentTime) ? audio.currentTime : 0;
    s.updatedAt = Date.now();
    if (!s.controllerId) s.controllerId = s.hostId;
    if (user && s.hostId === user.id) {
      s.hostName = user.displayName;
      s.hostAvatar = { emoji: user.avatarEmoji, color: user.color };
    }
    state.live = s;
    try { db.setLive(state.connection.channelId, s); } catch (e) { /* ignore */ }
  }

  async function startLive(track) {
    if (!state.connection) throw new Error('اول وارد یک استیج زنده شو.');
    const user = db.currentUser();
    if (!user) throw new Error('ابتدا وارد حساب شو.');
    const groupId = state.connection.groupId, stageId = state.connection.channelId;
    const existing = db.getLive(stageId);
    if (existing && (existing.controllerId || existing.hostId) !== user.id) {
      throw new Error(existing.hostName + ' همین حالا در حال پخش زنده است.');
    }
    const tracks = db.getTracks(groupId).slice();
    let idx = tracks.findIndex(function (t) { return t.id === track.id; });
    if (idx === -1) { tracks.unshift(track); idx = 0; }
    const ordered = tracks.slice(idx).concat(tracks.slice(0, idx));
    const items = ordered.map(function (t) { return { track: t, groupId: groupId }; });
    state.role = 'host';
    state.queue = items;
    state.index = 0;
    state.current = { track: items[0].track, groupId: groupId };
    state.live = {
      id: U.uid('live'), groupId: groupId, stageId: stageId,
      hostId: user.id, controllerId: user.id, hostName: user.displayName, hostAvatar: { emoji: user.avatarEmoji, color: user.color },
      track: snapshotTrack(items[0].track), queue: items.map(function (it) { return it.track.id; }),
      index: 0, isPlaying: false, position: 0, updatedAt: Date.now()
    };
    state.needsGesture = false;
    try {
      // سرور بررسی می‌کند که میزبان دیگری همین حالا در حال پخش نباشد
      await db.claimLive(stageId, state.live);
    } catch (ex) {
      state.role = null; state.live = null; state.current = null; state.queue = []; state.index = -1;
      emitChange();
      throw ex;
    }
    emitChange();
    // بلافاصله «در حال آماده‌سازی» را اعلام کن تا شنوندگان همان لحظه آهنگ را پیش‌بارگذاری کنند
    publishLive();
    const loadP = loadTrack(items[0].track, { fast: true });
    scheduleLiveStart(loadP);
    const ok = await loadP;
    if (state.role !== 'host' || !state.live || !state.connection || state.connection.channelId !== stageId) return;
    if (!ok) {
      cancelSync();
      state.live = null; state.role = null; state.current = null; state.queue = []; state.index = -1;
      emitChange();
      return;
    }
    knownLiveIds[stageId] = state.live.id;
    events.emit('live:changed', { stageId: stageId });
  }

  async function livePlayIndex(n) {
    if (!state.connection || state.role !== 'host' || !state.live) return;
    const item = state.queue[n];
    if (!item) return;
    const stageId = state.connection.channelId;
    state.index = n;
    state.current = { track: item.track, groupId: state.connection.groupId };
    state.live.track = snapshotTrack(item.track);
    state.live.index = n;
    state.live.queue = state.queue.map(function (it) { return it.track.id; });
    state.live.isPlaying = false;
    state.live.position = 0;
    state.live.updatedAt = Date.now();
    state.needsGesture = false;
    emitChange();
    // اعلام فوری آهنگ بعدی پیش از لود شدن؛ شنوندگان هم‌زمان با میزبان آن را لود می‌کنند
    publishLive();
    const loadP = loadTrack(item.track, { fast: true });
    scheduleLiveStart(loadP);
    const ok = await loadP;
    if (!ok || state.role !== 'host' || !state.live || !state.connection || state.connection.channelId !== stageId) return;
    return true;
  }

  function liveNext() {
    if (!state.connection || state.role !== 'host' || !state.live) return;
    if (!state.queue.length) return;
    const n = state.index + 1 >= state.queue.length ? 0 : state.index + 1;
    livePlayIndex(n);
  }

  function livePrev() {
    if (!state.connection || state.role !== 'host' || !state.live) return;
    if (audio.currentTime > 3) {
      try { audio.currentTime = 0; } catch (e) { /* ignore */ }
      publishLive();
      emitProgress();
      return;
    }
    if (!state.queue.length) return;
    const n = state.index - 1 < 0 ? state.queue.length - 1 : state.index - 1;
    livePlayIndex(n);
  }

  function endLive() {
    if (!state.connection) return;
    const stageId = state.connection.channelId;
    const wasHost = state.role === 'host' && state.live;
    if (wasHost) {
      try { db.endLive(stageId); } catch (e) { /* ignore */ }
      delete knownLiveIds[stageId];
      events.emit('live:changed', { stageId: stageId, ended: true });
    }
    handleLiveEnded(stageId, { silent: true });
  }

  function noteLiveRecv(session) {
    const stamp = session && session.updatedAt ? session.updatedAt : 0;
    if (stamp !== liveRecvStamp) {
      liveRecvStamp = stamp;
      liveRecvAt = Date.now();
    }
  }

  // همگام‌سازی پخش با جلسهٔ زنده؛ مبنای زمان، لحظهٔ دریافت در همین دستگاه است تا اختلاف ساعت دستگاه‌ها اثری نداشته باشد
  function syncToSession(session, force) {
    if (!state.connection || !session) return;
    if (audio.error) return;
    const now = Date.now();
    const elapsed = session.isPlaying ? Math.max(0, (now - (liveRecvAt || now)) / 1000) : 0;
    let target = (session.position || 0) + elapsed;
    const dur = effectiveDuration();
    if (dur > 0) target = Math.min(target, Math.max(0, dur - 0.25));
    const drift = Math.abs((audio.currentTime || 0) - target);
    const canSeek = audio.readyState >= 1;
    if (session.isPlaying) {
      if (!canSeek) state.pendingLiveSync = true;
      if (canSeek && (force || drift > 0.55)) {
        try { audio.currentTime = target; } catch (e) { /* ignore */ }
      }
      if (audio.paused && (!state.needsGesture || force)) attemptPlay();
    } else {
      if (canSeek && (force || drift > 0.35)) {
        try { audio.currentTime = target; } catch (e) { /* ignore */ }
      }
      if (!audio.paused) audio.pause();
    }
  }

  function syncListenerAudio(session, force) {
    if (!state.connection || state.role !== 'listener' || !session) return;
    syncToSession(session, force);
  }

  function applyLiveSession(session, opts) {
    opts = opts || {};
    if (!state.connection || !session) return;
    if (session.stageId && session.stageId !== state.connection.channelId) return;
    noteLiveRecv(session);
    const meId = currentUserId();
    const controllerId = session.controllerId || session.hostId;
    if (state.role === 'host' && state.live && state.live.id === session.id && controllerId === meId) return;

    const previous = state.live;
    const prevKey = state.current ? trackKey(state.current.track) : '';
    const amController = controllerId === meId;
    state.role = amController ? 'host' : 'listener';
    state.live = session;
    const groupId = session.groupId || state.connection.groupId;
    const tracks = db.getTracks(groupId);
    const byId = {};
    tracks.forEach(function (t) { byId[t.id] = t; });
    const items = [];
    (session.queue || []).forEach(function (id) {
      if (byId[id]) items.push({ track: byId[id], groupId: groupId });
      else if (session.track && id === session.track.id) items.push({ track: session.track, groupId: groupId });
    });
    if (!items.length) items.push({ track: session.track, groupId: groupId });
    let idx = items.findIndex(function (it) { return it.track.id === session.track.id; });
    if (idx === -1) { items.unshift({ track: session.track, groupId: groupId }); idx = 0; }
    items[idx] = { track: session.track, groupId: groupId };
    state.queue = items;
    state.index = idx;
    state.current = { track: session.track, groupId: groupId };

    const key = trackKey(session.track);
    const changed = key !== prevKey;
    const semantic = !previous || previous.id !== session.id || previous.hostId !== session.hostId ||
      (previous.controllerId || previous.hostId) !== controllerId ||
      previous.isPlaying !== session.isPlaying || previous.index !== session.index ||
      previous.track.id !== session.track.id || previous.track.title !== session.track.title ||
      previous.track.artist !== session.track.artist ||
      (previous.queue || []).join(',') !== (session.queue || []).join(',');

    if (changed) {
      state.needsGesture = false;
      emitChange();
      loadTrack(session.track, { fast: true }).then(function (ok) {
        if (!ok || !state.connection || !state.live || state.live.id !== session.id) return;
        if (state.role === 'host' && (state.live.controllerId || state.live.hostId) !== currentUserId()) return;
        syncToSession(state.live, true);
      });
    } else {
      const forceSync = opts.force || (previous && previous.isPlaying !== session.isPlaying);
      if (state.role === 'host') {
        if (amController) syncToSession(session, forceSync);
      } else {
        syncToSession(session, forceSync);
      }
      if (semantic) emitChange();
    }
  }

  // واگذاری کنترل پخش استیج به عضو دیگر
  async function giveControl(targetUserId) {
    if (!state.connection || !isHostNow()) return false;
    const stageId = state.connection.channelId;
    try {
      const session = await db.setLiveController(stageId, targetUserId);
      if (session) {
        noteLiveRecv(session);
        if ((session.controllerId || session.hostId) !== currentUserId()) {
          applyLiveSession(session, { force: true });
        } else {
          state.live = session;
          emitChange();
        }
      }
      return true;
    } catch (e) {
      U.toast((e && e.message) || 'واگذاری پخش ممکن نشد.', 'error');
      return false;
    }
  }

  // bus listeners
  events.on('live:update', function (m) {
    if (!m || !m.session) return;
    if (knownLiveIds[m.stageId] !== m.session.id) {
      knownLiveIds[m.stageId] = m.session.id;
      events.emit('live:changed', { stageId: m.stageId, started: true });
    }
    if (state.connection && state.connection.channelId === m.stageId) {
      applyLiveSession(m.session, {});
    }
  });
  events.on('live:end', function (m) {
    if (!m) return;
    delete knownLiveIds[m.stageId];
    events.emit('live:changed', { stageId: m.stageId, ended: true });
    if (state.connection && state.connection.channelId === m.stageId) {
      handleLiveEnded(m.stageId);
    }
  });
  events.on('live:storage', function () {
    if (!state.connection) return;
    const sid = state.connection.channelId;
    const fresh = db.getLive(sid);
    if (fresh) applyLiveSession(fresh, {});
    else if (state.live) handleLiveEnded(sid);
  });
  events.on('favs:remote', function (m) {
    if (!m || m.userId === currentUserId()) emitChange();
  });
  events.on('db:remote', function (m) {
    if (m && m.scope === 'users' && state.role === 'host' && state.live) publishLive();
  });

  // ---------------- public controls ----------------
  function playTrack(track, groupId, opts) {
    opts = opts || {};
    if (state.connection) {
      teardownStage(true);
    }
    const q = (opts.queue && opts.queue.length ? opts.queue : [track]).map(function (t) { return { track: t, groupId: groupId }; });
    let idx = opts.index != null ? opts.index : q.findIndex(function (it) { return it.track.id === track.id; });
    if (idx < 0) idx = 0;
    state.queue = q;
    state.index = idx;
    state.current = { track: q[idx].track, groupId: groupId };
    state.live = null;
    state.role = null;
    state.needsGesture = false;
    emitChange();
    return loadTrack(q[idx].track).then(function (ok) {
      if (!ok) return false;
      if (opts.autoplay === false) return true;
      return attemptPlay();
    });
  }

  function toggle() {
    if (state.connection) {
      if (state.role === 'host' && state.live) {
        if (state.syncUntil > Date.now()) {
          // شروع فوری پیش از پایان مهلت ۳ ثانیه‌ای
          cancelSync();
          attemptPlay().then(function () { publishLive(); emitChange(); });
          return;
        }
        if (audio.paused) {
          attemptPlay().then(function () { publishLive(); });
        } else {
          audio.pause();
          publishLive();
        }
      } else if (state.role === 'listener' && state.live && state.needsGesture) {
        syncListenerAudio(state.live, true);
      }
      return;
    }
    if (!state.current) return;
    if (audio.ended) { try { audio.currentTime = 0; } catch (e) { /* ignore */ } }
    if (audio.paused) attemptPlay();
    else audio.pause();
  }

  function retryPlay() {
    if (state.connection && state.role === 'listener' && state.live) {
      syncListenerAudio(state.live, true);
    } else if (state.current) {
      attemptPlay();
    }
  }

  function next() {
    if (state.connection) {
      if (state.role === 'host' && state.live) liveNext();
      return;
    }
    nextSolo(false);
  }

  function prev() {
    if (state.connection) {
      if (state.role === 'host' && state.live) livePrev();
      return;
    }
    prevSolo();
  }

  function seek(sec) {
    if (state.connection) {
      if (state.role === 'host' && state.live) {
        try { audio.currentTime = Math.max(0, Number(sec) || 0); } catch (e) { /* ignore */ }
        publishLive();
        emitProgress();
      }
      return;
    }
    if (!state.current) return;
    try { audio.currentTime = Math.max(0, Number(sec) || 0); } catch (e) { /* ignore */ }
    emitProgress();
  }

  function setVolume(v) {
    state.volume = U.clamp(Number(v) || 0, 0, 1);
    if (state.volume > 0) state.muted = false;
    applyVolume();
    savePrefs();
  }

  function toggleMute() {
    state.muted = !state.muted;
    applyVolume();
    savePrefs();
    emitChange();
  }

  function toggleShuffle() {
    if (state.connection) return;
    state.shuffle = !state.shuffle;
    savePrefs();
    emitChange();
  }

  function cycleRepeat() {
    if (state.connection) return;
    state.repeat = state.repeat === 'off' ? 'all' : (state.repeat === 'all' ? 'one' : 'off');
    savePrefs();
    emitChange();
  }

  function cycleRate() {
    if (state.connection) return;
    const rates = [1, 1.25, 1.5, 0.75];
    const i = rates.indexOf(state.rate);
    state.rate = rates[(i + 1) % rates.length];
    try { audio.playbackRate = state.rate; } catch (e) { /* ignore */ }
    savePrefs();
    emitChange();
  }

  function toggleFavorite() {
    const uid = currentUserId();
    if (!uid || !state.current) return;
    try {
      db.toggleFav(uid, state.current.track.id);
      emitChange();
    } catch (e) { U.toast(e.message || 'خطا در ذخیره علاقه‌مندی', 'error'); }
  }

  function addToQueue(track, groupId) {
    if (state.connection) return { ok: false, msg: 'در پخش زنده، صف آهنگ‌ها توسط میزبان تعیین می‌شود.' };
    if (!state.current) {
      playTrack(track, groupId);
      return { ok: true, msg: 'پخش شروع شد.' };
    }
    state.queue.push({ track: track, groupId: groupId });
    emitChange();
    return { ok: true, msg: 'به صف اضافه شد.' };
  }

  function playNext(track, groupId) {
    if (state.connection) return { ok: false, msg: 'در پخش زنده، صف آهنگ‌ها توسط میزبان تعیین می‌شود.' };
    if (!state.current) {
      playTrack(track, groupId);
      return { ok: true, msg: 'پخش شروع شد.' };
    }
    const at = Math.max(0, state.index + 1);
    state.queue.splice(at, 0, { track: track, groupId: groupId });
    emitChange();
    return { ok: true, msg: 'بعدی پخش می‌شود.' };
  }

  function removeFromQueue(i) {
    if (state.connection) return;
    if (i === state.index || i < 0 || i >= state.queue.length) return;
    state.queue.splice(i, 1);
    if (i < state.index) state.index--;
    emitChange();
  }

  function clearQueue() {
    if (state.connection) return;
    if (state.current && state.queue[state.index]) {
      state.queue = [state.queue[state.index]];
      state.index = 0;
    } else {
      state.queue = [];
      state.index = -1;
    }
    emitChange();
  }

  function playAt(i) {
    if (state.connection) return;
    if (i < 0 || i >= state.queue.length) return;
    if (i === state.index) {
      if (audio.paused) attemptPlay();
      return;
    }
    playSoloItem(i);
  }

  function sendReaction(emoji) {
    if (!state.connection) return;
    const u = db.currentUser();
    if (!u) return;
    const payload = {
      type: 'live:reaction', stageId: state.connection.channelId, groupId: state.connection.groupId,
      userId: u.id, userName: u.displayName, emoji: emoji, id: U.uid('r'), at: Date.now()
    };
    db.sendBus(payload);
    events.emit('live:reaction', payload);
  }

  function shutdown() {
    cancelSync();
    if (state.connection && state.role === 'host' && state.live) {
      const sid = state.connection.channelId;
      try { db.endLive(sid); } catch (e) { /* ignore */ }
      delete knownLiveIds[sid];
      events.emit('live:changed', { stageId: sid, ended: true });
    }
    stopAudio(true);
    state.connection = null; state.live = null; state.role = null; state.current = null;
    state.queue = []; state.index = -1; state.needsGesture = false; state.loading = false;
    MR.presence.setStage(null);
    emitChange();
  }

  // host heartbeat + listener watchdog
  setInterval(function () {
    if (isHostNow()) {
      publishLive();
    } else if (state.connection && state.role === 'host' && state.live) {
      // اجرا هنوز فعال است ولی کنترل پخش دست عضو دیگری است؛ از سرور تازه‌سازی کن
      const sid = state.connection.channelId;
      const fresh = db.getLive(sid);
      if (!fresh) handleLiveEnded(sid);
      else if (fresh.updatedAt > (state.live.updatedAt || 0)) applyLiveSession(fresh, {});
    } else if (state.connection && state.role === 'listener' && state.live) {
      const sid = state.connection.channelId;
      const fresh = db.getLive(sid);
      if (!fresh) {
        handleLiveEnded(sid);
      } else if (fresh.id !== state.live.id || fresh.updatedAt > (state.live.updatedAt || 0)) {
        applyLiveSession(fresh, {});
      }
    }
  }, 900);

  // initial audio prefs
  applyVolume();

  MR.player = {
    getState: getState,
    isHost: isHostNow,
    playTrack: playTrack,
    toggle: toggle,
    retryPlay: retryPlay,
    next: next,
    prev: prev,
    seek: seek,
    setVolume: setVolume,
    toggleMute: toggleMute,
    toggleShuffle: toggleShuffle,
    cycleRepeat: cycleRepeat,
    cycleRate: cycleRate,
    toggleFavorite: toggleFavorite,
    addToQueue: addToQueue,
    playNext: playNext,
    removeFromQueue: removeFromQueue,
    clearQueue: clearQueue,
    playAt: playAt,
    connectStage: connectStage,
    disconnectStage: disconnectStage,
    startLive: startLive,
    endLive: endLive,
    giveControl: giveControl,
    toggleBoost: toggleBoost,
    sendReaction: sendReaction,
    shutdown: shutdown,
    _audio: audio
  };
})();
