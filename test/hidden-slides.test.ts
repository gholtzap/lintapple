import { test } from 'node:test';
import { auditCases, html } from './audit-cases.js';

const slides = (attributes: string, offset = 300) => html('.view{width:300px;overflow:hidden}.track{display:flex}.slide{flex:none;width:300px}', `<div class="view"><div class="track" style="transform:translateX(-${offset}px)"><p class="slide" ${attributes}>Fast setup</p><p class="slide">Clear reports</p></div></div>`);
test('content-clipping skips waiting slides but reports text that is cut', () => auditCases('hidden-slides', 'content-clipping', [
  { name: 'waiting slide', html: slides('aria-hidden="true"'), expected: [] },
  { name: 'waiting slide without aria-hidden', html: slides(''), expected: ['failed'] },
  { name: 'slide with aria-hidden="false"', html: slides('aria-hidden="false"'), expected: ['failed'] },
  { name: 'two partly cut slides', html: slides('aria-hidden="true"', 20), expected: ['failed', 'failed'] },
  { name: 'text below a short card', html: html('', '<div style="height:24px;overflow:hidden"><p>Plan</p><p>Includes support</p></div>'), expected: ['failed'] },
]));

const nested = (inner: string, outer: string) => html(`.outer{overflow:hidden;${outer}}.inner{overflow:hidden;white-space:nowrap;${inner}}`, '<div class="outer"><div class="inner"><p>Quarterly revenue by region and team</p></div></div>');
test('content-clipping reports text once when nested containers cut it', () => auditCases('nested-clips', 'content-clipping', [
  { name: 'both cut the same edge', html: nested('width:100px', 'width:80px'), expected: ['failed'] },
  { name: 'each cuts a different edge', html: nested('width:100px', 'height:8px'), expected: ['failed'] },
  { name: 'neither cuts', html: nested('width:auto', 'width:100%').replace('Quarterly revenue by region and team', 'Revenue'), expected: [] },
]));
