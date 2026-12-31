// Compare three runs of one site. Usage: same.mjs repo label
import { readFileSync } from 'node:fs';
const [repo, label] = process.argv.slice(2), load = n => JSON.parse(readFileSync(`out/${repo}/${label}/run${n}.json`)).flatMap(v => (v.findings ?? []).map(f => [v.route, v.width, v.scheme, f.rule, f.selector, f.actual, f.status].join(' | ')));
const [a, ...rest] = [1, 2, 3].map(load);
rest.forEach((b, i) => { const lost = a.filter(x => !b.includes(x)), added = b.filter(x => !a.includes(x)); console.log(repo, `run ${i + 2}`, lost.length || added.length ? '' : 'same'); for (const x of lost.slice(0, 6)) console.log('  only 1:', x.slice(0, 60), '…', x.slice(-150)); for (const x of added.slice(0, 6)) console.log(`  only ${i + 2}:`, x.slice(0, 60), '…', x.slice(-150)); });
