(function () {
  const MR = (window.MR = window.MR || {});
  const TOUR_KEY = 'hamahang_tour_v1';
  const SPLASH_BTN_DELAY = 2000;
  const SPLASH_TOTAL = 10000;

  const TOUR_STEPS = [
    {
      icon: '🎧', title: 'سلام! من «نُت» هستم، راهنمای هم‌آهنگ',
      text: 'اینجا یک فضای موسیقی گروهی است؛ گروه می‌سازی یا به گروه‌های عمومی می‌پیوندی، با دوست‌ها چت می‌کنی و با هم موسیقی گوش می‌دهید.'
    },
    {
      icon: '🌐', title: 'گروه‌های عمومی و خصوصی',
      text: 'گروه عمومی را همه می‌توانند پیدا کنند و عضو شوند؛ گروه خصوصی فقط با کد یا لینک دعوت باز می‌شود. هر گروه کانال‌های متنی و استیج زنده دارد.'
    },
    {
      icon: '🎙️', title: 'استیج پخش زنده',
      text: 'وارد استیج شو و یک آهنگ را پخش کن؛ برای شروع همگام تا ۲.۵ ثانیه صبر می‌شود تا همه هم‌زمان بشنوند و با دکمهٔ «واگذاری پخش» می‌توانی کنترل پخش را به عضو دیگری بدهی. واکنش‌های زنده هم که جای خود دارد.'
    },
    {
      icon: '🎵', title: 'کتابخانه، پلی‌لیست و پلیر کامل',
      text: 'آهنگ‌ها را با لینک یا فایل آپلود اضافه کن، پلی‌لیست بساز و با پلیر کامل (صف پخش، تصادفی، تکرار، سرعت، صدا و دکمهٔ BOOST برای تقویت صدا) گوش بده.'
    },
    {
      icon: '💬', title: 'چت زنده و مدیریت گروه',
      text: 'پیام، ری‌اکشن، پاسخ، ویرایش و سنجاق؛ مالک و مدیران گروه هم می‌توانند اعضا را مدیریت و نقش‌ها را عوض کنند.'
    },
    {
      icon: '🎥', title: 'بخش جدید «دیدار» — جلسهٔ صوتی/تصویری',
      text: 'از آیکن دوربین در نوار کناری، جلسهٔ زنده بساز یا با کد وارد شو: تماس صوتی و تصویری، اشتراک صفحه، بالا بردن دست و گفتگوی متنی. در کارت خودت میکروفون، Denoise، Voice Boost و بهبود کیفیت صدا را تنظیم می‌کنی؛ صدای هر عضو را جدا کم/زیاد یا بی‌صدا می‌کنی و میزبان می‌تواند میکروفون‌ها را قطع یا عضو را اخراج کند. کیفیت اتصال هر نفر با نقطهٔ سبز/زرد/قرمز نشان داده می‌شود.'
    },
    {
      icon: '🎮', title: 'حالت گیمینگ',
      text: 'دکمهٔ دسته‌بازی در پایین نوار کناری را بزن تا مصرف اینترنت و حافظهٔ سایت کم شود و افکت‌های سنگین خاموش شوند؛ همهٔ امکانات فعال می‌مانند و هر وقت خواستی خاموشش می‌کنی.'
    },
    {
      icon: '✨', title: 'همه‌چیز آماده است!',
      text: 'الان وارد شو یا حساب تازه بساز. برای امتحان سریع، حساب نمایشی nova با رمز demo123 هم آماده است. خوش آمدی! 🎶'
    }
  ];

  // -------------------------------------------------------------------------
  // SPLASH (3D space loader before the login page)
  // -------------------------------------------------------------------------
  let splashEl = null;
  let canvas = null;
  let ctx = null;
  let rafId = 0;
  let splashRunning = false;
  let lastTs = 0;
  let viewW = 0, viewH = 0;
  let particles = [];
  let revealTimer = 0;
  let autoTimer = 0;
  let splashResolve = null;

  function createSplash() {
    const el = document.createElement('div');
    el.id = 'splash';
    el.className = 'splash';
    el.setAttribute('aria-hidden', 'true');
    el.innerHTML =
      '<canvas class="splash-canvas" id="splashCanvas"></canvas>' +
      '<div class="splash-aurora" aria-hidden="true"><span class="sa sa1"></span><span class="sa sa2"></span><span class="sa sa3"></span><span class="sa sa4"></span></div>' +
      '<div class="splash-scene" aria-hidden="true">' +
        '<div class="splash-ring ring1"></div><div class="splash-ring ring2"></div><div class="splash-ring ring3"></div>' +
        '<div class="splash-cube cube1"><i></i><i></i><i></i><i></i><i></i><i></i></div>' +
        '<div class="splash-cube cube2"><i></i><i></i><i></i><i></i><i></i><i></i></div>' +
        '<div class="splash-orb orb1"></div><div class="splash-orb orb2"></div><div class="splash-orb orb3"></div>' +
        '<div class="splash-note sn1">🎵</div><div class="splash-note sn2">🎧</div><div class="splash-note sn3">🎸</div>' +
        '<div class="splash-note sn4">🎹</div><div class="splash-note sn5">🎶</div><div class="splash-note sn6">🎤</div>' +
      '</div>' +
      '<div class="splash-content">' +
        '<div class="splash-logo"><span class="splash-mark">♪</span><span class="splash-title">هم<em>آهنگ</em></span></div>' +
        '<div class="splash-sub">فضای موسیقی گروهی — استیج زنده، چت، کتابخانه و پلی‌لیست</div>' +
        '<div class="splash-bar"><span></span></div>' +
        '<button type="button" class="splash-enter" id="splashEnter"><span>ورود به سایت</span></button>' +
      '</div>';
    document.body.appendChild(el);
    return el;
  }

  function resizeCanvas() {
    if (!canvas || !ctx) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = window.innerWidth, h = window.innerHeight;
    viewW = w; viewH = h;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    canvas.style.width = w + 'px';
    canvas.style.height = h + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function newStar(initial) {
    const colors = ['255,255,255', '165,180,252', '244,114,182', '34,211,238', '250,204,21', '167,139,250'];
    return {
      x: (Math.random() - 0.5) * 2.3,
      y: (Math.random() - 0.5) * 2.3,
      z: initial ? Math.random() * 1.9 + 0.15 : 1.95,
      c: colors[Math.floor(Math.random() * colors.length)],
      r: Math.random() * 1.7 + 0.5
    };
  }

  function drawStars(dt) {
    if (!ctx) return;
    const w = viewW, h = viewH, cx = w / 2, cy = h / 2;
    ctx.clearRect(0, 0, w, h);
    const speed = 0.26;
    for (let i = 0; i < particles.length; i++) {
      let p = particles[i];
      p.z -= speed * dt;
      if (p.z <= 0.07) { p = particles[i] = newStar(false); }
      const k = 1 / p.z;
      const sx = cx + p.x * k * w * 0.44;
      const sy = cy + p.y * k * h * 0.44;
      if (sx < -60 || sx > w + 60 || sy < -60 || sy > h + 60) continue;
      const size = Math.min(5.5, p.r * k * 1.15);
      const alpha = Math.max(0, Math.min(1, (2.05 - p.z) / 1.25));
      const pk = 1 / (p.z + speed * dt * 2.6 + 0.0001);
      const px = cx + p.x * pk * w * 0.44;
      const py = cy + p.y * pk * h * 0.44;
      ctx.strokeStyle = 'rgba(' + p.c + ',' + (alpha * 0.55).toFixed(3) + ')';
      ctx.lineWidth = Math.max(0.6, size * 0.75);
      ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(sx, sy); ctx.stroke();
      ctx.fillStyle = 'rgba(' + p.c + ',' + alpha.toFixed(3) + ')';
      ctx.beginPath(); ctx.arc(sx, sy, Math.max(0.4, size), 0, Math.PI * 2); ctx.fill();
    }
  }

  function tick(ts) {
    if (!splashRunning) return;
    if (!lastTs) lastTs = ts;
    const dt = Math.min(0.05, Math.max(0.001, (ts - lastTs) / 1000));
    lastTs = ts;
    drawStars(dt);
    rafId = requestAnimationFrame(tick);
  }

  function startStars() {
    if (!canvas) {
      canvas = splashEl.querySelector('#splashCanvas');
      ctx = canvas.getContext('2d');
      window.addEventListener('resize', function () { if (splashRunning) resizeCanvas(); });
    }
    resizeCanvas();
    particles = [];
    const count = Math.min(280, Math.max(150, Math.round((viewW * viewH) / 6500)));
    for (let i = 0; i < count; i++) particles.push(newStar(true));
    splashRunning = true;
    lastTs = 0;
    cancelAnimationFrame(rafId);
    rafId = requestAnimationFrame(tick);
  }

  function stopStars() {
    splashRunning = false;
    cancelAnimationFrame(rafId);
  }

  function start() {
    if (!splashEl) splashEl = createSplash();
    clearTimeout(revealTimer);
    clearTimeout(autoTimer);
    splashEl.style.display = '';
    splashEl.classList.remove('leave', 'ready');
    splashEl.classList.add('show');
    const btn = splashEl.querySelector('#splashEnter');
    if (btn && !btn._bound) {
      btn._bound = true;
      btn.addEventListener('click', function () { finishSplash(); });
    }
    startStars();
    revealTimer = setTimeout(function () {
      if (btn) btn.classList.add('visible');
      if (splashEl) splashEl.classList.add('ready');
    }, SPLASH_BTN_DELAY);
    return new Promise(function (resolve) {
      splashResolve = resolve;
      autoTimer = setTimeout(function () { finishSplash(); }, SPLASH_TOTAL);
    });
  }

  function completeSplash() {
    if (splashResolve) {
      const r = splashResolve;
      splashResolve = null;
      r();
    }
  }

  function finishSplash() {
    if (!splashEl || splashEl.classList.contains('leave')) { completeSplash(); return; }
    clearTimeout(revealTimer);
    clearTimeout(autoTimer);
    stopStars();
    splashEl.classList.add('leave');
    setTimeout(function () {
      if (!splashEl) return;
      splashEl.style.display = 'none';
      splashEl.classList.remove('show', 'leave', 'ready');
      completeSplash();
    }, 760);
  }

  function hideNow() {
    if (!splashEl) { completeSplash(); return; }
    clearTimeout(revealTimer);
    clearTimeout(autoTimer);
    stopStars();
    splashEl.style.display = 'none';
    splashEl.classList.remove('show', 'leave', 'ready');
    completeSplash();
  }

  // -------------------------------------------------------------------------
  // TOUR (guide character on the login page)
  // -------------------------------------------------------------------------
  let tourEl = null;
  let tourStep = 0;
  let tourOpen = false;

  function buildTour() {
    if (tourEl) return tourEl;
    const el = document.createElement('div');
    el.id = 'tour';
    el.className = 'tour-layer hidden';
    el.innerHTML =
      '<div class="tour-backdrop" data-tour-skip></div>' +
      '<div class="tour-wrap" role="dialog" aria-modal="true" aria-label="معرفی سایت هم‌آهنگ">' +
        '<div class="tour-char" id="tourChar">' +
          '<div class="tour-glow"></div>' +
          '<div class="tour-body">' +
            '<span class="tour-ring"></span>' +
            '<span class="tour-face" id="tourFace">🎧</span>' +
          '</div>' +
          '<span class="tour-spark ts1">✦</span><span class="tour-spark ts2">✦</span><span class="tour-spark ts3">♪</span>' +
        '</div>' +
        '<div class="tour-bubble" id="tourBubble">' +
          '<div class="tour-bubble-head"><span class="tour-badge">راهنمای هم‌آهنگ</span><span class="tour-count" id="tourCount"></span></div>' +
          '<h3 id="tourTitle"></h3>' +
          '<p id="tourText"></p>' +
          '<div class="tour-dots" id="tourDots"></div>' +
          '<div class="tour-actions">' +
            '<button type="button" class="btn btn-primary tour-next" id="tourNext">ادامه توضیحات</button>' +
            '<button type="button" class="btn btn-ghost tour-skip" id="tourSkip">نیاز به توضیح نیست</button>' +
          '</div>' +
        '</div>' +
      '</div>';
    document.body.appendChild(el);
    tourEl = el;
    el.querySelector('#tourNext').addEventListener('click', function () { nextTourStep(); });
    el.querySelector('#tourSkip').addEventListener('click', function () { closeTour(); });
    const backdrop = el.querySelector('.tour-backdrop');
    if (backdrop) backdrop.addEventListener('click', function () { closeTour(); });
    const char = el.querySelector('#tourChar');
    if (char) char.addEventListener('animationend', function () { char.classList.remove('hop'); });
    return el;
  }

  function renderTourStep() {
    if (!tourEl) return;
    const step = TOUR_STEPS[tourStep];
    const face = tourEl.querySelector('#tourFace');
    const title = tourEl.querySelector('#tourTitle');
    const text = tourEl.querySelector('#tourText');
    const nextBtn = tourEl.querySelector('#tourNext');
    const count = tourEl.querySelector('#tourCount');
    const dots = tourEl.querySelector('#tourDots');
    const bubble = tourEl.querySelector('#tourBubble');
    const char = tourEl.querySelector('#tourChar');
    const last = tourStep === TOUR_STEPS.length - 1;

    if (face) face.textContent = step.icon;
    if (title) title.textContent = step.title;
    if (text) text.textContent = step.text;
    if (nextBtn) nextBtn.textContent = last ? 'پایان توضیحات' : 'ادامه توضیحات';
    if (count) count.textContent = (tourStep + 1) + ' / ' + TOUR_STEPS.length;
    if (dots) {
      let d = '';
      for (let i = 0; i < TOUR_STEPS.length; i++) d += '<span class="' + (i === tourStep ? 'active' : '') + '"></span>';
      dots.innerHTML = d;
    }
    if (bubble) {
      bubble.classList.remove('pop');
      void bubble.offsetWidth;
      bubble.classList.add('pop');
    }
    if (char) {
      char.classList.remove('hop');
      void char.offsetWidth;
      char.classList.add('hop');
    }
  }

  function nextTourStep() {
    if (tourStep >= TOUR_STEPS.length - 1) { closeTour(); return; }
    tourStep++;
    renderTourStep();
  }

  let closeTimer = 0;

  // راهنمای سایت همیشه در صفحهٔ ورود نشان داده می‌شود و از دکمهٔ «راهنمای سایت» هم دوباره باز می‌شود
  function startTour(force) {
    buildTour();
    if (tourOpen && !force) return;
    clearTimeout(closeTimer);
    tourStep = 0;
    tourOpen = true;
    tourEl.classList.remove('hidden', 'closing', 'show');
    renderTourStep();
    requestAnimationFrame(function () {
      requestAnimationFrame(function () { if (tourEl && tourOpen) tourEl.classList.add('show'); });
    });
  }

  function closeTour() {
    if (!tourEl || !tourOpen) return;
    tourOpen = false;
    try { sessionStorage.setItem(TOUR_KEY, '1'); } catch (e) { /* ignore */ }
    tourEl.classList.remove('show');
    tourEl.classList.add('closing');
    clearTimeout(closeTimer);
    closeTimer = setTimeout(function () {
      if (!tourEl) return;
      tourEl.classList.add('hidden');
      tourEl.classList.remove('closing');
    }, 460);
  }

  function isTourOpen() { return tourOpen; }

  if (MR.actions) {
    MR.actions['open-tour'] = function () { startTour(true); };
  }

  MR.intro = {
    start: start,
    hideNow: hideNow,
    finishSplash: finishSplash,
    startTour: startTour,
    closeTour: closeTour,
    isTourOpen: isTourOpen,
    TOUR_STEPS: TOUR_STEPS
  };
})();
