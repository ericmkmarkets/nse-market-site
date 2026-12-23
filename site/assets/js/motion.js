/* Movement on the page: blocks rise into place as they are scrolled to, lines draw from left to right,
   the overview popup grows out of the item that was pressed. Everything runs on element.animate(), so
   nothing is ever left hidden if a script fails, and a data refresh never replays what was already seen.
   All of it is off when the device asks for reduced motion. */
(() => {
  'use strict';
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const on = () => !calm.matches && 'animate' in Element.prototype;
  const EASE = 'cubic-bezier(.2,.7,.2,1)';
  const run = (el, frames, o) => (on() && el ? el.animate(frames, { easing: EASE, fill: 'backwards', ...o }) : null);

  // ---------- pieces ----------
  const rise = (el, delay = 0, y = 18) => run(el, [{ opacity: 0, transform: `translateY(${y}px)` }, { opacity: 1, transform: 'none' }], { duration: 480, delay });
  /** draws every line in an svg from left to right; dots and labels on the line follow */
  function draw(svg, { delay = 0, duration = 900 } = {}) {
    if (!svg || !on()) return;
    svg.querySelectorAll('path.line, path.area, path.hl, path.val, path.contrib, path.fit').forEach((p, i) => run(p, [{ clipPath: 'inset(-12px 100% -12px -6px)' }, { clipPath: 'inset(-12px -6px -12px -6px)' }], { duration, delay: delay + Math.min(i, 6) * 60, easing: 'cubic-bezier(.45,.05,.3,1)' }));
    svg.querySelectorAll('circle.pt, .ov-mark, .ov-mk').forEach((c, i) => run(c, [{ opacity: 0 }, { opacity: getComputedStyle(c).opacity }], { duration: 260, delay: delay + (c.matches('.pt') ? Math.min(i, 60) * 12 : duration * 0.8) }));
  }
  function reveal(el, delay) {
    rise(el, delay);
    const svgs = el.matches('svg') ? [el] : el.querySelectorAll('svg.chart, svg.spark');
    [...svgs].slice(0, 24).forEach((s, i) => draw(s, { delay: delay + 120 + Math.min(i, 10) * 30, duration: s.matches('.spark') ? 700 : 1000 }));
    el.querySelectorAll('.fill').forEach((f) => run(f, [{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], { duration: 700, delay: delay + 100 }));
    el.querySelectorAll('.bar').forEach((f) => run(f, [{ transform: 'scaleX(0)' }, { transform: getComputedStyle(f).transform }], { duration: 700, delay: delay + 100 }));
  }

  // ---------- on scroll ----------
  const BLOCKS = '.mover-col > h3, .mover, .controls, .chart-card, .group-title, .cards > .card, .bar-row, .news-card, .table-wrap, .map-wrap, .country-chips, .cpanel, .hist-panel, .hist-chart, .heat-sector, .au-card';
  let known = new WeakSet(); // blocks already handled in the view on screen
  let seen = -1;             // lowest point of the page the reader has reached in this view
  let pressed = -1e9;        // time of the last press on a control
  const recent = (ms = 1500) => performance.now() - pressed < ms;
  addEventListener('click', () => { pressed = performance.now(); }, true);
  addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') pressed = performance.now(); }, true);

  const io = 'IntersectionObserver' in window ? new IntersectionObserver((list) => {
    let i = 0;
    for (const e of list) {
      if (!e.isIntersecting) continue; io.unobserve(e.target);
      seen = Math.max(seen, e.boundingClientRect.top + scrollY); reveal(e.target, Math.min(i++, 9) * 38);
    }
  }) : null;
  function scan() {
    const sec = document.querySelector('.sec.open'); if (!sec || !io || !on()) return;
    const fresh = recent();
    for (const el of sec.querySelectorAll(BLOCKS)) {
      if (known.has(el)) continue; known.add(el);
      if (el.parentElement.closest(BLOCKS)) continue; // moves with the block around it
      if (fresh || el.getBoundingClientRect().top + scrollY > seen) io.observe(el);
    }
  }
  /** a section has just been opened: everything in it may play once more */
  function view() {
    io?.disconnect(); known = new WeakSet(); seen = -1;
    rise(document.querySelector('.sec.open .sec-head'), 0, 12); scan();
  }
  let queued = false;
  function start() {
    const box = document.getElementById('sections'); if (!box) return;
    new MutationObserver((ms) => { if (queued || !ms.some((m) => m.addedNodes.length)) return; queued = true; requestAnimationFrame(() => { queued = false; scan(); }); }).observe(box, { childList: true, subtree: true });
    scan();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();

  // ---------- popups ----------
  /** grows out of the pressed point; on phones it slides up from the bottom edge */
  function pop(box, { x, y, sheet } = {}) {
    if (sheet) return run(box, [{ transform: 'translateY(100%)' }, { transform: 'none' }], { duration: 340 });
    const b = box.getBoundingClientRect(); const k = (v, a, n) => `${Math.max(0, Math.min(n, (v ?? a + n / 2) - a)).toFixed(0)}px`;
    box.style.transformOrigin = `${k(x, b.left, b.width)} ${k(y, b.top, b.height)}`;
    return run(box, [{ opacity: 0, transform: 'scale(.86)' }, { opacity: 1, transform: 'none' }], { duration: 260 });
  }
  /** opens a full-screen view outwards from where the small one was */
  function expand(box, from) {
    if (!from) return null;
    return run(box, [{ clipPath: `inset(${from.top}px ${innerWidth - from.right}px ${innerHeight - from.bottom}px ${from.left}px round 14px)` }, { clipPath: 'inset(0px 0px 0px 0px round 0px)' }], { duration: 380 });
  }
  /** plays the way out, then calls done; done runs at once when motion is off */
  function leave(root, box, { sheet } = {}, done) {
    if (!on()) return done();
    run(box, [{ transform: 'none' }, { transform: sheet ? 'translateY(100%)' : 'scale(.95)' }], { duration: 170, easing: 'ease-in', fill: 'forwards' });
    const a = run(root, [{ opacity: 1 }, { opacity: 0 }], { duration: 170, easing: 'ease-in', fill: 'forwards' });
    a.onfinish = () => { done(); [root, box].forEach((e) => e.getAnimations().forEach((x) => x.cancel())); };
  }

  window.MPMotion = { on, run, rise, draw, reveal, view, pop, expand, leave, recent };
})();
