import { chromium } from 'playwright'; import { readFileSync, writeFileSync } from 'node:fs';
import { serve, freeze, out, pool } from './lib.mjs'; import { lintapple } from './lib.mjs'; const { checkPage, summarizeFindings } = lintapple;
const HOUSE = new Set(['font-family', 'font-size', 'content-inset', 'control-gap']);
const views = JSON.parse(readFileSync(out + 'run1.json')); const keep = f => !HOUSE.has(f.rule);
const fixes = {
  'let tables scroll sideways': { css: 'table{display:block!important;overflow-x:auto!important}' },
  'let the install command scroll': { css: 'pre{overflow-x:auto!important;max-width:100%!important}' },
  'equal-width digits in tables': { css: 'td{font-variant-numeric:tabular-nums!important}' },
  'right-align number columns': { js: () => { for (const t of document.querySelectorAll('table')) [...(t.tHead?.rows[0].cells ?? [])].forEach((h, i) => { if (/stars|# of/i.test(h.textContent)) for (const r of t.rows) r.cells[i]?.style.setProperty('text-align', 'right', 'important'); }); } },
  'darker search placeholder': { css: 'input::placeholder{color:#6b7280!important}' },
  'name the search box': { js: () => document.querySelectorAll('label input').forEach(e => e.setAttribute('aria-label', 'Search')) },
  'name the two filters': { js: () => [...document.querySelectorAll('select')].filter(e => !e.closest('label')).forEach((e, i) => e.setAttribute('aria-label', 'Filter ' + i)) },
  'darker inactive tab': { css: '[role=tab]{color:#374151!important}' },
};
const s = await serve(); const b = await chromium.launch(); const cleared = {}, added = {}; let left = [];
const id = f => f.rule + f.selector + (f.relatedSelector ?? '');
await pool(views, 4, async v => {
  const c = await b.newContext({ viewport: { width: v.width, height: v.width === 390 ? 844 : 900 }, colorScheme: v.scheme, reducedMotion: 'reduce', locale: 'en-US', timezoneId: 'UTC' }); await freeze(c); const p = await c.newPage();
  await p.goto(s.origin + v.route, { waitUntil: 'load' }); await p.evaluate(() => document.fonts.ready); await p.waitForTimeout(200);
  // Apply the fixes one after another. Each finding belongs to the fix that clears it.
  let prev = new Map(v.findings.filter(keep).map(f => [id(f), f]));
  for (const [name, x] of Object.entries(fixes)) { if (x.css) await p.addStyleTag({ content: x.css }); else await p.evaluate(x.js);
    const now = new Map((await checkPage(p)).findings.filter(keep).map(f => [id(f), f]));
    for (const [k, f] of prev) if (!now.has(k)) { (cleared[name] ??= {})[f.rule] = (cleared[name][f.rule] ?? 0) + 1; }
    for (const [k, f] of now) if (!prev.has(k)) (added[name] ??= []).push(v.route.slice(0, 20) + v.width + f.rule + f.actual.slice(0, 60)); prev = now; }
  left.push(...[...prev.values()].map(f => ({ route: v.route, width: v.width, scheme: v.scheme, rule: f.rule, selector: f.selector.split(' > ').slice(-4).join('>'), actual: f.actual })));
  await c.close(); });
await b.close(); s.close();
const all = views.flatMap(v => v.findings.map(f => ({ ...f, colorScheme: v.scheme, viewport: { width: v.width, height: 1 } })));
const byRoute = f => [...new Set(views.map(v => v.route))].reduce((n, r) => n + summarizeFindings(views.filter(v => v.route === r).flatMap(v => v.findings.map(x => ({ ...x, colorScheme: v.scheme }))).filter(f)).problems, 0);
console.log({ allFindings: all.length, allProblems: byRoute(() => true), scoredFindings: all.filter(keep).length, scoredProblems: byRoute(keep), house: all.filter(f => !keep(f)).length });
console.log('cleared', cleared, '\nadded', Object.fromEntries(Object.entries(added).map(([k, a]) => [k, [a.length, ...a.slice(0, 4)]])));
console.log('left', left.length); const g = {}; left.forEach(f => { const k = f.rule + ' ' + f.route.slice(0, 22) + ' ' + f.selector; g[k] = (g[k] ?? 0) + 1; }); console.log(Object.entries(g).slice(0, 25));
writeFileSync(out + 'fixes.json', JSON.stringify({ cleared, added, left }));
