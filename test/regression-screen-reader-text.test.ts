import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { checkPage } from '../src/index.js';
import { auditCases, html } from './audit-cases.js';

const text = (clip: string) => html(`.hidden{position:absolute;width:1px;height:1px;overflow:hidden;white-space:nowrap;${clip}}`, '<p>Orders</p><span class="hidden">Orders for this month</span>');
test('content-clipping skips screen reader text that leaves no visible area', () => auditCases('screen-reader-text', 'content-clipping', [
  { name: 'one pixel clip rectangle', html: text('clip:rect(1px,1px,1px,1px)'), expected: [] },
  { name: 'full inset', html: text('clip-path:inset(100%)'), expected: [] },
  { name: 'one full side inset', html: text('clip-path:inset(0 0 99.9% 100%)'), expected: [] },
  { name: 'full line height', html: text('height:auto;clip:rect(0,0,0,0)'), expected: [] },
  { name: 'overflow clip', html: text('overflow:clip;clip:rect(0,0,0,0)'), expected: [] },
  { name: 'clip without a position', html: text('position:static;display:block;clip:rect(0,0,0,0)'), expected: ['failed'] },
  { name: 'clip rectangle with an area', html: text('clip:rect(0,1px,1px,0)'), expected: ['failed'] },
  { name: 'inset with an area', html: text('clip-path:inset(40%)'), expected: ['failed'] },
  { name: 'automatic clip edges', html: text('clip:rect(auto,auto,auto,auto)'), expected: ['failed'] },
]));

const icon = (css: string, label = 'Search') => html(`.icon{display:block;width:44px;height:44px;overflow:hidden;white-space:nowrap;${css}}`, `<button class="icon">${label}</button>`);
test('content-clipping skips text that a large negative indent hides', () => auditCases('indented-text', 'content-clipping', [
  { name: 'hidden button label', html: icon('text-indent:-9999px'), expected: [] },
  { name: 'label in a child element', html: icon('text-indent:-9999px', '<span>Search</span>'), expected: [] },
  { name: 'second line stays visible', html: icon('text-indent:-9999px;white-space:normal;width:60px', '<span>Search<br>throughout the catalog</span>'), expected: ['failed'] },
  { name: 'small negative indent', html: icon('text-indent:-20px'), expected: ['failed'] },
]));

const link = (css: string, attributes = 'href="#main"') => html(`.skip{${css}}`, `<a class="skip" ${attributes}>Skip to content</a><main id="main">Orders</main>`);
test('viewport-bounds skips a skip link that waits outside the viewport', () => auditCases('skip-link', 'viewport-bounds', [
  { name: 'left of the page', html: link('position:absolute;left:-9999px'), expected: [] },
  { name: 'above and left of the page', html: link('position:fixed;top:-60px;left:-60px'), expected: [] },
  { name: 'inside a positioned list', html: html('.skips{position:absolute;left:-400px}', '<div class="skips"><a href="#main">Skip to content</a></div><main id="main">Orders</main>'), expected: ['failed'] },
  { name: 'partly outside', html: link('position:absolute;left:-20px'), expected: ['failed'] },
  { name: 'link to another page', html: link('position:absolute;left:-400px', 'href="/orders"'), expected: ['failed'] },
  { name: 'empty fragment', html: link('position:absolute;left:-400px', 'href="#"'), expected: ['failed'] },
]));

const parked = (css: string, text = 'Your order was updated') => html(`.parked{${css}}`, `<p>Orders</p><div class="parked"><p>${text}</p><button>Open</button></div>`);
test('viewport-bounds skips content that is parked far before the page', () => auditCases('parked-text', 'viewport-bounds', [
  { name: 'left of the page', html: parked('position:absolute;left:-9999px'), expected: [] },
  { name: 'above the page', html: parked('position:fixed;top:-9999px'), expected: [] },
  { name: 'closed drawer beside the page', html: html('', '<div style="position:fixed;top:0;left:-300px;width:300px;height:80px">Orders</div>'), expected: ['failed'] },
  { name: 'painted box beside the page', html: html('', '<div style="position:fixed;top:0;left:-300px;width:300px;height:80px;background:#eee"></div>'), expected: ['failed'] },
  { name: 'empty glow of a loading bar', html: html('', '<div style="position:fixed;top:0;left:-80px;width:70px;height:3px;box-shadow:red 0 0 10px"></div>'), expected: [] },
  { name: 'wide box that reaches the page', html: html('', '<div style="position:absolute;left:-1000px;width:1100px;height:80px"></div>'), expected: ['failed'] },
  { name: 'far below the page', html: html('', '<div style="position:fixed;top:9999px;width:80px;height:80px"></div>'), expected: ['failed'] },
]));

test('font-size skips parked text but checks it after it moves into view', () => auditCases('parked-font', 'font-size', [
  { name: 'parked', html: html('.parked{position:absolute;left:-9999px;font-size:17px}', '<div class="parked">Your order was updated</div>'), expected: [] },
  { name: 'in view', html: html('.parked{position:absolute;left:0;font-size:17px}', '<div class="parked">Your order was updated</div>'), expected: ['failed'] },
]));

test('viewport-bounds checks a skip link after it receives focus', async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.setContent(link('position:absolute;left:-9999px').replace('</style>', '.skip:focus{left:-40px}</style>'));
    const count = async () => (await checkPage(page)).findings.filter(f => f.rule === 'viewport-bounds').length;
    assert.equal(await count(), 0);
    await page.keyboard.press('Tab');
    assert.equal(await count(), 1);
  } finally { await browser.close(); }
});

// The padding and the icon fill the button, so the label starts at its right edge.
const boxed = (css: string, before = 'background:#111;mask-image:linear-gradient(#000,#000)') => html(`button{display:flex;flex-wrap:nowrap;box-sizing:border-box;width:32px;height:32px;padding:4px 8px;border:0;overflow:hidden;white-space:nowrap;background:#fff;color:#111}button::before{content:"";flex:0 0 auto;width:16px;height:16px;margin-right:8px;${before}}${css}`, '<button>More information</button>');
test('content-clipping skips the label that an icon button keeps outside its box', () => auditCases('icon-label', 'content-clipping', [
  { name: 'label beside the icon', html: boxed(''), expected: [] },
  { name: 'label that shows its first letters', html: boxed('button{padding-right:0}button::before{margin-right:-2px}'), expected: ['failed'] },
  { name: 'button without an icon', html: boxed('', ''), expected: ['failed'] },
  { name: 'wide button with an icon', html: boxed('button{width:120px}button::before{margin-right:120px}'), expected: ['failed'] },
]));

const lines = (css: string) => html(`main{overflow:hidden}pre{position:relative;width:240px;margin:0;padding:8px;overflow:auto}pre>span{display:block;width:40px;counter-reset:line}pre>span>span{display:block;counter-increment:line}pre>span>span::before{content:counter(line);display:block;padding-right:8px;text-align:right}${css}`, '<main><pre tabindex="0"><span><span></span><span></span></span>const orders = 1;</pre></main>');
test('content-clipping accepts line numbers that stay inside their boxes', () => auditCases('line-numbers', 'content-clipping', [
  { name: 'numbers inside the box', html: lines(''), expected: [] },
  { name: 'numbers in a cut box', html: lines('pre{overflow:hidden}pre>span{margin-left:-30px}'), expected: ['unresolved', 'unresolved'] },
  { name: 'numbers that leave their box', html: lines('pre>span>span::before{width:80px}'), expected: ['unresolved', 'unresolved'] },
]));

// Each animation waits, so the box has its first size during the check.
const typed = (outer: string, line: string) => html(`.outer{${outer}}.line{overflow:hidden;white-space:nowrap;width:300px;${line}}@keyframes type{from{width:20px}}@keyframes fade{from{opacity:.9}}`, '<div class="outer"><div class="line"><span>Create a new project</span></div></div>');
test('content-clipping skips a box that still grows to show its text', () => auditCases('typed-text', 'content-clipping', [
  { name: 'line that a CSS animation types', html: typed('', 'animation:type 2s steps(20) 60s both'), expected: [] },
  { name: 'container that cuts the typed line', html: typed('width:60px;overflow:hidden', 'animation:type 2s steps(20) 60s both'), expected: ['failed'] },
  { name: 'narrow line with another animation', html: typed('', 'width:60px;animation:fade 2s 60s both'), expected: ['failed'] },
]));

const timeline = (surface: string, item: string, inner = '') => html(`.surface{position:relative;width:200px;height:60px;overflow:hidden;${surface}}.item{position:absolute;top:10px;white-space:nowrap;${inner}}`, `<div class="surface"><div class="item" style="${item}">Release review</div></div>`);
test('content-clipping skips content that a user can drag into view', () => auditCases('dragged-content', 'content-clipping', [
  { name: 'moved item', html: timeline('touch-action:pan-y', 'transform:translateX(150px)'), expected: [] },
  { name: 'item with a left position', html: timeline('touch-action:none', 'left:150px'), expected: [] },
  { name: 'window inside the surface', html: timeline('', 'transform:translateX(150px)').replace('<div class="surface">', '<div style="touch-action:pan-y"><div class="surface">').replace('</div></div>', '</div></div></div>'), expected: [] },
  { name: 'moved item that cuts its own moved text', html: timeline('touch-action:none', 'transform:translateX(20px)', 'width:50px;overflow:hidden').replace('Release review', '<span style="display:inline-block;transform:translateX(0)">Release review</span>'), expected: ['failed'] },
  { name: 'surface that the browser pans', html: timeline('', 'transform:translateX(150px)'), expected: ['failed'] },
  { name: 'surface that a user drags up and down only', html: timeline('touch-action:pan-x', 'transform:translateX(150px)'), expected: ['failed'] },
  { name: 'content that no script moves', html: timeline('touch-action:none', '', 'left:150px'), expected: ['failed'] },
  { name: 'narrow item inside the surface', html: timeline('touch-action:none', 'transform:translateX(20px)', 'width:50px;overflow:hidden'), expected: ['failed'] },
]));
