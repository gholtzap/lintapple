import { test } from 'node:test';
import { auditCases, html } from './audit-cases.js';

// White text leaves its dark box and continues on a white page.
const code = (css: string, text = 'browsers that we support in this version') => html(`code{display:block;width:150px;padding:10px;background:#333;color:white;font:18px/24px monospace;white-space:pre;${css}}`, `<code><span>${text}</span></code>`);
test('text-contrast reports the part of a text that leaves its box', () => auditCases('text-past-box', 'text-contrast', [
  { name: 'white text that continues on white', html: code(''), expected: ['failed'] },
  { name: 'white text that is completely past its box', html: code('', '<b style="padding-left:170px">this version</b>'), expected: ['failed'] },
  { name: 'text that stays in its box', html: code('', 'browsers'), expected: [] },
  { name: 'box that scrolls', html: code('overflow:auto'), expected: [] },
  { name: 'page with a color that the text can use', html: code('color:#111;background:#ddd'), expected: [] },
]));
