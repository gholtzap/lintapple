import { test } from 'node:test';
import { auditCases, html } from './audit-cases.js';

test('Text contrast uses the large-text threshold for the rendered size after CSS zoom', () => auditCases('zoomed-contrast', 'text-contrast', [
  { name: 'large text zoomed to 12px', html: html('', '<div style="zoom:0.5"><p style="font-size:24px;color:#888">Zoomed text</p></div>'), expected: ['failed'] },
  { name: 'pale large text zoomed to 12px', html: html('', '<div style="zoom:0.5"><p style="font-size:24px;color:#aaa">Zoomed text</p></div>'), expected: ['failed'] },
  { name: 'bold large text zoomed below the bold threshold', html: html('', '<div style="zoom:0.5"><p style="font-size:20px;font-weight:700;color:#888">Zoomed bold text</p></div>'), expected: ['failed'] },
  { name: 'generated large text zoomed to 12px', html: html('.b::after{content:"Zoomed badge";font-size:24px;color:#888}', '<div style="zoom:0.5"><p class="b"></p></div>'), expected: ['failed'] },
  { name: 'readable text zoomed to 12px', html: html('', '<div style="zoom:0.5"><p style="font-size:24px;color:#595959">Zoomed text</p></div>'), expected: [] },
  { name: 'text zoomed to a large size', html: html('', '<div style="zoom:1.5"><p style="font-size:16px;color:#888">Zoomed text</p></div>'), expected: [] },
  { name: 'large text without zoom', html: html('', '<p style="font-size:24px;color:#888">Large text</p>'), expected: [] },
  { name: 'small text without zoom', html: html('', '<p style="font-size:12px;color:#888">Small text</p>'), expected: ['failed'] },
]));
