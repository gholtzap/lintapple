import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { checkPage } from '../src/index.js';

const size = { width: 390, height: 844 };
// The rule for a small screen moves the heading away from the dark band.
const content = `<!doctype html><html lang="en"><title>Orders</title><meta name="viewport" content="width=device-width"><style>body{margin:0;background:#fff;font:16px system-ui}header{height:200px;background:linear-gradient(#222,#333);color:#eee}h1{margin:0;font-size:24px}main{position:relative;margin-top:-100px;color:#222}@media(max-device-width:480px){main{margin-top:0}}</style><script>window.changes=[];matchMedia('(max-device-width:480px)').addEventListener('change',event=>changes.push(event.matches))</script><header><h1>Orders</h1></header><main><p>Billing for this month</p></main></html>`;

test('a check keeps the layout of a small screen', { timeout: 60_000 }, async context => {
  const browser = await chromium.launch();
  context.after(() => browser.close());
  for (const options of [{}, { deviceScaleFactor: 2 }, { isMobile: true, hasTouch: true, deviceScaleFactor: 2 }]) {
    const page = await browser.newPage({ viewport: size, ...options });
    await page.setContent(content);
    const state = () => page.evaluate(() => [innerWidth, innerHeight, screen.width, screen.height, devicePixelRatio, screen.orientation.type, document.querySelector('main')!.getBoundingClientRect().top].join(' '));
    const before = await state();
    const findings = (await checkPage(page)).findings.filter(item => item.rule === 'text-contrast');
    assert.deepEqual(findings, [], JSON.stringify(options));
    assert.equal(await state(), before, JSON.stringify(options));
    // The caller can still change the size, and a new check uses it.
    await page.setViewportSize({ width: 700, height: 500 });
    const resized = await state();
    assert.match(resized, /^700 500 700 500 /);
    await checkPage(page);
    assert.equal(await state(), resized, JSON.stringify(options));
    await page.close();
  }
});
