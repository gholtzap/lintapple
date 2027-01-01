import { test } from 'node:test';
import { auditCases, html } from './audit-cases.js';

const cell = (value: string) => html('table{width:320px}td{font-variant-numeric:tabular-nums}', `<table><tr><td>${value}</td></tr></table>`);
const numbers = ['42', '1,200', '1 200', '1.234.567,89', '12,34,567', '1234.5', '-5', '−5', '+3.2%', '$1,200.00', '-$5', '$-5', '1200 €', '¥1,200', '₹12,34,567', '($1,200)', '(5)', '.5', '10:30', '1:05:09', '1234567890'];
const identifiers = ['12.05.2026', '2026.12.21', '1.2.3', '0.132.0', '1.234.5', '1,234,5', '10.0.0.1', '192.168.100.200', '555 123 4567', '16:9', '1,2,3', '$', '-', '012', '4242424242424242'];
test('numeric-alignment applies to amounts and times in table cells', () => auditCases('numeric-cell-values', 'numeric-alignment',
  numbers.map(value => ({ name: value, html: cell(value), expected: ['failed' as const] }))));
test('numeric-alignment ignores dates, versions, addresses, and phone numbers', () => auditCases('identifier-cell-values', 'numeric-alignment',
  identifiers.map(value => ({ name: value, html: cell(value), expected: [] }))));

const column = (values: string[]) => html('table{width:320px}td{font-variant-numeric:tabular-nums}', `<table><tbody>${values.map(value => `<tr><td>Name</td><td>${value}</td></tr>`).join('')}</tbody></table>`);
const titled = (name: string) => column(['1.5', '1.1']).replace('<tbody>', `<thead><tr><th>Name</th><th>${name}</th></tr></thead><tbody>`);
const topped = (name: string, values: string[]) => column(values).replace('<tbody>', `<tbody><tr><th>Name</th><th>${name}</th></tr>`);
// The parser adds a table body. A script does not.
const scripted = (page: string) => `${page}<script>document.querySelector('table').replaceChildren(...document.querySelectorAll('tr'))</script>`;
test('numeric-alignment uses the column to separate versions from numbers', () => auditCases('numeric-columns', 'numeric-alignment', [
  { name: 'version column with one short version', html: column(['1.2.3', 'v2.0.1', '1.2']), expected: [] },
  { name: 'amounts with empty and missing values', html: column(['12', '', 'N/A', '-', '40']), expected: ['failed', 'failed'] },
  { name: 'settings column with a port', html: column(['--', '8000', 'false', 'localhost']), expected: [] },
  { name: 'half of the values are numbers', html: column(['5000', 'http://localhost', '10000', 'localhost']), expected: [] },
  { name: 'row counter', html: html('table{width:320px}', `<table><tbody>${['1', '2', '3'].map(value => `<tr><td>${value}</td><td>Name</td></tr>`).join('')}</tbody></table>`), expected: [] },
  { name: 'amounts in the first column', html: html('table{width:320px}', `<table><tbody>${['1', '2', '4'].map(value => `<tr><td>${value}</td><td>Name</td></tr>`).join('')}</tbody></table>`), expected: ['failed', 'failed', 'failed'] },
  { name: 'row counter in a later column', html: column(['0', '1', '2', '3']), expected: [] },
  ...['Release', 'Version', 'file_id', 'row_id_value', 'Scope code', 'Default', 'Section changed'].map(name => ({ name: `${name} column`, html: titled(name), expected: [] })),
  { name: 'column with an amount', html: titled('Total'), expected: ['failed' as const, 'failed' as const] },
  { name: 'identifiers below a name in the first row', html: topped('Id', ['1001', '1005', '1007']), expected: [] },
  { name: 'amounts below a name in the first row', html: topped('Total', ['1001', '1005', '1007']), expected: ['failed', 'failed', 'failed'] },
  { name: 'identifiers in a table without a body', html: scripted(topped('Id', ['1001', '1005', '1007'])), expected: [] },
  { name: 'row counter in a table without a body', html: scripted(topped('Row', ['11', '12', '13', '14'])), expected: [] },
  { name: 'amounts in a table without a body', html: scripted(topped('Total', ['1001', '1005', '1007'])), expected: ['failed', 'failed', 'failed'] },
  { name: 'years', html: column(['2018', '2017', '2017']), expected: [] },
  { name: 'amounts near a year', html: column(['2018', '2017', '950']), expected: ['failed', 'failed', 'failed'] },
  { name: 'amounts with one note', html: column(['12', '40', 'about 3']), expected: ['failed', 'failed'] },
]));
