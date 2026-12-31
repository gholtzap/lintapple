import { chromium } from 'playwright'; import { writeFileSync } from 'node:fs';
import { serve, freeze, out, pool, routes, config } from './lib.mjs'; import { reader } from './pixels.mjs'; import { lintapple } from './lib.mjs'; const { checkPage } = lintapple;
const kinds = process.argv[2].split(','); const PER = 10;
const rules = { clip: ['content-clipping'], contrast: ['text-contrast'], offscreen: ['viewport-bounds', 'horizontal-overflow'], overlap: ['text-overlap'], image: ['image-loading'], name: ['accessible-name', 'icon-button-tooltip'], label: ['form-label'], tiny: ['control-size', 'target-size'], text: ['broken-text'], spill: ['content-overflow'] };
const s = await serve(); const b = await chromium.launch(); const rows = [];
let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
await pool(kinds, 3, async kind => {
  const r = await reader(b); let made = 0, skipped = 0, here0 = 0;
  const pages = kind === 'label' ? routes : config.injectRoutes ?? routes.slice(0, 4);
  const c = await b.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'light', reducedMotion: 'reduce', locale: 'en-US', timezoneId: 'UTC', deviceScaleFactor: 1 }); await freeze(c); const p = await c.newPage(); const cdp = await c.newCDPSession(p);
  for (const [pi, route] of pages.entries()) {
    await p.goto(s.origin + route, { waitUntil: 'load' }); await p.evaluate(() => document.fonts.ready); await p.waitForTimeout(300);
    const base = await checkPage(p).catch(() => null); if (!base) continue; const key = f => f.rule + f.selector + f.relatedSelector; const before = new Set(base.findings.map(key));
    const bad = base.findings.filter(f => rules[kind].includes(f.rule)).map(f => f.selector);
    const n = await p.evaluate(({ kind, bad }) => { const skip = new Set(bad.map(q => document.querySelector(q))); const q = { clip: 'h1,h2,h3,p,a,th,button', contrast: 'h1,h2,h3,p,a,th,td,button', offscreen: 'h1,h2,h3,p,a,button', overlap: 'h1,h2,h3,p,a,th', image: 'img', name: 'button', label: 'select, input:not([type=hidden],[type=submit],[type=button]), textarea', tiny: 'button', text: 'h1,h2,h3,p,a,td', spill: 'button' }[kind];
      window.targets = [...document.querySelectorAll(q)].filter(e => { const z = e.getBoundingClientRect(); const own = [...e.childNodes].some(t => t.nodeType === 3 && t.data.trim().length > 3); const hit = document.elementFromPoint(z.left + z.width / 2, z.top + z.height / 2); return !skip.has(e) && e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && !!hit && (e.contains(hit) || hit.contains(e)) && z.width > 20 && z.height > 8 && z.top < 850 && z.top >= 0 && (['image', 'label'].includes(kind) || own); }); return window.targets.length; }, { kind, bad });
    if (kind === 'label') here0 = 0; const order = Array.from({ length: n }, (_, i) => i).sort(() => rnd() - .5); let here = 0; const quota = kind === 'label' ? 1 : kind === 'image' ? 2 : Math.ceil((PER - made) / (pages.length - pi));
    for (const i of order) { if (here >= quota) break;
      const shot = async box => { await r.load((await p.screenshot()).toString('base64')); return (await r.ink([box]))[0]; };
      if (!await p.evaluate(i => targets[i].isConnected, i)) continue;
      const pre = await p.evaluate(i => { const e = targets[i]; window.saved = { html: e.innerHTML, style: e.getAttribute('style'), src: e.getAttribute('src'), label: e.closest('label')?.querySelector('.sr-only')?.textContent }; const z = e.getBoundingClientRect(); return { x: z.left, y: z.top, w: z.width, h: z.height, text: e.textContent.slice(0, 30), tag: e.tagName, big: parseFloat(getComputedStyle(e).fontSize) >= 24 || (parseFloat(getComputedStyle(e).fontSize) >= 18.67 && +getComputedStyle(e).fontWeight >= 700) }; }, i);
      const inkBefore = await shot(pre);
      const did = await p.evaluate(({ i, kind, bg, big }) => { const e = targets[i], z = e.getBoundingClientRect(), S = (k, v) => e.style.setProperty(k, v, 'important');
        if (kind === 'clip') { S('display', 'inline-block'); S('white-space', 'nowrap'); S('width', 'auto'); S('padding', '0'); const g = document.createRange(); g.selectNodeContents(e); let w = g.getBoundingClientRect().width; /* Cut the last letters, not an icon after them. */ const walk = document.createTreeWalker(e, NodeFilter.SHOW_TEXT); let end = 0; for (let t; (t = walk.nextNode());) { if (!t.data.trim() || t.parentElement.getBoundingClientRect().width < 2) continue; g.selectNodeContents(t); end = Math.max(end, g.getBoundingClientRect().right - e.getBoundingClientRect().left); } if (end) w = Math.min(w, end); S('overflow', 'hidden'); S('padding', '0'); S('width', w - 8 + 'px'); }
        if (kind === 'contrast') { const L = v => { v /= 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }; const lum = .2126 * L(bg[0]) + .7152 * L(bg[1]) + .0722 * L(bg[2]); const want = big ? 2.4 : 3.6; let g = 0; for (let v = 0; v < 256; v++) if ((lum + .05) / (L(v) + .05) >= want) g = v; S('color', `rgb(${g},${g},${g})`); S('transition', 'none'); }
        if (kind === 'offscreen') { S('position', 'relative'); S('left', innerWidth - z.right + 60 + 'px'); }
        if (kind === 'overlap') { const o = targets.filter(t => t !== e && !t.contains(e) && !e.contains(t)).sort((a, b) => Math.hypot(a.getBoundingClientRect().left - z.left, a.getBoundingClientRect().top - z.top) - Math.hypot(b.getBoundingClientRect().left - z.left, b.getBoundingClientRect().top - z.top))[0]; if (!o) return false; const line = n => { const g = document.createRange(); g.selectNodeContents(n); return [...g.getClientRects()].sort((a, b) => b.width - a.width)[0]; }; /* Put the first line of one text on the middle of the first line of the other text. */ S('position', 'relative'); S('z-index', '9'); S('transition', 'none'); S('background', 'none'); const m = line(e), y = line(o); S('left', y.left - m.left + 5 + 'px'); S('top', y.top + y.height / 2 - m.top - m.height / 2 + 'px'); const v = line(e), at = [Math.max(v.left, y.left) + 4, y.top + y.height / 2], hit = document.elementsFromPoint(...at); window.crossing = Math.min(v.right, y.right) - Math.max(v.left, y.left) > 12 && hit.some(n => n === e || e.contains(n)) && hit.some(n => n === o || o.contains(n)) && e.textContent.trim() !== o.textContent.trim(); }
        if (kind === 'image') e.src = '/missing.png';
        if (kind === 'name') e.innerHTML = '<svg width="16" height="16"><circle cx="8" cy="8" r="7"/></svg>';
        if (kind === 'label') { const l = e.closest('label'); if (l) l.before(e); else { e.removeAttribute('aria-label'); e.removeAttribute('aria-labelledby'); document.querySelectorAll('label').forEach(l => { if (l.htmlFor === e.id) l.htmlFor = ''; }); } e.removeAttribute('title'); e.removeAttribute('placeholder'); }
        if (kind === 'tiny') { for (const [k, v] of [['width', '12px'], ['height', '12px'], ['min-width', '0'], ['min-height', '0'], ['padding', '0'], ['overflow', 'hidden']]) S(k, v); }
        if (kind === 'text') e.textContent = ['[object Object]', '$NaN', 'undefined%', 'NaN:NaN'][i % 4];
        if (kind === 'spill') { S('width', '44px'); S('height', '18px'); S('white-space', 'normal'); S('word-break', 'break-all'); S('border', '1px solid #888'); }
        return true; }, { i, kind, bg: inkBefore.bg ?? [255, 255, 255], big: pre.big });
      await p.waitForTimeout(kind === 'image' ? 200 : 40);
      // Confirm that the break is really visible, without using the checker.
      const z = await p.evaluate(i => { const e = targets[i], q = e.getBoundingClientRect(), g = document.createRange(); g.selectNodeContents(e); const t = g.getBoundingClientRect(); return { box: { x: q.left, y: q.top, w: q.width, h: q.height }, text: { bottom: t.bottom, right: t.right }, loaded: e.naturalWidth, name: null, path: (() => { const a = []; for (let n = e; n.parentElement; n = n.parentElement) a.unshift(`${n.localName}:nth-of-type(${[...n.parentElement.children].filter(c => c.localName === n.localName).indexOf(n) + 1})`); return ['html', ...a].join(' > '); })() }; }, i);
      let real = did;
      if (kind === 'clip') { const a = await shot({ ...z.box, w: z.box.w + 12 }); await p.evaluate(i => targets[i].style.setProperty('overflow', 'visible', 'important'), i); const c2 = await shot({ ...z.box, w: z.box.w + 12 }); await p.evaluate(i => targets[i].style.setProperty('overflow', 'hidden', 'important'), i); real = c2.n - a.n > 4; }
      if (kind === 'contrast') { const a = await shot(z.box); real = a.contrast < (pre.big ? 3 : 4.5) && a.contrast > 1.3; }
      if (kind === 'offscreen') { const x = await p.evaluate(() => { scrollTo(1e6, 0); const x = scrollX; scrollTo(0, 0); return x; }); real = x > 30; }
      if (kind === 'overlap') real = real && await p.evaluate(() => window.crossing) && (await shot(z.box)).n > inkBefore.n * 1.2;
      if (kind === 'image') real = z.loaded === 0;
      if (kind === 'spill') real = z.text.bottom - (z.box.y + z.box.h) > 4;
      if (['name', 'label'].includes(kind)) { const { root } = await cdp.send('DOM.getDocument', { depth: 0 }); const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector: z.path }); const { nodes } = await cdp.send('Accessibility.getPartialAXTree', { nodeId, fetchRelatives: false }); real = !nodes[0].name?.value; }
      if (!real) skipped++; else {
        const f = (await checkPage(p)).findings.filter(f => !before.has(key(f))); const mine = f.filter(f => rules[kind].includes(f.rule));
        const hit = mine.filter(f => f.selector === z.path || f.selector.startsWith(z.path + ' >') || f.relatedSelector === z.path || (kind === 'offscreen' && z.path.startsWith(f.selector + ' >')) || f.rule === 'horizontal-overflow');
        rows.push({ kind, route, tag: pre.tag, text: pre.text, path: z.path, caught: hit.some(f => f.status !== 'unresolved') ? 'caught' : hit.length ? 'unresolved' : f.some(f => f.selector === z.path && f.status !== 'unresolved') ? 'other rule' : 'missed', others: [...new Set(f.map(f => f.rule + (f.status === 'unresolved' ? '?' : '')))] });
        if (hit.length === 0) await p.screenshot({ path: `${out}miss-${kind}-${rows.length}.png`, clip: { x: Math.max(0, z.box.x - 150), y: Math.max(0, z.box.y - 60), width: 500, height: 160 } }).catch(() => {});
        made++; here++; }
      await p.evaluate(({ i, kind }) => { const e = targets[i]; if (kind === 'label') window.stale = true; else if (kind === 'image') e.src = saved.src; else if (['name', 'text'].includes(kind)) e.innerHTML = saved.html; saved.style === null ? e.removeAttribute('style') : e.setAttribute('style', saved.style); }, { i, kind }); await p.waitForTimeout(kind === 'image' ? 200 : 20);
    }
  }
  console.log(kind, 'made', made, 'not visible, skipped', skipped); await c.close();
});
await b.close(); s.close(); writeFileSync(`${out}inject-${kinds[0]}.json`, JSON.stringify(rows));
for (const k of kinds) { const a = rows.filter(x => x.kind === k); const t = {}; a.forEach(x => t[x.caught] = (t[x.caught] ?? 0) + 1); console.log(k, JSON.stringify(t)); a.filter(x => x.caught !== 'caught').forEach(x => console.log('   ', x.caught, x.route.slice(-22), x.tag, JSON.stringify(x.text), x.others.join(','))); }
