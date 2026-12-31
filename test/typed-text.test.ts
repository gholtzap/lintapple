import { test } from 'node:test';
import { auditCases, html } from './audit-cases.js';

const field = (attributes: string, css = '', after = '') => html(`body{background:#18191a;color:#fff}input{width:260px;height:40px;padding:8px;border:2px solid #8ab4f8;border-radius:8px;background:#fff;color:#fff;font-size:16px}.over{position:absolute;inset:0;background:#fff;color:#222}${css}`, `<main><div style="position:relative;width:280px"><input aria-label="Search" ${attributes}>${after}</div></main>`);
test('text-contrast reports a field that hides the text that a user types', () => auditCases('typed-text', 'text-contrast', [
  { name: 'white text on white', html: field('type="search"'), expected: ['failed'] },
  { name: 'white text on white below the window', html: field('type="search"', 'main{padding-top:1400px}'), expected: ['failed'] },
  { name: 'dark text', html: field('type="search"', 'input{color:#222}'), expected: [] },
]));
test('text-contrast does not report a hidden field that another box shows', () => auditCases('mirrored-field', 'text-contrast', [
  { name: 'another box draws the text', html: field('value="12"', '', '<div class="over">12</div>'), expected: [] },
  { name: 'field without a caret', html: field('value="12"', 'input{caret-color:transparent}'), expected: ['unresolved'] },
]));

const row = (color: string, css: string) => html(`nav{display:flex;width:300px;overflow:auto;background:#fff;-webkit-mask-image:linear-gradient(to right,transparent,#000 20px,#000 90%,transparent);mask-image:linear-gradient(to right,transparent,#000 20px,#000 90%,transparent)}a{flex:none;padding:8px 24px;color:#222}input{flex:none;width:120px;border:1px solid #707070;background:#fff}input::placeholder{color:${color};opacity:1}${css}`,
  '<nav><a href="#guide">Guide for editors</a><a href="#api">Reference</a><input aria-label="Search" placeholder="Search"></nav>');
test('text-contrast measures a placeholder in a scrolling row with faded ends', () => auditCases('faded-row-placeholder', 'text-contrast', [
  { name: 'readable', html: row('#444', ''), expected: [] },
  { name: 'pale', html: row('#bbb', ''), expected: ['failed'] },
  { name: 'row that does not scroll', html: row('#444', 'nav{width:600px;overflow:visible}'), expected: ['unresolved'] },
]));

const lost = (css: string, link = '<a href="/orders">Orders</a>') => html(`html{background:none}a{color:#fff}${css}`, `<main>${link}<p>Other text</p></main>`);
test('text-contrast reports a link in the color of a page without a background', () => auditCases('lost-link', 'text-contrast', [
  { name: 'white link on the white page', html: lost(''), expected: ['failed'] },
  { name: 'link that is not in the tab order', html: lost('', '<a href="/orders" tabindex="-1">Orders</a>'), expected: ['unresolved'] },
  { name: 'link with a readable color', html: lost('a{color:#222}'), expected: [] },
]));
