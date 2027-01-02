import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import { chromium, type Route } from 'playwright';
import { checkInteractions, checkPage, checkUrl } from '../src/index.js';
import { openPage } from '../src/browser.js';
import { expectUI } from '../src/playwright.js';
import { digitFonts, html } from './audit-cases.js';

const fontUrl = 'https://fixture.test/revision.woff2';
const fixture = html(`@font-face { font-family: Revision; src: url(${fontUrl}); }`, `
  <p id="count" style="font-family: Revision, system-ui">9</p>
  <button id="next">Next revision</button>
`);

test('page audits stop waiting for a stalled font and recover when it loads', { timeout: 15000 }, async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  let receiveRoute!: (route: Route) => void;
  const request = new Promise<Route>(resolve => { receiveRoute = resolve; });
  await page.route(fontUrl, route => { receiveRoute(route); });
  await page.setContent(fixture, { waitUntil: 'domcontentloaded' });
  const route = await request;
  assert.equal(await page.evaluate(() => document.fonts.status), 'loading');

  await assert.rejects(checkPage(page, {}, { readyTimeout: 100 }), /Timeout waiting for fonts and layout before the page check/);
  await assert.rejects(expectUI(page, { attach: async () => { assert.fail('An audit that cannot start has no findings to attach.'); } },
    {}, { readyTimeout: 100 }), /Timeout waiting for fonts and layout before the page check/);
  await assert.rejects(checkInteractions(page, {
    states: [{ name: 'Next revision', action: 'click', selector: '#next', ready: { selector: '#count' } }],
  }, {}, { timeout: 100 }), /State "Next revision" could not be checked: Timeout waiting for fonts and layout/);
  assert.equal(await page.evaluate(() => document.fonts.status), 'loading');

  const audit = checkPage(page, { fonts: ['Revision', 'system-ui'] }, { readyTimeout: 5000 });
  const font = /data:font\/woff2;base64,([A-Za-z0-9+/=]+)/.exec(digitFonts)![1];
  await route.fulfill({ contentType: 'font/woff2', headers: { 'access-control-allow-origin': '*' }, body: Buffer.from(font, 'base64') });
  const report = await audit;
  assert.equal(await page.evaluate(() => [...document.fonts].find(font => font.family === 'Revision')?.status), 'loaded');
  assert.ok(report.elements > 0);
  assert.ok(!report.findings.some(item => item.rule === 'font-loading'));
});

test('frame audits validate the readiness timeout and keep failed font findings', async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.route(fontUrl, route => route.abort());
  await page.setContent('<iframe></iframe>');
  const frame = page.frames()[1];
  await frame.setContent(fixture, { waitUntil: 'domcontentloaded' });
  for (const readyTimeout of [0, -1, 1.5, Infinity])
    await assert.rejects(checkPage(frame, {}, { readyTimeout }), /Page readiness timeout must be a positive integer/);
  const report = await checkPage(frame, {}, { readyTimeout: 5000 });
  assert.equal(report.frameCoverage.checked.path, 'main/0');
  assert.ok(report.findings.some(item => item.rule === 'font-loading' && item.actual.includes('Revision')));
});

test('opening a page without scripts does not ask the browser again and again', async t => {
  const server = createServer((_, response) => { response.setHeader('Content-Type', 'text/html'); response.end(html('', '<p>Project details</p>')); });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const browser = await chromium.launch();
  t.after(async () => { await browser.close(); server.close(); });
  const page = await browser.newPage();
  let calls = 0;
  const counted = new Proxy(page, { get(target, name) {
    if (name === 'evaluate') calls++;
    const value: unknown = Reflect.get(target, name);
    return typeof value === 'function' ? value.bind(target) as unknown : value;
  } });
  await openPage(counted, `http://127.0.0.1:${(server.address() as AddressInfo).port}`, 15000);
  assert.ok(calls > 0 && calls < 10, `${calls} calls`);
});

test('URL checks measure content that the page draws after it loads', async t => {
  const pages: Record<string, string> = {
    '/late': html('', '<main></main><script>setTimeout(()=>{document.querySelector("main").innerHTML=`<p style="color:#ccc">Late text</p>`},100)</script>'),
    '/fetched': html('', '<main></main><script>fetch("/data").then(r=>r.text()).then(text=>{document.querySelector("main").innerHTML=`<p style="color:#ccc">${text}</p>`})</script>'),
    '/chart': html('', '<svg width="200" height="60" role="img" aria-label="Orders"><rect width="200" height="60" fill="#ccc"/><rect id="bar" x="0" width="200" height="60" fill="#111"/><text x="10" y="30" font-size="14" fill="#fff">Orders</text></svg><script>let x=0;const timer=setInterval(()=>{x+=10;document.querySelector("#bar").setAttribute("x",x);if(x>=200)clearInterval(timer)},40)</script>'),
    '/faded-chart': html('@keyframes appear{from{opacity:0}}svg{animation:appear 300ms linear}', '<svg width="200" height="60" role="img" aria-label="Orders"><rect width="200" height="60" fill="#ccc"/><rect id="bar" x="0" width="200" height="60" fill="#111"/><text x="10" y="30" font-size="14" fill="#fff">Orders</text></svg><script>let x=0;const timer=setInterval(()=>{x+=10;document.querySelector("#bar").setAttribute("x",x);if(x>=200)clearInterval(timer)},40)</script>'),
    '/busy': html('', '<main style="color:#ccc">Clock</main><script>setInterval(()=>{document.querySelector("main").innerHTML=`<p>${Date.now()}</p>`},20)</script>'),
  };
  const server = createServer((request, response) => {
    if (request.url === '/data') return void setTimeout(() => response.end('Fetched text'), 600);
    response.setHeader('content-type', 'text/html'); response.end(pages[request.url!] ?? '');
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  await Promise.all(Object.keys(pages).map(async path => {
    const report = await checkUrl(origin + path, { viewports: [{ width: 390, height: 844 }], colorSchemes: ['light'] });
    assert.ok(report.findings.some(item => item.rule === 'text-contrast' && item.status === 'failed'), path);
  }));
});

test('text-contrast measures the element that replaces a checked element', async () => {
  const browser = await chromium.launch();
  try {
    // The page replaces the text at the start of the check, while the engine reads the page, or when the engine is done.
    for (const [color, expected] of [['#ccc', ['failed']], ['#111', []]] as const) for (const moment of [1, 2, 3]) {
      const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
      await page.setContent(html('', '<main><p style="color:#bbb">Loading</p></main>'));
      await page.evaluate(({ color, moment }) => {
        const main = document.querySelector('main')!, first = main.firstElementChild!, read = Element.prototype.getBoundingClientRect;
        let turn = 0, queued = false;
        Element.prototype.getBoundingClientRect = function () {
          if (this === first && !queued) {
            queued = true;
            queueMicrotask(() => { queued = false; if (++turn === moment) main.innerHTML = `<p style="color:${color}">Orders</p>`; });
          }
          return read.call(this);
        };
      }, { color, moment });
      const findings = (await checkPage(page)).findings.filter(item => item.rule === 'text-contrast');
      assert.equal(await page.locator('p').textContent(), 'Orders');
      assert.deepEqual(findings.map(item => item.status), expected, `${color} at moment ${moment}`);
      await page.close();
    }
  } finally { await browser.close(); }
});

test('URL checks wait for a page that says it is busy', async t => {
  const pages: Record<string, string> = {
    '/busy-region': html('', '<main aria-busy="true"><p style="color:#ccc">Loading</p></main><script>setTimeout(()=>{const main=document.querySelector("main");main.removeAttribute("aria-busy");main.firstElementChild.style.color="#111"},900)</script>'),
    '/progress': html('', '<main><div role="progressbar" aria-label="Loading"><p style="color:#ccc">Loading</p></div></main><script>setTimeout(()=>{document.querySelector("main").innerHTML="<p>Orders</p>"},900)</script>'),
    '/top-line': html('#nprogress .bar{position:fixed;top:0;left:0;width:60%;height:2px;background:#15c}', '<main><p style="color:#ccc">Loading</p></main><div id="nprogress"><div class="bar" role="bar"></div></div><script>setTimeout(()=>{document.querySelector("#nprogress").remove();document.querySelector("p").style.color="#111"},900)</script>'),
    '/clear': html('main{height:90vh;opacity:0}', '<p style="color:#ccc">Loading</p><main><p>Orders</p></main><script>setTimeout(()=>{document.querySelector("p").style.color="#111";document.querySelector("main").style.opacity=1},900)</script>'),
    '/always': html('', '<main aria-busy="true"><p>Orders</p></main><script></script>'),
  };
  const server = createServer((request, response) => { response.setHeader('content-type', 'text/html'); response.end(pages[request.url!] ?? ''); });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  await Promise.all(Object.keys(pages).map(async path => {
    const report = await checkUrl(origin + path, { viewports: [{ width: 390, height: 844 }], colorSchemes: ['light'] });
    assert.deepEqual(report.findings.filter(item => ['text-contrast', 'control-state'].includes(item.rule)), [], path);
  }));
});

test('URL checks measure a page after its entry animations end', async t => {
  const body = '<div class="count">1.71.0</div>';
  const page = (css: string) => html(`.count{overflow:hidden;height:24px;line-height:24px;${css}}@keyframes grow{from{height:0}}@keyframes turn{to{rotate:360deg}}`, body);
  const pages: Record<string, string> = { '/grow': page('animation:grow 2s linear'), '/spinner': page('animation:turn 1s linear infinite'), '/long': page('animation:turn 60s linear'),
    '/script': html('.count{overflow:hidden;height:24px;line-height:24px}.count span{display:inline-block;transform:translateY(20px)}', '<div class="count"><span>1.71.0</span></div><script>const start=performance.now(),text=document.querySelector("span");requestAnimationFrame(function move(){const part=Math.min(1,(performance.now()-start)/900);text.style.transform=`translateY(${20*(1-part)}px)`;if(part<1)requestAnimationFrame(move)})</script>') };
  const server = createServer((request, response) => { response.setHeader('content-type', 'text/html'); response.end(pages[request.url!] ?? ''); });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  await Promise.all(Object.keys(pages).map(async path => {
    const report = await checkUrl(origin + path, { viewports: [{ width: 390, height: 844 }], colorSchemes: ['light'] });
    assert.deepEqual(report.findings.filter(item => item.rule === 'content-clipping'), [], path);
  }));
});

// A tooltip library moves the title of one link after another to its own attribute. The links then have no name.
test('URL checks wait for a tooltip library that removes the names of links', async t => {
  const page = html('a{display:inline-block;width:30px;height:30px}', `<main>${'<a href="/open" title="Open"></a>'.repeat(40)}</main><script>const links=[...document.links];const timer=setInterval(()=>{const link=links.shift();if(!link)return clearInterval(timer);link.dataset.title=link.title;link.title=""},35)</script>`);
  const server = createServer((_, response) => { response.setHeader('content-type', 'text/html'); response.end(page); });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const report = await checkUrl(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`, { viewports: [{ width: 390, height: 844 }], colorSchemes: ['light'] });
  assert.equal(report.findings.filter(item => item.rule === 'accessible-name').length, 40);
});

test('a font family with two failed files has one finding', async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.route('**/*.woff2', route => route.abort());
  await page.setContent(`<style>${[400, 700].map(weight => `@font-face{font-family:Orders;font-weight:${weight};src:url(https://fonts.test/${weight}.woff2)}`).join('')}p{font-family:Orders}</style><p>Paid <b>today</b></p>`);
  const report = await checkPage(page, {}, { readyTimeout: 5000 });
  assert.equal(report.findings.filter(item => item.rule === 'font-loading').length, 1);
});
