import { test } from 'node:test';
import { auditCases, digitFonts, html } from './audit-cases.js';

const number = (family: string, css = '') => html(`${digitFonts}p{font-family:"${family}";${css}}`, '<p data-ui-number>1,118</p>');
test('tabular numbers use the rendered digit widths', () => auditCases('measured-tabular-digits', 'tabular-numbers', [
  { name: 'declared without a tnum feature', html: number('Untabular Digits', 'font-variant-numeric:tabular-nums'), expected: ['failed'] },
  { name: 'equal digits without a declaration', html: number('Fixed Digits'), expected: [] },
  { name: 'tnum feature through the variant', html: number('Proportional Digits', 'font-variant-numeric:tabular-nums'), expected: [] },
  { name: 'tnum feature through settings', html: number('Proportional Digits', 'font-feature-settings:"tnum"'), expected: [] },
  { name: 'proportional digits', html: number('Proportional Digits'), expected: ['failed'] },
  { name: 'tnum feature disabled', html: number('Proportional Digits', 'font-variant-numeric:tabular-nums;font-feature-settings:"tnum" 0'), expected: ['failed'] },
  { name: 'generated equal digits', html: html(`${digitFonts}span::before{content:"1188";font-family:"Fixed Digits"}`, '<p data-ui-number><span></span></p>'), expected: [] },
  { name: 'generated proportional digits', html: html(`${digitFonts}span::before{content:"1188";font-family:"Proportional Digits"}`, '<p data-ui-number><span></span></p>'), expected: ['failed'] },
  { name: 'numeric cell with equal digits', html: html(`${digitFonts}td{font-family:"Fixed Digits";text-align:right}`, '<table><tbody><tr><td>1188</td></tr></tbody></table>'), expected: [] },
]));
