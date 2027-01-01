// Usage: queue.mjs LABEL [WORKERS]. The first worker starts with the slowest site, the others with the fastest, so the slow sites do not run together.
import os from 'node:os'; os.setPriority(5); /* Other programs on this computer go first. Slow cores made heavy pages run out of time. */ import fs from 'node:fs'; import { gunzipSync } from 'node:zlib'; import { spawn, execFileSync } from 'node:child_process'; process.chdir(process.env.H);
// The newest sites have only the result of their first run.
const kept = r => ['base', 'first'].find(name => [``, `.gz`].some(end => fs.existsSync(`out/${r}/${name}/run1.json${end}`)));
const read = file => fs.existsSync(file) ? fs.readFileSync(file) : gunzipSync(fs.readFileSync(file + '.gz'));
const [label, workers = '3'] = process.argv.slice(2), cost = r => { try { return JSON.parse(read(`out/${r}/${kept(r)}/run1.json`)).reduce((n, v) => n + v.ms, 0); } catch { return 0; } };
const sites = (process.env.SITES ? process.env.SITES.split(' ') : fs.readdirSync('out')).filter(kept).map(r => [r, cost(r)]).sort((a, b) => b[1] - a[1]).map(x => x[0]); const total = sites.length, t0 = Date.now();
const run = (cmd, env) => new Promise(done => { const p = spawn('node', cmd, { env: { ...process.env, DIST: process.env.N, LABEL: label, ...env } }); let o = ''; p.stdout.on('data', d => o += d); p.stderr.on('data', d => o += d); p.on('close', () => done(o)); });
await Promise.all(Array.from({ length: +workers }, async (_, worker) => { for (let r; r = worker ? sites.pop() : sites.shift();) { fs.rmSync(`out/${r}/${label}`, { recursive: true, force: true }); const t = (await run(['run.mjs', 'run1', '3', 'q'], { REPO: r })).trim().split('\n').at(-1); const d = await run(['diff.mjs', r, kept(r), label], { REPO: r }); console.log(`## ${r} ${t}\n${d.split('\n').map(l => l.slice(0, 240)).join('\n')}`); } }));
console.log('DONE', total, 'sites', Math.round((Date.now() - t0) / 1000) + 's');
