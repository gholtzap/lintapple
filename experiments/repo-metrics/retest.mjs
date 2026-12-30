import { chromium } from 'playwright'; import { readFileSync, writeFileSync } from 'node:fs';
import { serve, freeze, out, pool } from './lib.mjs'; import { reader } from './pixels.mjs';
const scheme = process.argv[2];
const HOUSE = new Set(['font-family', 'font-size', 'content-inset', 'control-gap', 'control-inset', 'control-content-gap', 'control-size', 'copy', 'icon-button-tooltip', 'root-background', 'layout-gap']);
const views = JSON.parse(readFileSync(out + 'run1.json')).filter(v => v.scheme === scheme);
const s = await serve(); const b = await chromium.launch(); const verdicts = [];
await pool(views, 3, async v => {
  const open = async dpr => { const c = await b.newContext({ viewport: { width: v.width, height: v.width === 390 ? 844 : 900 }, colorScheme: scheme, reducedMotion: 'reduce', locale: 'en-US', timezoneId: 'UTC', deviceScaleFactor: dpr }); await freeze(c); const p = await c.newPage(); await p.goto(s.origin + v.route, { waitUntil: 'load' }); await p.evaluate(() => document.fonts.ready); await p.waitForTimeout(300); return p; };
  const p = await open(1); const cdp = await p.context().newCDPSession(p); const r = await reader(b);
  const fs = v.findings; const say = (f, ok, seen) => verdicts.push({ route: v.route, width: v.width, scheme, rule: f.rule, selector: f.selector, actual: f.actual, ok, seen });
  const full = await p.evaluate(() => ({ w: document.documentElement.scrollWidth, h: document.documentElement.scrollHeight }));
  await r.load((await cdp.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width: Math.max(full.w, v.width), height: Math.min(full.h, 16000), scale: 1 } })).data);
  const of = rule => fs.filter(f => f.rule === rule);
  // Page scroll: move the page sideways and read how far it really goes.
  for (const f of of('horizontal-overflow')) { const x = await p.evaluate(() => { scrollTo(1e6, 0); const x = scrollX; scrollTo(0, 0); return x; }); say(f, x > 1 && Math.abs(x - parseFloat(f.actual)) <= 2, `scrolls ${x}px`); }
  // Off-screen content: look for painted pixels in the part of the element past the right edge.
  const out_ = of('viewport-bounds');
  if (out_.length) { const boxes = await p.evaluate(a => a.map(q => { const e = document.querySelector(q); if (!e) return null; const z = e.getBoundingClientRect(); return { x: innerWidth, y: z.top + scrollY + 2, w: z.right - innerWidth, h: z.height - 4 }; }), out_.map(f => f.selector));
    const ink = await r.ink(boxes.map(z => z ?? { x: 0, y: 0, w: 0, h: 0 })); out_.forEach((f, i) => say(f, boxes[i] ? ink[i].n > 0 : false, `${ink[i].n} content px past the edge, without row divider lines`)); }
  // Digit widths: put runs of one digit into the real cell and measure the rendered text, once per text style.
  const tab = of('tabular-numbers');
  if (tab.length) { const d = await p.evaluate(a => { const memo = {}; return a.map(q => { const cell = document.querySelector(q); const t = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT, n => /\d/.test(n.data) ? 1 : 3).nextNode(); const c = getComputedStyle(t.parentElement); const k = [c.font, c.fontVariantNumeric, c.fontFeatureSettings, c.letterSpacing].join('|'); if (memo[k] === undefined) { const old = t.data; const range = document.createRange(); const w = [...'0123456789'].map(n => { t.data = n.repeat(20); range.selectNodeContents(t); return range.getBoundingClientRect().width / 20; }); t.data = old; memo[k] = Math.max(...w) - Math.min(...w); } return memo[k]; }); }, tab.map(f => f.selector)); tab.forEach((f, i) => say(f, d[i] > .05, `digits differ by ${d[i].toFixed(2)}px`)); }
  // Number alignment: find the last painted column in the cell, and check that the column really holds numbers.
  const num = [...of('numeric-alignment'), ...tab.map(f => ({ ...f, columnOnly: true }))];
  if (num.length) { const info = await p.evaluate(a => { const memo = new Map(); return a.map(q => { const c = document.querySelector(q); const z = c.getBoundingClientRect(), y = getComputedStyle(c); const body = c.closest('tbody'); const k = c.cellIndex; let m = memo.get(body); if (!m) memo.set(body, m = {}); if (!m[k]) { const t = [...body.rows].map(r => r.cells[k]?.textContent.trim()).filter(Boolean); m[k] = { numbers: t.filter(x => /^[+-]?[\d,. ]*\d%?$/.test(x) && (x.match(/\./g) ?? []).length < 2).length, total: t.length, head: c.closest('table').tHead?.rows[0].cells[k]?.textContent }; } return { box: { x: z.left + parseFloat(y.paddingLeft), y: z.top + scrollY + 1, w: z.width - parseFloat(y.paddingLeft) - parseFloat(y.paddingRight), h: z.height - 2 }, right: z.right - parseFloat(y.paddingRight), text: c.textContent, col: m[k] }; }); }, num.map(f => f.selector));
    const ink = await r.ink(info.map(i => i.box)); num.forEach((f, i) => { const { col, right, text } = info[i]; const isNumber = col.numbers / col.total >= .5; const why = `"${text}" in column "${col.head}", where ${col.numbers} of ${col.total} cells are numbers`; if (f.columnOnly) { if (!isNumber) { const old = verdicts.find(x => x.rule === f.rule && x.selector === f.selector && x.route === v.route && x.width === v.width); old.ok = false; old.seen = why; } return; } const gap = right - ink[i].right; const claim = parseFloat(f.actual.match(/[\d.]+/)[0]); say(f, isNumber && Math.abs(gap - claim) <= 2.5, isNumber ? `pixels end ${gap.toFixed(1)}px early` : why); }); }
  // Names: ask the browser's accessibility tree where the name comes from.
  for (const f of of('form-label')) { const { root } = await cdp.send('DOM.getDocument', { depth: 0 }); const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector: f.selector }); const { nodes } = await cdp.send('Accessibility.getPartialAXTree', { nodeId, fetchRelatives: false }); const n = nodes[0].name; const src = n?.sources?.find(x => x.value?.value && !x.superseded); say(f, !n?.value || ['placeholder', 'title'].includes(src?.attribute ?? src?.type) || src?.type === 'placeholder', `name "${n?.value ?? ''}" from ${src?.attribute ?? src?.type ?? 'nothing'}`); }
  // Contrast: enlarge the element four times and compare its strongest text pixel with its background pixel.
  const con = of('text-contrast');
  if (con.length) { const q = await open(4); for (const f of con) { const h = await q.$(f.selector); await r.load((await h.screenshot()).toString('base64')); const [k] = await r.ink([{ x: 8, y: 8, w: 1e5, h: 1e5 }]); const need = f.requiredContrastRatio; say(f, k.contrast < need && Math.abs(k.contrast - f.contrastRatio) < .3, `${k.contrast.toFixed(2)}:1 in pixels, needs ${need}`); } await q.context().close(); }
  for (const f of fs) if (!HOUSE.has(f.rule) && !verdicts.some(x => x.rule === f.rule)) say(f, null, 'no re-test');
  await p.context().close();
});
await b.close(); s.close(); writeFileSync(`${out}verdicts-${scheme}.json`, JSON.stringify(verdicts));
const t = {}; for (const x of verdicts) { const k = t[x.rule] ??= { confirmed: 0, wrong: 0, unscored: 0 }; k[x.ok === null ? 'unscored' : x.ok ? 'confirmed' : 'wrong']++; } console.table(t);
const g = {}; for (const x of verdicts.filter(x => !x.ok)) (g[x.rule + ' ' + x.width] ??= []).push(`${x.route.slice(0, 24)} ${x.selector.split(' > ').slice(-3).join('>')} | said: ${x.actual.slice(0, 60)} | saw: ${x.seen}`); for (const [k, a] of Object.entries(g)) console.log(k, a.length, '\n  ' + a.slice(0, 6).join('\n  '));
