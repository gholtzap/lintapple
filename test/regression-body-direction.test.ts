import { test } from 'node:test';
import { auditCases, html } from './audit-cases.js';

// The page scrolls to the left when the body has a right-to-left direction, also when html has none.
const page = (direction: string, body: string, css = '') => html(`body{margin:0;direction:${direction}}p{margin:0}.row{margin:0 -15px;padding:0 15px}.start{margin-inline-start:-15px;padding-inline-start:15px}.end{margin-inline-end:-15px;padding-inline-end:15px}.wide{display:block;width:150vw}${css}`, body);
const row = (name: string) => `<div class="${name}"><p>Notes about the release</p></div>`;
const image = '<img class="wide" height="40" alt="Chart" src="data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' width=\'600\' height=\'40\'/%3E">';
const cases = (rule: string, list: [string, string, number][]) => list.map(([name, page, count]) => ({ name: `${rule}: ${name}`, html: page, expected: Array.from({ length: count }, () => 'failed' as const) }));
test('viewport-bounds follows the text direction of the body', () => auditCases('body-direction-bounds', 'viewport-bounds', cases('viewport-bounds', [
  ['empty start edge, left to right', page('ltr', row('start')), 0],
  ['empty start edge, right to left', page('rtl', row('start')), 0],
  ['empty end edge, left to right', page('ltr', row('end')), 1],
  ['empty end edge, right to left', page('rtl', row('end')), 1],
  ['empty row past the start edge', page('ltr', '<div class="start" style="height:20px"></div><p>Notes</p>'), 0],
  ['empty start edge below the first screen', page('ltr', `<div style="height:1500px"></div>${row('start')}`), 0],
  ['text past the start edge below the first screen', page('ltr', `<div style="height:1500px"></div><p style="margin-left:-15px">Notes about the release</p>`), 1],
  ['painted row past the start edge', page('ltr', '<div class="start" style="height:20px;background:#ccd"></div>'), 1],
  ['direction of html when the body has no box', page('rtl', row('end'), 'body{display:contents}html{direction:ltr}'), 0],
  ['wide image, right to left', page('rtl', image), 1],
])));
test('horizontal-overflow does not repeat a finding on a right-to-left page', () => auditCases('body-direction-overflow', 'horizontal-overflow', cases('horizontal-overflow', [
  ['wide image, left to right', page('ltr', image), 0],
  ['wide image, right to left', page('rtl', image), 0],
])));
