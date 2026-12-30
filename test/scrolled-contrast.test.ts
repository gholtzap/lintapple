import { test } from 'node:test';
import { auditCases, html } from './audit-cases.js';

const failed = 'failed' as const, unresolved = 'unresolved' as const;
// The second cell starts outside the scroll region.
const region = (css: string, cell = 'Billing') => html(`.region{width:200px;overflow-x:auto;background:white}.row{display:flex;width:900px}.row>*{flex:0 0 450px}${css}`, `<div class="region"><div class="row"><p>Orders</p><p class="far">${cell}</p></div></div>`);
test('text-contrast measures text that is scrolled out of a local region', () => auditCases('scrolled-contrast', 'text-contrast', [
  { name: 'readable text', html: region(''), expected: [] },
  { name: 'faint text', html: region('.far{color:#aaa}'), expected: [failed] },
  { name: 'dark text on a dark cell', html: region('.far{background:#222}'), expected: [failed] },
  { name: 'light text on a dark cell', html: region('.far{background:#222;color:white}'), expected: [] },
  { name: 'translucent cell over a dark region', html: region('.region{background:#000}.row{color:white}.far{background:rgba(255,255,255,.9)}'), expected: [failed] },
  { name: 'text below a vertical region', html: html('.region{height:60px;overflow-y:auto}.far{margin-top:200px;color:#aaa}', '<div class="region"><p>Orders</p><p class="far">Billing</p></div>'), expected: [failed] },
  { name: 'image background', html: region('.far{background-image:linear-gradient(#fff,#000)}'), expected: [unresolved] },
  { name: 'covered text', html: region('.far{position:relative}.far i{position:absolute;inset:0;background:#111}', 'Billing<i></i>'), expected: [unresolved] },
]));

const beside = (css: string) => html(`main{position:relative;background:white}p,aside{margin:0;width:300px}aside{position:absolute;top:0;left:20px;height:40px}${css}`, '<main><p>Orders for this month</p><aside></aside></main>');
test('text-contrast measures text below a transparent box', () => auditCases('overlapped-contrast', 'text-contrast', [
  { name: 'readable text', html: beside(''), expected: [] },
  { name: 'faint text', html: beside('p{color:#aaa}'), expected: [failed] },
  { name: 'faint text that leaves a box of the same color', html: beside('p{width:60px;white-space:nowrap;background:white;color:#aaa}'), expected: [failed] },
  { name: 'text below a dark translucent box', html: beside('aside{left:60px;background:rgba(0,0,0,.8)}'), expected: [failed] },
]));
