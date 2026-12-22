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
