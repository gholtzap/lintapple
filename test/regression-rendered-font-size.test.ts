import { test } from 'node:test';
import { auditCases, html } from './audit-cases.js';

const policy = { fontSizes: [14, 16], typeRules: [{ selector: 'h2', sizes: [24] }] };
const svg = (attributes: string, content: string) => html('', `<svg ${attributes}>${content}</svg>`);
test('font-size uses the rendered size after zoom and SVG scaling', () => auditCases('rendered-font-size', 'font-size', [
  { name: 'zoomed small text', html: html('', '<div style="zoom:0.5"><p>Small zoomed text</p></div>'), expected: ['failed'], policy },
  { name: 'zoomed to an approved size', html: html('', '<div style="zoom:0.875"><p>Zoomed to fourteen</p></div>'), expected: [], policy },
  { name: 'nested zoom', html: html('', '<div style="zoom:2"><div style="zoom:0.4375"><p>Nested zoom</p></div></div>'), expected: [], policy },
  { name: 'zoomed text role', html: html('h2{font-size:48px;margin:0}', '<div style="zoom:0.5"><h2>Heading</h2></div>'), expected: [], policy },
  { name: 'unzoomed text', html: html('', '<p style="font-size:8px">Small text</p>'), expected: ['failed'], policy },
  { name: 'downscaled SVG label', html: svg('viewBox="0 0 400 100" width="200" height="50"', '<text x="10" y="50" font-size="16">Chart label</text>'), expected: ['failed'], policy },
  { name: 'upscaled SVG label', html: svg('viewBox="0 0 100 50" width="200" height="100"', '<text x="5" y="25" font-size="7">Axis label</text>'), expected: [], policy },
  { name: 'nested SVG viewports', html: svg('viewBox="0 0 100 50" width="200" height="100"', '<svg viewBox="0 0 50 25" width="100" height="50"><text x="5" y="20" font-size="3.5">Axis label</text></svg>'), expected: [], policy },
  { name: 'unscaled SVG label', html: svg('width="200" height="50"', '<text x="5" y="25" font-size="16">Axis label</text>'), expected: [], policy },
  { name: 'stretched SVG label', html: svg('viewBox="0 0 100 100" width="200" height="100" preserveAspectRatio="none"', '<text x="5" y="25" font-size="8">Axis label</text>'), expected: ['unresolved'], policy },
  { name: 'scaled foreign object text', html: svg('viewBox="0 0 100 50" width="200" height="100"', '<foreignObject x="0" y="0" width="100" height="50"><p style="font-size:7px">Label</p></foreignObject>'), expected: [], policy },
  { name: 'transformed HTML text', html: html('', '<div style="transform:scale(0.5)"><p>Scaled text</p></div>'), expected: [], policy },
]));
