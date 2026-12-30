// Usage: REPO=… node geo.mjs route width selector. Prints the text box after each Lintapple stage.
import { chromium } from 'playwright'; import { serve, freeze, lintapple } from './lib.mjs';
const [route, width, sel] = process.argv.slice(2); const s = await serve(), b = await chromium.launch();
const x = await b.newContext({ viewport: { width: +width, height: 900 }, reducedMotion: 'reduce', locale: 'en-US', timezoneId: 'UTC' }); await freeze(x); const p = await x.newPage();
const read = l => p.evaluate(q => { const e = document.querySelector(q); if (!e) return 'missing'; const g = document.createRange(); g.selectNodeContents(e); const f = r => [r.left, r.top, r.right, r.bottom].map(v => v.toFixed(1)).join(' '); return [f(e.getBoundingClientRect()), f(g.getBoundingClientRect()), 'svg ' + f((e.ownerSVGElement ?? e).getBoundingClientRect()), 'y ' + scrollY, getComputedStyle(e).fontFamily, document.fonts.status]; }, sel).then(v => console.log(l, JSON.stringify(v)));
await p.goto(s.origin + route, { waitUntil: 'load' }); await read('load'); await p.waitForTimeout(1500); await read('+1.5s');
const r = await lintapple.checkPage(p); await read('after'); for (const f of r.findings.filter(f => f.selector === sel || f.rule === 'content-clipping')) console.log(f.rule, f.actual, f.selector.slice(-80));
await b.close(); s.close();
