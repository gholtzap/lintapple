// Compare problem groups of two labels. Usage: diff.mjs repo before after
import { readFileSync } from 'node:fs';
const HOUSE = new Set(['font-family', 'font-size', 'content-inset', 'control-gap', 'control-inset', 'control-content-gap', 'control-size', 'copy', 'icon-button-tooltip', 'root-background', 'layout-gap']);
const [repo, ...labels] = process.argv.slice(2); const read = l => { const m = new Map(); for (const v of JSON.parse(readFileSync(`out/${repo}/${l}/run1.json`))) for (const f of v.findings ?? []) if (!HOUSE.has(f.rule)) { const k = [f.status, f.rule, f.pattern ?? f.selector].join(' | '); m.set(k, (m.get(k) ?? 0) + 1); } return m; };
const [a, b] = labels.map(read); const n = (m, s) => [...m.keys()].filter(k => k.startsWith(s)).length;
console.log(repo, 'failed groups', n(a, 'failed'), '->', n(b, 'failed'), '| unresolved groups', n(a, 'unresolved'), '->', n(b, 'unresolved'));
for (const k of a.keys()) if (!b.has(k)) console.log('  gone', k.slice(0, 200), 'x' + a.get(k)); for (const k of b.keys()) if (!a.has(k)) console.log('  new ', k.slice(0, 200), 'x' + b.get(k));
