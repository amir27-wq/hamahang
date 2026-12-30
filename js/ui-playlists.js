(function () {
  const MR = (window.MR = window.MR || {});
  const U = MR.util, db = MR.db;
  const actions = (MR.actions = MR.actions || {});
  const icon = MR.icon;

  function st() { return MR.app.state; }
  function uid() { return db.currentUserId(); }
  function curGroup() { return db.getGroup(st().groupId); }
  function playlistIdFromKey(key) {
    const k = String(key || '');
    return k.indexOf('playlist:') === 0 ? k.slice('playlist:'.length) : null;
  }
  function curPlaylist() {
    const g = curGroup();
    const pid = playlistIdFromKey(st().channelKey);
    if (!g || !pid) return null;
    return db.getPlaylist(g.id, pid);
  }
  function playlistTracks(pl) {
    const g = curGroup();
    if (!g || !pl) return [];
    const byId = {};
    db.getTracks(g.id).forEach(function (t) { byId[t.id] = t; });
    return (pl.trackIds || []).map(function (id) { return byId[id]; }).filter(Boolean);
  }

  function coverArt(pl) {
    const idx = typeof pl.cover === 'number' ? ((pl.cover % U.GRADIENTS.length) + U.GRADIENTS.length) % U.GRADIENTS.length : 0;
    return '<span class="track-art xl" style="background:' + U.GRADIENTS[idx] + '"><span>' + U.esc(pl.emoji || '🎵') + '</span></span>';
  }

  function setBusy(btn, busy, text) {
    if (!btn) return;
    if (busy) { btn.dataset.label = btn.innerHTML; btn.disabled = true; btn.innerHTML = '<span class="spin" style="display:inline-flex">' + icon('disc', 16) + '</span> ' + (text || '…'); }
    else { btn.disabled = false; if (btn.dataset.label) btn.innerHTML = btn.dataset.label; }
  }

  // =========================================================================
  // VIEW
  // =========================================================================
  function renderView() {
    const main = document.getElementById('main');
    if (!main) return;
    const g = curGroup(), pl = curPlaylist();
    if (!g || !pl) return;
    const tracks = playlistTracks(pl);
    const total = tracks.reduce(function (s, t) { return s + (Number(t.duration) || 0); }, 0);
    const creator = db.getUser(pl.createdBy);
    const actionsHTML =
      '<button type="button" class="icon-btn" data-action="open-add-playlist-tracks" title="افزودن آهنگ از کتابخانه">' + icon('plus', 19) + '</button>' +
      '<button type="button" class="icon-btn" data-action="open-edit-playlist" title="ویرایش پلی‌لیست">' + icon('edit', 19) + '</button>' +
      '<button type="button" class="icon-btn" data-action="toggle-members" title="اعضای گروه">' + icon('users', 19) + '</button>';
    const body =
      '<div class="library-scroll">' +
        '<section class="lib-hero">' +
          coverArt(pl) +
          '<div class="lib-hero-text"><h3>' + U.esc(pl.name) + '</h3>' +
          '<p>پلی‌لیست گروه «' + U.esc(g.name) + '»' + (creator ? ' • ساخته‌شده توسط ' + U.esc(creator.displayName) : '') +
          '. آهنگ‌های کتابخانه را به این پلی‌لیست اضافه کن تا همه با هم و به ترتیب پخش بشن.</p>' +
          '<div class="lib-count"><span class="chip">' + icon('music', 11) + ' ' + tracks.length + ' آهنگ</span>' +
          (total > 0 ? '<span class="chip">' + icon('clock', 11) + ' ' + U.fmtDuration(total) + '</span>' : '') +
          '<span class="chip">' + icon('list', 11) + ' پلی‌لیست گروهی</span></div>' +
          '<div class="hero-actions" style="margin-top:13px">' +
            '<button type="button" class="btn btn-primary" data-action="playlist-play" ' + (tracks.length ? '' : 'disabled') + '>' + icon('play', 17) + ' پخش پلی‌لیست</button>' +
            '<button type="button" class="btn btn-ghost" data-action="open-add-playlist-tracks">' + icon('plus', 17) + ' افزودن آهنگ</button>' +
            '<button type="button" class="btn btn-ghost" data-action="open-edit-playlist">' + icon('edit', 16) + ' ویرایش</button>' +
          '</div>' +
          '</div></section>' +
        '<div id="playlistTracksWrap"></div>' +
      '</div>';
    main.innerHTML = MR.shell.headerHTML({ icon: 'list', title: pl.name, topic: 'پلی‌لیست • ' + tracks.length + ' آهنگ', actions: actionsHTML }) + '<div class="library-view">' + body + '</div>';
    refreshList();
  }

  function refreshList() {
    const wrap = document.getElementById('playlistTracksWrap');
    if (!wrap) return;
    const g = curGroup(), pl = curPlaylist();
    if (!g || !pl) { wrap.innerHTML = ''; return; }
    const tracks = playlistTracks(pl);
    if (!tracks.length) {
      wrap.innerHTML = '<div class="lib-empty"><div class="big">🎵</div><strong>این پلی‌لیست هنوز آهنگی نداره</strong>' +
        '<p>از کتابخانه گروه آهنگ اضافه کن تا این‌جا جمع بشن و با یک دکمه پخششون کنی.</p>' +
        '<button type="button" class="btn btn-primary" data-action="open-add-playlist-tracks">' + icon('plus', 17) + ' افزودن آهنگ از کتابخانه</button></div>';
      return;
    }
    const pst = MR.player.getState();
    const curId = pst.current ? pst.current.track.id : null;
    let html = '<div class="track-list">';
    tracks.forEach(function (t, i) {
      const isCur = curId === t.id;
      const addedBy = db.getUser(t.addedBy);
      html += '<div class="track-row ' + (isCur ? 'current' : '') + '" data-track-id="' + t.id + '">' +
        '<span class="track-index">' + (isCur ? icon('volume', 14) : String(i + 1)) + '</span>' +
        U.trackArt(t) +
        '<button type="button" class="track-main" data-action="playlist-play-track" data-track-id="' + t.id + '" title="پخش از این آهنگ">' +
          '<span class="track-title">' + U.esc(t.title) + (isCur ? ' <span class="track-now-badge">در حال پخش</span>' : '') + '</span>' +
          '<span class="track-sub">' + U.esc(t.artist) + ' • اضافه‌شده توسط ' + U.esc(addedBy ? addedBy.displayName : 'کاربر') + '</span>' +
        '</button>' +
        '<span class="track-meta"><span class="track-dur">' + U.fmtDuration(t.duration) + '</span></span>' +
        '<div class="track-actions">' +
          '<button type="button" class="icon-btn play-now" data-action="playlist-play-track" data-track-id="' + t.id + '" title="پخش">' + icon('play', 16) + '</button>' +
          '<button type="button" class="icon-btn danger" data-action="playlist-remove-track" data-track-id="' + t.id + '" title="حذف از پلی‌لیست">' + icon('x', 16) + '</button>' +
        '</div></div>';
    });
    html += '</div>';
    wrap.innerHTML = html;
  }

  // =========================================================================
  // CREATE / EDIT MODAL
  // =========================================================================
  function openPlaylistModal(playlistId) {
    const g = curGroup();
    if (!g) return;
    if (!g.members[uid()]) { U.toast('تو عضو این گروه نیستی.', 'error'); return; }
    const editing = playlistId ? db.getPlaylist(g.id, playlistId) : null;
    if (playlistId && !editing) { U.toast('پلی‌لیست پیدا نشد.', 'error'); return; }
    const cover = editing && typeof editing.cover === 'number' ? editing.cover % U.GRADIENTS.length : 0;
    const emoji = (editing && editing.emoji) || '🎵';
    const coverHTML = '<div class="cover-grid">' + U.GRADIENTS.map(function (grad, i) {
      return '<button type="button" class="cover-pick ' + (i === cover ? 'selected' : '') + '" style="background:' + grad + '" data-cover="' + i + '">' + (i === cover ? '♪' : '') + '</button>';
    }).join('') + '</div><input type="hidden" name="cover" value="' + cover + '">';
    const body =
      '<form id="playlistForm" novalidate>' +
        '<label class="field"><span>نام پلی‌لیست</span><input name="name" maxlength="60" value="' + U.esc(editing ? editing.name : '') + '" placeholder="مثلاً شب‌های آروم" required></label>' +
        '<div class="field"><span>کاور پلی‌لیست</span>' + coverHTML + '</div>' +
        '<div class="field"><span>ایموجی کاور</span><div class="emoji-grid-sm">' + U.EMOJIS.map(function (e) {
          return '<button type="button" class="emoji-pick ' + (e === emoji ? 'selected' : '') + '" data-emoji="' + U.esc(e) + '">' + U.esc(e) + '</button>';
        }).join('') + '</div><input type="hidden" name="emoji" value="' + U.esc(emoji) + '"></div>' +
        '<div class="form-error" id="plErr" role="alert"></div>' +
      '</form>';
    const footer =
      (editing ? '<button type="button" class="btn btn-danger" id="plDelete" style="margin-inline-end:auto">' + icon('trash', 16) + ' حذف پلی‌لیست</button>' : '') +
      '<button type="button" class="btn btn-ghost" data-modal-close>انصراف</button>' +
      '<button type="submit" form="playlistForm" class="btn btn-primary" id="plSubmit">' + (editing ? 'ذخیره تغییرات' : icon('plus', 16) + ' ساخت پلی‌لیست') + '</button>';
    U.openModal({
      title: editing ? 'ویرایش پلی‌لیست' : 'پلی‌لیست جدید',
      subtitle: editing ? 'نام، کاور یا ایموجی پلی‌لیست را عوض کن.' : 'آهنگ‌های موردعلاقه گروه را در یک پلی‌لیست جمع کن.',
      size: 'lg', body: body, footer: footer,
      onMount: function (el, close) {
        el.querySelectorAll('.emoji-pick[data-emoji]').forEach(function (btn) {
          btn.addEventListener('click', function () {
            const grid = btn.closest('.emoji-grid-sm');
            grid.querySelectorAll('.emoji-pick').forEach(function (b) { b.classList.remove('selected'); });
            btn.classList.add('selected');
            el.querySelector('input[name="emoji"]').value = btn.dataset.emoji;
          });
        });
        el.querySelectorAll('.cover-pick').forEach(function (btn) {
          btn.addEventListener('click', function () {
            el.querySelectorAll('.cover-pick').forEach(function (b) { b.classList.remove('selected'); b.textContent = ''; });
            btn.classList.add('selected'); btn.textContent = '♪';
            el.querySelector('input[name="cover"]').value = btn.dataset.cover;
          });
        });
        const form = el.querySelector('#playlistForm');
        form.addEventListener('submit', async function (e) {
          e.preventDefault();
          const btn = el.querySelector('#plSubmit'), errMsg = el.querySelector('#plErr');
          const fd = new FormData(form);
          const name = String(fd.get('name') || '').trim();
          const coverIdx = Number(fd.get('cover')) || 0;
          const emojiVal = String(fd.get('emoji') || '🎵');
          if (!name) { errMsg.textContent = 'نام پلی‌لیست را وارد کن.'; return; }
          errMsg.textContent = '';
          setBusy(btn, true, 'در حال ذخیره…');
          try {
            if (editing) {
              await db.updatePlaylist(g.id, editing.id, uid(), { name: name, cover: coverIdx, emoji: emojiVal });
              close();
              renderView();
              MR.app.refreshChrome();
              U.toast('پلی‌لیست ویرایش شد.', 'success');
            } else {
              const pl = await db.createPlaylist(g.id, uid(), { name: name, cover: coverIdx, emoji: emojiVal });
              close();
              MR.app.navigate(g.id, 'playlist:' + pl.id);
              U.toast('پلی‌لیست «' + name + '» ساخته شد. حالا آهنگ اضافه کن!', 'success');
            }
          } catch (ex) {
            errMsg.textContent = ex.message || 'ذخیره پلی‌لیست ممکن نشد.';
            setBusy(btn, false);
          }
        });
        const delBtn = el.querySelector('#plDelete');
        if (delBtn) delBtn.addEventListener('click', function () { const id = editing.id; close(); deletePlaylistFlow(id); });
      }
    });
  }

  function deletePlaylistFlow(playlistId) {
    const g = curGroup();
    const pl = g ? db.getPlaylist(g.id, playlistId) : null;
    if (!g || !pl) return;
    U.confirm({
      title: 'حذف پلی‌لیست',
      message: 'پلی‌لیست «' + pl.name + '» حذف شود؟ آهنگ‌های کتابخانه گروه پاک نمی‌شوند.',
      confirmText: 'حذف پلی‌لیست', danger: true
    }).then(async function (ok) {
      if (!ok) return;
      try {
        await db.deletePlaylist(g.id, pl.id, uid());
        MR.app.navigate(g.id, 'library');
        U.toast('پلی‌لیست حذف شد.', 'info');
      } catch (ex) { U.toast(ex.message || 'حذف پلی‌لیست ممکن نشد.', 'error'); }
    });
  }

  // =========================================================================
  // ADD TRACKS FROM LIBRARY MODAL
  // =========================================================================
  function openAddTracksModal() {
    const g = curGroup(), pl0 = curPlaylist();
    if (!g || !pl0) return;
    const modal = U.openModal({
      title: 'افزودن آهنگ به پلی‌لیست',
      subtitle: 'از کتابخانه «' + g.name + '» آهنگ انتخاب کن.',
      size: 'md',
      body: '<div id="playlistAddBody"></div>',
      footer: '<button type="button" class="btn btn-primary" data-modal-close>بستن</button>'
    });
    if (!modal) return;
    const root = modal.el.querySelector('#playlistAddBody');

    function render() {
      const pl = curPlaylist();
      if (!pl) { root.innerHTML = ''; return; }
      const inList = {};
      (pl.trackIds || []).forEach(function (id) { inList[id] = true; });
      const all = db.getTracks(g.id);
      const candidates = all.filter(function (t) { return !inList[t.id]; });
      if (!candidates.length) {
        root.innerHTML = '<div class="empty-panel"><div class="big">🎵</div>' +
          (all.length ? 'همه آهنگ‌های کتابخانه در این پلی‌لیست هستند.' : 'کتابخانه گروه هنوز آهنگی نداره. اول از بخش کتابخانه آهنگ اضافه کن.') +
          '</div>';
        return;
      }
      root.innerHTML = '<div class="menu-list">' + candidates.map(function (t) {
        return '<div style="display:flex;align-items:center;gap:9px;background:var(--bg-2);border-radius:11px;padding:7px 9px">' +
          U.trackArt(t) +
          '<div style="flex:1;min-width:0"><div style="font-weight:700;font-size:13.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + U.esc(t.title) + '</div>' +
          '<div style="font-size:11px;color:var(--faint)">' + U.esc(t.artist) + ' • ' + U.fmtDuration(t.duration) + '</div></div>' +
          '<button type="button" class="btn btn-soft btn-xs" data-pl-add="' + t.id + '">' + icon('plus', 13) + ' افزودن</button>' +
          '</div>';
      }).join('') + '</div>';
    }

    root.addEventListener('click', async function (e) {
      const btn = e.target && e.target.closest ? e.target.closest('[data-pl-add]') : null;
      if (!btn) return;
      const trackId = btn.dataset.plAdd;
      const pl = curPlaylist();
      if (!pl) return;
      btn.disabled = true;
      try {
        await db.addTrackToPlaylist(g.id, pl.id, uid(), trackId);
        render();
        if (curPlaylist()) renderView();
        MR.app.refreshChrome();
        U.toast('آهنگ به پلی‌لیست اضافه شد.', 'success');
      } catch (ex) {
        btn.disabled = false;
        U.toast(ex.message || 'افزودن آهنگ ممکن نشد.', 'error');
      }
    });

    render();
  }

  // =========================================================================
  // ACTIONS
  // =========================================================================
  function playPlaylist(startTrackId) {
    const g = curGroup(), pl = curPlaylist();
    if (!g || !pl) return;
    const tracks = playlistTracks(pl);
    if (!tracks.length) { U.toast('این پلی‌لیست هنوز آهنگی نداره.', 'info'); return; }
    let idx = startTrackId ? tracks.findIndex(function (t) { return t.id === startTrackId; }) : 0;
    if (idx < 0) idx = 0;
    const pst = MR.player.getState();
    const wasConnected = !!pst.connection;
    MR.player.playTrack(tracks[idx], g.id, { queue: tracks, index: idx });
    if (wasConnected) U.toast('از استیج خارج شدی و پخش پلی‌لیست شروع شد.', 'info');
    refreshList();
  }

  actions['open-create-playlist'] = function () { openPlaylistModal(null); };
  actions['open-edit-playlist'] = function () {
    const pl = curPlaylist();
    if (pl) openPlaylistModal(pl.id);
  };
  actions['open-add-playlist-tracks'] = function () { openAddTracksModal(); };
  actions['playlist-play'] = function () { playPlaylist(null); };
  actions['playlist-play-track'] = function (el) { playPlaylist(el.dataset.trackId); };
  actions['playlist-remove-track'] = async function (el) {
    const g = curGroup(), pl = curPlaylist();
    if (!g || !pl) return;
    try {
      await db.removeTrackFromPlaylist(g.id, pl.id, uid(), el.dataset.trackId);
      renderView();
      MR.app.refreshChrome();
      U.toast('آهنگ از پلی‌لیست حذف شد.', 'info');
    } catch (ex) { U.toast(ex.message || 'حذف آهنگ از پلی‌لیست ممکن نشد.', 'error'); }
  };

  MR.playlists = {
    renderView: renderView,
    refreshList: refreshList,
    openPlaylistModal: openPlaylistModal
  };
})();
