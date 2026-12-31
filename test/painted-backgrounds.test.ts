import { test } from 'node:test';
import { auditCases, html } from './audit-cases.js';

const failed = ['failed' as const];
const dots = "url(\"data:image/svg+xml,%3Csvg width='100' height='100' xmlns='http://www.w3.org/2000/svg'%3E%3Ccircle cx='46' cy='16' r='3.5' fill='%237793bc'/%3E%3C/svg%3E\")";
const card = (css: string, frame: string, text = 'Full details for every order') => html(`main{padding:24px}.frame{${frame}}.card{padding:16px;background:#4a6fa5;color:#fff;font-size:16px;${css}}`, `<main><div class="frame"><div class="card"><p>${text}</p></div></div></main>`);
test('text-contrast measures text with a filter that does not change it', () => auditCases('idle-filter', 'text-contrast', [
  { name: 'brightness without a change', html: card(`background-image:${dots}`, 'filter:brightness(1)'), expected: [] },
  { name: 'pale text and brightness without a change', html: card(`background-image:${dots};color:#8fa6c8`, 'filter:brightness(1)'), expected: failed },
  { name: 'shadow of a solid card', html: card(`background-image:${dots}`, 'filter:drop-shadow(0 4px 12px rgba(0,0,0,.4))'), expected: [] },
  { name: 'pale text in a card with a shadow', html: card(`background-image:${dots};color:#8fa6c8`, 'filter:drop-shadow(0 4px 12px rgba(0,0,0,.4))'), expected: failed },
]));

const spots = (css: string) => html(`main{padding:24px}p{margin:0;width:max-content;font-size:18px;line-height:24px;color:#fff2b3;background:#4a6fa5 ${css}}`, '<main><p>Full details for every order in this list</p></main>');
test('text-contrast accepts a few small spots behind text, but not a band across it', () => auditCases('spots-behind-text', 'text-contrast', [
  { name: 'one spot behind one letter', html: spots('radial-gradient(circle at 62px 13px,#7793bc 5px,transparent 5.5px)'), expected: [] },
  { name: 'band across each letter', html: spots('linear-gradient(#7793bc 9px,transparent 9px)'), expected: failed },
  { name: 'dark spot behind some words', html: spots('linear-gradient(90deg,transparent 40px,#a9bddb 40px 180px,transparent 180px)'), expected: failed },
]));

// Bands of two pale shades move behind the text. Both shades are behind the text in each capture.
const wave = (color: string, shades: [string, string]) => html(`main{position:relative;height:200px;overflow:hidden}p{position:absolute;top:40px;left:24px;margin:0;color:${color}}i{position:absolute;inset:0;pointer-events:none;background:repeating-linear-gradient(90deg,${shades[0]} 0 20px,${shades[1]} 20px 40px)}`,
  `<main><i></i><p>Remember my password</p></main><script>let turn=0;setInterval(()=>document.querySelector('i').style.backgroundPosition=(turn+=7)+'px 0',90)</script>`);
test('text-contrast measures text on a background that moves between two pale shades', () => auditCases('pale-wave', 'text-contrast', [
  { name: 'readable on each shade', html: wave('#333', ['#fff', '#f1f3f5']), expected: [] },
  { name: 'color that becomes darker with each capture', html: html('p{padding:8px;width:max-content;color:#333}', `<p>Remember my password</p><script>let shade=255;const set=CSS.highlights.set.bind(CSS.highlights),draw=()=>document.querySelector('p').style.background='linear-gradient(rgb('+shade+','+shade+','+shade+'),rgb('+(shade-4)+','+shade+','+shade+'))';draw();CSS.highlights.set=(name,highlight)=>{shade=Math.max(155,shade-5);draw();return set(name,highlight)}</script>`), expected: ['unresolved'] },
  { name: 'pale on each shade', html: wave('#999', ['#fff', '#f1f3f5']), expected: failed },
]));

const cover = (color: string, z: number) => html(`main{position:relative;height:120px}h2{position:absolute;top:10px;left:10px;margin:0;color:${color}}canvas{position:absolute;inset:0;z-index:${z}}`,
  `<main><h2>Make wallpapers</h2><canvas width="340" height="120"></canvas></main><script>const c=document.querySelector('canvas').getContext('2d');c.fillStyle='#fff';c.fillRect(0,0,340,120)</script>`);
test('text-contrast does not report text that a drawing hides', () => auditCases('drawing-over-text', 'text-contrast', [
  { name: 'text behind the drawing', html: cover('#ddd', 1), expected: [] },
  { name: 'text behind a fixed notice', html: cover('#ddd', 1).replace('canvas{position:absolute', 'canvas{position:fixed'), expected: failed },
  { name: 'pale text on the drawing', html: cover('#ddd', -1), expected: failed },
]));

// The check captures only a few parts of a long page. It must measure these captions without a capture.
const tables = (color: string, count: number) => html(`table{border-collapse:collapse;margin-bottom:1500px}td{border:1px solid #777;padding:8px}caption{white-space:nowrap;max-width:0;text-align:left;color:${color}}`,
  Array.from({ length: count }, (_, i) => `<table><caption>Table ${i + 1}. Metadata reference table definition with the name of each column and its type in the database. The next part of this caption is outside a wide window too, because it is one long line that never wraps to a second line.</caption><tr><td>Name</td><td>Type</td></tr></table>`).join(''));
test('text-contrast measures captions that are wider than a long page', () => auditCases('wide-caption', 'text-contrast', [
  { name: 'readable', html: tables('#7a2518', 12), expected: [] },
  { name: 'pale', html: tables('#bbb', 2), expected: ['failed', 'failed'] },
]));

const device = (color: string) => html(`main{height:260px}.frame{position:relative;width:200px;height:100px;background:#0d0d0d;transform:scale(1.2);transform-origin:0 0}.frame::before{content:"Notebook";position:absolute;z-index:1;left:50px;top:78px;width:100px;height:16px;font-size:12px;line-height:16px;text-align:center;color:${color}}.frame::after{content:"";position:absolute;left:2px;top:74px;width:196px;height:24px;background:#272626}`, '<main><div class="frame"></div></main>');
test('text-contrast measures a generated label on the generated bar of the same element', () => auditCases('label-on-bar', 'text-contrast', [
  { name: 'readable', html: device('#c8cacb'), expected: [] },
  { name: 'dark on dark', html: device('#444'), expected: failed },
]));

const accepted = { exceptions: [{ selector: 'nav, nav a', rules: ['viewport-bounds' as const], reason: 'The other check reports this overflow.' }] };
const tools = (css: string) => html(`html,body{overflow:hidden}nav{display:flex;width:2000px}nav a{flex:none;width:1000px;text-align:right}${css}`, '<nav><a href="#print">Print</a><a href="#help">Help</a></nav><p>Orders</p>');
test('horizontal-overflow reports overflow that the body cuts only when content is lost', () => auditCases('still-window', 'horizontal-overflow', [
  { name: 'decoration outside a still window', html: html('html,body{overflow:hidden}main{position:relative;height:200px}main::before{content:"";position:absolute;inset:-60px;background:#eef}p{position:relative}', '<main><p>Orders</p></main>'), expected: [] },
  { name: 'link that a still window cuts', html: tools(''), policy: accepted, expected: failed },
  { name: 'transparent closed menu', html: tools('nav{opacity:0}'), policy: accepted, expected: [] },
  { name: 'decoration that shifts a window with hidden overflow', html: html('body{overflow-x:hidden}main{position:relative;height:200px}main::before{content:"";position:absolute;inset:0 -60px 0 0;background:#eef}p{position:relative}', '<main><p>Orders</p></main>'), expected: failed },
  { name: 'decoration that makes the page scroll', html: html('i{position:absolute;inset:0 -40px 0 0;background:#eef}', '<i></i><p style="position:relative">Orders</p>'), policy: { exceptions: [{ selector: 'i', rules: ['viewport-bounds'], reason: 'This is a decoration.' }] }, expected: failed },
]));

const marker = (color: string, stroke: string, css = '') => html(`body{background:#0a0a0f}h2{position:relative;z-index:0;width:max-content;margin:0 0 900px;font-size:20px;color:${color}}h2::before{content:"";position:absolute;z-index:-1;left:-2px;right:-2px;bottom:2px;height:9px;background:${stroke};transform:rotate(-3deg)}${css}`,
  Array.from({ length: 12 }, (_, i) => `<h2>Release step ${i + 1}</h2>`).join(''));
test('text-contrast measures headings on a highlighter stroke in a long page', () => auditCases('highlighter-stroke', 'text-contrast', [
  { name: 'readable on the page and on the stroke', html: marker('#fafafa', 'rgba(139,92,246,.5)'), expected: [] },
  { name: 'pale on the page and on the stroke', html: marker('#444', 'rgba(60,60,70,.5)'), expected: Array.from({ length: 12 }, () => 'failed' as const) },
]));

const chart = (mark: string, fill = '#3f3f46') => html('svg{display:block}', `<svg width="340" height="80" role="img" aria-label="Order steps">${mark}<text x="20" y="45" font-size="16" fill="${fill}">Hello Bob, how are you today?</text></svg>`);
test('text-contrast accepts a thin chart line behind one letter', () => auditCases('chart-line', 'text-contrast', [
  { name: 'thin line across the text', html: chart('<line x1="103" x2="103" y1="0" y2="80" stroke="#a78bfa" stroke-width="2"/>'), expected: [] },
  { name: 'bar behind some letters', html: chart('<rect x="60" y="0" width="60" height="80" fill="#a78bfa"/>'), expected: ['failed'] },
  { name: 'line along the text', html: chart('<line x1="0" x2="340" y1="40" y2="40" stroke="#a78bfa" stroke-width="2"/>'), expected: ['failed'] },
  { name: 'many thin lines', html: chart(Array.from({ length: 24 }, (_, i) => `<line x1="${22 + i * 9}" x2="${22 + i * 9}" y1="0" y2="80" stroke="#a78bfa" stroke-width="4"/>`).join('')), expected: ['failed'] },
  { name: 'pale text with a thin line', html: chart('<line x1="103" x2="103" y1="0" y2="80" stroke="#a78bfa" stroke-width="2"/>', '#bbb'), expected: ['failed'] },
]));

// A first letter in another color cannot be measured from captures, so the calculation must give the result.
const glowing = (card: string, sky = 'z-index:-2') => html(`body{background:#1a1a1a}.sky{position:fixed;inset:0;${sky}}.sky i{position:absolute;inset:0;background:radial-gradient(closest-side,rgba(240,120,190,.5),transparent);will-change:transform;transform:translateY(20px);pointer-events:none}section{position:relative}section::before{content:"";position:absolute;inset:0;z-index:-1;background:radial-gradient(closest-side,rgba(240,120,190,.3),transparent)}.card{color:#929292;padding:20px;${card}}p::first-letter{color:#a2a2a2}`,
  `<div class="sky"><i></i></div><section>${'<div class="card"><p>Use the plans that you have.</p></div>'.repeat(12)}</section>`);
test('text-contrast ignores a glow behind an opaque card', () => auditCases('glow-behind-card', 'text-contrast', [
  { name: 'readable text', html: glowing('position:relative;background:#171717'), expected: [] },
  { name: 'faint text', html: glowing('position:relative;background:#171717;color:#444'), expected: Array.from({ length: 12 }, () => 'failed' as const) },
  { name: 'effect that is not visible', html: html('.card{position:relative;background:#202020;color:#ddd}.card::after{content:"";position:absolute;inset:-1px;opacity:0;background:radial-gradient(red,blue)}.card{margin-bottom:900px}', '<div class="card"><p>Use the plans that you have.</p></div>'.repeat(12)), expected: [] },
]));
