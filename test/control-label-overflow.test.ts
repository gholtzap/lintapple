import { test } from 'node:test';
import { auditCases, html } from './audit-cases.js';

const css = 'button,[role=button]{box-sizing:border-box;padding:0 12px;border:0;background:#ddd}.fixed{display:inline-block;width:112px;height:32px}';
const label = 'Create new project';
test('content-overflow reports a label that crosses the top or bottom of its painted control', () => auditCases('control-label-overflow', 'content-overflow', [
  { name: 'wrapped button label', html: html(css, `<button class="fixed">${label}</button>`), expected: ['failed'] },
  { name: 'wrapped link button label', html: html(css, `<a href="#" role="button" class="fixed">${label}</a>`), expected: ['failed'] },
  { name: 'label in nested spans', html: html(css, `<button class="fixed"><span><span>${label}</span></span></button>`), expected: ['failed'] },
  { name: 'bordered button', html: html(css, `<button class="fixed" style="background:none;border:1px solid #111">${label}</button>`), expected: ['failed'] },
  { name: 'minimum height', html: html(css, `<button class="fixed" style="height:auto;min-height:32px">${label}</button>`), expected: [] },
  { name: 'one line', html: html(css, '<button class="fixed">Create</button>'), expected: [] },
  { name: 'compact one-line button', html: html(css, '<button style="height:16px;font-size:14px;line-height:14px">Create</button>'), expected: [] },
  { name: 'button without a painted box', html: html(css, `<button class="fixed" style="background:none">${label}</button>`), expected: [] },
  { name: 'clipped label', html: html(css, `<button class="fixed" style="overflow:hidden">${label}</button>`), expected: [] },
  { name: 'badge outside the button', html: html(css, '<button class="fixed" style="position:relative">Inbox<span style="position:absolute;top:-14px;right:0">3</span></button>'), expected: [] },
  { name: 'tooltip inside the button', html: html(css, '<button class="fixed">Info<span role="tooltip" style="display:block;margin-top:24px">More detail</span></button>'), expected: [] },
]));
