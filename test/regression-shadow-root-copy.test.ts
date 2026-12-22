import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { checkPage, defaultPolicy } from '../src/index.js';
import { showCase } from './audit-cases.js';
import { shadowCopyCases, shadowCopyFixture } from './fixtures/shadow-root-copy.js';

test('copy checks read open shadow-root content and report each phrase once', async () => {
  const browser = await chromium.launch();
  const receipts: unknown[] = [];
  try {
    for (const viewport of defaultPolicy.viewports) for (const colorScheme of defaultPolicy.colorSchemes) {
      const context = await browser.newContext({ viewport, colorScheme });
      try {
        const page = await context.newPage();
        for (const entry of shadowCopyCases) {
          await showCase(page, shadowCopyFixture(entry));
          const report = await checkPage(page);
          receipts.push({ name: entry.name, viewport, colorScheme, report });
          const findings = report.findings.filter(f => f.rule === 'copy');
          assert.equal(findings.length, entry.expected, entry.name);
          for (const finding of findings) {
            assert.equal(finding.actual, 'unlock your potential');
            assert.equal(finding.status ?? 'failed', 'failed');
            assert.equal(await page.locator(finding.selector).count(), 1);
          }
        }
      } finally { await context.close(); }
    }
  } finally {
    await mkdir('test-results/shadow-root-copy', { recursive: true });
    await writeFile('test-results/shadow-root-copy/regression.json', JSON.stringify(receipts, null, 2));
    await browser.close();
  }
});
