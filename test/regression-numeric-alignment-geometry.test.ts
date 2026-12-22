import { test } from 'node:test';
import { auditCases, html } from './audit-cases.js';

const css = 'td{width:300px;font-variant-numeric:tabular-nums}';
const row = (cell: string) => `<table><tbody><tr>${cell}</tr></tbody></table>`;
test('numeric alignment uses the rendered position of the digits', () => auditCases('numeric-alignment-geometry', 'numeric-alignment', [
  { name: 'align attribute', html: html(css, row('<td align="right">1234</td>')), expected: [] },
  { name: 'right-aligned child block', html: html(css, row('<td><div style="text-align:right">1234</div></td>')), expected: [] },
  { name: 'flex end child', html: html(css, row('<td><div style="display:flex;justify-content:flex-end">1234</div></td>')), expected: [] },
  { name: 'right-aligned cell', html: html(css, row('<td style="text-align:right">1234</td>')), expected: [] },
  { name: 'left-aligned child block', html: html(css, row('<td style="text-align:right"><div style="text-align:left">1234</div></td>')), expected: ['failed'] },
  { name: 'left-aligned cell', html: html(css, row('<td>1234</td>')), expected: ['failed'] },
  { name: 'centered cell', html: html(css, row('<td style="text-align:center">1234</td>')), expected: ['failed'] },
  { name: 'right-aligned second line', html: html('td{width:40px;font-variant-numeric:tabular-nums;text-align:right}', row('<td>1 234 567 890</td>')), expected: [] },
  { name: 'content-width left-aligned cell', html: html('td{font-variant-numeric:tabular-nums}', row('<td>1234</td>')), expected: ['failed'] },
  { name: 'content-width right-aligned cell', html: html('td{font-variant-numeric:tabular-nums}', row('<td align="right">1234</td>')), expected: [] },
]));
