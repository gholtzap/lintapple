import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { checkPage } from '../src/index.js';
import type { RuleId } from '../src/types.js';
import { html } from './audit-cases.js';

// Each component renders its light-DOM children through a slot in an open shadow root.
const define = (name: string, markup: string) =>
  `customElements.define('${name}', class extends HTMLElement { constructor() { super(); this.attachShadow({ mode: 'open' }).innerHTML = ${JSON.stringify(markup)}; } });`;
const button = define('x-btn', '<style>:host{display:inline-block}button{font:16px system-ui;color:#111;background:#ddd;height:32px;padding:0 12px;border:0;margin:0}</style><button><slot></slot></button>');
const blockButton = define('x-block-btn', '<style>:host{display:block}button{font:16px system-ui;color:#111;background:#ddd;height:32px;padding:0 12px;border:0;margin:0;width:100%}</style><div><button><slot></slot></button></div>');
const row = define('x-row', '<style>:host{display:block}</style><div><slot></slot></div>');
const label = define('x-label', '<span style="white-space:nowrap">This text runs outside the box</span>');
const box = define('x-box', '<div data-ui-content style="width:150px;border:1px solid #888"><slot></slot></div>');
const card = (width: number, height: number) => define('x-card', `<div style="position:relative;overflow:hidden;width:${width}px;height:${height}px;background:#eee"><slot></slot></div>`);
const local = 'button{height:32px;padding:0 12px;background:#ddd;border:0;margin:0}';

const cases: { name: string; css?: string; body: string; script?: string; rules: RuleId[] }[] = [
  // Action groups own controls that render inside component shadow roots.
  { name: 'light action group', css: local, body: '<div style="display:flex;gap:0" data-ui-actions><button>Save</button><button>Cancel</button></div>', rules: ['control-gap'] },
  { name: 'shadow action group', body: '<div style="display:flex;gap:0" data-ui-actions><x-btn>Save</x-btn><x-btn>Cancel</x-btn></div>', script: button, rules: ['control-gap'] },
  { name: 'mixed action group', css: local, body: '<div style="display:flex;gap:0" data-ui-actions><button>Save</button><x-btn>Cancel</x-btn></div>', script: button, rules: ['control-gap'] },
  { name: 'spaced shadow action group', body: '<div style="display:flex;gap:8px" data-ui-actions><x-btn>Save</x-btn><x-btn>Cancel</x-btn></div>', script: button, rules: [] },
  // Button containers own slotted buttons and buttons in a child component.
  { name: 'slotted button in container', css: `${local}.card{width:200px;padding:0;background:#f4f4f4}button{width:100%}`, body: '<div class="card" data-ui-container><x-row><button>Cancel</button></x-row></div>', script: row, rules: ['control-inset'] },
  { name: 'shadow button in container', css: '.card{width:200px;padding:0;background:#f4f4f4}', body: '<div class="card" data-ui-container><x-block-btn>Cancel</x-block-btn></div>', script: blockButton, rules: ['control-inset'] },
  { name: 'padded shadow button in container', css: '.card{width:200px;padding:8px;background:#f4f4f4}', body: '<div class="card" data-ui-container><x-block-btn>Cancel</x-block-btn></div>', script: blockButton, rules: [] },
  // Content containers own shadow text and slotted text.
  { name: 'shadow text in content container', body: '<div data-ui-content style="width:150px;border:1px solid #888"><x-label></x-label></div>', script: label, rules: ['content-overflow'] },
  { name: 'slotted text in shadow content container', body: '<x-box><span style="white-space:nowrap">Slotted text runs outside the box</span></x-box>', script: box, rules: ['content-overflow'] },
  { name: 'wrapping slotted text in shadow content container', body: '<x-box><span>Slotted text that wraps inside the marked container</span></x-box>', script: box, rules: [] },
  // An absolute box uses its positioned flat-tree ancestor as its containing block.
  { name: 'slotted absolute text in shadow clip', body: '<x-card><span style="position:absolute;top:30px;left:0;white-space:nowrap">Slotted label that runs far past the card edge</span></x-card>', script: card(120, 60), rules: ['content-clipping'] },
  { name: 'slotted absolute box in shadow clip', body: '<x-card><div style="position:absolute;top:8px;left:8px;width:900px;background:#cde">Promo</div><p>Card body</p></x-card>', script: card(200, 100), rules: [] },
  { name: 'absolute box outside the viewport', body: '<div style="position:absolute;top:8px;left:8px;width:900px;background:#cde">Promo</div>', rules: ['viewport-bounds'] },
];

test('page checks group shadow DOM geometry by the flat tree', async () => {
  const browser = await chromium.launch();
  const records: unknown[] = [];
  try {
    for (const width of [390, 800]) {
      const page = await browser.newPage({ viewport: { width, height: 600 } });
      try {
        for (const item of cases) {
          await page.setContent(html(item.css ?? '', `${item.body}<script>${item.script ?? ''}</script>`));
          const report = await checkPage(page);
          const rules = [...new Set(report.findings.map(f => f.rule).filter(rule => ['control-gap', 'control-inset', 'content-overflow', 'content-clipping', 'viewport-bounds'].includes(rule)))].sort();
          records.push({ name: item.name, width, rules, findings: report.findings });
          assert.deepEqual(rules, item.rules, `${item.name} at ${width}px`);
        }
      } finally { await page.close(); }
    }
  } finally {
    await browser.close();
    await mkdir('test-results', { recursive: true });
    await writeFile('test-results/regression-shadow-geometry.json', JSON.stringify(records, null, 2));
  }
});

test('component stacks check rendered elements assigned to shadow slots', async () => {
  const browser = await chromium.launch({ channel: process.env.LINTAPPLE_BROWSER_CHANNEL || undefined });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 600 } });
    await page.setContent(html('.tile{width:72px;height:40px}.contents{display:contents}', `
      <item-stack id="assigned"><div slot="item" class="contents"><div id="files" class="tile">Files</div><div id="notes" class="tile">Notes</div></div></item-stack>
      <item-stack id="spaced"><div slot="item" class="tile">Files</div><div slot="item" class="tile">Notes</div></item-stack>
      <item-stack id="fallback"></item-stack>
      <item-stack id="text">Recent items</item-stack>
      <item-stack id="host" data-ui-stack><div slot="item" class="tile">Unassigned</div></item-stack>
    `));
    await page.evaluate(() => {
      for (const host of document.querySelectorAll('item-stack')) {
        const shadow = host.attachShadow({ mode: 'open' });
        const tiles = '<div id="recent" class="tile">Recent</div><div id="help" class="tile">Help</div>';
        const contents = host.id === 'host' ? tiles : `<section data-ui-stack><slot${host.id === 'text' ? '' : ' name="item"'}>${tiles}</slot></section>`;
        shadow.innerHTML = `<style>:host{display:block}.tile{width:72px;height:40px}
          section,:host([data-ui-stack]){display:flex;gap:${host.id === 'spaced' ? 12 : 2}px}</style>${contents}`;
      }
    });
    const report = await checkPage(page, {}, { identityAttribute: 'data-ui-key' });
    const gaps = report.findings.filter(item => item.rule === 'layout-gap')
      .map(item => [item.elementKey, item.relatedElementKey, item.actual]);
    assert.deepEqual(gaps, [
      ['[id=files]', '[id=notes]', '2px'],
      ['[id=fallback] >> [id=recent]', '[id=fallback] >> [id=help]', '2px'],
      ['[id=host] >> [id=recent]', '[id=host] >> [id=help]', '2px'],
    ]);
  } finally { await browser.close(); }
});
