import { chromium } from 'playwright'; import { readFileSync } from 'node:fs';
const [target, ...files] = process.argv.slice(2); const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1500, height: 100 } });
await p.setContent(`<body style="margin:0;display:grid;grid-template-columns:repeat(3,1fr);gap:8px;background:#888">${files.map(f => `<img style="width:100%" src="data:image/png;base64,${readFileSync(f).toString('base64')}">`).join('')}`); await p.waitForTimeout(200); await p.screenshot({ path: target, fullPage: true }); await b.close();
