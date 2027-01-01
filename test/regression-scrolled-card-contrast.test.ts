import { test } from 'node:test';
import { auditCases, html } from './audit-cases.js';

// A card with rounded corners hides its overflow, and the panel in the card scrolls.
const page = (panel: string, outer = '') => html(`.card{overflow:hidden;border-radius:12px;width:300px;background:#fff${outer}}.across{display:flex;gap:10px;overflow-x:auto}.down{height:100px;overflow-y:auto}.down p{margin:10px}.item{flex:none;box-sizing:border-box;width:180px;padding:10px;color:#111;background:#fff}.pale{color:#bbb}.bar{color:#f8fbff;background:#38bdf8}table{width:700px}`, `<div class="card">${panel}</div>`);
const across = (last: string, css = '') => `<div class="across"${css}><p class="item">Design system</p><p class="item">Release notes</p>${last}</div>`;
const down = (name: string) => `<div class="down">${Array.from({ length: 8 }, (_, index) => `<p${index === 6 ? ` class="${name}"` : ''}>Line ${index} of the list</p>`).join('')}</div>`;
test('text-contrast measures text that a panel in a card scrolls into view', () => auditCases('scrolled-card-contrast', 'text-contrast', [
  { name: 'pale text at the side', html: page(across('<p class="item pale">Prototypes</p>')), expected: ['failed'] },
  { name: 'pale text on a bar at the side', html: page(across('<p class="item bar">Prototypes</p>')), expected: ['failed'] },
  { name: 'dark text at the side', html: page(across('<p class="item">Prototypes</p>')), expected: [] },
  { name: 'pale text below', html: page(down('pale')), expected: ['failed'] },
  { name: 'dark text below', html: page(down('dark')), expected: [] },
  { name: 'table columns at the side', html: page('<div style="overflow-x:auto"><table><tr><th>Name</th><th>City</th><th class="pale">Status</th></tr><tr><td>Ada</td><td>Paris</td><td class="pale">Waiting for reply</td></tr></table></div>'), expected: ['failed', 'failed'] },
  { name: 'light text on a dark card', html: page(across('<p class="item" style="background:none;color:#eee">Prototypes</p>'), ';background:#111'), expected: [] },
  { name: 'dark text on a dark card', html: page(across('<p class="item" style="background:none;color:#444">Prototypes</p>'), ';background:#111'), expected: ['failed'] },
  // No user can scroll this text into view.
  { name: 'pale text in a card that does not scroll', html: page(across('<p class="item pale">Prototypes</p>', ' style="overflow:visible"')), expected: [] },
  { name: 'pale text outside a card that scrolls down only', html: page(`<div class="down" style="overflow-x:hidden">${across('<p class="item pale">Prototypes</p>', ' style="overflow:visible;width:560px;height:160px"')}</div>`), expected: [] },
  // The text beside the card keeps its own background.
  { name: 'light text beside a white card', html: page(across('<p class="item">Prototypes</p>')).replace('<div class="card">', '<div style="display:grid;background:#111"><div class="card">').replace(/<\/div>\s*$/, '</div>') + '<p style="background:#111;color:#eee">Notes</p>', expected: [] },
]));
