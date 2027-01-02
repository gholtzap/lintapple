import { test } from 'node:test';
import { auditCases, html } from './audit-cases.js';

const panel = (css: string, body: string) => html(`.panel{width:120px;height:160px;overflow:hidden;white-space:nowrap}.wide{display:block;width:max-content}${css}`, `<div class="panel">${body}</div>`);
test('content-clipping reports a cut element once', () => auditCases('one-clipping-cause', 'content-clipping', [
  { name: 'heading with a link', html: panel('', '<h2 class="wide">Orders for the last month <a href="/all">Show all orders</a></h2>'), expected: ['failed'] },
  { name: 'link that is cut more than the heading', html: panel('.wide{width:140px}', '<h2 class="wide">Orders for March<br><a href="/all">Show all orders of the last twelve months</a></h2>'), expected: ['failed'] },
  { name: 'two cut lines', html: panel('', '<p class="wide">Orders for the last month</p><p class="wide">Returns for the last month</p>'), expected: ['failed', 'failed'] },
  { name: 'cut link in a heading that fits', html: panel('', '<h2>Orders<br><a href="/all">Show all orders of the last month</a></h2>'), expected: ['failed'] },
]));

const section = (css: string, attributes = '') => html(`.body{height:0;overflow:hidden}${css}`, `<div class="card"><h2>Delivery</h2><div class="body" ${attributes}><p>Orders arrive in two days.</p></div></div>`);
// The padding of the logo pushes its text out of the box. A screen reader reads the text.
const picture = 'url("data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%22120%22 height=%2240%22%3E%3Crect width=%22120%22 height=%2240%22 fill=%22%23c74634%22/%3E%3C/svg%3E")';
const logo = (css: string, text = 'Acme') => html(`a{display:block;box-sizing:border-box;width:120px;height:40px;overflow:hidden;white-space:nowrap;line-height:20px;color:#fff;background:#c74634;${css}}`, `<a href="/">${text}</a>`);
test('content-clipping skips the text of a logo that shows a picture', () => auditCases('logo-text', 'content-clipping', [
  { name: 'text beside the picture', html: logo(`padding-left:120px;background-image:${picture}`), expected: [] },
  { name: 'text below the picture', html: logo(`padding-top:40px;background-image:${picture}`), expected: [] },
  { name: 'box without a picture', html: logo('padding-left:120px'), expected: ['failed'] },
  { name: 'picture behind text with a cut line', html: logo(`background-image:${picture}`, 'Acme<br>Orders<br>Returns'), expected: ['failed'] },
]));
// The box shows an icon. Its text comes into view while the pointer is on the box.
const feed = (rule: string, css = 'max-width:16px') => html(`div{width:300px}a{display:flex;gap:4px;overflow:hidden;white-space:nowrap;color:#234;${css}}i{flex:none;width:16px;height:16px;background:#c50}span{flex:none}${rule}`, '<div><a href="/feed"><i></i><span>Subscribe to comments</span></a></div>');
test('content-clipping skips text that a box shows while the pointer is on it', () => auditCases('hover-text', 'content-clipping', [
  { name: 'box that opens', html: feed('a:hover{max-width:100%}'), expected: [] },
  { name: 'box in an area with the pointer', html: feed('div:hover a{max-width:none}'), expected: [] },
  { name: 'box that stays closed', html: feed('a:hover{color:#000}'), expected: ['failed'] },
  { name: 'box that opens too little', html: feed('a:hover{max-width:60px}'), expected: ['failed'] },
  { name: 'box in an area that is too small', html: feed('div{width:90px}a:hover{max-width:100%}'), expected: ['failed'] },
  { name: 'box that cuts a part of the text', html: feed('a:hover{max-width:100%}', 'max-width:80px'), expected: ['failed'] },
]));
test('content-clipping skips a closed section', () => auditCases('closed-section', 'content-clipping', [
  { name: 'rule for the open state', html: section('.card.open .body{height:auto}'), expected: [] },
  { name: 'size transition', html: section('.body{transition:height .2s}'), expected: [] },
  { name: 'closed grid row', html: html('.row{display:grid;grid-template-rows:0fr}.row.open{grid-template-rows:1fr}.row>div{min-height:0;overflow:hidden}', '<div class="row"><div><p>Orders arrive in two days.</p></div></div>'), expected: [] },
  { name: 'closed grid row in a selected line', html: html('.row{cursor:pointer}.row>span{display:grid;grid-template-rows:0fr}.row.on>span{grid-template-rows:1fr}i{min-height:0;overflow:hidden}', '<div class="row">Format<span><i>The version of the format.</i></span></div>'), expected: [] },
  { name: 'grid row without an open state', html: html('.row>span{display:grid;grid-template-rows:0fr}i{min-height:0;overflow:hidden}', '<div class="row">Format<span><i>The version of the format.</i></span></div>'), expected: ['failed'] },
  { name: 'no way to open', html: section(''), expected: ['failed'] },
  { name: 'section that is closed while a class is missing', html: html('.card:not(.open) .body{height:0;overflow:hidden}', '<div class="card"><h2>Delivery</h2><div class="body"><p>Orders arrive in two days.</p></div></div>'), expected: [] },
  { name: 'line box that is too low while a class is missing', html: html('.card:not(.open) .body{height:9px;overflow:hidden}', '<div class="card"><h2>Delivery</h2><div class="body"><p>Orders arrive in two days.</p></div></div>'), expected: ['failed'] },
  { name: 'menu that is closed on a small screen', html: html('@media(max-width:3000px){.menu{height:0;overflow:hidden}}', '<button>Menu</button><div class="menu"><p>Orders</p></div>'), expected: [] },
  { name: 'box that is closed from a width', html: html('@media(min-width:10px){.menu{height:0;overflow:hidden}}', '<button>Menu</button><div class="menu"><p>Orders</p></div>'), expected: ['failed'] },
  { name: 'rule that keeps the section closed', html: section('.card.open .body{height:0}'), expected: ['failed'] },
  { name: 'section that shows a part of its text', html: section('.body{height:10px}.card.open .body{height:auto}'), expected: ['failed'] },
]));

const skip = (css: string) => html(`.skip{position:absolute;left:0;top:0;width:2px;height:40px;padding:0;border:1px solid transparent;overflow:hidden;white-space:nowrap}${css}`, '<button class="skip">Layers list</button><p>Orders</p>');
test('content-clipping skips a button that grows when it has focus', () => auditCases('skip-button', 'content-clipping', [
  { name: 'width on focus', html: skip('.skip:focus{width:100%}'), expected: [] },
  { name: 'color on focus', html: skip('.skip:focus{color:#024}'), expected: ['failed'] },
]));

const grid = (bar: string) => html('.grid{position:relative;width:200px;height:60px;overflow:hidden}.row{width:max-content;white-space:nowrap}.bar{position:absolute;left:0;bottom:0;width:200px;height:10px;opacity:0}', `<div class="grid"><div class="row">Order number, customer, delivery date, and total</div>${bar}</div>`);
test('content-clipping skips text that a drawn scrollbar brings into view', () => auditCases('drawn-scrollbar', 'content-clipping', [
  { name: 'scrollbar with a class', html: grid('<div class="bar grid-scrollbar-h"></div>'), expected: [] },
  { name: 'scrollbar with a role', html: grid('<div class="bar" role="scrollbar" aria-valuenow="0" aria-controls="x"></div>'), expected: [] },
  { name: 'scrollbar for the other direction', html: grid('<div class="grid-scrollbar-v" style="position:absolute;right:0;top:0;width:10px;height:60px"></div>'), expected: ['failed'] },
  { name: 'scrollbar away from the edge', html: grid('<div class="bar grid-scrollbar-h" style="bottom:20px"></div>'), expected: ['failed'] },
  { name: 'hidden scrollbar', html: grid('<div class="bar grid-scrollbar-h" style="display:none"></div>'), expected: ['failed'] },
  { name: 'no scrollbar', html: grid(''), expected: ['failed'] },
]));

// An editor draws its lines and its line numbers in two columns. One scrollbar at the side moves both.
const editor = (bar: string, inner = '240px') => html('.editor{position:relative;width:300px;height:96px;overflow:hidden;font:14px/24px monospace}.numbers{position:absolute;left:0;top:0;bottom:0;width:40px;overflow:hidden}.scrollbar-v{position:absolute;right:0;top:0;bottom:0;width:16px;overflow-x:hidden;overflow-y:scroll}',
  `<div class="editor"><div class="numbers">${Array.from({ length: 6 }, (_, index) => `<div>${index + 10}</div>`).join('')}</div>${bar}</div>`.replace('INNER', inner));
const side = (css = '') => `<div class="scrollbar-v" style="${css}"><div style="width:1px;height:INNER"></div></div>`;
test('content-clipping accepts line numbers that the scrollbar of an editor moves', () => auditCases('editor-scrollbar', 'content-clipping', [
  { name: 'scrollbar at the other side', html: editor(side()), expected: [] },
  { name: 'scrollbar that cannot scroll', html: editor(side(), '60px'), expected: ['failed', 'failed'] },
  { name: 'scrollbar of a lower part', html: editor(side('top:40px')), expected: ['failed', 'failed'] },
  { name: 'no scrollbar', html: editor(''), expected: ['failed', 'failed'] },
]));

// The header and the rows of a table are in two boxes. A script gives the header the scroll position of the rows.
const table = (rows: string, width = 900) => html(`.table{width:300px}.head{overflow:hidden}.rows{height:60px;overflow:auto}.line{display:flex}.line span{flex:none;width:150px}${rows}`,
  `<div class="table"><div class="head"><div class="line" style="width:900px">${['Order', 'Customer', 'Status'].map(name => `<span>${name}</span>`).join('')}</div></div><div class="rows"><div class="line" style="width:${width}px"><span>1204</span><span>Ada</span></div></div></div>`);
test('content-clipping accepts a table header that moves with its rows', () => auditCases('moving-header', 'content-clipping', [
  { name: 'rows that scroll', html: table(''), expected: [] },
  { name: 'table in a box that fits', html: table('').replace('<div class="table">', '<div style="width:320px;overflow:hidden"><div class="table">') + '</div>', expected: [] },
  { name: 'table that an outer box cuts', html: table('').replace('<div class="table">', '<div style="width:200px;overflow:hidden"><div class="table">') + '</div>', expected: ['failed', 'failed'] },
  { name: 'rows that do not scroll', html: table('.rows{overflow:hidden}'), expected: ['failed'] },
  { name: 'rows with another width', html: table('', 600), expected: ['failed'] },
  { name: 'rows at another place', html: table('.rows{margin-left:40px}'), expected: ['failed'] },
]));

const tabs = (before: string, after: string, css = '') => html(`.tabs{display:flex;width:260px}.arrow{flex:none;width:20px;height:40px;cursor:pointer}.view{width:220px;overflow:hidden}.list{display:flex;width:360px}.list span{flex:none;width:120px}${css}`,
  `<div class="tabs">${before}<div class="view"><div class="list" role="tablist" aria-label="Views"><span role="tab" aria-selected="true" tabindex="0">Orders</span><span role="tab" aria-selected="false" tabindex="-1">Returns</span><span role="tab" aria-selected="false" tabindex="-1">Customers</span></div></div>${after}</div>`);
test('content-clipping accepts tabs that two arrows move', () => auditCases('tab-arrows', 'content-clipping', [
  { name: 'arrow at each end', html: tabs('<div class="arrow">‹</div>', '<div class="arrow">›</div>'), expected: [] },
  { name: 'arrow at one end', html: tabs('<div style="width:20px"></div>', '<div class="arrow">›</div>'), expected: ['failed'] },
  { name: 'icons that a user cannot press', html: tabs('<div class="arrow">‹</div>', '<div class="arrow">›</div>', '.arrow{cursor:auto}'), expected: ['failed'] },
  { name: 'words beside the tabs', html: tabs('<div class="arrow">A</div>', '<div class="arrow">B</div>'), expected: ['failed'] },
]));

test('content-clipping accepts a hidden copy of the page title', () => auditCases('hidden-title', 'content-clipping', [
  { name: 'page name in a box without a height', html: html('', '<div style="height:0;overflow:hidden">Regression</div><p>Orders</p>'), expected: [] },
  { name: 'other text in a box without a height', html: html('', '<div style="height:0;overflow:hidden">Regressions of March</div><p>Orders</p>'), expected: ['failed'] },
  { name: 'page name that is cut in half', html: html('', '<div style="height:10px;overflow:hidden">Regression</div><p>Orders</p>'), expected: ['failed'] },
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
  { name: 'controls that are partly cut', html: player('bottom:-20px}.player.hud .controls{bottom:0}'), expected: ['failed'] },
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

const codes = (gap: number) => html('ul{margin:0;padding:0;list-style:none}li{line-height:18px}a{font-size:16px}code{font-size:14px;padding:3px 6px;background:#eee}', `<ul>${['addButton', 'editButton'].map(name => `<li style="margin-bottom:${gap}px"><a href="/${name}"><code>${name}</code></a></li>`).join('')}</ul>`);
test('target-size measures a link around code that is taller than its line', () => auditCases('code-target', 'target-size', [
  { name: 'close links', html: codes(2), expected: ['failed', 'failed'] },
  { name: 'links with space', html: codes(20), expected: [] },
]));

const edit = (css: string, icon = '') => html(`a{display:inline-block;padding:8px}${css}`, `<a href="/edit"><i${icon}></i></a>`);
test('accessible-name reads the words that CSS adds to a link', () => auditCases('generated-name', 'accessible-name', [
  { name: 'words after the icon', html: edit('i::before{content:"\\f044"}a::after{content:"Edit this page"}'), expected: [] },
  { name: 'icon only', html: edit('i::before{content:"\\f044"}'), expected: ['failed'] },
  { name: 'section sign', html: edit('i::before{content:"§"}'), expected: [] },
  { name: 'empty text', html: edit('i::before{content:"\\200b";padding:4px}'), expected: ['failed'] },
  { name: 'words that are hidden from screen readers', html: edit('i::before{content:"Edit this page"}', ' aria-hidden="true"'), expected: ['failed'] },
  { name: 'words that do not show', html: edit('i::before{content:"\\f044"}a::after{content:"Edit this page";display:none}'), expected: ['failed'] },
]));

const pager = (above: number, words: [string, string], css = '') => html(`footer{font:14px/16px system-ui}div{height:${above}px}${css}`,
  `<p>Guides</p><div></div><footer><a href="/a"><span><span>←</span><span>→</span></span>\n<span><span>${words[0]}</span>\n<span></span></span></a><a href="/b"><span><span>${words[1]}</span>\n<span></span></span><span><span>→</span><span>←</span></span></a></footer>`);
test('target-size gives links below the window the same spacing exception', () => auditCases('pager-target', 'target-size', [
  { name: 'wide links in the window', html: pager(0, ['Previous guide', 'Next guide']), expected: [] },
  { name: 'wide links below the window', html: pager(3000, ['Previous guide', 'Next guide']), expected: [] },
  { name: 'close links below the window', html: pager(3000, ['Previous guide', 'Next guide'], 'footer a{display:block}'), expected: ['failed', 'failed'] },
  { name: 'close links in the window', html: pager(0, ['Previous guide', 'Next guide'], 'footer a{display:block}'), expected: ['failed', 'failed'] },
  { name: 'links in lines with space', html: pager(0, ['Previous guide', 'Next guide'], 'footer a{display:block;margin-bottom:12px}'), expected: [] },
]));

const wheel = (list: string, selected = 0) => html('.wheel{position:relative;width:240px;height:120px;overflow:hidden}.list{position:absolute;left:0;right:0}.list div{line-height:20px;text-align:center}.fade{position:absolute;left:0;right:0;bottom:0;height:48px;background:linear-gradient(0deg,#fff 10%,rgba(255,255,255,.7))}',
  `<div class="wheel"><div class="list" role="listbox" aria-label="Weight" tabindex="0" ${list}>${Array.from({ length: 12 }, (_, i) => `<div role="option" aria-selected="${i === selected}">${i * 10} kg</div>`).join('')}</div><div class="fade"></div></div>`);
test('content-clipping accepts the rows of a wheel that a script turns', () => auditCases('wheel-rows', 'content-clipping', [
  { name: 'wheel with its selected row in view', html: wheel('style="top:50px"'), expected: [] },
  { name: 'list that no script moves', html: wheel(''), expected: Array.from({ length: 6 }, () => 'failed' as const) },
]));
test('text-contrast measures the row of a wheel without the fade', () => auditCases('wheel-contrast', 'text-contrast', [
  { name: 'readable rows', html: wheel('style="top:50px"'), expected: [] },
  { name: 'pale rows in view', html: wheel('style="top:50px;color:#bbb"'), expected: Array.from({ length: 4 }, () => 'failed' as const) },
]));

const named = (path: string) => html(`.name{position:absolute;overflow:hidden;width:20px;height:10px;clip-path:${path}}`, '<a href="/share">+<span class="name">Share this page</span></a>');
test('content-clipping skips text that an empty polygon hides', () => auditCases('empty-polygon', 'content-clipping', [
  { name: 'polygon with one place', html: named('polygon(0 0,0 0,0 0)'), expected: [] },
  { name: 'polygon that is a line', html: named('polygon(0 0,100% 0,50% 0)'), expected: [] },
  { name: 'polygon with an area', html: named('polygon(0 0,100% 0,100% 100%,0 100%)'), expected: ['failed'] },
]));

const banner = (transform: string) => html(`.page{position:relative;overflow:hidden;height:300px}.sale{position:absolute;top:0;left:0;right:0;margin:0;height:40px;transform:${transform}}`, '<div class="page"><p class="sale">20% off, until Sunday</p></div>');
test('content-clipping skips a banner that waits above its page', () => auditCases('waiting-banner', 'content-clipping', [
  { name: 'banner moved by its own height', html: banner('translateY(-100%)'), expected: [] },
  { name: 'banner that is half visible', html: banner('translateY(-14px)'), expected: ['failed'] },
]));

const amount = (attributes: string) => html('', `<input type="number" aria-label="Amount" ${attributes}>`);
test('control-state accepts an empty value on a number field', () => auditCases('empty-number', 'control-state', [
  { name: 'field without a number', html: amount('aria-valuenow="" min="0"'), expected: [] },
  { name: 'value that is not a number', html: amount('aria-valuenow="many"'), expected: ['failed'] },
]));

const tags = (wrong: number) => html('p{width:130px;margin:0;overflow:hidden;white-space:nowrap;font:14px/20px system-ui}p::after{content:" (new)"}.long::after{content:" that is much longer than its box"}', Array.from({ length: 230 }, (_, index) => `<p${index === wrong ? ' class="long"' : ''}>Order ${index}</p>`).join(''));
test('content-clipping measures the generated text of many elements', () => auditCases('many-generated-texts', 'content-clipping', [
  { name: 'text that fits', html: tags(-1), expected: [] },
  { name: 'one text that is cut', html: tags(150), expected: ['failed'] },
]));
