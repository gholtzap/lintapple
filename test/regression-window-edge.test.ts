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
