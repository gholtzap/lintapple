import { test } from 'node:test';
import { auditCases, html } from './audit-cases.js';

// The viewport takes its overflow from html, or from body when html overflow is visible.
// That element is the viewport, not a clip box. Other html and body overflow still clips.
const scrolled = (css: string, body: string, script: string) => html(css, `${body}<script>scrollTo(0, 900);${script}</script>`);
const tall = '<div style="height:1000px"></div><p>Visible text after scroll</p><div style="height:1500px"></div>';
const art = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"><rect width="200" height="100" fill="blue"/></svg>');
const image = `<img class="preview" alt="Preview" width="200" height="100" src="${art}">`;
const bodyClip = 'html{overflow:hidden}body{overflow:hidden;height:100px;margin:0}';

test('Viewport overflow does not clip text', () => auditCases('viewport-overflow-text', 'content-clipping', [
  { name: 'hidden html, text below the fold', html: html('html{overflow:hidden}', '<p>Top text</p><div style="height:1500px"></div><p>Text below the fold</p>'), expected: [] },
  { name: 'hidden html after scroll', html: scrolled('', tall, "document.documentElement.style.overflow='hidden'"), expected: [] },
  { name: 'hidden body with a full-height html and body', html: scrolled('html,body{height:100%}body{box-sizing:border-box}', tall, "document.body.style.overflow='hidden'"), expected: [] },
  { name: 'absolute text whose containing block is the initial containing block', html: html(bodyClip, '<p style="position:absolute;top:200px;left:16px">Absolutely positioned text below body</p>'), expected: [] },
  { name: 'body clips its own text when html overflow is hidden', html: html(bodyClip, '<div style="height:200px"></div><p>Text below body</p>'), expected: ['failed'] },
  { name: 'positioned body clips absolute text', html: html(`${bodyClip}body{position:relative}`, '<p style="position:absolute;top:200px;left:16px">Absolutely positioned text below body</p>'), expected: ['failed'] },
]));

test('Viewport overflow does not crop images', () => auditCases('viewport-overflow-image', 'image-framing', [
  { name: 'hidden html after scroll', html: scrolled('', `<div style="height:1000px"></div>${image}<div style="height:1500px"></div>`, "document.documentElement.style.overflow='hidden'"), expected: [], policy: { fullImageSelectors: ['img.preview'] } },
  { name: 'body clips the image when html overflow is hidden', html: html(bodyClip, `<div style="height:200px"></div>${image}`), expected: ['failed'], policy: { fullImageSelectors: ['img.preview'] } },
]));

const pop = (css: string) => html(`body{margin:0}.pop{position:absolute;top:100px;left:0}.pop button{width:40px;height:40px;padding:0}${css}`, '<p>Short page</p><div class="pop"><button>B</button></div>');
test('Viewport overflow does not shrink control hit areas', () => auditCases('viewport-overflow-control', 'control-size', [
  { name: 'hidden horizontal body overflow', html: pop('body{overflow-x:hidden}'), expected: [], policy: { minControlSize: 24 } },
  { name: 'hidden horizontal html overflow', html: pop('html{overflow-x:hidden}'), expected: [], policy: { minControlSize: 24 } },
  { name: 'button below the fold', html: pop('body{overflow-x:hidden}.pop{top:1200px}'), expected: [], policy: { minControlSize: 24 } },
  { name: 'body scroll region when html overflow is hidden', html: html('html{overflow:hidden}body{overflow:auto;height:20px;margin:0}button{width:40px;height:40px;padding:0}', '<button>B</button>'), expected: ['failed'], policy: { minControlSize: 24 } },
]));

const wide = '<div style="width:1600px">Wide</div>';
test('Clipped page overflow is still reported', () => auditCases('viewport-overflow-horizontal', 'horizontal-overflow', [
  { name: 'clipped html', html: html('html{overflow-x:clip}', wide), expected: ['failed'] },
  { name: 'clipped body', html: html('body{overflow-x:clip}', wide), expected: ['failed'] },
  { name: 'hidden body', html: html('body{overflow-x:hidden}', wide), expected: ['failed'] },
]));
