// Usage: REPO=… DIST=<debug build> node second.mjs route width. Prints the log lines of a debug build during one check.
import { createRequire } from 'node:module'; import { serve, freezeLaunches, lintapple } from './lib.mjs';
const [route, width] = process.argv.slice(2); const { chromium } = createRequire(process.env.DIST + '/package.json')('playwright'); freezeLaunches(); const s = await serve();
const launch = chromium.launch.bind(chromium); chromium.launch = async o => { const b = await launch(o), n = b.newContext.bind(b); b.newContext = async c => { const x = await n(c); x.on('console', m => m.text().startsWith('LT') && console.log(m.text())); return x; }; return b; };
const r = await lintapple.checkUrl(s.origin + route, { viewports: [{ width: +width, height: +width < 500 ? 844 : 900 }], colorSchemes: ['light'] });
for (const f of r.findings.filter(f => f.status === 'unresolved')) console.log('?', f.actual.slice(34, 130), f.selector.slice(-70)); s.close();
