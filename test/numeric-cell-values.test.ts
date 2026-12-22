import { test } from 'node:test';
import { auditCases, html } from './audit-cases.js';

const cell = (value: string) => html('table{width:320px}td{font-variant-numeric:tabular-nums}', `<table><tr><td>${value}</td></tr></table>`);
const numbers = ['42', '1,200', '1 200', '1.234.567,89', '12,34,567', '1234.5', '-5', '−5', '+3.2%', '$1,200.00', '-$5', '$-5', '1200 €', '¥1,200', '₹12,34,567', '($1,200)', '(5)', '.5', '10:30', '1:05:09'];
const identifiers = ['12.05.2026', '2026.12.21', '1.2.3', '10.0.0.1', '192.168.100.200', '555 123 4567', '16:9', '1,2,3', '$', '-'];
test('numeric-alignment applies to amounts and times in table cells', () => auditCases('numeric-cell-values', 'numeric-alignment',
  numbers.map(value => ({ name: value, html: cell(value), expected: ['failed' as const] }))));
test('numeric-alignment ignores dates, versions, addresses, and phone numbers', () => auditCases('identifier-cell-values', 'numeric-alignment',
  identifiers.map(value => ({ name: value, html: cell(value), expected: [] }))));
