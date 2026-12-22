import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { checkPage, defaultPolicy } from '../src/index.js';
import { showCase } from './audit-cases.js';
import { renderedNumericCases, renderedNumericFixture } from './fixtures/rendered-numeric-alignment.js';

test('numeric alignment measures rendered shadow text and its block alignment', async () => {
  const browser = await chromium.launch();
  const receipts: unknown[] = [];
  try {
    for (const viewport of defaultPolicy.viewports) for (const colorScheme of defaultPolicy.colorSchemes) {
      const context = await browser.newContext({ viewport, colorScheme });
      try {
        const page = await context.newPage();
        for (const entry of renderedNumericCases) {
          await showCase(page, renderedNumericFixture(entry));
          await page.evaluate(() => document.fonts.ready);
          const geometry = await page.locator('#quantity').evaluate(cell => {
            const host = cell.querySelector('stock-value');
            const root = host?.shadowRoot;
            const digits = root?.querySelector('stock-part')?.shadowRoot?.querySelector('#digits') ?? root?.querySelector('#digits') ?? (root ? host! : cell.querySelector('#digits')!);
            const slot = digits.querySelector('slot');
            const range = document.createRange();
            if (slot) range.selectNodeContents(host!); else range.selectNodeContents(digits.shadowRoot ?? digits);
            return { gap: cell.querySelector('#content-edge')!.getBoundingClientRect().right - range.getBoundingClientRect().right, align: getComputedStyle(digits).textAlign };
          });
          if (!entry.hidden && !entry.compact) assert.equal(Math.abs(geometry.gap) > 1 ? geometry.gap < 0 ? 'after' : 'before' : '', entry.expected, `${entry.name}: browser oracle`);
          if (entry.compact) {
            assert.equal(geometry.align, entry.align);
            assert.ok(Math.abs(geometry.gap) <= 1, `${entry.name}: digits fill the content width`);
          }
          const report = await checkPage(page);
          receipts.push({ name: entry.name, viewport, colorScheme, geometry, report });
          const findings = report.findings.filter(f => f.rule === 'numeric-alignment');
          assert.equal(findings.length, entry.expected ? 1 : 0, entry.name);
          if (entry.expected) {
            assert.equal(findings[0].status ?? 'failed', 'failed');
            assert.equal(await page.locator(findings[0].selector).getAttribute('id'), 'quantity');
            if (entry.expected === 'left') assert.equal(findings[0].actual, 'left');
            else assert.equal(findings[0].actual, `digits end ${Number(Math.abs(geometry.gap).toFixed(2))}px ${entry.expected} the right content edge`);
          }
        }
      } finally { await context.close(); }
    }
  } finally {
    await mkdir('test-results/rendered-numeric-alignment', { recursive: true });
    await writeFile('test-results/rendered-numeric-alignment/regression.json', JSON.stringify(receipts, null, 2));
    await browser.close();
  }
});
