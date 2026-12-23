import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { checkPage, defaultPolicy } from '../src/index.js';
import { showCase } from './audit-cases.js';
import { rootFontCases, rootFontFixture } from './fixtures/shadow-root-fonts.js';

test('font policy checks direct rendered shadow text at its style owner', async () => {
  const browser = await chromium.launch();
  const receipts: unknown[] = [];
  try {
    for (const viewport of defaultPolicy.viewports) for (const colorScheme of defaultPolicy.colorSchemes) {
      const context = await browser.newContext({ viewport, colorScheme });
      try {
        const page = await context.newPage();
        for (const entry of rootFontCases) {
          await showCase(page, rootFontFixture(entry));
          await page.evaluate(() => document.fonts.ready);
          const report = await checkPage(page);
          receipts.push({ name: entry.name, viewport, colorScheme, report });
          const findings = report.findings.filter(f => ['font-family', 'font-size'].includes(f.rule));
          assert.deepEqual(findings.map(f => f.rule), entry.expected, entry.name);
          for (const finding of findings) {
            assert.equal(finding.status ?? 'failed', 'failed');
            assert.equal(finding.actual, finding.rule === 'font-family' ? 'Georgia' : '17px');
            assert.equal(await page.locator(finding.selector).count(), 1);
          }
        }
      } finally { await context.close(); }
    }
  } finally {
    await mkdir('test-results/shadow-root-fonts', { recursive: true });
    await writeFile('test-results/shadow-root-fonts/regression.json', JSON.stringify(receipts, null, 2));
    await browser.close();
  }
});
