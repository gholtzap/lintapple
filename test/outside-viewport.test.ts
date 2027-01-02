import { test } from 'node:test';
import { auditCases, html } from './audit-cases.js';

const failed = 'failed' as const;
const drawer = (css: string, body = '<nav><ul><li>Orders</li><li>Billing</li></ul></nav>') => html(`.drawer{position:fixed;top:0;width:300px;height:200px;${css}}ul{margin:0}`, `<p>Home</p><div class="drawer">${body}</div>`);
test('viewport-bounds reports a box that is fully outside once', () => auditCases('outside-viewport', 'viewport-bounds', [
  { name: 'drawer to the left', html: drawer('left:-300px'), expected: [failed] },
  { name: 'drawer to the right', html: drawer('left:100vw'), expected: [failed] },
  { name: 'empty part of a transparent fixed box to the right', html: drawer('left:calc(100vw - 280px);width:100vw', '<p style="width:200px">Orders</p>'), expected: [] },
  { name: 'painted part of a fixed box to the right', html: drawer('left:calc(100vw - 280px);width:100vw;background:#eee', '<p style="width:200px">Orders</p>'), expected: [failed] },
  { name: 'text of a transparent fixed box to the right', html: drawer('left:calc(100vw - 280px);width:100vw', '<p style="width:340px">Orders for this month and for each month before it in this year</p>'), expected: [failed] },
  { name: 'closed drawer that slides', html: drawer('left:-300px;transition:transform .25s ease-out'), expected: [] },
  { name: 'box with a color transition', html: drawer('left:-300px;transition:color .25s'), expected: [failed] },
  { name: 'sliding box that is too far away', html: drawer('left:-340px;transition:transform .25s'), expected: [failed] },
  { name: 'panel below', html: drawer('left:0;top:100vh'), expected: [failed] },
  { name: 'child that also leaves another edge', html: drawer('left:-300px', '<div style="margin-top:-20px">Orders</div>'), expected: [failed, failed] },
  { name: 'partly visible box and a child with the same overflow', html: drawer('left:-20px', '<div style="width:100px">Orders</div>'), expected: [failed] },
  { name: 'partly visible box and a child that goes further', html: drawer('left:-20px', '<div style="width:100px;margin-left:-40px">Orders</div>'), expected: [failed, failed] },
  { name: 'wide table', html: html('table{width:calc(100vw + 200px)}', `<table>${'<tr><td>Orders</td><td>Billing</td></tr>'.repeat(20)}</table>`), expected: [failed] },
  { name: 'panel below with a transparent child', html: drawer('left:0;top:calc(100vh - 20px)', '<div><p>Orders</p><p>Billing</p></div>'), expected: [failed] },
  { name: 'empty height above a bar', html: html('header{position:fixed;top:0;left:0;height:56px}div{height:68px;margin-top:-6px;line-height:68px}', '<header><div>Orders</div></header>'), expected: [] },
  { name: 'empty height of a link above a bar', html: html('header{position:fixed;top:0;left:0;height:56px}a{display:block;height:68px;margin-top:-6px;line-height:68px}', '<header><a href="#orders">Orders</a></header>'), expected: [] },
  { name: 'painted height above a bar', html: html('header{position:fixed;top:0;left:0;height:56px}div{height:68px;margin-top:-6px;line-height:68px;background:#cde}', '<header><div>Orders</div></header>'), expected: [failed] },
  { name: 'empty edge of a grid', html: html('body{overflow-x:hidden}.grid{margin-left:-64px;padding-left:64px}', '<div class="grid"><div>Orders</div></div>'), expected: [] },
  { name: 'grid that moves its text', html: html('body{overflow-x:hidden}.grid{margin-left:-64px;padding-left:20px}', '<div class="grid"><div>Orders</div></div>'), expected: [failed] },
  { name: 'two separate drawers', html: drawer('left:-300px', 'Orders').replace('</div>', '</div><div class="drawer">Billing</div>'), expected: [failed, failed] },
]));

test('horizontal-overflow reports page overflow that no element finding explains', () => auditCases('explained-overflow', 'horizontal-overflow', [
  { name: 'wide element', html: html('div{width:calc(100vw + 200px);height:40px;background:#cde}', '<div></div>'), expected: [] },
  { name: 'accepted wide element', html: html('div{width:calc(100vw + 200px);height:40px;background:#cde}', '<div></div>'), policy: { exceptions: [{ selector: 'div', rules: ['viewport-bounds'], reason: 'The board is wider than the screen.' }] }, expected: [failed] },
]));

const waiting = (body: string, focus = '') => html(`.wait{position:fixed;left:100%;top:16px}${focus}`, body);
test('viewport-bounds accepts a scripted skip link only with a focus style', () => auditCases('scripted-skip-link', 'viewport-bounds', [
  { name: 'focus style', html: waiting('<div><a class="wait" href="#">Skip to main content</a></div><button>Menu</button>', '@media screen{.wait:focus{left:16px}}'), expected: [] },
  { name: 'focus style of another link', html: waiting('<a class="wait" href="#">Skip to main content</a>', 'button:focus{left:16px}'), expected: [failed] },
  { name: 'no focus style', html: waiting('<button>Menu</button><a class="wait" href="#">Next slide</a>'), expected: [failed] },
]));

test('viewport-bounds accepts a closed drawer that a state moves into view', () => auditCases('closed-drawer', 'viewport-bounds', [
  { name: 'moved by its own width', html: drawer('left:0;transform:translateX(-100%)'), expected: [] },
  { name: 'moved below by its own height', html: drawer('left:0;bottom:0;top:auto;translate:0 100%'), expected: [] },
  { name: 'open state on the drawer', html: drawer('left:-300px}.drawer.open{left:0'), expected: [] },
  { name: 'open class that extends the drawer class', html: drawer('left:-300px}.drawer-on{left:0'), expected: [] },
  { name: 'other class that extends the drawer class', html: drawer('left:-300px}.drawer-wide{left:0'), expected: [failed] },
  { name: 'open state before the drawer', html: drawer('left:-300px}#toggle:checked~.page .drawer{transform:translateX(300px)'), expected: [] },
  { name: 'open state on another screen size', html: drawer('left:-300px}@media (min-width:9000px){.drawer.open{left:0}'), expected: [failed] },
  { name: 'only a hover effect', html: drawer('left:-300px}.drawer:hover{transform:translateX(4px)'), expected: [failed] },
  { name: 'partly outside', html: drawer('left:-280px}.drawer.open{left:0'), expected: [failed] },
  { name: 'open rule of another element', html: drawer('left:-300px}.menu.open{left:0'), expected: [failed] },
]));

const strip = (css: string, inner = '<a href="/get">Download</a><i></i>') => html(`main{width:1800px;background:#fff}.bar{position:relative;margin:0 -12px;padding:8px 12px;background:#222}.bar a{color:#fff}.bar i{position:absolute;left:0;bottom:-6px;width:12px;height:12px;background:#111}body{margin:0}${css}`, `<main><div class="bar">${inner}</div><p>Guide</p></main>`);
test('viewport-bounds reports a wide page once when a ribbon goes past it', () => auditCases('ribbon', 'viewport-bounds', [
  { name: 'ribbon with its content inside', html: strip(''), expected: [failed] },
  { name: 'ribbon that fits', html: strip('main{width:auto;margin:0 20px}'), expected: [] },
  { name: 'ribbon that cuts its text', html: strip('main{width:auto}.bar{padding:8px 0}'), expected: [failed] },
  { name: 'strip that goes out on one side', html: strip('main{width:auto}.bar{margin:0 0 0 -30px;padding-left:40px}'), expected: [failed] },
  { name: 'strip with its text in the margin of the page', html: html('body{width:300px;margin:8px;background:#fff}.bar{margin:-10px;padding-left:6px;background:#222;color:#fff}', '<div class="bar">API reference</div>'), expected: [] },
]));

const band = (css = '', inner = 'Fork me') => html(`body{margin:0;background:#fff}.band{position:absolute;left:-32px;top:-30px;width:180px;height:180px;transform:rotate(-45deg);overflow:hidden}.band a{display:block;margin-top:50px;background:#060;color:#fff;text-align:center}${css}`, `<div class="band"><a href="/code">${inner}</a></div>`);
test('viewport-bounds accepts a band across the corner of the page', () => auditCases('corner-band', 'viewport-bounds', [
  { name: 'text in view', html: band(), expected: [] },
  { name: 'text partly outside', html: band('.band{left:-110px}'), expected: [failed] },
  { name: 'box that does not turn', html: band('.band{transform:none;background:#eee}'), expected: [failed] },
  { name: 'button that goes outside', html: band('.band button{width:180px}', '<button>Fork me</button>'), expected: [failed] },
]));
