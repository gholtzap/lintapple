import { test } from 'node:test';
import { auditCases, digitFonts, html } from './audit-cases.js';

const number = '<p data-ui-number>1188</p>';
const font = `${digitFonts}p{font-family:"Proportional Digits"}`;
test('B014: low-level font features override numeric variants', () => auditCases('b014', 'tabular-numbers', [
  ...['0', 'off'].map(value => ({ name: `disabled ${value}`, html: html(`${font}p{font-variant-numeric:tabular-nums;font-feature-settings:"tnum" ${value}}`, number), expected: ['failed' as const] })),
  ...['1', 'on', ''].map(value => ({ name: `enabled ${value}`, html: html(`${font}p{font-feature-settings:"tnum" ${value}}`, number), expected: [] })),
  { name: 'variant only', html: html(`${font}p{font-variant-numeric:tabular-nums}`, number), expected: [] },
  { name: 'proportional', html: html(font, number), expected: ['failed'] },
]));
