import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { mkdir, writeFile } from 'node:fs/promises';
import { checkPage, defaultPolicy } from '../src/index.js';
import { showCase } from './audit-cases.js';
import { clipCases, positionedClipFixture } from './fixtures/positioned-clip-path.js';

test('positioned controls retain ancestor clip paths while escaping overflow clips', async () => {
  const browser = await chromium.launch();
  const receipts: unknown[] = [];
  try {
    for (const viewport of defaultPolicy.viewports) for (const colorScheme of defaultPolicy.colorSchemes) {
      const context = await browser.newContext({ viewport, colorScheme, deviceScaleFactor: 1 });
      try {
        const page = await context.newPage();
        for (const entry of clipCases) {
          await showCase(page, positionedClipFixture(entry));
          await page.evaluate(() => document.fonts.ready);
          // Browser hit testing is independent of the checker's clip geometry.
          const hitWidth = await page.locator('#save').evaluate(button => {
            const rect = button.getBoundingClientRect();
            let hits = 0;
            for (let x = rect.left + 0.5; x < rect.right; x++)
              if (document.elementFromPoint(x, rect.top + rect.height / 2) === button) hits++;
            return hits;
          });
          if (entry.hitWidth !== undefined) assert.equal(hitWidth, entry.hitWidth, `${entry.name}: browser hit width`);
          const report = await checkPage(page);
          receipts.push({ name: entry.name, viewport, colorScheme, hitWidth, report });
          assert.deepEqual(report.findings.filter(f => f.rule === 'control-size').map(f => f.status ?? 'failed'), entry.expected ? [entry.expected] : [], entry.name);
          if (entry.expected === null && entry.hitWidth === 128) {
            await page.locator('#save').click();
            assert.equal(await page.locator('#name').textContent(), 'Changes saved');
          }
        }
      } finally { await context.close(); }
    }
  } finally {
    await mkdir('test-results/positioned-clip-path', { recursive: true });
    await writeFile('test-results/positioned-clip-path/regression-receipt.json', JSON.stringify(receipts, null, 2));
    await browser.close();
  }
});

test('top-layer controls escape outer clip paths but retain their own layer clip', async () => {
  const browser = await chromium.launch();
  try {
    for (const viewport of defaultPolicy.viewports) for (const mode of ['dialog', 'popover']) for (const clipped of [false, true]) {
      const page = await browser.newPage({ viewport });
      try {
        await page.setContent(`<!doctype html><html lang="en"><title>Project settings</title><style>
html{background:white;color:#111;font:14px/20px system-ui}body{margin:24px}
#frame{width:128px;height:40px;clip-path:inset(0 120px 0 0)}
#layer{position:fixed;inset:auto;left:24px;top:24px;margin:0;padding:0;border:0;clip-path:${clipped ? 'inset(0 120px 0 0)' : 'none'}}
button{box-sizing:border-box;width:128px;height:40px;font:inherit}
</style><body><div id="frame">${mode === 'dialog' ? '<dialog id="layer" aria-label="Project settings">' : '<div id="layer" popover>'}<button id="save">Save changes</button>${mode === 'dialog' ? '</dialog>' : '</div>'}</div></body></html>`);
        await page.locator('#layer').evaluate((el, mode) => {
          if (mode === 'dialog') (el as HTMLDialogElement).showModal();
          else (el as HTMLElement).showPopover();
        }, mode);
        const hitWidth = await page.locator('#save').evaluate(button => {
          const rect = button.getBoundingClientRect();
          let hits = 0;
          for (let x = rect.left + 0.5; x < rect.right; x++)
            if (document.elementFromPoint(x, rect.top + rect.height / 2) === button) hits++;
          return hits;
        });
        assert.equal(hitWidth, clipped ? 8 : 128, `${mode}: browser hit width`);
        const report = await checkPage(page);
        assert.deepEqual(report.findings.filter(f => f.rule === 'control-size').map(f => f.actual), clipped ? ['8 × 40px'] : [], `${mode}: top layer`);
      } finally { await page.close(); }
    }
  } finally { await browser.close(); }
});

test('fixed controls cannot use ancestor scrolling to move through a clip path', async () => {
  const browser = await chromium.launch();
  try {
    for (const viewport of defaultPolicy.viewports) {
      const page = await browser.newPage({ viewport });
      try {
        await page.setContent(positionedClipFixture({ name: 'escaped-scroller', position: 'fixed', clip: 'inset(0 96px 0 0)', expected: 'failed' }));
        await page.addStyleTag({ content: '#frame{overflow:auto}#save{left:88px}' });
        await page.locator('#frame').evaluate(frame => {
          const spacer = document.createElement('div');
          spacer.style.width = '400px';
          spacer.style.height = '1px';
          frame.append(spacer);
        });
        for (const scrollLeft of [0, 200]) {
          await page.locator('#frame').evaluate((frame, left) => { frame.scrollLeft = left; }, scrollLeft);
          const hits = await page.locator('#save').evaluate(button => {
            const rect = button.getBoundingClientRect();
            return Array.from({ length: 128 }, (_, index) => document.elementFromPoint(rect.left + index + 0.5, rect.top + rect.height / 2) === button).filter(Boolean).length;
          });
          assert.equal(hits, 0, 'The fixed button does not move when its ancestor scrolls.');
          const report = await checkPage(page);
          assert.deepEqual(report.findings.filter(f => f.rule === 'control-size').map(f => f.actual), ['0 × 40px']);
          assert.equal(await page.locator('#frame').evaluate(frame => frame.scrollLeft), scrollLeft, 'The check preserves the scroll position.');
        }
      } finally { await page.close(); }
    }
  } finally { await browser.close(); }
});
