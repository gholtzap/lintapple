import { chromium } from 'playwright'; import { serve, freeze, routes } from './lib.mjs'; import { checkPage } from '../../dist/src/index.js';
const s = await serve(); const b = await chromium.launch(); const c = await b.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce', locale: 'en-US', timezoneId: 'UTC' }); await freeze(c); const p = await c.newPage(); const cdp = await c.newCDPSession(p);
const tally = f => { const t = {}; f.filter(f => !['font-family','font-size','content-inset','control-gap'].includes(f.rule)).forEach(f => { const k = f.rule + (f.status === 'unresolved' ? '?' : ''); t[k] = (t[k] ?? 0) + 1; }); return JSON.stringify(t); };
for (const r of ['/top', routes[6]]) { await p.goto(s.origin + r); await p.waitForTimeout(300);
  await p.evaluate(() => document.querySelectorAll('table').forEach(t => { const d = document.createElement('div'); d.style.overflowX = 'auto'; t.replaceWith(d); d.append(t); }));
  const f = (await checkPage(p)).findings; console.log('wrapper', r, tally(f)); const u = f.filter(f => f.status === 'unresolved'); console.log([...new Set(u.map(f => f.actual))], u.slice(0, 2).map(f => f.selector.slice(-70))); }
let caught = 0, made = 0; for (const r of routes) { await p.goto(s.origin + r); await p.waitForTimeout(300); const before = (await checkPage(p)).findings.filter(f => f.rule === 'form-label').length;
  await p.evaluate(() => { const l = document.querySelector('label'); l.before(l.querySelector('select')); });
  const { root } = await cdp.send('DOM.getDocument', { depth: 0 }); const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector: 'select' }); const { nodes } = await cdp.send('Accessibility.getPartialAXTree', { nodeId, fetchRelatives: false });
  if (nodes[0].name?.value) { console.log('still named', nodes[0].name.value); continue; } made++; const f = (await checkPage(p)).findings.filter(f => f.rule === 'form-label'); if (f.some(x => /select/.test(x.selector.split(' > ').at(-1)) && !/label/.test(x.selector.split(' > ').at(-2)) && x.actual.startsWith('no programmatic')) ) caught++; }
console.log('label breaks', made, 'caught', caught);
await b.close(); s.close();
