import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { checkPage, defaultPolicy } from '../src/index.js';
import { showCase } from './audit-cases.js';
import { overhangCases, overhangFixture } from './fixtures/numeric-overhang.js';

test('numeric alignment detects digits on either side of the right content edge', async () => {
  const browser = await chromium.launch();
  const receipts: unknown[] = [];
  try {
    for (const viewport of defaultPolicy.viewports) for (const colorScheme of defaultPolicy.colorSchemes) {
      const context = await browser.newContext({ viewport, colorScheme });
      try {
        const page = await context.newPage();
        for (const entry of overhangCases) {
          await showCase(page, overhangFixture(entry));
          await page.evaluate(() => document.fonts.ready);
          // A block laid out by the browser spans the content box, independently of checker geometry.
          const gaps = await page.locator('#tasks').evaluate(cell => {
            const right = cell.querySelector('#content-edge')!.getBoundingClientRect().right;
            return [...cell.querySelectorAll('.digits')].map(span => {
              const range = document.createRange();
              range.selectNodeContents(span);
              return right - range.getBoundingClientRect().right;
            });
          });
          const gap = gaps.reduce((largest, value) => Math.abs(value) > Math.abs(largest) ? value : largest, 0);
          assert.equal(Math.abs(gap) > 1 ? gap < 0 ? 'after' : 'before' : '', entry.expected, `${entry.name}: browser oracle`);
          const report = await checkPage(page);
          receipts.push({ name: entry.name, viewport, colorScheme, gaps, report });
          const findings = report.findings.filter(f => f.rule === 'numeric-alignment');
          assert.equal(findings.length, entry.expected ? 1 : 0, entry.name);
          if (entry.expected) {
            assert.equal(findings[0].status ?? 'failed', 'failed');
            assert.equal(findings[0].actual, `digits end ${Number(Math.abs(gap).toFixed(2))}px ${entry.expected} the right content edge`, entry.name);
          }
        }
      } finally { await context.close(); }
    }
  } finally {
    await mkdir('test-results/numeric-overhang', { recursive: true });
    await writeFile('test-results/numeric-overhang/regression.json', JSON.stringify(receipts, null, 2));
    await browser.close();
  }
});
