// Decode a PNG in a blank page and return a reader, so measurements come from pixels and not from the checker's geometry.
export async function reader(browser) {
  const ctx = await browser.newContext(); const page = await ctx.newPage();
  await page.evaluate(() => { window.load = async b64 => { const i = new Image(); i.src = 'data:image/png;base64,' + b64; await i.decode(); const c = new OffscreenCanvas(i.width, i.height); const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(i, 0, 0); window.g = g; window.size = [i.width, i.height]; };
    const lum = ([r, g, b]) => { const f = v => (v /= 255) <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; return .2126 * f(r) + .7152 * f(g) + .0722 * f(b); };
    window.ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + .05) / (y + .05); };
    // Ink: pixels that differ from the most common color in the box.
    window.ink = ({ x, y, w, h }) => { x = Math.round(x); y = Math.round(y); w = Math.min(Math.round(w), size[0] - x); h = Math.min(Math.round(h), size[1] - y); if (w < 1 || h < 1) return { n: 0 };
      const d = g.getImageData(x, y, w, h).data; const m = new Map(); for (let i = 0; i < d.length; i += 4) { const k = d[i] << 16 | d[i + 1] << 8 | d[i + 2]; m.set(k, (m.get(k) ?? 0) + 1); }
      const bg = [...m].sort((a, b) => b[1] - a[1])[0][0]; const rgb = k => [k >> 16, k >> 8 & 255, k & 255]; let n = 0, right = -1, best = 1, fg = bg;
      for (let i = 0; i < d.length; i += 4) { const k = d[i] << 16 | d[i + 1] << 8 | d[i + 2]; if (k !== bg && ratio(rgb(k), rgb(bg)) > 1.15) { n++; const c = (i / 4) % w; if (c > right) right = c; } }
      for (const k of m.keys()) { const r = ratio(rgb(k), rgb(bg)); if (r > best) { best = r; fg = k; } }
      return { n, right: x + right + 1, contrast: best, bg: rgb(bg), fg: rgb(fg) }; }; });
  return { load: b => page.evaluate(b => load(b), b), ink: boxes => page.evaluate(b => b.map(x => ink(x)), boxes) };
}
