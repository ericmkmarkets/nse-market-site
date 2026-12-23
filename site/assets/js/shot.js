/* Screenshots of Ziidi Trader -> trades. The words are read on this device with Tesseract (assets/vendor/ocr, about 7 MB,
   loaded only when somebody picks a picture); the picture is never sent anywhere. Rules: shot-core.js. */
(function () {
  'use strict';
  const V = new URL('assets/vendor/ocr/', document.baseURI).href;
  let lib = null; let worker = null; let say = () => {};
  const loadLib = () => (lib ||= new Promise((res, rej) => { const s = document.createElement('script'); s.src = `${V}tesseract-7.0.0.min.js`; s.onload = res; s.onerror = () => { lib = null; rej(new Error('The screenshot reader could not be loaded. Check your connection and try again.')); }; document.head.append(s); }));
  async function engine() {
    await loadLib();
    return (worker ||= window.Tesseract.createWorker('eng', 1, { workerPath: `${V}worker-7.0.0.min.js`, corePath: `${V}core-7.0.0-simd-lstm.wasm.js`, langPath: V.slice(0, -1), workerBlobURL: false, errorHandler: () => {}, logger: (m) => m.status === 'recognizing text' && say(m.progress) })
      .then(async (w) => { await w.setParameters({ tessedit_pageseg_mode: '11' }); return w; })
      .catch(() => { worker = null; throw new Error('The screenshot reader could not start in this browser.'); }));
  }
  async function picture(file) {
    try { return await createImageBitmap(file); } catch { throw new Error(`${file.name} is not a picture this browser can open. Use a PNG or JPG screenshot.`); }
  }
  /** One picture -> { trades, cut, ziidi, tab }. */
  async function read(file, { live, fee, progress = () => {} }) {
    const im = await picture(file); const k = Math.min(3, Math.max(1, 1500 / im.width)); const W = Math.round(im.width * k), H = Math.round(im.height * k);
    if (H > 12000) throw new Error(`${file.name} is too long to read in one piece. Take a few separate screenshots.`);
    const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(im, 0, 0, W, H); const px = g.getImageData(0, 0, W, H); im.close?.();
    // dark words on a light ground read best: work out which one this is, then turn it to grey
    const o = px.data; let sum = 0, n = 0; for (let i = 0; i < o.length; i += 4 * 97) { sum += o[i] + o[i + 1] + o[i + 2]; n += 3; }
    const dark = sum / n < 128; const q = new ImageData(W, H); const d = q.data;
    for (let i = 0; i < o.length; i += 4) { let v = 0.299 * o[i] + 0.587 * o[i + 1] + 0.114 * o[i + 2]; if (dark) v = 255 - v; d[i] = d[i + 1] = d[i + 2] = v; d[i + 3] = 255; }
    g.putImageData(q, 0, 0);
    const w = await engine(); say = progress;
    const { data } = await w.recognize(c, {}, { blocks: true, text: false }); say = () => {};
    const words = (data.blocks || []).flatMap((b) => b.paragraphs.flatMap((p) => p.lines.flatMap((l) => l.words.map((x) => ({ t: x.text, ...x.bbox })))));
    // the badge next to the ticker: green = buy, pink = sell
    const side = (a) => {
      const h = a.y1 - a.y0; const x0 = Math.min(W - 1, Math.round(a.x1 + h * 0.2)), x1 = Math.min(W, Math.round(a.x1 + h * 4)); let gr = 0, pk = 0, all = 0;
      for (let y = Math.max(0, a.y0); y < Math.min(H, a.y1); y += 2) for (let x = x0; x < x1; x += 2) { const i = (y * W + x) * 4; const R = o[i], G = o[i + 1], B = o[i + 2]; all++; if (G > R + 50 && G > B + 25) gr++; else if (R > G + 80 && R > B + 40) pk++; }
      return gr > all * 0.12 && gr > pk * 3 ? 'buy' : pk > all * 0.12 && pk > gr * 3 ? 'sell' : null;
    };
    return window.MPShotCore.read(words, { live, side, fee });
  }
  async function stop() { const w = worker; worker = null; try { (await w)?.terminate(); } catch {} }
  window.MPShot = { read, stop };
})();
