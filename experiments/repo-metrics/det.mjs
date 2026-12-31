// Details of the findings that differ between two labels: node det.mjs repo before after
import { readFileSync } from 'node:fs';
const [repo, a, b] = process.argv.slice(2), H = new Set(['font-family','font-size','content-inset','control-gap','control-inset','control-content-gap','control-size','copy','icon-button-tooltip','root-background','layout-gap']);
const load = l => { const m = new Map(); for (const v of JSON.parse(readFileSync(`out/${repo}/${l}/run1.json`))) for (const f of v.findings ?? []) if (!H.has(f.rule)) m.set([v.route, v.width, v.scheme, f.rule, f.selector, f.status].join('\t'), f); return m; };
const x = load(a), y = load(b);
for (const [n, p, q] of [['GONE', x, y], ['NEW', y, x]]) for (const [k, f] of p) if (!q.has(k)) { const [r, w, s, rule, sel, st] = k.split('\t'); console.log(n, repo, r, w, s, st, rule, '|', f.actual.slice(0, 170), '|', sel.slice(-110)); }
