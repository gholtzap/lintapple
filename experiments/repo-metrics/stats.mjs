import { readFileSync } from 'node:fs'; import { out } from './lib.mjs';
const runs = [1,2,3,4,5].map(i => JSON.parse(readFileSync(`${out}run${i}.json`)));
const key = (x, f) => JSON.stringify([x.route, x.width, x.scheme, f.rule, f.selector, f.relatedSelector, f.actual, f.status]);
const seen = new Map(); runs.forEach((r, i) => r.forEach(x => (x.findings ?? []).forEach(f => { const k = key(x, f); (seen.get(k) ?? seen.set(k, new Set()).get(k)).add(i); })));
const all = [...seen.values()].filter(s => s.size === 5).length;
const ms = runs.flat().map(x => x.ms).sort((a, b) => a - b);
const v = runs.flat(); const el = runs[0].reduce((s, x) => s + (x.elements ?? 0), 0);
console.log({ views: v.length, finished: v.filter(x => !x.error).length, errors: v.filter(x => x.error).map(x => x.route + x.error), distinct: seen.size, inAll5: all, p50: ms[Math.floor(ms.length / 2)], p95: ms[Math.ceil(ms.length * .95) - 1], max: ms.at(-1), elements: el, failed: runs[0].flatMap(x => x.findings).filter(f => f.status !== 'unresolved').length, unresolved: runs[0].flatMap(x => x.findings).filter(f => f.status === 'unresolved').length, tooltips: JSON.stringify(runs[0].map(x=>x.coverage?.unmeasured.length+'/'+x.coverage?.checked.length)) });
for (const [k, s] of [...seen].filter(([, s]) => s.size < 5).slice(0, 10)) console.log([...s], k.slice(0, 400));
