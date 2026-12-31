import { test } from 'node:test';
import { auditCases, html } from './audit-cases.js';

const field = (attrs: string, script: string) => html('', `<p id="hint">Use 8 characters.</p><ul id="list" role="listbox" aria-label="Options"><li id="option" role="option" aria-selected="false">One</li></ul><label for="subject">Password</label><input id="subject" ${attrs}><script data-static>{${script}}</script>`);
const reflected = [
  ['aria-describedby', 'subject.ariaDescribedByElements=[hint]'],
  ['aria-controls', 'subject.ariaControlsElements=[list]'],
  ['aria-owns', 'subject.ariaOwnsElements=[list]'],
  ['aria-activedescendant', 'subject.setAttribute("role","combobox");subject.setAttribute("aria-expanded","true");subject.ariaControlsElements=[list];subject.ariaActiveDescendantElement=option'],
  ['aria-details', 'subject.ariaDetailsElements=[hint]'],
  ['aria-errormessage', 'subject.setAttribute("aria-invalid","true");subject.ariaErrorMessageElements=[hint]'],
  ['aria-flowto', 'subject.ariaFlowToElements=[hint]'],
] as const;

test('reflected ARIA element references are not empty references', () => auditCases('regression-reflected-references', 'aria-reference', [
  ...reflected.map(([attr, script]) => ({ name: `${attr} from element reflection`, html: field('', script), expected: [] })),
  { name: 'empty aria-describedby attribute', html: field('aria-describedby=""', ''), expected: ['failed'] },
  { name: 'missing aria-describedby target', html: field('aria-describedby="missing"', ''), expected: ['failed'] },
  { name: 'reflection to a removed element', html: field('', 'const gone=document.createElement("p");subject.ariaDescribedByElements=[gone]'), expected: ['failed'] },
]));
