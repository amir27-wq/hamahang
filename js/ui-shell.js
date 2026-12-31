(function () {
  const MR = (window.MR = window.MR || {});
  const U = MR.util, db = MR.db, events = MR.events;
  const actions = (MR.actions = MR.actions || {});
  const icon = MR.icon;

  function appState() { return MR.app.state; }
  function currentUser() { return db.currentUser(); }

  function headerHTML(opts) {
    opts = opts || {};
    return (
      '<div class="main-head">' +
        '<button type="button" class="icon-btn mobile-only" data-action="toggle-sidebar" aria-label="فهرست کانال‌ها">' + icon('menu', 21) + '</button>' +
        '<div class="head-title">' +
          (opts.icon ? '<span class="head-ico">' + icon(opts.icon, 21) + '</span>' : '') +
          '<h2>' + U.esc(opts.title || '') + '</h2>' +
          (opts.topic ? '<span class="head-topic">' + U.esc(opts.topic) + '</span>' : '') +
        '</div>' +
        '<div class="head-actions">' + (opts.actions || '') + '</div>' +
      '</div>'
    );
  }

  // =========================================================================
  // RAIL
  // =========================================================================
  function renderRail() {
    const el = document.getElementById('rail');
    if (!el) return;
    const uid = db.currentUserId();
    if (!uid) { el.innerHTML = ''; return; }
    const st = appState();
    const user = currentUser();
    const groups = db.userGroups(uid);
    let html = '';
    html += '<button type="button" class="rail-btn rail-home ' + (st.view === 'home' ? 'active' : '') + '" data-action="go-home" data-tip="خانه و کاوش" aria-label="خانه">' + icon('home', 22) + '</button>';
    html += '<button type="button" class="rail-btn rail-didar ' + (st.view === 'didar' ? 'active' : '') + '" data-action="go-didar" data-tip="دیدار — تماس تصویری و اشتراک صفحه" aria-label="دیدار">' + icon('video', 22) + ((MR.meet && MR.meet.isInRoom && MR.meet.isInRoom()) ? '<span class="rail-live-dot"></span>' : '') + '</button>';
    const dmUnread = db.dmUnreadTotal();
    html += '<button type="button" class="rail-btn rail-dm ' + (st.view === 'dm' ? 'active' : '') + '" data-action="go-dms" data-tip="پیام‌های مستقیم" aria-label="پیام‌های مستقیم">' + icon('chat', 22) + (dmUnread ? '<span class="rail-badge">' + (dmUnread > 9 ? '9+' : dmUnread) + '</span>' : '') + '</button>';
    html += '<div class="rail-sep"></div>';
    groups.forEach(function (g) {
      const active = st.view === 'group' && st.groupId === g.id;
      const un = db.getGroupUnread(uid, g, user);
      const badge = un.mentions > 0 ? '<span class="rail-badge">' + (un.mentions > 9 ? '9+' : un.mentions) + '</span>' : (un.count > 0 ? '<span class="rail-dot"></span>' : '');
      html += '<button type="button" class="rail-btn rail-group ' + (active ? 'active' : '') + '" style="--grp-bg:' + U.safeColor(g.color) + '" data-action="select-group" data-group-id="' + g.id + '" data-tip="' + U.esc(g.name) + '" aria-label="' + U.esc(g.name) + '">' +
        '<span>' + U.esc(g.icon || '🎵') + '</span>' + badge + '</button>';
    });
    html += '<button type="button" class="rail-btn rail-add" data-action="open-create-group" data-tip="ساخت گروه جدید موسیقی" aria-label="ساخت گروه جدید موسیقی">' + icon('plus', 22) + '</button>';
    el.innerHTML = html;
  }

  // =========================================================================
  // SIDEBAR
  // =========================================================================
  function unreadBadge(un) {
    if (!un || !un.count) return '';
    if (un.mentions > 0) return '<span class="channel-badge" title="' + un.mentions + ' منشن">' + (un.mentions > 9 ? '9+' : un.mentions) + '</span>';
    return '<span class="channel-badge soft">' + (un.count > 9 ? '9+' : un.count) + '</span>';
  }

  function userFootHTML() {
    const u = currentUser();
    if (!u) return '';
    const pst = MR.presence.statusOf(u.id);
    const muted = MR.player.getState().muted;
    return (
      '<div class="sidebar-foot">' +
        '<button type="button" class="user-chip" data-action="open-profile" title="پروفایل من">' +
          U.avatarHTML(u, 'sm', { status: pst }) +
          '<span class="u-meta"><span class="u-name">' + U.esc(u.displayName) + '</span><span class="u-tag">@' + U.esc(u.username) + '</span></span>' +
        '</button>' +
        '<button type="button" class="icon-btn ' + (muted ? 'active' : '') + '" data-action="toggle-mute" data-side-mute title="' + (muted ? 'باصدا کن' : 'بی‌صدا کن') + '">' + icon(muted ? 'volumeX' : 'headphones', 19) + '</button>' +
        '<button type="button" class="icon-btn ' + ((MR.notify && MR.notify.on()) ? 'active' : '') + '" data-notify-btn data-action="toggle-notify" title="' + ((MR.notify && MR.notify.on()) ? 'اعلان‌ها روشن است — برای خاموش کردن بزن' : 'روشن کردن اعلان پیام‌ها و منشن‌ها') + '">' + icon('bell', 19) + '</button>' +
        '<button type="button" class="icon-btn ' + (MR.gaming && MR.gaming.on ? 'gaming-on' : '') + '" data-action="toggle-gaming" title="' + (MR.gaming && MR.gaming.on ? 'خاموش کردن حالت گیمینگ' : 'حالت گیمینگ — کم‌مصرف برای بازی آنلاین') + '">' + icon('gamepad', 19) + '</button>' +
        '<button type="button" class="icon-btn" data-action="open-profile" title="تنظیمات حساب">' + icon('settings', 19) + '</button>' +
        '<button type="button" class="icon-btn danger" data-action="logout" title="خروج از حساب">' + icon('logout', 19) + '</button>' +
      '</div>'
    );
  }

  function dmSectionHTML(opts) {
    opts = opts || {};
    const uid = db.currentUserId();
    const dms = db.getDms();
    const st = appState();
    const list = opts.limit ? dms.slice(0, opts.limit) : dms;
    let html = '<div class="side-section"><div class="side-label"><span>پیام‌های مستقیم</span>' +
      '<button type="button" class="icon-btn" data-action="go-dms" title="پیام مستقیم جدید">' + icon('plus', 15) + '</button></div>';
    if (list.length) {
      list.forEach(function (d) {
        const other = db.getUser(d.otherId) || { id: d.otherId, displayName: 'کاربر', username: '', color: '#5865F2' };
        const active = st.view === 'dm' && st.dmId === d.id;
        const lm = d.lastMessage;
        const preview = lm ? ((lm.authorId === uid ? 'تو: ' : '') + (lm.content || (lm.attachment ? 'تصویر' : ''))) : 'شروع گفتگو…';
        html += '<button type="button" class="channel dm-row ' + (active ? 'selected' : '') + '" data-action="open-dm" data-dm-id="' + U.esc(d.id) + '">' +
          U.avatarHTML(other, 'xs', { status: MR.presence.statusOf(other.id) }) +
          '<span class="dm-row-text"><span class="ch-name">' + U.esc(other.displayName) + '</span>' +
          '<span class="dm-preview">' + U.esc(U.excerpt(preview, 34)) + '</span></span>' +
          ((d.unread || 0) > 0 ? '<span class="channel-badge">' + (d.unread > 9 ? '9+' : d.unread) + '</span>' : '') +
          '</button>';
      });
    } else {
      html += '<div class="side-empty">هنوز گفتگوی مستقیمی نداری. با + یک نفر رو پیدا کن و پیام بده.</div>';
    }
    html += '</div>';
    return html;
  }

  function renderSidebar() {
    const el = document.getElementById('sidebar');
    if (!el) return;
    const uid = db.currentUserId();
    if (!uid) { el.innerHTML = ''; return; }
    const st = appState();
    const user = currentUser();
    const g = st.view === 'group' ? db.getGroup(st.groupId) : null;
    const mine = db.userGroups(uid);

    if (!g || !g.members[uid]) {
      let html = '';
      html += '<div class="sidebar-head" data-action="go-home" role="button" tabindex="0">' +
        '<span class="sh-main"><h2>هم‌آهنگ</h2><span class="sh-sub">' + icon('music', 11) + ' فضای موسیقی گروهی</span></span>' +
        icon('headphones', 20) + '</div>';
      html += '<div class="sidebar-scroll">';
      html += '<div class="side-section"><div class="side-label">میان‌برها</div>' +
        '<button type="button" class="channel ' + (st.view === 'home' ? 'selected' : '') + '" data-action="go-home">' + icon('compass', 18, 'ch-ico') + '<span class="ch-name">کاوش گروه‌ها</span></button>' +
        '<button type="button" class="channel ' + (st.view === 'didar' ? 'selected' : '') + '" data-action="go-didar">' + icon('video', 18, 'ch-ico') + '<span class="ch-name">دیدار — تماس تصویری</span></button>' +
        '<button type="button" class="channel" data-action="open-create-group">' + icon('plus', 18, 'ch-ico') + '<span class="ch-name">ساخت گروه جدید موسیقی</span></button>' +
        '<button type="button" class="channel" data-action="open-join-code">' + icon('invite', 18, 'ch-ico') + '<span class="ch-name">ورود با کد دعوت</span></button>' +
        '<button type="button" class="channel" data-action="open-tour">' + icon('info', 18, 'ch-ico') + '<span class="ch-name">راهنمای سایت</span></button>' +
        '</div>';
      html += '<div class="side-section"><div class="side-label"><span>گروه‌های من</span><span>' + mine.length + '</span></div>';
      if (mine.length) {
        mine.forEach(function (gr) {
          const un = db.getGroupUnread(uid, gr, user);
          html += '<button type="button" class="channel" data-action="select-group" data-group-id="' + gr.id + '">' +
            '<span class="group-icon group-icon-sm" style="--grp-bg:' + U.safeColor(gr.color) + '">' + U.esc(gr.icon || '🎵') + '</span>' +
            '<span class="ch-name">' + U.esc(gr.name) + '</span>' + unreadBadge(un) + '</button>';
        });
      } else {
        html += '<div class="side-empty">هنوز عضو هیچ گروهی نیستی. یک گروه بساز یا با کد دعوت وارد شو.</div>';
      }
      html += '</div>';
      html += dmSectionHTML({});
      html += '</div>' + userFootHTML();
      el.innerHTML = html;
      return;
    }

    const isAdmin = db.isAdmin(g, uid);
    const lives = db.activeLives();
    const playerSt = MR.player.getState();
    const conn = playerSt.connection;
    const channels = Object.keys(g.channels).map(function (id) { return g.channels[id]; });
    const textChannels = channels.filter(function (c) { return c.type === 'text'; });
    const stageChannels = channels.filter(function (c) { return c.type === 'stage'; });
    const trackCount = db.getTracks(g.id).length;

    let html = '';
    html += '<button type="button" class="sidebar-head" data-action="open-group-menu" title="منوی گروه">' +
      '<span class="sh-main"><h2>' + U.esc(g.name) + '</h2><span class="sh-sub">' + icon(g.visibility === 'private' ? 'lock' : 'globe', 11) + (g.visibility === 'private' ? 'گروه خصوصی' : 'گروه عمومی') + '</span></span>' +
      icon('chevronDown', 18) + '</button>';

    html += '<div class="sidebar-scroll">';
    // text channels
    html += '<div class="side-section"><div class="side-label"><span>کانال‌های متنی</span>' +
      (isAdmin ? '<button type="button" class="icon-btn" data-action="open-create-channel" data-type="text" title="کانال متنی جدید">' + icon('plus', 15) + '</button>' : '') + '</div>';
    if (textChannels.length) {
      textChannels.forEach(function (c) {
        const un = db.getUnread(uid, c.id, user);
        html += '<button type="button" class="channel ' + (st.channelKey === c.id ? 'selected' : '') + '" data-action="select-channel" data-channel-key="' + c.id + '">' +
          icon('hash', 18, 'ch-ico') + '<span class="ch-name">' + U.esc(c.name) + '</span>' + unreadBadge(un) + '</button>';
      });
    } else {
      html += '<div class="side-empty">کانال متنی نداری.</div>';
    }
    html += '</div>';

    // stage channels
    html += '<div class="side-section"><div class="side-label"><span>استیج زنده</span>' +
      (isAdmin ? '<button type="button" class="icon-btn" data-action="open-create-channel" data-type="stage" title="استیج جدید">' + icon('plus', 15) + '</button>' : '') + '</div>';
    if (stageChannels.length) {
      stageChannels.forEach(function (c) {
        const live = lives[c.id];
        const connected = conn && conn.channelId === c.id;
        html += '<button type="button" class="channel ' + (st.channelKey === c.id ? 'selected' : '') + ' ' + (connected ? 'connected' : '') + '" data-action="select-channel" data-channel-key="' + c.id + '" data-stage-id="' + c.id + '">' +
          icon('radio', 18, 'ch-ico') + '<span class="ch-name">' + U.esc(c.name) + '</span>' +
          '<span class="live-slot">' + (live ? '<span class="live-pill"><span class="ld"></span>LIVE</span>' : '') + '</span>' +
          (connected && !live ? '<span title="متصل به استیج" style="color:var(--green-bright);display:inline-flex">' + icon('headphones', 14) + '</span>' : '') +
          '</button>';
      });
    } else {
      html += '<div class="side-empty">این گروه استیج زنده ندارد.</div>';
    }
    html += '</div>';

    // music library
    html += '<div class="side-section"><div class="side-label"><span>موسیقی گروه</span></div>' +
      '<button type="button" class="channel ' + (st.channelKey === 'library' ? 'selected' : '') + '" data-action="select-channel" data-channel-key="library">' +
      icon('music', 18, 'ch-ico') + '<span class="ch-name">کتابخانه آهنگ‌ها</span>' +
      (trackCount ? '<span class="channel-badge soft">' + trackCount + '</span>' : '') + '</button></div>';

    // playlists
    const playlists = db.getPlaylists(g.id);
    html += '<div class="side-section"><div class="side-label"><span>پلی‌لیست‌ها</span>' +
      '<button type="button" class="icon-btn" data-action="open-create-playlist" title="پلی‌لیست جدید">' + icon('plus', 15) + '</button></div>';
    if (playlists.length) {
      playlists.forEach(function (pl) {
        html += '<button type="button" class="channel ' + (st.channelKey === 'playlist:' + pl.id ? 'selected' : '') + '" data-action="select-channel" data-channel-key="playlist:' + pl.id + '" data-playlist-id="' + pl.id + '">' +
          '<span class="ch-ico" style="display:inline-flex;align-items:center;justify-content:center;font-size:14px">' + U.esc(pl.emoji || '🎵') + '</span>' +
          '<span class="ch-name">' + U.esc(pl.name) + '</span>' +
          (pl.trackIds && pl.trackIds.length ? '<span class="channel-badge soft">' + pl.trackIds.length + '</span>' : '') + '</button>';
      });
    } else {
      html += '<div class="side-empty">هنوز پلی‌لیستی ساخته نشده. با + یکی بساز.</div>';
    }
    html += '</div>';

    html += dmSectionHTML({ limit: 12 });

    html += '</div>' + userFootHTML();
    el.innerHTML = html;
  }

  // =========================================================================
  // MEMBERS
  // =========================================================================
  function renderMembers() {
    const el = document.getElementById('members');
    if (!el) return;
    const uid = db.currentUserId();
    const st = appState();
    const appEl = document.getElementById('app');
    const g = uid && st.view === 'group' ? db.getGroup(st.groupId) : null;
    if (!uid || !g || !g.members[uid]) {
      el.innerHTML = '';
      if (appEl) appEl.classList.add('members-hidden');
      return;
    }
    if (appEl) appEl.classList.toggle('members-hidden', !st.membersOpen);

    const members = db.getMembers(g);
    const owner = members.filter(function (m) { return m.role === 'owner'; });
    const admins = members.filter(function (m) { return m.role === 'admin'; });
    const rest = members.filter(function (m) { return m.role === 'member'; });
    const onlineRest = rest.filter(function (m) { return MR.presence.isOnline(m.user.id); });
    const offlineRest = rest.filter(function (m) { return !MR.presence.isOnline(m.user.id); });
    const lives = db.activeLives();
    const stageIds = Object.keys(g.channels).filter(function (cid) { return g.channels[cid].type === 'stage'; });

    function rowHTML(m) {
      const u = m.user;
      const status = MR.presence.statusOf(u.id);
      const online = status !== 'offline';
      let sub = online ? ({ online: 'آنلاین', idle: 'غیرفعال', dnd: 'مزاحم نشوید' }[status] || 'آنلاین') : 'آفلاین';
      // in a live stage?
      let inStage = false;
      stageIds.forEach(function (sid) {
        if (!inStage && MR.presence.stageUsers(sid).some(function (x) { return x.id === u.id; })) inStage = true;
      });
      if (inStage && online) sub = 'در استیج زنده';
      const roleIco = m.role === 'owner' ? '<span class="role-ico owner" title="مالک گروه">' + icon('crown', 13) + '</span>' :
        (m.role === 'admin' ? '<span class="role-ico admin" title="مدیر گروه">' + icon('shield', 13) + '</span>' : '');
      return '<button type="button" class="member-row ' + (online ? '' : 'offline') + '" data-action="open-user" data-user-id="' + u.id + '">' +
        U.avatarHTML(u, 'md', { status: status }) +
        '<span class="member-info"><span class="member-name">' + U.esc(u.displayName) + (u.id === uid ? ' <small style="color:var(--faint);font-weight:400">(شما)</small>' : '') + roleIco + '</span>' +
        '<span class="member-sub">' + sub + '</span></span></button>';
    }

    let html = '';
    if (owner.length) {
      html += '<div class="member-group-title">' + icon('crown', 12) + ' مالک — ' + owner.length + '</div>' + owner.map(rowHTML).join('');
    }
    if (admins.length) {
      html += '<div class="member-group-title">' + icon('shield', 12) + ' مدیران — ' + admins.length + '</div>' + admins.map(rowHTML).join('');
    }
    if (onlineRest.length) {
      html += '<div class="member-group-title">' + icon('users', 12) + ' آنلاین — ' + onlineRest.length + '</div>' + onlineRest.map(rowHTML).join('');
    }
    if (offlineRest.length) {
      html += '<div class="member-group-title">' + icon('clock', 12) + ' آفلاین — ' + offlineRest.length + '</div>' + offlineRest.map(rowHTML).join('');
    }
    el.innerHTML = html;
  }

  // =========================================================================
  // HOME
  // =========================================================================
  function groupCardHTML(g, joined, uid) {
    const role = db.roleOf(g, uid);
    const lives = db.activeLives();
    const hasLive = Object.keys(g.channels || {}).some(function (cid) { return g.channels[cid].type === 'stage' && lives[cid]; });
    const tracks = db.getTracks(g.id).length;
    const roleChip = role === 'owner' ? '<span class="chip role-owner">' + icon('crown', 11) + ' مالک</span>' :
      (role === 'admin' ? '<span class="chip role-admin">' + icon('shield', 11) + ' مدیر</span>' : '');
    return '<article class="group-card" style="--gc:' + U.safeColor(g.color) + '">' +
      '<div class="gc-top">' + U.groupIconHTML(g, 'md') +
        '<div class="gc-title"><div class="gc-name">' + U.esc(g.name) + '</div>' +
        '<div class="gc-sub">' + (g.visibility === 'private' ? icon('lock', 11) + ' خصوصی' : icon('globe', 11) + ' عمومی') + ' • ' + db.memberCount(g) + ' عضو</div></div>' +
      '</div>' +
      '<div class="gc-desc">' + U.esc(g.description || 'هنوز توضیحی برای این گروه نوشته نشده.') + '</div>' +
      '<div class="gc-meta">' + roleChip +
        (hasLive ? '<span class="chip live"><span class="ld" style="width:5px;height:5px;border-radius:50%;background:#ff7b7b"></span> استیج زنده</span>' : '') +
        '<span class="chip">' + icon('music', 11) + ' ' + tracks + ' آهنگ</span>' +
      '</div>' +
      '<div class="gc-actions">' +
        (joined
          ? '<button type="button" class="btn btn-primary btn-sm" data-action="select-group" data-group-id="' + g.id + '">باز کردن گروه</button>' +
            (db.isAdmin(g, uid) ? '<button type="button" class="btn btn-ghost btn-sm" data-action="open-invite" data-group-id="' + g.id + '">' + icon('invite', 15) + ' دعوت</button>' : '')
          : '<button type="button" class="btn btn-soft btn-sm" data-action="join-group" data-group-id="' + g.id + '">' + icon('plus', 15) + ' عضویت در گروه</button>') +
      '</div></article>';
  }

  function renderHome() {
    const main = document.getElementById('main');
    if (!main) return;
    const uid = db.currentUserId();
    const u = currentUser();
    if (!uid || !u) return;
    const mine = db.userGroups(uid);
    const pub = db.publicGroups(uid);
    let body = '';
    body += '<div class="home-scroll">';
    body += '<section class="home-hero">' +
      '<span class="eyebrow">' + icon('sparkles', 14) + ' فضای موسیقی گروهی هم‌آهنگ</span>' +
      '<h1>گروهت رو بساز، استیج زنده راه بنداز،<br>همه با هم گوش بدید.</h1>' +
      '<p>هر گروه یک کتابخانه آهنگ مشترک با پلیر کامل، چت زنده و یک استیج پخش هم‌زمان داره. گروه می‌تونه عمومی باشه یا خصوصی و فقط با کد دعوت باز بشه.</p>' +
      '<div class="hero-actions">' +
        '<button type="button" class="btn btn-primary btn-lg" data-action="open-create-group">' + icon('plus', 19) + ' ساخت گروه جدید موسیقی</button>' +
        '<button type="button" class="btn btn-ghost btn-lg" data-action="open-join-code">' + icon('invite', 18) + ' ورود با کد دعوت</button>' +
      '</div></section>';

    body += '<section class="home-section"><div class="section-head"><h3>' + icon('headphones', 19) + ' گروه‌های من <span class="count-pill">' + mine.length + '</span></h3></div>';
    if (mine.length) {
      body += '<div class="group-grid">' + mine.map(function (g) { return groupCardHTML(g, true, uid); }).join('') + '</div>';
    } else {
      body += '<div class="empty-panel"><div class="big">🎧</div>هنوز عضو هیچ گروهی نیستی.<br>یک گروه جدید بساز یا از بخش پایین به یک گروه عمومی بپیوند.</div>';
    }
    body += '</section>';

    body += '<section class="home-section"><div class="section-head"><h3>' + icon('compass', 19) + ' گروه‌های عمومی <span class="count-pill">' + pub.length + '</span></h3><span class="sec-sub">گروه‌های عمومی رو می‌تونی بدون کد دعوت باز کنی</span></div>';
    if (pub.length) {
      body += '<div class="group-grid">' + pub.map(function (g) { return groupCardHTML(g, false, uid); }).join('') + '</div>';
    } else {
      body += '<div class="empty-panel">همه گروه‌های عمومی رو عضوی! گروه خودت رو عمومی بساز تا بقیه پیداش کنن.</div>';
    }
    body += '</section>';

    body += '<section class="home-section"><div class="section-head"><h3>' + icon('sparkles', 19) + ' چطور کار می‌کنه؟</h3></div>' +
      '<div class="steps-grid">' +
        '<div class="step-card"><div class="step-num">۱</div><strong>گروه بساز یا وارد شو</strong><p>گروه عمومی برای همه قابل کشف است؛ گروه خصوصی فقط با کد یا لینک دعوت باز می‌شود.</p></div>' +
        '<div class="step-card"><div class="step-num">۲</div><strong>آهنگ‌ها رو جمع کن</strong><p>اعضا آهنگ اضافه می‌کنند، نام و هنرمند و کاور رو ویرایش می‌کنند و با پلیر کامل گوش می‌دهند.</p></div>' +
        '<div class="step-card"><div class="step-num">۳</div><strong>استیج زنده رو روشن کن</strong><p>وارد استیج شو، یک آهنگ رو پخش کن؛ بقیه اعضا هم‌زمان و هماهنگ با تو می‌شنون.</p></div>' +
      '</div></section>';
    body += '</div>';

    main.innerHTML = headerHTML({ icon: 'compass', title: 'کاوش و گروه‌ها' }) + body;
  }

  // =========================================================================
  // PLAYER DOCK
  // =========================================================================
  function repeatTitle(r) {
    return r === 'off' ? 'تکرار: خاموش' : (r === 'all' ? 'تکرار: همه آهنگ‌ها' : 'تکرار: همین آهنگ');
  }

  function buildQueuePanel(st) {
    const s = appState();
    const mode = st.mode;
    const items = st.queue || [];
    const canClear = mode === 'solo' && items.length > 1;
    let html = '<div class="queue-pop" data-queue-pop>' +
      '<div class="queue-head"><span>صف پخش <small>(' + items.length + ')</small></span>' +
      (canClear ? '<button type="button" class="btn btn-xs btn-ghost" data-action="queue-clear">پاکسازی صف</button>' : '') +
      '</div><div class="queue-list">';
    if (!items.length) {
      html += '<div class="queue-empty">صف پخش خالیه.<br>از کتابخانه آهنگ‌ها به صف اضافه کن.</div>';
    } else {
      items.forEach(function (it, i) {
        const t = it.track;
        const isCur = i === st.index;
        const inner = U.trackArt(t) +
          '<span class="q-meta"><span class="q-title">' + U.esc(t.title) + (isCur ? ' <small style="color:#c9cdfb;font-weight:600">• در حال پخش</small>' : '') + '</span>' +
          '<span class="q-sub">' + U.esc(t.artist) + ' • ' + U.fmtDuration(t.duration) + '</span></span>';
        if (mode === 'solo') {
          html += '<div class="queue-row">' +
            '<button type="button" class="queue-item ' + (isCur ? 'current' : '') + '" data-action="queue-play" data-index="' + i + '">' + inner + '</button>' +
            (!isCur ? '<button type="button" class="icon-btn" data-action="queue-remove" data-index="' + i + '" title="حذف از صف">' + icon('x', 15) + '</button>' : '') +
            '</div>';
        } else {
          html += '<div class="queue-item ' + (isCur ? 'current' : '') + '">' + inner + '</div>';
        }
      });
    }
    html += '</div>';
    let note = 'برای پخش هر آهنگ روی اون کلیک کن.';
    if (mode === 'live') note = st.isHost ? 'تو میزبان این اجرا هستی؛ ترتیب پخش رو با دکمه‌های قبلی/بعدی عوض کن.' : 'در پخش زنده، صف آهنگ‌ها توسط میزبان تعیین می‌شود.';
    html += '<div class="queue-note">' + note + '</div></div>';
    return html;
  }

  function renderPlayerDock() {
    const el = document.getElementById('playerDock');
    if (!el) return;
    const uid = db.currentUserId();
    if (!uid) { el.innerHTML = ''; el.classList.add('empty'); return; }
    const st = MR.player.getState();
    if (st.mode === 'idle') {
      el.innerHTML = '';
      el.classList.add('empty');
      return;
    }
    el.classList.remove('empty');
    const s = appState();
    const mode = st.mode;
    const cur = st.current;
    const isHost = st.isHost;
    const isListener = mode === 'live' && st.role === 'listener';
    const needs = !!st.needsGesture;
    const dur = st.duration || 0;
    const time = st.currentTime || 0;
    const pct = dur > 0 ? Math.min(100, Math.max(0, time / dur * 100)) : 0;
    const canSeek = st.canSeek && dur > 0;
    const canNP = st.canNextPrev && !st.loading;

    let cover, title, sub, chip = '';
    if (cur) {
      cover = U.trackArt(cur.track, 'pd-cover');
      title = U.esc(cur.track.title);
      if (mode === 'live') {
        sub = U.esc(cur.track.artist) + ' • ' + (isHost ? 'پخش زنده شما' : 'میزبان: ' + U.esc(st.hostName || '—'));
        chip = isHost ? '<span class="pd-live-chip">میزبان</span>' : '<span class="pd-live-chip">LIVE</span>';
      } else {
        sub = U.esc(cur.track.artist);
      }
    } else {
      cover = '<span class="track-art pd-cover" style="background:linear-gradient(135deg,#4e5058,#2b2d31)">' + icon('radio', 22) + '</span>';
      title = 'در استیج هستی';
      sub = 'منتظر شروع اجرای زنده…';
      chip = '<span class="pd-live-chip stage">استیج</span>';
    }

    // play button
    let playIcon, playAction = 'player-toggle', playDisabled = false, playExtra = '';
    if (mode === 'stage') {
      playIcon = icon('play', 19); playDisabled = true;
    } else if (isListener) {
      if (needs) { playIcon = icon('play', 19); playAction = 'player-retry'; playExtra = ' needs'; }
      else { playIcon = icon(st.playing ? 'pause' : 'play', 19); playDisabled = true; }
    } else if (st.syncing) {
      playIcon = icon('disc', 20, 'spin'); playDisabled = false;
    } else {
      if (st.loading) { playIcon = icon('disc', 20, 'spin'); playDisabled = true; }
      else playIcon = icon(st.playing ? 'pause' : 'play', 19);
    }
    let playTitle = needs ? 'برای شنیدن بزن' : (mode === 'stage' ? 'اجرای زنده‌ای در جریان نیست' : (isListener ? 'کنترل پخش دست میزبان است' : 'پخش / توقف'));
    if (st.syncing && !isListener) playTitle = 'شروع همگام؛ برای شروع فوری همین حالا بزن';

    let html = '';
    html += '<div class="pd-info">' + cover +
      '<div class="pd-text"><div class="pd-title-row"><span class="pd-title">' + title + '</span>' + chip + '</div>' +
      '<div class="pd-artist">' + sub + '</div></div></div>';

    html += '<div class="pd-center"><div class="pd-buttons">';
    html += '<button type="button" class="pd-btn optional ' + (st.shuffle ? 'active' : '') + '" data-action="player-shuffle" title="پخش تصادفی" ' + (st.canShuffleRepeat ? '' : 'disabled') + '>' + icon('shuffle', 17) + '</button>';
    html += '<button type="button" class="pd-btn" data-action="player-prev" title="آهنگ قبلی" ' + (canNP ? '' : 'disabled') + '>' + icon('prev', 18) + '</button>';
    html += '<button type="button" class="pd-btn pd-play' + playExtra + '" data-action="' + playAction + '" title="' + playTitle + '" ' + (playDisabled ? 'disabled' : '') + '>' + playIcon + '</button>';
    html += '<button type="button" class="pd-btn" data-action="player-next" title="آهنگ بعدی" ' + (canNP ? '' : 'disabled') + '>' + icon('next', 18) + '</button>';
    html += '<button type="button" class="pd-btn optional ' + (st.repeat !== 'off' ? 'active' : '') + '" data-action="player-repeat" title="' + repeatTitle(st.repeat) + '" ' + (st.canShuffleRepeat ? '' : 'disabled') + '>' + icon('repeat', 17) + (st.repeat === 'one' ? '<span class="rep-one">1</span>' : '') + '</button>';
    html += '<button type="button" class="pd-btn pd-rate optional" data-action="player-rate" title="سرعت پخش" ' + (st.canShuffleRepeat ? '' : 'disabled') + '>' + U.esc(String(st.rate)) + '×</button>';
    html += '</div>';

    html += '<div class="pd-progress-row">' +
      '<span class="pd-time" data-pd-cur>' + U.fmtTime(time) + '</span>' +
      '<input type="range" class="range pd-seek" data-pd-seek min="0" max="' + Math.max(1, Math.floor(dur)) + '" step="1" value="' + Math.min(Math.floor(time), Math.max(1, Math.floor(dur))) + '" style="--fill:' + pct.toFixed(2) + '%" ' + (canSeek ? '' : 'disabled') + ' aria-label="زمان پخش">' +
      '<span class="pd-time" data-pd-dur>' + (dur > 0 ? U.fmtTime(dur) : '--:--') + '</span>' +
      '</div></div>';

    html += '<div class="pd-extra">';
    if (mode === 'live' && isHost) {
      html += '<button type="button" class="pd-btn" data-action="end-live" title="پایان اجرای زنده">' + icon('leave', 18) + '</button>';
    } else if (mode === 'live' || mode === 'stage') {
      html += '<button type="button" class="pd-btn" data-action="disconnect-stage" title="قطع از استیج">' + icon('leave', 18) + '</button>';
    }
    if (cur) {
      html += '<button type="button" class="pd-btn pd-boost optional ' + (st.boost ? 'active' : '') + '" data-action="player-boost" title="تقویت صدای آهنگ (Sound Boost ×1.8)">BOOST</button>';
      html += '<button type="button" class="pd-btn ' + (s.queueOpen ? 'active' : '') + '" data-action="toggle-queue" title="صف پخش">' + icon('list', 18) + '</button>';
      html += '<button type="button" class="pd-btn pd-fav optional ' + (st.favorite ? 'active' : '') + '" data-action="toggle-favorite" title="علاقه‌مندی">' + icon('heart', 17) + '</button>';
    }
    html += '<input type="range" class="range pd-volume" data-pd-vol min="0" max="100" step="1" value="' + Math.round(st.volume * 100) + '" style="--fill:' + Math.round(st.volume * 100) + '%" aria-label="صدای پخش">';
    const muteIcon = (st.muted || st.volume === 0) ? 'volumeX' : 'volume';
    html += '<button type="button" class="pd-btn" data-action="toggle-mute" data-mute-btn title="' + (st.muted ? 'باصدا کن' : 'بی‌صدا کن') + '">' + icon(muteIcon, 18) + '</button>';
    html += '</div>';

    if (s.queueOpen && cur) html += buildQueuePanel(st);
    el.innerHTML = html;
  }

  function updateVolumeUI() {
    const st = MR.player.getState();
    document.querySelectorAll('[data-pd-vol]').forEach(function (el) {
      if (document.activeElement === el) return;
      const v = Math.round(st.volume * 100);
      el.value = v;
      el.style.setProperty('--fill', v + '%');
    });
    const mi = (st.muted || st.volume === 0) ? 'volumeX' : 'volume';
    document.querySelectorAll('[data-mute-btn]').forEach(function (btn) {
      btn.innerHTML = icon(mi, 18);
      btn.title = st.muted ? 'باصدا کن' : 'بی‌صدا کن';
    });
    const side = document.querySelector('[data-side-mute]');
    if (side) {
      side.innerHTML = icon(st.muted ? 'volumeX' : 'headphones', 19);
      side.title = st.muted ? 'باصدا کن' : 'بی‌صدا کن';
      side.classList.toggle('active', !!st.muted);
    }
  }

  function updateProgress(data) {
    const st = MR.player.getState();
    const dur = (data && typeof data.duration === 'number' && data.duration > 0) ? data.duration : (st.duration || 0);
    const time = data && typeof data.time === 'number' ? data.time : (st.currentTime || 0);
    const pct = dur > 0 ? Math.min(100, Math.max(0, time / dur * 100)) : 0;
    const seek = document.querySelector('[data-pd-seek]');
    if (seek && !(MR.app && MR.app.state && MR.app.state.seeking)) {
      seek.max = Math.max(1, Math.floor(dur));
      seek.value = Math.min(Math.floor(time), Math.max(1, Math.floor(dur)));
      seek.style.setProperty('--fill', pct.toFixed(2) + '%');
      seek.disabled = !(st.canSeek && dur > 0);
    }
    const cur = document.querySelector('[data-pd-cur]');
    if (cur) cur.textContent = U.fmtTime(time);
    const durEl = document.querySelector('[data-pd-dur]');
    if (durEl) durEl.textContent = dur > 0 ? U.fmtTime(dur) : '--:--';
    document.querySelectorAll('[data-live-progress]').forEach(function (el) { el.style.width = pct.toFixed(2) + '%'; });
    document.querySelectorAll('[data-live-cur]').forEach(function (el) { el.textContent = U.fmtTime(time); });
    document.querySelectorAll('[data-live-dur]').forEach(function (el) { el.textContent = dur > 0 ? U.fmtTime(dur) : '--:--'; });
  }

  function refreshLiveIndicators() {
    const lives = db.activeLives();
    document.querySelectorAll('[data-stage-id]').forEach(function (el) {
      const sid = el.dataset.stageId;
      const slot = el.querySelector('.live-slot');
      if (slot) slot.innerHTML = lives[sid] ? '<span class="live-pill"><span class="ld"></span>LIVE</span>' : '';
    });
  }

  MR.shell = {
    headerHTML: headerHTML,
    renderRail: renderRail,
    renderSidebar: renderSidebar,
    renderMembers: renderMembers,
    renderHome: renderHome,
    renderPlayerDock: renderPlayerDock,
    updateVolumeUI: updateVolumeUI,
    updateProgress: updateProgress,
    refreshLiveIndicators: refreshLiveIndicators,
    groupCardHTML: groupCardHTML
  };

  // =========================================================================
  // PICKERS / MODAL HELPERS
  // =========================================================================
  function emojiGridHTML(emojis, selected, name) {
    return '<div class="emoji-grid-sm">' + emojis.map(function (e) {
      return '<button type="button" class="emoji-pick ' + (e === selected ? 'selected' : '') + '" data-emoji="' + U.esc(e) + '">' + U.esc(e) + '</button>';
    }).join('') + '</div><input type="hidden" name="' + name + '" value="' + U.esc(selected || emojis[0]) + '">';
  }
  function swatchHTML(selected, name) {
    return '<div class="swatches">' + U.COLORS.map(function (c) {
      return '<button type="button" class="swatch ' + (c.toLowerCase() === String(selected || '').toLowerCase() ? 'selected' : '') + '" style="background:' + c + '" data-color="' + c + '" aria-label="رنگ ' + c + '"></button>';
    }).join('') + '</div><input type="hidden" name="' + name + '" value="' + U.safeColor(selected) + '">';
  }
  function bindEmoji(root) {
    root.querySelectorAll('.emoji-pick[data-emoji]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const grid = btn.closest('.emoji-grid-sm, .emoji-grid');
        if (grid) grid.querySelectorAll('.emoji-pick').forEach(function (b) { b.classList.remove('selected'); });
        btn.classList.add('selected');
        const hidden = btn.closest('.field, .picker-wrap');
        const inp = (hidden || root).querySelector('input[name="icon"], input[name="emoji"]');
        if (inp) inp.value = btn.dataset.emoji;
      });
    });
  }
  function bindSwatches(root) {
    root.querySelectorAll('.swatch[data-color]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const wrap = btn.closest('.swatches');
        if (wrap) wrap.querySelectorAll('.swatch').forEach(function (b) { b.classList.remove('selected'); });
        btn.classList.add('selected');
        const holder = btn.closest('.field');
        const inp = (holder || root).querySelector('input[name="color"]');
        if (inp) inp.value = btn.dataset.color;
      });
    });
  }
  function bindChoices(root) {
    root.querySelectorAll('.choice-card input[type="radio"]').forEach(function (inp) {
      inp.addEventListener('change', function () {
        const row = inp.closest('.choice-row');
        if (!row) return;
        row.querySelectorAll('.choice-card').forEach(function (c) { c.classList.remove('selected'); });
        const card = inp.closest('.choice-card');
        if (card) card.classList.add('selected');
      });
    });
  }
  function setBusy(btn, busy, text) {
    if (!btn) return;
    if (busy) { btn.dataset.label = btn.innerHTML; btn.disabled = true; btn.innerHTML = '<span class="spin" style="display:inline-flex">' + icon('disc', 16) + '</span> ' + (text || 'لطفاً صبر کن…'); }
    else { btn.disabled = false; if (btn.dataset.label) btn.innerHTML = btn.dataset.label; }
  }
  function formError(el, msg) {
    if (el) el.textContent = msg || '';
  }

  function pickEmoji(title, onPick, emojis) {
    const list = emojis || U.REACTION_EMOJIS;
    U.openModal({
      title: title || 'انتخاب ایموجی',
      size: 'sm',
      body: '<div class="emoji-grid">' + list.map(function (e) {
        return '<button type="button" class="emoji-pick" data-pick-emoji="' + U.esc(e) + '">' + U.esc(e) + '</button>';
      }).join('') + '</div>',
      onMount: function (el, close) {
        el.querySelectorAll('[data-pick-emoji]').forEach(function (b) {
          b.addEventListener('click', function () { const e = b.dataset.pickEmoji; close(); if (onPick) onPick(e); });
        });
      }
    });
  }

  // =========================================================================
  // CREATE GROUP
  // =========================================================================
  function openCreateGroupModal() {
    const body =
      '<form id="createGroupForm" novalidate>' +
        '<label class="field"><span>نام گروه</span><input name="name" maxlength="36" placeholder="مثلاً باشگاه شبانه" required></label>' +
        '<div class="field"><span>آیکون گروه</span>' + emojiGridHTML(U.EMOJIS, '🎵', 'icon') + '</div>' +
        '<div class="field"><span>رنگ گروه</span>' + swatchHTML('#5865F2', 'color') + '</div>' +
        '<label class="field"><span>توضیح کوتاه (اختیاری)</span><textarea name="description" maxlength="180" placeholder="این گروه درباره چیه؟"></textarea></label>' +
        '<div class="field"><span>حریم خصوصی</span>' +
          '<div class="choice-row">' +
            '<label class="choice-card selected"><input type="radio" name="visibility" value="public" checked><span><strong>' + icon('globe', 14) + ' عمومی</strong><small>همه می‌تونن توی کاوش پیداش کنن و بدون دعوت عضو بشن.</small></span></label>' +
            '<label class="choice-card"><input type="radio" name="visibility" value="private"><span><strong>' + icon('lock', 14) + ' خصوصی</strong><small>فقط با کد یا لینک دعوت می‌شه واردش شد.</small></span></label>' +
          '</div>' +
        '</div>' +
        '<div class="form-error" id="cgErr" role="alert"></div>' +
      '</form>';
    const footer = '<button type="button" class="btn btn-ghost" data-modal-close>انصراف</button>' +
      '<button type="submit" form="createGroupForm" class="btn btn-primary" id="cgSubmit">' + icon('plus', 17) + ' ساخت گروه</button>';
    U.openModal({
      title: 'ساخت گروه جدید موسیقی', subtitle: 'یک فضای تازه برای موسیقی و دورهمی بساز.', size: 'lg', body: body, footer: footer,
      onMount: function (el, close) {
        bindEmoji(el); bindSwatches(el); bindChoices(el);
        const form = el.querySelector('#createGroupForm');
        form.addEventListener('submit', async function (e) {
          e.preventDefault();
          const btn = el.querySelector('#cgSubmit');
          const err = el.querySelector('#cgErr');
          const fd = new FormData(form);
          setBusy(btn, true, 'در حال ساخت…'); formError(err, '');
          try {
            const uid = db.currentUserId();
            const g = await db.createGroup(uid, {
              name: fd.get('name'), icon: fd.get('icon'), color: fd.get('color'),
              description: fd.get('description'), visibility: fd.get('visibility')
            });
            close();
            const first = Object.keys(g.channels).map(function (id) { return g.channels[id]; }).find(function (c) { return c.type === 'text'; });
            MR.app.navigate(g.id, first ? first.id : 'library');
            U.toast('گروه «' + g.name + '» ساخته شد. حالا آهنگ اضافه کن!', 'success');
          } catch (ex) {
            formError(err, ex.message || 'ساخت گروه ممکن نشد.');
            setBusy(btn, false);
          }
        });
      }
    });
  }

  // =========================================================================
  // JOIN BY CODE
  // =========================================================================
  function openJoinCodeModal(prefill) {
    const body =
      '<form id="joinCodeForm" novalidate>' +
        '<p class="form-hint">کد دعوت گروه خصوصی یا عمومی رو وارد کن. با این کار مستقیم عضو گروه می‌شی.</p>' +
        '<label class="field"><span>کد دعوت</span><input name="code" placeholder="مثلاً LOFI-2026" value="' + U.esc(prefill || '') + '" style="direction:ltr;text-align:center;letter-spacing:.08em;font-weight:700" autocomplete="off" required></label>' +
        '<div class="form-error" id="jcErr" role="alert"></div>' +
      '</form>';
    const footer = '<button type="button" class="btn btn-ghost" data-modal-close>انصراف</button>' +
      '<button type="submit" form="joinCodeForm" class="btn btn-primary" id="jcSubmit">' + icon('invite', 17) + ' عضویت در گروه</button>';
    U.openModal({
      title: 'ورود با کد دعوت', subtitle: 'کد دعوت رو از مدیر گروه بگیر.', size: 'sm', body: body, footer: footer,
      onMount: function (el, close) {
        const form = el.querySelector('#joinCodeForm');
        form.addEventListener('submit', async function (e) {
          e.preventDefault();
          const btn = el.querySelector('#jcSubmit');
          const err = el.querySelector('#jcErr');
          const code = String(new FormData(form).get('code') || '').trim();
          if (!code) { formError(err, 'کد دعوت رو وارد کن.'); return; }
          setBusy(btn, true, 'در حال بررسی…'); formError(err, '');
          try {
            const res = await db.joinByInvite(code, db.currentUserId());
            close();
            const g = res.group;
            const first = Object.keys(g.channels).map(function (id) { return g.channels[id]; }).find(function (c) { return c.type === 'text'; });
            MR.app.navigate(g.id, first ? first.id : 'library');
            U.toast(res.already ? 'از قبل عضو این گروه بودی.' : 'به گروه «' + g.name + '» پیوستی!', 'success');
          } catch (ex) {
            formError(err, ex.message || 'کد دعوت معتبر نیست.');
            setBusy(btn, false);
          }
        });
      }
    });
  }

  // =========================================================================
  // INVITE MODAL
  // =========================================================================
  function openInviteModal(groupId) {
    const uid = db.currentUserId();
    const g = db.getGroup(groupId || appState().groupId);
    if (!g || !g.members[uid]) { U.toast('گروه پیدا نشد.', 'error'); return; }
    const link = U.inviteUrl(g.inviteCode);
    const isAdmin = db.isAdmin(g, uid);
    const body =
      '<div style="display:flex;align-items:center;gap:11px;margin-bottom:14px">' + U.groupIconHTML(g, 'md') +
        '<div style="min-width:0"><div style="font-weight:800;font-size:15px">' + U.esc(g.name) + '</div>' +
        '<div style="font-size:12px;color:var(--faint)">' + (g.visibility === 'private' ? 'گروه خصوصی • فقط با دعوت' : 'گروه عمومی • قابل کشف برای همه') + '</div></div></div>' +
      '<div class="modal-section-title">کد دعوت</div>' +
      '<div class="invite-box"><code data-invite-code>' + U.esc(g.inviteCode) + '</code>' +
        '<button type="button" class="btn btn-soft btn-sm" data-copy-code>' + icon('copy', 15) + ' کپی کد</button></div>' +
      '<div class="modal-section-title">لینک دعوت</div>' +
      '<div class="invite-box"><code data-invite-link style="font-size:11.5px;letter-spacing:0;font-weight:500;text-align:left">' + U.esc(link) + '</code>' +
        '<button type="button" class="btn btn-soft btn-sm" data-copy-link>' + icon('link', 15) + ' کپی لینک</button></div>' +
      '<p class="form-hint" style="margin:10px 0 0">هر کسی با این کد یا لینک می‌تونه عضو گروه بشه' + (g.visibility === 'private' ? '؛ چون گروه خصوصیه، این کد کلید وروده.' : '.') + '</p>' +
      (isAdmin ? '<div style="margin-top:14px"><button type="button" class="btn btn-ghost btn-sm" data-regen>' + icon('repeat', 15) + ' ساخت کد دعوت جدید</button><span style="font-size:11px;color:var(--faint);margin-inline-start:8px">کد قبلی باطل می‌شه.</span></div>' : '');
    U.openModal({
      title: 'دعوت دوستان', subtitle: 'دوستانت رو به این گروه بیار.', body: body,
      footer: '<button type="button" class="btn btn-primary" data-modal-close>باشه</button>',
      onMount: function (el, close) {
        const codeEl = el.querySelector('[data-invite-code]');
        const linkEl = el.querySelector('[data-invite-link]');
        el.querySelector('[data-copy-code]').addEventListener('click', function () { U.copy(codeEl.textContent.trim(), 'کد دعوت کپی شد'); });
        el.querySelector('[data-copy-link]').addEventListener('click', function () { U.copy(linkEl.textContent.trim(), 'لینک دعوت کپی شد'); });
        const regen = el.querySelector('[data-regen]');
        if (regen) regen.addEventListener('click', async function () {
          try {
            const code = await db.regenerateInvite(g.id, db.currentUserId());
            codeEl.textContent = code;
            linkEl.textContent = U.inviteUrl(code);
            U.toast('کد دعوت جدید ساخته شد.', 'success');
          } catch (ex) { U.toast(ex.message || 'ساخت کد جدید ممکن نشد.', 'error'); }
        });
      }
    });
  }

  // =========================================================================
  // GROUP MENU
  // =========================================================================
  function leaveGroupFlow(groupId) {
    const g = db.getGroup(groupId);
    if (!g) return;
    U.confirm({ title: 'ترک گروه', message: 'مطمئنی می‌خوای از گروه «' + g.name + '» خارج بشی؟ برای برگشتن دوباره به دعوت نیاز داری.', confirmText: 'ترک گروه', danger: true }).then(async function (ok) {
      if (!ok) return;
      try {
        const pst = MR.player.getState();
        if (pst.connection && pst.connection.groupId === groupId) MR.player.disconnectStage();
        await db.leaveGroup(groupId, db.currentUserId());
        MR.app.goHome();
        U.toast('از گروه خارج شدی.', 'info');
      } catch (ex) { U.toast(ex.message || 'ترک گروه ممکن نشد.', 'error'); }
    });
  }

  function deleteGroupFlow(groupId) {
    const g = db.getGroup(groupId);
    if (!g) return;
    U.confirm({ title: 'حذف گروه', message: 'گروه «' + g.name + '» برای همیشه حذف می‌شه؛ همه پیام‌ها، آهنگ‌ها و کانال‌ها از بین می‌رن. مطمئنی؟', confirmText: 'حذف کامل گروه', danger: true }).then(async function (ok) {
      if (!ok) return;
      try {
        const pst = MR.player.getState();
        if (pst.connection && pst.connection.groupId === groupId) MR.player.disconnectStage();
        await db.deleteGroup(groupId, db.currentUserId());
        MR.app.goHome();
        U.toast('گروه حذف شد.', 'info');
      } catch (ex) { U.toast(ex.message || 'حذف گروه ممکن نشد.', 'error'); }
    });
  }

  function openGroupMenu() {
    const uid = db.currentUserId();
    const g = db.getGroup(appState().groupId);
    if (!g || !g.members[uid]) return;
    const isAdmin = db.isAdmin(g, uid);
    const isOwner = g.ownerId === uid;
    const body =
      '<div style="display:flex;align-items:center;gap:12px;margin-bottom:12px">' + U.groupIconHTML(g, 'md') +
        '<div style="min-width:0"><div style="font-weight:800;font-size:16px">' + U.esc(g.name) + '</div>' +
        '<div style="font-size:12px;color:var(--faint)">' + (g.visibility === 'private' ? 'گروه خصوصی' : 'گروه عمومی') + ' • ' + db.memberCount(g) + ' عضو • ' + db.getTracks(g.id).length + ' آهنگ</div></div></div>' +
      '<div class="menu-list">' +
        '<button type="button" class="menu-item" data-menu="invite">' + icon('invite', 19) + '<span>دعوت دوستان<span class="mi-sub">کد و لینک دعوت گروه</span></span></button>' +
        '<button type="button" class="menu-item" data-menu="mute">' + icon((MR.notify && MR.notify.isGroupMuted(g.id)) ? 'bellOff' : 'bell', 19) + '<span>' + ((MR.notify && MR.notify.isGroupMuted(g.id)) ? 'روشن کردن اعلان‌های گروه' : 'بی‌صدا کردن اعلان‌های گروه') + '<span class="mi-sub">' + ((MR.notify && MR.notify.isGroupMuted(g.id)) ? 'اعلان‌های این گروه بی‌صدا است' : 'پیام‌ها و منشن‌های این گروه اعلان ندهند') + '</span></span></button>' +
        (isAdmin ? '<button type="button" class="menu-item" data-menu="members">' + icon('users', 19) + '<span>مدیریت اعضا<span class="mi-sub">نقش‌ها، اخراج عضو و انتقال مالکیت</span></span></button>' : '') +
        (isAdmin ? '<button type="button" class="menu-item" data-menu="channels">' + icon('sliders', 19) + '<span>مدیریت کانال‌ها<span class="mi-sub">ساخت، تغییر نام یا حذف کانال‌ها</span></span></button>' : '') +
        (isAdmin ? '<button type="button" class="menu-item" data-menu="settings">' + icon('settings', 19) + '<span>تنظیمات گروه<span class="mi-sub">نام، آیکون، توضیح و حریم خصوصی</span></span></button>' : '') +
        '<button type="button" class="menu-item" data-menu="copy-link">' + icon('link', 19) + '<span>کپی لینک دعوت<span class="mi-sub">' + U.esc(U.inviteUrl(g.inviteCode)) + '</span></span></button>' +
        '<div class="menu-sep"></div>' +
        (isOwner
          ? '<button type="button" class="menu-item danger" data-menu="delete">' + icon('trash', 19) + '<span>حذف گروه<span class="mi-sub">حذف کامل گروه و همه محتوا</span></span></button>'
          : '<button type="button" class="menu-item danger" data-menu="leave">' + icon('leave', 19) + '<span>ترک گروه<span class="mi-sub">خروج از این گروه</span></span></button>') +
      '</div>';
    U.openModal({
      title: 'منوی گروه', size: 'sm', body: body,
      onMount: function (el, close) {
        el.querySelectorAll('[data-menu]').forEach(function (btn) {
          btn.addEventListener('click', function () {
            const k = btn.dataset.menu;
            if (k === 'copy-link') { U.copy(U.inviteUrl(g.inviteCode), 'لینک دعوت کپی شد'); return; }
            close();
            if (k === 'invite') openInviteModal(g.id);
            else if (k === 'mute') { if (MR.notify) MR.notify.toggleGroupMute(g.id); }
            else if (k === 'members') openManageMembersModal(g.id);
            else if (k === 'channels') openManageChannelsModal(g.id);
            else if (k === 'settings') openGroupSettingsModal(g.id);
            else if (k === 'leave') leaveGroupFlow(g.id);
            else if (k === 'delete') deleteGroupFlow(g.id);
          });
        });
      }
    });
  }

  // =========================================================================
  // GROUP SETTINGS
  // =========================================================================
  function openGroupSettingsModal(groupId) {
    const uid = db.currentUserId();
    const g = db.getGroup(groupId || appState().groupId);
    if (!g) return;
    if (!db.isAdmin(g, uid)) { U.toast('فقط مالک یا مدیر گروه می‌تواند تنظیمات را عوض کند.', 'error'); return; }
    const body =
      '<form id="groupSettingsForm" novalidate>' +
        '<label class="field"><span>نام گروه</span><input name="name" maxlength="36" value="' + U.esc(g.name) + '" required></label>' +
        '<div class="field"><span>آیکون گروه</span>' + emojiGridHTML(U.EMOJIS, g.icon, 'icon') + '</div>' +
        '<div class="field"><span>رنگ گروه</span>' + swatchHTML(g.color, 'color') + '</div>' +
        '<label class="field"><span>توضیح گروه</span><textarea name="description" maxlength="180" placeholder="این گروه درباره چیه؟">' + U.esc(g.description || '') + '</textarea></label>' +
        '<div class="field"><span>حریم خصوصی</span><div class="choice-row">' +
          '<label class="choice-card ' + (g.visibility === 'public' ? 'selected' : '') + '"><input type="radio" name="visibility" value="public" ' + (g.visibility === 'public' ? 'checked' : '') + '><span><strong>' + icon('globe', 14) + ' عمومی</strong><small>در کاوش نمایش داده می‌شه و همه می‌تونن عضو بشن.</small></span></label>' +
          '<label class="choice-card ' + (g.visibility === 'private' ? 'selected' : '') + '"><input type="radio" name="visibility" value="private" ' + (g.visibility === 'private' ? 'checked' : '') + '><span><strong>' + icon('lock', 14) + ' خصوصی</strong><small>فقط با کد یا لینک دعوت قابل وروده.</small></span></label>' +
        '</div></div>' +
        '<div class="form-error" id="gsErr" role="alert"></div>' +
      '</form>';
    const footer = '<button type="button" class="btn btn-ghost" data-modal-close>انصراف</button>' +
      '<button type="submit" form="groupSettingsForm" class="btn btn-primary" id="gsSubmit">ذخیره تغییرات</button>';
    U.openModal({
      title: 'تنظیمات گروه', subtitle: 'تغییرات برای همه اعضا اعمال می‌شه.', size: 'lg', body: body, footer: footer,
      onMount: function (el, close) {
        bindEmoji(el); bindSwatches(el); bindChoices(el);
        const form = el.querySelector('#groupSettingsForm');
        form.addEventListener('submit', async function (e) {
          e.preventDefault();
          const btn = el.querySelector('#gsSubmit'), err = el.querySelector('#gsErr');
          const fd = new FormData(form);
          setBusy(btn, true, 'در حال ذخیره…'); formError(err, '');
          try {
            await db.updateGroup(g.id, db.currentUserId(), {
              name: fd.get('name'), icon: fd.get('icon'), color: fd.get('color'),
              description: fd.get('description'), visibility: fd.get('visibility')
            });
            close();
            MR.app.refreshAll();
            U.toast('تنظیمات گروه ذخیره شد.', 'success');
          } catch (ex) { formError(err, ex.message || 'ذخیره ممکن نشد.'); setBusy(btn, false); }
        });
      }
    });
  }

  // =========================================================================
  // CHANNELS
  // =========================================================================
  function openCreateChannelModal(type, groupId) {
    const uid = db.currentUserId();
    const g = db.getGroup(groupId || appState().groupId);
    if (!g) return;
    if (!db.isAdmin(g, uid)) { U.toast('فقط مدیران می‌توانند کانال بسازند.', 'error'); return; }
    const initialType = type === 'stage' ? 'stage' : 'text';
    const body =
      '<form id="createChannelForm" novalidate>' +
        '<div class="field"><span>نوع کانال</span><div class="choice-row">' +
          '<label class="choice-card ' + (initialType === 'text' ? 'selected' : '') + '"><input type="radio" name="type" value="text" ' + (initialType === 'text' ? 'checked' : '') + '><span><strong>' + icon('hash', 14) + ' کانال متنی</strong><small>چت، پیام، ری‌اکشن و گفتگو.</small></span></label>' +
          '<label class="choice-card ' + (initialType === 'stage' ? 'selected' : '') + '"><input type="radio" name="type" value="stage" ' + (initialType === 'stage' ? 'checked' : '') + '><span><strong>' + icon('radio', 14) + ' استیج زنده</strong><small>پخش هم‌زمان موسیقی برای اعضا.</small></span></label>' +
        '</div></div>' +
        '<label class="field"><span>نام کانال</span><input name="name" maxlength="28" placeholder="مثلاً شب‌های-راک" required></label>' +
        '<label class="field"><span>موضوع کانال (اختیاری)</span><input name="topic" maxlength="120" placeholder="این کانال برای چیه؟"></label>' +
        '<div class="form-error" id="ccErr" role="alert"></div>' +
      '</form>';
    const footer = '<button type="button" class="btn btn-ghost" data-modal-close>انصراف</button>' +
      '<button type="submit" form="createChannelForm" class="btn btn-primary" id="ccSubmit">' + icon('plus', 17) + ' ساخت کانال</button>';
    U.openModal({
      title: 'ساخت کانال جدید', size: 'md', body: body, footer: footer,
      onMount: function (el, close) {
        bindChoices(el);
        const form = el.querySelector('#createChannelForm');
        form.addEventListener('submit', async function (e) {
          e.preventDefault();
          const btn = el.querySelector('#ccSubmit'), err = el.querySelector('#ccErr');
          const fd = new FormData(form);
          setBusy(btn, true, 'در حال ساخت…'); formError(err, '');
          try {
            const ch = await db.createChannel(g.id, db.currentUserId(), { name: fd.get('name'), type: fd.get('type'), topic: fd.get('topic') });
            close();
            MR.app.navigate(g.id, ch.id);
            U.toast('کانال «' + ch.name + '» ساخته شد.', 'success');
          } catch (ex) { formError(err, ex.message || 'ساخت کانال ممکن نشد.'); setBusy(btn, false); }
        });
      }
    });
  }

  function openChannelSettingsModal(groupId, channelId) {
    const uid = db.currentUserId();
    const g = db.getGroup(groupId);
    const c = g && g.channels[channelId];
    if (!g || !c) return;
    if (!db.isAdmin(g, uid)) { U.toast('فقط مدیران می‌توانند کانال را ویرایش کنند.', 'error'); return; }
    const body =
      '<form id="channelSettingsForm" novalidate>' +
        '<label class="field"><span>نام کانال</span><input name="name" maxlength="28" value="' + U.esc(c.name) + '" required></label>' +
        '<label class="field"><span>موضوع کانال</span><input name="topic" maxlength="120" value="' + U.esc(c.topic || '') + '" placeholder="موضوع کوتاه کانال"></label>' +
        '<div class="form-hint">نوع کانال: ' + (c.type === 'stage' ? 'استیج زنده' : 'کانال متنی') + '</div>' +
        '<div class="form-error" id="chsErr" role="alert"></div>' +
      '</form>';
    const footer =
      '<button type="button" class="btn btn-danger" id="chDelete" style="margin-inline-end:auto">' + icon('trash', 16) + ' حذف کانال</button>' +
      '<button type="button" class="btn btn-ghost" data-modal-close>انصراف</button>' +
      '<button type="submit" form="channelSettingsForm" class="btn btn-primary" id="chsSubmit">ذخیره</button>';
    U.openModal({
      title: 'ویرایش کانال', subtitle: '#' + c.name, size: 'md', body: body, footer: footer,
      onMount: function (el, close) {
        const form = el.querySelector('#channelSettingsForm');
        form.addEventListener('submit', async function (e) {
          e.preventDefault();
          const btn = el.querySelector('#chsSubmit'), err = el.querySelector('#chsErr');
          const fd = new FormData(form);
          setBusy(btn, true, 'در حال ذخیره…'); formError(err, '');
          try {
            await db.updateChannel(g.id, c.id, db.currentUserId(), { name: fd.get('name'), topic: fd.get('topic') });
            close();
            MR.app.refreshAll();
            U.toast('کانال ویرایش شد.', 'success');
          } catch (ex) { formError(err, ex.message || 'ذخیره ممکن نشد.'); setBusy(btn, false); }
        });
        el.querySelector('#chDelete').addEventListener('click', function () {
          close();
          deleteChannelFlow(g.id, c.id);
        });
      }
    });
  }

  function deleteChannelFlow(groupId, channelId) {
    const g = db.getGroup(groupId);
    const c = g && g.channels[channelId];
    if (!g || !c) return;
    U.confirm({ title: 'حذف کانال', message: 'کانال «' + c.name + '» و همه پیام‌های آن حذف می‌شود. مطمئنی؟', confirmText: 'حذف کانال', danger: true }).then(async function (ok) {
      if (!ok) return;
      try {
        const pst = MR.player.getState();
        if (pst.connection && pst.connection.channelId === channelId) MR.player.disconnectStage();
        await db.deleteChannel(groupId, channelId, db.currentUserId());
        MR.app.refreshAll();
        U.toast('کانال حذف شد.', 'info');
      } catch (ex) { U.toast(ex.message || 'حذف کانال ممکن نشد.', 'error'); }
    });
  }

  // =========================================================================
  // MEMBER MANAGEMENT
  // =========================================================================
  function openManageMembersModal(groupId) {
    const uid = db.currentUserId();
    const g0 = db.getGroup(groupId || appState().groupId);
    if (!g0) return;
    if (!db.isAdmin(g0, uid)) { U.toast('فقط مالک یا مدیران گروه می‌توانند اعضا را مدیریت کنند.', 'error'); return; }
    const modal = U.openModal({
      title: 'مدیریت اعضا',
      subtitle: 'اعضای گروه «' + g0.name + '» را مدیریت کن.',
      size: 'md',
      body: '<div id="memberAdminBody"></div>',
      footer: '<button type="button" class="btn btn-primary" data-modal-close>بستن</button>'
    });
    if (!modal) return;
    const root = modal.el.querySelector('#memberAdminBody');

    function render() {
      const g = db.getGroup(groupId);
      if (!g) { root.innerHTML = ''; return; }
      const me = db.currentUserId();
      const meIsOwner = g.ownerId === me;
      const meAdmin = db.isAdmin(g, me);
      const members = db.getMembers(g);
      let html = '<div class="menu-list">';
      members.forEach(function (m) {
        const u = m.user;
        const isSelf = u.id === me;
        const targetIsOwner = m.role === 'owner';
        const canRole = meAdmin && !isSelf && !targetIsOwner;
        const canKick = meAdmin && !isSelf && !targetIsOwner && !(m.role === 'admin' && !meIsOwner);
        const canTransfer = meIsOwner && !isSelf && !targetIsOwner;
        const roleChip = m.role === 'owner'
          ? '<span class="chip role-owner">' + icon('crown', 11) + ' مالک</span>'
          : (m.role === 'admin'
            ? '<span class="chip role-admin">' + icon('shield', 11) + ' مدیر</span>'
            : '<span class="chip">' + icon('users', 11) + ' عضو</span>');
        html += '<div class="member-admin-row" data-member-id="' + U.esc(u.id) + '" style="display:flex;align-items:center;gap:9px;background:var(--bg-2);border-radius:11px;padding:8px 9px;flex-wrap:wrap">' +
          U.avatarHTML(u, 'sm', { status: MR.presence.statusOf(u.id) }) +
          '<div style="flex:1;min-width:120px"><div style="font-weight:700;font-size:13.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + U.esc(u.displayName) + (isSelf ? ' <small style="color:var(--faint);font-weight:400">(شما)</small>' : '') + '</div>' +
          '<div style="font-size:11px;color:var(--faint);display:flex;align-items:center;gap:6px;flex-wrap:wrap"><span dir="ltr">@' + U.esc(u.username) + '</span>' + roleChip + '</div></div>' +
          '<div style="display:flex;align-items:center;gap:5px;margin-inline-start:auto">' +
          (canRole ? '<button type="button" class="btn btn-soft btn-xs" data-member-act="role" data-user-id="' + U.esc(u.id) + '" title="' + (m.role === 'admin' ? 'تبدیل به عضو عادی' : 'ارتقا به مدیر گروه') + '">' + (m.role === 'admin' ? 'عضو کردن' : 'مدیر کردن') + '</button>' : '') +
          (canTransfer ? '<button type="button" class="btn btn-soft btn-xs" data-member-act="transfer" data-user-id="' + U.esc(u.id) + '" title="انتقال مالکیت گروه به این عضو">' + icon('crown', 13) + ' انتقال مالکیت</button>' : '') +
          (canKick ? '<button type="button" class="icon-btn danger" data-member-act="kick" data-user-id="' + U.esc(u.id) + '" title="اخراج از گروه">' + icon('trash', 16) + '</button>' : '') +
          '</div></div>';
      });
      html += '</div>';
      html += '<p class="form-hint" style="margin:10px 0 0">' +
        (meIsOwner
          ? 'به‌عنوان مالک گروه می‌توانی نقش اعضا را عوض کنی، عضو اخراج کنی یا مالکیت گروه را به عضو دیگری منتقل کنی. هر تغییر به‌صورت خودکار در کانال عمومی گروه اعلام می‌شود.'
          : 'هر تغییری که انجام بدهی بلافاصله برای همه اعضا اعمال می‌شود و در کانال عمومی گروه اعلام می‌شود. انتقال مالکیت فقط از طرف مالک گروه انجام می‌شود.') +
        '</p>';
      root.innerHTML = html;
    }

    root.addEventListener('click', async function (e) {
      const btn = e.target && e.target.closest ? e.target.closest('[data-member-act]') : null;
      if (!btn) return;
      const act = btn.dataset.memberAct;
      const targetId = btn.dataset.userId;
      const g = db.getGroup(groupId);
      if (!g) return;
      const target = db.getUser(targetId);
      const name = target ? target.displayName : 'این عضو';
      const meId = db.currentUserId();
      const targetRole = db.roleOf(g, targetId);
      try {
        if (act === 'role') {
          const nextRole = targetRole === 'admin' ? 'member' : 'admin';
          await db.setMemberRole(groupId, meId, targetId, nextRole);
          render();
          MR.app.refreshAll();
          U.toast(nextRole === 'admin' ? '«' + name + '» به مدیر گروه ارتقا یافت.' : '«' + name + '» به عضو عادی تبدیل شد.', 'success');
        } else if (act === 'kick') {
          const ok = await U.confirm({ title: 'اخراج عضو', message: '«' + name + '» از گروه «' + g.name + '» اخراج شود؟', confirmText: 'اخراج از گروه', danger: true });
          if (!ok) return;
          await db.kickMember(groupId, meId, targetId);
          render();
          MR.app.refreshAll();
          U.toast('«' + name + '» از گروه اخراج شد.', 'info');
        } else if (act === 'transfer') {
          const ok = await U.confirm({ title: 'انتقال مالکیت', message: 'مالکیت گروه «' + g.name + '» به «' + name + '» منتقل شود؟ بعد از این، تو مدیر گروه می‌شوی.', confirmText: 'انتقال مالکیت', danger: true });
          if (!ok) return;
          await db.transferOwnership(groupId, meId, targetId);
          render();
          MR.app.refreshAll();
          U.toast('مالکیت گروه به «' + name + '» منتقل شد.', 'success');
        }
      } catch (ex) {
        U.toast((ex && ex.message) || 'انجام این تغییر ممکن نشد.', 'error');
      }
    });

    render();
    return modal;
  }

  function openManageChannelsModal(groupId) {
    const uid = db.currentUserId();
    const g = db.getGroup(groupId || appState().groupId);
    if (!g) return;
    if (!db.isAdmin(g, uid)) { U.toast('فقط مدیران می‌توانند کانال‌ها را مدیریت کنند.', 'error'); return; }
    const chs = Object.keys(g.channels).map(function (id) { return g.channels[id]; });
    let body = '<div class="menu-list">';
    chs.forEach(function (c) {
      body += '<div style="display:flex;align-items:center;gap:8px;background:var(--bg-2);border-radius:11px;padding:7px 9px">' +
        icon(c.type === 'stage' ? 'radio' : 'hash', 18) +
        '<div style="flex:1;min-width:0"><div style="font-weight:700;font-size:13.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + U.esc(c.name) + '</div>' +
        '<div style="font-size:11px;color:var(--faint)">' + (c.type === 'stage' ? 'استیج زنده' : 'کانال متنی') + '</div></div>' +
        '<button type="button" class="icon-btn" data-edit-ch="' + c.id + '" title="ویرایش کانال">' + icon('edit', 16) + '</button>' +
        '<button type="button" class="icon-btn danger" data-del-ch="' + c.id + '" title="حذف کانال">' + icon('trash', 16) + '</button>' +
        '</div>';
    });
    body += '</div><div style="display:flex;gap:8px;margin-top:14px;flex-wrap:wrap">' +
      '<button type="button" class="btn btn-soft btn-sm" data-add-ch="text">' + icon('hash', 15) + ' کانال متنی جدید</button>' +
      '<button type="button" class="btn btn-soft btn-sm" data-add-ch="stage">' + icon('radio', 15) + ' استیج زنده جدید</button>' +
      '</div>';
    U.openModal({
      title: 'مدیریت کانال‌ها', subtitle: 'کانال‌های گروه «' + g.name + '»', size: 'md', body: body,
      footer: '<button type="button" class="btn btn-primary" data-modal-close>بستن</button>',
      onMount: function (el, close) {
        el.querySelectorAll('[data-edit-ch]').forEach(function (b) {
          b.addEventListener('click', function () { const id = b.dataset.editCh; close(); openChannelSettingsModal(g.id, id); });
        });
        el.querySelectorAll('[data-del-ch]').forEach(function (b) {
          b.addEventListener('click', function () { const id = b.dataset.delCh; close(); deleteChannelFlow(g.id, id); });
        });
        el.querySelectorAll('[data-add-ch]').forEach(function (b) {
          b.addEventListener('click', function () { const t = b.dataset.addCh; close(); openCreateChannelModal(t, g.id); });
        });
      }
    });
  }

  // =========================================================================
  // PROFILE
  // =========================================================================
  const STATUS_LABELS = { online: 'آنلاین', idle: 'غیرفعال', dnd: 'مزاحم نشوید', invisible: 'نامرئی' };

  function openProfileModal() {
    const u = currentUser();
    if (!u) return;
    const body =
      '<form id="profileForm" novalidate>' +
        '<div class="profile-head">' + U.avatarHTML(u, 'xl') +
          '<div><h3>' + U.esc(u.displayName) + '</h3><div class="p-tag">@' + U.esc(u.username) + '</div></div></div>' +
        '<div class="profile-id-row"><span>شناسه کاربری (ID):</span><code dir="ltr">' + U.esc(u.id) + '</code>' +
          '<button type="button" class="btn btn-soft btn-xs" data-action="copy-uid" data-uid="' + U.esc(u.id) + '">' + icon('copy', 13) + ' کپی</button></div>' +
        '<label class="field"><span>نام نمایشی</span><input name="displayName" maxlength="24" value="' + U.esc(u.displayName) + '" required></label>' +
        '<div class="field"><span>آواتار (ایموجی)</span>' + emojiGridHTML(U.AVATAR_EMOJIS, u.avatarEmoji || '🎧', 'emoji') + '</div>' +
        '<label class="field"><span>لینک عکس پروفایل (اختیاری)</span><input name="avatarUrl" type="url" dir="ltr" autocomplete="off" spellcheck="false" placeholder="https://example.com/photo.jpg" value="' + U.esc(u.avatarUrl || '') + '"></label>' +
        '<p class="form-hint" style="margin:-4px 0 10px">اگه لینک عکس بذاری، به‌جای ایموجی عکس خودت نمایش داده می‌شه.</p>' +
        '<label class="field"><span>تاریخ تولد (اختیاری)</span><input name="birthDate" type="date" dir="ltr" value="' + U.esc(u.birthDate || '') + '"></label>' +
        '<div class="field"><span>رنگ پروفایل</span>' + swatchHTML(u.color, 'color') + '</div>' +
        '<div class="field"><span>وضعیت</span><select name="status">' +
          ['online', 'idle', 'dnd', 'invisible'].map(function (s) {
            return '<option value="' + s + '" ' + (u.status === s ? 'selected' : '') + '>' + STATUS_LABELS[s] + '</option>';
          }).join('') + '</select></div>' +
        '<label class="field"><span>بیوگرافی کوتاه</span><textarea name="bio" maxlength="160" placeholder="یه جمله درباره خودت و سلیقه موسیقی‌ات بنویس…">' + U.esc(u.bio || '') + '</textarea></label>' +
        '<div class="form-error" id="pfErr" role="alert"></div>' +
        '<div style="display:flex;justify-content:flex-end"><button type="submit" class="btn btn-primary" id="pfSubmit">ذخیره پروفایل</button></div>' +
      '</form>' +
      '<div class="menu-sep" style="margin:18px 0 14px"></div>' +
      '<form id="passwordForm" novalidate>' +
        '<div class="modal-section-title" style="margin-top:0">' + icon('lock', 14) + ' تغییر رمز عبور</div>' +
        '<label class="field"><span>رمز عبور فعلی</span><input name="current" type="password" autocomplete="current-password" required></label>' +
        '<div class="field-row">' +
          '<label class="field"><span>رمز عبور جدید</span><input name="next" type="password" autocomplete="new-password" placeholder="حداقل ۶ نویسه" required></label>' +
          '<label class="field"><span>تکرار رمز جدید</span><input name="next2" type="password" autocomplete="new-password" required></label>' +
        '</div>' +
        '<div class="form-error" id="pwErr" role="alert"></div>' +
        '<div style="display:flex;justify-content:flex-end"><button type="submit" class="btn btn-soft" id="pwSubmit">تغییر رمز عبور</button></div>' +
      '</form>';
    U.openModal({
      title: 'پروفایل من', subtitle: 'اطلاعات حساب، آواتار و رمز عبور خودت رو مدیریت کن.', size: 'lg', body: body,
      footer: '<button type="button" class="btn btn-soft" id="pfTour">' + icon('info', 15) + ' راهنمای سایت</button>' +
        '<button type="button" class="btn btn-ghost" data-modal-close>بستن</button>',
      onMount: function (el, close) {
        bindEmoji(el); bindSwatches(el);
        const pft = el.querySelector('#pfTour');
        if (pft) pft.addEventListener('click', function () {
          close();
          if (MR.intro && MR.intro.startTour) MR.intro.startTour(true);
        });
        const pf = el.querySelector('#profileForm');
        pf.addEventListener('submit', async function (e) {
          e.preventDefault();
          const btn = el.querySelector('#pfSubmit'), err = el.querySelector('#pfErr');
          const fd = new FormData(pf);
          setBusy(btn, true, 'در حال ذخیره…'); formError(err, '');
          try {
            await db.updateProfile(db.currentUserId(), {
              displayName: fd.get('displayName'), avatarEmoji: fd.get('emoji'), color: fd.get('color'),
              status: fd.get('status'), bio: fd.get('bio'),
              avatarUrl: fd.get('avatarUrl'), birthDate: fd.get('birthDate')
            });
            close();
            MR.app.refreshAll();
            U.toast('پروفایل به‌روزرسانی شد.', 'success');
          } catch (ex) { formError(err, ex.message || 'ذخیره پروفایل ممکن نشد.'); setBusy(btn, false); }
        });
        const pwf = el.querySelector('#passwordForm');
        pwf.addEventListener('submit', async function (e) {
          e.preventDefault();
          const btn = el.querySelector('#pwSubmit'), err = el.querySelector('#pwErr');
          const fd = new FormData(pwf);
          const cur = String(fd.get('current') || ''), next = String(fd.get('next') || ''), next2 = String(fd.get('next2') || '');
          formError(err, '');
          if (next !== next2) { formError(err, 'رمزهای جدید یکسان نیستند.'); return; }
          setBusy(btn, true, 'در حال تغییر…');
          try {
            await db.changePassword(db.currentUserId(), cur, next);
            pwf.reset();
            U.toast('رمز عبور با موفقیت تغییر کرد.', 'success');
            setBusy(btn, false);
          } catch (ex) { formError(err, ex.message || 'تغییر رمز ممکن نشد.'); setBusy(btn, false); }
        });
      }
    });
  }

  function openUserProfileModal(userId) {
    const u = db.getUser(userId);
    if (!u) return;
    const uid = db.currentUserId();
    const g = appState().view === 'group' ? db.getGroup(appState().groupId) : null;
    const role = g ? db.roleOf(g, userId) : null;
    const status = MR.presence.statusOf(userId);
    const statusLabel = { online: 'آنلاین', idle: 'غیرفعال', dnd: 'مزاحم نشوید', offline: 'آفلاین' }[status] || 'آفلاین';
    let meta = '';
    if (role === 'owner') meta += '<span class="chip role-owner">' + icon('crown', 11) + ' مالک گروه</span>';
    else if (role === 'admin') meta += '<span class="chip role-admin">' + icon('shield', 11) + ' مدیر گروه</span>';
    else if (role === 'member') meta += '<span class="chip">' + icon('users', 11) + ' عضو گروه</span>';
    meta += '<span class="chip">' + icon('clock', 11) + ' کاربر از ' + U.timeAgo(u.createdAt || Date.now()) + '</span>';
    const birth = u.birthDate ? U.fmtBirthDate(u.birthDate) : '';
    const body =
      '<div class="profile-head">' + U.avatarHTML(u, 'xxl', { status: status }) +
        '<div><h3>' + U.esc(u.displayName) + '</h3><div class="p-tag">@' + U.esc(u.username) + '</div>' +
        '<div style="font-size:12px;color:var(--muted);margin-top:4px">' + statusLabel + (u.id === uid ? ' • این تویی!' : '') + '</div></div></div>' +
      '<div class="profile-bio">' + U.esc(u.bio || 'این کاربر هنوز بیوگرافی ننوشته.') + '</div>' +
      (birth ? '<div class="profile-birth">🎂 تاریخ تولد: ' + U.esc(birth) + '</div>' : '') +
      '<div class="profile-id-row"><span>شناسه کاربری (ID):</span><code dir="ltr">' + U.esc(u.id) + '</code>' +
        '<button type="button" class="btn btn-soft btn-xs" data-action="copy-uid" data-uid="' + U.esc(u.id) + '">' + icon('copy', 13) + ' کپی</button></div>' +
      '<div class="profile-meta">' + meta + '</div>';
    const isSelf = u.id === uid;
    U.openModal({
      title: 'پروفایل کاربر', size: 'sm', body: body,
      footer: (isSelf ? '' : '<button type="button" class="btn btn-primary" data-action="dm-with-user" data-user-id="' + U.esc(u.id) + '">' + icon('chat', 15) + ' پیام مستقیم</button>') +
        '<button type="button" class="btn ' + (isSelf ? 'btn-primary' : 'btn-ghost') + '" data-modal-close>بستن</button>'
    });
  }

  function openImageViewer(src, name) {
    U.openModal({
      title: name || 'تصویر پیام', size: 'lg',
      body: '<img src="' + src + '" alt="' + U.esc(name || '') + '" style="width:100%;height:auto;border-radius:12px;display:block;background:#1e1f22">',
      footer: '<button type="button" class="btn btn-ghost" data-modal-close>بستن</button>'
    });
  }

  MR.shell.openInviteModal = openInviteModal;
  MR.shell.openCreateGroupModal = openCreateGroupModal;
  MR.shell.openJoinCodeModal = openJoinCodeModal;
  MR.shell.openProfileModal = openProfileModal;
  MR.shell.openUserProfileModal = openUserProfileModal;
  MR.shell.pickEmoji = pickEmoji;
  MR.shell.openImageViewer = openImageViewer;
  MR.shell.openChannelSettingsModal = openChannelSettingsModal;
  MR.shell.openManageChannelsModal = openManageChannelsModal;
  MR.shell.openManageMembersModal = openManageMembersModal;
  MR.shell.openGroupMenu = openGroupMenu;
  MR.shell.deleteChannelFlow = deleteChannelFlow;

  // =========================================================================
  // ACTIONS
  // =========================================================================
  actions['go-home'] = function () { MR.app.goHome(); };
  actions['open-create-group'] = function () { openCreateGroupModal(); };
  actions['open-join-code'] = function () { openJoinCodeModal(''); };
  actions['open-group-menu'] = function () { openGroupMenu(); };
  actions['open-invite'] = function (el) { openInviteModal(el.dataset.groupId || appState().groupId); };
  actions['open-create-channel'] = function (el) { openCreateChannelModal(el.dataset.type || 'text'); };
  actions['open-profile'] = function () { openProfileModal(); };
  actions['open-user'] = function (el) { openUserProfileModal(el.dataset.userId); };
  actions['copy-uid'] = function (el) { U.copy(el.dataset.uid || '', 'شناسه کاربری کپی شد'); };
  actions['view-image'] = function (el) { openImageViewer(el.src, el.dataset.name || 'تصویر'); };
  actions['toggle-mute'] = function () {
    MR.player.toggleMute();
    updateVolumeUI();
    renderSidebar();
  };

  actions['select-group'] = function (el) {
    const gid = el.dataset.groupId;
    const g = db.getGroup(gid);
    const uid = db.currentUserId();
    if (!g) return;
    if (!g.members[uid]) { U.toast('اول باید عضو گروه بشی.', 'error'); return; }
    const st = appState();
    if (st.view === 'group' && st.groupId === gid) {
      // already in this group, just close drawers
      MR.app.closeMobileDrawers();
      return;
    }
    const chs = Object.keys(g.channels).map(function (id) { return g.channels[id]; });
    const first = chs.find(function (c) { return c.type === 'text'; }) || chs[0];
    MR.app.navigate(gid, first ? first.id : 'library');
  };

  actions['select-channel'] = function (el) {
    const key = el.dataset.channelKey;
    if (!key) return;
    MR.app.navigate(appState().groupId, key);
  };

  actions['join-group'] = async function (el) {
    const gid = el.dataset.groupId;
    try {
      const g = await db.joinGroup(gid, db.currentUserId());
      const chs = Object.keys(g.channels).map(function (id) { return g.channels[id]; });
      const first = chs.find(function (c) { return c.type === 'text'; }) || chs[0];
      MR.app.navigate(g.id, first ? first.id : 'library');
      U.toast('به گروه «' + g.name + '» پیوستی!', 'success');
    } catch (ex) { U.toast(ex.message || 'عضویت ممکن نشد.', 'error'); }
  };

  actions['logout'] = function () { MR.app.logout(); };
})();
