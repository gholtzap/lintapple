import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { checkPage, checkUrl } from '../src/index.js';

const directory = resolve('test-results/shadow-tooltips');
const shell = (body: string) => `<!doctype html><html lang="en"><title>Shadow tooltips</title><style>html{background:white;color:#111;font:16px system-ui}body{margin:16px}button{font:inherit;padding:8px;min-width:32px;min-height:32px}</style><body>${body}</body></html>`;
const icon = '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M2 2h12v12H2z" fill="currentColor"/></svg>';
// The tooltip never opens, so a driven check reports it.
const trigger = `<style>button{font:16px system-ui;padding:8px;min-width:32px;min-height:32px}[role=tooltip]{display:none}</style><button id="delete" aria-label="Delete" aria-describedby="tip">${icon}</button><div role="tooltip" id="tip">Delete</div>`;

test('automatic tooltip scans list tooltip triggers in open shadow roots', async () => {
  await mkdir(directory, { recursive: true });
  const cases = {
    light: shell(trigger),
    shadow: shell(`<x-toolbar></x-toolbar><script>document.querySelector('x-toolbar').attachShadow({ mode: 'open' }).innerHTML = ${JSON.stringify(trigger)};</script>`),
    'shadow title': shell(`<x-toolbar></x-toolbar><script>document.querySelector('x-toolbar').attachShadow({ mode: 'open' }).innerHTML = '<button title="Delete" aria-label="Delete">Delete</button>';</script>`),
  };
  for (const [name, html] of Object.entries(cases)) {
    const file = resolve(directory, `${name.replace(' ', '-')}.html`);
    await writeFile(file, html);
    const report = await checkUrl(pathToFileURL(file).href, { viewports: [{ width: 390, height: 844 }], colorSchemes: ['light'] });
    await writeFile(file.replace(/\.html$/, '.json'), JSON.stringify(report, null, 2));
    const coverage = report.runs[0]!.accessibilityCoverage.tooltips!;
    if (name === 'light') {
      // The driven check still reports the tooltip that never opens.
      assert.ok(report.findings.some(f => f.rule === 'icon-button-tooltip'), name);
      assert.deepEqual(coverage.unmeasured, [{ selector: '#delete', reason: 'The tooltip did not open for both hover and keyboard focus.' }]);
    } else {
      assert.equal(coverage.checked.length, 0, name);
      assert.equal(coverage.unmeasured.length, 1, name);
      const [item] = coverage.unmeasured;
      assert.match(item!.selector, / >> /, name);
      assert.match(item!.reason, name === 'shadow title' ? /Native title/ : /shadow root/, name);
      // The listed selector names the trigger for Playwright.
      const browser = await chromium.launch();
      try {
        const page = await browser.newPage();
        await page.goto(pathToFileURL(file).href);
        assert.equal(await page.locator(item!.selector).getAttribute('aria-label'), 'Delete');
      } finally { await browser.close(); }
    }
  }
});

test('native title conflicts follow the flat tree out of icon shadow roots', async () => {
  const browser = await chromium.launch();
  try {
    for (const iconTitle of [null, '']) {
      const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
      try {
        await page.setContent(shell(`<style>#tip{position:absolute;top:80px;left:16px;background:#111;color:white;padding:4px 8px;font-size:14px}</style>
          <button id="trigger" title="Delete" aria-label="Delete" aria-describedby="tip"><x-icon ${iconTitle === null ? '' : `title="${iconTitle}"`} style="display:inline-block;width:16px;height:16px"></x-icon></button><div role="tooltip" id="tip">Delete</div>
          <script>document.querySelector('x-icon').attachShadow({ mode: 'open' }).innerHTML = '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" style="display:block"><path d="M0 0h16v16H0z" fill="currentColor"/></svg>';</script>`));
        const box = (await page.locator('x-icon').boundingBox())!;
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        assert.ok(await page.locator('x-icon').evaluate(el => el.shadowRoot!.querySelector('path')!.matches(':hover')));
        const conflicts = (await checkPage(page)).findings.filter(f => f.rule === 'native-tooltip-conflict');
        // An empty title on the icon host stops the button's title, as in the browser.
        assert.equal(conflicts.length, iconTitle === null ? 1 : 0, `icon title ${JSON.stringify(iconTitle)}`);
        if (conflicts.length) assert.equal(await page.locator(conflicts[0]!.selector).getAttribute('id'), 'trigger');
      } finally { await page.close(); }
    }
  } finally { await browser.close(); }
});
