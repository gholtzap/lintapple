import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { checkPage } from '../src/index.js';
import { html } from './audit-cases.js';
import type { PageReport } from '../src/types.js';

const longName = 'partners-enterprise-warehouse-operations.example.test';
const fixture = (css = '', content = `<span class="label">${longName}</span>`) => html(`
html{font:13px/20px "SF Pro Text",-apple-system,system-ui,sans-serif}
.control{position:relative;display:flex;align-items:center;box-sizing:border-box;width:240px;height:44px;border:1px solid #888;padding:0 12px;font:inherit;text-align:left;color:#222;background:white}
.label{display:block;min-width:0;width:100%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
${css}`, `<button class="control" type="button">${content}</button>`);

test('automatic content insets report clipped labels as unmeasured and still detect bad visible spacing', async () => {
  const browser = await chromium.launch();
  const reports: { name: string; width: number; colorScheme: string; report: PageReport }[] = [];
  try {
    for (const width of [320, 390, 1440]) for (const colorScheme of ['dark', 'light'] as const) {
      const page = await browser.newPage({ viewport: { width, height: 844 }, colorScheme });
      for (const entry of [
        { name: 'padded ellipsis label', html: fixture(), insets: 0, clipped: true },
        { name: 'overflow clip label', html: fixture('.label{overflow:clip}'), insets: 0, clipped: true },
        { name: 'ancestor clips label', html: fixture('', `<span class="label"><span>${longName}</span></span>`), insets: 0, clipped: true },
        { name: 'clipped label beside badly spaced count', html: fixture('.count{position:absolute;right:2px;top:12px}', `<span class="label">${longName}</span><span class="count">3</span>`), insets: 1, clipped: true },
        { name: 'fitting hidden-overflow label with bad left padding', html: fixture('.control{padding-left:2px}', '<span class="label">Save</span>'), insets: 1, clipped: false },
        { name: 'fitting hidden-overflow label', html: fixture('', '<span class="label">Save</span>'), insets: 0, clipped: false },
        { name: 'unclipped long label outside control', html: fixture('.label{overflow:visible}'), insets: 1, clipped: false },
        { name: 'vertical clipping needs review', html: fixture('.label{height:8px}', '<span class="label">Save</span>'), insets: 0, clipped: true },
        { name: 'clip margin leaves text visible', html: fixture('.label{width:40px;overflow:clip;overflow-clip-margin:80px}', '<span class="label">Save project</span>'), insets: 0, clipped: false },
        { name: 'absolute label escapes intermediate overflow', html: fixture('.wrapper{width:30px;overflow:hidden}.escaped{position:absolute;right:2px;top:12px;white-space:nowrap}', '<span class="wrapper"><span class="escaped">Save project</span></span>'), insets: 1, clipped: false },
      ]) {
        await page.setContent(entry.html);
        const report = await checkPage(page, { fontSizes: [12, 13, 14, 16, 18, 24], typeRules: [] });
        reports.push({ name: entry.name, width, colorScheme, report });
        assert.equal(report.findings.filter(f => f.rule === 'content-inset').length, entry.insets, `${entry.name}: ${width}/${colorScheme}`);
        assert.equal(report.controlContentCoverage.unmeasured.some(item => item.reason === 'Clipped control content needs visual review.'), entry.clipped, `${entry.name}: clipping coverage`);
        assert.equal(report.findings.some(f => f.rule === 'content-clipping'), entry.clipped, `${entry.name}: clipping detection remains active`);
      }
      await page.close();
    }
  } finally {
    await mkdir('test-results', { recursive: true });
    await writeFile('test-results/clipped-control-content.json', JSON.stringify(reports, null, 2));
    await browser.close();
  }
});
