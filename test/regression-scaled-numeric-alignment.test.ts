import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { mkdir, writeFile } from 'node:fs/promises';
import { checkPage, defaultPolicy } from '../src/index.js';
import { showCase } from './audit-cases.js';
import { alignmentCases, alignmentFixture } from './fixtures/scaled-numeric-alignment.js';

test('numeric alignment compares digit positions with the rendered content edge', async () => {
  const browser = await chromium.launch();
  const receipts: unknown[] = [];
  try {
    for (const viewport of defaultPolicy.viewports) for (const colorScheme of defaultPolicy.colorSchemes) {
      const context = await browser.newContext({ viewport, colorScheme, deviceScaleFactor: 1 });
      try {
        const page = await context.newPage();
        for (const entry of alignmentCases) {
          await showCase(page, alignmentFixture(entry));
          await page.evaluate(() => document.fonts.ready);
          // The browser lays out a zero-height block across the content box; its right edge is the oracle.
          const geometry = await page.locator('#tasks').evaluate(cell => {
            const rect = cell.getBoundingClientRect();
            const range = document.createRange();
            range.selectNodeContents(cell.querySelector('#value')!);
            const digits = range.getBoundingClientRect();
            const contentRight = cell.querySelector('#content-edge')!.getBoundingClientRect().right;
            const bounds = (box: DOMRect) => ({ left: box.left, top: box.top, right: box.right, bottom: box.bottom, width: box.width, height: box.height });
            return { cell: bounds(rect), digits: bounds(digits), contentRight, gap: contentRight - digits.right };
          });
          assert.equal(Math.abs(geometry.gap) > 1, entry.expected, `${entry.name}: independent browser geometry`);
          const report = await checkPage(page);
          receipts.push({ name: entry.name, viewport, colorScheme, geometry, report });
          assert.deepEqual(report.findings.filter(f => f.rule === 'numeric-alignment').map(f => f.status ?? 'failed'), entry.expected ? ['failed'] : [], entry.name);
        }
      } finally { await context.close(); }
    }
  } finally {
    await mkdir('test-results/scaled-numeric-alignment', { recursive: true });
    await writeFile('test-results/scaled-numeric-alignment/regression.json', JSON.stringify(receipts, null, 2));
    await browser.close();
  }
});
