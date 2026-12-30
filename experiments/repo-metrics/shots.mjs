import { chromium } from 'playwright';
import { serve, freeze, out, pool } from './lib.mjs';
const s = await serve(); const b = await chromium.launch();
await pool([['/',1440,'light'],['/top',390,'light'],['/hr/ghcr.io-bjw-s-labs-charts-app-template-browserless',390,'light'],['/hr/ghcr.io-bjw-s-labs-charts-app-template-browserless',1440,'dark'],['/grep',1440,'light'],['/repo/tyriis/home-ops',390,'dark']], 3, async ([r,w,c],i) => {
  const x = await b.newContext({ viewport: { width: w, height: w === 390 ? 844 : 900 }, colorScheme: c, reducedMotion: 'reduce', locale: 'en-US', timezoneId: 'UTC' }); await freeze(x);
  const p = await x.newPage(); const errs=[]; p.on('pageerror', e => errs.push(String(e).slice(0,160))); await p.goto(s.origin + r); await p.waitForTimeout(500);
  await p.screenshot({ path: `${out}shot${i}.png` }); console.log(i, r, w, c, 'elements', await p.evaluate(() => document.querySelectorAll('*').length), errs.slice(0,3)); await x.close(); });
await b.close(); s.close();
