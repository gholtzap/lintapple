import { test } from 'node:test';
import { auditCases, html } from './audit-cases.js';

const button = (css: string, inner = '') => html(`button{min-width:44px;min-height:44px;padding:0 12px}${css}`, `<button class="subject" aria-label="Save">${inner}</button>`);

test('visible generated text labels a button without a tooltip', () => auditCases('regression-generated-button-label', 'icon-button-tooltip', [
  { name: 'generated text on the button', html: button('.subject::before{content:"Save"}'), expected: [] },
  { name: 'generated text on a child', html: button('.subject span::after{content:"Save 2"}', '<span></span>'), expected: [] },
  { name: 'private-use icon-font glyph', html: button('.subject::before{content:"\\e900"}'), expected: ['failed'] },
  { name: 'single symbol', html: button('.subject::before{content:"\\2715"}'), expected: ['failed'] },
  { name: 'hidden generated text', html: button('.subject::before{content:"Save";visibility:hidden}'), expected: ['failed'] },
  { name: 'empty button', html: button(''), expected: ['failed'] },
]));
