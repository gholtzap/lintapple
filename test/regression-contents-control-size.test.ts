import { test } from 'node:test';
import { auditCases, html } from './audit-cases.js';

// A display: contents control has no box. Its rendered content is its hit area.
const row = (button: string) => html('.row{display:flex;gap:8px}button{border:0;padding:0}', `<div class="row">${button}</div>`);
const box = (size: number) => `<span style="display:inline-block;width:${size}px;height:${size}px;background:#ccc"></span>`;
test('A display: contents control uses its rendered content as the hit area', () => auditCases('contents-control-size', 'control-size', [
  { name: 'text', html: row('<button style="display:contents">Save changes</button>'), expected: [] },
  { name: 'nested display contents', html: row('<button style="display:contents"><span style="display:contents">Save changes</span></button>'), expected: [] },
  { name: 'small text', html: row('<button style="display:contents;font-size:8px;line-height:8px">Save</button>'), expected: ['failed'] },
  { name: 'text and a child box', html: row(`<button style="display:contents">Save ${box(32)}</button>`), expected: ['unresolved'] },
  { name: 'wrapped text', html: html('', '<div style="width:60px"><button style="display:contents">Save all changes now</button></div>'), expected: ['unresolved'] },
  { name: 'generated content', html: html('button{display:contents}button::before{content:"+"}', '<button>Add</button>'), expected: ['unresolved'] },
  { name: 'ordinary small button', html: row('<button style="width:10px;height:10px"></button>'), expected: ['failed'] },
]));
