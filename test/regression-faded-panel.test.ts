import { test } from 'node:test';
import { auditCases, html } from './audit-cases.js';

// A side menu fades its two ends. Each link has a thin line beside its text.
const fade = 'mask-image:linear-gradient(transparent,#fff 12px,#fff calc(100% - 12px),transparent)';
const menu = (link: string, { mask = fade, css = '', extra = '' } = {}) => html(`
  header{height:60px;background:#fff}.menu{height:200px;overflow-y:auto;${mask}}
  .menu a{display:block;position:relative;box-sizing:border-box;height:40px;padding:10px 0 0 20px;color:#222;font-size:14px;text-decoration:none}
  .menu a::before{content:"";position:absolute;left:4px;top:0;width:1px;height:40px;background:#999}${css}`,
`<header><b style="position:relative">Guide</b></header><aside style="width:240px;background:#f1f1f1"><div class="menu">${extra}${Array.from({ length: 12 }, (_, index) => `<a href="#${index}"${index === 1 ? ` style="${link}"` : ''}>Lesson ${index}</a>`).join('')}</div></aside>
<script>document.querySelector('.menu').scrollTop=240</script>`);
test('text-contrast measures a link that a faded menu scrolled out of view', () => auditCases('faded-panel', 'text-contrast', [
  { name: 'dark link', html: menu(''), expected: [] },
  { name: 'pale link', html: menu('color:#aaa'), expected: ['failed'] },
  { name: 'dark link on its own translucent color', html: menu('background:rgba(0,0,0,.1)'), expected: [] },
  { name: 'pale link on its own translucent color', html: menu('color:#777;background:rgba(0,0,0,.1)'), expected: ['failed'] },
  // The mask has no part that shows the full color of the text. Each link that is out of view stays unresolved.
  { name: 'mask that fades all of the menu', html: menu('color:#555', { mask: 'mask-image:linear-gradient(transparent,#fff)' }), expected: Array.from({ length: 7 }, () => 'unresolved' as const) },
  { name: 'picture behind the link', html: menu('color:#555;background-image:linear-gradient(90deg,#fff,#000)'), expected: ['unresolved'] },
]));

// A toolbar that is almost opaque covers a drawing.
const bar = (select: string, panel = 'rgba(0,0,0,.9)', drawing = '') => html(`.sheet{position:absolute;inset:0;background:repeating-linear-gradient(90deg,#fff 0 30px,#bbb 30px 32px)}
  .bar{position:fixed;left:20px;bottom:0;width:300px;height:46px;background:${panel}}.bar select{appearance:none;margin:8px;padding:0 10px;height:30px;border:1px solid #555;background:none;font-size:14px}`,
`<div class="sheet" style="${drawing}"></div><div class="bar"><select aria-label="Format" style="${select}"><option>LaTeX</option><option>Typst</option></select></div>`);
test('text-contrast measures a select box on a translucent bar', () => auditCases('translucent-bar-select', 'text-contrast', [
  { name: 'light text', html: bar('color:#f5f5f5'), expected: [] },
  { name: 'dim text', html: bar('color:#555'), expected: ['failed'] },
  // A pointer does not find this drawing. Only its layer shows that it is behind the bar.
  { name: 'light text above a drawing on a lower layer', html: bar('color:#f5f5f5', undefined, 'z-index:-1;pointer-events:none'), expected: [] },
  { name: 'dim text above a drawing on a lower layer', html: bar('color:#555', undefined, 'z-index:-1;pointer-events:none'), expected: ['failed'] },
  { name: 'text with a drawing that can be above the bar', html: bar('color:#f5f5f5', undefined, 'z-index:1;pointer-events:none'), expected: ['unresolved'] },
  { name: 'text on a bar that shows the drawing', html: bar('color:#777', 'rgba(0,0,0,.3)'), expected: ['unresolved'] },
]));
