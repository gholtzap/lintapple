import { test } from 'node:test';
import { auditCases, html } from './audit-cases.js';

// A short list fades its last row above a control that shows the other rows.
const list = (fade: string, control = '<button>See more</button>') => html('.list{height:36px;overflow:hidden}.end{position:relative;margin-top:-16px;height:32px;padding-top:16px;' + fade + '}', `<div><div class="list"><p>Change your orders</p><p>Read your orders</p></div><div class="end">${control}</div></div>`);
const gradient = 'background:linear-gradient(transparent,white 50%)';
test('content-clipping accepts a last row that fades above a control', () => auditCases('short-list', 'content-clipping', [
  { name: 'row that fades', html: list(gradient), expected: [] },
  { name: 'row without a fade', html: list(''), expected: ['failed'] },
  { name: 'fade without a control', html: list(gradient, ''), expected: ['failed'] },
]));
test('text-contrast ignores a row that fades above a control', () => auditCases('short-list-contrast', 'text-contrast', [
  { name: 'row that fades', html: list(gradient), expected: [] },
]));

// Each entry starts with a separator. The box hides the separator of the first entry in each line.
const entries = (mark: string, shift = 15) => html(`.box{overflow:hidden;width:260px}.row{display:flex;flex-wrap:wrap;margin-left:-${shift}px}.row span::before{content:"${mark}";display:inline-block;width:15px;text-align:center}`, '<div class="box"><div class="row"><span>Order support</span></div></div>');
test('content-clipping accepts a hidden separator at the start of a line', () => auditCases('line-separator', 'content-clipping', [
  { name: 'hidden separator', html: entries('|'), expected: [] },
  { name: 'hidden number', html: entries('7'), expected: ['failed'] },
  { name: 'cut text after the separator', html: entries('|', 30), expected: ['failed'] },
]));

// The label is higher than its button. In a box without a width, the clipping check already reports the button.
const narrow = (width: string) => html(`.area{overflow:hidden;width:${width}}button{height:28px;width:80px;background:#ddd;border:0}`, '<div class="area"><button>Create a new process</button></div>');
test('content-overflow ignores a control that its container cuts off', () => auditCases('cut-off-control', 'content-overflow', [
  { name: 'visible button', html: narrow('200px'), expected: ['failed'] },
  { name: 'button in a box without a width', html: narrow('0'), expected: [] },
]));
