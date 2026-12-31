(function () {
  const MR = (window.MR = window.MR || {});
  const U = MR.util, db = MR.db;
  const actions = (MR.actions = MR.actions || {});
  const icon = MR.icon;

  function st() { return MR.app.state; }
  function uid() { return db.currentUserId(); }
  function curGroup() { return db.getGroup(st().groupId); }
  function curChannel() { return curGroup() && curGroup().channels[st().channelKey]; }
  function scrollContainer() { return document.getElementById('messagesScroll') || document.getElementById('stageScroll'); }

  function scrollToBottom(smooth) {
    const sc = scrollContainer();
    if (!sc) return;
    // if the container is stage-scroll, scroll to bottom of the chat part
    try { sc.scrollTo({ top: sc.scrollHeight, behavior: smooth ? 'smooth' : 'auto' }); }
    catch (e) { sc.scrollTop = sc.scrollHeight; }
  }

  // =========================================================================
  // VIEW
  // =========================================================================
  function renderView() {
    const main = document.getElementById('main');
    if (!main) return;
    const g = curGroup(), ch = curChannel();
    if (!g || !ch) return;
    const u = db.currentUser();
    const msgs = db.getMessages(ch.id);
    const online = db.getMembers(g).filter(function (m) { return MR.presence.isOnline(m.user.id); }).length;
    const mutedCh = !!(MR.notify && MR.notify.isChannelMuted(ch.id));
    const actionsHTML =
      '<button type="button" class="icon-btn ' + (mutedCh ? 'active' : '') + '" data-channel-mute-btn="' + ch.id + '" data-action="toggle-channel-mute" data-channel-id="' + ch.id + '" title="' + (mutedCh ? 'اعلان این کانال بی‌صدا است — روشن کردن' : 'بی‌صدا کردن اعلان این کانال') + '">' + icon(mutedCh ? 'bellOff' : 'bell', 19) + '</button>' +
      '<button type="button" class="icon-btn" data-action="open-pins" title="پیام‌های سنجاق‌شده">' + icon('pin', 19) + '</button>' +
      '<button type="button" class="icon-btn" data-action="toggle-members" title="اعضای گروه">' + icon('users', 19) + '</button>';
    const intro =
      '<div class="channel-intro">' +
        '<div class="ci-icon">' + icon('hash', 30) + '</div>' +
        '<div class="ci-text"><h3>' + U.esc(ch.name) + '</h3>' +
        '<p>' + U.esc(ch.topic || 'به این کانال خوش آمدید. اولین نفری باش که پیام می‌ده!') + '</p>' +
        '<div class="ci-meta">' + icon('users', 12) + ' ' + db.memberCount(g) + ' عضو • ' + online + ' آنلاین • ' + msgs.length + ' پیام</div></div>' +
      '</div>';
    main.innerHTML =
      MR.shell.headerHTML({ icon: 'hash', title: ch.name, topic: ch.topic || '', actions: actionsHTML }) +
      '<div class="chat-view">' +
        '<div class="messages-scroll" id="messagesScroll">' + intro + '<div class="messages-list" id="messagesList"></div></div>' +
        '<div class="typing-bar" id="typingBar"></div>' +
        '<div class="composer-area" id="composerArea"></div>' +
      '</div>';
    renderMessages({ scroll: 'bottom' });
    renderComposer();
    renderTyping();
  }

  // =========================================================================
  // MESSAGES
  // =========================================================================
  function authorName(msg) {
    if (msg.authorId) {
      const a = db.getUser(msg.authorId);
      if (a) return a.displayName;
    }
    return 'کاربر';
  }

  function messageHTML(m, ctx) {
    const me = ctx.uid;
    const g = ctx.group;
    const a = m.authorId ? db.getUser(m.authorId) : null;
    const name = a ? a.displayName : 'کاربر';
    const isMine = m.authorId === me;
    const admin = db.isAdmin(g, me);
    const editing = st().editingId === m.id;

    if (m.system) {
      return '<div class="msg-system" data-msg-id="' + m.id + '">' + icon('sparkles', 14, 'sys-ico') +
        '<span>' + U.formatContent(m.content) + '</span></div>';
    }

    let html = '';
    if (ctx.divider) html += '<div class="day-divider"><span>' + U.dayLabel(m.createdAt) + '</span></div>';

    const grouped = ctx.grouped && !editing;
    html += '<div class="msg ' + (grouped ? 'grouped ' : '') + '" data-msg-id="' + m.id + '">';

    // gutter
    if (grouped) {
      html += '<div class="msg-gutter"><span class="msg-mini-time">' + U.clockTime(m.createdAt) + '</span></div>';
    } else {
      html += '<div class="msg-gutter">' + (a ? U.avatarHTML(a, 'md', { status: MR.presence.statusOf(a.id), cls: 'msg-avatar' }) : U.avatarHTML({ displayName: '?', color: '#4e5058' }, 'md')) + '</div>';
    }

    html += '<div class="msg-body">';

    // reply preview
    if (m.replyTo) {
      const target = ctx.byId[m.replyTo];
      if (target) {
        html += '<button type="button" class="msg-reply" data-action="jump-message" data-msg-id="' + target.id + '">' +
          '<span class="rep-line"></span><strong>' + U.esc(authorName(target)) + '</strong>' +
          '<span class="reply-text">' + U.esc(U.excerpt(target.content || (target.attachment ? '📷 ' + target.attachment.name : ''), 90)) + '</span></button>';
      } else {
        html += '<div class="msg-reply"><span class="rep-line"></span><span class="reply-text">پیام اصلی حذف شده است</span></div>';
      }
    }

    if (!grouped) {
      html += '<div class="msg-head">' +
        '<button type="button" class="msg-author" data-action="open-user" data-user-id="' + U.esc(m.authorId || '') + '">' + U.esc(name) + '</button>' +
        '<span class="msg-time" title="' + U.esc(U.fullDate(m.createdAt)) + '">' + U.clockTime(m.createdAt) + '</span>' +
        (m.editedAt ? '<span class="msg-edited" title="' + U.esc(U.fullDate(m.editedAt)) + '">(ویرایش‌شده)</span>' : '') +
        (m.pinned ? '<span class="msg-edited" title="سنجاق‌شده" style="color:#f0b232;display:inline-flex">' + icon('pin', 12) + '</span>' : '') +
        '</div>';
    }

    if (editing) {
      html += '<div class="msg-edit"><textarea data-edit-input rows="2" maxlength="2000">' + U.esc(st().editDraft != null ? st().editDraft : m.content) + '</textarea>' +
        '<div class="msg-edit-actions"><button type="button" class="btn btn-primary" data-action="save-edit" data-msg-id="' + m.id + '">ذخیره</button>' +
        '<button type="button" class="btn btn-ghost" data-action="cancel-edit">انصراف</button>' +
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

      // reactions
      const reactions = m.reactions || {};
      const keys = Object.keys(reactions);
      html += '<div class="reactions">';
      keys.forEach(function (emoji) {
        const users = reactions[emoji] || [];
        if (!users.length) return;
        const active = users.indexOf(me) !== -1;
        html += '<button type="button" class="reaction ' + (active ? 'active' : '') + '" data-action="toggle-reaction" data-msg-id="' + m.id + '" data-emoji="' + U.esc(emoji) + '" title="' + U.esc(users.map(function (id) { const u = db.getUser(id); return u ? u.displayName : ''; }).filter(Boolean).join('، ')) + '">' +
          '<span>' + U.esc(emoji) + '</span><span class="r-count">' + users.length + '</span></button>';
      });
      html += '<button type="button" class="reaction-add" data-action="add-reaction" data-msg-id="' + m.id + '" title="افزودن واکنش">' + icon('smile', 15) + '</button>';
      html += '</div>';
    }
    html += '</div>'; // msg-body

    // hover actions
    if (!editing) {
      html += '<div class="msg-actions">' +
        '<button type="button" class="icon-btn" data-action="add-reaction" data-msg-id="' + m.id + '" title="واکنش">' + icon('smile', 16) + '</button>' +
        '<button type="button" class="icon-btn" data-action="reply-msg" data-msg-id="' + m.id + '" title="پاسخ">' + icon('reply', 16) + '</button>' +
        (isMine ? '<button type="button" class="icon-btn" data-action="edit-msg" data-msg-id="' + m.id + '" title="ویرایش">' + icon('edit', 16) + '</button>' : '') +
        ((isMine || admin) ? '<button type="button" class="icon-btn" data-action="pin-msg" data-msg-id="' + m.id + '" title="' + (m.pinned ? 'برداشتن سنجاق' : 'سنجاق کردن') + '">' + icon('pin', 16) + '</button>' : '') +
        ((isMine || admin) ? '<button type="button" class="icon-btn danger" data-action="delete-msg" data-msg-id="' + m.id + '" title="حذف">' + icon('trash', 16) + '</button>' : '') +
        '</div>';
    }
    html += '</div>'; // msg
    return html;
  }

  function renderMessages(opts) {
    opts = opts || {};
    const list = document.getElementById('messagesList');
    if (!list) return;
    const g = curGroup(), ch = curChannel();
    if (!g || !ch) { list.innerHTML = ''; return; }
    const me = uid();
    const sc = scrollContainer();
    const nearBottom = sc ? (sc.scrollHeight - sc.scrollTop - sc.clientHeight < 150) : true;
    const msgs = db.getMessages(ch.id);
    const byId = {};
    msgs.forEach(function (m) { byId[m.id] = m; });
    if (st().editingId && !byId[st().editingId]) st().editingId = null;

    let html = '';
    let last = null;
    msgs.forEach(function (m) {
      if (m.system) {
        html += messageHTML(m, { uid: me, group: g, byId: byId, divider: false, grouped: false });
        last = m;
        return;
      }
      let divider = false;
      if (!last) divider = true;
      else if (last.createdAt && new Date(last.createdAt).toDateString() !== new Date(m.createdAt).toDateString()) divider = true;
      const grouped = !divider && last && !last.system && last.authorId === m.authorId && !m.replyTo && (m.createdAt - last.createdAt < 7 * 60 * 1000) && st().editingId !== m.id && st().editingId !== last.id;
      html += messageHTML(m, { uid: me, group: g, byId: byId, divider: divider, grouped: !!grouped });
      last = m;
    });

    if (!msgs.length) {
      html = '<div class="empty-panel" style="margin:12px 8px"><div class="big">💬</div>هنوز پیامی اینجا نیست.<br>اولین پیام رو تو بفرست!</div>';
    }
    list.innerHTML = html;

    if (opts.scroll === 'bottom' || (opts.autoScroll && nearBottom)) {
      setTimeout(function () { scrollToBottom(false); }, 0);
    }

    if (st().editingId) {
      const ta = list.querySelector('[data-edit-input]');
      if (ta) setTimeout(function () { try { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); } catch (e) {} }, 30);
    }
  }

  function refreshMessages(opts) {
    renderMessages(opts || {});
    renderTyping();
  }

  // =========================================================================
  // COMPOSER
  // =========================================================================
  function currentDraft() {
    const key = st().channelKey;
    return (key && st().drafts[key]) || '';
  }

  function mentionOptionsHTML() {
    const q = st().mentionQuery;
    st().mentionOptions = [];
    if (q == null) return '';
    const g = curGroup();
    if (!g) return '';
    const lower = String(q).toLowerCase();
    const members = db.getMembers(g).map(function (m) { return m.user; }).filter(function (u) {
      return !lower || u.username.toLowerCase().indexOf(lower) !== -1 || u.displayName.toLowerCase().indexOf(lower) !== -1;
    }).slice(0, 8);
    if (!members.length) return '';
    st().mentionOptions = members.map(function (u) { return u.username; });
    return '<div class="mention-pop">' + members.map(function (u, i) {
      return '<button type="button" class="mention-opt ' + (i === 0 ? 'active' : '') + '" data-action="pick-mention" data-username="' + U.esc(u.username) + '">' +
        U.avatarHTML(u, 'sm') + '<span style="min-width:0"><strong>' + U.esc(u.displayName) + '</strong><small>@' + U.esc(u.username) + '</small></span></button>';
    }).join('') + '</div>';
  }

  function renderComposer() {
    const area = document.getElementById('composerArea');
    if (!area) return;
    const g = curGroup(), ch = curChannel();
    if (!g || !ch) { area.innerHTML = ''; return; }
    const me = db.currentUser();
    if (!me || !g.members[me.id]) {
      area.innerHTML = '<div class="composer-locked">برای ارسال پیام باید عضو گروه باشی.</div>';
      return;
    }
    const s = st();
    let ctx = '';
    if (s.replyTo) {
      const target = db.getMessage(ch.id, s.replyTo);
      if (target) {
        ctx += '<div class="composer-context"><div class="cc-main">' + icon('reply', 14) + '<span>پاسخ به <strong>' + U.esc(authorName(target)) + '</strong>: ' + U.esc(U.excerpt(target.content || 'تصویر', 70)) + '</span></div>' +
          '<button type="button" class="icon-btn" data-action="cancel-reply" title="لغو پاسخ" style="width:26px;height:26px">' + icon('x', 15) + '</button></div>';
      } else { s.replyTo = null; }
    }
    if (s.pendingAttachment) {
      const att = s.pendingAttachment;
      ctx += '<div class="composer-context"><div class="cc-main">' + icon('image', 14) + '<img class="cc-thumb" src="' + U.esc(att.url || att.dataUrl || '') + '" alt=""><span>تصویر پیوست: <strong>' + U.esc(att.name) + '</strong></span></div>' +
        '<button type="button" class="icon-btn" data-action="remove-attachment" title="حذف تصویر" style="width:26px;height:26px">' + icon('x', 15) + '</button></div>';
    }
    const draft = currentDraft();
    const canSend = !!(draft.trim() || s.pendingAttachment);
    area.innerHTML =
      ctx +
      '<div class="composer-shell"><div class="composer-top">' +
        '<button type="button" class="composer-btn" data-action="attach-image" title="افزودن تصویر">' + icon('image', 20) + '</button>' +
        '<textarea class="composer-input" id="composerInput" data-composer rows="1" maxlength="2000" placeholder="پیامت رو به #' + U.esc(ch.name) + ' بنویس…">' + U.esc(draft) + '</textarea>' +
        '<button type="button" class="composer-btn optional" data-action="insert-emoji" title="ایموجی">' + icon('smile', 20) + '</button>' +
        '<button type="button" class="composer-btn send-btn" data-action="send-message" id="sendBtn" title="ارسال (Enter)" ' + (canSend ? '' : 'disabled') + '>' + icon('send', 19, 'rtl-flip') + '</button>' +
      '</div></div>' +
      '<input type="file" id="chatFileInput" class="hidden" accept="image/*">' +
      '<div id="mentionPop">' + mentionOptionsHTML() + '</div>';
    const ta = document.getElementById('composerInput');
    if (ta) autoGrow(ta);
  }

  function autoGrow(ta) {
    if (!ta) return;
    ta.style.height = 'auto';
    ta.style.height = Math.min(150, Math.max(24, ta.scrollHeight)) + 'px';
  }

  function updateSendBtn() {
    const btn = document.getElementById('sendBtn');
    const ta = document.getElementById('composerInput');
    if (!btn) return;
    const can = !!(ta && ta.value.trim()) || !!st().pendingAttachment;
    btn.disabled = !can;
  }

  function closeMention() {
    st().mentionQuery = null;
    st().mentionOptions = [];
    const pop = document.getElementById('mentionPop');
    if (pop) pop.innerHTML = '';
  }

  function updateMentionPop(ta) {
    if (!ta) return;
    const pos = ta.selectionStart != null ? ta.selectionStart : ta.value.length;
    const before = ta.value.slice(0, pos);
    const m = before.match(/@([\p{L}\p{N}_\.]*)$/u);
    if (m) {
      st().mentionQuery = m[1];
      st().mentionStart = pos - m[0].length;
      st().mentionEnd = pos;
    } else {
      st().mentionQuery = null;
    }
    const pop = document.getElementById('mentionPop');
    if (pop) pop.innerHTML = mentionOptionsHTML();
  }

  function onComposerInput(ta) {
    const key = st().channelKey;
    if (key) st().drafts[key] = ta.value;
    autoGrow(ta);
    updateSendBtn();
    updateMentionPop(ta);
    // typing broadcast (throttled)
    const s = st();
    const now = Date.now();
    if (ta.value.trim() && (!s.lastTypingAt || now - s.lastTypingAt > 1600)) {
      s.lastTypingAt = now;
      const u = db.currentUser();
      if (u) db.sendBus({ type: 'typing', channelId: s.channelKey, groupId: s.groupId, userId: u.id, userName: u.displayName, at: now });
    }
  }

  function insertAtCursor(ta, text) {
    const start = ta.selectionStart != null ? ta.selectionStart : ta.value.length;
    const end = ta.selectionEnd != null ? ta.selectionEnd : ta.value.length;
    ta.value = ta.value.slice(0, start) + text + ta.value.slice(end);
    const pos = start + text.length;
    try { ta.setSelectionRange(pos, pos); } catch (e) { /* ignore */ }
    onComposerInput(ta);
  }

  function pickMention(username) {
    const ta = document.getElementById('composerInput');
    if (!ta) return;
    const s = st();
    const start = s.mentionStart != null ? s.mentionStart : ta.selectionStart;
    const end = s.mentionEnd != null ? s.mentionEnd : ta.selectionStart;
    const insert = '@' + username + ' ';
    ta.value = ta.value.slice(0, start) + insert + ta.value.slice(end);
    const pos = start + insert.length;
    try { ta.setSelectionRange(pos, pos); } catch (e) { /* ignore */ }
    s.mentionQuery = null;
    s.mentionOptions = [];
    const key = s.channelKey;
    if (key) s.drafts[key] = ta.value;
    const pop = document.getElementById('mentionPop');
    if (pop) pop.innerHTML = '';
    autoGrow(ta); updateSendBtn(); ta.focus();
  }

  async function sendCurrent() {
    const g = curGroup(), ch = curChannel();
    if (!g || !ch) return;
    const ta = document.getElementById('composerInput');
    const s = st();
    const content = ta ? ta.value.trim() : String(s.drafts[s.channelKey] || '').trim();
    if (!content && !s.pendingAttachment) return;
    if (s.mentionQuery != null && s.mentionOptions && s.mentionOptions.length) {
      pickMention(s.mentionOptions[0]);
      return;
    }
    const prevDraft = s.drafts[s.channelKey] || '';
    const prevReply = s.replyTo;
    const prevAttachment = s.pendingAttachment;
    // پاک‌کردن فوری کادر ورودی برای حس سریع‌تر
    s.drafts[s.channelKey] = '';
    s.replyTo = null;
    s.pendingAttachment = null;
    s.lastTypingAt = 0;
    closeMention();
    renderComposer();
    const nta = document.getElementById('composerInput');
    if (nta) nta.focus();
    try {
      await db.sendMessage(ch.id, g.id, uid(), { content: content, replyTo: prevReply || null, attachment: prevAttachment || null });
      db.markRead(uid(), ch.id);
      renderMessages({ scroll: 'bottom' });
      MR.app.refreshSidebarSoon();
      const nta2 = document.getElementById('composerInput');
      if (nta2) nta2.focus();
    } catch (ex) {
      // برگرداندن متن پیام در صورت خطا
      s.drafts[ch.id] = prevDraft;
      s.replyTo = prevReply;
      s.pendingAttachment = prevAttachment;
      renderComposer();
      U.toast(ex.message || 'ارسال پیام ممکن نشد.', 'error');
    }
  }

  // =========================================================================
  // TYPING
  // =========================================================================
  function renderTyping() {
    const bar = document.getElementById('typingBar');
    if (!bar) return;
    const s = st();
    const map = s.typingUsers[s.channelKey] || {};
    const now = Date.now();
    const names = [];
    Object.keys(map).forEach(function (id) {
      if (now - map[id].at < 4500 && id !== uid()) names.push(map[id].name);
      else delete map[id];
    });
    if (!names.length) { bar.innerHTML = ''; return; }
    const text = names.length === 1 ? '<strong>' + U.esc(names[0]) + '</strong> در حال نوشتن است' :
      '<strong>' + U.esc(names.slice(0, 2).join('، ')) + (names.length > 2 ? ' و ' + (names.length - 2) + ' نفر دیگر' : '') + '</strong> در حال نوشتن هستند';
    bar.innerHTML = '<span class="typing-dots"><i></i><i></i><i></i></span><span>' + text + '…</span>';
  }

  function onTyping(m) {
    if (!m || m.userId === uid()) return;
    if (m.channelId !== st().channelKey) return;
    const s = st();
    s.typingUsers[m.channelId] = s.typingUsers[m.channelId] || {};
    s.typingUsers[m.channelId][m.userId] = { name: m.userName || 'یک عضو', at: Date.now() };
    renderTyping();
  }

  // =========================================================================
  // ACTIONS
  // =========================================================================
  function findMsg(msgId) {
    const ch = curChannel();
    return ch ? db.getMessage(ch.id, msgId) : null;
  }

  actions['send-message'] = function () { sendCurrent(); };

  actions['pick-mention'] = function (el) { pickMention(el.dataset.username); };

  actions['cancel-reply'] = function () {
    st().replyTo = null;
    renderComposer();
    const ta = document.getElementById('composerInput'); if (ta) ta.focus();
  };

  actions['remove-attachment'] = function () {
    st().pendingAttachment = null;
    renderComposer();
    const ta = document.getElementById('composerInput'); if (ta) ta.focus();
  };

  actions['reply-msg'] = function (el) {
    const msgId = el.dataset.msgId;
    if (!findMsg(msgId)) return;
    st().replyTo = msgId;
    st().editingId = null;
    renderComposer();
    const ta = document.getElementById('composerInput');
    if (ta) { ta.focus(); autoGrow(ta); }
  };

  actions['jump-message'] = function (el) {
    const id = el.dataset.msgId;
    if (!id) return;
    if (document.querySelector('.modal-layer')) U.closeTopModal();
    setTimeout(function () {
      const target = document.querySelector('#main .msg[data-msg-id="' + id + '"], #main .msg-system[data-msg-id="' + id + '"]');
      if (!target) { U.toast('پیام موردنظر در این کانال پیدا نشد.', 'info'); return; }
      try { target.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (e) { target.scrollIntoView(); }
      target.classList.remove('highlight');
      void target.offsetWidth;
      target.classList.add('highlight');
      setTimeout(function () { target.classList.remove('highlight'); }, 1900);
    }, 180);
  };

  actions['toggle-reaction'] = async function (el) {
    const ch = curChannel();
    if (!ch) return;
    try {
      await db.toggleReaction(ch.id, el.dataset.msgId, uid(), el.dataset.emoji);
      renderMessages({});
    } catch (ex) { U.toast(ex.message || 'ثبت واکنش ممکن نشد.', 'error'); }
  };

  actions['add-reaction'] = function (el) {
    const msgId = el.dataset.msgId;
    MR.shell.pickEmoji('واکنش به پیام', function (emoji) {
      const ch = curChannel();
      if (!ch) return;
      db.toggleReaction(ch.id, msgId, uid(), emoji).then(function () { renderMessages({}); })
        .catch(function (ex) { U.toast(ex.message || 'ثبت واکنش ممکن نشد.', 'error'); });
    });
  };

  actions['edit-msg'] = function (el) {
    const m = findMsg(el.dataset.msgId);
    if (!m) return;
    if (m.authorId !== uid()) { U.toast('فقط نویسنده می‌تواند پیام را ویرایش کند.', 'error'); return; }
    st().editingId = m.id;
    st().editDraft = m.content || '';
    renderMessages({});
  };

  actions['cancel-edit'] = function () {
    st().editingId = null;
    st().editDraft = '';
    renderMessages({});
  };

  actions['save-edit'] = async function (el) {
    const msgId = el.dataset.msgId;
    const ch = curChannel();
    if (!ch) return;
    const ta = document.querySelector('#main [data-edit-input]');
    const val = ta ? ta.value.trim() : String(st().editDraft || '').trim();
    try {
      await db.editMessage(ch.id, msgId, uid(), val);
      st().editingId = null;
      st().editDraft = '';
      renderMessages({});
      MR.app.refreshSidebarSoon();
    } catch (ex) { U.toast(ex.message || 'ویرایش ممکن نشد.', 'error'); }
  };

  actions['delete-msg'] = async function (el) {
    const msgId = el.dataset.msgId;
    const ch = curChannel();
    if (!ch) return;
    try {
      await db.deleteMessage(ch.id, msgId, uid());
      if (st().editingId === msgId) { st().editingId = null; st().editDraft = ''; }
      renderMessages({});
      MR.app.refreshSidebarSoon();
    } catch (ex) { U.toast(ex.message || 'حذف پیام ممکن نشد.', 'error'); }
  };

  actions['pin-msg'] = async function (el) {
    const msgId = el.dataset.msgId;
    const ch = curChannel();
    if (!ch) return;
    try {
      const pinned = await db.togglePin(ch.id, msgId, uid());
      renderMessages({});
      U.toast(pinned ? 'پیام سنجاق شد. 📌' : 'سنجاق پیام برداشته شد.', 'success');
    } catch (ex) { U.toast(ex.message || 'سنجاق کردن ممکن نشد.', 'error'); }
  };

  actions['open-pins'] = function () {
    const g = curGroup(), ch = curChannel();
    if (!g || !ch) return;
    const pins = db.getMessages(ch.id).filter(function (m) { return m.pinned; });
    let body = '';
    if (!pins.length) {
      body = '<div class="empty-panel"><div class="big">📌</div>هنوز پیامی در این کانال سنجاق نشده.<br>پیام‌های مهم رو سنجاق کن تا همیشه در دسترس باشن.</div>';
    } else {
      body = pins.slice().sort(function (a, b) { return b.createdAt - a.createdAt; }).map(function (m) {
        return '<div class="pin-item"><div class="pin-main">' +
          '<div class="pin-head"><strong>' + U.esc(authorName(m)) + '</strong><span style="color:var(--faint)">' + U.esc(U.timeAgo(m.createdAt)) + '</span></div>' +
          '<div class="pin-text">' + U.formatContent(U.excerpt(m.content || '📷 تصویر', 240)) + '</div></div>' +
          '<button type="button" class="btn btn-soft btn-xs pin-jump" data-action="jump-message" data-msg-id="' + m.id + '">رفتن به پیام</button></div>';
      }).join('');
    }
    U.openModal({
      title: 'پیام‌های سنجاق‌شده', subtitle: '#' + ch.name + ' • ' + pins.length + ' پیام', size: 'md', body: body,
      footer: '<button type="button" class="btn btn-primary" data-modal-close>بستن</button>'
    });
  };

  actions['attach-image'] = function () {
    const inp = document.getElementById('chatFileInput');
    if (inp) { inp.value = ''; inp.click(); }
  };

  actions['insert-emoji'] = function () {
    MR.shell.pickEmoji('افزودن ایموجی به پیام', function (emoji) {
      const ta = document.getElementById('composerInput');
      if (ta) { insertAtCursor(ta, emoji); ta.focus(); }
    });
  };

  function handleFilePicked(input) {
    const file = input && input.files && input.files[0];
    if (!file) return;
    if (String(file.type || '').indexOf('image/') !== 0) { U.toast('فقط فایل تصویری (JPG، PNG، GIF، WebP) می‌تونی پیوست کنی.', 'error'); return; }
    if (file.size > 1.5 * 1024 * 1024) { U.toast('حجم تصویر باید کمتر از ۱.۵ مگابایت باشد.', 'error'); return; }
    U.toast('در حال آپلود تصویر…', 'info');
    db.uploadFile(file).then(function (res) {
      st().pendingAttachment = { name: file.name || 'image', type: file.type, size: file.size, url: res.url };
      renderComposer();
      const ta = document.getElementById('composerInput');
      if (ta) ta.focus();
    }).catch(function (ex) {
      U.toast((ex && ex.message) || 'آپلود تصویر ممکن نشد.', 'error');
    });
  }

  // handle edit textarea input and keydown globally via main hooks
  function onEditInput(ta) {
    st().editDraft = ta.value;
  }
  function onEditKeydown(e) {
    if (e.key === 'Escape') { e.preventDefault(); actions['cancel-edit'](); }
    else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      const btn = document.querySelector('#main [data-action="save-edit"]');
      if (btn) btn.click();
    }
  }

  MR.chat = {
    renderView: renderView,
    renderMessages: renderMessages,
    refreshMessages: refreshMessages,
    renderComposer: renderComposer,
    renderTyping: renderTyping,
    onTyping: onTyping,
    onComposerInput: onComposerInput,
    onEditInput: onEditInput,
    onEditKeydown: onEditKeydown,
    handleFilePicked: handleFilePicked,
    sendCurrent: sendCurrent,
    closeMention: closeMention
  };
})();
