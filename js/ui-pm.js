(function () {
  const MR = (window.MR = window.MR || {});
  const U = MR.util, db = MR.db;
  const actions = (MR.actions = MR.actions || {});
  const icon = MR.icon;

  function st() { return MR.app.state; }
  function uid() { return db.currentUserId(); }

  function scrollToBottom() {
    const sc = document.getElementById('pmScroll');
    if (!sc) return;
    try { sc.scrollTo({ top: sc.scrollHeight, behavior: 'auto' }); }
    catch (e) { sc.scrollTop = sc.scrollHeight; }
  }

  function autoGrow(ta) {
    if (!ta) return;
    ta.style.height = 'auto';
    ta.style.height = Math.min(150, Math.max(24, ta.scrollHeight)) + 'px';
  }

  // =========================================================================
  // LIST VIEW (جستجوی کاربر + فهرست گفتگوها)
  // =========================================================================
  function userRowHTML(u) {
    const status = MR.presence.statusOf(u.id);
    return '<div class="pm-user-row">' +
      U.avatarHTML(u, 'md', { status: status }) +
      '<div class="pm-user-main"><div class="pm-user-name">' + U.esc(u.displayName) + '</div>' +
      '<div class="pm-user-sub"><span dir="ltr">@' + U.esc(u.username) + '</span> • <span dir="ltr" class="pm-uid">' + U.esc(u.id) + '</span></div></div>' +
      '<button type="button" class="btn btn-primary btn-sm" data-action="dm-with-user" data-user-id="' + U.esc(u.id) + '">' + icon('chat', 15) + ' شروع گفتگو</button>' +
      '</div>';
  }

  function usersListHTML(query, remoteUsers) {
    let users;
    if (remoteUsers && remoteUsers.length) {
      const me = uid();
      users = remoteUsers.filter(function (u) { return u && u.id !== me; });
    } else {
      users = db.searchUsers(query);
    }
    if (!users.length) return '<div class="side-empty" style="padding:8px 4px">کاربری با این نام یا شناسه پیدا نشد.</div>';
    return users.map(userRowHTML).join('');
  }

  function renderListView(main) {
    const dms = db.getDms();
    const me = uid();
    const q = String(st().pmQuery || '').trim();
    let body = '<div class="home-scroll pm-list-scroll">';
    body += '<div class="pm-search-wrap"><div class="search-box">' + icon('search', 17) +
      '<input id="pmSearchInput" data-pm-search type="search" autocomplete="off" placeholder="جستجو با نام، نام کاربری یا شناسه (ID)…" value="' + U.esc(q) + '"></div></div>';
    body += '<div class="pm-result-head" id="pmResultHead">' + (q ? 'نتایج جستجو' : 'کاربران هم‌آهنگ') + '</div>';
    body += '<div class="pm-results" id="pmResults">' + usersListHTML(q) + '</div>';
    body += '<div class="section-head pm-sec-head"><h3>' + icon('chat', 18) + ' گفتگوهای من <span class="count-pill">' + dms.length + '</span></h3></div>';
    if (dms.length) {
      body += '<div class="pm-dm-list">';
      dms.forEach(function (d) {
        const other = db.getUser(d.otherId) || { id: d.otherId, displayName: 'کاربر', username: '', color: '#5865F2' };
        const lm = d.lastMessage;
        const text = lm ? ((lm.authorId === me ? 'تو: ' : '') + (lm.content || (lm.attachment ? 'تصویر' : ''))) : 'هنوز پیامی رد و بدل نشده';
        body += '<button type="button" class="pm-dm-card" data-action="open-dm" data-dm-id="' + U.esc(d.id) + '">' +
          U.avatarHTML(other, 'lg', { status: MR.presence.statusOf(other.id) }) +
          '<span class="pm-dm-info"><span class="pm-dm-top"><strong>' + U.esc(other.displayName) + '</strong>' +
          (lm ? '<span class="pm-dm-time">' + U.esc(U.timeAgo(lm.createdAt || d.updatedAt)) + '</span>' : '') + '</span>' +
          '<span class="pm-dm-sub" dir="ltr">@' + U.esc(other.username || '') + ' · ' + U.esc(other.id || '') + '</span>' +
          '<span class="pm-dm-last">' + U.esc(U.excerpt(text, 90)) + '</span></span>' +
          ((d.unread || 0) > 0 ? '<span class="channel-badge">' + (d.unread > 9 ? '9+' : d.unread) + '</span>' : '') +
          '</button>';
      });
      body += '</div>';
    } else {
      body += '<div class="empty-panel"><div class="big">💬</div>هنوز گفتگوی مستقیمی نداری.<br>بالا یک نفر رو با اسم یا شناسه (ID) پیدا کن و براش پیام بفرست.</div>';
    }
    body += '</div>';
    main.innerHTML = MR.shell.headerHTML({ icon: 'chat', title: 'پیام‌های مستقیم', topic: 'گفتگوی خصوصی دو نفره — فقط خودت و طرف مقابل می‌بینید' }) + body;

    let searchSeq = 0;
    let timer = null;
    function runSearch(value) {
      const q2 = String(value || '').trim();
      st().pmQuery = value || '';
      const res = document.getElementById('pmResults');
      const head = document.getElementById('pmResultHead');
      if (res) res.innerHTML = usersListHTML(q2);
      if (head) head.textContent = q2 ? 'نتایج جستجو' : 'کاربران هم‌آهنگ';
      const seq = ++searchSeq;
      clearTimeout(timer);
      timer = setTimeout(function () {
        db.searchUsersRemote(q2).then(function (list) {
          if (seq !== searchSeq) return;
          if (st().view !== 'dm' || st().dmId) return;
          const res2 = document.getElementById('pmResults');
          if (res2) res2.innerHTML = usersListHTML(q2, list);
        }).catch(function () { /* ignore */ });
      }, 180);
    }
    const inp = main.querySelector('[data-pm-search]');
    if (inp) inp.addEventListener('input', function () { runSearch(inp.value); });
    // گرفتن فهرست کامل کاربران از سرور (کاربر‌های تازه‌ثبت‌نام هم پیدا شوند)
    db.searchUsersRemote('').then(function (list) {
      const res = document.getElementById('pmResults');
      if (res && res.isConnected && !String(st().pmQuery || '').trim()) res.innerHTML = usersListHTML('', list);
    }).catch(function () { /* ignore */ });
  }

  // =========================================================================
  // CONVERSATION VIEW
  // =========================================================================
  function authorLabel(msg) {
    if (msg.authorId === uid()) return 'تو';
    const a = msg.authorId ? db.getUser(msg.authorId) : null;
    return a ? a.displayName : 'کاربر';
  }

  function messageHTML(m, ctx) {
    const me = ctx.uid;
    const a = m.authorId ? db.getUser(m.authorId) : null;
    const name = a ? a.displayName : 'کاربر';
    const isMine = m.authorId === me;
    const editing = st().pmEditingId === m.id;

    let html = '';
    if (ctx.divider) html += '<div class="day-divider"><span>' + U.dayLabel(m.createdAt) + '</span></div>';

    const grouped = ctx.grouped && !editing;
    html += '<div class="msg ' + (grouped ? 'grouped ' : '') + '" data-pm-msg-id="' + m.id + '">';

    if (grouped) {
      html += '<div class="msg-gutter"><span class="msg-mini-time">' + U.clockTime(m.createdAt) + '</span></div>';
    } else {
      html += '<div class="msg-gutter">' + (a ? U.avatarHTML(a, 'md', { status: MR.presence.statusOf(a.id), cls: 'msg-avatar' }) : U.avatarHTML({ displayName: '?', color: '#4e5058' }, 'md')) + '</div>';
    }

    html += '<div class="msg-body">';

    if (m.replyTo) {
      const target = ctx.byId[m.replyTo];
      if (target) {
        html += '<button type="button" class="msg-reply" data-action="pm-jump" data-msg-id="' + target.id + '">' +
          '<span class="rep-line"></span><strong>' + U.esc(authorLabel(target)) + '</strong>' +
          '<span class="reply-text">' + U.esc(U.excerpt(target.content || (target.attachment ? '📷 ' + target.attachment.name : ''), 90)) + '</span></button>';
      } else {
        html += '<div class="msg-reply"><span class="rep-line"></span><span class="reply-text">پیام اصلی حذف شده است</span></div>';
      }
    }

    if (!grouped) {
      html += '<div class="msg-head">' +
        (a ? '<button type="button" class="msg-author" data-action="open-user" data-user-id="' + U.esc(a.id) + '">' + U.esc(name) + '</button>'
          : '<span class="msg-author">' + U.esc(name) + '</span>') +
        '<span class="msg-time" title="' + U.esc(U.fullDate(m.createdAt)) + '">' + U.clockTime(m.createdAt) + '</span>' +
        (m.editedAt ? '<span class="msg-edited" title="' + U.esc(U.fullDate(m.editedAt)) + '">(ویرایش‌شده)</span>' : '') +
        '</div>';
    }

    if (editing) {
      html += '<div class="msg-edit"><textarea data-pm-edit rows="2" maxlength="2000">' + U.esc(st().pmEditDraft != null ? st().pmEditDraft : m.content) + '</textarea>' +
        '<div class="msg-edit-actions"><button type="button" class="btn btn-primary" data-action="pm-save-edit" data-msg-id="' + m.id + '">ذخیره</button>' +
        '<button type="button" class="btn btn-ghost" data-action="pm-cancel-edit">انصراف</button>' +
        '<span>ویرایش پیام • Esc برای لغو</span></div></div>';
    } else {
      if (m.content) html += '<div class="msg-content">' + U.formatContent(m.content) + '</div>';
      const attSrc = m.attachment ? (m.attachment.url || m.attachment.dataUrl || '') : '';
      if (m.attachment && attSrc) {
        if (String(m.attachment.type || '').indexOf('image/') === 0) {
          html += '<img class="msg-image" src="' + U.esc(attSrc) + '" alt="' + U.esc(m.attachment.name || 'تصویر') + '" data-action="view-image" data-name="' + U.esc(m.attachment.name || 'تصویر') + '" loading="lazy">';
        } else {
          html += '<div class="msg-image" style="padding:10px;color:var(--muted);font-size:12px">📎 ' + U.esc(m.attachment.name || 'فایل') + '</div>';
        }
      }

      const reactions = m.reactions || {};
      html += '<div class="reactions">';
      Object.keys(reactions).forEach(function (emoji) {
        const users = reactions[emoji] || [];
        if (!users.length) return;
        const active = users.indexOf(me) !== -1;
        html += '<button type="button" class="reaction ' + (active ? 'active' : '') + '" data-action="pm-toggle-reaction" data-msg-id="' + m.id + '" data-emoji="' + U.esc(emoji) + '" title="' + U.esc(users.map(function (id) { const u = db.getUser(id); return u ? u.displayName : ''; }).filter(Boolean).join('، ')) + '">' +
          '<span>' + U.esc(emoji) + '</span><span class="r-count">' + users.length + '</span></button>';
      });
      html += '<button type="button" class="reaction-add" data-action="pm-add-react" data-msg-id="' + m.id + '" title="افزودن واکنش">' + icon('smile', 15) + '</button>';
      html += '</div>';
    }
    html += '</div>';

    if (!editing) {
      html += '<div class="msg-actions">' +
        '<button type="button" class="icon-btn" data-action="pm-add-react" data-msg-id="' + m.id + '" title="واکنش">' + icon('smile', 16) + '</button>' +
        '<button type="button" class="icon-btn" data-action="pm-reply" data-msg-id="' + m.id + '" title="پاسخ">' + icon('reply', 16) + '</button>' +
        (isMine ? '<button type="button" class="icon-btn" data-action="pm-edit" data-msg-id="' + m.id + '" title="ویرایش">' + icon('edit', 16) + '</button>' : '') +
        (isMine ? '<button type="button" class="icon-btn danger" data-action="pm-delete" data-msg-id="' + m.id + '" title="حذف">' + icon('trash', 16) + '</button>' : '') +
        '</div>';
    }
    html += '</div>';
    return html;
  }

  function renderMessages(opts) {
    opts = opts || {};
    const list = document.getElementById('pmList');
    const dmId = st().dmId;
    if (!list || !dmId) return;
    const me = uid();
    const sc = document.getElementById('pmScroll');
    const nearBottom = sc ? (sc.scrollHeight - sc.scrollTop - sc.clientHeight < 150) : true;
    const msgs = db.getDmMessages(dmId);
    const byId = {};
    msgs.forEach(function (m) { byId[m.id] = m; });
    if (st().pmEditingId && !byId[st().pmEditingId]) st().pmEditingId = null;

    let html = '';
    let last = null;
    msgs.forEach(function (m) {
      let divider = false;
      if (!last) divider = true;
      else if (last.createdAt && new Date(last.createdAt).toDateString() !== new Date(m.createdAt).toDateString()) divider = true;
      const grouped = !divider && last && last.authorId === m.authorId && !m.replyTo &&
        (m.createdAt - last.createdAt < 7 * 60 * 1000) && st().pmEditingId !== m.id && st().pmEditingId !== last.id;
      html += messageHTML(m, { uid: me, byId: byId, divider: divider, grouped: !!grouped });
      last = m;
    });

    if (!msgs.length) {
      html = '<div class="empty-panel" style="margin:12px 8px"><div class="big">👋</div>شروع گفتگوی خصوصی!<br>اولین پیام رو تو بفرست.</div>';
    }
    list.innerHTML = html;

    if (opts.scroll === 'bottom' || (opts.autoScroll && nearBottom)) {
      setTimeout(scrollToBottom, 0);
    }
    if (st().pmEditingId) {
      const ta = list.querySelector('[data-pm-edit]');
      if (ta) setTimeout(function () { try { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); } catch (e) { /* ignore */ } }, 30);
    }
  }

  function refreshMessages(opts) { renderMessages(opts || {}); }

  function renderConversation(main, dm) {
    const other = db.getUser(dm.otherId) || { id: dm.otherId, displayName: 'کاربر', username: '', color: '#5865F2' };
    const status = MR.presence.statusOf(other.id);
    const mutedDm = !!(MR.notify && MR.notify.isDmMuted(dm.id));
    const actionsHTML = '<button type="button" class="icon-btn ' + (mutedDm ? 'active' : '') + '" data-dm-mute-btn="' + U.esc(dm.id) + '" data-action="toggle-dm-mute" data-dm-id="' + U.esc(dm.id) + '" title="' + (mutedDm ? 'اعلان این گفتگو بی‌صدا است — روشن کردن' : 'بی‌صدا کردن اعلان این گفتگو') + '">' + icon(mutedDm ? 'bellOff' : 'bell', 19) + '</button>' +
      '<button type="button" class="icon-btn" data-action="open-user" data-user-id="' + U.esc(other.id) + '" title="پروفایل">' + icon('users', 19) + '</button>';
    const intro = '<div class="channel-intro pm-intro">' +
      U.avatarHTML(other, 'lg', { status: status }) +
      '<div class="ci-text"><h3>' + U.esc(other.displayName) + '</h3>' +
      '<p><span dir="ltr">@' + U.esc(other.username || '') + '</span> • <span dir="ltr">' + U.esc(other.id) + '</span></p>' +
      '<div class="ci-meta">' + icon('chat', 12) + ' گفتگوی خصوصی دونفره • فقط شما دو نفر می‌بینید</div></div></div>';
    main.innerHTML = MR.shell.headerHTML({ icon: 'chat', title: other.displayName, topic: 'پیام مستقیم', actions: actionsHTML }) +
      '<div class="chat-view">' +
        '<div class="messages-scroll" id="pmScroll">' + intro + '<div class="messages-list" id="pmList"></div></div>' +
        '<div class="composer-area" id="pmComposerArea"></div>' +
      '</div>';
    renderMessages({ scroll: 'bottom' });
    renderComposer();
  }

  // =========================================================================
  // COMPOSER
  // =========================================================================
  function renderComposer() {
    const area = document.getElementById('pmComposerArea');
    if (!area) return;
    const dmId = st().dmId;
    if (!dmId) { area.innerHTML = ''; return; }
    const s = st();
    let ctx = '';
    if (s.pmReplyTo) {
      const t = db.getDmMessage(dmId, s.pmReplyTo);
      if (t) {
        ctx += '<div class="composer-context"><div class="cc-main">' + icon('reply', 14) + '<span>پاسخ به <strong>' + U.esc(authorLabel(t)) + '</strong>: ' + U.esc(U.excerpt(t.content || 'تصویر', 70)) + '</span></div>' +
          '<button type="button" class="icon-btn" data-action="pm-cancel-reply" title="لغو پاسخ" style="width:26px;height:26px">' + icon('x', 15) + '</button></div>';
      } else { s.pmReplyTo = null; }
    }
    if (s.pmAttachment) {
      const att = s.pmAttachment;
      ctx += '<div class="composer-context"><div class="cc-main">' + icon('image', 14) + '<img class="cc-thumb" src="' + U.esc(att.url || att.dataUrl || '') + '" alt=""><span>تصویر پیوست: <strong>' + U.esc(att.name) + '</strong></span></div>' +
        '<button type="button" class="icon-btn" data-action="pm-remove-attachment" title="حذف تصویر" style="width:26px;height:26px">' + icon('x', 15) + '</button></div>';
    }
    const draft = s.pmDraft || '';
    const canSend = !!(draft.trim() || s.pmAttachment);
    area.innerHTML = ctx +
      '<div class="composer-shell"><div class="composer-top">' +
        '<button type="button" class="composer-btn" data-action="pm-attach" title="افزودن تصویر">' + icon('image', 20) + '</button>' +
        '<a class="composer-btn pm-upload-link" href="https://uploadkon.ir" target="_blank" rel="noopener noreferrer" title="آپلود فایل در uploadkon.ir">' + icon('upload', 20) + '</a>' +
        '<button type="button" class="composer-btn" data-action="pm-paste" title="چسباندن از کلیپ‌بورد">' + icon('copy', 20) + '</button>' +
        '<textarea class="composer-input" id="pmComposerInput" data-pm-input rows="1" maxlength="2000" placeholder="پیام خصوصی‌ات رو بنویس…">' + U.esc(draft) + '</textarea>' +
        '<button type="button" class="composer-btn optional" data-action="pm-emoji" title="ایموجی">' + icon('smile', 20) + '</button>' +
        '<button type="button" class="composer-btn send-btn" data-action="pm-send" id="pmSendBtn" title="ارسال (Enter)" ' + (canSend ? '' : 'disabled') + '>' + icon('send', 19, 'rtl-flip') + '</button>' +
      '</div></div><input type="file" id="pmFileInput" class="hidden" accept="image/*">';
    const ta = document.getElementById('pmComposerInput');
    if (ta) autoGrow(ta);
  }

  function updateSendBtn() {
    const btn = document.getElementById('pmSendBtn');
    const ta = document.getElementById('pmComposerInput');
    if (!btn) return;
    btn.disabled = !(ta && ta.value.trim()) && !st().pmAttachment;
  }

  function onInput(ta) {
    st().pmDraft = ta.value;
    autoGrow(ta);
    updateSendBtn();
  }

  function insertAtCursor(ta, text) {
    const start = ta.selectionStart != null ? ta.selectionStart : ta.value.length;
    const end = ta.selectionEnd != null ? ta.selectionEnd : ta.value.length;
    ta.value = ta.value.slice(0, start) + text + ta.value.slice(end);
    const pos = start + text.length;
    try { ta.setSelectionRange(pos, pos); } catch (e) { /* ignore */ }
    onInput(ta);
  }

  function onKeydown(e) {
    const ta = e.target;
    if (!ta || !ta.matches || !ta.matches('[data-pm-input]')) return;
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      sendCurrent();
    } else if (e.key === 'Escape') {
      if (st().pmAttachment) { st().pmAttachment = null; renderComposer(); }
      else if (st().pmReplyTo) { st().pmReplyTo = null; renderComposer(); }
    }
  }

  function onEditInput(ta) { st().pmEditDraft = ta.value; }

  function onEditKeydown(e) {
    if (e.key === 'Escape') { e.preventDefault(); actions['pm-cancel-edit'](); }
    else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      const btn = document.querySelector('#main [data-action="pm-save-edit"]');
      if (btn) btn.click();
    }
  }

  function attachFile(file) {
    if (!file) return;
    if (String(file.type || '').indexOf('image/') !== 0) { U.toast('فقط فایل تصویری (JPG، PNG، GIF، WebP) می‌تونی پیوست کنی.', 'error'); return; }
    if (file.size > 1.5 * 1024 * 1024) { U.toast('حجم تصویر باید کمتر از ۱.۵ مگابایت باشد.', 'error'); return; }
    U.toast('در حال آپلود تصویر…', 'info');
    db.uploadFile(file).then(function (res) {
      st().pmAttachment = { name: file.name || 'image', type: file.type, size: file.size, url: res.url };
      renderComposer();
      const ta = document.getElementById('pmComposerInput');
      if (ta) { ta.focus(); autoGrow(ta); }
    }).catch(function (ex) {
      U.toast((ex && ex.message) || 'آپلود تصویر ممکن نشد.', 'error');
    });
  }

  function handleFilePicked(input) {
    attachFile(input && input.files && input.files[0]);
    if (input) input.value = '';
  }

  // چسباندن از کلیپ‌بورد: اگر عکس بود پیوست می‌شود، وگرنه متن در کادر پیام گذاشته می‌شود
  async function pasteFromClipboard() {
    try {
      if (navigator.clipboard && navigator.clipboard.read) {
        const items = await navigator.clipboard.read();
        for (let i = 0; i < items.length; i++) {
          const item = items[i];
          const imgType = (item.types || []).find(function (t) { return t.indexOf('image/') === 0; });
          if (imgType) {
            const blob = await item.getType(imgType);
            const ext = imgType.split('/')[1] || 'png';
            attachFile(new File([blob], 'clipboard.' + ext, { type: imgType }));
            return;
          }
        }
      }
    } catch (e) { /* ممکن است فقط خواندن متن مجاز باشد */ }
    let text = '';
    try {
      if (navigator.clipboard && navigator.clipboard.readText) text = await navigator.clipboard.readText();
    } catch (e) { text = ''; }
    if (!text) { U.toast('چیزی در کلیپ‌بورد نیست یا اجازهٔ دسترسی به کلیپ‌بورد داده نشده.', 'info'); return; }
    const ta = document.getElementById('pmComposerInput');
    if (ta) { insertAtCursor(ta, text); ta.focus(); }
    else { st().pmDraft = String(st().pmDraft || '') + text; renderComposer(); }
  }

  async function sendCurrent() {
    const dmId = st().dmId;
    if (!dmId) return;
    const ta = document.getElementById('pmComposerInput');
    const s = st();
    const content = ta ? ta.value.trim() : String(s.pmDraft || '').trim();
    if (!content && !s.pmAttachment) return;
    const prevDraft = s.pmDraft || '';
    const prevReply = s.pmReplyTo;
    const prevAttachment = s.pmAttachment;
    s.pmDraft = '';
    s.pmReplyTo = null;
    s.pmAttachment = null;
    renderComposer();
    const nta = document.getElementById('pmComposerInput');
    if (nta) nta.focus();
    try {
      await db.dmSend(dmId, { content: content, replyTo: prevReply || null, attachment: prevAttachment || null });
      db.dmMarkRead(dmId);
      renderMessages({ scroll: 'bottom' });
      MR.app.refreshSidebarSoon();
      const nta2 = document.getElementById('pmComposerInput');
      if (nta2) nta2.focus();
    } catch (ex) {
      s.pmDraft = prevDraft;
      s.pmReplyTo = prevReply;
      s.pmAttachment = prevAttachment;
      renderComposer();
      U.toast((ex && ex.message) || 'ارسال پیام ممکن نشد.', 'error');
    }
  }

  // =========================================================================
  // VIEW
  // =========================================================================
  function renderView() {
    const main = document.getElementById('main');
    if (!main) return;
    const s = st();
    if (s.view !== 'dm') return;
    if (!s.dmId) { renderListView(main); return; }
    const dm = db.getDm(s.dmId);
    if (!dm) {
      db.ensureDm(s.dmId).then(function () {
        if (st().view === 'dm' && st().dmId) { renderView(); MR.app.refreshSidebarSoon(); }
      }).catch(function (ex) {
        U.toast((ex && ex.message) || 'گفتگو پیدا نشد.', 'error');
        MR.app.goDms();
      });
      return;
    }
    if (!db.isDmLoaded(s.dmId)) {
      db.ensureDm(s.dmId).then(function () {
        if (st().view === 'dm' && st().dmId === dm.id) { renderView(); MR.app.refreshSidebarSoon(); }
      }).catch(function (ex) {
        U.toast((ex && ex.message) || 'بارگذاری گفتگو ممکن نشد.', 'error');
      });
    }
    renderConversation(main, dm);
  }

  function findMsg(msgId) {
    const dmId = st().dmId;
    return dmId ? db.getDmMessage(dmId, msgId) : null;
  }

  // =========================================================================
  // ACTIONS
  // =========================================================================
  actions['go-dms'] = function () { if (MR.app && MR.app.goDms) MR.app.goDms(); };
  actions['open-dm'] = function (el) { if (MR.app && MR.app.openDm) return MR.app.openDm(el.dataset.dmId); };
  actions['dm-with-user'] = async function (el) {
    const userId = el.dataset.userId;
    if (document.querySelector('.modal-layer')) U.closeTopModal();
    if (MR.app && MR.app.startDmWithUser) await MR.app.startDmWithUser(userId);
  };
  actions['pm-send'] = function () { sendCurrent(); };
  actions['pm-cancel-reply'] = function () {
    st().pmReplyTo = null;
    renderComposer();
    const ta = document.getElementById('pmComposerInput'); if (ta) ta.focus();
  };
  actions['pm-remove-attachment'] = function () {
    st().pmAttachment = null;
    renderComposer();
    const ta = document.getElementById('pmComposerInput'); if (ta) ta.focus();
  };
  actions['pm-reply'] = function (el) {
    const msgId = el.dataset.msgId;
    if (!findMsg(msgId)) return;
    st().pmReplyTo = msgId;
    st().pmEditingId = null;
    renderComposer();
    const ta = document.getElementById('pmComposerInput');
    if (ta) { ta.focus(); autoGrow(ta); }
  };
  actions['pm-jump'] = function (el) {
    const id = el.dataset.msgId;
    if (!id) return;
    setTimeout(function () {
      const target = document.querySelector('#pmList .msg[data-pm-msg-id="' + id + '"]');
      if (!target) { U.toast('پیام موردنظر پیدا نشد.', 'info'); return; }
      try { target.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (e) { target.scrollIntoView(); }
      target.classList.remove('highlight');
      void target.offsetWidth;
      target.classList.add('highlight');
      setTimeout(function () { target.classList.remove('highlight'); }, 1900);
    }, 80);
  };
  actions['pm-toggle-reaction'] = async function (el) {
    const dmId = st().dmId;
    if (!dmId) return;
    try {
      await db.dmToggleReaction(dmId, el.dataset.msgId, uid(), el.dataset.emoji);
      renderMessages({});
    } catch (ex) { U.toast((ex && ex.message) || 'ثبت واکنش ممکن نشد.', 'error'); }
  };
  actions['pm-add-react'] = function (el) {
    const msgId = el.dataset.msgId;
    MR.shell.pickEmoji('واکنش به پیام', function (emoji) {
      const dmId = st().dmId;
      if (!dmId) return;
      db.dmToggleReaction(dmId, msgId, uid(), emoji).then(function () { renderMessages({}); })
        .catch(function (ex) { U.toast((ex && ex.message) || 'ثبت واکنش ممکن نشد.', 'error'); });
    });
  };
  actions['pm-edit'] = function (el) {
    const m = findMsg(el.dataset.msgId);
    if (!m) return;
    if (m.authorId !== uid()) { U.toast('فقط نویسنده می‌تواند پیام را ویرایش کند.', 'error'); return; }
    st().pmEditingId = m.id;
    st().pmEditDraft = m.content || '';
    renderMessages({});
  };
  actions['pm-cancel-edit'] = function () {
    st().pmEditingId = null;
    st().pmEditDraft = '';
    renderMessages({});
  };
  actions['pm-save-edit'] = async function (el) {
    const msgId = el.dataset.msgId;
    const dmId = st().dmId;
    if (!dmId) return;
    const ta = document.querySelector('#main [data-pm-edit]');
    const val = ta ? ta.value.trim() : String(st().pmEditDraft || '').trim();
    try {
      await db.dmEdit(dmId, msgId, val);
      st().pmEditingId = null;
      st().pmEditDraft = '';
      renderMessages({});
      MR.app.refreshSidebarSoon();
    } catch (ex) { U.toast((ex && ex.message) || 'ویرایش ممکن نشد.', 'error'); }
  };
  actions['pm-delete'] = async function (el) {
    const msgId = el.dataset.msgId;
    const dmId = st().dmId;
    if (!dmId) return;
    try {
      await db.dmDelete(dmId, msgId);
      if (st().pmEditingId === msgId) { st().pmEditingId = null; st().pmEditDraft = ''; }
      renderMessages({});
      MR.app.refreshSidebarSoon();
    } catch (ex) { U.toast((ex && ex.message) || 'حذف پیام ممکن نشد.', 'error'); }
  };
  actions['pm-attach'] = function () {
    const inp = document.getElementById('pmFileInput');
    if (inp) { inp.value = ''; inp.click(); }
  };
  actions['pm-paste'] = function () { return pasteFromClipboard(); };
  actions['pm-emoji'] = function () {
    MR.shell.pickEmoji('افزودن ایموجی به پیام', function (emoji) {
      const ta = document.getElementById('pmComposerInput');
      if (ta) { insertAtCursor(ta, emoji); ta.focus(); }
    });
  };

  MR.pm = {
    renderView: renderView,
    refreshMessages: refreshMessages,
    renderMessages: renderMessages,
    renderComposer: renderComposer,
    onInput: onInput,
    onKeydown: onKeydown,
    onEditInput: onEditInput,
    onEditKeydown: onEditKeydown,
    handleFilePicked: handleFilePicked,
    sendCurrent: sendCurrent
  };
})();
