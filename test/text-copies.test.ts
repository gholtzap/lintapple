import { test } from 'node:test';
import { auditCases, html } from './audit-cases.js';

const layered = (from: string, to: string) => html(`h1{font:700 48px/1.2 sans-serif;margin:0;color:transparent;-webkit-text-fill-color:transparent;background:linear-gradient(90deg,${from},${to}),linear-gradient(#41465d,#41465d);-webkit-background-clip:text;background-clip:text}`, '<h1>Orders for today</h1>');
test('text-contrast measures text with two gradient layers', () => auditCases('layered-gradient-text', 'text-contrast', [
  { name: 'dark gradient', html: layered('#9d20f2', '#b01040'), expected: [] },
  { name: 'pale gradient', html: layered('#ddd', '#ccc'), expected: ['failed'] },
]));

const copy = (color: string) => html(`div{position:relative}h1{font:700 48px/1.2 sans-serif;margin:0}.under{-webkit-text-fill-color:transparent;background:linear-gradient(90deg,#9d20f2,#b01040),linear-gradient(#41465d,#41465d);-webkit-background-clip:text;background-clip:text}.over{position:absolute;inset:0;color:${color}}.over span{-webkit-text-fill-color:transparent}`,
  '<div><h1 class="under" aria-hidden="true">Orders for today</h1><h1 class="over"><span>Orders</span> for <span>today</span></h1></div>');
test('text-contrast does not use a copy of the text as its background', () => auditCases('text-copy', 'text-contrast', [
  { name: 'dark copy', html: copy('#242736'), expected: [] },
]));

const code = (color: string) => html(`pre{width:200px;margin:0;padding:12px;overflow:auto;font:14px/20px monospace;color:#f8f8f2;background:linear-gradient(#21221d 50%,#272822 50%) 0 0/40px 40px content-box,#21221d}b{font-weight:400;color:${color}}`,
  '<pre tabindex="0"><b>let</b> one\n<b>let</b> two\n<b>let</b> three\nconst orders = await loadOrders(); <b>let</b> four // The kitchen sends each order to its table as soon as it is ready <b>let</b> five</pre>');
test('text-contrast gives hidden code the result of the visible code', () => auditCases('scrolled-code', 'text-contrast', [
  { name: 'readable', html: code('#e6db74'), expected: [] },
  { name: 'dark on dark', html: code('#75715e'), expected: ['failed', 'failed', 'failed', 'failed', 'failed'] },
]));

// Each word of the copy makes a pair with the text below it. The smaller collision must still be found.
const words = Array.from({ length: 70 }, () => 'Orders');
const colliding = (bodies: string) => html('.stack{position:relative}.stack p{margin:0;font:28px/36px sans-serif}.stack p+p{position:absolute;inset:0}.menu p{margin:0;font:14px/20px sans-serif}.menu p+p{position:relative;top:-20px;left:4px}', `<div class="stack"><p>${words.join(' ')}</p><p>${words.map(word => `<span>${word}</span>`).join(' ')}</p></div>${bodies}`);
test('text-overlap skips a copy and finds the other collision', () => auditCases('copy-collision', 'text-overlap', [
  { name: 'copy only', html: colliding(''), expected: [] },
  { name: 'copy and collision', html: colliding('<div class="menu"><p>Kitchen</p><p>Delivery</p></div>'), expected: ['failed'] },
]));

const near = (top: number) => html(`p{margin:0;font:16px/22px sans-serif}p+p{position:relative;top:${top}px;left:4px}`, '<p>Create new menu</p><p>Show all items</p>');
test('text-overlap finds a partial collision, but not lines that only touch', () => auditCases('partial-collision', 'text-overlap', [
  { name: 'a third of the letters', html: near(-15), expected: ['failed'] },
  { name: 'close lines', html: near(-7), expected: [] },
  { name: 'descenders that reach into the accents below', html: html('p{font:28px/28px sans-serif;margin:-4px 0 0}h1{font:64px/64px sans-serif;margin:0}', '<h1>gypgypgyp</h1><p>ÅÉÍÅÉÍÅÉÍÅÉÍ</p>'), expected: [] },
]));
