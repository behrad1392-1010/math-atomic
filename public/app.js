// app.js — «کهکشان ریاضی»: هر کلاس یک صورت فلکی، هر فرمول تأییدشده یک ستاره
(() => {
  // آدرس بک‌اند: محلی = همان دامنه؛ روی GitHub Pages = سرویس Render
  const RENDER_API = "https://math-galaxy-api.onrender.com"; // ← بعد از ساخت سرویس Render اینجا را تنظیم کن
  const isPages = /(^|\.)github\.io$/.test(location.hostname);
  const API_BASE = (typeof window !== "undefined" && window.MG_API_BASE) || (isPages ? RENDER_API : "");
  const canvas = document.getElementById("galaxy");
  const ctx = canvas.getContext("2d");

  let W = 0, H = 0, DPR = 1;

  // ---------- وضعیت ----------
  const state = {
    classes: [],
    formulas: [],
    token: localStorage.getItem("mg_token") || "",
    teacher: false,
    selectedClass: null, // id کلاس انتخابشده از چیپ‌ها
    query: "",
    hovered: null, // ستاره زیر نشانگر
    clusters: [], // layout: {cls, x, y, stars:[]}
    bgStars: [],
    meteors: [],
  };

  // ---------- ابزار ----------
  const $ = (id) => document.getElementById(id);
  const show = (el) => el.classList.remove("hidden");
  const hide = (el) => el.classList.add("hidden");

  function toast(text, ms = 2600) {
    const t = $("toast");
    t.textContent = text;
    show(t);
    clearTimeout(t._timer);
    t._timer = setTimeout(() => hide(t), ms);
  }

  async function api(path, options = {}) {
    const headers = { "Content-Type": "application/json" };
    if (state.token) headers.Authorization = "Bearer " + state.token;
    const res = await fetch(API_BASE + path, { ...options, headers });
    if (res.status === 401) {
      // توکن منقضی؟ پاکسازی
      if (state.token && path !== "/api/auth/teacher-login") {
        state.token = "";
        state.teacher = false;
        localStorage.removeItem("mg_token");
        updateAdminBtn();
      }
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error || "دسترسی لازم است");
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || "خطای ناشناخته");
    return data;
  }

  function classColor(id) {
    const hue = (Number(id) * 47 + 18) % 360;
    return `hsl(${hue}, 85%, 70%)`;
  }

  // تولید اعداد شبه‌تصادفی ثابت از روی seed (برای جای ستاره‌ها)
  function mulberry32(seed) {
    let t = seed >>> 0;
    return () => {
      t = (t + 0x6d2b79f5) >>> 0;
      let r = Math.imul(t ^ (t >>> 15), 1 | t);
      r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
      return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
    };
  }

  // ---------- داده ----------
  async function loadAll() {
    const [c, f] = await Promise.all([api("/api/classes"), api("/api/formulas")]);
    state.classes = c.classes;
    state.formulas = f.formulas;
    layout();
    renderChips();
    updateHint();
  }

  // ---------- چیدمان کهکشان ----------
  function layout() {
    const n = state.classes.length;
    // ناحیه امن: پایین هدر/چیپ‌ها (زنده اندازهگیری میشود) و بالای فوتر
    const hintEl = document.querySelector(".hint");
    const headerBottom = hintEl ? hintEl.getBoundingClientRect().bottom : 200;
    state.headerBottom = headerBottom; // برای محدودیت tooltip
    const topPad = headerBottom + 30;
    const bottomPad = 95;
    const sidePad = 60;
    const cx = W / 2;
    const clusterR = Math.min(70, Math.max(46, 70 - n * 2));
    // برچسب زیر صورت فلکی باید جا داشته باشد
    const yMin = Math.min(topPad + clusterR * 0.7, H * 0.45);
    const yMax = Math.max(yMin, H - bottomPad - 40);
    const cy = yMin + (yMax - yMin) / 2;
    const R = n > 1 ? Math.max(55, Math.min(W * 0.34, (yMax - yMin) / 2 * 0.95)) : 0;
    const clampX = (x) => Math.min(Math.max(x, sidePad + clusterR * 0.5), W - sidePad - clusterR * 0.5);
    const clampY = (y) => Math.min(Math.max(y, yMin), yMax);
    state.clusters = state.classes.map((cls, i) => {
      const angle = n > 1 ? (i / n) * Math.PI * 2 - Math.PI / 2 : 0;
      // کل مرکز صورت فلکی داخل ناحیه امن نگه داشته میشود (جلوی رفتن زیر هدر/لبهها)
      const cluster = {
        cls,
        x: clampX(cx + Math.cos(angle) * R),
        y: clampY(cy + Math.sin(angle) * R),
        stars: [],
      };
      const rand = mulberry32(Number(cls.id) * 9973 + 7);
      const placed = [];
      for (const f of state.formulas.filter((f) => Number(f.class_id) === Number(cls.id))) {
        // نمونه‌گیری ردی: حداقل فاصله ۲۶px تا ستارههای قبلی (جلوی همپوشانی و چشمک‌زدن عجیب)
        let a = 0, r = 0, ok = false;
        for (let tryN = 0; tryN < 50; tryN++) {
          a = rand() * Math.PI * 2;
          r = Math.sqrt(rand()) * clusterR;
          const px = Math.cos(a) * r, py = Math.sin(a) * r;
          if (placed.every((p) => Math.hypot(p[0] - px, p[1] - py) >= 26)) {
            placed.push([px, py]);
            ok = true;
            break;
          }
        }
        if (!ok) { // اگر جا نشد، بیرونیترین نقطه با فاصله کمی بیشتر
          a = rand() * Math.PI * 2;
          r = clusterR + 14;
          placed.push([Math.cos(a) * r, Math.sin(a) * r]);
        }
        cluster.stars.push({
          f,
          lx: Math.cos(a) * r,
          ly: Math.sin(a) * r,
          x: 0, y: 0,
          phase: rand() * Math.PI * 2,
          r: 3.4 + rand() * 2.2,
          born: 0, // زمان مشتعل شدن (برای انیمیشن)
        });
      }
      // مرتب‌سازی برای خطوط صورت فلکی
      cluster.stars.sort((a, b) => Math.atan2(a.ly, a.lx) - Math.atan2(b.ly, b.lx));
      return cluster;
    });
    // جای ستاره‌ها را نهایی کن
    for (const c of state.clusters) {
      for (const s of c.stars) {
        s.x = c.x + s.lx;
        s.y = c.y + s.ly;
      }
    }
    state.hovered = null; // بعد از تغییر اندازه، نشانگر قدیمی باطل میشود
  }

  // ستاره پس از تأیید باید «مشتعل» شود
  function igniteStar(formulaId) {
    for (const c of state.clusters) {
      for (const s of c.stars) {
        if (Number(s.f.id) === Number(formulaId)) s.born = performance.now();
      }
    }
  }

  // ---------- پس‌زمینه ----------
  function initBg() {
    state.bgStars = Array.from({ length: 170 }, () => ({
      x: Math.random(),
      y: Math.random(),
      r: 0.4 + Math.random() * 1.4,
      phase: Math.random() * Math.PI * 2,
      speed: 0.5 + Math.random() * 1.5,
    }));
  }

  // ---------- رسم ----------
  function resize() {
    DPR = Math.min(window.devicePixelRatio || 1, 2);
    W = window.innerWidth;
    H = window.innerHeight;
    canvas.width = W * DPR;
    canvas.height = H * DPR;
    canvas.style.width = W + "px";
    canvas.style.height = H + "px";
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    layout();
  }

  function starAlpha(s) {
    // فیلتر کلاس
    if (state.selectedClass && Number(clsId(s)) !== Number(state.selectedClass)) return 0.07;
    // فیلتر جستجو
    if (state.query) {
      const hay = (s.f.formula + " " + (s.f.explanation || "") + " " + (clsName(s) || "")).toLowerCase();
      return hay.includes(state.query) ? 1 : 0.07;
    }
    return 1;
  }

  function clsId(s) {
    return s.f.class_id;
  }
  function clsName(s) {
    const c = state.classes.find((c) => Number(c.id) === Number(s.f.class_id));
    return c ? c.name : "";
  }

  // ---------- راهنمای شناور ستاره ----------
  function updateStarTip() {
    const tip = $("star-tip");
    const s = state.hovered;
    const anyModal = document.querySelector(".overlay:not(.hidden)");
    if (!s || starAlpha(s) < 0.5 || anyModal) {
      if (!tip.classList.contains("hidden")) hide(tip);
      state.tipStar = null;
      return;
    }
    if (state.tipStar !== s) {
      state.tipStar = s;
      tip.innerHTML = "";
      const cls = state.classes.find((c) => Number(c.id) === Number(s.f.class_id));
      const badge = document.createElement("div");
      badge.className = "st-class";
      badge.textContent = (cls ? cls.name : "") + (s.f.status !== "confirmed" ? " · در انتظار تأیید ✓" : "");
      if (cls) badge.style.color = classColor(cls.id);
      const fm = document.createElement("div");
      fm.className = "st-formula";
      renderMath(fm, s.f.formula);
      const desc = document.createElement("div");
      desc.className = "st-desc";
      desc.textContent = s.f.explanation || "برای دیدن جزئیات و اثبات، کلیک کن";
      const cta = document.createElement("div");
      cta.className = "st-cta";
      cta.textContent = "برای دیدن کامل، کلیک کن ✦";
      tip.append(badge, fm, desc, cta);
      show(tip);
    }
    // جایگذاری کنار ستاره با رعایت لبه‌ها و هدر
    const tw = tip.offsetWidth, th = tip.offsetHeight;
    let tx = s.x + 20, ty = s.y - th / 2;
    if (tx + tw > W - 8) tx = s.x - 20 - tw;
    const topLimit = (state.headerBottom || 0) + 6;
    if (ty < topLimit) ty = s.y + 26;
    if (ty + th > H - 46) ty = Math.max(topLimit, s.y - th - 20);
    tx = Math.max(8, tx);
    tip.style.transform = `translate(${Math.round(tx)}px, ${Math.round(ty)}px)`;
  }

  function draw(t) {
    ctx.clearRect(0, 0, W, H);

    // ستاره‌های پس‌زمینه
    for (const b of state.bgStars) {
      const tw = 0.35 + 0.35 * Math.sin(t / 600 * b.speed + b.phase);
      ctx.globalAlpha = tw;
      ctx.fillStyle = "#cdd6ff";
      ctx.beginPath();
      ctx.arc(b.x * W, b.y * H, b.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // شهاب‌سنگ‌ها
    for (const m of state.meteors) {
      const p = (t - m.start) / m.life;
      if (p > 1) continue;
      const x = m.x + m.vx * p * 300;
      const y = m.y + m.vy * p * 300;
      const g = ctx.createLinearGradient(x, y, x - m.vx * 70, y - m.vy * 70);
      g.addColorStop(0, `rgba(255,255,255,${0.9 * (1 - p)})`);
      g.addColorStop(1, "rgba(255,255,255,0)");
      ctx.strokeStyle = g;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x - m.vx * 70, y - m.vy * 70);
      ctx.stroke();
    }
    state.meteors = state.meteors.filter((m) => t - m.start < m.life);

    // صورت‌های فلکی (کلاس‌ها)
    for (const c of state.clusters) {
      const dim = state.selectedClass && Number(c.cls.id) !== Number(state.selectedClass) ? 0.15 : 1;
      const color = classColor(c.cls.id);

      // سحابی
      const neb = ctx.createRadialGradient(c.x, c.y, 0, c.x, c.y, 130);
      neb.addColorStop(0, hexA(color, 0.13 * dim));
      neb.addColorStop(1, hexA(color, 0));
      ctx.fillStyle = neb;
      ctx.beginPath();
      ctx.arc(c.x, c.y, 130, 0, Math.PI * 2);
      ctx.fill();

      // خطوط صورت فلکی — فقط بین ستارههای قابل دیدن
      const vis = c.stars.filter((s) => starAlpha(s) >= 0.5);
      if (vis.length > 1) {
        ctx.strokeStyle = hexA(color, 0.16 * dim);
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (let i = 1; i < vis.length; i++) {
          ctx.moveTo(vis[i - 1].x, vis[i - 1].y);
          ctx.lineTo(vis[i].x, vis[i].y);
        }
        if (vis.length > 2) {
          const last = vis[vis.length - 1], first = vis[0];
          ctx.moveTo(last.x, last.y);
          ctx.lineTo(first.x, first.y);
        }
        ctx.stroke();
      }

      // برچسب کلاس (صورت فلکی خالی کمرنگتر است)
      ctx.globalAlpha = (c.stars.length ? 0.85 : 0.45) * dim;
      ctx.fillStyle = "#e8ecff";
      ctx.font = "600 14px Vazirmatn, Tahoma, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(c.cls.name, c.x, c.y + 118);
      if (!c.stars.length) {
        ctx.globalAlpha = 0.5 * dim;
        ctx.font = "400 11px Vazirmatn, Tahoma, sans-serif";
        ctx.fillStyle = "#9aa3c7";
        ctx.fillText("هنوز ستاره‌ای ندارد", c.x, c.y + 136);
      }
      ctx.globalAlpha = 1;

      // ستاره‌های فرمول
      for (const s of c.stars) {
        drawStar(s, t, color, dim);
      }
    }

    // راهنمای شناور ستاره (DOM با KaTeX — زیباتر از متن خام)
    updateStarTip();

    requestAnimationFrame(draw);
  }

  function drawStar(s, t, color, dim) {
    const alpha = starAlpha(s) * dim;
    if (alpha <= 0.05) return;

    // انیمیشن مشتعل شدن
    let ignite = 1;
    if (s.born) {
      const p = (t - s.born) / 1100;
      if (p >= 1) s.born = 0;
      else ignite = Math.min(1, p * 1.6);
      // موج انفجار
      if (p < 1) {
        ctx.strokeStyle = `rgba(255,215,106,${(1 - p) * 0.8})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(s.x, s.y, 6 + p * 46, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    const pending = s.f.status !== "confirmed";
    const tw = 0.8 + 0.2 * Math.sin(t / 320 + s.phase);
    const hover = state.hovered === s ? 1.6 : 1;
    const r = s.r * tw * hover * ignite;
    const main = pending ? "#ff8f6b" : color;

    // هاله
    const glow = ctx.createRadialGradient(s.x, s.y, 0, s.x, s.y, r * 5);
    glow.addColorStop(0, hexA(main, 0.55 * alpha));
    glow.addColorStop(1, hexA(main, 0));
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(s.x, s.y, r * 5, 0, Math.PI * 2);
    ctx.fill();

    // هسته
    ctx.globalAlpha = alpha;
    ctx.fillStyle = pending ? "#ffd9c9" : "#ffffff";
    ctx.beginPath();
    ctx.arc(s.x, s.y, r, 0, Math.PI * 2);
    ctx.fill();

    // حلقه نقطه‌چین برای فرمولهای تأییدنشده
    if (pending && state.teacher) {
      ctx.strokeStyle = hexA("#ff8f6b", 0.8 * alpha);
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 4]);
      ctx.beginPath();
      ctx.arc(s.x, s.y, r + 5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.globalAlpha = 1;
  }

  function hexA(hsl, a) {
    // hsl(...) را با آلفا ترکیب میکند
    if (hsl.startsWith("hsl")) {
      const [h, s, l] = hsl.slice(4, -1).split(",").map((v) => v.trim());
      return `hsla(${h}, ${s}, ${l}, ${a})`;
    }
    return hsl;
  }

  function roundRect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  // ---------- تعامل ----------
  canvas.addEventListener("mousemove", (e) => {
    const mx = e.clientX, my = e.clientY;
    let best = null, bestD = 18;
    for (const c of state.clusters) {
      for (const s of c.stars) {
        if (starAlpha(s) < 0.5) continue; // ستارههای فیلترشده قابل کلیک نیستند
        const d = Math.hypot(s.x - mx, s.y - my);
        if (d < bestD) { bestD = d; best = s; }
      }
    }
    state.hovered = best;
    canvas.style.cursor = best ? "pointer" : "default";
  });

  canvas.addEventListener("click", () => {
    if (state.hovered) openFormula(state.hovered.f);
  });

  // ---------- مودال فرمول ----------
  let currentFormula = null;

  function renderMath(el, text) {
    el.textContent = "";
    if (window.katex) {
      try {
        const html = katex.renderToString(text, { throwOnError: false, displayMode: true });
        if (html.includes("katex-error")) throw new Error("not math");
        el.innerHTML = html;
        return;
      } catch { /* متن ساده است، ادامه بده */ }
    }
    el.textContent = text;
  }

  function openFormula(f) {
    currentFormula = f;
    const cls = state.classes.find((c) => Number(c.id) === Number(f.class_id));
    const badge = $("fm-class");
    badge.textContent = cls ? cls.name : "";
    badge.style.borderColor = cls ? classColor(cls.id) : "";
    badge.style.color = cls ? classColor(cls.id) : "";
    renderMath($("fm-formula"), f.formula);
    $("fm-explain").textContent = f.explanation || "";
    $("fm-date").textContent = new Date(f.created_at).toLocaleDateString("fa-IR");
    // دکمه‌های اثبات/تست/انیمیشن (برای همه)
    if (f.proof && f.proof.trim()) show($("fm-proof")); else hide($("fm-proof"));
    if (f.test_type && TESTS[f.test_type]) show($("fm-test")); else hide($("fm-test"));
    if (animFor(f)) show($("fm-anim")); else hide($("fm-anim"));
    // دکمه‌های معلم
    if (state.teacher) {
      if (f.status !== "confirmed") show($("fm-confirm")); else hide($("fm-confirm"));
      show($("fm-delete"));
      show($("fm-edit"));
    } else {
      hide($("fm-confirm"));
      hide($("fm-delete"));
      hide($("fm-edit"));
    }
    show($("formula-modal"));
  }

  $("formula-modal").addEventListener("click", (e) => {
    if (e.target === e.currentTarget || e.target.hasAttribute("data-close")) hide($("formula-modal"));
  });

  $("fm-confirm").onclick = async () => {
    if (!currentFormula) return;
    try {
      await api("/api/formulas/" + currentFormula.id, {
        method: "PATCH",
        body: JSON.stringify({ status: "confirmed" }),
      });
      currentFormula.status = "confirmed";
      hide($("formula-modal"));
      igniteStar(currentFormula.id);
      renderAdminLists();
      updatePendingCount();
      toast("ستاره درخشان شد ✨ فرمول تأیید شد");
    } catch (e) {
      toast(e.message);
    }
  };

  $("fm-delete").onclick = async () => {
    if (!currentFormula) return;
    if (!confirm("این فرمول حذف شود؟")) return;
    try {
      await api("/api/formulas/" + currentFormula.id, { method: "DELETE" });
      state.formulas = state.formulas.filter((f) => f.id !== currentFormula.id);
      layout();
      renderChips();
      hide($("formula-modal"));
      renderAdminLists();
      updatePendingCount();
      toast("فرمول حذف شد");
    } catch (e) {
      toast(e.message);
    }
  };

  // ---------- چیپ‌های کلاس ----------
  function renderChips() {
    const chips = $("chips");
    chips.innerHTML = "";
    for (const c of state.classes) {
      const n = state.formulas.filter((f) => Number(f.class_id) === Number(c.id) && f.status === "confirmed").length;
      const chip = document.createElement("span");
      chip.className = "chip" + (Number(state.selectedClass) === Number(c.id) ? " active" : "");
      chip.innerHTML = `<span class="dot" style="background:${classColor(c.id)};color:${classColor(c.id)}"></span>${c.name} <span class="n">(${n})</span>`;
      chip.onclick = () => {
        state.selectedClass = Number(state.selectedClass) === Number(c.id) ? null : c.id;
        renderChips();
        updateHint();
      };
      chips.appendChild(chip);
    }
  }

  function updateHint() {
    const visible = state.formulas.filter((f) => f.status === "confirmed").length;
    $("hint").textContent =
      `✦ ${state.classes.length} صورت فلکی · ${visible} ستاره درخشان` +
      (state.selectedClass ? " · فقط کلاس انتخابشده نمایش داده می‌شود" : "") +
      (state.teacher ? " · فرمولهای نارنجی = در انتظار تأیید شما" : "");
  }

  // ---------- جستجو ----------
  $("search").addEventListener("input", (e) => {
    state.query = e.target.value.trim().toLowerCase();
    const matches = state.query
      ? state.formulas.filter((f) => {
          const cls = state.classes.find((c) => Number(c.id) === Number(f.class_id));
          return (f.formula + " " + (f.explanation || "") + " " + (cls ? cls.name : "")).toLowerCase().includes(state.query);
        }).length
      : 0;
    $("search-count").textContent = state.query ? `${matches} نتیجه` : "";
  });

  $("search").addEventListener("keydown", (e) => {
    if (e.key === "Enter" && state.query) {
      const first = state.formulas.find((f) => {
        const cls = state.classes.find((c) => Number(c.id) === Number(f.class_id));
        return (f.formula + " " + (f.explanation || "") + " " + (cls ? cls.name : "")).toLowerCase().includes(state.query);
      });
      if (first) openFormula(first);
    }
  });

  // ---------- ورود و پنل مدیر ----------
  function updateAdminBtn() {
    $("admin-btn").textContent = state.teacher ? "🔭 پنل مدیر" : "🔑 پنل مدیر";
  }

  $("admin-btn").onclick = () => {
    if (state.teacher) openAdmin();
    else show($("login-modal"));
  };

  $("login-modal").addEventListener("click", (e) => {
    if (e.target === e.currentTarget || e.target.hasAttribute("data-close")) hide($("login-modal"));
  });

  $("login-go").onclick = doLogin;
  $("pin").addEventListener("keydown", (e) => { if (e.key === "Enter") doLogin(); });

  async function doLogin() {
    const pin = $("pin").value;
    $("login-err").textContent = "";
    if (!pin) { $("login-err").textContent = "کد را وارد کنید"; return; }
    try {
      const data = await api("/api/auth/teacher-login", { method: "POST", body: JSON.stringify({ pin }) });
      state.token = data.token;
      state.teacher = true;
      localStorage.setItem("mg_token", data.token);
      $("pin").value = "";
      hide($("login-modal"));
      updateAdminBtn();
      await loadAll(); // حالا فرمولهای pending هم میبینیم
      openAdmin();
      toast("خوش آمدید! 🚀");
    } catch (e) {
      $("login-err").textContent = e.message;
    }
  }

  function openAdmin() {
    renderAdminLists();
    updatePendingCount();
    show($("admin-modal"));
  }

  $("admin-modal").addEventListener("click", (e) => {
    if (e.target === e.currentTarget || e.target.hasAttribute("data-close")) hide($("admin-modal"));
  });

  function fillClassSelect() {
    const sel = $("new-f-class");
    sel.innerHTML = "";
    for (const c of state.classes) {
      const o = document.createElement("option");
      o.value = c.id;
      o.textContent = c.name;
      sel.appendChild(o);
    }
  }

  function updatePendingCount() {
    $("pending-count").textContent = state.formulas.filter((f) => f.status !== "confirmed").length;
  }

  function renderAdminLists() {
    fillClassSelect();
    fillTestSelect($("new-f-test"), $("new-f-test").value || "");
    updatePendingCount();

    // لیست فرمولهای در انتظار
    const pending = state.formulas.filter((f) => f.status !== "confirmed");
    const ul = $("pending-list");
    ul.innerHTML = "";
    if (!pending.length) ul.innerHTML = `<li style="justify-content:center;color:var(--muted)">چیزی در انتظار نیست 🎉</li>`;
    for (const f of pending) {
      const cls = state.classes.find((c) => Number(c.id) === Number(f.class_id));
      const li = document.createElement("li");
      const txt = document.createElement("span");
      txt.className = "txt";
      txt.textContent = (cls ? cls.name + " · " : "") + f.formula;
      const btn = document.createElement("button");
      btn.className = "primary";
      btn.textContent = "🌟 تأیید";
      btn.onclick = async () => {
        try {
          await api("/api/formulas/" + f.id, { method: "PATCH", body: JSON.stringify({ status: "confirmed" }) });
          f.status = "confirmed";
          igniteStar(f.id);
          renderChips();
          renderAdminLists();
          updateHint();
          toast("ستاره درخشان شد ✨");
        } catch (e) { toast(e.message); }
      };
      const del = document.createElement("button");
      del.className = "danger";
      del.textContent = "حذف";
      del.onclick = async () => {
        if (!confirm("حذف شود؟")) return;
        try {
          await api("/api/formulas/" + f.id, { method: "DELETE" });
          state.formulas = state.formulas.filter((x) => x.id !== f.id);
          layout();
          renderChips();
          renderAdminLists();
          updateHint();
        } catch (e) { toast(e.message); }
      };
      li.append(txt, btn, del);
      ul.appendChild(li);
    }

    // لیست کلاسها
    const cl = $("manage-classes");
    cl.innerHTML = "";
    for (const c of state.classes) {
      const li = document.createElement("li");
      const txt = document.createElement("span");
      txt.className = "txt";
      txt.textContent = c.name + (c.description ? " — " + c.description : "");
      const del = document.createElement("button");
      del.className = "danger";
      del.textContent = "حذف";
      del.onclick = async () => {
        if (!confirm("کلاس و فرمولهایش حذف شود؟")) return;
        try {
          await api("/api/classes/" + c.id, { method: "DELETE" });
          state.classes = state.classes.filter((x) => x.id !== c.id);
          state.formulas = state.formulas.filter((f) => Number(f.class_id) !== Number(c.id));
          if (Number(state.selectedClass) === Number(c.id)) state.selectedClass = null;
          layout();
          renderChips();
          renderAdminLists();
          updateHint();
          toast("کلاس حذف شد");
        } catch (e) { toast(e.message); }
      };
      li.append(txt, del);
      cl.appendChild(li);
    }
  }

  $("add-class").onclick = async () => {
    const name = $("new-class-name").value.trim();
    if (!name) return toast("نام کلاس را وارد کنید", 1800);
    try {
      const data = await api("/api/classes", {
        method: "POST",
        body: JSON.stringify({ name, description: $("new-class-desc").value.trim() }),
      });
      state.classes.push(data.class);
      $("new-class-name").value = "";
      $("new-class-desc").value = "";
      layout();
      renderChips();
      renderAdminLists();
      updateHint();
      toast("کلاس جدید ساخته شد 🌌");
    } catch (e) { toast(e.message); }
  };

  $("add-formula").onclick = async () => {
    const classId = Number($("new-f-class").value);
    const formula = $("new-f-formula").value.trim();
    if (!classId || !formula) return toast("کلاس و متن فرمول را وارد کنید", 1800);
    try {
      const data = await api("/api/formulas", {
        method: "POST",
        body: JSON.stringify({
          classId,
          formula,
          explanation: $("new-f-explain").value.trim(),
          proof: $("new-f-proof").value,
          test_type: $("new-f-test").value,
          confirmed: $("new-f-confirmed").checked,
        }),
      });
      state.formulas.push(data.formula);
      $("new-f-formula").value = "";
      $("new-f-explain").value = "";
      $("new-f-proof").value = "";
      $("new-f-test").value = "";
      $("new-f-confirmed").checked = false;
      layout();
      if (data.formula.status === "confirmed") {
        igniteStar(data.formula.id);
        toast("ستاره جدید متولد شد ⭐");
      } else {
        toast("ثبت شد — در انتظار تأیید شما ⏳");
      }
      renderChips();
      renderAdminLists();
      updateHint();
    } catch (e) { toast(e.message); }
  };

  $("logout").onclick = () => {
    state.token = "";
    state.teacher = false;
    localStorage.removeItem("mg_token");
    updateAdminBtn();
    hide($("admin-modal"));
    loadAll().then(() => toast("خروج انجام شد"));
  };

  // ---------- ابزار نمایش ----------
  const fmt = (n) => String(Math.round(n * 1e5) / 1e5);
  function esc(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }

  // ---------- انواع تست فرمول ----------
  const TESTS = {
    "circle-area": {
      label: "مساحت دایره",
      inputs: [{ k: "r", l: "شعاع (r)" }],
      solve: (v) => {
        if (v.r <= 0) return { error: "شعاع باید بزرگ‌تر از صفر باشد" };
        const A = Math.PI * v.r * v.r;
        return { lines: ["A = π · r²", `A = π · (${fmt(v.r)})²`, `A = ${fmt(A)}`], result: A, unit: "واحد مربع" };
      },
    },
    "circle-perf": {
      label: "محیط دایره",
      inputs: [{ k: "r", l: "شعاع (r)" }],
      solve: (v) => {
        if (v.r <= 0) return { error: "شعاع باید بزرگ‌تر از صفر باشد" };
        const C = 2 * Math.PI * v.r;
        return { lines: ["C = 2 · π · r", `C = 2 · π · ${fmt(v.r)}`, `C = ${fmt(C)}`], result: C, unit: "واحد" };
      },
    },
    "rect-area": {
      label: "مساحت مستطیل",
      inputs: [{ k: "a", l: "طول (a)" }, { k: "b", l: "عرض (b)" }],
      solve: (v) => {
        if (v.a <= 0 || v.b <= 0) return { error: "اعداد باید بزرگ‌تر از صفر باشند" };
        const A = v.a * v.b;
        return { lines: ["A = a · b", `A = ${fmt(v.a)} × ${fmt(v.b)}`, `A = ${fmt(A)}`], result: A, unit: "واحد مربع" };
      },
    },
    "triangle-area": {
      label: "مساحت مثلث (قاعده و ارتفاع)",
      inputs: [{ k: "b", l: "قاعده (b)" }, { k: "h", l: "ارتفاع (h)" }],
      solve: (v) => {
        if (v.b <= 0 || v.h <= 0) return { error: "اعداد باید بزرگ‌تر از صفر باشند" };
        const A = 0.5 * v.b * v.h;
        return { lines: ["A = ½ × b × h", `A = ½ × ${fmt(v.b)} × ${fmt(v.h)}`, `A = ${fmt(A)}`], result: A, unit: "واحد مربع" };
      },
    },
    "pythagoras": {
      label: "قضیه فیثاغورس",
      inputs: [{ k: "a", l: "ضلع قائم اول (a)" }, { k: "b", l: "ضلع قائم دوم (b)" }],
      solve: (v) => {
        if (v.a <= 0 || v.b <= 0) return { error: "اعداد باید بزرگ‌تر از صفر باشند" };
        const c = Math.hypot(v.a, v.b);
        return {
          lines: ["c² = a² + b²", `c² = (${fmt(v.a)})² + (${fmt(v.b)})²`, `c² = ${fmt(v.a * v.a + v.b * v.b)}`, `c = ${fmt(c)}`],
          result: c, unit: "واحد",
        };
      },
    },
    "heron": {
      label: "قانون هرون",
      inputs: [{ k: "a", l: "ضلع اول (a)" }, { k: "b", l: "ضلع دوم (b)" }, { k: "c", l: "ضلع سوم (c)" }],
      solve: (v) => {
        const { a, b, c } = v;
        if (a <= 0 || b <= 0 || c <= 0) return { error: "اضلاع باید بزرگ‌تر از صفر باشند" };
        if (a + b <= c || a + c <= b || b + c <= a) {
          return { error: "با این اضلاع مثلثی ساخته نمی‌شود! (مجموع هر دو ضلع باید از سومی بزرگ‌تر باشد)" };
        }
        const s = (a + b + c) / 2;
        const A = Math.sqrt(Math.max(s * (s - a) * (s - b) * (s - c), 0));
        return {
          lines: [
            "s = (a + b + c) ÷ 2",
            `s = (${fmt(a)} + ${fmt(b)} + ${fmt(c)}) ÷ 2 = ${fmt(s)}`,
            "A = √( s · (s−a) · (s−b) · (s−c) )",
            `A = √( ${fmt(s)} · ${fmt(s - a)} · ${fmt(s - b)} · ${fmt(s - c)} )`,
            `A = ${fmt(A)}`,
          ],
          result: A, unit: "واحد مربع",
        };
      },
    },
    "sphere-volume": {
      label: "حجم کره",
      inputs: [{ k: "r", l: "شعاع (r)" }],
      solve: (v) => {
        if (v.r <= 0) return { error: "شعاع باید بزرگ‌تر از صفر باشد" };
        const V = (4 / 3) * Math.PI * v.r * v.r * v.r;
        return { lines: ["V = ⁴⁄₃ · π · r³", `V = ⁴⁄₃ · π · (${fmt(v.r)})³`, `V = ${fmt(V)}`], result: V, unit: "واحد مکعب" };
      },
    },
    "cube-volume": {
      label: "حجم مکعب",
      inputs: [{ k: "a", l: "طول ضلع (a)" }],
      solve: (v) => {
        if (v.a <= 0) return { error: "ضلع باید بزرگ‌تر از صفر باشد" };
        const V = v.a * v.a * v.a;
        return { lines: ["V = a³", `V = (${fmt(v.a)})³`, `V = ${fmt(V)}`], result: V, unit: "واحد مکعب" };
      },
    },
    "cylinder-volume": {
      label: "حجم استوانه",
      inputs: [{ k: "r", l: "شعاع (r)" }, { k: "h", l: "ارتفاع (h)" }],
      solve: (v) => {
        if (v.r <= 0 || v.h <= 0) return { error: "اعداد باید بزرگ‌تر از صفر باشند" };
        const V = Math.PI * v.r * v.r * v.h;
        return { lines: ["V = π · r² · h", `V = π · (${fmt(v.r)})² · ${fmt(v.h)}`, `V = ${fmt(V)}`], result: V, unit: "واحد مکعب" };
      },
    },
    "quadratic": {
      label: "معادله درجه دوم",
      inputs: [{ k: "a", l: "a" }, { k: "b", l: "b" }, { k: "c", l: "c" }],
      solve: (v) => {
        if (v.a === 0) return { error: "a نمی‌تواند صفر باشد (معادله درجه دوم نیست)" };
        const d = v.b * v.b - 4 * v.a * v.c;
        const lines = ["Δ = b² − 4·a·c", `Δ = (${fmt(v.b)})² − 4·(${fmt(v.a)})·(${fmt(v.c)}) = ${fmt(d)}`];
        if (d < 0) return { error: `Δ منفی است (${fmt(d)}) → ریشه حقیقی ندارد` };
        if (d === 0) {
          const x = -v.b / (2 * v.a);
          lines.push("Δ = 0 → دو ریشه برابرند", `x = −b ÷ (2a) = ${fmt(x)}`);
          return { lines, result: x, unit: "" };
        }
        const s = Math.sqrt(d);
        const x1 = (-v.b + s) / (2 * v.a);
        const x2 = (-v.b - s) / (2 * v.a);
        lines.push("x₁,₂ = (−b ± √Δ) ÷ (2a)", `x₁ = ${fmt(x1)}`, `x₂ = ${fmt(x2)}`);
        return { lines, result: x1, unit: "", extra: `x₂ = ${fmt(x2)}` };
      },
    },
    "ext-angle": {
      label: "زاویه خارجی مثلث",
      inputs: [{ k: "a1", l: "زاویه داخلی اول (°)" }, { k: "a2", l: "زاویه داخلی دوم (°)" }],
      solve: (v) => {
        if (v.a1 <= 0 || v.a2 <= 0) return { error: "زاویه‌ها باید بزرگ‌تر از صفر باشند" };
        if (v.a1 >= 180 || v.a2 >= 180) return { error: "زاویه داخلی نمی‌تواند ۱۸۰ یا بیشتر باشد" };
        if (v.a1 + v.a2 >= 180) return { error: "مجموع دو زاویه داخلی باید کوچکتر از ۱۸۰ درجه باشد (وگرنه مثلثی ساخته نمی‌شود)" };
        const ext = v.a1 + v.a2;
        return {
          lines: ["∠3 = ∠1 + ∠2", `∠3 = ${fmt(v.a1)}° + ${fmt(v.a2)}°`, `∠3 = ${fmt(ext)}°`],
          result: ext, unit: "درجه",
        };
      },
    },
  };

  // ---------- موتور انیمیشن آموزشی (مثل یک فیلم کوتاه) ----------
  const AMW = 640, AMH = 360;
  const amCanvas = $("am-canvas");
  const amCtx = amCanvas.getContext("2d");
  const AM = { key: null, track: "steps", step: 0, acc: 0, playing: false, last: 0, raf: 0 };

  // قدم‌های حالت فعلی: «فرمول» (رسم) یا «چرا؟» (توضیح دلیل)
  function amSteps() {
    const a = ANIMS[AM.key];
    return AM.track === "why" && a.why ? a.why : a.steps;
  }

  function amRebuildDots() {
    $("am-dots").innerHTML = amSteps().map((_, i) => `<i data-i="${i}"></i>`).join("");
    for (const b of $("am-tracks").children) b.className = b.dataset.track === AM.track ? "on" : "";
  }

  const clamp01 = (n) => Math.max(0, Math.min(1, n));

  function amLine(x1, y1, x2, y2, p, color, w = 3, dash = null) {
    const e = clamp01(p);
    amCtx.save();
    amCtx.strokeStyle = color;
    amCtx.lineWidth = w;
    amCtx.lineCap = "round";
    if (dash) amCtx.setLineDash(dash);
    amCtx.beginPath();
    amCtx.moveTo(x1, y1);
    amCtx.lineTo(x1 + (x2 - x1) * e, y1 + (y2 - y1) * e);
    amCtx.stroke();
    amCtx.restore();
  }

  // کشیدن تدریجی یک چندضلعی (دور تا دور با پیشرفت p)
  function amPoly(pts, p, color, w = 3, close = true) {
    const e = clamp01(p);
    const P = close ? [...pts, pts[0]] : pts;
    let total = 0;
    const segs = [];
    for (let i = 1; i < P.length; i++) {
      const d = Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]);
      segs.push(d);
      total += d;
    }
    let want = total * e;
    amCtx.save();
    amCtx.strokeStyle = color;
    amCtx.lineWidth = w;
    amCtx.lineCap = "round";
    amCtx.lineJoin = "round";
    amCtx.beginPath();
    amCtx.moveTo(P[0][0], P[0][1]);
    for (let i = 1; i < P.length && want > 0; i++) {
      const t = segs[i - 1] > 0 ? Math.min(1, want / segs[i - 1]) : 1;
      amCtx.lineTo(P[i - 1][0] + (P[i][0] - P[i - 1][0]) * t, P[i - 1][1] + (P[i][1] - P[i - 1][1]) * t);
      want -= segs[i - 1];
    }
    amCtx.stroke();
    amCtx.restore();
  }

  function amFill(pts, color, alpha) {
    if (alpha <= 0) return;
    amCtx.save();
    amCtx.globalAlpha = clamp01(alpha);
    amCtx.fillStyle = color;
    amCtx.beginPath();
    amCtx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) amCtx.lineTo(pts[i][0], pts[i][1]);
    amCtx.closePath();
    amCtx.fill();
    amCtx.restore();
  }

  function amArc(cx, cy, r, a0, a1, p, color, w = 3) {
    const e = clamp01(p);
    amCtx.save();
    amCtx.strokeStyle = color;
    amCtx.lineWidth = w;
    amCtx.lineCap = "round";
    amCtx.beginPath();
    amCtx.arc(cx, cy, r, a0, a0 + (a1 - a0) * e);
    amCtx.stroke();
    amCtx.restore();
  }

  function amText(text, x, y, color, size, p = 1, align = "center", weight = 700) {
    const a = clamp01(p);
    if (a <= 0) return;
    amCtx.save();
    amCtx.globalAlpha = a;
    amCtx.fillStyle = color;
    amCtx.font = `${weight} ${size}px Vazirmatn, Tahoma, sans-serif`;
    amCtx.textAlign = align;
    amCtx.textBaseline = "middle";
    amCtx.fillText(text, x, y);
    amCtx.restore();
  }

  function amArrow(x1, y1, x2, y2, p, color, w = 3) {
    const e = clamp01(p);
    if (e <= 0) return;
    const ex = x1 + (x2 - x1) * e, ey = y1 + (y2 - y1) * e;
    const ang = Math.atan2(y2 - y1, x2 - x1);
    amLine(x1, y1, ex, ey, 1, color, w);
    if (e > 0.9) {
      amCtx.save();
      amCtx.strokeStyle = color;
      amCtx.fillStyle = color;
      amCtx.lineWidth = w;
      amCtx.lineCap = "round";
      amCtx.beginPath();
      amCtx.moveTo(ex, ey);
      amCtx.lineTo(ex - 13 * Math.cos(ang - 0.42), ey - 13 * Math.sin(ang - 0.42));
      amCtx.moveTo(ex, ey);
      amCtx.lineTo(ex - 13 * Math.cos(ang + 0.42), ey - 13 * Math.sin(ang + 0.42));
      amCtx.stroke();
      amCtx.restore();
    }
  }

  function amBox(cx, cy, w, h, p, borderColor, fill = "rgba(10,12,30,0.92)") {
    const a = clamp01(p);
    if (a <= 0) return;
    const x = cx - w / 2, y = cy - h / 2, r = 14;
    amCtx.save();
    amCtx.globalAlpha = a;
    amCtx.fillStyle = fill;
    amCtx.strokeStyle = borderColor;
    amCtx.lineWidth = 2;
    amCtx.beginPath();
    amCtx.moveTo(x + r, y);
    amCtx.arcTo(x + w, y, x + w, y + h, r);
    amCtx.arcTo(x + w, y + h, x, y + h, r);
    amCtx.arcTo(x, y + h, x, y, r);
    amCtx.arcTo(x, y, x + w, y, r);
    amCtx.closePath();
    amCtx.fill();
    amCtx.stroke();
    amCtx.restore();
  }

  // شکل پایه زاویه خارجی (مثلث + امتداد AC تا D) — برای حالت «چرا؟»
  function amExtFig() {
    amPoly([[120, 280], [440, 280], [280, 120]], 1, "#e8ecff", 3);
    amLine(280, 120, 368, 32, 1, "#8fa2ff", 3, [10, 7]);
    amText("A", 120, 304, "#9aa3c7", 20);
    amText("B", 440, 304, "#9aa3c7", 20);
    amText("C", 266, 104, "#9aa3c7", 20);
    amText("D", 380, 26, "#8fa2ff", 20);
  }

  // برش‌های دایره چیده‌شده مثل دندانه شانه (تقریب مستطیل) — برای انیمیشن‌های هندسه
  function amSlices(x0, yBot, totalW, n, p, h = 70) {
    const w = totalW / n;
    for (let i = 0; i < n; i++) {
      const a = clamp01((p * n - i * 0.7) / 1.1);
      if (a <= 0) continue;
      const x = x0 + i * w;
      const up = i % 2 === 0;
      amCtx.save();
      amCtx.globalAlpha = a;
      amCtx.fillStyle = up ? "rgba(110,168,255,0.55)" : "rgba(157,255,207,0.5)";
      amCtx.strokeStyle = "rgba(255,255,255,0.4)";
      amCtx.lineWidth = 1.5;
      amCtx.beginPath();
      if (up) {
        amCtx.moveTo(x, yBot);
        amCtx.lineTo(x + w, yBot);
        amCtx.quadraticCurveTo(x + w / 2, yBot - 2 * h, x, yBot);
      } else {
        amCtx.moveTo(x, yBot - h);
        amCtx.lineTo(x + w, yBot - h);
        amCtx.quadraticCurveTo(x + w / 2, yBot + h, x, yBot - h);
      }
      amCtx.closePath();
      amCtx.fill();
      amCtx.stroke();
      amCtx.restore();
    }
  }

  // ---------- صحنه‌های انیمیشن (مثلث، هندسه و جبر) ----------
  const ANIMS = {
    "pythagoras": {
      steps: [
        { cap: "این یک مثلث قائم‌الزاویه است (یکی از زاویه‌ها ۹۰ درجه است). ضلع‌های کناری زاویه راست a و b هستند و ضلع روبه‌روی زاویه راست (بزرگ‌ترین ضلع) c نام دارد.", dur: 3000, draw(p) {
            amPoly([[240, 240], [370, 240], [240, 150]], p, "#e8ecff", 3);
            if (p > 0.6) {
              amLine(240, 224, 256, 224, 1, "#9dffcf", 2);
              amLine(256, 224, 256, 240, 1, "#9dffcf", 2);
              amText("۹۰°", 262, 218, "#9dffcf", 14, (p-0.7)/0.3, "left");
            }
            const la = (p - 0.45) / 0.4;
            amText("a", 228, 197, "#9dffcf", 22, la, "right");
            amText("b", 305, 258, "#6ea8ff", 22, la);
            amText("c (وتر)", 332, 182, "#ffd76a", 20, la, "left");
          } },
        { cap: "روی ضلع a یک مربع می‌سازیم. مساحت مربع یعنی ضلع × ضلع، پس مساحت این مربع می‌شود a².", dur: 2600, draw(p) {
            amPoly([[240, 240], [370, 240], [240, 150]], 1, "rgba(232,236,255,0.35)", 2);
            amFill([[240, 240], [240, 150], [150, 150], [150, 240]], "#6ea8ff", (p - 0.35) * 1.4);
            amPoly([[240, 240], [240, 150], [150, 150], [150, 240]], Math.min(1, p * 1.4), "#6ea8ff", 3);
            amText("a", 228, 197, "#9dffcf", 18, 1, "right");
            amText("a²", 195, 198, "#dff0ff", 28, (p - 0.6) / 0.35);
          } },
        { cap: "حالا روی ضلع b هم یک مربع می‌سازیم. مساحتش می‌شود b².", dur: 2600, draw(p) {
            amPoly([[240, 240], [370, 240], [240, 150]], 1, "rgba(232,236,255,0.35)", 2);
            amFill([[240, 240], [240, 150], [150, 150], [150, 240]], "#6ea8ff", 0.18);
            amPoly([[240, 240], [240, 150], [150, 150], [150, 240]], 1, "#6ea8ff", 2);
            amText("a²", 195, 198, "#dff0ff", 22, 1);
            amFill([[240, 240], [370, 240], [370, 330], [240, 330]], "#9dffcf", (p - 0.35) * 1.4);
            amPoly([[240, 240], [370, 240], [370, 330], [240, 330]], Math.min(1, p * 1.4), "#9dffcf", 3);
            amText("b", 305, 258, "#6ea8ff", 18, 1);
            amText("b²", 305, 288, "#0d2b1e", 28, (p - 0.6) / 0.35);
          } },
        { cap: "روی وتر c هم مربع می‌سازیم. مساحتش می‌شود c². نکته مهم: مساحت مربع روی وتر دقیقا برابر جمع مساحت دو مربع دیگر است.", dur: 3000, draw(p) {
            amPoly([[240, 240], [370, 240], [240, 150]], 1, "rgba(232,236,255,0.35)", 2);
            amFill([[240, 240], [240, 150], [150, 150], [150, 240]], "#6ea8ff", 0.15);
            amPoly([[240, 240], [240, 150], [150, 150], [150, 240]], 1, "#6ea8ff", 2);
            amFill([[240, 240], [370, 240], [370, 330], [240, 330]], "#9dffcf", 0.15);
            amPoly([[240, 240], [370, 240], [370, 330], [240, 330]], 1, "#9dffcf", 2);
            amText("a²", 195, 198, "#dff0ff", 20, 1);
            amText("b²", 305, 288, "#0d2b1e", 20, 1);
            amFill([[240, 150], [370, 240], [460, 110], [330, 20]], "#ffd76a", (p - 0.35) * 1.4);
            amPoly([[240, 150], [370, 240], [460, 110], [330, 20]], Math.min(1, p * 1.4), "#ffd76a", 3);
            amText("c²", 350, 132, "#3a2b00", 30, (p - 0.6) / 0.35);
          } },
        { cap: "پس نتیجه: مساحت مربع بزرگ (c²) = مساحت مربع a² + مساحت مربع b². یعنی a² + b² = c².", dur: 4200, draw(p) {
            amPoly([[240, 240], [370, 240], [240, 150]], 1, "rgba(232,236,255,0.35)", 2);
            amFill([[240, 240], [240, 150], [150, 150], [150, 240]], "#6ea8ff", 0.18);
            amPoly([[240, 240], [240, 150], [150, 150], [150, 240]], 1, "#6ea8ff", 2);
            amFill([[240, 240], [370, 240], [370, 330], [240, 330]], "#9dffcf", 0.18);
            amPoly([[240, 240], [370, 240], [370, 330], [240, 330]], 1, "#9dffcf", 2);
            amFill([[240, 150], [370, 240], [460, 110], [330, 20]], "#ffd76a", 0.18);
            amPoly([[240, 150], [370, 240], [460, 110], [330, 20]], 1, "#ffd76a", 3);
            amText("a²", 195, 198, "#dff0ff", 20, 1);
            amText("b²", 305, 288, "#d7ffee", 20, 1);
            amText("c²", 350, 132, "#ffe9a8", 20, 1);
            amBox(320, 332, 320, 52, Math.min(1, p * 2), "#ffd76a");
            amText("a² + b² = c²", 320, 333, "#ffe9a8", 30, Math.min(1, p * 2.2));
          } },
      ],
      why: [
        { cap: "چرا؟ یک مربع بزرگ می‌سازیم که طول هر ضلعش (a+b) است. پس مساحت کل این مربع بزرگ (a+b)² است.", dur: 3000, draw(p) {
            const x0 = 210, y0 = 45, S = 230, a = 140;
            amPoly([[x0, y0], [x0 + S, y0], [x0 + S, y0 + S], [x0, y0 + S]], p, "#e8ecff", 3);
            const la = (p - 0.5) / 0.4;
            amText("a", x0 + a / 2, y0 - 16, "#9dffcf", 20, la);
            amText("b", x0 + a + (S - a) / 2, y0 - 16, "#6ea8ff", 20, la);
            amText("a+b", x0 + S + 18, y0 + S / 2, "#e8ecff", 18, la, "left");
            amText("مساحت کل = (a+b)²", x0 + S/2, y0 + S + 26, "#c9d2ff", 16, (p-0.7)/0.3);
          } },
        { cap: "داخل این مربع، ۴ تا مثلثِ یکسان (هر کدام با ضلع‌های a و b) جا می‌دهیم. هر مثلث مساحتش ½ab است؛ پس ۴ تا با هم می‌شوند ۲ab.", dur: 3200, draw(p) {
            const x0 = 210, y0 = 45, S = 230, a = 140, b = S - a;
            amPoly([[x0, y0], [x0 + S, y0], [x0 + S, y0 + S], [x0, y0 + S]], 1, "#e8ecff", 2);
            const tris = [
              [[x0, y0], [x0 + a, y0], [x0, y0 + b]],
              [[x0 + a, y0], [x0 + S, y0], [x0 + S, y0 + a]],
              [[x0 + S, y0 + a], [x0 + S, y0 + S], [x0 + b, y0 + S]],
              [[x0 + b, y0 + S], [x0, y0 + S], [x0, y0 + b]],
            ];
            tris.forEach((t, i) => {
              const ap = clamp01((p - i * 0.14) / 0.35);
              if (ap <= 0) return;
              amFill(t, i % 2 ? "rgba(157,255,207,0.45)" : "rgba(110,168,255,0.45)", ap);
              amPoly(t, ap, i % 2 ? "#9dffcf" : "#6ea8ff", 2.5);
            });
            amText("۴ مثلث = ۲ab", x0 + S / 2, y0 + S + 26, "#e8ecff", 17, (p - 0.75) / 0.25);
          } },
        { cap: "وسط این ۴ مثلث یک مربع کج می‌ماند. ضلع این مربع کج همان c (وتر مثلث) است؛ پس مساحتش c² است.", dur: 3000, draw(p) {
            const x0 = 210, y0 = 45, S = 230, a = 140, b = S - a;
            amPoly([[x0, y0], [x0 + S, y0], [x0 + S, y0 + S], [x0, y0 + S]], 1, "rgba(232,236,255,0.4)", 2);
            const tris = [
              [[x0, y0], [x0 + a, y0], [x0, y0 + b]],
              [[x0 + a, y0], [x0 + S, y0], [x0 + S, y0 + a]],
              [[x0 + S, y0 + a], [x0 + S, y0 + S], [x0 + b, y0 + S]],
              [[x0 + b, y0 + S], [x0, y0 + S], [x0, y0 + b]],
            ];
            tris.forEach((t, i) => { amFill(t, i % 2 ? "rgba(157,255,207,0.18)" : "rgba(110,168,255,0.18)", 1); amPoly(t, 1, "rgba(150,170,255,0.35)", 1.5); });
            const sq = [[x0+a, y0], [x0+S, y0+a], [x0+b, y0+S], [x0, y0+b]];
            amFill(sq, "#ffd76a", p * 0.65);
            amPoly(sq, p, "#ffd76a", 3);
            amText("c", x0+a + (S-a)/2 + 10, y0 + a/2 - 6, "#ffd76a", 18, (p-0.4)/0.3, "left");
            amText("c²", x0 + S/2 - 10, y0 + S/2 + 6, "#3a2b00", 30, (p - 0.5) / 0.35);
          } },
        { cap: "حالا مساوی می‌گذاریم: مساحت مربع بزرگ = ۴ مثلث + مربع وسط. یعنی (a+b)² = 2ab + c². اگر ساده کنیم می‌شود: a² + b² = c².", dur: 4800, draw(p) {
            const x0 = 210, y0 = 45, S = 230, a = 140, b = S - a;
            amPoly([[x0, y0], [x0 + S, y0], [x0 + S, y0 + S], [x0, y0 + S]], 1, "rgba(232,236,255,0.35)", 2);
            const tris = [
              [[x0, y0], [x0 + a, y0], [x0, y0 + b]],
              [[x0 + a, y0], [x0 + S, y0], [x0 + S, y0 + a]],
              [[x0 + S, y0 + a], [x0 + S, y0 + S], [x0 + b, y0 + S]],
              [[x0 + b, y0 + S], [x0, y0 + S], [x0, y0 + b]],
            ];
            tris.forEach((t, i) => { amFill(t, i % 2 ? "rgba(157,255,207,0.18)" : "rgba(110,168,255,0.18)", 1); amPoly(t, 1, "rgba(150,170,255,0.35)", 1.5); });
            const sq = [[x0+a, y0], [x0+S, y0+a], [x0+b, y0+S], [x0, y0+b]];
            amFill(sq, "#ffd76a", 0.35); amPoly(sq, 1, "#ffd76a", 2.5);
            amText("c²", x0 + S/2 - 10, y0 + S/2 + 6, "#ffe9a8", 24, 1);
            amBox(320, 332, 430, 46, Math.min(1, p * 2), "#ffd76a");
            amText("a² + b² = c²", 320, 333, "#ffe9a8", 27, Math.min(1, p * 2.2));
          } },
      ],
    },
    "triangle-area": {
      steps: [
        { cap: "این یک مثلث است. ضلع پایین را «قاعده» می‌نامیم و طولش را b گذاشتیم.", dur: 2600, draw(p) {
            amPoly([[110, 300], [530, 300], [320, 110]], p, "#e8ecff", 3);
            amFill([[110, 300], [530, 300], [320, 110]], "#6ea8ff", p * 0.12);
            // highlight base
            amLine(110, 300, 530, 300, Math.min(1, p*1.2), "#6ea8ff", 5);
            amText("قاعده = b", 320, 330, "#6ea8ff", 22, (p - 0.55) / 0.4);
          } },
        { cap: "حالا از رأس بالا یک خط عمود (راست) تا قاعده می‌کشیم. به این خط می‌گوییم «ارتفاع» و طولش h است. (علامت مربع کوچک یعنی زاویه ۹۰ درجه)", dur: 3000, draw(p) {
            amPoly([[110, 300], [530, 300], [320, 110]], 1, "#e8ecff", 2.5);
            amFill([[110, 300], [530, 300], [320, 110]], "#6ea8ff", 0.08);
            amLine(110, 300, 530, 300, 1, "#6ea8ff", 3);
            amLine(320, 110, 320, 300, p, "#9dffcf", 3.5, [9, 7]);
            if (p > 0.65) {
              amLine(320, 284, 336, 284, 1, "#9dffcf", 2);
              amLine(336, 284, 336, 300, 1, "#9dffcf", 2);
            }
            amText("b", 320, 330, "#6ea8ff", 20, 1);
            amText("ارتفاع = h", 350, 210, "#9dffcf", 22, (p - 0.55) / 0.4, "left");
          } },
        { cap: "یک مستطیل دور این مثلث تصور کن که همان قاعده b و همان ارتفاع h را دارد. مساحت این مستطیل b × h است.", dur: 3000, draw(p) {
            amPoly([[110, 110], [530, 110], [530, 300], [110, 300]], p, "rgba(150,170,255,0.75)", 2.5);
            amFill([[110, 110], [530, 110], [530, 300], [110, 300]], "#6ea8ff", p * 0.08);
            amPoly([[110, 300], [530, 300], [320, 110]], 1, "#e8ecff", 2.5);
            amLine(320, 110, 320, 300, 1, "#9dffcf", 2.5, [9, 7]);
            amText("b", 320, 330, "#6ea8ff", 20, 1);
            amText("h", 350, 210, "#9dffcf", 20, 1, "left");
            amText("مساحت مستطیل = b × h", 320, 132, "#c9d2ff", 20, (p - 0.6) / 0.35);
          } },
        { cap: "مثلث دقیقا نصفِ این مستطیل است (دو نیمه مثلثی دور ارتفاع، کامل هم را می‌پوشانند). پس مساحت مثلث = نصف مساحت مستطیل = ½ × b × h.", dur: 4600, draw(p) {
            amPoly([[110, 110], [530, 110], [530, 300], [110, 300]], 1, "rgba(150,170,255,0.35)", 2);
            // shade the two outer parts lightly
            amFill([[110, 110], [320, 110], [320, 300], [110, 300]], "#9dffcf", 0.08);
            amFill([[320, 110], [530, 110], [530, 300], [320, 300]], "#9dffcf", 0.08);
            amFill([[110, 300], [530, 300], [320, 110]], "#ffd76a", p * 0.45);
            amPoly([[110, 300], [530, 300], [320, 110]], 1, "#ffd76a", 3);
            amText("½", 320, 245, "#ffe9a8", 72, (p - 0.15) / 0.35);
            amBox(320, 340, 360, 44, Math.min(1, p * 2), "#ffd76a");
            amText("A = ½ × b × h", 320, 341, "#ffe9a8", 26, Math.min(1, p * 2.2));
          } },
      ],
      why: [
        { cap: "می‌خواهیم ببینیم چرا مساحت مثلث نصف مستطیل است. اول مثلث با قاعده b و ارتفاع h را می‌کشیم.", dur: 2600, draw(p) {
            amPoly([[150, 270], [430, 270], [300, 110]], p, "#e8ecff", 3);
            amFill([[150, 270], [430, 270], [300, 110]], "#6ea8ff", p * 0.1);
            amLine(300, 110, 300, 270, Math.max(0, (p - 0.45) * 2), "#9dffcf", 3, [9, 7]);
            const la = (p - 0.55) / 0.35;
            amText("قاعده b", 290, 296, "#6ea8ff", 20, la);
            amText("h", 318, 195, "#9dffcf", 20, la, "left");
          } },
        { cap: "یک کپی دقیق از همین مثلث می‌سازیم و آن را می‌چرخانیم و کنار خودش می‌گذاریم. (مثلث آبی همان کپی است)", dur: 3200, draw(p) {
            amPoly([[150, 270], [430, 270], [300, 110]], 1, "#e8ecff", 2.5);
            amFill([[150, 270], [430, 270], [300, 110]], "#ffd76a", 0.18);
            amLine(300, 110, 300, 270, 1, "rgba(157,255,207,0.5)", 2, [8,6]);
            const copy = [[300, 110], [150, 270], [20, 110]];
            amFill(copy, "rgba(110,168,255,0.45)", p * 0.9);
            amPoly(copy, p, "#6ea8ff", 3);
            amText("مثلث اصلی", 330, 210, "#ffe9a8", 16, (p - 0.5) / 0.4);
            amText("کپیِ همان مثلث", 145, 185, "#aebaff", 16, (p - 0.6) / 0.35);
          } },
        { cap: "این دو مثلثِ یکسان کنار هم یک متوازی‌الاضلاع می‌سازند که قاعده‌اش b و ارتفاعش h است. پس مساحتش b × h است.", dur: 3000, draw(p) {
            amPoly([[150, 270], [430, 270], [300, 110]], 1, "#ffd76a", 2.5);
            amFill([[150, 270], [430, 270], [300, 110]], "#ffd76a", 0.18);
            const copy = [[300, 110], [150, 270], [20, 110]];
            amFill(copy, "rgba(110,168,255,0.35)", 1);
            amPoly(copy, 1, "#6ea8ff", 2.5);
            // outline parallelogram
            amPoly([[20,110],[300,110],[430,270],[150,270]], 1, "#e8ecff", 2.5);
            amBox(480, 90, 260, 44, Math.min(1, p * 2), "#6ea8ff");
            amText("مساحت = b × h", 480, 91, "#dff0ff", 22, Math.min(1, p * 2.2));
          } },
        { cap: "متوازی‌الاضلاع از ۲ تا مثلثِ یکسان ساخته شده. پس مساحت هر مثلث نصفِ آن است: A = ½ × b × h.", dur: 4600, draw(p) {
            amPoly([[20,110],[300,110],[430,270],[150,270]], 1, "rgba(232,236,255,0.3)", 2);
            const copy = [[300, 110], [150, 270], [20, 110]];
            amFill(copy, "rgba(110,168,255,0.2)", 1);
            amPoly(copy, 1, "#6ea8ff", 2);
            amFill([[150, 270], [430, 270], [300, 110]], "#ffd76a", p * 0.45);
            amPoly([[150, 270], [430, 270], [300, 110]], 1, "#ffd76a", 3);
            amBox(320, 334, 420, 44, Math.min(1, p * 2), "#ffd76a");
            amText("A = ½ × b × h", 320, 335, "#ffe9a8", 26, Math.min(1, p * 2.2));
          } },
      ],
    },
    "ext-angle": {
      steps: [
        { cap: "یک مثلث داریم با سه رأس A، B، C. می‌خواهیم ببینیم زاویه بیرونی یعنی چه.", dur: 2600, draw(p) {
            amPoly([[120, 280], [440, 280], [280, 120]], p, "#e8ecff", 3);
            const la = (p - 0.5) / 0.4;
            amText("A", 106, 296, "#9aa3c7", 22, la);
            amText("B", 452, 296, "#9aa3c7", 22, la);
            amText("C", 266, 100, "#9aa3c7", 22, la);
            amText("مثلث ABC", 280, 330, "#c9d2ff", 16, (p-0.7)/0.3);
          } },
        { cap: "ضلع AC را از سمت C ادامه می‌دهیم (خط نقطه‌چین). زاویه‌ای که بیرون مثلث بین این امتداد و ضلع CB ساخته می‌شود «زاویه بیرونی» است (زاویه ۳).", dur: 3200, draw(p) {
            amPoly([[120, 280], [440, 280], [280, 120]], 1, "#e8ecff", 2.5);
            // extension of AC beyond C
            amLine(280, 120, 368, 32, p, "#ffd76a", 3.5, [10, 7]);
            if (p > 0.7) amText("D (ادامه)", 382, 28, "#ffd76a", 16, (p - 0.7) / 0.3, "left");
            const la = (p - 0.4) / 0.4;
            amText("A", 106, 296, "#9aa3c7", 20, 1);
            amText("B", 452, 296, "#9aa3c7", 20, 1);
            amText("C", 252, 126, "#9aa3c7", 20, 1, "right");
            // mark exterior angle
            if (p > 0.5) {
              amArc(280, 120, 46, -Math.PI / 4, Math.PI / 4, (p-0.5)*2, "#ffd76a", 4);
              amText("۳ (بیرونی)", 356, 120, "#ffd76a", 18, (p - 0.7) / 0.3, "left");
            }
          } },
        { cap: "دو زاویه داخلی که دور از این زاویه بیرونی هستند: زاویه ۱ (نزدیک A) و زاویه ۲ (نزدیک B).", dur: 2800, draw(p) {
            amPoly([[120, 280], [440, 280], [280, 120]], 1, "#e8ecff", 2.5);
            amLine(280, 120, 368, 32, 1, "rgba(255,215,106,0.4)", 2.5, [10,7]);
            // angle at A (زاویه ۱)
            amArc(120, 280, 38, -Math.PI / 4, 0, Math.min(1, p * 1.4), "#9dffcf", 4);
            // angle at B (زاویه ۲)
            amArc(440, 280, 38, -Math.PI, -Math.PI * 0.75, Math.max(0, (p - 0.25) * 1.6), "#6ea8ff", 4);
            amText("۱", 168, 255, "#9dffcf", 24, (p - 0.35) / 0.3);
            amText("۲", 392, 255, "#6ea8ff", 24, (p - 0.55) / 0.3);
            amText("A", 106, 296, "#9dffcf", 18, 1);
            amText("B", 452, 296, "#6ea8ff", 18, 1);
          } },
        { cap: "زاویه بیرونی (۳) را هم مشخص می‌کنیم.", dur: 2400, draw(p) {
            amPoly([[120, 280], [440, 280], [280, 120]], 1, "#e8ecff", 2.5);
            amLine(280, 120, 368, 32, 1, "rgba(255,215,106,0.5)", 2.5, [10,7]);
            amArc(120, 280, 38, 0, -Math.atan2(120-280, 280-120), 1, "#9dffcf", 3);
            amArc(440, 280, 38, Math.PI + Math.atan2(120-280, 440-280), Math.PI, 1, "#6ea8ff", 3);
            amText("۱", 168, 255, "#9dffcf", 22, 1);
            amText("۲", 392, 255, "#6ea8ff", 22, 1);
            amArc(280, 120, 50, -Math.PI / 4, Math.PI / 4, p, "#ffd76a", 4);
            amText("۳", 352, 120, "#ffd76a", 24, (p - 0.5) / 0.4);
          } },
        { cap: "قانون: زاویه بیرونی = جمع دو زاویه داخلی دور. یعنی ۱ + ۲ = ۳. (فلش‌ها نشان می‌دهند ۱ و ۲ با هم زاویه ۳ را می‌سازند)", dur: 4600, draw(p) {
            amPoly([[120, 280], [440, 280], [280, 120]], 1, "#e8ecff", 2);
            amLine(280, 120, 368, 32, 1, "rgba(255,215,106,0.5)", 2.5, [10,7]);
            amArc(120, 280, 38, 0, -Math.atan2(120-280, 280-120), 1, "#9dffcf", 3);
            amArc(440, 280, 38, Math.PI + Math.atan2(120-280, 440-280), Math.PI, 1, "#6ea8ff", 3);
            amArc(280, 120, 50, -Math.PI / 4, Math.PI / 4, 1, "#ffd76a", 4);
            amText("۱", 168, 255, "#9dffcf", 22, 1);
            amText("۲", 392, 255, "#6ea8ff", 22, 1);
            amText("۳", 352, 120, "#ffd76a", 22, 1);
            amArrow(180, 252, 330, 140, Math.min(1, p * 1.8), "#9dffcf", 3);
            amArrow(382, 252, 366, 140, Math.max(0, Math.min(1, (p - 0.15) * 1.8)), "#6ea8ff", 3);
            amBox(320, 338, 360, 46, Math.min(1, (p - 0.4) * 2.2), "#ffd76a");
            amText("۱ + ۲ = ۳", 320, 339, "#ffe9a8", 28, Math.min(1, (p - 0.5) * 2.2));
          } },
      ],
      why: [
        { cap: "چرا این رابطه درسته؟ اول بدان: A و D روی یک خط راست هستند، پس زاویه نیم‌دایره کنار C می‌شود ۱۸۰ درجه. یعنی: (زاویه C داخل مثلث) + (زاویه ۳) = ۱۸۰°.", dur: 3400, draw(p) {
            // base figure
            amPoly([[120, 280], [440, 280], [280, 120]], 1, "#e8ecff", 2.5);
            amLine(280, 120, 368, 32, 1, "rgba(255,215,106,0.5)", 2.5, [10,7]);
            amLine(120, 280, 280, 120, 1, "#e8ecff", 2.5);
            const la = (p-0.3)/0.4;
            amText("A", 106, 296, "#9aa3c7", 18, 1);
            amText("B", 452, 296, "#9aa3c7", 18, 1);
            amText("C", 260, 140, "#c7b6ff", 18, 1);
            // big arc showing 180
            amArc(280, 120, 62, -Math.PI / 4, (3 * Math.PI) / 4, Math.min(1, p * 1.2), "#c7b6ff", 4);
            amText("۱۸۰°", 220, 70, "#c7b6ff", 20, la);
            // show angle 3
            amArc(280, 120, 44, -Math.PI / 4, Math.PI / 4, 1, "rgba(255,215,106,0.5)", 3);
            amText("۳", 346, 120, "#ffd76a", 18, 1);
            // show angle C
            amArc(280, 120, 36, Math.PI/4, (3*Math.PI)/4, 1, "rgba(255,157,226,0.6)", 3);
            amText("C", 287, 178, "#ff9de2", 16, 1);
          } },
        { cap: "از طرف دیگر می‌دانیم جمع سه زاویه داخل هر مثلث همیشه ۱۸۰ درجه است: زاویه ۱ + زاویه ۲ + زاویه C = ۱۸۰°.", dur: 3200, draw(p) {
            amPoly([[120, 280], [440, 280], [280, 120]], 1, "#e8ecff", 2.5);
            amArc(120, 280, 38, 0, -Math.atan2(120-280, 280-120), Math.min(1, p * 1.5), "#9dffcf", 4);
            amArc(440, 280, 38, Math.PI + Math.atan2(120-280, 440-280), Math.PI, Math.max(0, (p - 0.2) * 1.8), "#6ea8ff", 4);
            amArc(280, 120, 36, Math.PI / 4, (3 * Math.PI) / 4, Math.max(0, (p - 0.4) * 1.8), "#ff9de2", 4);
            const la = (p - 0.3) / 0.3;
            amText("۱", 168, 255, "#9dffcf", 24, la);
            amText("۲", 392, 255, "#6ea8ff", 24, la);
            amText("C", 287, 178, "#ff9de2", 20, (p - 0.6) / 0.3);
            amBox(320, 334, 360, 44, Math.min(1, (p-0.5)*2), "#c7b6ff");
            amText("۱ + ۲ + C = ۱۸۰°", 320, 335, "#e8ddff", 20, (p-0.6)/0.3);
          } },
        { cap: "دو تا چیز هر دو برابر ۱۸۰° شدند: (۳ + C = ۱۸۰°) و (۱ + ۲ + C = ۱۸۰°). پس ۳ + C = ۱ + ۲ + C. از دو طرف C را کم می‌کنیم.", dur: 3400, draw(p) {
            amPoly([[120, 280], [440, 280], [280, 120]], 1, "#e8ecff", 2);
            amLine(280, 120, 368, 32, 1, "rgba(255,215,106,0.4)", 2.5, [10,7]);
            amArc(120, 280, 34, 0, -Math.atan2(120-280, 280-120), 1, "rgba(157,255,207,0.6)", 3);
            amArc(440, 280, 34, Math.PI + Math.atan2(120-280, 440-280), Math.PI, 1, "rgba(110,168,255,0.6)", 3);
            amArc(280, 120, 32, Math.PI/4, (3*Math.PI)/4, 1, "rgba(255,157,226,0.5)", 3);
            amArc(280, 120, 46, -Math.PI / 4, Math.PI / 4, 1, "rgba(255,215,106,0.7)", 3);
            amText("۱", 166, 258, "#9dffcf", 18, 1);
            amText("۲", 394, 258, "#6ea8ff", 18, 1);
            amText("C", 287, 174, "#ff9de2", 16, 1);
            amText("۳", 348, 120, "#ffd76a", 18, 1);
            amBox(320, 300, 430, 36, Math.min(1,p*2), "#c7b6ff");
            amText("۳ + C = ۱ + ۲ + C", 320, 301, "#e8ddff", 20, (p-0.2)/0.4);
            amText("C را حذف می‌کنیم...", 320, 340, "#ffd76a", 18, (p-0.6)/0.3);
          } },
        { cap: "نتیجه: زاویه بیرونی ۳ برابر است با جمع دو زاویه داخلی دور (۱ و ۲). یعنی ۳ = ۱ + ۲.", dur: 4600, draw(p) {
            amPoly([[120, 280], [440, 280], [280, 120]], 1, "#e8ecff", 2);
            amLine(280, 120, 368, 32, 1, "rgba(255,215,106,0.5)", 2.5, [10,7]);
            amArc(120, 280, 38, 0, -Math.atan2(120-280, 280-120), 1, "#9dffcf", 4);
            amArc(440, 280, 38, Math.PI + Math.atan2(120-280, 440-280), Math.PI, 1, "#6ea8ff", 4);
            amArc(280, 120, 50, -Math.PI / 4, Math.PI / 4, 1, "#ffd76a", 4);
            amText("۱", 168, 255, "#9dffcf", 24, 1);
            amText("۲", 392, 255, "#6ea8ff", 24, 1);
            amText("۳", 352, 120, "#ffd76a", 24, 1);
            amArrow(180, 252, 330, 140, Math.min(1, p * 1.8), "#9dffcf", 3);
            amArrow(382, 252, 366, 140, Math.max(0, Math.min(1, (p - 0.15) * 1.8)), "#6ea8ff", 3);
            amBox(320, 336, 370, 46, Math.min(1, (p - 0.45) * 2.2), "#ffd76a");
            amText("۳ = ۱ + ۲", 320, 337, "#ffe9a8", 28, Math.min(1, (p - 0.5) * 2.4));
          } },
      ],
    },

    // ===== دایره =====
    "circle-area": {
      steps: [
        { cap: "قدم ۱ — دایره‌ای با شعاع r بکش", dur: 2200, draw(p) {
            amArc(320, 140, 80, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * p, 1, "#e8ecff", 3);
            amLine(320, 140, 400, 140, Math.max(0, (p - 0.6) * 2.5), "#9dffcf", 3);
            amText("r", 362, 128, "#9dffcf", 20, (p - 0.75) / 0.25);
            amText("O", 316, 158, "#9aa3c7", 15, (p - 0.7) / 0.3, "right");
          } },
        { cap: "قدم ۲ — دایره را مثل پیتزا به برش‌های نازک تقسیم کن", dur: 2500, draw(p) {
            for (let i = 0; i < 12; i++) {
              const a = (i / 12) * Math.PI * 2;
              const ap = clamp01(p * 12 - i);
              if (ap <= 0) continue;
              amLine(320, 140, 320 + Math.cos(a) * 80, 140 + Math.sin(a) * 80, ap, "rgba(157,255,207,0.8)", 2);
            }
          } },
        { cap: "چرا؟ برش‌ها را مثل دندان شانه بچین → شکلی تقریباً مستطیلی می‌شود", dur: 2800, draw(p) {
            amSlices(136, 300, 368, 8, p, 66);
          } },
        { cap: "طول ≈ نیم‌محیط = πr و عرض = r → مساحت = πr × r = πr²", dur: 4600, draw(p) {
            amBox(320, 336, 450, 42, Math.min(1, p * 2), "#ffd76a");
            amText("A = πr × r = πr²", 320, 337, "#ffe9a8", 24, Math.min(1, p * 2.4));
          } },
      ],
      why: [
        { cap: "چرا؟ دایره همان برش‌های نازکی است که کنار هم چیده شده‌اند", dur: 2800, draw(p) {
            amArc(320, 140, 80, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2, 1, "#e8ecff", 3);
            for (let i = 0; i < 12; i++) {
              const a = (i / 12) * Math.PI * 2;
              amLine(320, 140, 320 + Math.cos(a) * 80, 140 + Math.sin(a) * 80, 1, "rgba(157,255,207,0.8)", 2);
            }
            amText("12 برش", 320, 240, "#9dffcf", 17, (p - 0.6) / 0.4);
          } },
        { cap: "چرا؟ هرچه نازکتر بچینی، دقیق‌تر مستطیل می‌شود: طول = πr، عرض = r", dur: 2900, draw(p) {
            amSlices(136, 300, 368, 8, 1, 66);
            amText("πr", 320, 318, "#6ea8ff", 19, (p - 0.5) / 0.3);
            amText("r", 126, 268, "#9dffcf", 19, (p - 0.7) / 0.3, "right");
          } },
        { cap: "پس مساحت = πr × r → دقیقاً برابر πr² است!", dur: 4400, draw(p) {
            amBox(320, 340, 430, 42, Math.min(1, p * 2), "#ffd76a");
            amText("A = πr²", 320, 341, "#ffe9a8", 26, Math.min(1, p * 2.4));
          } },
      ],
    },
    "circle-perf": {
      steps: [
        { cap: "قدم ۱ — دایره با شعاع r؛ محیط C یعنی یک دور کامل", dur: 2300, draw(p) {
            amArc(140, 130, 80, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(1, p * 1.4), 1, "#ffd76a", 4);
            amLine(140, 130, 220, 130, Math.max(0, (p - 0.55) * 2.2), "#9dffcf", 3);
            amText("r", 182, 118, "#9dffcf", 19, (p - 0.7) / 0.3);
            amText("C", 140, 38, "#ffd76a", 20, (p - 0.8) / 0.2);
          } },
        { cap: "قدم ۲ — نوار محیط را باز کن → یک خط صاف به طول C", dur: 2600, draw(p) {
            amArc(140, 130, 80, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (1 - p * 0.92), 1, "#ffd76a", 4);
            amLine(60, 300, 60 + 340 * p, 300, 1, "#ffd76a", 5);
            if (p > 0.75) amText("C = یک خط بلند", 230, 282, "#ffe9a8", 16, (p - 0.75) / 0.25);
          } },
        { cap: "قدم ۳ — برش‌ها را بچین: مثلثی با قاعده C⁄۲ و ارتفاع r", dur: 2800, draw(p) {
            amSlices(306, 230, 304, 8, p, 64);
            amText("C ⁄ ۲", 458, 248, "#6ea8ff", 18, (p - 0.6) / 0.4);
            amText("r", 296, 196, "#9dffcf", 18, (p - 0.75) / 0.25, "right");
          } },
        { cap: "مساحت = (C⁄۲) × r و می‌دانیم πr² → C = 2πr", dur: 4600, draw(p) {
            amBox(462, 318, 300, 44, Math.min(1, p * 2), "#ffd76a");
            amText("C = 2πr", 462, 319, "#ffe9a8", 26, Math.min(1, p * 2.4));
          } },
      ],
      why: [
        { cap: "چرا؟ برش‌های دایره مثلثی می‌سازند با قاعده C⁄۲ و ارتفاع r", dur: 2900, draw(p) {
            amArc(140, 130, 80, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2, 1, "#ffd76a", 4);
            amLine(140, 130, 220, 130, 1, "#9dffcf", 3);
            amText("r", 182, 118, "#9dffcf", 19);
            amSlices(306, 230, 304, 8, 1, 64);
            amText("C ⁄ ۲", 458, 248, "#6ea8ff", 18, (p - 0.4) / 0.3);
            amText("r", 296, 196, "#9dffcf", 18, (p - 0.6) / 0.3, "right");
          } },
        { cap: "چرا؟ پس مساحت این شکل = (C⁄۲) × r است", dur: 2700, draw(p) {
            amBox(458, 300, 310, 44, Math.min(1, p * 2), "#6ea8ff");
            amText("(C ⁄ ۲) × r", 458, 301, "#dff0ff", 23, Math.min(1, p * 2.4));
          } },
        { cap: "چرا؟ مساحت دایره را می‌دانیم: πr² → (C⁄۲) × r = πr²", dur: 2800, draw(p) {
            amBox(458, 300, 310, 44, 1, "#6ea8ff");
            amText("(C ⁄ ۲) × r", 458, 301, "#dff0ff", 23, 1);
            amBox(140, 300, 230, 44, Math.min(1, p * 2), "#9dffcf");
            amText("مساحت = πr²", 140, 301, "#9dffcf", 20, Math.min(1, p * 2.4));
          } },
        { cap: "ساده کن: C ÷ 2 × r = πr² → C = 2πr ✓", dur: 4400, draw(p) {
            amBox(330, 344, 460, 40, Math.min(1, p * 2), "#ffd76a");
            amText("C = 2 × π × r", 330, 345, "#ffe9a8", 24, Math.min(1, p * 2.4));
          } },
      ],
    },
    "sphere-volume": {
      steps: [
        { cap: "قدم ۱ — کره: همه نقاط فاصله r از مرکز دارند", dur: 2400, draw(p) {
            const g = amCtx.createRadialGradient(295, 145, 8, 320, 175, 105);
            g.addColorStop(0, `rgba(150,180,255,${0.55 * clamp01(p * 1.6)})`);
            g.addColorStop(1, `rgba(40,60,140,${0.35 * clamp01(p * 1.6)})`);
            amCtx.save();
            amCtx.fillStyle = g;
            amCtx.beginPath();
            amCtx.arc(320, 175, 100, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * p);
            amCtx.arc(320, 175, 0, 0, 0);
            amCtx.closePath();
            amCtx.fill();
            amCtx.restore();
            amArc(320, 175, 100, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * p, 1, "#e8ecff", 3);
            if (p > 0.55) {
              amCtx.save();
              amCtx.strokeStyle = "rgba(255,215,106,0.7)";
              amCtx.lineWidth = 2;
              amCtx.setLineDash([8, 6]);
              amCtx.beginPath();
              amCtx.ellipse(320, 175, 100, 30, 0, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (p - 0.55) / 0.45);
              amCtx.stroke();
              amCtx.restore();
            }
            amLine(320, 175, 420, 175, Math.max(0, (p - 0.7) * 3), "#9dffcf", 3);
            amText("r", 372, 162, "#9dffcf", 20, (p - 0.8) / 0.2);
          } },
        { cap: "قدم ۲ — استوانه‌ای با شعاع r و ارتفاع 2r دور کره بکش", dur: 2600, draw(p) {
            amPoly([[220, 75], [420, 75], [420, 275], [220, 275]], p, "#6ea8ff", 3);
            const la = (p - 0.7) / 0.3;
            amText("2r", 320, 62, "#6ea8ff", 18, la);
            amText("2r", 436, 175, "#6ea8ff", 18, la, "left");
          } },
        { cap: "قدم ۳ — مخروطی از مرکز پایین به گوشه‌های بالا: می‌بینی استوانه − مخروط − نیم‌کره", dur: 2800, draw(p) {
            amLine(320, 275, 220, 75, p, "#9dffcf", 2.5, [9, 7]);
            amLine(320, 275, 420, 75, Math.max(0, (p - 0.2) * 1.3), "#9dffcf", 2.5, [9, 7]);
            amText("مخروط", 388, 250, "#9dffcf", 16, (p - 0.7) / 0.3, "left");
          } },
        { cap: "حجم کره = ⅔ × استوانه = ⅔ × (πr² × 2r) = 4⁄3 πr³", dur: 4600, draw(p) {
            amBox(485, 320, 290, 50, Math.min(1, p * 2), "#ffd76a");
            amText("V = 4⁄3 × πr³", 485, 321, "#ffe9a8", 24, Math.min(1, p * 2.4));
          } },
      ],
      why: [
        { cap: "چرا؟ کره داخل استوانه‌ای با شعاع r و ارتفاع 2r جا می‌شود", dur: 2900, draw(p) {
            amCtx.save();
            amCtx.fillStyle = "rgba(110,168,255,0.22)";
            amCtx.strokeStyle = "#e8ecff";
            amCtx.lineWidth = 3;
            amCtx.beginPath();
            amCtx.arc(320, 175, 100, 0, Math.PI * 2);
            amCtx.fill();
            amCtx.stroke();
            amCtx.restore();
            amPoly([[220, 75], [420, 75], [420, 275], [220, 275]], p, "#6ea8ff", 3);
            amText("2r", 320, 62, "#6ea8ff", 18, (p - 0.7) / 0.3);
          } },
        { cap: "چرا؟ حجم استوانه = πr² × 2r = 2πr³", dur: 2700, draw(p) {
            amBox(487, 130, 285, 46, Math.min(1, p * 2), "#6ea8ff");
            amText("V استوانه = 2πr³", 487, 131, "#dff0ff", 20, Math.min(1, p * 2.4));
          } },
        { cap: "چرا؟ کره دقیقاً دو سوم آن استوانه است (قضیه کاوالیری)", dur: 2800, draw(p) {
            amText("⅔", 320, 180, "#ffd76a", 64, (p - 0.2) / 0.5);
          } },
        { cap: "پس V = ⅔ × 2πr³ = 4⁄3 πr³ ✓", dur: 4400, draw(p) {
            amBox(320, 336, 420, 44, Math.min(1, p * 2), "#ffd76a");
            amText("V = 4⁄3 × πr³", 320, 337, "#ffe9a8", 25, Math.min(1, p * 2.4));
          } },
      ],
    },

    // ===== جبر =====
    "square-sum": {
      steps: [
        { cap: "قدم ۱ — مربعی با ضلع a + b بکش", dur: 2400, draw(p) {
            amPoly([[190, 55], [430, 55], [430, 295], [190, 295]], p, "#e8ecff", 3);
            const la = (p - 0.6) / 0.4;
            amText("a", 265, 42, "#9dffcf", 20, la);
            amText("b", 385, 42, "#6ea8ff", 20, la);
            amText("a + b", 310, 317, "#e8ecff", 18, la);
          } },
        { cap: "قدم ۲ — هر ضلع را در نقطه a تقسیم کن → چهار ناحیه", dur: 2400, draw(p) {
            amLine(340, 55, 340, 295, p, "#9dffcf", 2.5, [10, 7]);
            amLine(190, 205, 430, 205, Math.max(0, (p - 0.35) * 1.6), "#6ea8ff", 2.5, [10, 7]);
          } },
        { cap: "قدم ۳ — چهار تکه: مربع a²، دو مستطیل ab و مربع b²", dur: 3000, draw(p) {
            const cells = [
              { r: [190, 55, 150, 150], c: "rgba(110,168,255,0.5)", l: "a²", lc: "#dff0ff" },
              { r: [340, 55, 90, 150], c: "rgba(157,255,207,0.5)", l: "ab", lc: "#0d2b1e" },
              { r: [190, 205, 150, 90], c: "rgba(157,255,207,0.5)", l: "ab", lc: "#0d2b1e" },
              { r: [340, 205, 90, 90], c: "rgba(255,215,106,0.6)", l: "b²", lc: "#3a2b00" },
            ];
            cells.forEach((c, i) => {
              const ap = clamp01((p - i * 0.17) / 0.4);
              if (ap <= 0) return;
              const [x, y, w, h] = c.r;
              amFill([[x, y], [x + w, y], [x + w, y + h], [x, y + h]], c.c, ap);
              amText(c.l, x + w / 2, y + h / 2, c.lc, 26, (ap - 0.4) / 0.5);
            });
          } },
        { cap: "جمع بزن: a² + ab + ab + b² → (a+b)² = a² + 2ab + b²", dur: 4600, draw(p) {
            amBox(310, 334, 460, 42, Math.min(1, p * 2), "#ffd76a");
            amText("(a+b)² = a² + 2ab + b²", 310, 335, "#ffe9a8", 22, Math.min(1, p * 2.4));
          } },
      ],
      why: [
        { cap: "چرا؟ (a+b)² یعنی مساحت مربعی با ضلع a + b", dur: 2700, draw(p) {
            amPoly([[190, 55], [430, 55], [430, 295], [190, 295]], p, "#e8ecff", 3);
            amFill([[190, 55], [430, 55], [430, 295], [190, 295]], "rgba(110,168,255,0.2)", p);
            amText("(a + b)²", 310, 175, "#dff0ff", 34, (p - 0.5) / 0.4);
          } },
        { cap: "چرا؟ آن را ببر: a² + ab + ab + b² — چیزی گم نمی‌شود", dur: 2900, draw(p) {
            amLine(340, 55, 340, 295, p, "#9dffcf", 2.5, [10, 7]);
            amLine(190, 205, 430, 205, Math.max(0, (p - 0.3) * 1.5), "#6ea8ff", 2.5, [10, 7]);
            const cells = [
              { r: [190, 55, 150, 150], c: "rgba(110,168,255,0.45)", l: "a²" },
              { r: [340, 55, 90, 150], c: "rgba(157,255,207,0.45)", l: "ab" },
              { r: [190, 205, 150, 90], c: "rgba(157,255,207,0.45)", l: "ab" },
              { r: [340, 205, 90, 90], c: "rgba(255,215,106,0.55)", l: "b²" },
            ];
            cells.forEach((c, i) => {
              const ap = clamp01((p - 0.35 - i * 0.12) / 0.35);
              if (ap <= 0) return;
              const [x, y, w, h] = c.r;
              amFill([[x, y], [x + w, y], [x + w, y + h], [x, y + h]], c.c, ap);
              amText(c.l, x + w / 2, y + h / 2, "#fff", 24, ap);
            });
          } },
        { cap: "پس مساحت همان a² + 2ab + b² است → (a+b)² = a² + 2ab + b²", dur: 4400, draw(p) {
            amBox(310, 334, 470, 42, Math.min(1, p * 2), "#ffd76a");
            amText("(a+b)² = a² + 2ab + b²", 310, 335, "#ffe9a8", 22, Math.min(1, p * 2.4));
          } },
      ],
    },
    "diff-squares": {
      steps: [
        { cap: "قدم ۱ — مربعی با ضلع a بکش (مساحت a²)", dur: 2400, draw(p) {
            amPoly([[150, 60], [380, 60], [380, 290], [150, 290]], p, "#e8ecff", 3);
            const la = (p - 0.6) / 0.4;
            amText("a", 265, 310, "#6ea8ff", 20, la);
            amText("a", 138, 178, "#6ea8ff", 20, la, "right");
          } },
        { cap: "قدم ۲ — مربع b × b را از گوشه بردار → a² − b² باقی می‌ماند", dur: 2700, draw(p) {
            amFill([[310, 220], [380, 220], [380, 290], [310, 290]], "rgba(255,107,129,0.55)", 1 - p);
            amPoly([[310, 220], [380, 220], [380, 290], [310, 290]], 1, "rgba(255,107,129,0.8)", 2.5);
            amText("b²", 345, 255, "#ff8f6b", 20, (p - 0.5) / 0.4);
            amText("a² − b²", 240, 150, "#ffe9a8", 26, (p - 0.7) / 0.3);
          } },
        { cap: "قدم ۳ — تکه پایین را بکن و کنار بگذار → مستطیل (a+b) × (a−b)", dur: 3000, draw(p) {
            amFill([[150, 60], [380, 60], [380, 220], [150, 220]], "rgba(110,168,255,0.45)", clamp01(p * 2));
            amFill([[150 + 230 * p, 220 - 160 * p], [310 + 230 * p, 220 - 160 * p], [310 + 230 * p, 290 - 160 * p], [150 + 230 * p, 290 - 160 * p]], "rgba(157,255,207,0.55)", clamp01(p * 2));
            const la = (p - 0.75) / 0.25;
            amText("a + b", 300, 240, "#dff0ff", 19, la);
            amText("a − b", 138, 140, "#9dffcf", 19, la, "right");
          } },
        { cap: "قدم ۴ — مساحت عوض نشد: a² − b² = (a + b)(a − b)", dur: 4600, draw(p) {
            amBox(320, 336, 470, 42, Math.min(1, p * 2), "#ffd76a");
            amText("a² − b² = (a+b)(a−b)", 320, 337, "#ffe9a8", 22, Math.min(1, p * 2.4));
          } },
      ],
      why: [
        { cap: "چرا؟ a² − b² یعنی مساحت مربع a منهای مربع b", dur: 2700, draw(p) {
            amPoly([[150, 60], [380, 60], [380, 290], [150, 290]], p, "#e8ecff", 3);
            amFill([[150, 60], [380, 60], [380, 290], [150, 290]], "rgba(110,168,255,0.25)", p);
            amFill([[310, 220], [380, 220], [380, 290], [310, 290]], "rgba(255,107,129,0.55)", Math.max(0, (p - 0.5) * 2));
            amText("a²", 250, 145, "#dff0ff", 30, (p - 0.4) / 0.3);
            amText("b²", 345, 255, "#ff8f6b", 20, (p - 0.7) / 0.3);
          } },
        { cap: "چرا؟ شکل باقی‌مانده را ببُر و کنارش بگذار → مستطیل می‌شود", dur: 3000, draw(p) {
            amFill([[150, 60], [380, 60], [380, 220], [150, 220]], "rgba(110,168,255,0.45)", 1);
            amFill([[150 + 230 * p, 220 - 160 * p], [310 + 230 * p, 220 - 160 * p], [310 + 230 * p, 290 - 160 * p], [150 + 230 * p, 290 - 160 * p]], "rgba(157,255,207,0.55)", 1);
            amText("b²", 345, 255, "#ff8f6b", 20, 1);
          } },
        { cap: "چرا؟ مستطیل جدید: عرض a−b و طول a+b → مساحت (a+b)(a−b)", dur: 2900, draw(p) {
            amText("a + b", 300, 240, "#dff0ff", 19, (p - 0.3) / 0.3);
            amText("a − b", 138, 140, "#9dffcf", 19, (p - 0.5) / 0.3, "right");
          } },
        { cap: "مساحت که عوض نشده؟ پس a² − b² = (a + b)(a − b) ✓", dur: 4400, draw(p) {
            amBox(320, 336, 470, 42, Math.min(1, p * 2), "#ffd76a");
            amText("a² − b² = (a+b)(a−b)", 320, 337, "#ffe9a8", 22, Math.min(1, p * 2.4));
          } },
      ],
    },
  };

  function animFor(f) {
    if (!f) return null;
    if (f.test_type && ANIMS[f.test_type]) return f.test_type;
    const s = String(f.formula || "").replace(/\s+/g, "");
    if (/a\^2\+b\^2=c\^2/.test(s)) return "pythagoras";
    if (/\\frac\{1\}\{2\}b?h|\\frac12b?h|0\.5b?h/.test(s)) return "triangle-area";
    if (/\(a\+b\)\^2|a\^2\+2ab/.test(s)) return "square-sum";
    if (/\(a-b\)\(a\+b\)|\(a\+b\)\(a-b\)|a\^2-b\^2/.test(s)) return "diff-squares";
    return null;
  }

  function amSync() {
    const steps = amSteps();
    const st = steps[AM.step];
    const cap = $("am-caption");
    cap.textContent = st.cap;
    cap.style.animation = "none";
    void cap.offsetWidth; // ری‌استارت انیمیشن متن
    cap.style.animation = "";
    const atEnd = AM.step === steps.length - 1 && AM.acc >= (st.dur || 2200);
    $("am-play").textContent = AM.playing ? "⏸ مکث" : atEnd ? "▶ از اول" : "▶ ادامه";
    for (const dot of $("am-dots").children) {
      const i = Number(dot.dataset.i);
      dot.className = i === AM.step ? "on" : i < AM.step ? "done" : "";
    }
  }

  function amLoop(now) {
    const steps = amSteps();
    const st = steps[AM.step];
    const dur = st.dur || 2200;
    const dt = now - (AM.last || now);
    AM.last = now;
    if (AM.playing) {
      AM.acc += dt;
      if (AM.acc >= dur) {
        if (AM.step < steps.length - 1) {
          AM.step++;
          AM.acc = 0;
          amSync();
        } else {
          AM.acc = dur;
          AM.playing = false;
          amSync();
        }
      }
    }
    amCtx.clearRect(0, 0, AMW, AMH);
    const p = Math.min(1, AM.acc / dur);
    for (let i = 0; i <= AM.step; i++) steps[i].draw(i < AM.step ? 1 : p);
    AM.raf = requestAnimationFrame(amLoop);
  }

  function openAnim(f) {
    const key = animFor(f);
    if (!key) return;
    AM.key = key;
    AM.track = "steps";
    AM.step = 0;
    AM.acc = 0;
    AM.playing = true;
    AM.last = 0;
    const cls = state.classes.find((c) => Number(c.id) === Number(f.class_id));
    const badge = $("am-class");
    badge.textContent = cls ? cls.name : "";
    if (cls) {
      badge.style.color = classColor(cls.id);
      badge.style.borderColor = classColor(cls.id);
    }
    renderMath($("am-formula"), f.formula);
    if (ANIMS[key].why) show($("am-tracks")); else hide($("am-tracks"));
    amRebuildDots();
    amSync();
    show($("anim-modal"));
    cancelAnimationFrame(AM.raf);
    AM.raf = requestAnimationFrame(amLoop);
  }

  function amClose() {
    cancelAnimationFrame(AM.raf);
    AM.raf = 0;
    AM.playing = false;
    hide($("anim-modal"));
  }

  $("fm-anim").onclick = () => currentFormula && openAnim(currentFormula);

  $("anim-modal").addEventListener("click", (e) => {
    if (e.target === e.currentTarget || e.target.hasAttribute("data-close")) amClose();
  });

  $("am-restart").onclick = () => { AM.step = 0; AM.acc = 0; AM.playing = true; amSync(); };
  $("am-play").onclick = () => {
    const steps = amSteps();
    if (AM.playing) {
      AM.playing = false;
    } else {
      const st = steps[AM.step];
      if (AM.step === steps.length - 1 && AM.acc >= (st.dur || 2200)) { AM.step = 0; AM.acc = 0; }
      AM.playing = true;
    }
    amSync();
  };
  $("am-next").onclick = () => {
    const steps = amSteps();
    if (AM.step < steps.length - 1) {
      AM.step++;
      AM.acc = AM.playing ? 0 : (steps[AM.step].dur || 2200);
      amSync();
    }
  };
  $("am-prev").onclick = () => {
    const steps = amSteps();
    if (AM.step > 0) {
      AM.step--;
      AM.acc = AM.playing ? 0 : (steps[AM.step].dur || 2200);
      amSync();
    }
  };
  $("am-dots").addEventListener("click", (e) => {
    const i = e.target.dataset && e.target.dataset.i;
    if (i === undefined || !AM.key) return;
    AM.step = Number(i);
    AM.acc = AM.playing ? 0 : (amSteps()[AM.step].dur || 2200);
    amSync();
  });
  // جابه‌جایی بین حالت «فرمول» و «چرا؟»
  $("am-tracks").addEventListener("click", (e) => {
    const t = e.target.dataset && e.target.dataset.track;
    if (!t || !AM.key || t === AM.track) return;
    AM.track = t;
    AM.step = 0;
    AM.acc = 0;
    AM.playing = true;
    AM.last = 0;
    amRebuildDots();
    amSync();
  });

  // ---------- مودال اثبات ----------
  function openProof(f) {
    const cls = state.classes.find((c) => Number(c.id) === Number(f.class_id));
    const badge = $("pm-class");
    badge.textContent = cls ? cls.name : "";
    badge.style.color = cls ? classColor(cls.id) : "";
    badge.style.borderColor = cls ? classColor(cls.id) : "";
    renderMath($("pm-formula"), f.formula);
    const steps = String(f.proof || "").split("\n").map((s) => s.trim()).filter(Boolean);
    $("pm-steps").innerHTML = steps.map((s) => `<li>${esc(s)}</li>`).join("");
    show($("proof-modal"));
  }

  $("fm-proof").onclick = () => currentFormula && openProof(currentFormula);

  // بستن مودال اثبات: دکمه × یا کلیک روی پس‌زمینه
  $("proof-modal").addEventListener("click", (e) => {
    if (e.target === e.currentTarget || e.target.hasAttribute("data-close")) hide($("proof-modal"));
  });

  // کلید Escape همه مودال‌ها را می‌بندد
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    const open = [...document.querySelectorAll(".overlay")].filter((o) => !o.classList.contains("hidden"));
    if (!open.length) return;
    const top = open[open.length - 1];
    if (top.id === "test-modal") closeTest();
    else if (top.id === "anim-modal") amClose();
    else hide(top);
  });

  // ---------- مودال تست ----------
  let currentTest = null; // { f, t }
  let lastResult = null;

  function closeTest() {
    hide($("test-modal"));
  }

  $("test-modal").addEventListener("click", (e) => {
    if (e.target === e.currentTarget || e.target.hasAttribute("data-close")) closeTest();
  });

  function openTest(f) {
    const t = TESTS[f.test_type];
    if (!t) return;
    currentTest = { f, t };
    const cls = state.classes.find((c) => Number(c.id) === Number(f.class_id));
    const badge = $("tm-class");
    badge.textContent = cls ? cls.name : "";
    badge.style.color = cls ? classColor(cls.id) : "";
    badge.style.borderColor = cls ? classColor(cls.id) : "";
    renderMath($("tm-formula"), f.formula);
    const wrap = $("tm-inputs");
    wrap.innerHTML = "";
    for (const inp of t.inputs) {
      const div = document.createElement("div");
      div.className = "ti";
      const lab = document.createElement("label");
      lab.textContent = inp.l;
      const input = document.createElement("input");
      input.type = "number";
      input.step = "any";
      input.dataset.k = inp.k;
      input.placeholder = inp.l;
      div.append(lab, input);
      wrap.appendChild(div);
    }
    hide($("tm-solution"));
    hide($("tm-check"));
    $("tm-verdict").textContent = "";
    $("tm-verdict").className = "verdict";
    show($("test-modal"));
    const first = wrap.querySelector("input");
    if (first) first.focus();
  }

  $("fm-test").onclick = () => currentFormula && openTest(currentFormula);

  $("tm-run").onclick = () => {
    if (!currentTest) return;
    const vals = {};
    for (const inp of currentTest.t.inputs) {
      const el = $("tm-inputs").querySelector(`[data-k="${inp.k}"]`);
      const n = Number(el.value);
      if (el.value === "" || !isFinite(n)) {
        toast(`مقدار «${inp.l}» را وارد کن`, 1800);
        el.focus();
        return;
      }
      vals[inp.k] = n;
    }
    let res;
    try {
      res = currentTest.t.solve(vals);
    } catch {
      return;
    }
    const sol = $("tm-solution");
    if (res.error) {
      sol.innerHTML = `<div class="s-error">❌ ${esc(res.error)}</div>`;
      show(sol);
      hide($("tm-check"));
      return;
    }
    lastResult = res.result;
    const lines = res.lines.map((l) => `<div class="s-line">${esc(l)}</div>`).join("");
    const final = `<div class="s-final">= ${fmt(res.result)} ${esc(res.unit || "")}${res.extra ? " &nbsp;|&nbsp; " + esc(res.extra) : ""}</div>`;
    sol.innerHTML = lines + final;
    show(sol);
    show($("tm-check"));
    $("tm-myanswer").value = "";
    $("tm-verdict").textContent = "";
    $("tm-verdict").className = "verdict";
  };

  $("tm-verify").onclick = () => {
    const mine = Number($("tm-myanswer").value);
    const v = $("tm-verdict");
    if ($("tm-myanswer").value === "" || !isFinite(mine)) {
      v.textContent = "یک عدد وارد کن";
      v.className = "verdict no";
      return;
    }
    if (lastResult === null) return;
    const tol = Math.max(0.01, Math.abs(lastResult) * 1e-6);
    if (Math.abs(mine - lastResult) <= tol) {
      v.textContent = "✅ آفرین! جوابت درست است";
      v.className = "verdict ok";
    } else {
      v.textContent = "❌ هنوز درست نیست — مراحل حل را دوباره ببین";
      v.className = "verdict no";
    }
  };

  // ---------- مودال ویرایش (معلم) ----------
  function fillTestSelect(sel, val) {
    sel.innerHTML =
      `<option value="">بدون تست</option>` +
      Object.entries(TESTS).map(([k, t]) => `<option value="${k}">${esc(t.label)}</option>`).join("");
    sel.value = val || "";
  }

  $("fm-edit").onclick = () => {
    const f = currentFormula;
    if (!f || !state.teacher) return;
    $("ed-formula").value = f.formula;
    $("ed-explain").value = f.explanation || "";
    $("ed-proof").value = f.proof || "";
    fillTestSelect($("ed-test"), f.test_type || "");
    show($("edit-modal"));
  };

  $("edit-modal").addEventListener("click", (e) => {
    if (e.target === e.currentTarget || e.target.hasAttribute("data-close")) hide($("edit-modal"));
  });

  $("ed-save").onclick = async () => {
    const f = currentFormula;
    if (!f) return;
    const formula = $("ed-formula").value.trim();
    if (!formula) return toast("متن فرمول خالی است", 1800);
    try {
      const data = await api("/api/formulas/" + f.id, {
        method: "PATCH",
        body: JSON.stringify({
          formula,
          explanation: $("ed-explain").value.trim(),
          proof: $("ed-proof").value,
          test_type: $("ed-test").value,
        }),
      });
      Object.assign(f, data.formula);
      hide($("edit-modal"));
      layout();
      renderChips();
      renderAdminLists();
      updateHint();
      openFormula(f);
      toast("ذخیره شد ✅");
    } catch (e) {
      toast(e.message);
    }
  };

  // ---------- بخش اثبات‌ها و آزمایشگاه ----------
  $("proofs-btn").onclick = () => openList("proof");
  $("lab-btn").onclick = () => openList("lab");
  $("anim-list-btn").onclick = () => openList("anim");

  $("list-modal").addEventListener("click", (e) => {
    if (e.target === e.currentTarget || e.target.hasAttribute("data-close")) hide($("list-modal"));
  });

  function openList(kind) {
    const titles = {
      proof: "🧾 اثبات فرمول‌ها",
      lab: "🧪 آزمایشگاه و تست فرمول‌ها",
      anim: "🎞️ انیمیشن فرمول‌ها",
    };
    const subs = {
      proof: "هر جا فرمولی با راه حل کامل و «چرا؟» ببینی اینجاست",
      lab: "هر جا فرمولی تست عددی دارد را ببین و حساب کن",
      anim: "فرمول‌هایی که انیمیشن مرحله‌ای و «چرا؟» دارند را اینجا ببین",
    };
    $("list-title").textContent = titles[kind] || titles.proof;
    $("list-sub").textContent = subs[kind] || subs.proof;
    const ul = $("list-items");
    ul.innerHTML = "";
    const items = state.formulas
      .filter((f) => {
        if (kind === "proof") return String(f.proof || "").trim();
        if (kind === "anim") return !!animFor(f);
        return f.test_type && TESTS[f.test_type];
      })
      .filter((f) => state.teacher || f.status === "confirmed");
    if (!items.length) {
      const empty = kind === "proof"
        ? "(به معلم بگو برای فرمول‌ها اثبات بنویسد)"
        : kind === "anim"
          ? "(برای این فرمول‌ها انیمیشنی ثبت نشده)"
          : "";
      ul.innerHTML = `<li style="justify-content:center;color:var(--muted)">هنوز موردی ثبت نشده ${empty}</li>`;
    }
    for (const f of items) {
      const cls = state.classes.find((c) => Number(c.id) === Number(f.class_id));
      const pending = f.status !== "confirmed";
      const li = document.createElement("li");
      li.className = "list-row";
      // نشان کلاس
      const badge = document.createElement("span");
      badge.className = "badge";
      badge.textContent = (cls ? cls.name : "") + (pending ? " ⏳ در انتظار" : "");
      if (cls) badge.style.color = classColor(cls.id);
      // وسط: فرمول رندرشده + توضیح
      const main = document.createElement("div");
      main.className = "row-main";
      const fm = document.createElement("div");
      fm.className = "row-formula";
      fm.dir = "ltr";
      renderMath(fm, f.formula);
      const sub = document.createElement("div");
      sub.className = "row-sub";
      if (kind === "proof") {
        const n = String(f.proof || "").split("\n").map((s) => s.trim()).filter(Boolean).length;
        sub.textContent = `🧾 اثبات ${n} مرحله‌ای • کلیک کن ببینی چرا درسته`;
      } else if (kind === "anim") {
        const a = animFor(f);
        const n = (a && a.steps ? a.steps.length : 0);
        sub.textContent = `🎞️ انیمیشن ${n} مرحله‌ای • مرحله‌به‌مرحله ببین چرا درسته`;
      } else {
        const t = TESTS[f.test_type];
        sub.textContent = `🧪 ${t.label} • تست بگیر و جواب خودت رو چک کن`;
      }
      main.append(fm, sub);
      // فلش باز
      const go = document.createElement("span");
      go.className = "row-go";
      go.textContent = "باز کن ←";
      li.append(badge, main, go);
      li.onclick = () => {
        hide($("list-modal"));
        if (kind === "proof") openProof(f);
        else if (kind === "anim") openAnim(f);
        else openTest(f);
      };
      ul.appendChild(li);
    }
    show($("list-modal"));
  }
  // ---------- شهاب‌سنگ‌های تصادفی ----------
  setInterval(() => {
    if (document.hidden) return;
    state.meteors.push({
      x: Math.random() * W * 0.8,
      y: Math.random() * H * 0.4,
      vx: 0.6 + Math.random() * 0.5,
      vy: 0.35 + Math.random() * 0.3,
      start: performance.now(),
      life: 1400,
    });
  }, 7000);

  // ---------- صف انتظار تا بک‌اند بالا بیاید ----------
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  function setStep(i, cls) { $("q" + i).className = "q-step " + cls; }
  function setBar(p) { $("q-fill").style.width = p + "%"; }

  async function boot() {
    const started = Date.now();
    ["q0", "q1", "q2"].forEach((id) => ($(id).className = "q-step"));
    setBar(6);
    $("q-retry").classList.add("hidden");
    $("q-note").textContent = "لطفاً صبر کنید، صف رو به پایانه…";
    setStep(0, "active");

    // مرحله ۱: صبر تا بک‌اند (سرور) بالا بیاید
    const t0 = Date.now();
    let ok = false;
    while (Date.now() - t0 < 20000) {
      try {
        const r = await fetch(API_BASE + "/api/health");
        if (r.ok) { ok = true; break; }
      } catch { /* هنوز بالا نیامده */ }
      await sleep(700);
    }
    if (!ok) {
      setStep(0, "error");
      $("q-note").textContent = "بک‌اند هنوز بالا نیامده… (شاید سرور خاموش است)";
      $("q-retry").classList.remove("hidden");
      return;
    }
    setStep(0, "done");
    setBar(45);

    // مرحله ۲: دادهها
    setStep(1, "active");
    if (state.token) {
      try {
        await api("/api/auth/verify");
        state.teacher = true;
      } catch {
        state.token = "";
        localStorage.removeItem("mg_token");
      }
    }
    updateAdminBtn();
    try {
      await loadAll();
    } catch (e) {
      setStep(1, "error");
      $("q-note").textContent = "خطا در بارگذاری: " + e.message;
      $("q-retry").classList.remove("hidden");
      return;
    }
    setStep(1, "done");
    setBar(80);

    // مرحله ۳: چیدن ستارهها
    setStep(2, "active");
    await sleep(600);
    setStep(2, "done");
    setBar(100);
    $("q-note").textContent = "خوش آمدید! ✨";
    // حداقل زمان نمایش تا انیمیشن صف دیده شود
    const elapsed = Date.now() - started;
    if (elapsed < 2600) await sleep(2600 - elapsed);
    await sleep(350);
    const loading = $("loading");
    loading.classList.add("done");
    setTimeout(() => loading.remove(), 700);
    // بعد از حذف لودینگ، چیدمان با اندازه واقعی هدر دوباره حساب شود
    layout();
  }

  $("q-retry").onclick = () => boot();

  // ---------- راهاندازی ----------
  window.addEventListener("resize", resize);
  resize();
  initBg();
  requestAnimationFrame(draw);
  fillTestSelect($("new-f-test"), "");
  boot();
})();
