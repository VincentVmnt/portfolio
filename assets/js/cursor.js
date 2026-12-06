// Curseur personnalisé : rond en mode différence (noir sur fond clair, inversé sur les images).
//  - il s'étire dans le sens du mouvement ;
//  - sur un lien ou un bouton, il s'agrandit en cercle de contour ;
//  - sur un projet, il devient un grand rond plein marqué VIEW.
// Uniquement avec une souris : sur écran tactile, rien n'est créé.

const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export function initCursor() {
  if (!matchMedia("(hover: hover) and (pointer: fine)").matches) return;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;

  const root = document.createElement("div");
  root.className = "cursor";
  root.setAttribute("aria-hidden", "true");
  root.innerHTML = '<div class="cursor__shape"></div><div class="cursor__label">View</div>';
  document.body.append(root);
  document.documentElement.classList.add("has-cursor");
  const shape = root.firstChild, label = root.lastChild;

  const DOT = 14, RING = 44, VIEW = 108;
  const m = { x: -100, y: -100, seen: false };          // souris
  const c = { x: -100, y: -100, w: DOT, h: DOT, vx: 0, vy: 0, s: 0, a: 0 };   // rendu
  let mode = "dot", target = null, last = performance.now(), down = false;

  addEventListener("pointermove", e => {
    if (e.pointerType !== "mouse") return;
    m.x = e.clientX; m.y = e.clientY;
    if (!m.seen) { m.seen = true; c.x = m.x; c.y = m.y; root.classList.add("is-on"); }
  }, { passive: true });
  document.addEventListener("pointerleave", () => root.classList.remove("is-on"));
  document.addEventListener("pointerenter", e => { if (e.pointerType === "mouse" && m.seen) root.classList.add("is-on"); });
  addEventListener("pointerdown", () => { down = true; root.classList.add("is-down"); });
  addEventListener("pointerup", () => { down = false; root.classList.remove("is-down"); });

  function pick() {
    const el = m.seen ? document.elementFromPoint(m.x, m.y) : null;
    const tile = el?.closest("a.tile, .slide");
    if (tile) return ["view", tile];
    const hit = el?.closest("a, button, [data-cursor]");
    return hit ? ["ring", hit] : ["dot", null];
  }

  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (!m.seen) return;
    [mode, target] = pick();
    root.dataset.mode = mode;

    // position et taille visées
    let tx = m.x, ty = m.y, tw = DOT, th = DOT;
    if (mode === "ring") tw = th = RING;
    else if (mode === "view") tw = th = VIEW;

    const k = 1 - Math.exp(-dt * (mode === "dot" ? 30 : 18));
    const px = c.x, py = c.y;
    c.x = lerp(c.x, tx, k); c.y = lerp(c.y, ty, k);
    const ks = 1 - Math.exp(-dt * 14);
    c.w = lerp(c.w, tw, ks); c.h = lerp(c.h, th, ks);

    // déformation : étirement dans le sens du déplacement
    const vx = (c.x - px) / Math.max(dt, 0.001), vy = (c.y - py) / Math.max(dt, 0.001);
    c.vx = lerp(c.vx, vx, 0.35); c.vy = lerp(c.vy, vy, 0.35);
    const speed = Math.hypot(c.vx, c.vy);
    const sTarget = reduced ? 0 : clamp(speed / 2400, 0, mode === "dot" ? 0.6 : 0.25);
    c.s = lerp(c.s, sTarget, 1 - Math.exp(-dt * 16));
    if (speed > 40) c.a = Math.atan2(c.vy, c.vx);

    const press = down ? 0.85 : 1;
    root.style.transform = `translate3d(${c.x.toFixed(2)}px,${c.y.toFixed(2)}px,0)`;
    shape.style.width = `${c.w.toFixed(2)}px`;
    shape.style.height = `${c.h.toFixed(2)}px`;
    shape.style.transform = `translate(-50%,-50%) rotate(${c.a}rad) scale(${((1 + c.s) * press).toFixed(4)},${((1 - c.s * 0.45) * press).toFixed(4)}) rotate(${-c.a}rad)`;
    label.style.opacity = mode === "view" ? 1 : 0;
  }
  requestAnimationFrame(frame);
}
