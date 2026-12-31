import { test } from 'node:test';
import { auditCases, html } from './audit-cases.js';

const fade = (from: number, to: number, body = '<p>Orders are ready</p>', css = '') => html(`#text{color:#34495e;opacity:${from}}${css}`, `<div id="text">${body}</div>
  <script>const start = performance.now(), text = document.querySelector('#text');
  const step = () => { const part = Math.min(1, (performance.now() - start) / 900); text.style.opacity = ${from} + (${to} - ${from}) * part; if (part < 1) requestAnimationFrame(step); }; step();</script>`);
test('text-contrast waits for text that a script fades', () => auditCases('fading-text', 'text-contrast', [
  { name: 'fade to full color', html: fade(.2, 1), expected: [] },
  { name: 'fade to a pale color', html: fade(.1, .4), expected: ['failed'] },
  { name: 'pale text without a fade', html: fade(.4, .4), expected: ['failed'] },
  { name: 'fade without an end', html: html('#text{color:#34495e}', '<div id="text"><p>Orders are ready</p></div><script>const text = document.querySelector("#text"); const step = () => { text.style.opacity = .3 + .1 * Math.sin(performance.now() / 150); requestAnimationFrame(step); }; step();</script>'), expected: ['unresolved'] },
]));

const link = (css: string) => html(`a{color:#000;text-decoration:none}a::before{content:"Section 1";color:#005a9c}${css}`, '<p><a href="#one" aria-label="Section 1"></a></p>');
test('text-contrast measures generated text with opacity', () => auditCases('faded-generated-text', 'text-contrast', [
  { name: 'readable', html: link('a{opacity:.95}'), expected: [] },
  { name: 'pale', html: link('a{opacity:.5}'), expected: ['failed'] },
  { name: 'pale parent', html: link('p{opacity:.5}'), expected: ['failed'] },
  { name: 'background inside the faded group', html: link('a{opacity:.5;background:#fff}'), expected: ['unresolved'] },
]));

const logo = `url('data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="25" height="200"><rect width="25" height="200" fill="red"/></svg>')`;
const page = (css: string) => html(`body{padding-left:60px;background:#fff ${logo} no-repeat fixed 0 0 / 25px auto}${css}`, '<p>Orders are ready</p><ol><li>Orders</li></ol>');
test('text-contrast ignores a fixed image beside the text', () => auditCases('fixed-image', 'text-contrast', [
  { name: 'dark text and marker', html: page(''), expected: [] },
  { name: 'pale text and marker', html: page('p,li{color:#bbb}'), expected: ['failed', 'failed', 'failed'] },
]));

test('text-contrast skips a transparent field behind drawn text', () => auditCases('formula-field', 'text-contrast', [
  { name: 'the page draws the text', html: html('.box{position:relative;height:40px;width:300px;background:#061838;color:#fff}input,span{position:absolute;inset:0;border:0;background:none;font-size:18px}input{color:transparent;caret-color:#fff}', '<div class="box"><span>x / 3</span><input aria-label="Formula" value="x / 3"></div>'), expected: [] },
]));

const corner = (css: string) => html(`#nav{position:fixed;left:0;bottom:0;margin:0;height:40px}#nav a{display:block;background:#fff;border:1px solid #707070;color:#555;font-size:20px;line-height:28px;width:38px;box-sizing:border-box}${css}`, '<main>Orders</main><p id="nav"><a href="#top" aria-label="Contents"><span>↑</span></a></p>');
test('viewport-bounds allows extra space below a corner button', () => auditCases('corner-button', 'viewport-bounds', [
  { name: 'extra space', html: corner('#nav a{padding:4px 4px 50px}'), expected: [] },
  { name: 'equal space', html: corner('#nav a{padding:16px 4px}'), expected: ['failed'] },
  { name: 'panel that is too tall', html: html('#panel{position:fixed;left:0;top:0;margin:0;width:300px;height:1000px;background:#fff;border:1px solid #707070}', '<main>Orders</main><div id="panel"><p>Order details</p></div>'), expected: ['failed'] },
  { name: 'cut text', html: corner('#nav{height:16px}#nav a{padding:4px 4px 50px}'), expected: ['failed'] },
]));
