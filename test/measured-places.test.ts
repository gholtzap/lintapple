import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { checkPage } from '../src/index.js';
import { auditCases, html } from './audit-cases.js';

const chart = (color: string) => `<svg width="300" height="80" role="img" aria-label="Sales"><defs><linearGradient id="paper"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#eee"/></linearGradient></defs><rect width="300" height="80" fill="url(#paper)"/><text x="20" y="45" font-size="16" fill="${color}">Total sales</text></svg>`;
test('text-contrast measures a chart that a lazy image moves during the check', async () => {
  const picture = '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="500"><rect width="300" height="500" fill="#246"/></svg>';
  const server = createServer((request, response) => {
    if (request.url === '/photo.svg') return void setTimeout(() => response.writeHead(200, { 'content-type': 'image/svg+xml' }).end(picture), 300);
    const color = request.url === '/pale' ? '#bbb' : '#222';
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(html('img{display:block}', `<div style="height:1500px"></div><img src="/photo.svg" alt="Warehouse" loading="lazy">${chart(color)}`));
  });
  await new Promise<void>(resolve => { server.listen(0, '127.0.0.1', resolve); });
  const browser = await chromium.launch();
  try {
    const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    for (const [path, expected] of [['/dark', []], ['/pale', ['failed']]] as const) {
      const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
      await page.goto(origin + path);
      const report = await checkPage(page);
      assert.deepEqual(report.findings.filter(item => item.rule === 'text-contrast').map(item => item.status), expected, path);
      await page.close();
    }
  } finally {
    await browser.close();
    server.close();
  }
});

const helper = (content: string) => html('.helper{position:absolute;left:-10000px;top:-10000px}', `<svg class="helper" width="300" height="100">${content}</svg><p>Sales report</p>`);
test('viewport-bounds ignores an empty drawing that a chart library uses to measure', () => auditCases('measuring-drawing', 'viewport-bounds', [
  { name: 'one small mark', html: helper('<path d="M0 0h1v1h-1z"/>'), expected: [] },
  { name: 'drawing with text', html: helper('<text x="10" y="40">Total sales</text>'), expected: ['failed'] },
]));

const slotted = (color: string) => html('', `<menu-item><a href="/terms" style="color:${color}">Terms of use</a></menu-item><script>customElements.define('menu-item', class extends HTMLElement { constructor() { super(); this.attachShadow({ mode: 'open' }).innerHTML = '<style>div{width:240px;padding:12px;background:linear-gradient(#fff,#eee)}</style><div><slot></slot></div>'; } })</script>`);
const wrapped = (color: string, banner = '') => html('body{margin:0;height:800px}footer{position:fixed;left:0;right:0;bottom:0;height:60px;z-index:1}.banner{position:fixed;left:0;right:0;bottom:0;height:120px;z-index:2}.banner div{height:100%;background:#fff}', `<footer><foot-link>Terms of use</foot-link></footer>${banner}<script>customElements.define('foot-link', class extends HTMLElement { constructor() { super(); this.attachShadow({ mode: 'open' }).innerHTML = '<style>a{display:block;width:240px;padding:12px;color:${color};background:linear-gradient(#fff,#eee)}</style><a href="/terms"><slot></slot></a>'; } })</script>`);
const banner = (opacity: number) => `<div class="banner" style="opacity:${opacity}"><div></div></div>`;
test('text-contrast measures the text that a page puts in a component', () => auditCases('component-text', 'text-contrast', [
  { name: 'readable link', html: slotted('#235'), expected: [] },
  { name: 'pale link', html: slotted('#bbb'), expected: ['failed'] },
  { name: 'readable text in a slot', html: wrapped('#235'), expected: [] },
  { name: 'pale text in a slot', html: wrapped('#bbb'), expected: ['failed'] },
  { name: 'pale text under an almost opaque banner', html: wrapped('#bbb', banner(.95)), expected: [] },
]));

const floating = (color: string) => html(`body{margin:0;height:2400px}h1{margin:0;position:absolute;left:0;right:0;bottom:60px;text-align:center;font:700 28px/40px system-ui;color:${color}}.photo{position:relative;height:780px;background:linear-gradient(#345,#123)}button{position:fixed;left:calc(50% - 24px);top:690px;width:48px;height:48px;border:0;border-radius:50%;background:rgba(255,255,255,.6)}`, '<div class="photo"><h1>Project plans and details</h1></div><button aria-label="Menu" title="Menu"></button>');
test('text-contrast measures page text under a see-through fixed button without the button', () => auditCases('below-fixed-button', 'text-contrast', [
  { name: 'readable heading', html: floating('#fff'), expected: [] },
  { name: 'pale heading', html: floating('#456'), expected: ['failed'] },
]));

const fonts = (source: string, text: string) => html(`@font-face{font-family:"Page fallback";src:${source}}p{font-family:"Page fallback",system-ui}`, `<p>${text}</p>`);
test('font-loading reports a missing font of the computer only when it has the icons', () => auditCases('local-fonts', 'font-loading', [
  { name: 'stand-in for a text font', html: fonts('local("No such font")', 'Sales report'), expected: [] },
  { name: 'icon font', html: fonts('local("No such font")', '&#xE700;'), expected: ['failed'] },
  { name: 'font with a file', html: fonts('local("No such font"),url(data:font/woff2;base64,AAAA)', 'Sales report'), expected: ['failed'] },
]));
