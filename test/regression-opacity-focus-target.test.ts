import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { checkInteractions } from '../src/index.js';
import { html } from './audit-cases.js';

const css = '.toggle{position:relative;display:inline-block;width:48px;height:24px}.toggle input{position:absolute;inset:0;margin:0;width:100%;height:100%;opacity:0;z-index:1}.track{position:absolute;inset:0;background:#ccc}.toggle input:focus-visible+.track{box-shadow:0 0 0 3px #1565c0}#cover{position:absolute;inset:0;background:#000;z-index:2}';
const toggle = (cover: string) => `<label class="toggle"><input id="subject" type="checkbox" role="switch" aria-label="Wi-Fi"><span class="track"></span>${cover}</label>`;

test('a transparent focused control on top of its custom track is not covered', async () => {
  const browser = await chromium.launch();
  await mkdir('test-results', { recursive: true });
  try {
    for (const width of [390, 1440]) for (const [name, cover, expected] of [['input on top', '', 'passed'], ['opaque cover on top', '<span id="cover"></span>', 'failed']] as const) {
      const page = await browser.newPage({ viewport: { width, height: 900 } });
      try {
        await page.setContent(html(css, toggle(cover)));
        const report = await checkInteractions(page, { focus: [{ selector: '#subject' }], timeout: 150 });
        const check = report.checks.find(c => c.rule === 'focus-obscured');
        await writeFile(`test-results/regression-opacity-focus-target-${name.replaceAll(' ', '-')}-${width}.json`, JSON.stringify(report, null, 2));
        assert.equal(check?.status, expected, `${name}, ${width}px: ${JSON.stringify(check)}`);
      } finally { await page.close(); }
    }
  } finally { await browser.close(); }
});
