import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { checkPage, defaultPolicy } from '../src/index.js';
import { showCase } from './audit-cases.js';
import { shadowPseudoCases, shadowPseudoFixture } from './fixtures/shadow-text-pseudos.js';

test('first-line and first-letter fonts include rendered shadow text', async () => {
  const browser = await chromium.launch();
  const receipts: unknown[] = [];
  try {
    for (const viewport of defaultPolicy.viewports) for (const colorScheme of defaultPolicy.colorSchemes) {
      const context = await browser.newContext({ viewport, colorScheme });
      try {
        const page = await context.newPage();
        for (const entry of shadowPseudoCases) {
          await showCase(page, shadowPseudoFixture(entry));
          await page.evaluate(() => document.fonts.ready);
          const report = await checkPage(page);
          receipts.push({ name: entry.name, viewport, colorScheme, report });
          const findings = report.findings.filter(f => ['font-family', 'font-size'].includes(f.rule));
          assert.deepEqual(findings.map(f => f.rule), entry.expected, entry.name);
          for (const finding of findings) {
            assert.equal(finding.status ?? 'failed', 'failed');
            assert.equal(finding.actual, finding.rule === 'font-family' ? 'Georgia' : '17px');
            const pseudo = `::${entry.pseudo ?? 'first-line'}`;
            assert.ok(finding.selector.endsWith(pseudo));
            assert.equal(await page.locator(finding.selector.slice(0, -pseudo.length)).count(), 1);
          }
        }
      } finally { await context.close(); }
    }
  } finally {
    await mkdir('test-results/shadow-first-line', { recursive: true });
    await writeFile('test-results/shadow-first-line/regression.json', JSON.stringify(receipts, null, 2));
    await browser.close();
  }
});
