import { test } from 'node:test';
import { auditCases, digitFonts, html } from './audit-cases.js';

const missing = '"Lintapple Missing"';
const policy = { fonts: ['Lintapple Missing'] };
const text = (css: string, policy: { fonts: string[] }) => ({ html: html(`${css}p{font:16px ${missing}, sans-serif}`, '<p>Fallback font text</p>'), policy });
test('font-family checks the font that renders the text', () => auditCases('rendered-font-family', 'font-family', [
  { name: 'approved font is not available', ...text('', policy), expected: ['failed'] },
  { name: 'misspelled font face', ...text('@font-face{font-family:"Lintapple Misssing";src:url(data:font/woff2;base64,AAAA)}', policy), expected: ['failed'] },
  { name: 'failed font face', ...text(`@font-face{font-family:${missing};src:url(data:font/woff2;base64,AAAA)}`, policy), expected: ['failed'] },
  { name: 'approved fallback renders', ...text('', { fonts: ['Lintapple Missing', 'sans-serif'] }), expected: [] },
  { name: 'approved system font stack', html: html('p{font-family:"SF Pro Text", "Lintapple Missing", system-ui}', '<p>System text</p>'), expected: [] },
  { name: 'Apple system alias', html: html('p{font-family:-apple-system, "Lintapple Missing", sans-serif}', '<p>System text</p>'), expected: [] },
  { name: 'loaded web font', html: html(`${digitFonts}p{font-family:"Fixed Digits", sans-serif}`, '<p>1188</p>'), policy: { fonts: ['Fixed Digits'] }, expected: [] },
  { name: 'unapproved first font', html: html('p{font-family:Georgia, system-ui}', '<p>Serif text</p>'), expected: ['failed'] },
]));
