import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { checkInteractions } from '../src/index.js';
import { html } from './audit-cases.js';

const base = '#subject{outline:none;border:0;background:#eee;color:#111;padding:8px 12px}';
const ring = '#subject:focus-visible{outline:3px solid #1565c0;outline-offset:2px}';
const shadow = '#subject:focus-visible{box-shadow:0 0 0 3px #1565c0}';
const button = '<button id="subject">Continue</button>';
const clipped = (css: string) => html(`.clip{overflow:hidden;display:inline-block}#subject{display:block}${base}${css}`, `<div class="clip">${button}</div>`);
const cases: [string, string, 'passed' | 'unresolved'][] = [
  ['border color on a zero-width border', html(`${base}#subject:focus-visible{border-color:#1565c0}`, button), 'unresolved'],
  ['border color on a style-none border', html(`${base}#subject{border:2px none #eee}#subject:focus-visible{border-color:#1565c0}`, button), 'unresolved'],
  ['border color on a painted border', html(`${base}#subject{border:2px solid #eee}#subject:focus-visible{border-color:#1565c0}`, button), 'passed'],
  ['text color on a button without text', html(`${base}#subject{width:44px;height:44px}#subject:focus-visible{color:#1565c0}`, '<button id="subject" aria-label="Continue"></button>'), 'unresolved'],
  ['text color on a button with text', html(`${base}#subject:focus-visible{color:#1565c0}`, button), 'passed'],
  ['background color between transparent values', html(`${base}#subject{background:transparent;border:1px solid #111}#subject:focus-visible{background:rgba(0,0,255,0)}`, button), 'unresolved'],
  ['outline fully clipped by an ancestor', clipped(ring), 'unresolved'],
  ['shadow fully clipped by an ancestor', clipped(shadow), 'unresolved'],
  ['shadow fully clipped at fractional sizes', clipped(`#subject{width:85.6px;height:36.6px}${shadow}`), 'unresolved'],
  ['shadow clipped by a scroll container with borders', html(`.clip{overflow:auto;display:inline-block;border:3px solid #111}#subject{display:block;width:85.6px}${base}${shadow}`, `<div class="clip">${button}</div>`), 'unresolved'],
  ['outline partly clipped by an ancestor', html(`.clip{overflow:hidden;display:inline-block;padding:0 0 0 8px}#subject{display:block}${base}${ring}`, `<div class="clip">${button}</div>`), 'passed'],
  ['outline without a clipping ancestor', html(`${base}${ring}`, button), 'passed'],
];

test('focus indicators must paint visible pixels', async () => {
  const browser = await chromium.launch();
  await mkdir('test-results', { recursive: true });
  const results: unknown[] = [];
  try {
    for (const width of [390, 1440]) {
      const page = await browser.newPage({ viewport: { width, height: 900 } });
      for (const [name, content, expected] of cases) {
        await page.goto('about:blank');
        await page.setContent(content);
        const report = await checkInteractions(page, { focus: [{ selector: '#subject' }], timeout: 150 });
        const check = report.checks.find(c => c.rule === 'focus-visible');
        results.push({ name, width, check });
        assert.equal(check?.status, expected, `${name}, ${width}px`);
      }
      await page.close();
    }
  } finally {
    await writeFile('test-results/regression-unpainted-focus.json', JSON.stringify(results, null, 2));
    await browser.close();
  }
});
