import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { checkPage, defaultPolicy } from '../src/index.js';
import { digitFonts, showCase } from './audit-cases.js';
import { rawDigitCases, rawDigitFixture } from './fixtures/shadow-raw-digits.js';

test('tabular digits use direct shadow-root text styles without changing light-DOM ownership', async () => {
  const browser = await chromium.launch();
  const receipts: unknown[] = [];
  try {
    for (const viewport of defaultPolicy.viewports) for (const colorScheme of defaultPolicy.colorSchemes) {
      const context = await browser.newContext({ viewport, colorScheme });
      try {
        const page = await context.newPage();
        for (const entry of rawDigitCases) {
          await showCase(page, rawDigitFixture(entry));
          // The existing test font makes numeric features deterministic on every supported runner.
          await page.addStyleTag({ content: `${digitFonts}#total{font-family:"Proportional Digits"}` });
          await page.evaluate(() => document.fonts.ready);
          const widths = await page.locator('#value').evaluate(host => {
            const root = host.shadowRoot;
            const inner = root?.querySelector('#inner');
            const owner = inner?.shadowRoot ?? root?.querySelector('#digits') ?? root ?? host;
            const text = [...owner.childNodes].find(node => node.nodeType === Node.TEXT_NODE);
            if (!text?.textContent) return [];
            return [...text.textContent].map((_, index) => {
              const range = document.createRange();
              range.setStart(text, index); range.setEnd(text, index + 1);
              return range.getBoundingClientRect().width;
            });
          });
          if (!entry.hidden && !entry.empty && !['mixed', 'slotted', 'raw-slot', 'generated'].includes(entry.tree))
            assert.equal(Math.max(...widths) - Math.min(...widths) > 0.1, entry.expected, `${entry.name}: visible digit ranges`);
          const report = await checkPage(page);
          receipts.push({ name: entry.name, viewport, colorScheme, widths, report });
          const findings = report.findings.filter(f => f.rule === 'tabular-numbers');
          assert.equal(findings.length, entry.expected ? 1 : 0, entry.name);
          if (entry.expected) {
            assert.equal(findings[0].status ?? 'failed', 'failed');
            assert.equal(await page.locator(findings[0].selector).getAttribute('id'), 'total');
          }
        }
      } finally { await context.close(); }
    }
  } finally {
    await mkdir('test-results/shadow-raw-digits', { recursive: true });
    await writeFile('test-results/shadow-raw-digits/regression.json', JSON.stringify(receipts, null, 2));
    await browser.close();
  }
});
