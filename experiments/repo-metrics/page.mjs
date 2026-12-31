// Usage: REPO=… node page.mjs route width file [height]. Saves a picture of the page.
import { chromium } from 'playwright'; import { serve, freeze } from './lib.mjs';
const [route, w, file, h = 900] = process.argv.slice(2), s = await serve(), b = await chromium.launch(), x = await b.newContext({ viewport: { width: +w, height: +h }, reducedMotion: 'reduce' }); await freeze(x);
const p = await x.newPage(); await p.goto(s.origin + route); await p.waitForTimeout(1200); await p.screenshot({ path: file }); await b.close(); s.close();
