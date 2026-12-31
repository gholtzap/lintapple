import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { rules } from '../demo/rules.js';
import { createDemoServer } from '../demo/server.js';

test('native wheel and keyboard scrolling work and rule navigation resets the page', { timeout: 60000 }, async () => {
  const server = process.env.LINTAPPLE_ORIGIN ? null : createDemoServer();
  if (server) await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = process.env.LINTAPPLE_ORIGIN || `http://127.0.0.1:${(server!.address() as AddressInfo).port}`;
  const browser = await chromium.launch();
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  const wheel = async (deltaY: number) => {
    const ended = page.evaluate(() => new Promise<void>(resolve => addEventListener('scrollend', () => resolve(), { once: true })));
    await page.mouse.wheel(0, deltaY);
    await ended;
  };
  try {
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto(`${origin}/demo/`);
      await page.locator('body[data-ready="true"]').waitFor();
      for (const reducedMotion of ['no-preference', 'reduce', 'no-preference'] as const) {
        await page.emulateMedia({ reducedMotion });
        await page.evaluate(() => window.scrollTo(0, 0));
        await page.waitForFunction(() => scrollY === 0);
        const heading = (await page.getByRole('heading', { name: 'About', level: 1, exact: true }).boundingBox())!;
        assert.equal(await page.getByRole('heading', { name: 'About', level: 1, exact: true }).evaluate(el =>
          el.dispatchEvent(new WheelEvent('wheel', { deltaY: 600, bubbles: true, cancelable: true }))
        ), true, 'The page must leave wheel events to the browser.');
        await page.mouse.move(heading.x + 8, heading.y + 8);
        await wheel(600);
        await page.waitForFunction(() => scrollY > 0);
      }
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.keyboard.press('PageDown');
      await page.waitForFunction(() => scrollY > 0);
      // A key press during a scroll animation can stop the page between two positions.
      await page.evaluate(async () => {
        for (let last = -1, still = 0; still < 10; last = scrollY) {
          await new Promise(resolve => requestAnimationFrame(resolve));
          still = scrollY === last ? still + 1 : 0;
        }
      });
      await page.keyboard.press('PageUp');
      await page.waitForFunction(() => scrollY === 0);
      // Keep the detail page taller than the viewport for the scroll check.
      await page.setViewportSize({ width, height: 600 });
      await page.goto(`${origin}/demo/rule/content-overflow`);
      await page.getByRole('heading', { name: 'Contained text', level: 1, exact: true }).waitFor();
      await page.locator('body[data-ready="true"]').waitFor();
      await page.mouse.move(width - 16, 200);
      await wheel(300);
      await page.waitForFunction(() => scrollY > 0);
      await page.locator('.back-link').click();
      await page.getByRole('heading', { name: 'About', level: 1, exact: true }).waitFor();
      await page.waitForFunction(() => scrollY === 0);
      assert.deepEqual(await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(scrollY))))), 0);
      await page.setViewportSize({ width, height: 844 });
      const home = page.url();
      const readable = page.getByRole('heading', { name: 'Readable labels', exact: true }).getByRole('link');
      await readable.scrollIntoViewIfNeeded();
      const place = await page.evaluate(() => scrollY);
      assert(place > 0);
      await readable.click();
      await page.getByRole('heading', { name: 'Readable labels', level: 1, exact: true }).waitFor();
      await page.waitForFunction(() => scrollY === 0);
      await page.goBack();
      await page.getByRole('heading', { name: 'About', level: 1, exact: true }).waitFor();
      await page.waitForFunction(place => Math.abs(scrollY - place) <= 1, place);
      await page.evaluate(() => window.scrollTo(0, 0));
      for (const rule of rules) {
        await page.goto(new URL(`rule/${rule.id}`, home).href);
        await page.getByRole('heading', { name: rule.title, level: 1, exact: true }).waitFor();
        await page.locator('iframe').contentFrame().locator('body[data-ready="true"]').waitFor();
        await page.reload();
        await page.getByRole('heading', { name: rule.title, level: 1, exact: true }).waitFor();
        await page.locator('.back-link').click();
        await page.getByRole('heading', { name: 'About', level: 1, exact: true }).waitFor();
        await page.goBack();
        await page.getByRole('heading', { name: rule.title, level: 1, exact: true }).waitFor();
        await page.goForward();
        await page.getByRole('heading', { name: 'About', level: 1, exact: true }).waitFor();
        await page.goto(`${home}#/rule/${rule.id}`);
        await page.getByRole('heading', { name: rule.title, level: 1, exact: true }).waitFor();
        assert.equal(page.url(), new URL(`rule/${rule.id}`, home).href);
        await page.locator('.back-link').click();
      }
      assert.equal((await page.request.get(new URL('missing.js', home).href)).status(), 404);
      assert.equal((await page.request.get(new URL('rule/unknown/extra', home).href)).status(), 404);

    }
    await page.setViewportSize({ width: 1440, height: 500 });
    const sidebar = page.locator('.sidebar');
    const box = (await sidebar.boundingBox())!;
    await page.mouse.move(box.x + 16, box.y + 16);
    await page.mouse.wheel(0, 200);
    await page.waitForFunction(() => document.querySelector('.sidebar')!.scrollTop > 0);
    assert.equal(await page.evaluate(() => scrollY), 0, 'Sidebar scrolling must not move the page.');
    for (const name of ['lenis.mjs', 'lenis.css']) {
      const asset: import('playwright').APIResponse<unknown> = await page.request.get(`${origin}/demo/vendor/${name}`);
      assert.equal(asset.status(), 404);
    }
    assert.equal((await page.request.get(`${origin}/node_modules/lenis/package.json`)).status(), 404);
  } finally {
    await browser.close();
    if (server) await new Promise<void>((resolve, reject: (reason?: unknown) => void) => server.close(error => error ? reject(error) : resolve()));
  }
});

test('links keep the keyboard place and the theme tooltip names the next action', { timeout: 60000 }, async () => {
  const server = process.env.LINTAPPLE_ORIGIN ? null : createDemoServer();
  if (server) await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = process.env.LINTAPPLE_ORIGIN || `http://127.0.0.1:${(server!.address() as AddressInfo).port}`;
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  page.setDefaultTimeout(5000);
  const focused = () => page.evaluate(() => document.activeElement!.textContent!.trim());
  try {
    await page.goto(`${origin}/demo/`);
    await page.locator('body[data-ready="true"]').waitFor();
    const [first, second] = await page.locator('.sidebar .nav-group a').allInnerTexts();
    await page.locator('.sidebar').getByRole('link', { name: first, exact: true }).focus();
    await page.keyboard.press('Enter');
    await page.getByRole('heading', { name: first, level: 1, exact: true }).waitFor();
    assert.equal(await focused(), first, 'The menu link must keep focus.');
    assert.deepEqual(await page.locator('.sidebar [aria-current="page"]').allInnerTexts(), [first]);
    await page.keyboard.press('Tab');
    assert.equal(await focused(), second, 'Tab must continue to the next menu link.');

    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto(`${origin}/demo/`);
      const card = page.getByRole('heading', { name: second, level: 3, exact: true }).getByRole('link');
      await card.focus();
      await page.keyboard.press('Enter');
      await page.getByRole('heading', { name: second, level: 1, exact: true }).waitFor();
      assert.equal(await focused(), second, 'Focus must move to the heading of the opened page.');
      assert.equal(await page.evaluate(() => document.activeElement!.tagName), 'H1');
      assert.equal(await page.evaluate(() => scrollY), 0);
      await page.keyboard.press('Tab');
      assert.equal(await page.evaluate(() => !!document.activeElement!.closest('main')), true, 'Tab must continue in the page content.');

      const theme = page.locator('#theme-toggle');
      const tooltip = page.locator('#theme-tooltip');
      await theme.hover();
      for (let click = 0; click < 2; click++) {
        await theme.click();
        assert.equal(await tooltip.isVisible(), true);
        assert.equal(await tooltip.innerText(), await theme.getAttribute('aria-label'));
      }
      await page.keyboard.press('Escape');
      assert.equal(await tooltip.isVisible(), false);
      await page.mouse.move(0, 400);
    }
  } finally {
    await browser.close();
    if (server) await new Promise(resolve => server.close(resolve));
  }
});
