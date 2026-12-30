(function () {
  const MR = (window.MR = window.MR || {});
  const U = MR.util, db = MR.db;
  const actions = (MR.actions = MR.actions || {});
  const icon = MR.icon;

  function st() { return MR.app.state; }
  function uid() { return db.currentUserId(); }
  function curGroup() { return db.getGroup(st().groupId); }

  function displayTracks(groupId) {
    const g = db.getGroup(groupId);
    if (!g) return [];
    const q = String(st().librarySearch || '').trim().toLowerCase();
    let list = db.getTracks(groupId).slice();
    if (q) {
      list = list.filter(function (t) {
        const a = db.getUser(t.addedBy);
        return String(t.title || '').toLowerCase().indexOf(q) !== -1 ||
          String(t.artist || '').toLowerCase().indexOf(q) !== -1 ||
          (a && a.displayName.toLowerCase().indexOf(q) !== -1);
      });
    }
    const sort = st().librarySort || 'newest';
    if (sort === 'newest') list.sort(function (a, b) { return (b.addedAt || 0) - (a.addedAt || 0); });
    else if (sort === 'oldest') list.sort(function (a, b) { return (a.addedAt || 0) - (b.addedAt || 0); });
    else if (sort === 'title') list.sort(function (a, b) { return String(a.title).localeCompare(String(b.title), 'fa'); });
    else if (sort === 'artist') list.sort(function (a, b) { return String(a.artist).localeCompare(String(b.artist), 'fa'); });
    else if (sort === 'duration') list.sort(function (a, b) { return (b.duration || 0) - (a.duration || 0); });
    return list;
  }

  function renderView() {
    const main = document.getElementById('main');
    if (!main) return;
    const g = curGroup();
    if (!g) return;
    const me = uid();
    const tracks = db.getTracks(g.id);
    const canAdd = !!g.members[me];
    const actionsHTML =
      (canAdd ? '<button type="button" class="btn btn-primary btn-sm" data-action="open-add-track">' + icon('plus', 16) + ' افزودن آهنگ</button>' : '') +
      '<button type="button" class="icon-btn" data-action="toggle-members" title="اعضای گروه">' + icon('users', 19) + '</button>';
    let body = '';
    body += '<div class="library-scroll">';
    body += '<section class="lib-hero">' +
      '<div class="lib-hero-icon">' + icon('music', 32) + '</div>' +
      '<div class="lib-hero-text"><h3>کتابخانه موسیقی ' + U.esc(g.name) + '</h3>' +
      '<p>آهنگ‌های گروه رو اینجا جمع کن؛ هر عضو می‌تونه آهنگ اضافه کنه و پخش‌کننده آهنگ خودش یا مدیر گروه ویرایشش کنه. با پلیر پایین صفحه یا استیج زنده گوش بده.</p>' +
      '<div class="lib-count"><span class="chip">' + icon('music', 11) + ' <span data-lib-count>' + tracks.length + '</span> آهنگ</span>' +
      '<span class="chip">' + icon('users', 11) + ' ' + db.memberCount(g) + ' عضو</span>' +
      '<span class="chip">' + icon('headphones', 11) + ' پخش شخصی و زنده</span></div></div></section>';
    body += '<div class="lib-toolbar">' +
      '<div class="search-box">' + icon('search', 17) + '<input type="search" data-lib-search placeholder="جستجوی آهنگ، هنرمند یا اضافه‌کننده…" value="' + U.esc(st().librarySearch || '') + '"></div>' +
      '<select class="select" data-lib-sort aria-label="مرتب‌سازی">' +
        [['newest', 'جدیدترین'], ['oldest', 'قدیمی‌ترین'], ['title', 'نام آهنگ'], ['artist', 'هنرمند'], ['duration', 'مدت زمان']].map(function (o) {
          return '<option value="' + o[0] + '" ' + ((st().librarySort || 'newest') === o[0] ? 'selected' : '') + '>' + o[1] + '</option>';
        }).join('') +
      '</select>' +
      (canAdd ? '<button type="button" class="btn btn-primary btn-sm" data-action="open-add-track">' + icon('plus', 16) + ' افزودن آهنگ</button>' : '') +
      '</div>';
    body += '<div id="trackListWrap"></div></div>';
    main.innerHTML = MR.shell.headerHTML({ icon: 'music', title: 'کتابخانه موسیقی', topic: g.name, actions: actionsHTML }) + '<div class="library-view">' + body + '</div>';
    refreshList();
  }

  function refreshList() {
    const wrap = document.getElementById('trackListWrap');
    if (!wrap) return;
    const g = curGroup();
    if (!g) { wrap.innerHTML = ''; return; }
    const me = uid();
    const list = displayTracks(g.id);
    const total = db.getTracks(g.id).length;
    const countEl = document.querySelector('[data-lib-count]');
    if (countEl) countEl.textContent = String(total);
    if (!total) {
      wrap.innerHTML = '<div class="lib-empty"><div class="big">🎵</div><strong>کتابخانه این گروه هنوز خالیه</strong>' +
        '<p>اولین آهنگ رو اضافه کن: یا لینک فایل صوتی (MP3 و…) بده یا فایل صوتی رو از گوشی/کامپیوتر آپلود کن.</p>' +
        '<button type="button" class="btn btn-primary" data-action="open-add-track">' + icon('plus', 17) + ' افزودن اولین آهنگ</button></div>';
      return;
    }
    if (!list.length) {
      wrap.innerHTML = '<div class="lib-empty"><div class="big">🔎</div><strong>آهنگی با این جستجو پیدا نشد</strong><p>عبارت دیگه‌ای رو امتحان کن یا جستجو رو پاک کن.</p></div>';
      return;
    }
    const pst = MR.player.getState();
    const favs = db.getFavs(me);
    const curId = pst.current ? pst.current.track.id : null;
    let html = '<div class="track-list">';
    list.forEach(function (t, i) {
      const isCur = curId === t.id;
      const addedBy = db.getUser(t.addedBy);
      const canEdit = db.canEditTrack(g, t, me);
      const isFav = favs.indexOf(t.id) !== -1;
      html += '<div class="track-row ' + (isCur ? 'current' : '') + '" data-track-id="' + t.id + '">' +
        '<span class="track-index">' + (isCur ? icon('volume', 14) : String(i + 1)) + '</span>' +
        U.trackArt(t) +
        '<button type="button" class="track-main" data-action="lib-play" data-track-id="' + t.id + '" title="پخش این آهنگ">' +
          '<span class="track-title">' + U.esc(t.title) + (isCur ? ' <span class="track-now-badge">در حال پخش</span>' : '') + '</span>' +
          '<span class="track-sub">' + U.esc(t.artist) + ' • اضافه‌شده توسط ' + U.esc(addedBy ? addedBy.displayName : 'کاربر') + '</span>' +
        '</button>' +
        '<span class="track-meta"><span class="track-dur">' + U.fmtDuration(t.duration) + '</span><span>•</span><span>' + U.esc(U.timeAgo(t.addedAt)) + '</span></span>' +
        '<div class="track-actions">' +
          '<button type="button" class="icon-btn play-now" data-action="lib-play" data-track-id="' + t.id + '" title="پخش">' + icon('play', 16) + '</button>' +
          '<button type="button" class="icon-btn" data-action="lib-queue" data-track-id="' + t.id + '" title="افزودن به صف پخش">' + icon('list', 16) + '</button>' +
          '<button type="button" class="icon-btn opt" data-action="lib-playnext" data-track-id="' + t.id + '" title="پخش بعد از آهنگ فعلی">' + icon('arrowUp', 16) + '</button>' +
          '<button type="button" class="icon-btn fav opt ' + (isFav ? 'active' : '') + '" data-action="lib-fav" data-track-id="' + t.id + '" title="' + (isFav ? 'حذف از علاقه‌مندی‌ها' : 'افزودن به علاقه‌مندی‌ها') + '">' + icon('heart', 16) + '</button>' +
          (canEdit ? '<button type="button" class="icon-btn" data-action="open-edit-track" data-track-id="' + t.id + '" title="ویرایش آهنگ">' + icon('edit', 16) + '</button>' : '') +
          (canEdit ? '<button type="button" class="icon-btn danger opt" data-action="lib-delete" data-track-id="' + t.id + '" title="حذف آهنگ">' + icon('trash', 16) + '</button>' : '') +
        '</div></div>';
    });
    html += '</div>';
    wrap.innerHTML = html;
  }

  // =========================================================================
  // TRACK ADD / EDIT MODAL
  // =========================================================================
  function probeSrc(src) {
    return new Promise(function (resolve) {
      let done = false;
      const a = new Audio();
      function finish(val) {
        if (done) return;
        done = true;
        try { a.removeAttribute('src'); a.load(); } catch (e) { /* ignore */ }
        resolve(val || 0);
      }
      a.preload = 'metadata';
      a.onloadedmetadata = function () { finish(isFinite(a.duration) && a.duration > 0 ? a.duration : 0); };
      a.onerror = function () { finish(0); };
      setTimeout(function () { finish(0); }, 4500);
      try { a.src = src; } catch (e) { finish(0); }
    });
  }

  function probeFile(file) {
    const url = URL.createObjectURL(file);
    return probeSrc(url).then(function (dur) {
      try { URL.revokeObjectURL(url); } catch (e) { /* ignore */ }
      return dur;
    });
  }

  function validAudioUrl(url) {
    return /^https?:\/\//i.test(url) || url.charAt(0) === '/' || url.indexOf('./') === 0 || url.indexOf('../') === 0;
  }

  function openTrackModal(trackId) {
    const g = curGroup();
    if (!g) return;
    const me = uid();
    if (!g.members[me]) { U.toast('تو عضو این گروه نیستی.', 'error'); return; }
    const editing = trackId ? db.getTracks(g.id).find(function (t) { return t.id === trackId; }) : null;
    if (trackId && !editing) { U.toast('آهنگ پیدا نشد.', 'error'); return; }
    if (editing && !db.canEditTrack(g, editing, me)) { U.toast('فقط اضافه‌کننده آهنگ یا مدیر گروه می‌تواند آن را ویرایش کند.', 'error'); return; }
    const cover = editing && typeof editing.cover === 'number' ? editing.cover % U.GRADIENTS.length : 0;
    const emoji = (editing && editing.emoji) || '🎵';
    let pickedFile = null;

    const coverHTML = '<div class="cover-grid">' + U.GRADIENTS.map(function (grad, i) {
      return '<button type="button" class="cover-pick ' + (i === cover ? 'selected' : '') + '" style="background:' + grad + '" data-cover="' + i + '">' + (i === cover ? '♪' : '') + '</button>';
    }).join('') + '</div><input type="hidden" name="cover" value="' + cover + '">';

    const existingSource = editing ? (editing.url ? 'لینک فعلی: ' + editing.url : (editing.blobKey ? 'فایل آپلودشده فعلی: ' + (editing.fileName || 'audio') : '')) : '';
    const body =
      '<form id="trackForm" novalidate>' +
        '<label class="field"><span>نام آهنگ</span><input name="title" maxlength="80" value="' + U.esc(editing ? editing.title : '') + '" placeholder="مثلاً Midnight Drive" required></label>' +
        '<label class="field"><span>هنرمند / خواننده</span><input name="artist" maxlength="60" value="' + U.esc(editing ? editing.artist : '') + '" placeholder="مثلاً Neon Pulse"></label>' +
        '<div class="field"><span>لینک فایل صوتی (MP3، OGG، WAV، M4A)</span>' +
          '<div class="url-paste-row">' +
            '<input name="url" type="url" dir="ltr" placeholder="https://example.com/song.mp3" value="' + U.esc(editing && editing.url ? editing.url : '') + '">' +
            '<button type="button" class="btn btn-soft btn-sm url-paste-btn" id="trackUrlPaste" title="چسباندن لینک از کلیپ‌بورد">' + icon('copy', 15) + ' چسباندن از کلیپ‌بورد</button>' +
          '</div>' +
        '</div>' +
        '<div class="field"><span>یا فایل صوتی را از دستگاه آپلود کن</span><input type="file" id="trackFile" accept="audio/*,.mp3,.wav,.ogg,.m4a,.flac"><div class="form-hint" id="fileHint">' + (existingSource ? U.esc(existingSource) + ' — ' : '') + 'حداکثر ۲۵ مگابایت. فایل روی سرور ذخیره می‌شه و برای همه اعضای گروه قابل پخشه.</div></div>' +
        '<div class="field"><span>تبدیل MP3 به لینک</span>' +
          '<div class="form-hint" style="line-height:1.95;background:var(--bg-2);border-radius:11px;padding:10px 11px">' +
            'اگر آهنگ فقط روی گوشی یا کامپیوترت است، ' +
            '<a href="https://pages.edgeone.ai/drop" target="_blank" rel="noopener noreferrer" style="color:#a5b4fc;font-weight:800;text-decoration:underline">این صفحه (EdgeOne Drop)</a> ' +
            'را باز کن، فایل MP3 را انتخاب و آپلود کن؛ بعد از تمام شدن، آدرس (URL) ساخته‌شده را کپی کن و در کادر «لینک فایل صوتی» بالا بچسبان.' +
            '<div style="margin-top:6px;color:#f0b232">⏱ توجه: لینک‌های این سرویس حدود ۱ ساعت (1h) اعتبار دارند؛ اگر بعد از آن آهنگ پخش نشد، فایل را دوباره آپلود کن و لینک تازه را جای لینک قبلی بگذار.</div>' +
          '</div>' +
        '</div>' +
        '<div class="field"><span>کاور آهنگ</span>' + coverHTML + '</div>' +
        '<div class="field"><span>ایموجی کاور</span>' + '<div class="emoji-grid-sm">' + U.EMOJIS.map(function (e) {
          return '<button type="button" class="emoji-pick ' + (e === emoji ? 'selected' : '') + '" data-emoji="' + U.esc(e) + '">' + U.esc(e) + '</button>';
        }).join('') + '</div><input type="hidden" name="emoji" value="' + U.esc(emoji) + '"></div>' +
        '<div class="form-error" id="trErr" role="alert"></div>' +
      '</form>';
    const footer =
      (editing ? '<button type="button" class="btn btn-danger" id="trDelete" style="margin-inline-end:auto">' + icon('trash', 16) + ' حذف آهنگ</button>' : '') +
      '<button type="button" class="btn btn-ghost" data-modal-close>انصراف</button>' +
      '<button type="submit" form="trackForm" class="btn btn-primary" id="trSubmit">' + (editing ? 'ذخیره تغییرات' : icon('plus', 16) + ' افزودن به کتابخانه') + '</button>';

    U.openModal({
      title: editing ? 'ویرایش آهنگ' : 'افزودن آهنگ به کتابخانه',
      subtitle: editing ? 'نام، هنرمند، کاور یا منبع صوتی رو عوض کن.' : 'لینک فایل صوتی بده یا فایل رو آپلود کن.',
      size: 'lg', body: body, footer: footer,
      onMount: function (el, close) {
        // emoji picker
        el.querySelectorAll('.emoji-pick[data-emoji]').forEach(function (btn) {
          btn.addEventListener('click', function () {
            const grid = btn.closest('.emoji-grid-sm');
            grid.querySelectorAll('.emoji-pick').forEach(function (b) { b.classList.remove('selected'); });
            btn.classList.add('selected');
            el.querySelector('input[name="emoji"]').value = btn.dataset.emoji;
          });
        });
        // cover picker
        el.querySelectorAll('.cover-pick').forEach(function (btn) {
          btn.addEventListener('click', function () {
            el.querySelectorAll('.cover-pick').forEach(function (b) { b.classList.remove('selected'); b.textContent = ''; });
            btn.classList.add('selected'); btn.textContent = '♪';
            el.querySelector('input[name="cover"]').value = btn.dataset.cover;
          });
        });
        // file input
        const fileInp = el.querySelector('#trackFile');
        const hint = el.querySelector('#fileHint');
        fileInp.addEventListener('change', function () {
          pickedFile = fileInp.files && fileInp.files[0] ? fileInp.files[0] : null;
          if (!pickedFile) return;
          if (pickedFile.size > 25 * 1024 * 1024) {
            U.toast('حجم فایل صوتی باید کمتر از ۲۵ مگابایت باشد.', 'error');
            pickedFile = null; fileInp.value = '';
            return;
          }
          hint.textContent = 'فایل انتخاب‌شده: ' + pickedFile.name + ' (' + (pickedFile.size / 1024 / 1024).toFixed(1) + ' مگابایت) — هنگام ذخیره آپلود می‌شه.';
        });

        // چسباندن لینک از کلیپ‌بورد؛ اگر https:// نداشت خودش اضافه می‌کند
        const pasteBtn = el.querySelector('#trackUrlPaste');
        const urlInput = el.querySelector('input[name="url"]');
        if (pasteBtn && urlInput) pasteBtn.addEventListener('click', async function () {
          let text = '';
          try {
            if (navigator.clipboard && navigator.clipboard.readText) text = await navigator.clipboard.readText();
          } catch (e) { text = ''; }
          if (!text) {
            try { urlInput.focus(); document.execCommand('paste'); text = urlInput.value || ''; } catch (e2) { text = ''; }
          }
          text = String(text || '').trim();
          if (!text) { U.toast('چیزی در کلیپ‌بورد نبود؛ یا اجازهٔ دسترسی به کلیپ‌بورد را بده یا لینک را دستی بچسبان.', 'info'); return; }
          let fixed = text;
          if (/^https:\/\//i.test(fixed)) {
            // از قبل https:// دارد؛ دست نمی‌زنیم
          } else if (/^http:\/\//i.test(fixed)) {
            fixed = fixed.replace(/^http:\/\//i, 'https://');
          } else {
            fixed = 'https://' + fixed.replace(/^\/+/, '');
          }
          urlInput.value = fixed;
          urlInput.dispatchEvent(new Event('input', { bubbles: true }));
          U.toast('لینک از کلیپ‌بورد اضافه شد.', 'success');
        });

        const form = el.querySelector('#trackForm');
        form.addEventListener('submit', async function (e) {
          e.preventDefault();
          const btn = el.querySelector('#trSubmit'), err = el.querySelector('#trErr');
          const fd = new FormData(form);
          const title = String(fd.get('title') || '').trim();
          const artist = String(fd.get('artist') || '').trim() || 'هنرمند ناشناس';
          const url = String(fd.get('url') || '').trim();
          const coverIdx = Number(fd.get('cover')) || 0;
          const emojiVal = String(fd.get('emoji') || '🎵');
          if (!title) { err.textContent = 'نام آهنگ رو وارد کن.'; return; }
          if (!pickedFile && !url && !(editing && editing.blobKey)) { err.textContent = 'لینک فایل صوتی رو وارد کن یا یک فایل آپلود کن.'; return; }
          if (!pickedFile && url && !validAudioUrl(url)) { err.textContent = 'لینک باید با http یا https شروع بشه (یا یک مسیر نسبی معتبر باشد).'; return; }
          err.textContent = '';
          setBusy(btn, true, pickedFile ? 'در حال آپلود…' : 'در حال ذخیره…');
          try {
            let payload = { title: title, artist: artist, cover: coverIdx, emoji: emojiVal };
            if (pickedFile) {
              const dur = await probeFile(pickedFile);
              const key = await MR.media.putAudio(pickedFile);
              payload.blobKey = key;
              payload.url = '';
              payload.fileName = pickedFile.name || 'audio';
              payload.duration = dur || 0;
            } else if (url) {
              const sameUrl = editing && editing.url === url;
              let dur = sameUrl ? (editing.duration || 0) : 0;
              if (!sameUrl || !dur) dur = await probeSrc(url);
              payload.url = url;
              payload.blobKey = '';
              payload.fileName = '';
              payload.duration = dur || 0;
            } else {
              // keep existing uploaded file (editing)
              payload.url = '';
              payload.blobKey = editing ? editing.blobKey : '';
              payload.fileName = editing ? editing.fileName : '';
              payload.duration = editing ? (editing.duration || 0) : 0;
            }
            if (editing) {
              const oldBlob = editing.blobKey;
              await db.updateTrack(g.id, editing.id, me, payload);
              if (oldBlob && oldBlob !== payload.blobKey) {
                const stillUsed = db.getTracks(g.id).some(function (t) { return t.blobKey === oldBlob; });
                if (!stillUsed) MR.media.removeAudio(oldBlob);
              }
              close();
              refreshList();
              MR.app.refreshChrome();
              U.toast('آهنگ ویرایش شد.', 'success');
            } else {
              await db.addTrack(g.id, me, payload);
              close();
              refreshList();
              MR.app.refreshChrome();
              U.toast('«' + title + '» به کتابخانه اضافه شد. 🎵', 'success');
            }
          } catch (ex) {
            err.textContent = ex.message || 'ذخیره آهنگ ممکن نشد.';
            setBusy(btn, false);
          }
        });

        const delBtn = el.querySelector('#trDelete');
        if (delBtn) delBtn.addEventListener('click', function () {
          const id = editing.id;
          close();
          deleteTrackFlow(id);
        });
      }
    });
  }

  function setBusy(btn, busy, text) {
    if (!btn) return;
    if (busy) { btn.dataset.label = btn.innerHTML; btn.disabled = true; btn.innerHTML = '<span class="spin" style="display:inline-flex">' + icon('disc', 16) + '</span> ' + (text || '…'); }
    else { btn.disabled = false; if (btn.dataset.label) btn.innerHTML = btn.dataset.label; }
  }

  function deleteTrackFlow(trackId) {
    const g = curGroup();
    if (!g) return;
    const t = db.getTracks(g.id).find(function (x) { return x.id === trackId; });
    if (!t) return;
    U.confirm({ title: 'حذف آهنگ', message: 'آهنگ «' + t.title + '» از کتابخانه گروه حذف بشه؟', confirmText: 'حذف آهنگ', danger: true }).then(async function (ok) {
      if (!ok) return;
      try {
        const blobKey = t.blobKey;
        await db.deleteTrack(g.id, t.id, uid());
        if (blobKey) {
          const stillUsed = db.getTracks(g.id).some(function (x) { return x.blobKey === blobKey; });
          if (!stillUsed) MR.media.removeAudio(blobKey);
        }
        refreshList();
        MR.app.refreshChrome();
        U.toast('آهنگ حذف شد.', 'info');
      } catch (ex) { U.toast(ex.message || 'حذف آهنگ ممکن نشد.', 'error'); }
    });
  }

  // =========================================================================
  // ACTIONS
  // =========================================================================
  actions['open-add-track'] = function () { openTrackModal(null); };
  actions['open-edit-track'] = function (el) { openTrackModal(el.dataset.trackId); };

  actions['lib-play'] = function (el) {
    const g = curGroup();
    if (!g) return;
    const id = el.dataset.trackId;
    const track = db.getTracks(g.id).find(function (t) { return t.id === id; });
    if (!track) { U.toast('آهنگ پیدا نشد.', 'error'); return; }
    const list = displayTracks(g.id);
    const idx = list.findIndex(function (t) { return t.id === id; });
    const pst = MR.player.getState();
    if (pst.mode === 'solo' && pst.current && pst.current.track.id === id) {
      MR.player.toggle();
      return;
    }
    const wasConnected = !!pst.connection;
    MR.player.playTrack(track, g.id, { queue: list.length ? list : [track], index: idx >= 0 ? idx : 0 });
    if (wasConnected) U.toast('از استیج خارج شدی و پخش شخصی شروع شد.', 'info');
    refreshList();
  };

  actions['lib-queue'] = function (el) {
    const g = curGroup();
    if (!g) return;
    const track = db.getTracks(g.id).find(function (t) { return t.id === el.dataset.trackId; });
    if (!track) return;
    const res = MR.player.addToQueue(track, g.id);
    U.toast(res.msg || (res.ok ? 'به صف اضافه شد.' : 'ممکن نشد.'), res.ok ? 'success' : 'info');
  };

  actions['lib-playnext'] = function (el) {
    const g = curGroup();
    if (!g) return;
    const track = db.getTracks(g.id).find(function (t) { return t.id === el.dataset.trackId; });
    if (!track) return;
    const res = MR.player.playNext(track, g.id);
    U.toast(res.msg || (res.ok ? 'بعدی پخش می‌شود.' : 'ممکن نشد.'), res.ok ? 'success' : 'info');
  };

  actions['lib-fav'] = function (el) {
    const me = uid();
    if (!me) return;
    try {
      const added = db.toggleFav(me, el.dataset.trackId);
      MR.events.emit('favs:remote', { userId: me });
      refreshList();
      U.toast(added ? 'به علاقه‌مندی‌ها اضافه شد.' : 'از علاقه‌مندی‌ها حذف شد.', 'success');
    } catch (ex) { U.toast(ex.message || 'ثبت علاقه‌مندی ممکن نشد.', 'error'); }
  };

  actions['lib-delete'] = function (el) { deleteTrackFlow(el.dataset.trackId); };

  // input handlers
  function onSearchInput(inp) {
    st().librarySearch = inp.value;
    refreshList();
  }
  function onSortChange(sel) {
    st().librarySort = sel.value;
    refreshList();
  }

  MR.library = {
    renderView: renderView,
    refreshList: refreshList,
    displayTracks: displayTracks,
    openTrackModal: openTrackModal,
    onSearchInput: onSearchInput,
    onSortChange: onSortChange
  };
})();
