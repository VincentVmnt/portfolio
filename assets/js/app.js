// Portfolio Vincent Vimont : navigation entre l'accueil et les projets, défilement continu, filtres.
// Les pages sont déjà rendues en HTML (tools/build.mjs) ; ce script les anime et évite les rechargements.

const html = document.documentElement, body = document.body;
const ROOT = new URL(html.dataset.root || "./", location.href);
const DATA = JSON.parse(document.getElementById("site-data").textContent);
const PROJECTS = DATA.projects;
const DASH = "—";

const $ = (s, c = document) => c.querySelector(s);
const $$ = (s, c = document) => [...c.querySelectorAll(s)];
const abs = p => new URL(p, ROOT).href;
const pad = n => String(n).padStart(2, "0");
const wait = ms => new Promise(r => setTimeout(r, ms));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const mod = (v, n) => ((v % n) + n) % n;
const el = (tag, cls, attrs = {}) => { const n = document.createElement(tag); if (cls) n.className = cls; for (const k in attrs) n.setAttribute(k, attrs[k]); return n; };
const projectUrl = p => abs(`projects/${p.slug}/`);

const reducedMQ = matchMedia("(prefers-reduced-motion: reduce)");
const mobileMQ = matchMedia("(max-width: 1024px), (max-aspect-ratio: 1/1)");

const stage = $("#stage"), track = $("#track");
const cLines = $("#c-lines"), cLabel = $("#c-label"), cNum = $("#c-num");
const filtersNav = $(".filters"), pcol = $(".pcol"), counter = $(".counter");
// éléments qui apparaissent / disparaissent en cascade (le compteur, lui, reste et s'anime)
const homeFx = [...$$(".fx.home-only"), ...$$(".ident .fx"), ...$$(".intro .fx"), ...$$(".filters .chip"), $(".ftoggle")], projFx = [...$$(".fx", pcol), ...$$(".pnav .chip")];

/* ================= Défilement continu ================= */
// Contour d'une image courbée : b > 0, le centre descend (coins relevés) ; b < 0, l'inverse.
function bendPath(w, h, b) {
  const f = v => v.toFixed(1);
  if (b >= 0) return `path("M0 0 Q${f(w / 2)} ${f(2 * b)} ${f(w)} 0 L${f(w)} ${f(h - b)} Q${f(w / 2)} ${f(h + b)} 0 ${f(h - b)} Z")`;
  const k = -b;
  return `path("M0 ${f(k)} Q${f(w / 2)} ${f(-k)} ${f(w)} ${f(k)} L${f(w)} ${f(h)} Q${f(w / 2)} ${f(h - 2 * k)} 0 ${f(h)} Z")`;
}

class Slider {
  constructor(onActive) {
    this.onActive = onActive;
    this.items = []; this.all = []; this.centers = []; this.setH = 1; this.viewH = 1;
    this.pos = 0;          // point du contenu placé au centre de l'écran
    this.boost = 0;        // vitesse ajoutée par la molette ou le doigt (px/s)
    this.auto = true;      // défilement automatique (accueil uniquement)
    this.hold = 1;         // 1 = vitesse normale, 0 = arrêt (survol d'un projet)
    this.holdTarget = 1;
    this.frozen = false;   // immobile pendant les transitions
    this.vel = 0; this.acc = 0; this.last = 0;
    this.active = -1; this.enabled = true; this.drag = null; this.dragged = false;
    this.videoIO = new IntersectionObserver(es => es.forEach(e => {
      const v = e.target;
      if (e.isIntersecting) { v.preload = "auto"; v.play().catch(() => {}); } else v.pause();
    }), { rootMargin: "20% 0px" });

    addEventListener("wheel", e => this.wheel(e), { passive: false });
    stage.addEventListener("pointerdown", e => this.down(e));
    addEventListener("pointermove", e => this.move(e));
    addEventListener("pointerup", e => this.up(e));
    addEventListener("pointercancel", e => this.up(e));
    // un glisser ne doit pas ouvrir le projet situé sous le pointeur
    stage.addEventListener("click", e => { if (this.dragged) { e.preventDefault(); e.stopPropagation(); this.dragged = false; } }, true);
    stage.addEventListener("dragstart", e => e.preventDefault());
    new ResizeObserver(() => this.measure()).observe(stage);
  }

  mount(items, start = 0) {
    this.videoIO.disconnect();
    this.set = el("div", "set");
    items.forEach(n => this.set.append(n));
    track.replaceChildren(this.set);
    this.items = items; this.active = -1; this.boost = 0; this.vel = 0; this.acc = 0;
    this.measure(start);
  }

  measure(start) {
    if (!this.set) return;
    const keep = this.setH > 1 ? this.pos / this.setH : 0;
    [...track.children].slice(1).forEach(n => n.remove());
    $$("video", track).forEach(v => this.videoIO.observe(v));
    if (!this.enabled) {
      track.style.transform = "";
      this.collect(); this.all.forEach(a => { a.el.style.transform = a.el.style.clipPath = ""; if (a.media) a.media.style.transform = ""; });
      return;
    }
    this.viewH = stage.clientHeight; this.setH = Math.max(1, this.set.offsetHeight);
    this.centers = this.items.map(n => n.offsetTop + n.offsetHeight / 2);
    const copies = Math.ceil(this.viewH / this.setH) + 1;
    for (let i = 1; i < copies; i++) {
      const c = this.set.cloneNode(true);
      c.setAttribute("aria-hidden", "true");
      $$("a, video, .slide", c).forEach(n => n.setAttribute("tabindex", "-1"));
      $$("img", c).forEach(n => n.classList.remove("is-wait"));
      $$("video", c).forEach(v => { v.muted = true; this.videoIO.observe(v); });   // une copie ne reprend pas la propriété muted
      track.append(c);
    }
    this.collect();
    this.pos = start != null ? this.centers[start] ?? 0 : keep * this.setH;
    this.last = this.pos;
    this.render();
  }
  collect() {
    // y/vy : décalage du cadre (ressort) ; b/vb : courbure ; m/vm : décalage de l'image dans son cadre
    this.all = $$(".tile, .slide", track).map(n => ({ el: n, media: n.querySelector("img, video"), top: n.offsetTop, h: n.offsetHeight, w: n.offsetWidth, y: 0, vy: 0, b: 0, vb: 0, m: 0, vm: 0 }));
  }
  els() { return this.all.map(a => a.el); }

  setEnabled(on) { if (on !== this.enabled) { this.enabled = on; this.measure(0); } }
  get base() { return reducedMQ.matches || !this.auto ? 0 : this.set.offsetWidth * 0.058; }   // vitesse de croisière, du bas vers le haut

  wheel(e) {
    if (!this.enabled || e.ctrlKey) return;
    if (e.target.closest?.(".ptext.is-scroll")) return;
    e.preventDefault();
    if (this.frozen) return;
    const unit = e.deltaMode === 1 ? 32 : e.deltaMode === 2 ? this.viewH : 1;
    this.boost = clamp(this.boost + e.deltaY * unit * 7, -7000, 7000);
  }
  nudge(dir) { if (!this.frozen) this.boost = clamp(this.boost + dir * 1400, -7000, 7000); }

  down(e) {
    if (!this.enabled || this.frozen || (e.pointerType === "mouse" && e.button !== 0)) return;
    this.drag = { id: e.pointerId, y: e.clientY, pos: this.pos, cur: this.pos, t: performance.now(), v: 0, moved: false };
    this.dragged = false;
  }
  move(e) {
    const d = this.drag;
    if (!d || e.pointerId !== d.id) return;
    const dy = e.clientY - d.y;
    if (!d.moved && Math.abs(dy) < 6) return;
    if (!d.moved) { d.moved = true; stage.classList.add("is-drag"); try { stage.setPointerCapture(d.id); } catch {} }
    const now = performance.now(), next = d.pos - dy;
    d.v = d.v * 0.7 + ((next - d.cur) / Math.max(1, now - d.t)) * 1000 * 0.3;
    d.cur = next; d.t = now; this.pos = next; this.boost = 0;
  }
  up(e) {
    const d = this.drag;
    if (!d || e.pointerId !== d.id) return;
    this.drag = null; stage.classList.remove("is-drag");
    if (d.moved) { this.dragged = true; this.boost = clamp(d.v, -7000, 7000); setTimeout(() => { this.dragged = false; }, 60); }
  }

  frame(dt) {
    if (!this.enabled || !this.set || dt <= 0) return;
    this.hold += (this.holdTarget - this.hold) * (1 - Math.exp(-dt * (this.holdTarget < this.hold ? 7 : 2.5)));
    if (Math.abs(this.hold - this.holdTarget) < 0.004) this.hold = this.holdTarget;
    if (!this.drag?.moved && !this.frozen) {
      this.pos += (this.base * this.hold + this.boost) * dt;
      this.boost *= Math.exp(-dt * 2.6);
      if (Math.abs(this.boost) < 2) this.boost = 0;
    }
    if (this.frozen) this.boost = 0;
    // vitesse réelle (molette, doigt ou croisière), pour la physique des images
    let delta = this.pos - this.last;
    if (Math.abs(delta) > this.setH / 2) delta -= Math.sign(delta) * this.setH;
    const pv = this.vel;
    this.vel += (delta / dt - this.vel) * (1 - Math.exp(-dt * 12));
    this.acc = clamp((this.vel - pv) / dt, -60000, 60000);
    this.render(dt);
    this.last = this.pos;
  }
  render(dt = 0) {
    this.pos = mod(this.pos, this.setH);
    const shift = mod(this.pos - this.viewH / 2, this.setH), vh = this.viewH;
    track.style.transform = `translate3d(0,${(-shift).toFixed(2)}px,0)`;

    // Physique : chaque image est une masse accrochée à sa place par un ressort.
    // Quand le défilement accélère, elle prend du retard, se courbe sous son poids, puis revient en oscillant un peu.
    const still = reducedMQ.matches, h = Math.min(dt, 1 / 30), n = h > 0 ? 2 : 0, sub = h / 2;
    for (const a of this.all) {
      const y = a.top - shift;
      if (y > vh + 200 || y + a.h < -200) {
        if (a.y || a.b) { a.y = a.vy = a.b = a.vb = a.m = a.vm = 0; a.el.style.transform = a.el.style.clipPath = ""; }
        continue;
      }
      const c = y + a.h / 2, rel = clamp((c - vh / 2) / (vh / 2 + a.h / 2), -1, 1), t = clamp(c / vh, 0, 1);
      if (!still) {
        // les images à l'arrière du mouvement sont un peu plus « lourdes »
        const mass = 0.75 + 0.5 * (this.vel >= 0 ? t : 1 - t);
        const bendTarget = clamp(this.vel / 3200, -1, 1) * a.h * 0.016;
        for (let i = 0; i < n; i++) {
          a.vy += (this.acc * 0.028 * mass - 110 * a.y - 9.5 * a.vy) * sub; a.y += a.vy * sub;
          a.vb += (90 * (bendTarget - a.b) - 8 * a.vb) * sub; a.b += a.vb * sub;
          a.vm += (this.acc * 0.02 * mass - 70 * a.m - 7.5 * a.vm) * sub; a.m += a.vm * sub;
        }
      }
      if (y > vh || y + a.h < 0) continue;
      const moving = Math.abs(a.y) + Math.abs(a.b) + Math.abs(a.vy) * 0.02 > 0.15;
      // écrasement / étirement à volume constant, selon la vitesse du ressort
      const st = clamp(a.vy / 4000, -0.025, 0.025);
      a.el.style.transform = moving ? `translate3d(0,${a.y.toFixed(2)}px,0) scale(${(1 / (1 + st)).toFixed(4)},${(1 + st).toFixed(4)})` : "";
      a.el.style.clipPath = moving && Math.abs(a.b) > 0.6 ? bendPath(a.w, a.h, a.b) : "";
      if (a.media) a.media.style.transform = still ? "" : `translate3d(0,${(-rel * a.h * 0.16 + a.m).toFixed(2)}px,0)`;
    }

    let best = 0, bd = Infinity;
    for (let i = 0; i < this.centers.length; i++) {
      let dd = Math.abs(this.centers[i] - this.pos); dd = Math.min(dd, this.setH - dd);
      if (dd < bd) { bd = dd; best = i; }
    }
    if (best !== this.active) { this.active = best; this.onActive(best); }
  }
}

/* ================= Compteur (lignes + "02—04") ================= */
// Le compteur reste à l'écran : les lignes s'ajoutent ou se retirent une à une, les chiffres défilent.
const STEP_MS = 65;
function rollTo(box, text, dir) {            // remplace le contenu d'une case en le faisant glisser
  const cur = box.lastElementChild;
  if (cur && cur.textContent === text && !cur.dataset.leaving) return;
  const next = document.createElement("span");
  next.textContent = text;
  box.append(next);
  if (!cur || reducedMQ.matches) { cur?.remove(); return; }
  const y = dir >= 0 ? 100 : -100, o = { duration: 380, easing: "cubic-bezier(.22,1,.36,1)" };
  cur.dataset.leaving = "1";
  next.animate([{ transform: `translateY(${y}%)`, opacity: 0 }, { transform: "translateY(0)", opacity: 1 }], o);
  cur.animate([{ transform: "translateY(0)", opacity: 1 }, { transform: `translateY(${-y}%)`, opacity: 0 }], { ...o, fill: "forwards" }).onfinish = () => cur.remove();
}
class Odometer {                             // nombre à deux chiffres qui monte ou descend pas à pas
  constructor(el) { this.el = el; this.value = parseInt(el.textContent, 10) || 0; this.target = this.value; this.timer = 0; }
  set(v) { this.target = v; if (!this.timer) this.step(); }
  step() {
    if (this.value === this.target) { this.timer = 0; return; }
    const dir = Math.sign(this.target - this.value);
    const jump = Math.max(1, Math.ceil(Math.abs(this.target - this.value) / 8));   // grands écarts : jamais plus de 8 pas
    this.value += dir * jump;
    const s = pad(this.value);
    [...this.el.children].forEach((d, k) => rollTo(d, s[k], dir));
    this.timer = setTimeout(() => this.step(), STEP_MS);
  }
}
const [odoActive, odoTotal] = $$("#c-num .odo").map(n => new Odometer(n));
const cLabelBox = $("#c-label");
const liveLines = () => [...cLines.children].filter(l => !l.classList.contains("is-out"));
let lineTimer = 0, activeIdx = 0;
function paintLines() { liveLines().forEach((l, k) => l.classList.toggle("on", k === activeIdx)); }
function setLines(n) {
  clearTimeout(lineTimer);
  const step = () => {
    const cur = liveLines();
    if (cur.length < n) {                    // ajoute une ligne en bas de la pile
      const l = el("i", "is-new"); cLines.append(l);
      requestAnimationFrame(() => requestAnimationFrame(() => l.classList.remove("is-new")));
    } else if (cur.length > n) {             // retire la dernière ligne
      const l = cur[cur.length - 1]; l.classList.add("is-out"); l.classList.remove("on");
      setTimeout(() => l.remove(), 420);
    } else return;
    paintLines();
    lineTimer = setTimeout(step, reducedMQ.matches ? 0 : STEP_MS);
  };
  step();
  cLines.style.setProperty("--lg", n > 9 ? `${Math.max(2, 90 / (n - 1) - 1).toFixed(1)}px` : "");
}
function setCounter(label, n) {
  rollTo(cLabelBox, label, 1);
  setLines(n);
  odoTotal.set(n);
}
function setActive(i) {
  activeIdx = i; paintLines();
  odoActive.set(i + 1);
}

/* ================= Rendu ================= */
function watchImg(img) {
  if (img.complete && img.naturalWidth) return img;
  img.classList.add("is-wait");
  const done = () => img.classList.remove("is-wait");
  img.addEventListener("load", done, { once: true }); img.addEventListener("error", done, { once: true });
  return img;
}
function tileEl(p, i) {
  if (!p) return el("div", "tile tile--ph fx", { "aria-hidden": "true" });     // emplacement réservé à un futur projet
  const a = el("a", "tile fx", { href: projectUrl(p), "data-nav": "", "data-slug": p.slug });
  const img = el("img", "", { width: p.thumb.w, height: p.thumb.h, alt: `${p.title}, ${p.type}`, decoding: "async", draggable: "false" });
  if (i === 0) img.setAttribute("fetchpriority", "high");
  img.src = abs(p.thumb.src);
  a.append(watchImg(img));
  return a;
}
function slideEls(p) {
  const fig = (w, h, child) => {
    const f = el("figure", "slide fx", { tabindex: "0", role: "button", "aria-label": `Open ${child.getAttribute("alt") || child.getAttribute("aria-label") || "media"} in full screen` });
    f.style.aspectRatio = `${w} / ${h}`; f.append(child); return f;
  };
  const vid = (m, label) => {
    const v = el("video", "", { poster: abs(m.poster), width: m.w, height: m.h, playsinline: "", muted: "", loop: "", preload: "none", "aria-label": label });
    v.muted = true; v.src = abs(m.src);
    if (m.audio === false) v.dataset.noaudio = "";      // pas de piste son : pas de bouton Mute en plein écran
    return fig(m.w, m.h, v);
  };
  const out = p.video ? [vid(p.video, `${p.title}, video`)] : [];   // la vidéo principale est facultative
  return [...out, ...p.gallery.map((g, i) => {
    if (g.poster) return vid(g, `${p.title}, video ${i + 1}`);      // la galerie peut contenir des vidéos
    const img = el("img", "", { width: g.w, height: g.h, alt: `${p.title}, ${p.type}, image ${i + 1}`, decoding: "async", draggable: "false" });
    if (i > 1) img.loading = "lazy";
    img.src = abs(g.src);
    return fig(g.w, g.h, watchImg(img));
  })];
}
function textHtml(p) {
  const esc = s => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const paras = t => t.split(/\n\s*\n/).map(s => {
    const m = s.match(/^([A-Z][^:.\n]{2,32}):\s+([\s\S]*)$/);
    return m ? `<p><strong>${esc(m[1])}:</strong> ${esc(m[2])}</p>` : `<p>${esc(s)}</p>`;
  }).join("");
  return `<div class="ptext__lead">${paras(p.text)}</div>` +
    (p.text2 ? `<div class="ptext__more">${p.title2 ? `<h2>${esc(p.title2)}</h2>` : ""}${paras(p.text2)}</div>` : "");
}
function setMeta(title, description, url) {
  document.title = title;
  $('meta[name="description"]')?.setAttribute("content", description);
  $('meta[property="og:title"]')?.setAttribute("content", title);
  $('meta[property="og:description"]')?.setAttribute("content", description);
  const canon = $('link[rel="canonical"]');
  if (canon) { const base = canon.href.replace(/projects\/[^/]+\/$/, ""); canon.href = base + url; $('meta[property="og:url"]')?.setAttribute("content", base + url); }
}
const clip = (s, n) => { s = s.replace(/\s+/g, " ").trim(); return s.length <= n ? s : s.slice(0, s.lastIndexOf(" ", n - 1)) + "…"; };

/* ================= Fondus en cascade ================= */
// Les éléments partent (ou arrivent) un par un, dans l'ordre de leur position à l'écran, du haut vers le bas.
const STEP = 60, OUT_DUR = 450, IN_DUR = 800;
const visible = n => !n.hidden && n.getClientRects().length > 0;
function stagger(els) {             // délai = rang de l'élément, triés de haut en bas
  const list = els.filter(visible).map(n => ({ n, top: Math.max(0, n.getBoundingClientRect().top) })).sort((a, b) => a.top - b.top);
  let rank = -1, prev = -1e9;
  for (const it of list) {
    if (it.top > innerHeight) { it.n.style.setProperty("--d", "0ms"); continue; }   // hors écran : pas d'attente
    if (it.top - prev > 4) { rank++; prev = it.top; }
    it.n.style.setProperty("--d", `${reducedMQ.matches ? 0 : rank * STEP}ms`);
  }
  return Math.max(0, rank) * STEP;
}
function fxOut(els) {
  const max = stagger(els);
  els.filter(visible).forEach(n => { n.classList.remove("is-below", "no-anim"); n.classList.add("is-above"); });
  return max + OUT_DUR;
}
function fxPrep(els) {            // place sous la position finale, sans transition
  els.forEach(n => { n.classList.add("no-anim", "is-below"); n.classList.remove("is-above"); });
  void body.offsetHeight;
  els.forEach(n => n.classList.remove("no-anim"));
}
function fxIn(els) {
  const max = stagger(els);
  els.filter(visible).forEach(n => n.classList.remove("is-below", "is-above"));
  return max + IN_DUR;
}

/* ================= État ================= */
const state = { view: body.dataset.view, slug: body.dataset.slug || null, filter: null, busy: false, queued: null };
const projectsFor = f => (f ? PROJECTS.filter(p => p.categories.includes(f)) : PROJECTS);
const itemsFor = f => {
  const n = (f && DATA.filters.find(x => x.id === f)?.placeholders) || 0;
  return [...projectsFor(f), ...Array(n).fill(null)];
};
const bySlug = s => PROJECTS.find(p => p.slug === s);
let homeStart = 0;

const slider = new Slider(i => setActive(i));

function mountHome() {
  const list = itemsFor(state.filter);
  setCounter("Projects", list.length);
  stage.setAttribute("aria-label", "Projects");
  slider.auto = true;
  slider.setEnabled(true);
  slider.mount(list.map(tileEl), clamp(homeStart, 0, list.length - 1));
}
function mountProject(p) {
  $("#p-title").textContent = p.title;
  $("#p-type").textContent = p.type;
  $("#p-text .ptext__in").innerHTML = textHtml(p);
  const i = PROJECTS.indexOf(p);    // Next / Previous parcourent tous les projets, quel que soit le filtre
  $("#p-next").href = projectUrl(PROJECTS[(i + 1) % PROJECTS.length]);
  $("#p-prev").href = projectUrl(PROJECTS[(i - 1 + PROJECTS.length) % PROJECTS.length]);
  $("#p-close").href = ROOT.href;
  setCounter("Images", (p.video ? 1 : 0) + p.gallery.length);
  stage.setAttribute("aria-label", `${p.title}, images`);
  slider.auto = false;          // en vue projet, les images ne bougent qu'à la molette ou au doigt
  slider.holdTarget = slider.hold = 1;
  applyFlow();
  slider.mount(slideEls(p), 0);
  requestAnimationFrame(fitText);
}
function fitText() {
  const t = $("#p-text");
  t.classList.remove("is-scroll");
  if (!html.classList.contains("is-flow") && t.scrollHeight > t.clientHeight + 2) { t.classList.add("is-scroll"); t.scrollTop = 0; }
}
function applyFlow() {            // sur mobile, la vue projet est une page qui défile normalement
  const flow = state.view === "project" && mobileMQ.matches;
  html.classList.toggle("is-flow", flow);
  slider.setEnabled(!flow);
}

/* ================= Navigation ================= */
function parse(url) {
  const u = new URL(url, location.href);
  if (u.origin !== location.origin || !u.pathname.startsWith(ROOT.pathname)) return null;
  const rest = u.pathname.slice(ROOT.pathname.length).replace(/index\.html$/, "");
  const m = rest.match(/^projects\/([^/]+)\/?$/);
  if (m) return bySlug(decodeURIComponent(m[1])) ? { view: "project", slug: m[1] } : null;
  return rest === "" ? { view: "home", slug: null } : null;
}

async function go(route, { push = true } = {}) {
  if (lb.open) { await lbClose(); }
  setMenu(false);
  if (state.busy) { state.queued = { route, push }; return; }
  if (route.view === state.view && route.slug === state.slug) return;
  state.busy = true;
  const from = state.view, p = route.slug && bySlug(route.slug);
  if (push) history.pushState(route, "", p ? projectUrl(p) : ROOT.href);

  // 1. sortie en cascade, du haut vers le bas
  slider.frozen = true;
  // d'un projet à l'autre, la navigation (Next / Close / Previous) reste en place
  const keepNav = from === "project" && route.view === "project";
  const projOut = keepNav ? projFx.filter(n => !n.closest(".pnav")) : projFx;
  if (from === "home") {
    homeStart = slider.active;
    await wait(fxOut([...homeFx, ...slider.els()]));
  } else {
    await wait(fxOut([...projOut, ...slider.els()]));
  }

  // 2. bascule
  state.view = route.view; state.slug = route.slug;
  body.dataset.view = route.view;
  if (p) body.dataset.slug = p.slug; else delete body.dataset.slug;
  const toHome = route.view === "home";
  $$(".home-only").forEach(n => { n.hidden = !toHome; });
  $$(".proj-only").forEach(n => { n.hidden = toHome; });
  scrollTo(0, 0);
  if (toHome) {
    applyFlow(); mountHome();
    setMeta(DATA.site.title, DATA.site.description, "");
  } else {
    mountProject(p);
    setMeta(`${p.title}, ${p.type} | ${DATA.site.name}`, clip(p.text, 158), `projects/${p.slug}/`);
  }

  // 3. entrée en cascade, du haut vers le bas
  const incoming = [...(toHome ? homeFx : projOut), ...slider.els()];
  fxPrep(incoming);
  await wait(30);
  const t = fxIn(incoming);
  slider.frozen = false;
  if (!toHome) $("#p-title").focus({ preventScroll: true });
  await wait(Math.min(t, 700));
  state.busy = false;
  if (state.queued) { const q = state.queued; state.queued = null; go(q.route, { push: q.push }); }
}

document.addEventListener("click", e => {
  const a = e.target.closest("a[data-nav]");
  if (!a || e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
  const route = parse(a.href);
  if (!route) return;
  e.preventDefault();
  go(route);
});
addEventListener("popstate", () => { const r = parse(location.href); if (r) go(r, { push: false }); });

// survol d'un projet : le défilement s'arrête (l'image se colorise en CSS)
let overTile = false;
const syncHold = () => { slider.holdTarget = state.view === "home" && overTile ? 0 : 1; };
stage.addEventListener("pointerover", e => { if (e.pointerType === "mouse") { overTile = !!e.target.closest(".tile"); syncHold(); } });
stage.addEventListener("pointerleave", () => { overTile = false; syncHold(); });


/* ================= Filtres ================= */
// Tablette et mobile : les catégories sont dans un menu qui se déploie depuis le bouton burger.
const ftoggle = $(".ftoggle"), ftoggleTxt = $(".ftoggle__txt");
function setMenu(open) {
  html.classList.toggle("filters-open", open);
  ftoggle.setAttribute("aria-expanded", String(open));
}
ftoggle.addEventListener("click", () => setMenu(!html.classList.contains("filters-open")));
$(".fscrim").addEventListener("click", () => setMenu(false));
mobileMQ.addEventListener("change", () => setMenu(false));

filtersNav.addEventListener("click", async e => {
  const b = e.target.closest("[data-filter]");
  if (!b || state.busy) return;
  state.busy = true;
  const next = b.dataset.filter ? (state.filter === b.dataset.filter ? null : b.dataset.filter) : null;   // "Reset filter" : data-filter vide
  if (next === state.filter) { state.busy = false; return; }
  state.filter = next;
  $$("[data-filter]:not(.chip--reset)", filtersNav).forEach(n => n.setAttribute("aria-pressed", String(n.dataset.filter === state.filter)));
  filtersNav.classList.toggle("has-filter", !!state.filter);
  ftoggleTxt.textContent = state.filter ? DATA.filters.find(f => f.id === state.filter).label : "Filter";
  setTimeout(() => setMenu(false), 180);    // le menu se referme après le choix
  slider.frozen = true;
  await wait(fxOut(slider.els()));
  homeStart = 0; mountHome();
  const incoming = slider.els();
  fxPrep(incoming); await wait(30);
  const t = fxIn(incoming);
  slider.frozen = false;
  await wait(Math.min(t, 600));
  state.busy = false;
});

/* ================= Plein écran (vue projet) ================= */
// Un clic sur une image ou une vidéo l'agrandit depuis sa place dans le slider ; Close (ou Échap) la ramène.
const lb = {
  root: $("#lightbox"), bg: $("#lightbox .lightbox__bg"), sound: $("#lb-sound"), close: $("#lb-close"),
  fig: null, el: null, busy: false,
  get open() { return !!this.fig; },
};
const LB_EASE = "cubic-bezier(.22,1,.36,1)";
function lbTarget(w, h) {           // rectangle final : le média entier, centré, à côté des boutons
  const ctrl = lb.root.querySelector(".lightbox__ctrl").getBoundingClientRect();
  const m = innerWidth - ctrl.right, mobile = mobileMQ.matches, ctrlW = ctrl.width;   // marge réelle, mesurée sur les boutons
  const padX = mobile ? 16 : m + ctrlW + 24, padTop = mobile ? 16 : m, padBot = mobile ? 76 : m;
  const bw = innerWidth - padX * 2, bh = innerHeight - padTop - padBot;
  const k = Math.min(bw / w, bh / h);
  const W = w * k, H = h * k;
  return { left: (innerWidth - W) / 2, top: padTop + (bh - H) / 2, width: W, height: H };
}
// Le média est dans un cadre qui rogne (comme le cadre du slider). Au départ, le cadre a la taille de la case du slider
// et l'image y est agrandie et décalée exactement comme dans le slider ; les deux s'animent ensemble jusqu'au plein écran.
// Tout est calculé en position écran, donc le masque et l'image restent parfaitement alignés pendant le mouvement.
const box = r => ({ left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
function sliderPose(fig, w, h) {
  const src = fig.querySelector("img, video");
  const fr = fig.getBoundingClientRect(), mr = src.getBoundingClientRect();
  const W = mr.height * w / h;
  return {
    frame: box(fr),
    media: box({ left: (fr.width - W) / 2, top: mr.top - fr.top, width: W, height: mr.height }),
  };
}
const fullPose = to => ({ frame: box(to), media: box({ left: 0, top: 0, width: to.width, height: to.height }) });
function animatePose(from, to, opts) {
  return Promise.all([
    lb.frame.animate([from.frame, to.frame], opts).finished,
    lb.el.animate([from.media, to.media], opts).finished,
  ]).catch(() => {});
}
function applyPose(p) { Object.assign(lb.frame.style, p.frame); Object.assign(lb.el.style, p.media); }
function lbSyncSound() {
  const v = lb.el?.tagName === "VIDEO" && !("noaudio" in lb.el.dataset) ? lb.el : null;
  lb.sound.hidden = !v;
  if (!v) return;
  lb.sound.querySelector(".chip__txt").textContent = v.muted ? "Unmute" : "Mute";
  lb.sound.classList.toggle("is-muted", v.muted);
  lb.sound.setAttribute("aria-pressed", String(!v.muted));
}
async function lbOpen(fig) {
  if (lb.open || lb.busy || state.busy) return;
  const src = fig.querySelector("img, video");
  if (!src) return;
  lb.busy = true; lb.fig = fig; slider.frozen = true;
  const isVideo = src.tagName === "VIDEO";
  const w = +src.getAttribute("width") || src.videoWidth || src.naturalWidth || 16, h = +src.getAttribute("height") || src.videoHeight || src.naturalHeight || 9;
  let el;
  if (isVideo) {
    el = el_video(src);
  } else {
    el = document.createElement("img");
    el.src = src.currentSrc || src.src; el.alt = src.alt; el.decoding = "async";
  }
  el.className = "lightbox__el";
  const frame = document.createElement("div");
  frame.className = "lightbox__frame";
  frame.append(el);
  lb.root.querySelector(".lightbox__media").replaceChildren(frame);
  lb.el = el; lb.frame = frame; lb.w = w; lb.h = h; lbSyncSound();
  lb.root.hidden = false;
  const from = sliderPose(fig, w, h), full = fullPose(lbTarget(w, h));
  applyPose(full);
  fig.classList.add("is-lifted");
  void lb.root.offsetHeight;
  lb.root.classList.add("is-open");
  html.classList.add("lb-open");
  if (!reducedMQ.matches) await animatePose(from, full, { duration: 700, easing: LB_EASE });
  lb.close.focus({ preventScroll: true });
  lb.busy = false;
}
function el_video(src) {
  const v = document.createElement("video");
  v.src = src.currentSrc || src.src; v.poster = src.poster || "";
  if ("noaudio" in src.dataset) v.dataset.noaudio = "";
  v.playsInline = true; v.loop = true; v.muted = false;      // le clic de l'utilisateur autorise le son
  v.setAttribute("aria-label", src.getAttribute("aria-label") || "");
  v.addEventListener("loadedmetadata", () => { try { v.currentTime = src.currentTime || 0; } catch {} }, { once: true });
  v.play().catch(() => { v.muted = true; v.play().catch(() => {}); lbSyncSound(); });
  return v;
}
async function lbClose() {
  if (!lb.open || lb.busy) return;
  lb.busy = true;
  const fig = lb.fig, el = lb.el;
  const src = fig.querySelector("video");
  if (src && el.tagName === "VIDEO") { try { src.currentTime = el.currentTime; } catch {} el.muted = true; }
  const back = sliderPose(fig, lb.w, lb.h), full = fullPose(lbTarget(lb.w, lb.h));
  lb.root.classList.remove("is-open");
  html.classList.remove("lb-open");
  if (!reducedMQ.matches) await animatePose(full, back, { duration: 600, easing: LB_EASE, fill: "forwards" });
  fig.classList.remove("is-lifted");
  el.pause?.();
  lb.root.hidden = true;
  lb.root.querySelector(".lightbox__media").replaceChildren();
  lb.fig = lb.el = lb.frame = null; slider.frozen = false; lb.busy = false;
  (fig.closest("[aria-hidden]") ? $("#p-title") : fig).focus?.({ preventScroll: true });
}
stage.addEventListener("click", e => {
  const fig = state.view === "project" && e.target.closest(".slide");
  if (fig) { e.preventDefault(); lbOpen(fig); }
});
lb.close.addEventListener("click", lbClose);
lb.bg.addEventListener("click", lbClose);
lb.sound.addEventListener("click", () => { if (lb.el?.tagName === "VIDEO") { lb.el.muted = !lb.el.muted; if (!lb.el.muted) lb.el.play().catch(() => {}); lbSyncSound(); } });
addEventListener("resize", () => {
  if (!lb.open || lb.busy) return;
  applyPose(fullPose(lbTarget(lb.w, lb.h)));
});

/* ================= Clavier ================= */
addEventListener("keydown", e => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (lb.open) { if (e.key === "Escape") { e.preventDefault(); lbClose(); } return; }
  if (html.classList.contains("filters-open") && e.key === "Escape") { setMenu(false); ftoggle.focus(); return; }
  if ((e.key === "Enter" || e.key === " ") && document.activeElement?.classList.contains("slide")) { e.preventDefault(); lbOpen(document.activeElement); return; }
  if (e.key === "ArrowDown") { slider.nudge(1); e.preventDefault(); }
  else if (e.key === "ArrowUp") { slider.nudge(-1); e.preventDefault(); }
  else if (state.view === "project") {
    if (e.key === "Escape") $("#p-close").click();
    else if (e.key === "ArrowRight") $("#p-next").click();
    else if (e.key === "ArrowLeft") $("#p-prev").click();
  }
});

/* ================= Boucle ================= */
let last = performance.now();
function loop(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  slider.frame(dt);
  requestAnimationFrame(loop);
}

/* ================= Démarrage ================= */
// le curseur suit la même version que ce script (évite un ancien fichier en cache)
import(`./cursor.js${new URL(import.meta.url).search}`).then(m => m.initCursor()).catch(() => {});
mobileMQ.addEventListener("change", () => { applyFlow(); if (state.view === "project") fitText(); });
addEventListener("resize", () => { if (state.view === "project") fitText(); });
$$("link[href]").forEach(l => { l.href = l.href; });      // chemins absolus : ils restent valables quand l'URL change sans rechargement
history.replaceState({ view: state.view, slug: state.slug }, "");
if (state.view === "project") mountProject(bySlug(state.slug)); else mountHome();
// Apparition initiale : les textes en cascade, puis les images du slider en fondu, l'une après l'autre.
// On attend (au plus 1,2 s) que les premières images soient prêtes, pour que le fondu se voie vraiment.
(async () => {
  const shown = slider.all.filter(a => { const r = a.el.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight; });
  const imgs = shown.map(a => a.el.querySelector("img")).filter(Boolean);
  await Promise.race([Promise.all(imgs.map(i => (i.decode ? i.decode() : Promise.resolve()).catch(() => {}))), wait(1200)]);
  const still = reducedMQ.matches;
  const onScreen = slider.all.filter(a => { const r = a.el.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight; });   // mesuré au moment du fondu
  html.classList.add("is-intro");
  // textes et navigation en cascade (le compteur a son propre ordre, plus bas)
  const last = stagger([...$$(".fx")].filter(n => !n.closest("#track") && !n.closest(".counter")));
  // images : plus lentes, avec un léger délai, l'une après l'autre
  onScreen.sort((a, b) => a.el.getBoundingClientRect().top - b.el.getBoundingClientRect().top)
    .forEach((a, k) => a.el.style.setProperty("--d", `${still ? 0 : 500 + k * 320}ms`));
  // compteur : le mot, puis les chiffres, puis les lignes qui se tracent une à une
  const lines = [...cLines.children];
  const t0 = still ? 0 : last + 150;
  cLabelBox.style.setProperty("--d", `${t0}ms`);
  $("#c-num").style.setProperty("--d", `${still ? 0 : t0 + 300}ms`);
  lines.forEach(l => l.classList.add("is-new"));
  void body.offsetHeight;          // état de départ bien pris en compte avant les fondus
  html.classList.add("is-ready");
  lines.forEach((l, k) => setTimeout(() => l.classList.remove("is-new"), still ? 0 : t0 + 750 + k * 90));
  setTimeout(() => html.classList.remove("is-intro"), 4000);
})();
requestAnimationFrame(loop);
