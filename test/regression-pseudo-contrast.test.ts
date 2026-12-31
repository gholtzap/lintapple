import { test } from 'node:test';
import { auditCases, html } from './audit-cases.js';

const image = "url('data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%221%22 height=%221%22%3E%3Crect width=%221%22 height=%221%22 fill=%22white%22/%3E%3C/svg%3E')";
test('Text contrast checks the colors of generated text, markers, and first-line text', () => auditCases('pseudo-contrast', 'text-contrast', [
  { name: 'pale first line', html: html('p.f::first-line{color:#ddd}', '<p class="f">First line pale text</p>'), expected: ['failed'] },
  { name: 'pale first letter', html: html('p.f::first-letter{color:#e6e6e6}', '<p class="f">Wide first letter</p>'), expected: ['failed'] },
  { name: 'pale ordered marker', html: html('li::marker{color:#e6e6e6}', '<ol><li>Item text</li></ol>'), expected: ['failed'] },
  { name: 'pale after text', html: html('.b::after{content:"New badge";color:#e6e6e6}', '<p class="b">Label </p>'), expected: ['failed'] },
  { name: 'pale before text', html: html('.b::before{content:"Status ";color:#aaa}', '<p class="b">ready</p>'), expected: ['failed'] },
  { name: 'faded after text', html: html('.b::after{content:" faded";color:#000;opacity:.2}', '<p class="b">Label</p>'), expected: ['failed'] },
  { name: 'small pale after text', html: html('.b::after{content:"Normal";font-size:23px;color:#949494}', '<p class="b"></p>'), expected: ['failed'] },
  { name: 'large after text', html: html('.b::after{content:"Large";font-size:24px;color:#949494}', '<p class="b"></p>'), expected: [] },
  { name: 'after text over an image', html: html(`.b{background-image:${image}}.b::after{content:"Over image";color:#111}`, '<p class="b"></p>'), expected: [] },
  { name: 'pale after text over an image', html: html(`.b{background-image:${image}}.b::after{content:"Over image";color:#bbb}`, '<p class="b"></p>'), expected: ['failed'] },
  { name: 'after text in a filtered group', html: html('.b::after{content:"Filtered";color:#111}', '<div style="filter:opacity(.2)"><p class="b"></p></div>'), expected: ['unresolved'] },
  { name: 'after text in an identity filter group', html: html('.b::after{content:"Readable";color:#111}', '<div style="filter:blur(0)"><p class="b"></p></div>'), expected: [] },
  { name: 'badge with its own background', html: html('.b::after{content:"New";background:#111;color:#fff;padding:0 4px}', '<p class="b">Label </p>'), expected: [] },
  { name: 'readable after text', html: html('.b::after{content:" ready";color:#111}', '<p class="b">Label</p>'), expected: [] },
  { name: 'readable first line', html: html('p.f::first-line{color:#222}', '<p class="f">First line text</p>'), expected: [] },
  { name: 'icon font glyph', html: html('.i::before{content:"\\e900";color:#aaa}', '<p class="i"> Settings</p>'), expected: [] },
  { name: 'default markers', html: html('', '<ol><li>First</li></ol><ul><li>Second</li></ul>'), expected: [] },
  { name: 'pale element text', html: html('', '<p style="color:#aaa">Pale text</p>'), expected: ['failed'] },
]));
