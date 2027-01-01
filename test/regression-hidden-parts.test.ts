import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright';
import { checkPage } from '../src/index.js';
import { auditCases, html } from './audit-cases.js';

const control = (state: string, css = '') => html(`.switch{display:block;position:relative;width:75px;height:34px;overflow:hidden}.words{display:block;width:200%;margin-left:${state}}.words::before,.words::after{display:block;float:left;width:50%;line-height:34px}.words::before{content:"YES"}.words::after{content:"NO"}${css}`,
  '<input id="wrap" type="checkbox" aria-label="Wrap lines"><label class="switch" for="wrap"><span class="words"></span></label>');
test('content-clipping accepts the hidden word of a switch', () => auditCases('switch-words', 'content-clipping', [
  { name: 'switch that is on', html: control('0'), expected: [] },
  { name: 'switch that is off', html: control('-100%'), expected: [] },
  { name: 'switch in a box that also hides the word', html: control('-100%', 'body{margin:0;overflow:hidden}html{overflow:auto}'), expected: [] },
  { name: 'word that the switch cuts', html: control('-20%'), expected: ['failed'] },
  { name: 'switch without a word in view', html: control('-200%'), expected: ['failed'] },
  { name: 'box that is not a switch', html: control('0').replace(/<label class="switch" for="wrap">(.*)<\/label>/, '<div class="switch">$1</div>'), expected: ['failed'] },
]));

const dialog = (fields: string, place = 'top:-80px') => html(`.go{position:fixed;right:20px;${place};padding:8px}`, `<h1>Slides</h1><div class="go">${fields}</div>`);
test('viewport-bounds accepts a waiting dialog with fields that are off', () => auditCases('waiting-dialog', 'viewport-bounds', [
  { name: 'field that is off', html: dialog('<input aria-label="Go to slide" disabled>'), expected: [] },
  { name: 'field that works', html: dialog('<input aria-label="Go to slide">'), expected: ['failed'] },
  { name: 'one field that works', html: dialog('<input aria-label="Go to slide" disabled><button>Go</button>'), expected: ['failed'] },
  { name: 'dialog that the edge cuts', html: dialog('<input aria-label="Go to slide" disabled>', 'top:-12px'), expected: ['failed'] },
]));

test('viewport-bounds waits for a notification that slides into view', async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    for (const [duration, end, expected] of [[600, 'none', 0], [600, 'translateX(60px)', 1]] as const) {
      await page.setContent(html('.note{position:fixed;top:20px;right:20px;width:200px;text-align:right}', '<h1>Orders</h1><div class="note">Saved</div>'));
      await page.evaluate(({ duration, end }) => { document.querySelector('.note')!.animate([{ transform: 'translateX(260px)' }, { transform: end }], { duration, fill: 'forwards' }); }, { duration, end });
      const { findings } = await checkPage(page);
      assert.equal(findings.filter(({ rule }) => rule === 'viewport-bounds').length, expected, `${duration} ms to ${end}`);
    }
  } finally { await browser.close(); }
});

const arrow = "url(\"data:image/svg+xml,%3csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3e%3cpath d='m2 5 6 6 6-6'/%3e%3c/svg%3e\")";
const select = (images: string, color: string, place = 'right 10px center,left 10px center') => html(`select{appearance:none;width:240px;padding:6px 36px 6px 10px;border:1px solid #888;background:#fff;color:${color};background-image:${images};background-repeat:no-repeat;background-position:${place};background-size:16px 12px,16px 12px}`,
  '<label>Status <select><option>Open</option></select></label>');
test('text-contrast measures a select with an arrow and an empty image', () => auditCases('select-images', 'text-contrast', [
  { name: 'dark text', html: select(`${arrow},none`, '#212529'), expected: [] },
  { name: 'pale text', html: select(`${arrow},none`, '#aaa'), expected: ['failed'] },
  { name: 'image on the text', html: select(`${arrow},none`, '#212529', 'left 10px center,left 10px center'), expected: ['unresolved'] },
  { name: 'two images', html: select(`${arrow},${arrow}`, '#212529'), expected: ['unresolved'] },
]));

// A formula library gives each letter a place of its own and a clip. A long formula can go past the edge of a small screen.
const formula = (color: string) => html(`.formula{position:relative;display:inline-block;width:20px;height:24px;margin-left:500px}.place{position:absolute;left:0;top:0;clip:rect(0,20px,24px,0);color:${color}}`, '<p style="white-space:nowrap">Let <span class="formula"><span class="place"><span>\u210E</span></span></span> be the angle.</p>');
// The screenshots of a check can also measure this text. The limit of time for a long page makes a result from the layout necessary.
const sidebar = (css: string, color = '#335') => html(`body{margin:0}nav{position:fixed;top:0;left:0;bottom:0;width:240px;padding:20px 0 0 42px;overflow:auto;background:#f7f8f9 ${arrow} no-repeat fixed 0 0/25px auto}nav a{display:block;color:${color}}${css}`, '<nav aria-label="Contents"><a href="#a">Roles</a><a href="#b">States</a></nav>');
test('text-contrast measures links beside a fixed image of their sidebar', async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    for (const [name, content, expected] of [['image beside the links', sidebar(''), []], ['pale links', sidebar('', '#aaa'), ['failed', 'failed']], ['image on the links', sidebar('nav{padding-left:4px;background-size:120px auto}'), ['unresolved', 'unresolved']], ['links that scroll sideways', sidebar('nav a{width:400px}'), ['unresolved', 'unresolved']]] as const) {
      await page.setContent(content);
      // A check of a frame takes no screenshots, so only the layout gives a result.
      const { findings } = await checkPage(page.mainFrame());
      assert.deepEqual(findings.filter(({ rule }) => rule === 'text-contrast').map(({ status }) => status), expected, name);
    }
  } finally { await browser.close(); }
});

test('text-contrast measures the letters of a formula', () => auditCases('formula-letters', 'text-contrast', [
  { name: 'dark letter', html: formula('#111'), expected: [] },
  { name: 'pale letter', html: formula('#aaa'), expected: ['failed'] },
]));

const skip = (top: string) => html(`.skip{position:absolute;left:0;top:${top};color:#fff;z-index:2}.skip:focus{top:0}nav{position:fixed;top:-50px;left:0;right:0;height:110px;background:#234}main{padding-top:80px;height:3000px}`, '<div><a class="skip" href="#main">Skip to content</a></div><nav></nav><main id="main">Orders</main>');
test('text-contrast leaves a skip link that waits above a fixed bar', () => auditCases('waiting-skip-link', 'text-contrast', [
  { name: 'link above the page', html: skip('-40px'), expected: [] },
  { name: 'link across the edge of the bar', html: skip('45px'), expected: ['unresolved'] },
]));

const rates = (values: string[], css = '') => html(`table{border-collapse:collapse;font-variant-numeric:tabular-nums}td{padding:4px}${css}`, `<table><tbody>${values.map(value => `<tr><td>${value}</td><td>Liquid</td></tr>`).join('')}</tbody></table>`);
test('numeric-alignment accepts numbers that all fill their column', () => auditCases('even-column', 'numeric-alignment', [
  { name: 'same width', html: rates(['286.95', '288.15', '292.25']), expected: [] },
  { name: 'one short number', html: rates(['286.95', '288.15', '92.25']), expected: ['failed', 'failed', 'failed'] },
  { name: 'space after the numbers', html: rates(['286.95', '288.15', '292.25'], 'td{width:200px}'), expected: ['failed', 'failed', 'failed'] },
]));

test('control-state accepts the generic role', () => auditCases('generic-role', 'control-state', [
  { name: 'generic', html: html('', '<div role="generic">Total</div>'), expected: [] },
  { name: 'unknown role', html: html('', '<div role="general">Total</div>'), expected: ['failed'] },
]));

const column = (sort: string) => html('', `<table><thead><tr><th aria-sort="${sort}"><button>Rating</button></th></tr></thead><tbody><tr><td>1200</td></tr></tbody></table>`);
test('control-state accepts an empty sort order', () => auditCases('empty-sort', 'control-state', [
  { name: 'empty value', html: column(''), expected: [] },
  { name: 'sorted column', html: column('ascending'), expected: [] },
  { name: 'unknown value', html: column('up'), expected: ['failed'] },
]));
