import { test } from 'node:test';
import { auditCases, html } from './audit-cases.js';

const page = (background: string) => html(`html{background:${background}}`, '<p>Page</p>');
test('An opaque root color with a zero blue channel is not transparent', () => auditCases('root-background-alpha', 'root-background', [
  { name: 'black', html: page('#000'), expected: [] },
  { name: 'red', html: page('#ff0000'), expected: [] },
  { name: 'yellow', html: page('#ffcc00'), expected: [] },
  { name: 'opaque modern color', html: page('color(srgb 1 0 0)'), expected: [] },
  { name: 'partly transparent', html: page('rgba(255, 0, 0, 0.5)'), expected: [] },
  { name: 'transparent keyword', html: page('transparent'), expected: ['failed'] },
  { name: 'no root background', html: page('none'), expected: ['failed'] },
  { name: 'zero alpha with commas', html: page('rgba(255, 204, 0, 0.0)'), expected: ['failed'] },
  { name: 'zero alpha with a slash', html: page('rgb(255 204 0 / 0)'), expected: ['failed'] },
  { name: 'zero percent alpha', html: page('rgb(255 204 0 / 0%)'), expected: ['failed'] },
  { name: 'zero alpha in a modern color', html: page('color(srgb 1 0 0 / 0)'), expected: ['failed'] },
  { name: 'zero alpha in oklch', html: page('oklch(0.6 0.2 30 / 0)'), expected: ['failed'] },
]));
