import { test } from 'node:test';
import { auditCases, html } from './audit-cases.js';

const policy = { bannedCopy: ['click here', 'seamlessly'] };
test('copy checks the shown option of a closed select', () => auditCases('select-copy', 'copy', [
  { name: 'closed select', html: html('', '<label>Pick <select><option>Click here</option></select></label>'), expected: ['failed'], policy },
  { name: 'closed select with a chosen option', html: html('', '<label>Pick <select><option>Other</option><option selected>Click here</option></select></label>'), expected: ['failed'], policy },
  { name: 'closed select with a hidden option', html: html('', '<label>Pick <select><option>Other</option><option>Click here</option></select></label>'), expected: [], policy },
  { name: 'closed select with an option label', html: html('', '<label>Pick <select><option label="Click here">Other</option></select></label>'), expected: ['failed'], policy },
  { name: 'closed select with text replaced by a label', html: html('', '<label>Pick <select><option label="Other">Click here</option></select></label>'), expected: [], policy },
  { name: 'list box', html: html('', '<label>Pick <select size="3"><option>Click here</option><option>Other</option></select></label>'), expected: ['failed'], policy },
  { name: 'hidden select', html: html('', '<label>Pick <select hidden><option>Click here</option></select></label>'), expected: [], policy },
]));
test('copy ignores invisible format characters', () => auditCases('invisible-copy', 'copy', [
  ...[['soft hyphen', 'cli&shy;ck here'], ['zero-width space', 'click&#8203; here'], ['zero-width non-joiner', 'click &#8204;here'], ['zero-width joiner', 'seam&#8205;lessly'], ['word joiner', 'click&#8288; here'], ['byte order mark', 'seamless&#65279;ly']]
    .map(([name, text]) => ({ name, html: html('', `<p>Please ${text} now</p>`), expected: ['failed' as const], policy })),
  { name: 'different words', html: html('', '<p>Please click there now</p>'), expected: [], policy },
]));
