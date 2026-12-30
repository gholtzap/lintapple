import { test } from 'node:test';
import { auditCases, html } from './audit-cases.js';

const panel = (css: string, body: string) => html(`.panel{width:120px;height:160px;overflow:hidden;white-space:nowrap}.wide{display:block;width:max-content}${css}`, `<div class="panel">${body}</div>`);
test('content-clipping reports a cut element once', () => auditCases('one-clipping-cause', 'content-clipping', [
  { name: 'heading with a link', html: panel('', '<h2 class="wide">Orders for the last month <a href="/all">Show all orders</a></h2>'), expected: ['failed'] },
  { name: 'link that is cut more than the heading', html: panel('.wide{width:140px}', '<h2 class="wide">Orders for March<br><a href="/all">Show all orders of the last twelve months</a></h2>'), expected: ['failed'] },
  { name: 'two cut lines', html: panel('', '<p class="wide">Orders for the last month</p><p class="wide">Returns for the last month</p>'), expected: ['failed', 'failed'] },
  { name: 'cut link in a heading that fits', html: panel('', '<h2>Orders<br><a href="/all">Show all orders of the last month</a></h2>'), expected: ['failed'] },
]));

test('horizontal-overflow includes the margin of a reported box', () => auditCases('overflow-margin', 'horizontal-overflow', [
  { name: 'wide box with a margin', html: html('.box{display:inline-block;width:1500px;margin:0 40px;background:#eee}', '<div class="box">Orders</div>'), expected: [] },
]));

test('viewport-bounds reports a wide box with a margin', () => auditCases('overflow-margin-box', 'viewport-bounds', [
  { name: 'wide box with a margin', html: html('.box{display:inline-block;width:1500px;margin:0 40px;background:#eee}', '<div class="box">Orders</div>'), expected: ['failed'] },
]));

test('control-state reports a child with a wrong role once', () => auditCases('one-wrong-child', 'control-state', [
  { name: 'progress bar in a row group of a table', html: html('', '<div role="table" aria-label="Orders"><div role="rowgroup"><div role="progressbar" aria-label="Loading orders" aria-valuenow="20"></div><div role="row"><span role="cell">Order 1</span></div></div></div>'), expected: ['failed'] },
  { name: 'two tables with a progress bar', html: html('', ['Orders', 'Returns'].map(name => `<div role="table" aria-label="${name}"><div role="progressbar" aria-label="Loading ${name}" aria-valuenow="20"></div><div role="row"><span role="cell">Item 1</span></div></div>`).join('')), expected: ['failed', 'failed'] },
]));

test('text-contrast leaves overlapping text to text-overlap', () => auditCases('overlap-contrast', 'text-contrast', [
  { name: 'text on other text', html: html('.under,.over{position:absolute;top:40px;left:24px;font-size:20px}', '<p class="under">Orders for this month</p><p class="over">Returns for this month</p>'), expected: [] },
]));

const player = (css: string) => html(`.player{position:relative;width:300px;height:120px;overflow:hidden;background:#111;color:#fff}.controls{position:absolute;left:0;width:100%;height:32px;${css}`, '<div class="player"><div class="controls"><span>00:43</span></div></div>');
test('content-clipping skips controls that wait outside their box', () => auditCases('waiting-controls', 'content-clipping', [
  { name: 'controls that a state class moves in', html: player('bottom:-35px}.player.hud .controls{bottom:0}'), expected: [] },
  { name: 'controls without an open state', html: player('bottom:-35px}'), expected: ['failed'] },
  { name: 'controls that are partly cut', html: player('bottom:-16px}.player.hud .controls{bottom:0}'), expected: ['failed'] },
]));
