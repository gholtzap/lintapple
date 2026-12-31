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
await measure('idle 150ms', 3, () => sleep(150));
await measure('node -e 0', 8, () => { spawnSync('node', ['-e', '0']); });
await measure('cli --help', 6, () => { spawnSync('node', ['dist/bin/lintapple.js', '--help']); });
await measure('cli good.html', 4, () => { spawnSync('node', ['dist/bin/lintapple.js', url]); });
const sets = { default: [], 'no-gpu': ['--disable-gpu'], 'no-gpu no-swiftshader': ['--disable-gpu', '--disable-software-rasterizer'], 'in-process-gpu': ['--in-process-gpu'], 'no-zygote': ['--no-zygote'] };
for (const [label, args] of Object.entries(sets)) {
  await measure(`${label}: launch+close`, 6, async () => { await (await chromium.launch({ args })).close(); });
  const b = await chromium.launch({ args });
  const open = async () => { const c = await b.newContext({ viewport: { width: 390, height: 844 } }); return c.newPage(); };
  await measure(`${label}: context+page+close`, 15, async () => { const p = await open(); await p.context().close(); });
  await measure(`${label}: page+setContent+close`, 15, async () => { const p = await open(); await p.setContent(good); await p.context().close(); });
  await measure(`${label}: page+setContent+check+close`, 15, async () => { const p = await open(); await p.setContent(good); await checkPage(p); await p.context().close(); });
  const p = await open(); await p.setContent(good); await checkPage(p);
  await measure(`${label}: check again`, 30, () => checkPage(p));
  await measure(`${label}: setContent+check`, 30, async () => { await p.setContent(good); await checkPage(p); });
  if (label === 'default') {
    await measure('evaluate noop', 100, () => p.evaluate(() => 1));
    await measure('raf2', 30, () => p.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(1))))));
    await measure('svgTextContrast', 30, () => svgTextContrast(p));
    await measure('findTextOverlaps', 30, () => findTextOverlaps(p));
    await measure('goto file', 20, () => p.goto(url));
    await measure('goto file+check', 20, async () => { await p.goto(url); await checkPage(p); });
    const text = 'x'.repeat(650000);
    await measure('send 650 KB', 20, () => p.evaluate(s => s.length, text));
    const s = await p.context().newCDPSession(p);
    await measure('capture 300x60', 30, () => s.send('Page.captureScreenshot', { clip: { x: 0, y: 0, width: 300, height: 60, scale: 1 }, optimizeForSpeed: true }));
    await measure('page.screenshot', 20, () => p.screenshot());
  }
  await b.close();
}
