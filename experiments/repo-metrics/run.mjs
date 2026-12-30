import { writeFileSync } from 'node:fs';
import { serve, freezeLaunches, routes, viewports, schemes, pool, out, lintapple } from './lib.mjs';
const { checkUrl } = lintapple;
const [name, size = '4', quiet] = process.argv.slice(2);
freezeLaunches();
const s = await serve();
// One view per call, so a failure or a slow view belongs to one page, size and theme.
const jobs = routes.flatMap(route => viewports.flatMap(v => schemes.map(c => ({ route, v, c }))));
const t0 = performance.now();
const views = await pool(jobs, +size, async ({ route, v, c }) => {
  const t = performance.now();
  try {
    const r = await checkUrl(s.origin + route, { viewports: [v], colorSchemes: [c] });
    return { route, width: v.width, scheme: c, ms: performance.now() - t, elements: r.runs[0].elements, controls: r.runs[0].controls, findings: r.findings, coverage: r.runs[0].accessibilityCoverage.tooltips };
  } catch (e) { return { route, width: v.width, scheme: c, ms: performance.now() - t, error: String(e).slice(0, 400) }; }
});
s.close();
writeFileSync(`${out}${name}.json`, JSON.stringify(views).replaceAll(s.origin, 'http://site'));
console.log('total s', ((performance.now() - t0) / 1000).toFixed(1));
if (!quiet) for (const x of views) { const k = {}; for (const f of x.findings ?? []) { const n = f.rule + (f.status === 'unresolved' ? '?' : ''); k[n] = (k[n] ?? 0) + 1; } console.log(x.route.slice(-28), x.width, x.scheme, (x.ms / 1000).toFixed(1) + 's', x.elements ?? '', x.error ?? JSON.stringify(k)); }
