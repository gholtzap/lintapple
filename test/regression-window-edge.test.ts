import { test } from 'node:test';
import { auditCases, html } from './audit-cases.js';

// A perspective makes the bar larger than the window on both sides.
const nearBar = (align: string) => html('nav{position:fixed;top:0;left:0;right:0;height:60px;perspective:900px}nav div{height:60px;transform:translateZ(50px);background:#eee}', `<nav><div style="text-align:${align}">Order history</div></nav><p style="margin-top:80px">Orders</p>`);
const below = (content: string, style = '') => html('.tray{position:fixed;left:0;right:0;top:100%;height:40px;background:#222;color:white}', `<p>Orders</p><div class="tray" style="${style}">${content}</div>`);
// The line box of this text is much higher than its letters.
const line = (top: number) => html('.note{position:fixed;left:24px;font:40px/40px system-ui}', `<div class="note" style="top:${top}px">Orders</div>`);
test('viewport-bounds reports content outside the window, not empty space', () => auditCases('window-edge', 'viewport-bounds', [
  { name: 'near bar with its text in the window', html: nearBar('center'), expected: [] },
  { name: 'near bar with text past the edge', html: nearBar('left'), expected: ['failed'] },
  { name: 'empty bar below the window', html: below(''), expected: [] },
  { name: 'bar with text below the window', html: below('Saved'), expected: ['failed'] },
  { name: 'bar with a button below the window', html: below('<button aria-label="Close"></button>'), expected: ['failed'] },
  { name: 'line that starts above the window', html: line(-3), expected: [] },
  { name: 'letters above the window', html: line(-24), expected: ['failed'] },
]));

// A script draws the shadow of a dialog as the border image of an empty box that is larger than the dialog.
const shadowed = (shadow: string, content = '', attributes = 'aria-hidden="true"') => html(`.window{position:fixed;right:25px;top:100px;width:340px;height:200px;background:#fff}.shadow{position:absolute;inset:-32px -64px -96px;border:solid transparent;border-width:41px 73px 105px;border-image:linear-gradient(#0003,#0003) 60;pointer-events:none;${shadow}}`,
  `<div class="window"><div class="shadow" ${attributes}>${content}</div><p>Project notice</p></div>`);
test('viewport-bounds accepts the soft shadow of a dialog', () => auditCases('dialog-shadow', 'viewport-bounds', [
  { name: 'shadow', html: shadowed(''), expected: [] },
  { name: 'shadow that makes the page wider', html: shadowed('').replace('position:fixed', 'position:absolute'), expected: ['failed'] },
  { name: 'box with a background', html: shadowed('background-color:#ddd'), expected: ['failed'] },
  { name: 'box with text', html: shadowed('', '<span>Notice from the project team</span>', ''), expected: ['failed'] },
]));
