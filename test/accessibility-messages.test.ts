import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { checkPage } from '../src/index.js';
import { html } from './audit-cases.js';

test('accessibility results state what is wrong and how to fix it', async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.setContent(html('', `<button id="icon"><svg width="16" height="16"></svg></button>
      <button id="mismatch" aria-label="Buy now">Add to cart</button>
      <select id="select"><option>One</option></select>
      <div aria-hidden="true"><button>Hidden</button></div>
      <ul role="menu"><li>One</li></ul>
      <button id="state" aria-pressed="maybe">Mute</button>`));
    const findings = (await checkPage(page)).findings.filter(item => item.helpUrl);
    const messages: Record<string, string> = Object.fromEntries(findings.map(item => [item.sourceRule, item.message]));
    assert.equal(messages['button-name'], 'Expected an accessible name. Found no accessible name.');
    assert.equal(messages['label-content-name-mismatch'], 'Expected an accessible name that contains the visible text. Found "Add to cart" with the name "Buy now".');
    assert.equal(messages['select-name'], 'Expected a programmatic form label. Found no programmatic form label.');
    assert.equal(messages['aria-hidden-focus'], 'Expected no focusable elements inside aria-hidden content. Found a focusable element inside aria-hidden content.');
    assert.equal(messages['aria-required-children'], 'Expected only child roles that the parent role allows. Found Element has children which are not allowed: li.');
    assert.match(messages['aria-valid-attr-value'], /aria-pressed="maybe"/);
    for (const item of findings) {
      assert.doesNotMatch(item.message, /\n|Fix (?:any|all) of the following/);
      assert.ok(item.fix.endsWith(`See ${item.helpUrl}`));
    }
  } finally { await browser.close(); }
});
