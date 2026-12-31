// Temporary: exact CPU cost (all processes of the job) of each operation.
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { chromium } from 'playwright';
import { checkPage } from '../dist/src/index.js';
import { svgTextContrast } from '../dist/src/svg-contrast.js';
import { findTextOverlaps } from '../dist/src/text-overlap.js';
const cpu = () => { const s = readFileSync('/sys/fs/cgroup/cpu.stat', 'utf8'); return ['usage_usec', 'system_usec'].map(k => +s.match(new RegExp(k + ' (\\d+)'))[1] / 1000); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const measure = async (name, n, f) => { await f(); await sleep(150); const [a, as] = cpu(), t = performance.now(); for (let i = 0; i < n; i++) await f(i); const w = performance.now() - t; await sleep(150); const [b, bs] = cpu(); console.log('COST', name.padEnd(44), 'cpu', ((b - a) / n).toFixed(1), 'sys', ((bs - as) / n).toFixed(1), 'wall', (w / n).toFixed(1)); };
const good = readFileSync('dist/examples/good.html', 'utf8'), url = new URL('../dist/examples/good.html', import.meta.url).href;

const { readFileSync: rf } = await import('node:fs');
const src = (await import('../dist/src/index.js')).toolSourceForBench();
const flagSets = { default: [], 'no-opt': ['--js-flags=--no-opt'], 'no-opt no-maglev': ['--js-flags=--no-opt --no-maglev'], 'no-opt no-maglev no-sparkplug': ['--js-flags=--no-opt --no-maglev --no-sparkplug'], 'single-threaded': ['--js-flags=--single-threaded'], 'semi-space 64': ['--js-flags=--min-semi-space-size=64'], 'no-concurrent-sweep+no-opt': ['--js-flags=--no-opt --single-threaded-gc'], 'no spare renderer': ['--disable-features=SpareRendererForSitePerProcess'], 'no site isolation': ['--disable-site-isolation-trials', '--disable-features=IsolateOrigins,site-per-process'] };
for (const [label, args] of Object.entries(flagSets)) {
  const b = await chromium.launch({ args });
  const open = async () => { const c = await b.newContext({ viewport: { width: 390, height: 844 } }); const p = await c.newPage(); await p.setContent(good); return p; };
  await measure(`${label}: new page+check`, 20, async () => { const p = await open(); await checkPage(p); await p.context().close(); });
  const q = await open(); await checkPage(q);
  await measure(`${label}: check again`, 25, () => checkPage(q));
  if (label === 'default') {
    await measure('new page', 20, async () => { const p = await open(); await p.context().close(); });
    await measure('new page+raf2', 20, async () => { const p = await open(); await p.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(1))))); await p.context().close(); });
    await measure('new page+tools', 20, async () => { const p = await open(); await p.evaluateHandle(src); await p.context().close(); });
    await measure('new page+tools as noop string', 20, async () => { const p = await open(); await p.evaluate('/*' + src.replaceAll('*/', '') + '*/1'); await p.context().close(); });
    await measure('new page+tools via CDP', 20, async () => { const p = await open(); const s = await p.context().newCDPSession(p); await s.send('Runtime.evaluate', { expression: src }); await p.context().close(); });
    await measure('new page+svg+overlap', 20, async () => { const p = await open(); await svgTextContrast(p); await findTextOverlaps(p); await p.context().close(); });
    await measure('same page: tools again', 20, () => q.evaluateHandle(src));
    const s = await q.context().newCDPSession(q);
    await measure('same page: tools via CDP', 20, () => s.send('Runtime.evaluate', { expression: src }));
    await measure('same page: goto+tools via CDP', 20, async () => { await q.goto(url); await s.send('Runtime.evaluate', { expression: src }); });
    await measure('same page: goto+tools', 20, async () => { await q.goto(url); await q.evaluateHandle(src); });
  }
  await b.close();
}
