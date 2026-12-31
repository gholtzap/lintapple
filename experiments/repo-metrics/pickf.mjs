// Print the selector of one finding. Usage: pickf.mjs repo label rule text [index] [width]
import { readFileSync } from 'node:fs';
const [repo, label, rule, text, index = '0', width] = process.argv.slice(2);
const all = JSON.parse(readFileSync(`out/${repo}/${label}/run1.json`)).flatMap(v => (v.findings ?? []).filter(f => f.rule === rule && (f.actual + (f.pattern ?? '')).includes(text) && (!width || v.width === +width)).map(f => ({ v, f })));
const { v, f } = all[+index]; console.log([v.route, v.width, f.selector.replace(/::[\w-]+$/, '')].join('\t'));
