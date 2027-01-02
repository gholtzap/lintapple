import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { checkInteractions, checkPage } from '../src/index.js';
import { finding } from '../src/report.js';
import { measureTextContrast } from '../src/pixel-contrast.js';
import { auditCases, html } from './audit-cases.js';

const fade = 'background:linear-gradient(#fff,#ddd)';
const over = (text: string, layer: string) => `<div style="position:relative"><div style="position:absolute;inset:0;${layer}"></div><p style="position:relative;${text}">Project details</p></div>`;

const tip = (color: string, back: string) => html('', `<div style="width:240px;padding:8px 8px 20px;color:${color};background:conic-gradient(from -33.69deg at 50% 100%,transparent 0deg,${back} 0deg,${back} 67.38deg,transparent 67.38deg) 50% 100%/8px 6px no-repeat,linear-gradient(90deg,${back},${back}) 50% calc(100% - 12px)/100% calc(100% - 12px) no-repeat;filter:drop-shadow(0 2px 6px rgba(0,0,18,.16))"><p style="margin:0">Project details</p></div>`);
test('text-contrast measures painted pixels when the background has no computed color', () => auditCases('pixel-contrast', 'text-contrast', [
  { name: 'readable text on a gradient', html: html('', `<p style="${fade};color:#111">Project details</p>`), expected: [] },
  { name: 'pale text on a gradient', html: html('', `<p style="${fade};color:#bbb">Project details</p>`), expected: ['failed'] },
  { name: 'gradient that reaches the text color', html: html('', '<p style="background:linear-gradient(90deg,#fff,#222);color:#333;width:120px">Project details</p>'), expected: ['failed'] },
  { name: 'readable text over a positioned layer', html: html('', over('color:#fff', 'background:#123')), expected: [] },
  { name: 'pale text over a positioned layer', html: html('', over('color:#567', 'background:#123')), expected: ['failed'] },
  { name: 'readable text over a pseudo-element', html: html('.card{position:relative;isolation:isolate}.card::before{content:"";position:absolute;inset:0;background:#123;z-index:-1}', '<div class="card"><p style="color:#fff">Project details</p></div>'), expected: [] },
  { name: 'pale link inside readable text', html: html('', `<p style="${fade}">Project <a href="#x" style="color:#ccc">details</a> page</p>`), expected: ['failed'] },
  { name: 'large text uses 3 to 1', html: html('', `<p style="${fade};color:#777;font-size:28px">Project details</p>`), expected: [] },
  { name: 'text under a cover needs review', html: html('', '<div style="position:relative"><p>Project details</p><div style="position:absolute;inset:0;background:#fffd"></div></div>'), expected: ['unresolved'] },
  { name: 'pale text with a thin glow in its color', html: html('', `<p style="${fade};color:#bbb;text-shadow:0 0 .25px currentcolor">Project details</p>`), expected: ['failed'] },
  { name: 'readable text with a thin glow in its color', html: html('', `<p style="${fade};color:#111;text-shadow:0 0 .25px currentcolor">Project details</p>`), expected: [] },
  // A thin font shows a grayer shadow. The pixels cannot prove that the shadow does not help.
  { name: 'pale thin text with a dark shadow', html: html('', `<p style="${fade};color:#bbb;font:300 12px/20px Helvetica,Arial,sans-serif;text-shadow:0 0 4px rgba(0,0,0,.9)">Project details</p>`), expected: ['unresolved'] },
  { name: 'text with a shadow needs review', html: html('', `<p style="${fade};color:#bbb;text-shadow:0 0 2px #000">Project details</p>`), expected: ['unresolved'] },
  // A wide shadow is pale beside the glyphs. Its color can help, so the pixels are not a proof.
  { name: 'pale text with a wide dark shadow', html: html('', `<p style="${fade};color:#bbb;font:16px/24px Helvetica,Arial,sans-serif;text-shadow:0 0 30px #000">Project details</p>`), expected: ['unresolved'] },
  { name: 'readable text with a light glow', html: html('', `<p style="${fade};color:#111;text-shadow:0 0 5px rgba(255,255,255,.8)">Project details</p>`), expected: [] },
  { name: 'pale text with a faint glow', html: html('', `<p style="${fade};color:#bbb;text-shadow:0 0 8px rgba(255,255,255,.12)">Project details</p>`), expected: ['failed'] },
  // The gradient leaves space for an arrow below the tooltip. The shadow is outside the solid part.
  { name: 'readable tooltip with a shadow', html: tip('#3a3a3a', '#fff'), expected: [] },
  { name: 'pale tooltip with a shadow', html: tip('#aaa', '#fff'), expected: ['failed'] },
  { name: 'tooltip that is only partly solid', html: tip('#3a3a3a', '#fff').replace('100% calc(100% - 12px)', '40% calc(100% - 12px)'), expected: ['unresolved'] },
  // Code highlighters often add this shadow to code on a dark background.
  { name: 'readable code with a shadow', html: html('', `<p style="background:linear-gradient(#272822,#2d2e28);color:#a6e22e;text-shadow:0 1px rgba(0,0,0,.3)">Project details</p>`), expected: [] },
  { name: 'dark code with a shadow', html: html('', `<p style="background:linear-gradient(#272822,#2d2e28);color:#b3204f;text-shadow:0 1px rgba(0,0,0,.3)">Project details</p>`), expected: ['failed'] },
  // Older buttons often have a sharp dark line on one side of the letters.
  { name: 'pale button text with a sharp shadow on one side', html: html('', '<p style="background:linear-gradient(#599bdc,#4a8fd0);color:#fff;text-shadow:0 -1px 0 rgba(0,0,0,.5)">Project details</p>'), expected: ['failed'] },
  { name: 'readable button text with a sharp shadow on one side', html: html('', '<p style="background:linear-gradient(#1f5c99,#174a80);color:#fff;text-shadow:0 -1px 0 rgba(0,0,0,.5)">Project details</p>'), expected: [] },
  { name: 'pale text with a sharp light shadow on one side', html: html('', '<p style="background:linear-gradient(#fff,#ddd);color:#f60;text-shadow:0 1px 0 rgba(255,255,255,.5)">Project details</p>'), expected: ['failed'] },
  { name: 'text with a sharp shadow on two sides needs review', html: html('', '<p style="background:linear-gradient(#599bdc,#4a8fd0);color:#fff;text-shadow:1px 1px 0 #000">Project details</p>'), expected: ['unresolved'] },
  { name: 'dark text with sharp light shadows on two sides', html: html('', '<p style="background:linear-gradient(#e8e4db,#fff);color:#000;text-shadow:1px 1px 0 #fff,-1px 1px 0 #fff">Bus arrival times</p>'), expected: [] },
  { name: 'pale text with sharp light shadows on two sides', html: html('', '<p style="background:linear-gradient(#f4f2ed,#fff);color:#aaa;text-shadow:1px 1px 0 #fff,-1px 1px 0 #fff">Bus arrival times</p>'), expected: ['failed'] },
  { name: 'pale text with sharp dark shadows on two sides', html: html('', '<p style="background:linear-gradient(#f4f2ed,#fff);color:#aaa;text-shadow:1px 1px 0 #000,-1px 1px 0 #000">Bus arrival times</p>'), expected: ['unresolved'] },
  { name: 'dark text with a soft dark shadow on a dark box', html: html('', '<p style="background:linear-gradient(#333,#212121);color:#3c3c3c;text-shadow:0 0 10px #111">Project details</p>'), expected: ['failed'] },
  { name: 'readable text with a soft dark shadow on a dark box', html: html('', '<p style="background:linear-gradient(#333,#212121);color:#fff;text-shadow:0 0 10px #111">Project details</p>'), expected: [] },
  { name: 'readable text with a faint shadow', html: html('', `<p style="${fade};color:#111;text-shadow:0 1px 2px rgba(0,0,0,.2)">Project details</p>`), expected: [] },
  { name: 'faint text that a gradient hides at one end', html: html('', '<p style="background:linear-gradient(90deg,#ccc,#fff);color:#eef6ff;width:max-content">Project details for this month</p>'), expected: ['failed'] },
  { name: 'text over a copy of itself needs review', html: html('', '<div style="position:relative;background:#111"><p aria-hidden="true" style="position:absolute;inset:0;color:#5fd5b6">Project details</p><p style="position:relative;color:#fff">Project details</p></div>'), expected: ['unresolved'] },
  { name: 'text that reaches a dark box at its end', html: html('', '<p style="background:linear-gradient(90deg,#fff 84%,#333 84%);color:#111;width:max-content">Project details for this month</p>'), expected: ['failed'] },
  { name: 'thin small text', html: html('', `<p style="${fade};color:#999;font:300 9px/16px Helvetica,Arial,sans-serif">Download the file</p>`), expected: ['failed'] },
  { name: 'thin small text under a pale layer', html: html('', `<div style="position:relative;width:max-content;${fade}"><p style="color:#111;font:300 9px/16px Helvetica,Arial,sans-serif">Download the file</p><i style="position:absolute;inset:0;background:rgba(255,255,255,.3);pointer-events:none"></i></div>`), expected: [] },
  { name: 'thin small text under a strong pale layer', html: html('', `<div style="position:relative;width:max-content;${fade}"><p style="color:#111;font:300 9px/16px Helvetica,Arial,sans-serif">Download the file</p><i style="position:absolute;inset:0;background:rgba(255,255,255,.7);pointer-events:none"></i></div>`), expected: ['failed'] },
  { name: 'text over a photo with one bright part', html: html('', '<div style="width:max-content;padding:8px;background:linear-gradient(90deg,#222 92%,#888 92%)"><p style="opacity:.9;background:rgba(0,0,0,.2);color:#fff;font-size:20px">Project details for this month</p></div>'), expected: [] },
  { name: 'text behind a drawn line needs review', html: html('', '<p style="background:linear-gradient(#ff69b4 11px,#111 11px,#111 13px,#ff69b4 13px);color:#111;width:fit-content">Project details</p>'), expected: ['unresolved'] },
  { name: 'struck-through text needs review', html: html('', `<p style="${fade};color:#111;text-decoration:line-through">Project details</p>`), expected: ['unresolved'] },
  { name: 'image that has not loaded needs review', html: html('', '<div style="height:4000px"></div><div style="position:relative;width:300px"><img loading="lazy" src="http://127.0.0.1:9/later.png" alt="" style="position:absolute;inset:0;width:100%;height:100%"><p style="position:relative;color:#eee">Project details</p></div>'), expected: ['unresolved'] },
  { name: 'readable gradient text', html: html('', '<p style="background:linear-gradient(#111,#222);-webkit-background-clip:text;color:transparent">Project details</p>'), expected: [] },
  { name: 'pale gradient text', html: html('', '<p style="background:linear-gradient(90deg,#ccc,#ddd);-webkit-background-clip:text;color:transparent">Project details</p>'), expected: ['failed'] },
  { name: 'gradient text that stops before the pale end', html: html('', '<p style="background:linear-gradient(90deg,#111,#ddd);-webkit-background-clip:text;color:transparent">Project details</p>'), expected: [] },
  { name: 'gradient text that reaches the pale end', html: html('', '<p style="width:max-content;background:linear-gradient(90deg,#111,#ddd);-webkit-background-clip:text;color:transparent">Project details</p>'), expected: ['failed'] },
  { name: 'readable gradient text on a gradient', html: html('', '<div style="background:linear-gradient(#fff,#888)"><p style="background:linear-gradient(#111,#222);-webkit-background-clip:text;color:transparent">Project details</p></div>'), expected: [] },
  { name: 'pale gradient text on a gradient', html: html('', '<div style="background:linear-gradient(#fff,#888)"><p style="background:linear-gradient(#777,#888);-webkit-background-clip:text;color:transparent">Project details</p></div>'), expected: ['failed'] },
  { name: 'text with the color of its background needs review', html: html('', '<p style="background:linear-gradient(#fff,#fff);color:#fff">Project details</p>'), expected: ['unresolved'] },
]));

test('text-contrast does not take the glyphs of other text as the background', async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    // More pairs than text-overlap measures.
    await page.setContent(html('div{position:relative;height:24px;font-weight:700}span{position:absolute;left:0;top:0}', Array.from({ length: 80 }, (_, i) => `<div><span style="color:#00e">Order number ${i}</span><span>MMMWWMMMWW</span></div>`).join('')));
    assert.deepEqual((await checkPage(page)).findings.filter(f => f.rule === 'text-contrast' && f.status === 'failed'), []);
  } finally { await browser.close(); }
});

test('text-contrast reports pale text under invisible text', () => auditCases('invisible-crossing', 'text-contrast', [
  { name: 'transparent button label', html: html('div{position:relative}button{position:absolute;inset:0;border:0;background:none;color:transparent}', `<div style="${fade}"><p style="color:#bbb">Properties</p><button>Hide properties</button></div>`), expected: ['failed'] },
]));

test('contrast measurement covers open shadow roots and leaves the page unchanged', async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.setContent(html('', `<p style="${fade};color:#bbb">Project details</p><div id="host"></div>`));
    await page.evaluate(fade => {
      document.querySelector('#host')!.attachShadow({ mode: 'open' }).innerHTML = `<p style="${fade};color:#bbb">Shadow details</p>`;
      const changes: string[] = [];
      Object.assign(window, { changes });
      new MutationObserver(records => changes.push(...records.map(record => record.type))).observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
    }, fade);
    const report = await checkPage(page);
    const contrast = report.findings.filter(item => item.rule === 'text-contrast');
    assert.deepEqual(contrast.map(item => item.status), ['failed', 'failed'], JSON.stringify(contrast));
    assert.ok(contrast.every(item => item.contrastRatio! > 1.4 && item.contrastRatio! < 1.7 && item.foreground === '#bbbbbb'));
    assert.deepEqual(await page.evaluate(() => [CSS.highlights.size, document.adoptedStyleSheets.length, document.querySelector('#host')!.shadowRoot!.adoptedStyleSheets.length, (window as unknown as { changes: string[] }).changes.length]), [0, 0, 0, 0]);
  } finally { await browser.close(); }
});

// Two colors that do not depend on each other prevent equal captures at two moments.
test('contrast stays unresolved when the background moves', async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.setContent(html('', '<p id="text" style="color:#111">Project details</p><script>const color=()=>`hsl(${Math.random()*360} 80% 60%)`;setInterval(()=>{document.querySelector("#text").style.background=`linear-gradient(${color()},${color()})`},4)</script>'));
    const report = await checkPage(page);
    assert.deepEqual(report.findings.filter(item => item.rule === 'text-contrast').map(item => item.status), ['unresolved']);
  } finally { await browser.close(); }
});

test('the check finishes and restores the page when measured text leaves the document', async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.setContent(html('main{background:linear-gradient(#fff,#eee)}', '<main><p id="gone">Old notice</p><p id="kept">Saved</p></main>'));
    // Remove the text when the first capture starts to paint it.
    await page.evaluate(() => {
      const set = CSS.highlights.set.bind(CSS.highlights);
      CSS.highlights.set = (name, highlight) => { document.querySelector('#gone')?.remove(); return set(name, highlight); };
    });
    const report = await checkPage(page);
    assert.ok(!report.findings.some(item => item.rule === 'text-contrast' && item.selector.includes('kept')));
    assert.deepEqual(await page.evaluate(() => [CSS.highlights.size, document.adoptedStyleSheets.length]), [0, 0]);
  } finally { await browser.close(); }
});

test('captures hide the caret of a field that blinks over other text', async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.setContent(html('main{position:relative;background:linear-gradient(#fff,#eee)}h2{margin:0;width:90px;white-space:nowrap}textarea{position:absolute;top:0;left:70px;height:90px;border:0;padding:0;background:transparent;caret-color:#c00}', '<main><h2>Options for this query</h2><textarea aria-label="Query" autofocus></textarea></main>'));
    await page.locator('textarea').focus();
    const caret = () => page.evaluate(() => getComputedStyle(document.activeElement!).caretColor);
    await page.evaluate(() => {
      const seen: string[] = [], set = CSS.highlights.set.bind(CSS.highlights);
      Object.assign(window, { seen });
      CSS.highlights.set = (name, highlight) => { seen.push(getComputedStyle(document.activeElement!).caretColor); return set(name, highlight); };
    });
    const report = await checkPage(page);
    // The first color is from before the first capture.
    const seen = await page.evaluate(() => (window as unknown as { seen: string[] }).seen.slice(1));
    assert.ok(seen.length >= 3);
    assert.deepEqual([...new Set(seen)], ['rgba(0, 0, 0, 0)']);
    assert.equal(await caret(), 'rgb(204, 0, 0)');
    assert.deepEqual(report.findings.filter(item => item.rule === 'text-contrast'), []);
  } finally { await browser.close(); }
});

test('contrast measures faded text over a gradient', () => auditCases('faded-gradient-text', 'text-contrast', [
  { name: 'readable', html: html('div{background:linear-gradient(#036,#024)}p{color:#fff;opacity:.8}', '<div><p>Project details and history</p></div>'), expected: [] },
  { name: 'faint', html: html('div{background:linear-gradient(#159957,#155799)}p{color:#fff;opacity:.5}', '<div><p>Project details and history</p></div>'), expected: ['failed'] },
  { name: 'faded group with its own background', html: html('div{background:linear-gradient(#036,#024)}p{color:#fff;background:#111;opacity:.8}p span{background:linear-gradient(#111,#222)}', '<div><p><span>Project details and history</span></p></div>'), expected: [] },
  { name: 'faint text in a faded group with its own background', html: html('div{background:linear-gradient(#036,#024)}p{color:#555;background:#111;opacity:.8}p span{background:linear-gradient(#111,#222)}', '<div><p><span>Project details and history</span></p></div>'), expected: ['failed'] },
]));

const picture = `url("data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8" fill="#335"/></svg>')}")`;
const wide = (color: string, css = '') => html(`body{margin:0}main{width:2600px;background:${picture};color:${color}}p{padding:20px 0 20px 2200px}${css}`, '<main><p>Project details</p></main>');
test('text-contrast measures text that a user scrolls to sideways', () => auditCases('sideways-contrast', 'text-contrast', [
  { name: 'readable text', html: wide('#fff'), expected: [] },
  { name: 'pale text', html: wide('#667'), expected: ['failed'] },
]));

const generated = (color: string, css = '') => html(`p{${fade}}p::before{content:"New: ";color:${color};${css}}`, '<p>Project details</p>');
test('text-contrast measures generated text on a gradient', () => auditCases('generated-pixels', 'text-contrast', [
  { name: 'readable text', html: generated('#111'), expected: [] },
  { name: 'pale text', html: generated('#bbb'), expected: ['failed'] },
  { name: 'pale text at a fixed place', html: generated('#bbb', 'position:absolute;left:200px;top:0').replace('p{', 'p{position:relative;'), expected: ['failed'] },
]));

// A line of one pixel crosses each letter. It is behind about 5% of the text in each font.
const crossed = (line: string) => html('p{width:max-content;margin:0;font-size:22px;line-height:40px;color:#fff}', `<p style="background:linear-gradient(#426 17px,${line} 17px 18px,#426 18px)">HHHHHHHHHHHH</p>`);
test('text-contrast accepts text that crosses a slightly lighter part', () => auditCases('light-line', 'text-contrast', [
  { name: 'part with enough contrast for large text', html: crossed('#7b7b7b'), expected: [] },
  { name: 'part that hides a piece of each letter', html: crossed('#eee'), expected: ['unresolved'] },
]));

const gray = (css: string, filter = 'grayscale(1)') => html(`a{display:block;padding:8px;filter:${filter};${css}}p{color:inherit}`, '<a href="/sponsors"><p>Project details</p></a>');
test('text-contrast measures text through a grayscale filter', () => auditCases('grayscale-contrast', 'text-contrast', [
  { name: 'readable text', html: gray('background:#f9f9f9;color:#213547'), expected: [] },
  // Red has too little contrast on white. The filter makes it dark gray.
  { name: 'text that the filter makes darker', html: gray('background:#fff;color:#f00'), expected: [] },
  { name: 'pale text', html: gray('background:#fff;color:#aaa'), expected: ['failed'] },
  { name: 'filter on a box without a background', html: gray('color:#213547'), expected: [] },
  { name: 'pale text in a box without a background', html: gray('color:#aaa'), expected: ['failed'] },
]));

const toned = (filter: string, css: string, back = '#fff') => html(`html{background:${back};filter:${filter}}body{margin:0}main{padding:20px;background:${back}}p{width:max-content;${css}}`, '<main><p>Orders for this month</p></main>');
test('text-contrast measures text on a page that a filter changes', () => auditCases('filtered-page', 'text-contrast', [
  { name: 'readable text', html: toned('contrast(1.2) saturate(1.1)', 'color:#345'), expected: [] },
  { name: 'pale text', html: toned('contrast(1.2) saturate(1.1)', 'color:#aaa'), expected: ['failed'] },
  // The colors have too little contrast before the filter, and enough contrast after it.
  { name: 'text that the filter makes darker', html: toned('contrast(3)', 'color:#7c7c7c'), expected: [] },
  // The colors have enough contrast before the filter, and too little contrast after it.
  { name: 'text that the filter makes paler', html: toned('contrast(3)', 'color:#7a7a7a', '#000'), expected: ['failed'] },
  { name: 'filter that makes black and white gray', html: toned('contrast(.4)', 'color:#345'), expected: ['unresolved'] },
  { name: 'see-through text', html: toned('contrast(1.2)', 'color:rgba(0,0,0,.8)'), expected: ['unresolved'] },
]));

test('a page check keeps its report when the captures reach the time limit', async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.setContent(html('main{background:repeating-linear-gradient(45deg,#fff,#eee 8px);padding:24px}small{font-size:9px}', '<main><p>Orders are ready</p><small>Updated today</small><button id="save">Save</button></main>'));
    // The check for text on text captures the page first. The captures for contrast then start late and end after the time limit.
    let captures = 0;
    const evaluateHandle = page.evaluateHandle.bind(page) as (...input: unknown[]) => Promise<unknown>;
    Object.assign(page, { evaluateHandle: async (...input: unknown[]) => {
      if (typeof input[0] === 'string' && input[0].startsWith('({ visibility:') && ++captures === 2) await new Promise(resolve => setTimeout(resolve, 6200));
      return evaluateHandle(...input);
    } });
    const report = await checkInteractions(page, { states: [{ name: 'Saved', action: 'press', key: 'Enter', selector: '#save', ready: { selector: '#save' } }] }, {}, { timeout: 6000 });
    assert.ok(report.findings.some(item => item.rule === 'font-size'));
    assert.ok(report.findings.some(item => item.rule === 'text-contrast' && item.status === 'unresolved'));
  } finally { await browser.close(); }
});

// A close button can fade its symbol and show it on hover.
const faint = (opacity: number, color = '#000') => html(`body{background:#fff}button{border:0;padding:0;background:none;color:${color};font:700 21px/1 system-ui;opacity:${opacity}}`, '<button aria-label="Close"><span aria-hidden="true">×</span></button>');
test('text-contrast measures a faint symbol of a button', () => auditCases('faint-symbol', 'text-contrast', [
  { name: 'opacity of 20%', html: faint(.2), expected: ['failed'] },
  { name: 'opacity of 10%', html: faint(.1), expected: ['unresolved'] },
]));

// The shadows cut a gap in the underline beside each letter.
const underlined = (color: string, size = 1.7) => html(`body{background:#fff}a{font-size:17px;color:${color};text-decoration:none;text-shadow:${[size, -size, size * 1.5, -size * 1.5].map(x => `#fff ${x}px 0 0`).join()};background:linear-gradient(${color},${color}) 0 92%/100% 1px no-repeat}`, '<p><a href="/guide">Project guide</a></p>');
test('text-contrast measures a link with a gap in its underline', () => auditCases('underline-gap', 'text-contrast', [
  { name: 'readable link', html: underlined('#234'), expected: [] },
  { name: 'pale link', html: underlined('#aaa'), expected: ['failed'] },
]));

const heading = (gradient: string) => html(`h1{margin:0;width:max-content;font-size:48px;line-height:60px;background:${gradient};background-clip:text;-webkit-text-fill-color:transparent}`, '<h1>Project plans</h1>');
test('text-contrast judges the letters at the end of a gradient', () => auditCases('gradient-end', 'text-contrast', [
  { name: 'dark gradient', html: heading('linear-gradient(90deg,#235,#456)'), expected: [] },
  { name: 'gradient with a pale end', html: heading('linear-gradient(90deg,#235 78%,#bdf 80%)'), expected: ['failed'] },
]));

const component = (color: string) => html('', `<field-box></field-box><script>customElements.define('field-box', class extends HTMLElement { constructor() { super(); this.attachShadow({ mode: 'open' }).innerHTML = '<style>:host{display:block;width:240px;background:linear-gradient(#fff,#eee)}input{width:100%;border:0;background:none;font:16px/32px system-ui}input::placeholder{color:${color};opacity:1}</style><div><input aria-label="Name" placeholder="Enter a name"></div>'; } })</script>`);
test('text-contrast measures a placeholder in a component', () => auditCases('component-placeholder', 'text-contrast', [
  { name: 'readable placeholder', html: component('#444'), expected: [] },
  { name: 'pale placeholder', html: component('#bbb'), expected: ['failed'] },
]));

const under = (color: string) => html(`.box{position:relative;width:240px}label{position:absolute;left:16px;top:16px;color:${color}}input{position:relative;box-sizing:border-box;width:100%;height:56px;border:0;background:rgba(0,0,0,.06)}`, '<div class="box"><label for="search">Search</label><input id="search"></div>');
test('text-contrast measures a label under a translucent field', () => auditCases('label-under-field', 'text-contrast', [
  { name: 'readable label', html: under('#333'), expected: [] },
  { name: 'pale label', html: under('rgba(0,0,0,.38)'), expected: ['failed'] },
]));

// The page adds a bar during the captures. The text then moves down.
const late = (color: string) => html(`p,input{box-sizing:border-box;margin:0;border:0;width:240px;padding:8px;background:linear-gradient(#fff,#eee);font:16px/24px system-ui;color:${color}}input::placeholder{color:${color};opacity:1}`, `<main><p>Project details</p><input aria-label="Name" placeholder="Enter a name"></main><script>const paint = CSS.highlights.set.bind(CSS.highlights); let count = 0; CSS.highlights.set = (name, value) => { if (++count === 2) document.body.insertAdjacentHTML('afterbegin', '<div style="height:52px"></div>'); return paint(name, value); };</script>`);
test('text-contrast measures text that moves during the captures', () => auditCases('late-move', 'text-contrast', [
  { name: 'readable text', html: late('#333'), expected: [] },
  { name: 'pale text', html: late('#aaa'), expected: ['failed', 'failed'] },
]));

const spots = "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='40' height='40'%3E%3Crect width='4' height='4' fill='%23eee'/%3E%3C/svg%3E\")";
const marks = (color: string) => html(`body{background:#fff ${spots}}h2{position:relative;margin:0 0 900px 24px;font:600 20px/28px system-ui;color:#222}h2 a{position:absolute;left:-24px;width:24px;opacity:.7;color:${color};text-decoration:none}h2 a::before{content:"§"}`,
  Array.from({ length: 14 }, (_, index) => `<h2 id="part-${index}">Part ${index}<a href="#part-${index}" aria-label="Part ${index}"></a></h2>`).join(''));
test('text-contrast measures small texts that are far apart on a long page', () => auditCases('far-marks', 'text-contrast', [
  { name: 'readable marks', html: marks('#000'), expected: [] },
  { name: 'pale marks', html: marks('#999'), expected: Array(14).fill('failed') },
]));

const hinted = (color: string) => html(`.field{position:relative;width:260px}input{box-sizing:border-box;width:100%;border:1px solid #777;padding:8px 12px;background:rgba(255,255,255,.3);backdrop-filter:blur(2px);font:16px/24px system-ui}input::placeholder{color:${color}}kbd{position:absolute;right:12px;top:8px;font:14px/24px system-ui;color:#222}`,
  '<div class="field"><input aria-label="Search" placeholder="Find a page"><kbd>/</kbd></div>');
test('text-contrast measures a placeholder beside a key hint in the same field', () => auditCases('hinted-placeholder', 'text-contrast', [
  { name: 'readable placeholder', html: hinted('#333'), expected: [] },
  { name: 'pale placeholder', html: hinted('rgba(54,54,54,.3)'), expected: ['failed'] },
]));

const neon = (color: string, glow: string) => html(`html{background:#0a0a0f}main{background:linear-gradient(#0a0a0f,#12121a);padding:24px}a{color:rgb(${color});text-shadow:0 0 10px rgba(${color.replaceAll(' ', ', ')}, ${glow});font:16px/24px system-ui;text-decoration:none}`, '<main><a href="/new">Release notes for version 5</a></main>');
test('text-contrast measures text with a soft glow in its own color', () => auditCases('soft-glow', 'text-contrast', [
  { name: 'readable text', html: neon('255 0 170', '.5'), expected: [] },
  { name: 'dark text', html: neon('120 20 90', '.5'), expected: ['failed'] },
]));

test('text-contrast keeps the report when the page has no time left', async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.setContent(neon('255 0 170', '.5'));
    const pending = [{ ...finding('text-contrast', 'main > a', 'contrast could not be measured', 'text contrast of at least 4.5:1', 'Review the text.'), status: 'unresolved' as const, requiredContrastRatio: 4.5 }];
    assert.deepEqual(await measureTextContrast(page, pending, performance.now() + 100), pending);
    assert.deepEqual(await measureTextContrast(page, pending), []);
  } finally { await browser.close(); }
});

// The photo has a light strip behind a small part of the text. White has a contrast of 3.2:1 on the strip, and of 4.2:1 on the strip with the full shadow.
const caption = (width: number, light: string) => html('p{margin:0;padding:0 12px;width:max-content;font:700 16px/24px Arial,sans-serif;color:#fff;text-shadow:0 0 4px rgba(80,80,80,.31)}', `<p style="background:linear-gradient(90deg,#333 ${50 - width / 2}%,${light} 0 ${50 + width / 2}%,#333 0)">Mountain lake in the morning light</p>`);
test('text-contrast accepts a small light part behind text with a shadow', () => auditCases('caption-shadow', 'text-contrast', [
  { name: 'small part with the contrast of large text', html: caption(6, '#909090'), expected: [] },
  { name: 'large light part', html: caption(40, '#c8c8c8'), expected: ['unresolved'] },
  { name: 'small white part', html: caption(6, '#fff'), expected: ['unresolved'] },
]));

test('text-contrast loads a lazy photo behind text below the window', async () => {
  const photo = (color: string) => `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="60"><rect width="300" height="60" fill="${color}"/></svg>`;
  const block = (name: string) => `<div style="position:relative;width:300px;height:60px"><img src="/${name}.svg" alt="" loading="lazy" width="300" height="60" style="position:absolute;inset:0"><p style="position:relative;margin:0;color:#fff">${name} photo</p></div>`;
  const server = createServer((request, response) => {
    const color = { '/dark.svg': '#222', '/pale.svg': '#ddd' }[request.url ?? ''];
    if (color) response.writeHead(200, { 'content-type': 'image/svg+xml' }).end(photo(color));
    else if (request.url === '/') response.writeHead(200, { 'content-type': 'text/html' }).end(html('', `<p>Photos</p><div style="height:9000px"></div>${block('dark')}${block('pale')}`));
    else response.writeHead(404).end();
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage(), { port } = server.address() as AddressInfo;
    await page.goto(`http://127.0.0.1:${port}/`);
    assert.equal(await page.evaluate(() => [...document.images].some(image => image.complete)), false);
    const { findings } = await checkPage(page);
    assert.deepEqual(findings.filter(item => item.rule === 'text-contrast').map(item => [item.status, item.background]), [['failed', '#dddddd']]);
    assert.deepEqual(await page.evaluate(() => [...document.images].map(image => image.getAttribute('loading'))), ['lazy', 'lazy']);
  } finally { await browser.close(); server.close(); }
});

// Each day label shows less than two pixels. The next label covers the rest.
const days = (step: number, inner = '') => html('.row{position:relative;height:40px;background:#fff}.day{position:absolute;top:8px;box-sizing:border-box;padding:3px;overflow:hidden;white-space:nowrap;color:#4d4d4d;font:16px/24px Arial,sans-serif}', `<div class="row">${Array.from({ length: 12 }, (_, index) => `<div class="day" style="left:${index * step}px;width:${Math.max(6, step)}px">${inner ? `<span>${index + 10}.12</span>` : `${index + 10}.12`}</div>`).join('')}</div>`);
test('text-contrast skips text that is cut to almost nothing', () => auditCases('cut-to-nothing', 'text-contrast', [
  { name: 'day labels that show two pixels', html: days(1.5), expected: [] },
  { name: 'text in an inner element', html: days(1.5, 'span'), expected: [] },
  { name: 'day labels with sufficient space', html: days(60), expected: [] },
  { name: 'pale day labels with sufficient space', html: days(60).replace('#4d4d4d', '#bbb'), expected: Array(12).fill('failed') },
]));

// Each of these texts needed its own captures before, so the time ended before the check measured all of them.
test('texts that cross other text share their captures', async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage(), screenshot = page.screenshot.bind(page);
    let captures = 0;
    page.screenshot = async options => { captures++; return screenshot(options); };
    const rows = (pale: number) => html('p{position:relative;margin:0;height:24px;white-space:pre;word-spacing:120px}i{position:absolute;left:90px;top:0;word-spacing:0}', `<div style="width:340px;background:linear-gradient(#fff,#ddd)">${Array.from({ length: 40 }, (_, row) => `<p>Total paid<i style="color:${row === pale ? '#ccc' : '#111'}">by</i></p>`).join('')}</div>`);
    const open = async () => (await checkPage(page)).findings.filter(({ rule }) => rule === 'text-contrast').map(({ selector }) => selector);
    await page.setContent(rows(-1));
    assert.deepEqual(await open(), []);
    assert.ok(captures < 40, `The check took ${captures} captures.`);
    await page.setContent(rows(7));
    const [selector, ...others] = await open();
    assert.match(selector, /p:nth-of-type\(8\) > i:nth-of-type\(1\)$/);
    assert.deepEqual(others, []);
  } finally {
    await browser.close();
  }
});

// The last column stays at the right edge. The row below the window is also covered.
const pinnedColumn = (color: string, row = '#fff', end = '#222', back = '#fff', spaces = ['0', '1200px']) => html(`.box{width:200px;overflow-x:auto}.row{position:relative;width:600px;height:40px;background:linear-gradient(#fff,#fff)}.row b{position:absolute;left:140px;top:10px;font:16px/20px Arial,sans-serif}.end{position:sticky;left:120px;width:80px;height:40px;background:${back};z-index:1}.end i{display:block;color:${end};padding:10px 20px;font:16px/20px Arial,sans-serif}`,
  spaces.map(space => `<div class="box" style="margin-top:${space}">${Array.from({ length: 4 }, () => `<div class="row"><b style="color:${color};background:${row}">42</b><div class="end"><i>Edit</i></div></div>`).join('')}</div>`).join(''));
test('text under a fixed column has the contrast of its own box', () => auditCases('pinned-column', 'text-contrast', [
  { name: 'readable text', html: pinnedColumn('#222'), expected: [] },
  { name: 'pale text', html: pinnedColumn('#bbb'), expected: Array(8).fill('unresolved') },
  { name: 'pale text in the fixed column', html: pinnedColumn('#222', '#fff', '#bbb'), expected: Array(8).fill('failed') },
  // The gradient has one color, so only the captures show which text is visible.
  { name: 'pale text above text that is not visible', html: pinnedColumn('#222', '#fff', '#bbb', 'linear-gradient(#fff,#fff)', ['1200px']), expected: Array(4).fill('failed') },
  { name: 'text on a see-through box', html: pinnedColumn('#222', '#fff8'), expected: Array(8).fill('unresolved') },
]));

// The heading starts above the page and ends after the right edge, and the cover is a drawing. The captures show no part of the heading.
test('text-contrast accepts a heading that a cover hides', () => auditCases('covered-heading', 'text-contrast', [
  { name: 'heading behind a cover', html: html('html{background:none}body{margin:0;min-height:1400px}main{position:fixed;inset:0 0 auto;height:400px}h1{position:absolute;margin:0;top:-60px;right:-40px;width:max-content;font:40px/60px Arial,sans-serif;color:#000}canvas{position:fixed;top:0;left:0;width:100%;height:100%}', '<main><h1>Make<br>wallpapers<br>for each day</h1></main><canvas></canvas><script>{const pen=document.querySelector("canvas").getContext("2d");pen.fillStyle="#e32030";pen.fillRect(0,0,300,150)}</script>'), expected: [] },
]));

// The two paints change an emoji in the same way, and black changes a dark background only a little.
test('text-contrast measures text beside an emoji and on a dark color', () => auditCases('emoji-beside-text', 'text-contrast', [
  { name: 'readable text with emoji', html: html('', '<p style="background:linear-gradient(90deg,#3b2a8c,#5b2a8c);color:#fff">\u{1F680}\u{1F4A1}\u{1F389} Release notes</p>'), expected: [] },
  { name: 'pale text with emoji', html: html('', '<p style="background:linear-gradient(90deg,#667eea,#764ba2);color:#99a">\u{1F680}\u{1F4A1}\u{1F389} Release notes</p>'), expected: ['failed'] },
  { name: 'text on a dark red box', html: html('', '<p style="background:linear-gradient(#6e110d,#73110d);color:#fff">Delete report</p>'), expected: [] },
]));

// On a busy computer, the browser can return a capture that does not show the last text color. The text then seems to have the color of its background.
test('text-contrast does not use a capture without the text color', () => auditCases('late-paint', 'text-contrast', [
  { name: 'never painted', html: html('.card{width:200px;padding:20px;background:linear-gradient(#9c9,#8c8)}p{font:16px/24px Arial,sans-serif;color:#000}', '<div class="card"><p>Seven places</p></div><script>{const replace=CSSStyleSheet.prototype.replaceSync;CSSStyleSheet.prototype.replaceSync=function(text){if(!text.includes("color:black"))replace.call(this,text)}}</script>'), expected: ['unresolved'] },
]));
