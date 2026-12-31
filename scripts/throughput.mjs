// Temporary: first and repeated page checks for each variant, with every CPU busy. Variants alternate, so that other load affects all of them.
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
const workers = 7, ms = 2500;
const variants = {
  old: { dist: process.env.OLD_DIST }, new: {},
  'no-opt': { args: ['--js-flags=--no-opt'] },
  'no-opt no-maglev': { args: ['--js-flags=--no-opt --no-maglev'] },
  'max-lazy': { args: ['--js-flags=--max-lazy'] },
  'no spare': { args: ['--disable-features=SpareRendererForSitePerProcess'] },
  'no gpu': { args: ['--disable-gpu'] },
};
if (process.argv[2] === 'worker') {
  const { args = [], dist } = JSON.parse(process.argv[3]);
  const { chromium } = await import('playwright');
  const { checkPage } = await import(`${dist ?? '../dist'}/src/index.js`);
  const good = readFileSync('dist/examples/good.html', 'utf8');
  const b = await chromium.launch({ args });
  const open = async () => { const c = await b.newContext({ viewport: { width: 390, height: 844 } }); const p = await c.newPage(); await p.setContent(good); return p; };
  const first = async () => { const p = await open(); await checkPage(p); await p.context().close(); };
  await first();
  const kept = await open(); await checkPage(kept);
  const blank = async () => (await open()).context().close();
  process.send('ready'); await new Promise(r => process.once('message', r));
  const out = {};
  for (const [name, f] of [['first', first], ['repeat', () => checkPage(kept)], ['page', blank]]) {
    const t = performance.now(); let n = 0; while (performance.now() - t < ms * (name === 'first' ? 1.4 : .5)) { await f(); n++; }
    out[name] = n / (performance.now() - t) * 1000;
  }
  process.send(out); await b.close(); process.exit();
}
const totals = {};
for (let round = 0; round < 2; round++) for (const [name, options] of Object.entries(variants)) {
  const children = Array.from({ length: workers }, () => spawn(process.execPath, [process.argv[1], 'worker', JSON.stringify(options)], { stdio: ['ignore', 'inherit', 'inherit', 'ipc'] }));
  await Promise.all(children.map(c => new Promise(r => c.once('message', r))));
  const results = children.map(c => new Promise(r => c.once('message', r)));
  for (const c of children) c.send('go');
  for (const r of await Promise.all(results)) for (const [k, v] of Object.entries(r)) ((totals[name] ??= {})[k] ??= [0, 0])[round] += v;
}
for (const [name, r] of Object.entries(totals)) console.log('RATE', name.padEnd(18), Object.entries(r).map(([k, v]) => `${k} ${v.map(x => x.toFixed(1)).join(' / ')}`).join('   '), readFileSync('/proc/loadavg', 'utf8').slice(0, 5));
