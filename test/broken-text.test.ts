import { test } from 'node:test';
import { auditCases, html } from './audit-cases.js';

const failed = ['failed' as const];
test('broken-text reports values and characters that a program put in the text by mistake', () => auditCases('broken-text', 'broken-text', [
  { name: 'object in a label', html: html('', '<p>Assigned to [object Object]</p>'), expected: failed },
  { name: 'amount in separate text nodes', html: html('', '<p id="total">Total: </p><script>document.querySelector("#total").append("$", String(NaN))</script>'), expected: failed },
  { name: 'percentage in separate elements', html: html('', '<p><b>NaN</b>% complete</p>'), expected: failed },
  { name: 'missing percentage', html: html('', '<p>undefined%</p>'), expected: failed },
  { name: 'duration', html: html('', '<p>NaN:NaN remaining</p>'), expected: failed },
  { name: 'date in a time element', html: html('', '<time>Invalid Date</time>'), expected: failed },
  { name: 'date in a table cell', html: html('', '<table><tr><td>Invalid Date</td></tr></table>'), expected: failed },
  { name: 'wrong text encoding', html: html('', '<p>Weâ€™re here to help</p>'), expected: failed },
  { name: 'lost character', html: html('', '<p>Caf\ufffd menu</p>'), expected: failed },
  { name: 'input value', html: html('', '<label>Owner <input value="[object Object]"></label>'), expected: failed },
  { name: 'two values', html: html('', '<p>$NaN</p><p>NaN%</p>'), expected: ['failed', 'failed'] },
]));

test('broken-text accepts normal text and technical terms', () => auditCases('broken-text-clean', 'broken-text', [
  { name: 'code', html: html('', '<p>The result is <code>[object Object]</code>.</p><pre>NaN%</pre>'), expected: [] },
  { name: 'terms in documentation', html: html('', '<p>NaN is not equal to NaN. The value is undefined or null.</p><p>$null</p>'), expected: [] },
  { name: 'object name in documentation', html: html('', '<p>The method returns [object Map].</p>'), expected: [] },
  { name: 'form message', html: html('', '<p role="alert">Invalid Date</p>'), expected: [] },
  { name: 'accents and quotes', html: html('', '<p>We’re at the café. São Paulo, â, €5, 12%</p>'), expected: [] },
  { name: 'name that contains the letters', html: html('', '<p>NaNoWriMo, bananas 5%, null and void</p>'), expected: [] },
  { name: 'hidden text', html: html('', '<p>Text</p><p hidden>[object Object]</p>'), expected: [] },
]));
