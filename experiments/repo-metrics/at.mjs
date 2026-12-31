// Evaluate an expression in a page: node at.mjs route width expression
import { chromium } from 'playwright'; import { serve, freeze } from './lib.mjs';
const s = await serve(), b = await chromium.launch(), c = await b.newContext({ viewport: { width: +process.argv[3], height: +process.argv[3] < 500 ? 844 : 900 }, reducedMotion: 'reduce', locale: 'en-US', timezoneId: 'UTC' }); await freeze(c); const p = await c.newPage(); await p.goto(s.origin + process.argv[2]); await p.waitForTimeout(3000);
console.log(await p.evaluate(process.argv[4])); await b.close(); s.close(); process.exit(0);
