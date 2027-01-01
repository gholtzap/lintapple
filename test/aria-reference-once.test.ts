import { test } from 'node:test';
import { auditCases, html } from './audit-cases.js';

const cases = [
  { name: 'missing description', body: '<button aria-describedby="gone">Save</button>', state: [] },
  { name: 'missing label with visible text', body: '<button aria-labelledby="gone">Save</button>', state: [] },
  { name: 'missing controlled element', body: '<button aria-controls="gone">Save</button>', state: [] },
  { name: 'missing description and another invalid value', body: '<button aria-describedby="gone" aria-pressed="maybe">Save</button>', state: ['failed' as const] },
  { name: 'two missing references', body: '<button aria-controls="gone" aria-owns="lost">Save</button>', state: [], references: 2 },
];
test('a missing ARIA ID gives one reference finding', () => auditCases('aria-reference-once', 'aria-reference',
  cases.map(({ name, body, references = 1 }) => ({ name, html: html('', body), expected: Array.from({ length: references }, () => 'failed' as const) }))));
test('a missing ARIA ID does not repeat as a control state finding', () => auditCases('aria-reference-state', 'control-state',
  cases.map(({ name, body, state }) => ({ name, html: html('', body), expected: state }))));

const combobox = (expanded: string) => html('.field{width:200px;height:32px}', `<div class="field" role="combobox" tabindex="0" aria-label="Project" aria-haspopup="listbox" aria-owns="later"${expanded}>Website</div>`);
test('a closed popup can create its list later', () => auditCases('aria-reference-closed', 'aria-reference', [
  { name: 'closed', html: combobox(' aria-expanded="false"'), expected: [] },
  { name: 'open', html: combobox(' aria-expanded="true"'), expected: ['failed'] },
  { name: 'no state', html: combobox(''), expected: ['failed'] },
]));
