import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { checkPage } from '../src/index.js';
import { auditCases, html } from './audit-cases.js';

const css = '.card{position:relative;width:240px;height:160px}.cover{position:absolute;inset:0;background:none;border:0}';
const failed = ['failed' as const];

test('only icon-sized buttons need a tooltip', () => auditCases('icon-button-size', 'icon-button-tooltip', [
  { name: 'button over a card', html: html(css, '<div class="card"><h3>Annual report</h3><button class="cover" aria-label="Open the annual report"></button></div>'), expected: [] },
  { name: 'video cover', html: html(css, '<button aria-label="Play the tour" style="width:320px;height:180px"><svg width="48" height="48"><path d="M0 0L48 24L0 48z"/></svg></button>'), expected: [] },
  { name: 'icon button', html: html(css, '<button aria-label="Close" style="width:44px;height:44px"><svg width="16" height="16"><path d="M0 0L16 16"/></svg></button>'), expected: failed },
  { name: 'wide button with only an icon', html: html(css, '<button aria-label="Search" style="width:300px;height:44px"><svg width="16" height="16"><circle cx="8" cy="8" r="6"/></svg></button>'), expected: failed },
]));

test('a clickable card without a name still fails', async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.setContent(html(css, '<div class="card"><button class="cover"></button></div>'));
    const rules = (await checkPage(page)).findings.map(item => item.rule);
    assert.ok(rules.includes('accessible-name'));
    assert.ok(!rules.includes('icon-button-tooltip'));
  } finally { await browser.close(); }
});
