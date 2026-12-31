import { chromium } from 'playwright'; import { serve, freeze } from './lib.mjs';
const s = await serve(), b = await chromium.launch(), x = await b.newContext({ viewport: { width: 390, height: 844 } }); await freeze(x);
for (const r of process.argv.slice(2)) { const p = await x.newPage(), bad = new Set(); p.on('response', q => q.status() >= 400 && bad.add(q.status() + ' ' + q.url().replace(s.origin, ''))); p.on('requestfailed', q => bad.add('failed ' + q.url().replace(s.origin, ''))); await p.goto(s.origin + r); await p.waitForTimeout(1000); console.log(r, await p.title(), '| text', (await p.innerText('body')).length, '|', [...bad].slice(0, 6).join(' ; ')); await p.close(); }
await b.close(); s.close();
