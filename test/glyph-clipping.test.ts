import { test } from 'node:test';
import { auditCases, html } from './audit-cases.js';

const css = 'h2{margin:0;font:700 40px/1 Arial,sans-serif;overflow:hidden}.one{white-space:nowrap}';

test('content-clipping measures the glyphs, not the empty space in a tight line', async () => {
  const cases = [
    { name: 'tight heading', html: html(`${css}h2{height:36px;line-height:36px}`, '<h2 class="one">Make it work</h2>'), expected: [] },
    { name: 'scaled tight heading', html: html(`${css}h2{height:36px;line-height:36px;transform:scale(.5)}`, '<h2 class="one">Make it work</h2>'), expected: [] },
    { name: 'uppercase tight heading', html: html(`${css}h2{height:34px;line-height:34px;text-transform:uppercase}`, '<h2 class="one">Make it work</h2>'), expected: [] },
    { name: 'cut descenders', html: html(`${css}h2{height:34px}`, '<h2 class="one">Paying by group</h2>'), expected: ['failed' as const] },
    { name: 'cut capitals', html: html(`${css}h2{line-height:20px}`, '<h2 class="one">Make it work</h2>'), expected: ['failed' as const] },
    { name: 'cut accent', html: html(`${css}h2{height:28px;line-height:28px}`, '<h2 class="one">Élan Ångström</h2>'), expected: ['failed' as const] },
    { name: 'hidden second line', html: html(`${css}h2{height:40px;width:200px}`, '<h2>Make it work every time</h2>'), expected: ['failed' as const] },
    { name: 'cut on the side', html: html(`${css}h2{height:36px;line-height:36px;width:100px}`, '<h2 class="one">Make it work</h2>'), expected: ['failed' as const] },
    { name: 'rotated line keeps its full box', html: html(`${css}h2{height:36px;line-height:36px;width:300px;transform:rotate(180deg)}`, '<h2 class="one">Make it work</h2>'), expected: ['failed' as const] },
  ];
  await auditCases('glyph-clipping', 'content-clipping', cases);
});
