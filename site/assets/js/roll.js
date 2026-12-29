/* Rolling digits, as on a mileage counter: MPRoll(el, text, { from }). Only the digits that differ turn: forward when
   the figure rises, back when it falls. When they stop the element holds the plain text again; with reduced
   motion, or in a page that is not visible, it does so at once. */
(() => {
  'use strict';
  const digit = (c) => c >= '0' && c <= '9'; const value = (s) => parseFloat(String(s).replace(/\u2212/g, '-').replace(/[^\d.-]/g, '')) || 0;
  /** one entry per character of `to`: { c, run: the digits shown on the way, from first to last } */
  function steps(from, to) {
    const up = value(to) >= value(from), a = [...from], b = [...to], shift = a.length - b.length;
    return b.map((c, i) => {
      if (!digit(c)) return { c }; const old = digit(a[i + shift] || '') ? +a[i + shift] : 0; if (old === +c) return { c };
      const run = [old]; while (run[run.length - 1] !== +c) run.push((run[run.length - 1] + (up ? 1 : 9)) % 10); return { c, run };
    });
  }
  function roll(el, text, { from = el.dataset.roll || '' } = {}) {
    el.dataset.roll = text; if (from === text && el.textContent === text) return; const M = window.MPMotion;
    if (!M?.on() || document.hidden || from === text) { el.textContent = text; return; }
    const row = document.createElement('span'); row.className = 'roll'; row.setAttribute('aria-hidden', 'true'); const wheels = [];
    for (const s of steps(from, text)) {
      const box = document.createElement('span'); if (!s.run) box.textContent = s.c;
      if (s.run) { box.className = 'wheel'; const w = document.createElement('i'); w.textContent = s.run.join('\n'); box.append(w); wheels.push([w, s.run.length - 1]); }
      row.append(box);
    }
    const said = document.createElement('span'); said.className = 'sr'; said.textContent = text; row.dataset.from = from; el.replaceChildren(row, said);
    let last = null; wheels.forEach(([w, n], i) => { last = M.run(w, [{ transform: 'none' }, { transform: `translateY(${-100 * n / (n + 1)}%)` }], { duration: 650 + 60 * Math.min(i, 8), fill: 'both' }); });
    const done = () => { if (el.contains(row)) el.textContent = text; }; if (last) last.onfinish = done; else done();
  }
  /** the figure an element shows; while it still turns, the one it started from (for a page that draws itself anew) */
  roll.shown = (el) => el.querySelector('.roll')?.dataset.from ?? el.dataset.roll ?? '';
  roll.steps = steps; (typeof window === 'undefined' ? globalThis : window).MPRoll = roll;
})();
