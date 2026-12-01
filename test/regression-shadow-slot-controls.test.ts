import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { checkPage } from '../src/index.js';
import { html } from './audit-cases.js';

test('page audits continue when a visible shadow slot has no accessibility tree node', async () => {
  const browser = await chromium.launch({ channel: process.env.LINTAPPLE_BROWSER_CHANNEL || undefined });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 600 } });
    await page.setContent(html('button,[role]{display:block;width:24px;height:24px}', `
      <note-message id="message"><span id="assigned">Recent files</span></note-message>
      <button id="native">A</button>
      <div id="custom" role="unknown button" tabindex="0">B</div>
    `));
    await page.locator('#message').evaluate(host => {
      host.attachShadow({ mode: 'open' }).innerHTML = '<slot id="message-slot" style="display:block">Unlock your potential</slot>';
    });

    const check = () => checkPage(page, { minControlSize: 32 }, { identityAttribute: 'data-ui-key' });
    const assigned = await check();
    assert.equal(assigned.findings.some(item => item.rule === 'copy'), false);

    await page.locator('#assigned').evaluate(node => node.remove());
    const fallback = await check();
    assert.ok(fallback.findings.some(item => item.rule === 'copy' && item.elementKey === '[id=message] >> [id=message-slot]'));
    for (const report of [assigned, fallback]) {
      const controls = report.findings.filter(item => item.rule === 'control-size').map(item => item.elementKey);
      assert.deepEqual(controls, ['[id=native]', '[id=custom]']);
    }
  } finally { await browser.close(); }
});
