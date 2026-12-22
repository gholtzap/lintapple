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
  { name: 'clip rectangle with an area', html: text('clip:rect(0,1px,1px,0)'), expected: ['failed'] },
  { name: 'inset with an area', html: text('clip-path:inset(40%)'), expected: ['failed'] },
  { name: 'automatic clip edges', html: text('clip:rect(auto,auto,auto,auto)'), expected: ['failed'] },
]));

const link = (css: string, attributes = 'href="#main"') => html(`.skip{${css}}`, `<a class="skip" ${attributes}>Skip to content</a><main id="main">Orders</main>`);
test('viewport-bounds skips a skip link that waits outside the viewport', () => auditCases('skip-link', 'viewport-bounds', [
  { name: 'left of the page', html: link('position:absolute;left:-9999px'), expected: [] },
  { name: 'above and left of the page', html: link('position:fixed;top:-60px;left:-60px'), expected: [] },
  { name: 'inside a positioned list', html: html('.skips{position:absolute;left:-9999px}', '<div class="skips"><a href="#main">Skip to content</a></div><main id="main">Orders</main>'), expected: ['failed'] },
  { name: 'partly outside', html: link('position:absolute;left:-20px'), expected: ['failed'] },
  { name: 'link to another page', html: link('position:absolute;left:-9999px', 'href="/orders"'), expected: ['failed'] },
  { name: 'empty fragment', html: link('position:absolute;left:-9999px', 'href="#"'), expected: ['failed'] },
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
