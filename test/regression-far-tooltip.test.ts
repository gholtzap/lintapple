import { test } from 'node:test';
import { auditCases, html } from './audit-cases.js';

// A page can show a tooltip beside a button that the user has not scrolled to.
const page = (trigger: string, tip: string, css = '') => html(`#trigger{position:absolute;left:40px;top:${trigger}}#tip{position:absolute;left:40px;top:${tip};padding:8px;background:#222;color:white}.long{height:4000px}${css}`,
  '<div class="long"></div><button id="trigger" aria-describedby="tip">Download</button><div id="tip" role="tooltip"><span>Download the review</span></div>');
test('viewport-bounds accepts an open tooltip beside a trigger on another part of the page', () => auditCases('far-tooltip', 'viewport-bounds', [
  { name: 'beside a trigger far down the page', html: page('3000px', '3050px'), expected: [] },
  { name: 'below the screen with its trigger in view', html: page('100px', '3050px'), expected: ['failed'] },
  { name: 'past the side of the page', html: page('3000px', '3050px', '#tip{left:-40px}'), expected: ['failed'] },
  { name: 'without a trigger', html: page('3000px', '3050px').replace(' aria-describedby="tip"', ''), expected: ['failed'] },
]));
