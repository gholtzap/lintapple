import { test } from 'node:test';
import { auditCases, html } from './audit-cases.js';

const failed = 'failed' as const;
const drawer = (css: string, body = '<nav><ul><li>Orders</li><li>Billing</li></ul></nav>') => html(`.drawer{position:fixed;top:0;width:300px;height:200px;${css}}ul{margin:0}`, `<p>Home</p><div class="drawer">${body}</div>`);
test('viewport-bounds reports a box that is fully outside once', () => auditCases('outside-viewport', 'viewport-bounds', [
  { name: 'drawer to the left', html: drawer('left:-300px'), expected: [failed] },
  { name: 'drawer to the right', html: drawer('left:100vw'), expected: [failed] },
  { name: 'panel below', html: drawer('left:0;top:100vh'), expected: [failed] },
  { name: 'child that also leaves another edge', html: drawer('left:-300px', '<div style="margin-top:-20px">Orders</div>'), expected: [failed, failed] },
  { name: 'partly visible box and its wide child', html: drawer('left:-20px', '<div style="width:100px">Orders</div>'), expected: [failed, failed] },
  { name: 'two separate drawers', html: drawer('left:-300px', 'Orders').replace('</div>', '</div><div class="drawer">Billing</div>'), expected: [failed, failed] },
]));
