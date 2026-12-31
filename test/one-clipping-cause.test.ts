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

test('control-state allows a name on a group of text without a role', () => auditCases('named-group', 'control-state', [
  { name: 'group with text', html: html('', '<div aria-label="Survey links"><a href="/a">Paper list</a></div>'), expected: [] },
  { name: 'name without text', html: html('div{width:20px;height:20px;background:#222}', '<div aria-label="Online"></div>'), expected: ['failed'] },
]));

test('control-state reports a child with a wrong role once', () => auditCases('one-wrong-child', 'control-state', [
  { name: 'progress bar in a row group of a table', html: html('', '<div role="table" aria-label="Orders"><div role="rowgroup"><div role="progressbar" aria-label="Loading orders" aria-valuenow="20"></div><div role="row"><span role="cell">Order 1</span></div></div></div>'), expected: ['failed'] },
  { name: 'two tables with a progress bar', html: html('', ['Orders', 'Returns'].map(name => `<div role="table" aria-label="${name}"><div role="progressbar" aria-label="Loading ${name}" aria-valuenow="20"></div><div role="row"><span role="cell">Item 1</span></div></div>`).join('')), expected: ['failed', 'failed'] },
]));

test('text-contrast leaves overlapping text to text-overlap', () => auditCases('overlap-contrast', 'text-contrast', [
  { name: 'text on other text', html: html('.under,.over{position:absolute;top:40px;left:24px;font-size:20px}', '<p class="under">Orders for this month</p><p class="over">Returns for this month</p>'), expected: [] },
]));

const player = (css: string) => html(`.player{position:relative;width:300px;height:120px;overflow:hidden;background:#111;color:#fff}.controls{position:absolute;left:0;width:100%;height:32px;${css}`, '<div class="player"><div class="controls"><span>00:43</span></div></div>');
const sidebar = (css: string) => html(`nav{position:relative;width:230px;height:300px;overflow:hidden}a{position:absolute;top:10px;left:20px;white-space:nowrap;${css}}a:focus{transform:none}`, '<nav><a href="#main">Skip to content</a><p>Orders</p></nav><main id="main">Orders</main>');
test('content-clipping skips a skip link above its box', () => auditCases('waiting-skip-link', 'content-clipping', [
  { name: 'link above the page', html: sidebar('transform:translateY(-100px)'), expected: [] },
  { name: 'link cut by the box', html: sidebar('transform:translateY(-20px)'), expected: ['failed'] },
]));

test('content-clipping skips controls that wait outside their box', () => auditCases('waiting-controls', 'content-clipping', [
  { name: 'controls that a state class moves in', html: player('bottom:-35px}.player.hud .controls{bottom:0}'), expected: [] },
  { name: 'controls without an open state', html: player('bottom:-35px}'), expected: ['failed'] },
  { name: 'controls that are partly cut', html: player('bottom:-16px}.player.hud .controls{bottom:0}'), expected: ['failed'] },
]));

const nested = (turn: string, width = 90) => html('', `<svg width="340" height="200" role="img" aria-label="Keyboard"><g transform="${turn}"><svg x="60" y="40" width="${width}" height="40"><g><text x="5" y="25" font-size="16"><tspan>Escape</tspan></text></g></svg></g></svg>`);
test('content-clipping uses the view of a nested svg', () => auditCases('nested-svg-clipping', 'content-clipping', [
  { name: 'text inside the view', html: nested(''), expected: [] },
  { name: 'text inside a turned view', html: nested('rotate(11)'), expected: [] },
  { name: 'text wider than the view', html: nested('', 30), expected: ['failed'] },
  { name: 'text wider than a turned view', html: nested('rotate(11)', 30), expected: ['failed'] },
]));

const badges = (gap: number) => html('body{margin:20px}a{line-height:10px;font-size:10px}img{width:34px;height:18px;vertical-align:-6px}div{height:18px}', ['en', 'de'].map(name => `<div style="margin-bottom:${gap}px"><a href="/${name}"><img alt="${name}" src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='34' height='18'/%3E"></a></div>`).join(''));
test('target-size measures an image that is taller than its link', () => auditCases('image-target', 'target-size', [
  { name: 'close images', html: badges(2), expected: ['failed', 'failed'] },
  { name: 'images with space', html: badges(20), expected: [] },
]));
