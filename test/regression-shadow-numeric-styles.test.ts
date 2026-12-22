import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { mkdir, writeFile } from 'node:fs/promises';
import { checkPage, defaultPolicy } from '../src/index.js';
import { digitFonts, showCase } from './audit-cases.js';
import { numberCases, numberFixture } from './fixtures/shadow-numeric-styles.js';

test('live numbers use the digit styles rendered inside open shadow roots', async () => {
  const browser = await chromium.launch();
  const receipts: unknown[] = [];
  try {
    for (const viewport of defaultPolicy.viewports) for (const colorScheme of defaultPolicy.colorSchemes) {
      const context = await browser.newContext({ viewport, colorScheme, deviceScaleFactor: 1 });
      try {
        const page = await context.newPage();
        for (const entry of numberCases) {
          await showCase(page, numberFixture(entry));
          // The existing embedded font makes proportional and tabular features deterministic on CI.
          await page.addStyleTag({ content: `${digitFonts}#total{font-family:"Proportional Digits"}` });
          await page.evaluate(() => document.fonts.ready);
          const widths: number[] = [];
          for (const state of ['initial', 'next project']) {
            if (state === 'next project') await page.locator('#next').click();
            if (entry.tree !== 'generated') {
              const width = await page.locator('#value').evaluate(el => {
                const range = document.createRange();
                range.selectNodeContents(el);
                return range.getBoundingClientRect().width;
              });
              widths.push(width);
            }
            const report = await checkPage(page);
            receipts.push({ name: entry.name, viewport, colorScheme, state, report });
            assert.deepEqual(report.findings.filter(f => f.rule === 'tabular-numbers').map(f => f.status ?? 'failed'), entry.variant === 'proportional-nums' ? ['failed'] : [], `${entry.name}: ${state}`);
          }
          if (widths.length) assert.equal(Math.abs(widths[0] - widths[1]) > 1, entry.variant === 'proportional-nums', `${entry.name}: independent text-range widths`);
        }
      } finally { await context.close(); }
    }
  } finally {
    await mkdir('test-results/shadow-numeric-styles', { recursive: true });
    await writeFile('test-results/shadow-numeric-styles/regression.json', JSON.stringify(receipts, null, 2));
    await browser.close();
  }
});
