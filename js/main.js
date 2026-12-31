(function () {
  const MR = window.MR;
  const U = MR.util, db = MR.db, events = MR.events;
  const actions = (MR.actions = MR.actions || {});

  const st = {
    view: 'home',
    groupId: null,
    channelKey: null,
    librarySearch: '',
    librarySort: 'newest',
    membersOpen: true,
    mobileSidebarOpen: false,
    mobileMembersOpen: false,
    queueOpen: false,
    seeking: false,
    replyTo: null,
    editingId: null,
    editDraft: '',
    pendingAttachment: null,
    drafts: {},
    mentionQuery: null,
    mentionOptions: [],
    mentionStart: 0,
    mentionEnd: 0,
    typingUsers: {},
    lastTypingAt: 0,
    pendingInvite: null,
    dmId: null,
    pmQuery: '',
    pmDraft: '',
    pmReplyTo: null,
    pmEditingId: null,
    pmEditDraft: '',
    pmAttachment: null
  };

  let sidebarTimer = null;

  // =========================================================================
  // GAMING MODE — کم‌مصرف برای بازی آنلاین (همهٔ امکانات فعال می‌مانند)
  // =========================================================================
  const GAMING_KEY = 'hamahang_gaming_v1';
  const gaming = { on: false };
  try { gaming.on = localStorage.getItem(GAMING_KEY) === '1'; } catch (e) { /* ignore */ }
  function applyGamingUI() {
    document.body.classList.toggle('gaming-mode', gaming.on);
    try { localStorage.setItem(GAMING_KEY, gaming.on ? '1' : '0'); } catch (e) { /* ignore */ }
  }
  MR.gaming = {
    get on() { return gaming.on; },
    apply: applyGamingUI,
    toggle: function () {
      gaming.on = !gaming.on;
      applyGamingUI();
      if (gaming.on && MR.db && MR.db.trimForGaming) MR.db.trimForGaming();
      if (MR.shell && MR.shell.renderSidebar) MR.shell.renderSidebar();
      U.toast(gaming.on
        ? 'حالت گیمینگ روشن شد: مصرف اینترنت و حافظه کم شد و افکت‌های سنگین خاموش شدند.'
        : 'حالت گیمینگ خاموش شد.', 'info');
    }
  };
  applyGamingUI();

  function isMobile() { return window.innerWidth <= 860; }
  function isNarrow() { return window.innerWidth <= 1020; }
  function curGroup() { return st.view === 'group' ? db.getGroup(st.groupId) : null; }
  function curChannel() {
    const g = curGroup();
    if (!g || !st.channelKey) return null;
    return g.channels[st.channelKey] || null;
  }
  function isPlaylistKey(key) { return typeof key === 'string' && key.indexOf('playlist:') === 0; }
  function playlistIdFromKey(key) { return isPlaylistKey(key) ? key.slice('playlist:'.length) : null; }
  function validChannelKey(g, key) {
    if (!g || !key) return false;
    if (key === 'library') return true;
    if (isPlaylistKey(key)) return !!db.getPlaylist(g.id, playlistIdFromKey(key));
    return !!g.channels[key];
  }

  // =========================================================================
  // LAYOUT / DRAWERS
  // =========================================================================
  function updateDrawers() {
    const sidebar = document.getElementById('sidebar');
    const members = document.getElementById('members');
    const backdrop = document.getElementById('drawerBackdrop');
    const sidebarOpen = !!(st.mobileSidebarOpen && isMobile());
    if (sidebar) sidebar.classList.toggle('open', sidebarOpen);
    if (members) members.classList.toggle('open', !!st.mobileMembersOpen);
    if (backdrop) backdrop.classList.toggle('show', sidebarOpen || !!st.mobileMembersOpen);
  }

  function closeMobileDrawers() {
    st.mobileSidebarOpen = false;
    st.mobileMembersOpen = false;
    updateDrawers();
  }

  function updateLayout() {
    const appEl = document.getElementById('app');
    if (!appEl) return;
    const g = curGroup();
    const showMembers = !!(g && st.membersOpen);
    appEl.classList.toggle('members-hidden', !showMembers);
    updateDrawers();
  }

  function presenceSignature() {
    let sig = '';
    const g = curGroup();
    if (g) {
      Object.keys(g.members).forEach(function (id) {
        sig += id + ':' + MR.presence.statusOf(id) + ';';
      });
      Object.keys(g.channels).forEach(function (cid) {
        if (g.channels[cid].type === 'stage') {
          sig += cid + ':' + MR.presence.stageUsers(cid).map(function (u) { return u.id; }).sort().join(',') + ';';
        }
      });
    }
    return sig;
  }

  function onPresence() {
    if (!db.currentUserId()) return;
    const sig = presenceSignature();
    if (sig === app._presenceSig) return;
    app._presenceSig = sig;
    MR.shell.renderMembers();
    if (st.view === 'group' && curChannel() && curChannel().type === 'stage') {
      MR.stage.refreshIfNeeded();
    }
  }

  // =========================================================================
  // RENDERING / NAVIGATION
  // =========================================================================
  function renderMain() {
    if (st.view === 'home') { MR.shell.renderHome(); return; }
    if (st.view === 'didar') { if (MR.meet && MR.meet.renderView) MR.meet.renderView(); return; }
    if (st.view === 'dm') { if (MR.pm && MR.pm.renderView) MR.pm.renderView(); return; }
    const g = curGroup();
    if (!g) { MR.shell.renderHome(); return; }
    if (st.channelKey === 'library') { MR.library.renderView(); return; }
    if (isPlaylistKey(st.channelKey)) {
      if (db.getPlaylist(g.id, playlistIdFromKey(st.channelKey))) MR.playlists.renderView();
      else MR.library.renderView();
      return;
    }
    const ch = g.channels[st.channelKey];
    if (!ch) { MR.library.renderView(); return; }
    if (ch.type === 'stage') MR.stage.renderView();
    else MR.chat.renderView();
  }

  function renderAll() {
    const appEl = document.getElementById('app');
    if (appEl) appEl.classList.remove('hidden');
    MR.shell.renderRail();
    MR.shell.renderSidebar();
    MR.shell.renderMembers();
    updateLayout();
    renderMain();
    MR.shell.renderPlayerDock();
    MR.shell.updateProgress();
    MR.shell.updateVolumeUI();
  }

  function refreshChrome() {
    MR.shell.renderRail();
    MR.shell.renderSidebar();
    MR.shell.renderMembers();
    updateLayout();
    MR.shell.renderPlayerDock();
  }

  function refreshView() {
    renderMain();
    MR.shell.renderPlayerDock();
  }

  function scheduleSidebarSoon() {
    clearTimeout(sidebarTimer);
    sidebarTimer = setTimeout(function () {
      if (!db.currentUserId()) return;
      MR.shell.renderRail();
      MR.shell.renderSidebar();
    }, 70);
  }

  function firstChannelKey(g) {
    const chs = Object.keys(g.channels).map(function (id) { return g.channels[id]; });
    const first = chs.find(function (c) { return c.type === 'text'; }) || chs[0];
    return first ? first.id : 'library';
  }

  function markReadCurrent() {
    const uid = db.currentUserId();
    if (!uid || st.view !== 'group') return;
    const g = curGroup();
    const ch = curChannel();
    if (!g || !ch) return;
    db.markRead(uid, ch.id);
    scheduleSidebarSoon();
  }

  async function navigate(groupId, channelKey) {
    const uid = db.currentUserId();
    let g = db.getGroup(groupId);
    if (!uid || !g || !g.members[uid]) { U.toast('گروه پیدا نشد یا عضو آن نیستی.', 'error'); return; }
    try {
      await db.ensureGroup(g.id);
    } catch (ex) {
      U.toast(ex.message || 'بارگذاری گروه ممکن نشد.', 'error');
      return;
    }
    g = db.getGroup(groupId);
    if (!g || !g.members[uid]) { U.toast('گروه پیدا نشد یا عضو آن نیستی.', 'error'); return; }
    st.view = 'group';
    st.groupId = g.id;
    st.dmId = null;
    if (channelKey !== 'library' && !validChannelKey(g, channelKey)) channelKey = firstChannelKey(g);
    st.channelKey = channelKey || firstChannelKey(g);
    st.replyTo = null;
    st.editingId = null;
    st.editDraft = '';
    st.pendingAttachment = null;
    st.mentionQuery = null;
    st.mentionOptions = [];
    st.queueOpen = false;
    st.typingUsers = {};
    st.librarySearch = '';
    st.lastTypingAt = 0;
    closeMobileDrawers();
    const ch = g.channels[st.channelKey];
    if (ch && ch.type === 'stage') {
      MR.player.connectStage(g.id, ch.id);
    }
    app._presenceSig = presenceSignature();
    if (st.channelKey && st.channelKey !== 'library') db.markRead(uid, st.channelKey);
    renderAll();
    scheduleSidebarSoon();
    const mainEl = document.getElementById('main');
    if (mainEl) mainEl.scrollTop = 0;
  }

  function goHome() {
    st.view = 'home';
    st.groupId = null;
    st.channelKey = null;
    st.dmId = null;
    st.pmReplyTo = null; st.pmEditingId = null; st.pmEditDraft = ''; st.pmAttachment = null;
    st.replyTo = null;
    st.editingId = null;
    st.editDraft = '';
    st.pendingAttachment = null;
    st.mentionQuery = null;
    st.mentionOptions = [];
    st.queueOpen = false;
    st.typingUsers = {};
    closeMobileDrawers();
    app._presenceSig = presenceSignature();
    renderAll();
  }

  function goDidar() {
    if (st.view === 'didar') { closeMobileDrawers(); return; }
    st.view = 'didar';
    st.groupId = null;
    st.channelKey = null;
    st.dmId = null;
    st.pmReplyTo = null; st.pmEditingId = null; st.pmEditDraft = ''; st.pmAttachment = null;
    st.replyTo = null; st.editingId = null; st.editDraft = ''; st.pendingAttachment = null;
    st.mentionQuery = null; st.mentionOptions = []; st.queueOpen = false; st.typingUsers = {};
    closeMobileDrawers();
    app._presenceSig = presenceSignature();
    renderAll();
  }

  // =========================================================================
  // DIRECT MESSAGES (پیام مستقیم دو نفره)
  // =========================================================================
  function goDms() {
    st.view = 'dm';
    st.dmId = null;
    st.groupId = null;
    st.channelKey = null;
    st.pmReplyTo = null; st.pmEditingId = null; st.pmEditDraft = ''; st.pmAttachment = null;
    st.replyTo = null; st.editingId = null; st.editDraft = ''; st.pendingAttachment = null;
    st.mentionQuery = null; st.mentionOptions = []; st.queueOpen = false; st.typingUsers = {};
    closeMobileDrawers();
    app._presenceSig = presenceSignature();
    renderAll();
  }

  async function openDm(dmId) {
    if (!dmId) return;
    st.view = 'dm';
    st.dmId = dmId;
    st.groupId = null;
    st.channelKey = null;
    st.pmReplyTo = null; st.pmEditingId = null; st.pmEditDraft = ''; st.pmAttachment = null;
    st.pmQuery = '';
    st.replyTo = null; st.editingId = null; st.editDraft = ''; st.pendingAttachment = null;
    st.mentionQuery = null; st.mentionOptions = []; st.queueOpen = false; st.typingUsers = {};
    closeMobileDrawers();
    app._presenceSig = presenceSignature();
    try {
      await db.ensureDm(dmId);
    } catch (ex) {
      U.toast((ex && ex.message) || 'بارگذاری گفتگو ممکن نشد.', 'error');
    }
    db.dmMarkRead(dmId);
    renderAll();
    scheduleSidebarSoon();
    const mainEl = document.getElementById('main');
    if (mainEl) mainEl.scrollTop = 0;
  }

  async function startDmWithUser(userId) {
    if (!userId) return null;
    try {
      const dm = await db.openDm(userId);
      if (dm) await openDm(dm.id);
      return dm;
    } catch (ex) {
      U.toast((ex && ex.message) || 'شروع گفتگو ممکن نشد.', 'error');
      return null;
    }
  }

  function refreshAll() {
    const uid = db.currentUserId();
    if (!uid) return;
    // validate live connection still points at an existing stage
    const pst = MR.player.getState();
    if (pst.connection) {
      const pg = db.getGroup(pst.connection.groupId);
      if (!pg || !pg.channels[pst.connection.channelId]) MR.player.disconnectStage();
    }
    if (st.view === 'group') {
      const g = db.getGroup(st.groupId);
      if (!g || !g.members[uid]) {
        st.view = 'home'; st.groupId = null; st.channelKey = null;
        st.replyTo = null; st.editingId = null; st.pendingAttachment = null;
      } else if (!validChannelKey(g, st.channelKey)) {
        st.channelKey = firstChannelKey(g);
        st.replyTo = null; st.editingId = null; st.pendingAttachment = null;
      }
    }
    app._presenceSig = presenceSignature();
    renderAll();
  }

  function handleDbRemote(m) {
    m = m || {};
    const uid = db.currentUserId();
    if (!uid) return;
    const scope = m.scope || 'all';
    const g = curGroup();
    if (st.view === 'group') {
      if (!g || !g.members[uid]) {
        st.view = 'home'; st.groupId = null; st.channelKey = null;
        st.replyTo = null; st.editingId = null; st.pendingAttachment = null;
        app._presenceSig = presenceSignature();
        renderAll();
        return;
      }
      if (!validChannelKey(g, st.channelKey)) {
        st.channelKey = firstChannelKey(g);
        st.replyTo = null; st.editingId = null; st.pendingAttachment = null;
        app._presenceSig = presenceSignature();
        renderAll();
        return;
      }
    }
    if (scope === 'dm') {
      if (st.view === 'dm' && st.dmId === m.dmId) {
        if (m.kind === 'new') db.dmMarkRead(st.dmId);
        if (MR.pm && MR.pm.refreshMessages) MR.pm.refreshMessages({ autoScroll: true });
      }
      scheduleSidebarSoon();
      return;
    }
    if (scope === 'dm-list') {
      scheduleSidebarSoon();
      if (st.view === 'dm') renderMain();
      return;
    }
    if (scope === 'messages') {
      if (st.view === 'group' && st.channelKey === m.channelId) {
        db.markRead(uid, st.channelKey);
        MR.chat.refreshMessages({ autoScroll: true });
        scheduleSidebarSoon();
      } else {
        scheduleSidebarSoon();
      }
      return;
    }
    if (scope === 'tracks') {
      scheduleSidebarSoon();
      if (st.view === 'group' && m.groupId === st.groupId) {
        if (st.channelKey === 'library') MR.library.refreshList();
        else if (isPlaylistKey(st.channelKey)) MR.playlists.refreshList();
        else if (curChannel() && curChannel().type === 'stage') MR.stage.renderPanelIfVisible();
      }
      return;
    }
    if (scope === 'playlists') {
      scheduleSidebarSoon();
      if (st.view === 'group' && m.groupId === st.groupId) {
        if (isPlaylistKey(st.channelKey)) {
          if (db.getPlaylist(st.groupId, playlistIdFromKey(st.channelKey))) MR.playlists.renderView();
          else MR.library.renderView();
        }
      }
      return;
    }
    if (scope === 'users') {
      MR.shell.renderMembers();
      scheduleSidebarSoon();
      if (st.view === 'dm') {
        if (MR.pm && MR.pm.renderView) MR.pm.renderView();
      }
      if (st.view === 'group') {
        if (st.channelKey === 'library') MR.library.refreshList();
        else if (isPlaylistKey(st.channelKey)) MR.playlists.refreshList();
        else if (curChannel()) {
          MR.chat.refreshMessages({});
          if (curChannel().type === 'stage') MR.stage.renderPanelIfVisible();
          else MR.chat.renderComposer();
        }
      }
      return;
    }
    // group / channels / all
    if (st.view === 'home') {
      app._presenceSig = presenceSignature();
      renderAll();
    } else {
      refreshAll();
    }
  }

  // =========================================================================
  // AUTH
  // =========================================================================
  function authTab(name) {
    document.querySelectorAll('.auth-tab').forEach(function (t) { t.classList.toggle('active', t.dataset.authTab === name); });
    const lf = document.getElementById('loginForm'), rf = document.getElementById('registerForm');
    if (lf) lf.classList.toggle('hidden', name !== 'login');
    if (rf) rf.classList.toggle('hidden', name !== 'register');
    const le = document.getElementById('loginError'), re = document.getElementById('registerError');
    if (le) le.textContent = '';
    if (re) re.textContent = '';
  }

  function setAuthBusy(btn, busy, label) {
    if (!btn) return;
    if (busy) { btn.dataset.label = btn.innerHTML; btn.disabled = true; btn.innerHTML = '<span class="spin" style="display:inline-flex">' + MR.icon('disc', 17) + '</span> ' + (label || 'لطفاً صبر کن…'); }
    else { btn.disabled = false; if (btn.dataset.label) btn.innerHTML = btn.dataset.label; }
  }

  function showAuth() {
    const auth = document.getElementById('authScreen');
    const appEl = document.getElementById('app');
    if (auth) auth.classList.remove('hidden');
    if (appEl) appEl.classList.add('hidden');
  }

  function startApp() {
    const auth = document.getElementById('authScreen');
    const appEl = document.getElementById('app');
    if (auth) auth.classList.add('hidden');
    if (appEl) appEl.classList.remove('hidden');
  }

  function afterLogin(user, opts) {
    opts = opts || {};
    if (MR.intro && MR.intro.closeTour) MR.intro.closeTour();
    app._presenceSig = '';
    startApp();
    MR.presence.kick();
    MR.presence.setStage(null);
    closeMobileDrawers();
    if (st.pendingInvite) {
      const code = st.pendingInvite;
      st.pendingInvite = null;
      try { history.replaceState(null, '', location.pathname); } catch (e) { /* ignore */ }
      goHome();
      setTimeout(function () { MR.shell.openJoinCodeModal(code); }, 140);
      return;
    }
    const groups = db.userGroups(user.id);
    const g = groups.find(function (x) { return x.visibility === 'public'; }) || groups[0];
    if (g) {
      navigate(g.id, firstChannelKey(g));
    } else {
      goHome();
    }
  }

  function logout() {
    try { if (MR.meet && MR.meet.leaveRoom) MR.meet.leaveRoom({ silent: true }); } catch (e) { /* ignore */ }
    try { MR.player.shutdown(); } catch (e) { /* ignore */ }
    db.setSession(null);
    st.view = 'home'; st.groupId = null; st.channelKey = null; st.dmId = null;
    st.replyTo = null; st.editingId = null; st.editDraft = ''; st.pendingAttachment = null;
    st.pmQuery = ''; st.pmDraft = ''; st.pmReplyTo = null; st.pmEditingId = null; st.pmEditDraft = ''; st.pmAttachment = null;
    st.drafts = {}; st.typingUsers = {}; st.queueOpen = false; st.mentionQuery = null; st.mentionOptions = [];
    st.mobileSidebarOpen = false; st.mobileMembersOpen = false;
    app._presenceSig = '';
    showAuth();
    authTab('login');
    const lp = document.getElementById('loginPassword');
    if (lp) lp.value = '';
    U.toast('از حساب خارج شدی.', 'info');
  }

  function initAuthUI() {
    document.querySelectorAll('.auth-tab').forEach(function (tab) {
      tab.addEventListener('click', function () { authTab(tab.dataset.authTab); });
    });

    const loginForm = document.getElementById('loginForm');
    if (loginForm) loginForm.addEventListener('submit', async function (e) {
      e.preventDefault();
      const btn = document.getElementById('loginBtn'), err = document.getElementById('loginError');
      const username = document.getElementById('loginUsername').value.trim();
      const password = document.getElementById('loginPassword').value;
      err.textContent = '';
      if (!username || !password) { err.textContent = 'نام کاربری و رمز عبور رو وارد کن.'; return; }
      setAuthBusy(btn, true, 'در حال ورود…');
      try {
        const user = await db.login(username, password);
        db.setSession(user.id);
        setAuthBusy(btn, false);
        afterLogin(user);
        U.toast('خوش برگشتی، ' + user.displayName + '! 🎧', 'success');
      } catch (ex) {
        err.textContent = ex.message || 'ورود ممکن نشد.';
        setAuthBusy(btn, false);
      }
    });

    const demoBtn = document.getElementById('demoLoginBtn');
    if (demoBtn) demoBtn.addEventListener('click', async function () {
      const err = document.getElementById('loginError');
      err.textContent = '';
      setAuthBusy(demoBtn, true, 'در حال ورود نمایشی…');
      try {
        const user = await db.login('nova', 'demo123');
        db.setSession(user.id);
        setAuthBusy(demoBtn, false);
        afterLogin(user);
        U.toast('با حساب نمایشی نوا وارد شدی. 🎧', 'success');
      } catch (ex) {
        err.textContent = ex.message || 'ورود نمایشی ممکن نشد.';
        setAuthBusy(demoBtn, false);
      }
    });

    const registerForm = document.getElementById('registerForm');
    if (registerForm) {
      const pwEl = document.getElementById('regPassword');
      const pw2El = document.getElementById('regPassword2');
      const hintEl = document.getElementById('regPwHint');
      const toggleEl = document.getElementById('regTogglePw');
      let pw2Touched = false;
      let lastPwKeyAt = 0;
      let lastPw2KeyAt = 0;

      if (pwEl) pwEl.addEventListener('keydown', function () { lastPwKeyAt = Date.now(); });
      if (pw2El) pw2El.addEventListener('keydown', function () { lastPw2KeyAt = Date.now(); });
      function isUserEdit(e, keyAt) {
        if (Date.now() - (keyAt || 0) < 600) return true;
        return !!(e && typeof e.inputType === 'string' && e.inputType.length > 0);
      }
      function pwState() {
        if (!pwEl || !pw2El || !hintEl) return;
        const a = pwEl.value, b = pw2El.value;
        hintEl.style.color = '';
        if (!a && !b) { hintEl.textContent = ''; return; }
        if (a.length > 0 && a.length < 6) {
          hintEl.textContent = 'رمز عبور باید حداقل ۶ نویسه باشد.';
          hintEl.style.color = '#f0b232';
          return;
        }
        if (!b) { hintEl.textContent = ''; return; }
        if (a === b) {
          hintEl.textContent = '✓ رمزها یکسان هستند';
          hintEl.style.color = 'var(--green-bright, #3ba55d)';
        } else {
          hintEl.textContent = 'رمزها هنوز یکسان نیستند';
          hintEl.style.color = '#f0b232';
        }
      }

      if (pw2El) pw2El.addEventListener('input', function (e) {
        if (isUserEdit(e, lastPw2KeyAt)) pw2Touched = true;
        pwState();
      });
      if (pwEl) pwEl.addEventListener('input', function (e) {
        // اگر مرورگر (مثل پرکردن خودکار رمز در iOS) کادر تکرار را خودش پر کرده بود،
        // با تایپ دستی رمز، کادر تکرار پاک می‌شود تا کاربر خودش دوباره بنویسد.
        if (pw2El && isUserEdit(e, lastPwKeyAt) && !pw2Touched && pw2El.value && pw2El.value !== pwEl.value) {
          pw2El.value = '';
        }
        pwState();
      });
      if (toggleEl && pwEl && pw2El) toggleEl.addEventListener('click', function () {
        const show = pwEl.type === 'password';
        pwEl.type = show ? 'text' : 'password';
        pw2El.type = show ? 'text' : 'password';
        toggleEl.textContent = show ? 'پنهان‌کردن رمزها' : 'نمایش رمزها';
      });

      registerForm.addEventListener('submit', async function (e) {
        e.preventDefault();
        const btn = document.getElementById('registerBtn'), err = document.getElementById('registerError');
        const displayName = document.getElementById('regDisplayName').value.trim();
        const username = document.getElementById('regUsername').value.trim();
        const pw = pwEl.value;
        const pw2 = pw2El.value;
        err.textContent = '';
        if (pw.length < 6) { err.textContent = 'رمز عبور باید حداقل ۶ نویسه باشد.'; pwState(); return; }
        if (pw !== pw2) {
          err.textContent = 'رمز عبور و تکرارش یکسان نیستند. دکمهٔ «نمایش رمزها» را بزن و مقدار هر دو کادر را ببین و دوباره بنویس.';
          pwState();
          return;
        }
        setAuthBusy(btn, true, 'در حال ساخت حساب…');
        try {
          const user = await db.register({ displayName: displayName, username: username, password: pw });
          db.setSession(user.id);
          setAuthBusy(btn, false);
          afterLogin(user);
          U.toast('حسابت ساخته شد. به هم‌آهنگ خوش اومدی، ' + user.displayName + '! 🎉', 'success');
        } catch (ex) {
          err.textContent = ex.message || 'ساخت حساب ممکن نشد.';
          setAuthBusy(btn, false);
        }
      });
    }
  }

  // =========================================================================
  // ACTIONS (player, drawers)
  // =========================================================================
  actions['player-toggle'] = function () { MR.player.toggle(); };
  actions['player-boost'] = function () { MR.player.toggleBoost(); };
  actions['toggle-gaming'] = function () { MR.gaming.toggle(); };
  actions['player-retry'] = function () { MR.player.retryPlay(); };
  actions['player-prev'] = function () { MR.player.prev(); };
  actions['player-next'] = function () { MR.player.next(); };
  actions['player-shuffle'] = function () { MR.player.toggleShuffle(); };
  actions['player-repeat'] = function () { MR.player.cycleRepeat(); };
  actions['player-rate'] = function () { MR.player.cycleRate(); };
  actions['toggle-favorite'] = function () { MR.player.toggleFavorite(); };
  actions['toggle-queue'] = function () { st.queueOpen = !st.queueOpen; MR.shell.renderPlayerDock(); };
  actions['queue-play'] = function (el) { MR.player.playAt(Number(el.dataset.index)); };
  actions['queue-remove'] = function (el) { MR.player.removeFromQueue(Number(el.dataset.index)); };
  actions['queue-clear'] = function () { MR.player.clearQueue(); };

  actions['toggle-sidebar'] = function () {
    st.mobileSidebarOpen = !st.mobileSidebarOpen;
    st.mobileMembersOpen = false;
    updateDrawers();
  };
  actions['toggle-members'] = function () {
    if (isNarrow()) {
      st.mobileMembersOpen = !st.mobileMembersOpen;
      st.mobileSidebarOpen = false;
      updateDrawers();
    } else {
      st.membersOpen = !st.membersOpen;
      MR.shell.renderMembers();
      updateLayout();
    }
  };
  actions['close-drawers'] = function () { closeMobileDrawers(); };

  // =========================================================================
  // GLOBAL EVENT BINDINGS
  // =========================================================================
  function bindGlobal() {
    document.addEventListener('click', function (e) {
      const target = e.target;
      const actionEl = target && target.closest ? target.closest('[data-action]') : null;
      if (actionEl) {
        const act = actionEl.dataset.action;
        const fn = actions[act];
        if (fn) {
          if (actionEl.tagName === 'A') e.preventDefault();
          try {
            const out = fn(actionEl, e);
            if (out && typeof out.catch === 'function') {
              out.catch(function (err) {
                console.error('action error', act, err);
                U.toast(err && err.message ? err.message : 'خطایی رخ داد.', 'error');
              });
            }
          }
          catch (err) { console.error('action error', act, err); U.toast(err && err.message ? err.message : 'خطایی رخ داد.', 'error'); }
        }
      }
      if (st.queueOpen) {
        const insideQueue = target && target.closest ? (target.closest('[data-queue-pop]') || target.closest('[data-action="toggle-queue"]')) : null;
        if (!insideQueue) {
          st.queueOpen = false;
          MR.shell.renderPlayerDock();
        }
      }
    });

    document.addEventListener('input', function (e) {
      const t = e.target;
      if (!t || !t.matches) return;
      if (t.matches('[data-composer]')) { MR.chat.onComposerInput(t); return; }
      if (t.matches('[data-edit-input]')) { MR.chat.onEditInput(t); return; }
      if (t.matches('[data-pm-input]')) { MR.pm.onInput(t); return; }
      if (t.matches('[data-pm-edit]')) { MR.pm.onEditInput(t); return; }
      if (t.matches('[data-lib-search]')) { MR.library.onSearchInput(t); return; }
      if (t.matches('[data-pd-vol]')) {
        const v = Number(t.value) || 0;
        t.style.setProperty('--fill', v + '%');
        MR.player.setVolume(v / 100);
        return;
      }
      if (t.matches('[data-pd-seek]')) {
        st.seeking = true;
        const v = Number(t.value) || 0, max = Number(t.max) || 1;
        t.style.setProperty('--fill', Math.min(100, v / max * 100).toFixed(2) + '%');
        const cur = document.querySelector('[data-pd-cur]');
        if (cur) cur.textContent = U.fmtTime(v);
        return;
      }
    });

    document.addEventListener('change', function (e) {
      const t = e.target;
      if (!t || !t.matches) return;
      if (t.matches('[data-pd-seek]')) {
        st.seeking = false;
        MR.player.seek(Number(t.value) || 0);
        MR.shell.updateProgress();
        return;
      }
      if (t.matches('[data-pd-vol]')) {
        MR.player.setVolume((Number(t.value) || 0) / 100);
        return;
      }
      if (t.matches('[data-lib-sort]')) { MR.library.onSortChange(t); return; }
      if (t.id === 'chatFileInput') { MR.chat.handleFilePicked(t); return; }
      if (t.id === 'pmFileInput') { MR.pm.handleFilePicked(t); return; }
    });

    document.addEventListener('keydown', function (e) {
      const t = e.target;
      if (t && t.matches && t.matches('[data-composer]')) {
        if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
          e.preventDefault();
          if (st.mentionQuery != null && st.mentionOptions && st.mentionOptions.length) {
            const first = document.querySelector('.mention-opt');
            if (first) first.click();
          } else {
            MR.chat.sendCurrent();
          }
        } else if (e.key === 'Tab' && st.mentionQuery != null && st.mentionOptions && st.mentionOptions.length) {
          e.preventDefault();
          const first = document.querySelector('.mention-opt');
          if (first) first.click();
        } else if (e.key === 'Escape') {
          if (st.mentionQuery != null) {
            st.mentionQuery = null; st.mentionOptions = [];
            const pop = document.getElementById('mentionPop'); if (pop) pop.innerHTML = '';
          } else if (st.pendingAttachment) {
            if (actions['remove-attachment']) actions['remove-attachment']();
          } else if (st.replyTo) {
            if (actions['cancel-reply']) actions['cancel-reply']();
          }
        }
        return;
      }
      if (t && t.matches && t.matches('[data-edit-input]')) {
        MR.chat.onEditKeydown(e);
        return;
      }
      if (t && t.matches && t.matches('[data-pm-input]')) {
        MR.pm.onKeydown(e);
        return;
      }
      if (t && t.matches && t.matches('[data-pm-edit]')) {
        MR.pm.onEditKeydown(e);
        return;
      }
      if (e.key === 'Escape') {
        if (st.mobileSidebarOpen || st.mobileMembersOpen) closeMobileDrawers();
        return;
      }
      if (e.key === '/' && !(t && t.matches && t.matches('input, textarea, select')) && !document.querySelector('.modal-layer')) {
        if (st.view === 'group' && curChannel() && curChannel().type === 'text') {
          const inp = document.getElementById('composerInput');
          if (inp) { e.preventDefault(); inp.focus(); }
        }
      }
    });

    window.addEventListener('resize', U.debounce(function () {
      if (!isMobile() && st.mobileSidebarOpen) st.mobileSidebarOpen = false;
      if (!isNarrow() && st.mobileMembersOpen) st.mobileMembersOpen = false;
      updateDrawers();
      MR.shell.renderMembers();
      updateLayout();
    }, 150));
  }

  function bindAppEvents() {
    events.on('db:remote', handleDbRemote);
    events.on('reads:remote', function (m) {
      const uid = db.currentUserId();
      if (uid && (!m || !m.userId || m.userId === uid)) scheduleSidebarSoon();
    });
    events.on('favs:remote', function (m) {
      const uid = db.currentUserId();
      if (!uid) return;
      if (!m || !m.userId || m.userId === uid) {
        if (st.view === 'group' && st.channelKey === 'library') MR.library.refreshList();
      }
    });
    events.on('typing', function (m) { MR.chat.onTyping(m); });
    events.on('presence', onPresence);
    events.on('live:changed', function () {
      scheduleSidebarSoon();
      MR.shell.refreshLiveIndicators();
      if (st.view === 'group' && curChannel() && curChannel().type === 'stage') MR.stage.refreshIfNeeded();
      if (st.view === 'home') MR.shell.renderHome();
    });
    events.on('live:reaction', function (payload) { MR.stage.showFloatingReaction(payload); });
    events.on('player:change', function () {
      MR.shell.renderPlayerDock();
      MR.shell.updateProgress();
      MR.shell.updateVolumeUI();
      if (st.view === 'group') {
        if (st.channelKey === 'library') MR.library.refreshList();
        else if (isPlaylistKey(st.channelKey)) MR.playlists.refreshList();
        else if (curChannel() && curChannel().type === 'stage') MR.stage.renderPanelIfVisible();
      }
    });
    events.on('player:progress', function (data) { MR.shell.updateProgress(data); });
    events.on('player:volume', function () { MR.shell.updateVolumeUI(); });

    // قطع/وصل شدن ارتباط با سرور (مثلاً وقتی سرویس رایگان می‌خوابد یا ری‌استارت می‌شود)
    let wasDisconnected = false;
    events.on('conn:state', function (online) {
      if (!db.currentUserId()) return;
      if (!online) {
        if (!wasDisconnected) {
          wasDisconnected = true;
          U.toast('ارتباط با سرور قطع شد؛ در حال تلاش دوباره…', 'info');
        }
        return;
      }
      if (wasDisconnected) {
        wasDisconnected = false;
        U.toast('ارتباط با سرور دوباره برقرار شد.', 'success');
        MR.app.refreshAll();
      }
    });

    // نشست کاربر بعد از ری‌استارت سرور باطل شده است
    events.on('session:expired', function () {
      if (!db.currentUserId()) return;
      db.setSession(null);
      st.view = 'home'; st.groupId = null; st.channelKey = null; st.dmId = null;
      st.replyTo = null; st.editingId = null; st.editDraft = ''; st.pendingAttachment = null;
      st.pmQuery = ''; st.pmDraft = ''; st.pmReplyTo = null; st.pmEditingId = null; st.pmEditDraft = ''; st.pmAttachment = null;
      st.drafts = {}; st.typingUsers = {}; st.queueOpen = false; st.mentionQuery = null; st.mentionOptions = [];
      st.mobileSidebarOpen = false; st.mobileMembersOpen = false;
      app._presenceSig = '';
      showAuth();
      authTab('login');
      const le = document.getElementById('loginError');
      if (le) le.textContent = 'نشست تو منقضی شد؛ دوباره وارد حساب شو.';
      U.toast('نشستت منقضی شد؛ دوباره وارد حساب شو.', 'info');
    });

    let bgTicks = 0;
    setInterval(function () {
      if (!db.currentUserId()) return;
      bgTicks++;
      if (MR.gaming && MR.gaming.on && (bgTicks % 4) !== 0) return;
      MR.chat.renderTyping();
      MR.shell.refreshLiveIndicators();
    }, 1500);
  }

  // =========================================================================
  // APP OBJECT + BOOT
  // =========================================================================
  const app = (MR.app = {
    state: st,
    isMobile: isMobile,
    isNarrow: isNarrow,
    navigate: navigate,
    goHome: goHome,
    goDidar: goDidar,
    goDms: goDms,
    openDm: openDm,
    startDmWithUser: startDmWithUser,
    refreshAll: refreshAll,
    refreshChrome: refreshChrome,
    refreshView: refreshView,
    refreshSidebarSoon: scheduleSidebarSoon,
    closeMobileDrawers: closeMobileDrawers,
    updateDrawers: updateDrawers,
    markReadCurrent: markReadCurrent,
    logout: logout,
    afterLogin: afterLogin,
    _presenceSig: ''
  });

  async function boot() {
    initAuthUI();
    bindGlobal();
    bindAppEvents();
    const params = U.parseQuery();
    if (params.invite) st.pendingInvite = params.invite;
    const le = document.getElementById('loginError');
    // صفحهٔ لودینگ سه‌بعدی قبل از صفحهٔ ورود (دکمه از ثانیهٔ ۲، رفتن خودکار در ثانیهٔ ۱۰)
    const splashPromise = MR.intro ? MR.intro.start() : Promise.resolve();
    // روی میزبان‌های رایگان، سرور بعد از مدتی بی‌کاری می‌خوابد و اولین باز کردن چند لحظه طول می‌کشد؛
    // تا وصل شدن دوباره اتوماتیک تلاش می‌کنیم.
    let initErr = null;
    for (let i = 0; i < 15; i++) {
      try {
        if (i > 0 && le) le.textContent = 'در حال اتصال به سرور… ممکن است سرور در حال بیدار شدن باشد.';
        await db.init();
        initErr = null;
        break;
      } catch (ex) {
        initErr = ex;
        const status = ex && ex.status;
        if (status && status !== 0 && status < 500) break; // خطای منطقی؛ تکرار فایده‌ای ندارد
        await new Promise(function (r) { setTimeout(r, 2500); });
      }
    }
    if (initErr) {
      await splashPromise;
      if (le) le.textContent = initErr.message || 'بارگذاری اطلاعات ممکن نشد.';
      showAuth();
      return;
    }
    if (le) le.textContent = '';
    const u = db.currentUser();
    if (u) {
      if (MR.intro) MR.intro.hideNow();
      await splashPromise;
      afterLogin(u, { restore: true });
    } else {
      await splashPromise;
      showAuth();
      if (MR.intro) MR.intro.startTour();
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
