import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { checkPage } from '../src/index.js';
import { html } from './audit-cases.js';

test('font checks use painted text and keep accessible labels', async () => {
  const browser = await chromium.launch();
  try {
    for (const width of [390, 1440]) for (const colorScheme of ['light', 'dark'] as const) {
      const page = await browser.newPage({ viewport: { width, height: 900 }, colorScheme });
      try {
        await page.setContent(html(`
          .sr {position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0);font:17px serif}
          #skip:focus {clip:auto;width:auto;height:auto}
          input {font:17px serif;width:64px;height:48px}
        `, `<button aria-label="Save"><span class="sr">Save</span></button>
          <div class="sr"><span style="font:17px serif">Saved</span></div>
          <a id="skip" class="sr" href="#content">Skip to content</a>
          <input type="image" alt="Upload" src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='48' height='48'%3E%3Crect width='48' height='48'/%3E%3C/svg%3E">
          <p id="content">Project ready</p>`));
        const fonts = async () => (await checkPage(page)).findings.filter(f => f.rule === 'font-size' || f.rule === 'font-family');
        assert.deepEqual(await fonts(), []);
        assert.match(await page.locator('input').ariaSnapshot(), /Upload/);
        await page.locator('#skip').focus();
        assert.deepEqual((await fonts()).map(f => f.rule).sort(), ['font-family', 'font-size']);
        await page.locator('#skip').blur();
        await page.locator('input').evaluate(el => el.setAttribute('src', 'data:image/png,broken'));
        assert.deepEqual((await fonts()).map(f => f.rule).sort(), ['font-family', 'font-size']);
      } finally { await page.close(); }
    }
  } finally { await browser.close(); }
});

test('a pending image button does not block the page audit', async () => {
  const browser = await chromium.launch({ channel: process.env.LINTAPPLE_BROWSER_CHANNEL || undefined });
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="48"><rect width="64" height="48" fill="blue"/></svg>';
  let releaseImage: () => void = () => {};
  const heldImage = new Promise<void>(resolve => { releaseImage = resolve; });
  let watchdog: ReturnType<typeof setTimeout> | undefined;
  try {
    const page = await browser.newPage();
    const origin = 'https://image-fixture.test';
    await page.route(`${origin}/**`, async route => {
      const path = new URL(route.request().url()).pathname;
      if (path === '/') {
        return route.fulfill({ contentType: 'text/html', body: html(
          'input{font:17px serif;width:64px;height:48px} p{font-size:17px}',
          '<main><input id=ready type=image src=/ready.svg alt=Upload><input id=broken type=image src=/broken.svg alt=Upload><p id=caption>Upload a file</p></main>',
        ) });
      }
      if (path === '/pending.svg') await heldImage;
      return route.fulfill({ contentType: 'image/svg+xml', body: path === '/broken.svg' ? 'invalid' : svg });
    });
    await page.goto(origin);
    const requested = page.waitForRequest(`${origin}/pending.svg`);
    await page.locator('main').evaluate(main => {
      const input = document.createElement('input');
      input.id = 'pending';
      input.type = 'image';
      input.alt = 'Upload';
      input.addEventListener('load', () => { input.dataset.loaded = 'yes'; }, { once: true });
      input.src = '/pending.svg';
      main.append(input);
    });
    await requested;
    const check = (scope?: string[]) => checkPage(page, {}, { identityAttribute: 'data-ui-key', ...(scope ? { scope } : {}) });
    const report = await Promise.race([
      check(),
      new Promise<never>((_, reject: (reason?: unknown) => void) => { watchdog = setTimeout(() => reject(new Error('Page audit is still waiting for the image')), 5000); }),
    ]);
    clearTimeout(watchdog);
    const typography = (report: Awaited<ReturnType<typeof check>>, id: string) => report.findings
      .filter(item => item.elementKey === `[id=${id}]` && ['font-size', 'font-family'].includes(item.rule))
      .map(item => [item.rule, item.status ?? 'failed']).sort();
    assert.deepEqual(typography(report, 'ready'), []);
    assert.deepEqual(typography(report, 'caption'), [['font-size', 'failed']]);
    assert.deepEqual(typography(report, 'broken'), [['font-family', 'failed'], ['font-size', 'failed']]);
    assert.deepEqual(typography(report, 'pending'), [['font-family', 'unresolved'], ['font-size', 'unresolved']]);
    const scoped = await check(['#caption']);
    assert.deepEqual(typography(scoped, 'caption'), [['font-size', 'failed']]);
    assert.deepEqual(typography(scoped, 'pending'), []);

    releaseImage();
    await page.locator('#pending[data-loaded=yes]').waitFor({ state: 'attached' });
    assert.deepEqual(typography(await check(), 'pending'), []);
  } finally {
    clearTimeout(watchdog);
    releaseImage();
    await browser.close();
  }
});
