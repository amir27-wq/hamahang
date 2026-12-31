(function () {
  const MR = (window.MR = window.MR || {});
  const ms = navigator.mediaSession || null;
  if (!ms) { MR.mediacontrol = { refresh: function () {} }; return; }

  function safe(action, handler) {
    try { ms.setActionHandler(action, handler); } catch (e) { /* unsupported action */ }
  }
  function setMeta(title, artist, album) {
    try {
      ms.metadata = new MediaMetadata({ title: String(title || ''), artist: String(artist || ''), album: String(album || 'هم‌آهنگ') });
    } catch (e) {
      try { ms.metadata = new MediaMetadata({ title: String(title || ''), artist: String(artist || '') }); } catch (e2) { /* ignore */ }
    }
  }
  function setState(s) { try { ms.playbackState = s; } catch (e) { /* ignore */ } }

  let mode = '';
  let lastTitle = '';

  function refresh() {
    if (!ms) return;
    const meetOn = !!(MR.meet && MR.meet.isInRoom && MR.meet.isInRoom());
    if (meetOn) {
      const st = MR.meet._state || {};
      const room = st.room;
      if (!room) return;
      if (mode !== 'meet') {
        mode = 'meet';
        lastTitle = '';
        safe('togglemicrophone', function () { if (MR.actions['meet-toggle-mic']) MR.actions['meet-toggle-mic'](); });
        safe('togglecamera', function () { if (MR.actions['meet-toggle-cam']) MR.actions['meet-toggle-cam'](); });
        safe('hangup', function () { if (MR.actions['meet-leave']) MR.actions['meet-leave'](); });
        safe('stop', function () { if (MR.actions['meet-leave']) MR.actions['meet-leave'](); });
        safe('play', function () { if (!st.micOn && MR.actions['meet-toggle-mic']) MR.actions['meet-toggle-mic'](); });
        safe('pause', function () { if (st.micOn && MR.actions['meet-toggle-mic']) MR.actions['meet-toggle-mic'](); });
        safe('previoustrack', null);
        safe('nexttrack', null);
        safe('seekto', null);
        safe('seekbackward', null);
        safe('seekforward', null);
      }
      const micOn = !!st.micOn;
      const count = (room.participants || []).length;
      const title = 'دیدار — ' + room.title;
      if (title !== lastTitle) { lastTitle = title; setMeta(title, 'جلسهٔ هم‌آهنگ', 'میکروفون را از همین‌جا روشن/خاموش کن'); }
      setState(micOn ? 'playing' : 'paused');
      try { if (typeof ms.setMicrophoneActive === 'function') ms.setMicrophoneActive(micOn); } catch (e) { /* ignore */ }
      try { if (typeof ms.setCameraActive === 'function') ms.setCameraActive(!!st.camOn); } catch (e) { /* ignore */ }
      try { ms.metadata.artist = 'میکروفون: ' + (micOn ? 'روشن' : 'بسته') + ' • ' + count + ' نفر'; } catch (e) { /* ignore */ }
      return;
    }

    const pl = MR.player && MR.player.getState ? MR.player.getState() : null;
    if (pl && pl.current) {
      if (mode !== 'music') {
        mode = 'music';
        lastTitle = '';
        safe('togglemicrophone', null);
        safe('togglecamera', null);
        safe('hangup', null);
        safe('play', function () { MR.player.toggle(); });
        safe('pause', function () { MR.player.toggle(); });
        safe('previoustrack', function () { MR.player.prev(); });
        safe('nexttrack', function () { MR.player.next(); });
        safe('stop', function () {
          const s = MR.player.getState();
          if (s.connection) MR.player.disconnectStage();
          else MR.player.shutdown();
        });
        safe('seekto', function (d) { if (d && typeof d.seekTime === 'number') MR.player.seek(d.seekTime); });
        safe('seekbackward', function () {
          const s = MR.player.getState();
          if (s.canSeek) MR.player.seek(Math.max(0, (s.currentTime || 0) - 10));
        });
        safe('seekforward', function () {
          const s = MR.player.getState();
          if (s.canSeek) MR.player.seek((s.currentTime || 0) + 10);
        });
      }
      const cur = pl.current.track;
      const sub = pl.mode === 'live'
        ? ((pl.isHost ? 'پخش زنده • میزبان' : 'پخش زنده • ' + (pl.hostName || '')) + ' — ' + cur.artist)
        : cur.artist;
      if (cur.title !== lastTitle || !ms.metadata) {
        lastTitle = cur.title;
        setMeta(cur.title, sub, 'هم‌آهنگ');
      } else {
        try { ms.metadata.artist = sub; } catch (e) { /* ignore */ }
      }
      setState(pl.playing ? 'playing' : 'paused');
      try { if (typeof ms.setMicrophoneActive === 'function') ms.setMicrophoneActive(false); } catch (e) { /* ignore */ }
      try {
        if (typeof ms.setPositionState === 'function' && pl.duration > 0 && pl.canSeek) {
          ms.setPositionState({
            duration: Math.max(0.001, pl.duration),
            playbackRate: 1,
            position: Math.max(0, Math.min(pl.duration, pl.currentTime || 0))
          });
        }
      } catch (e) { /* ignore */ }
      return;
    }

    if (mode !== 'idle') {
      mode = 'idle';
      lastTitle = '';
      setState('none');
      try { ms.metadata = null; } catch (e) { /* ignore */ }
    }
  }

  setInterval(refresh, 2500);
  if (MR.events && MR.events.on) {
    ['player:change', 'live:changed', 'live:end'].forEach(function (ev) {
      MR.events.on(ev, function () { setTimeout(refresh, 60); });
    });
  }
  document.addEventListener('visibilitychange', function () { if (!document.hidden) setTimeout(refresh, 100); });

  MR.mediacontrol = { refresh: refresh };
})();
