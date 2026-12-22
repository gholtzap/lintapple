import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { checkPage, defaultPolicy } from '../src/index.js';
import { showCase } from './audit-cases.js';
import { summaryCases, summaryFixture } from './fixtures/shadow-summary.js';

test('closed details keep rendered shadow content in the first summary visible to checks', async () => {
  const browser = await chromium.launch();
  const receipts: unknown[] = [];
  try {
    for (const viewport of defaultPolicy.viewports) for (const colorScheme of defaultPolicy.colorSchemes) {
      const context = await browser.newContext({ viewport, colorScheme });
      try {
        const page = await context.newPage();
        for (const entry of summaryCases) {
          await showCase(page, summaryFixture(entry));
          for (const [index, state] of ['closed', 'open', 'reclosed'].entries()) {
            if (index === 1) { await page.keyboard.press('Tab'); await page.keyboard.press('Enter'); }
            if (index === 2) await page.keyboard.press('Space');
            const open = await page.locator('#panel').evaluate(el => (el as HTMLDetailsElement).open);
            assert.equal(open, index === 1, `${entry.name}: ${state}`);
            if (index) assert.equal(await page.locator('#toggle').evaluate(el => document.activeElement === el), true);
            const hit = await page.locator('#value').evaluate(span => {
              const range = document.createRange();
              range.selectNodeContents(span);
              const rect = range.getBoundingClientRect();
              const root = span.getRootNode() as Document | ShadowRoot;
              return root.elementFromPoint((rect.left + rect.right) / 2, (rect.top + rect.bottom) / 2) === span;
            });
            assert.equal(hit, entry.area === 'summary' || open, `${entry.name}: independent hit test in ${state}`);
            const report = await checkPage(page);
            receipts.push({ name: entry.name, viewport, colorScheme, state, open, hit, report });
            const findings = report.findings.filter(f => f.rule === 'font-family');
            assert.equal(findings.length, entry.expected[index], `${entry.name}: ${state}`);
            for (const finding of findings) {
              assert.equal(finding.actual, 'Georgia');
              assert.equal(finding.status ?? 'failed', 'failed');
              assert.equal(await page.locator(finding.selector).count(), 1);
            }
          }
        }
      } finally { await context.close(); }
    }
  } finally {
    await mkdir('test-results/shadow-summary', { recursive: true });
    await writeFile('test-results/shadow-summary/regression.json', JSON.stringify(receipts, null, 2));
    await browser.close();
  }
});
