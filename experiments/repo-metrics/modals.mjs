// List the sites that open a page with a modal dialog.
import { chromium } from 'playwright'; import { serve, freeze, routes, repo } from './lib.mjs';
const s = await serve(), b = await chromium.launch(), x = await b.newContext({ viewport: { width: 1440, height: 900 } }); await freeze(x); const p = await x.newPage();
for (const route of routes) { await p.goto(s.origin + route, { timeout: 15000 }).catch(() => {}); await p.waitForTimeout(400); const n = await p.evaluate(() => [...document.querySelectorAll('dialog:modal,[aria-modal=true]')].filter(m => m.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && m.getBoundingClientRect().width > 50).map(m => m.className || m.tagName)).catch(() => []); if (n.length) console.log(repo, route, n.join()); }
await b.close(); s.close();
