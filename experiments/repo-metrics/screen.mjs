// Usage: node screen.mjs. Compares ways to keep the emulated screen size during a clipped capture.
import { chromium } from 'playwright';
const b = await chromium.launch(), html = '<!doctype html><style>body{margin:0;height:3000px;background:red}@media(max-device-width:480px){body{background:lime}}</style><script>window.log=[];addEventListener("resize",()=>log.push("resize "+innerWidth));matchMedia("(max-device-width:480px)").addEventListener("change",e=>log.push("query "+e.matches))</script>';
const state = p => p.evaluate(() => [screen.width, screen.height, innerWidth, innerHeight, devicePixelRatio, matchMedia('(max-device-width:480px)').matches, matchMedia('(pointer:coarse)').matches, log.splice(0).join()].join(' '));
for (const [kind, options] of [['desktop browser', {}], ['phone', { isMobile: true, hasTouch: true, deviceScaleFactor: 2 }]]) for (const way of ['now', 'metrics', 'metrics+clear']) {
  const x = await b.newContext({ viewport: { width: 390, height: 844 }, ...options }), p = await x.newPage(); await p.setContent(html); const c = await x.newCDPSession(p);
  console.log(`== ${kind}, ${way}:`, await state(p));
  if (way !== 'now') await c.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: options.deviceScaleFactor ?? 1, mobile: !!options.isMobile, screenWidth: 390, screenHeight: 844 });
  console.log('  set    ', await state(p));
  for (const [n, clip, captureBeyondViewport] of [['in view', { x: 0, y: 0, width: 200, height: 200, scale: 1 }, false], ['close', { x: 0, y: 0, width: 50, height: 50, scale: 8 }, false], ['beyond', { x: 0, y: 1500, width: 200, height: 200, scale: 1 }, true]]) {
    const { data } = await c.send('Page.captureScreenshot', { clip, captureBeyondViewport, optimizeForSpeed: true });
    const color = await p.evaluate(async d => { const i = new Image(); i.src = 'data:image/png;base64,' + d; await i.decode(); const k = new OffscreenCanvas(i.width, i.height).getContext('2d'); k.drawImage(i, 0, 0); return i.width + 'px ' + [...k.getImageData(5, 5, 1, 1).data].slice(0, 3); }, data); console.log('  ' + n.padEnd(8), color, '|', await state(p));
  }
  if (way === 'metrics+clear') await c.send('Emulation.clearDeviceMetricsOverride');
  await c.detach(); console.log('  detached', await state(p));
  await p.setViewportSize({ width: 390, height: 844 }); console.log('  same size set', await state(p)); await p.screenshot({ clip: { x: 0, y: 0, width: 1, height: 1 } }); console.log('  screenshot', await state(p)); await x.close();
}
await b.close();
