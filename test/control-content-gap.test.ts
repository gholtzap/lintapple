import type { Finding } from '../src/types.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { mkdir, writeFile } from 'node:fs/promises';
import { checkPage, validatePolicy } from '../src/index.js';

// Ways this check can fail:
// 1. It misses an icon that touches or overlaps the label in the same control.
// 2. It misses a trailing icon, or an icon in a right-to-left control.
// 3. It counts a collapsed space character as the label, and passes a touching icon,
//    or flags an icon that a real space character separates from the label.
// 4. It flags a correct gap at the minimum because of subpixel layout.
// 5. It flags icon-only controls, hidden icons, hidden labels, or visually hidden labels.
// 6. It compares an icon with text on another line, such as an icon above its label.
// 7. It counts SVG <text> as the label, or counts a nested SVG as a second icon.
// 8. It misses controls with content in an open shadow root.
// 9. It ignores the policy minimum, exceptions, or invalid policy values.
const icon = (style = '') => `<svg class="icon" aria-hidden="true" viewBox="0 0 16 16" style="width:16px;height:16px;flex:none;${style}"><circle cx="8" cy="8" r="7" fill="currentColor"/></svg>`;
const fixture = (button: string, css = '') => `<!doctype html><html lang="en"><style>
html { background: white; color: #222; font: 14px system-ui; } body { margin: 24px; }
button { display: inline-flex; align-items: center; gap: 8px; height: 36px; padding: 0 12px; border: 1px solid #888; border-radius: 8px; background: white; color: #222; font: inherit; }
.sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
${css}
</style><body><button type="button">${button}</button></body></html>`;

const cases = [
  { name: 'leading icon with 8 px gap', html: fixture(`${icon()}<span>Linear options</span>`), count: 0 },
  { name: 'leading icon that touches the label', html: fixture(`${icon()}<span>Linear options</span>`, 'button { gap: 0; }'), count: 1 },
  { name: 'icon that overlaps the label', html: fixture(`${icon('margin-right:-6px')}<span>Linear options</span>`, 'button { gap: 0; }'), count: 1 },
  { name: 'gap below the minimum', html: fixture(`${icon()}<span>Save</span>`, 'button { gap: 3px; }'), count: 1 },
  { name: 'gap at the minimum', html: fixture(`${icon()}<span>Save</span>`, 'button { gap: 4px; }'), count: 0 },
  { name: 'subpixel gap at the minimum', html: fixture(`${icon()}<span>Save</span>`, 'button { gap: 3.95px; }'), count: 0 },
  { name: 'trailing icon that touches the label', html: fixture(`<span>Next</span>${icon()}`, 'button { gap: 0; }'), count: 1 },
  { name: 'right-to-left icon that touches the label', html: fixture(`${icon()}<span>Next</span>`, 'button { gap: 0; direction: rtl; }'), count: 1 },
  { name: 'icon and bare text that touch', html: fixture(`${icon()}Settings`, 'button { gap: 0; }'), count: 1 },
  { name: 'inline icon without a space', html: fixture(`${icon('vertical-align:middle;display:inline')}Settings`, 'button { display: inline-block; line-height: 36px; }'), count: 1 },
  { name: 'inline icon with a real space', html: fixture(`${icon('vertical-align:middle;display:inline;margin-right:4px')} Settings`, 'button { display: inline-block; line-height: 36px; }'), count: 0 },
  { name: 'image icon that touches the label', html: fixture('<img alt="" width="16" height="16" src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7"><span>Upload</span>', 'button { gap: 0; }'), count: 1 },
  { name: 'canvas icon that touches the label', html: fixture('<canvas width="16" height="16" style="display:block;width:16px;height:16px;flex:none"></canvas><span>Draw</span>', 'button { gap: 0; }'), count: 1 },
  { name: 'CSS image is not measured', html: fixture('<span aria-hidden="true" style="display:block;width:16px;height:16px;flex:none;background:#888"></span><span>Star</span>', 'button { gap: 0; }'), count: 0 },
  { name: 'label over a picture', html: fixture('<img alt="" src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7" style="position:absolute;inset:0;width:100%;height:100%"><span style="position:relative">Watch the interview</span>', 'button { position: relative; width: 300px; height: 160px; }'), count: 0 },
  { name: 'icon beside a label over a picture', html: fixture(`<img alt="" src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7" style="position:absolute;inset:0;width:100%;height:100%">${icon('position:relative')}<span style="position:relative">Watch</span>`, 'button { position: relative; gap: 0; width: 300px; height: 160px; }'), count: 1 },
  { name: 'count on an icon', html: fixture('<svg aria-hidden="true" viewBox="0 0 24 24" style="width:24px;height:24px"><path d="M4 4h16v16H4z"/></svg><span style="position:absolute;left:20px;font-size:12px">3</span>', 'button { position: relative; }'), count: 0 },
  { name: 'avatar that covers part of the name', html: fixture('<img alt="" width="32" height="32" src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7" style="flex:none;margin-right:-10px"><span>Morgan Lee</span>', 'button { gap: 0; }'), count: 1 },
  { name: 'icon-only control', html: fixture(`${icon()}<span class="sr">Settings</span>`, 'button { gap: 0; }'), count: 0 },
  { name: 'hidden icon', html: fixture(`${icon('display:none')}<span>Save</span>`, 'button { gap: 0; }'), count: 0 },
  { name: 'transparent icon', html: fixture(`${icon('opacity:0')}<span>Save</span>`, 'button { gap: 0; }'), count: 0 },
  { name: 'hidden label', html: fixture(`${icon()}<span style="visibility:hidden">Save</span>`, 'button { gap: 0; }'), count: 0 },
  { name: 'icon above the label', html: fixture(`${icon()}<span>Home</span>`, 'button { flex-direction: column; gap: 0; height: auto; padding: 4px 12px; }'), count: 0 },
  { name: 'SVG text is not a label', html: fixture('<svg aria-hidden="true" viewBox="0 0 40 16" style="width:40px;height:16px"><text x="0" y="12" font-size="12">AB</text></svg>', 'button { gap: 0; }'), count: 0 },
  { name: 'nested SVG counts once', html: fixture(`<svg aria-hidden="true" viewBox="0 0 16 16" style="width:16px;height:16px;flex:none"><svg viewBox="0 0 16 16"><rect width="16" height="16"/></svg></svg><span>Save</span>`, 'button { gap: 0; }'), count: 1 },
  { name: 'role button element', html: fixture('').replace('<button type="button"></button>', `<div role="button" tabindex="0" style="display:inline-flex;align-items:center;font:14px system-ui">${icon()}<span>Open</span></div>`), count: 1 },
];

test('control-content-gap measures icons and labels inside controls', async () => {
  const browser = await chromium.launch();
  const receipt: { viewport: number; case: string; expected: number; findings: Finding[] }[] = [];
  try {
    const page = await browser.newPage();
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      for (const entry of cases) {
        await page.setContent(entry.html);
        const findings = (await checkPage(page)).findings.filter(item => item.rule === 'control-content-gap');
        assert.equal(findings.length, entry.count, `${width}: ${entry.name}: ${JSON.stringify(findings)}`);
        assert.ok(findings.every(item => item.relatedSelector && /px$/.test(item.actual) && item.expected.includes('4px') && item.fix));
        receipt.push({ viewport: width, case: entry.name, expected: entry.count, findings });
      }
    }

    await page.setContent(`<!doctype html><html lang="en"><style>html { font: 14px system-ui; background: white; color: #222; }</style><body><x-action></x-action><script>
      customElements.define('x-action', class extends HTMLElement { constructor() { super(); this.attachShadow({ mode: 'open' }).innerHTML =
        '<button style="display:inline-flex;align-items:center;gap:0;font:inherit"><svg aria-hidden="true" viewBox="0 0 16 16" style="width:16px;height:16px"><rect width="16" height="16"/></svg><span>Share</span></button>'; } });
    </script></body></html>`);
    assert.equal((await checkPage(page)).findings.filter(item => item.rule === 'control-content-gap').length, 1, 'Shadow-root content is measured.');

    await page.setContent(fixture(`${icon()}<span>Save</span>`, 'button { gap: 6px; }'));
    assert.equal((await checkPage(page)).findings.filter(item => item.rule === 'control-content-gap').length, 0);
    const strict = (await checkPage(page, { minControlContentGap: 8 })).findings.filter(item => item.rule === 'control-content-gap');
    assert.equal(strict.length, 1);
    assert.match(strict[0].actual, /^6px$/);
    assert.match(strict[0].expected, /8px/);

    await page.setContent(fixture(`${icon()}<span>Save</span>`, 'button { gap: 0; }'));
    const excepted = await checkPage(page, { exceptions: [{ selector: 'button', rules: ['control-content-gap'], reason: 'Test exception.' }] });
    assert.equal(excepted.findings.filter(item => item.rule === 'control-content-gap').length, 0);
    assert.equal(excepted.suppressed.filter(item => item.rule === 'control-content-gap').length, 1);
  } finally { await browser.close(); }
  await mkdir('test-results', { recursive: true });
  await writeFile('test-results/control-content-gap.json', JSON.stringify(receipt, null, 2) + '\n');
});

test('control-content-gap policy has a default and rejects invalid values', () => {
  assert.equal(validatePolicy().minControlContentGap, 4);
  assert.equal(validatePolicy({ minControlContentGap: 0 }).minControlContentGap, 0);
  for (const invalid of [-1, NaN, Infinity, '4', null] as unknown[])
    assert.throws(() => validatePolicy({ minControlContentGap: invalid as number }), /minControlContentGap/);
});
