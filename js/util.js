(function () {
  const MR = (window.MR = window.MR || {});
  const U = (MR.util = {});

  const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  U.esc = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ESC[c]; });
  };

  U.uid = function (prefix) {
    return (prefix || 'id') + '_' + Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);
  };

  U.clamp = function (n, a, b) { return Math.max(a, Math.min(b, n)); };

  U.debounce = function (fn, ms) {
    let t;
    return function () {
      const args = arguments, ctx = this;
      clearTimeout(t);
      t = setTimeout(function () { fn.apply(ctx, args); }, ms);
    };
  };

  U.safeColor = function (c, fallback) {
    return /^#[0-9a-fA-F]{6}$/.test(String(c || '')) ? c : (fallback || '#5865F2');
  };

  U.COLORS = ['#5865F2', '#7C3AED', '#EB459E', '#ED4245', '#F59E0B', '#23A55A', '#0EA5E9', '#14B8A6', '#F97316', '#EC4899', '#8B5CF6', '#64748B'];
  U.GRADIENTS = [
    'linear-gradient(135deg,#5865F2,#8B5CF6)',
    'linear-gradient(135deg,#EC4899,#8B5CF6)',
    'linear-gradient(135deg,#F59E0B,#EF4444)',
    'linear-gradient(135deg,#10B981,#0EA5E9)',
    'linear-gradient(135deg,#06B6D4,#3B82F6)',
    'linear-gradient(135deg,#F43F5E,#F97316)',
    'linear-gradient(135deg,#8B5CF6,#06B6D4)',
    'linear-gradient(135deg,#84CC16,#14B8A6)'
  ];
  U.EMOJIS = ['🎧', '🎸', '🎹', '🎤', '🎵', '🎶', '🌃', '🌙', '☕', '🔥', '⚡', '💜', '🌸', '🚀', '🪩', '🎮', '🌊', '🍕', '🐺', '🦋', '👑', '💎', '🛸', '🎬'];
  U.AVATAR_EMOJIS = ['🎧', '🎸', '🎹', '🎤', '🎵', '🌙', '🔥', '⚡', '💜', '🌸', '🚀', '🪩', '🌊', '🦋', '👑', '💎', '🐺', '🍕', '😎', '🤖', '🦊', '🐼', '🎨', '✨'];
  U.REACTION_EMOJIS = ['👍', '❤️', '🔥', '😂', '🎉', '🤯', '👏', '🎧', '🎵', '😍', '🙌', '💯'];

  U.hashStr = function (str) {
    let h = 0;
    for (let i = 0; i < String(str).length; i++) h = ((h << 5) - h + String(str).charCodeAt(i)) | 0;
    return Math.abs(h);
  };

  U.pickCover = function (track) {
    if (track && typeof track.cover === 'number') return track.cover % U.GRADIENTS.length;
    return U.hashStr((track && (track.title || track.id)) || 'x') % U.GRADIENTS.length;
  };

  U.trackArt = function (track, extraCls) {
    const idx = U.pickCover(track || {});
    const emoji = (track && track.emoji) || '🎵';
    return '<span class="track-art ' + (extraCls || '') + '" style="background:' + U.GRADIENTS[idx] + '"><span>' + U.esc(emoji) + '</span></span>';
  };

  U.avatarHTML = function (user, size, opts) {
    opts = opts || {};
    const u = user || {};
    const color = U.safeColor(u.color);
    const emoji = u.avatarEmoji || (u.displayName || u.username || '?').trim().charAt(0) || '?';
    const cls = 'avatar avatar-' + (size || 'md') + (opts.cls ? ' ' + opts.cls : '');
    const dot = opts.status ? '<span class="status-dot st-' + opts.status + '" data-status-dot="' + U.esc(u.id || '') + '"></span>' : '';
    const img = u.avatarUrl ? '<img class="av-img" src="' + U.esc(u.avatarUrl) + '" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">' : '';
    return '<span class="' + cls + '" style="--av-bg:' + color + '">' + img + '<span class="av-emoji">' + U.esc(emoji) + '</span>' + dot + '</span>';
  };

  U.fmtBirthDate = function (ymd) {
    const s = String(ymd || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return '';
    try {
      const d = new Date(s + 'T00:00:00');
      if (isNaN(d.getTime())) return '';
      return d.toLocaleDateString('fa-IR', { year: 'numeric', month: 'long', day: 'numeric' });
    } catch (e) { return ''; }
  };

  U.groupIconHTML = function (group, size) {
    const g = group || {};
    const color = U.safeColor(g.color, '#5865F2');
    const icon = g.icon || (g.name || 'G').trim().charAt(0) || 'G';
    return '<span class="group-icon group-icon-' + (size || 'md') + '" style="--grp-bg:' + color + '">' + U.esc(icon) + '</span>';
  };

  U.fmtTime = function (sec) {
    if (sec == null || isNaN(sec) || !isFinite(sec) || sec < 0) return '0:00';
    sec = Math.floor(sec);
    const m = Math.floor(sec / 60), s = sec % 60;
    if (m >= 60) {
      const h = Math.floor(m / 60), mm = m % 60;
      return h + ':' + String(mm).padStart(2, '0') + ':' + String(s).padStart(2, '0');
    }
    return m + ':' + String(s).padStart(2, '0');
  };

  U.fmtDuration = function (sec) {
    if (!sec || !isFinite(sec)) return '--:--';
    return U.fmtTime(sec);
  };

  U.clockTime = function (ts) {
    try {
      return new Date(ts).toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' });
    } catch (e) { return ''; }
  };

  U.fullDate = function (ts) {
    try {
      return new Date(ts).toLocaleString('fa-IR', { year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    } catch (e) { return ''; }
  };

  U.timeAgo = function (ts) {
    const diff = Math.max(0, Date.now() - ts);
    const m = Math.floor(diff / 60000);
    if (m < 1) return 'همین حالا';
    if (m < 60) return m + ' دقیقه پیش';
    const h = Math.floor(m / 60);
    if (h < 24) return h + ' ساعت پیش';
    const d = Math.floor(h / 24);
    if (d === 1) return 'دیروز';
    if (d < 7) return d + ' روز پیش';
    try {
      return new Date(ts).toLocaleDateString('fa-IR', { month: 'short', day: 'numeric' });
    } catch (e) { return d + ' روز پیش'; }
  };

  U.dayLabel = function (ts) {
    const d = new Date(ts), now = new Date();
    const a = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    const b = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const diff = Math.round((b - a) / 86400000);
    if (diff === 0) return 'امروز';
    if (diff === 1) return 'دیروز';
    try { return d.toLocaleDateString('fa-IR', { year: 'numeric', month: 'long', day: 'numeric' }); }
    catch (e) { return ''; }
  };

  U.formatContent = function (text) {
    let s = U.esc(text || '');
    // inline code first so its contents are protected
    const codes = [];
    s = s.replace(/`([^`\n]+)`/g, function (_, code) {
      codes.push('<code class="inline-code">' + code + '</code>');
      return '\u0000C' + (codes.length - 1) + '\u0000';
    });
    s = s.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s).,!?]|$)/g, '$1<em>$2</em>');
    s = s.replace(/(https?:\/\/[^\s<]+[^\s<.,;:!?)\]])/g, '<a class="msg-link" href="$1" target="_blank" rel="noopener noreferrer">$1</a>');
    // mentions: usernames and display names known to the DB
    try {
      const db = MR.db && MR.db.get();
      if (db && db.users) {
        const names = [];
        Object.keys(db.users).forEach(function (id) {
          const u = db.users[id];
          if (u.username) names.push(u.username);
          if (u.displayName) names.push(u.displayName);
        });
        names.sort(function (a, b) { return b.length - a.length; });
        const re = new RegExp('@(' + names.map(function (n) { return n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }).join('|') + ')', 'g');
        s = s.replace(re, '<span class="mention">@$1</span>');
      }
    } catch (e) { /* ignore */ }
    s = s.replace(/\n/g, '<br>');
    s = s.replace(/\u0000C(\d+)\u0000/g, function (_, i) { return codes[Number(i)] || ''; });
    return s;
  };

  U.excerpt = function (text, len) {
    const t = String(text || '').replace(/\s+/g, ' ').trim();
    return t.length > (len || 80) ? t.slice(0, len || 80) + '…' : t;
  };

  // ---------- Toast ----------
  U.toast = function (message, type) {
    const root = document.getElementById('toastRoot');
    if (!root) return;
    const icons = { success: 'check', error: 'x', info: 'info', music: 'music' };
    const el = document.createElement('div');
    el.className = 'toast toast-' + (type || 'info');
    el.setAttribute('role', 'status');
    el.innerHTML = '<span class="toast-ico">' + MR.icon(icons[type] || 'info', 18) + '</span><span class="toast-msg">' + U.esc(message) + '</span>';
    root.appendChild(el);
    setTimeout(function () { el.classList.add('out'); }, 3400);
    setTimeout(function () { el.remove(); }, 3900);
  };

  // ---------- Modal stack ----------
  const stack = [];
  function syncBody() { document.body.classList.toggle('modal-open', stack.length > 0); }

  U.openModal = function (opts) {
    opts = opts || {};
    const root = document.getElementById('modalRoot');
    if (!root) return null;
    const wrap = document.createElement('div');
    wrap.className = 'modal-layer';
    const dismissible = opts.dismissible !== false;
    wrap.innerHTML =
      '<div class="modal-backdrop" data-modal-backdrop></div>' +
      '<div class="modal-card modal-' + (opts.size || 'md') + '" role="dialog" aria-modal="true">' +
        '<div class="modal-head">' +
          '<div class="modal-title-wrap"><h3 class="modal-title">' + U.esc(opts.title || '') + '</h3>' +
            (opts.subtitle ? '<p class="modal-sub">' + U.esc(opts.subtitle) + '</p>' : '') +
          '</div>' +
          (dismissible ? '<button type="button" class="icon-btn modal-close" data-modal-close aria-label="بستن">' + MR.icon('x', 20) + '</button>' : '') +
        '</div>' +
        '<div class="modal-body">' + (opts.body || '') + '</div>' +
        (opts.footer ? '<div class="modal-foot">' + opts.footer + '</div>' : '') +
      '</div>';
    root.appendChild(wrap);
    stack.push(wrap);
    syncBody();
    requestAnimationFrame(function () { wrap.classList.add('show'); });

    function close() {
      const idx = stack.indexOf(wrap);
      if (idx === -1) return;
      stack.splice(idx, 1);
      wrap.classList.remove('show');
      wrap.classList.add('closing');
      setTimeout(function () { wrap.remove(); syncBody(); }, 160);
      document.removeEventListener('keydown', onKey);
      if (typeof opts.onClose === 'function') opts.onClose();
    }
    function onKey(e) {
      if (e.key === 'Escape' && dismissible && stack[stack.length - 1] === wrap) {
        e.preventDefault();
        close();
      }
    }
    document.addEventListener('keydown', onKey);
    wrap.querySelectorAll('[data-modal-close]').forEach(function (b) { b.addEventListener('click', close); });
    const backdrop = wrap.querySelector('[data-modal-backdrop]');
    if (backdrop && dismissible) backdrop.addEventListener('click', close);
    if (typeof opts.onMount === 'function') opts.onMount(wrap, close);
    const focusEl = wrap.querySelector('[autofocus], input:not([type=hidden]):not([disabled]), textarea, select');
    if (focusEl) setTimeout(function () { try { focusEl.focus(); } catch (e) {} }, 80);
    return { el: wrap, close: close };
  };

  U.closeTopModal = function () {
    const top = stack[stack.length - 1];
    if (!top) return;
    const btn = top.querySelector('[data-modal-close]');
    if (btn) btn.click();
    else {
      stack.pop();
      top.remove();
      syncBody();
    }
  };

  U.confirm = function (opts) {
    opts = opts || {};
    return new Promise(function (resolve) {
      let done = false;
      function finish(val) {
        if (done) return;
        done = true;
        resolve(val);
      }
      U.openModal({
        title: opts.title || 'مطمئنی؟',
        size: 'sm',
        body: '<p class="confirm-text">' + U.esc(opts.message || '') + '</p>',
        footer:
          '<button type="button" class="btn btn-ghost" data-confirm-no>انصراف</button>' +
          '<button type="button" class="btn ' + (opts.danger ? 'btn-danger' : 'btn-primary') + '" data-confirm-yes>' + U.esc(opts.confirmText || 'تأیید') + '</button>',
        onClose: function () { finish(false); },
        onMount: function (el, close) {
          el.querySelector('[data-confirm-no]').addEventListener('click', function () { finish(false); close(); });
          el.querySelector('[data-confirm-yes]').addEventListener('click', function () { finish(true); close(); });
        }
      });
    });
  };

  U.copy = function (text, msg) {
    const done = function () { U.toast(msg || 'کپی شد', 'success'); };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done).catch(function () { fallbackCopy(text); done(); });
    } else {
      fallbackCopy(text); done();
    }
  };
  function fallbackCopy(text) {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    } catch (e) { /* ignore */ }
  }

  U.inviteUrl = function (code) {
    const base = location.origin + location.pathname;
    return base + '?invite=' + encodeURIComponent(code);
  };

  U.parseQuery = function () {
    const out = {};
    try {
      new URLSearchParams(location.search).forEach(function (v, k) { out[k] = v; });
    } catch (e) { /* ignore */ }
    return out;
  };

  U.debounce;
})();
