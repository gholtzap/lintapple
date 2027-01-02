import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { checkPage } from '../src/index.js';
import { auditCases, html } from './audit-cases.js';

const failed = 'failed' as const, unresolved = 'unresolved' as const;
// The second cell starts outside the scroll region.
const region = (css: string, cell = 'Billing') => html(`.region{width:200px;overflow-x:auto;background:white}.row{display:flex;width:900px}.row>*{flex:0 0 450px}${css}`, `<div class="region"><div class="row"><p>Orders</p><p class="far">${cell}</p></div></div>`);
test('text-contrast measures text that is scrolled out of a local region', () => auditCases('scrolled-contrast', 'text-contrast', [
  { name: 'readable text', html: region(''), expected: [] },
  { name: 'faint text', html: region('.far{color:#aaa}'), expected: [failed] },
  { name: 'dark text on a dark cell', html: region('.far{background:#222}'), expected: [failed] },
  { name: 'light text on a dark cell', html: region('.far{background:#222;color:white}'), expected: [] },
  { name: 'translucent cell over a dark region', html: region('.region{background:#000}.row{color:white}.far{background:rgba(255,255,255,.9)}'), expected: [failed] },
  { name: 'text below a vertical region', html: html('.region{height:60px;overflow-y:auto}.far{margin-top:200px;color:#aaa}', '<div class="region"><p>Orders</p><p class="far">Billing</p></div>'), expected: [failed] },
  { name: 'image background', html: region('.far{background-image:linear-gradient(#fff,#000)}'), expected: [unresolved] },
  { name: 'covered text', html: region('.far{position:relative}.far i{position:absolute;inset:0;background:#111}', 'Billing<i></i>'), expected: [unresolved] },
]));

// The heading sticks to the top of the panel and covers more than half of one link.
const pages = (color: string) => html(`nav{height:160px;overflow-y:auto;width:200px;line-height:20px;background:#fff}h2{position:sticky;top:0;margin:0;font-size:16px;line-height:30px;background:#fff;box-shadow:0 0 8px 8px #fff;z-index:1}a{display:block;padding:6px 0;color:${color};text-decoration:none}`,
  `<nav aria-label="Pages"><h2>Pages</h2>${['Kernel setup', 'Boot problems', 'Fan speed', 'Power limits', 'Drivers', 'Display output', 'Sensors', 'Updates'].map((name, i) => `<a href="#p${i}">${name}</a>`).join('')}</nav><script>document.querySelector('nav').scrollTop=51</script>`);
test('text-contrast measures a link that is partly under a sticky heading', () => auditCases('sticky-heading-contrast', 'text-contrast', [
  { name: 'readable links', html: pages('#222'), expected: [] },
  // The panel scrolls each link away from the heading. Each link then has the background of the panel.
  { name: 'two pale links and the pale link under the heading', html: pages('#222').replace('</style>', 'a:nth-of-type(-n+4){color:#bbb}</style>'), expected: [failed, failed, failed, failed] },
  { name: 'pale links', html: pages('#bbb'), expected: Array.from({ length: 8 }, () => failed) },
]));

const beside = (css: string) => html(`main{position:relative;background:white}p,aside{margin:0;width:300px}aside{position:absolute;top:0;left:20px;height:40px}${css}`, '<main><p>Orders for this month</p><aside></aside></main>');
test('text-contrast measures text below a transparent box', () => auditCases('overlapped-contrast', 'text-contrast', [
  { name: 'readable text', html: beside(''), expected: [] },
  { name: 'faint text', html: beside('p{color:#aaa}'), expected: [failed] },
  { name: 'faint text that leaves a box of the same color', html: beside('p{width:60px;white-space:nowrap;background:white;color:#aaa}'), expected: [failed] },
  { name: 'text below a dark translucent box', html: beside('aside{left:60px;background:rgba(0,0,0,.8)}'), expected: [failed] },
]));

const select = (css: string) => html(`select{appearance:none;width:160px;height:36px;padding:0 32px 0 12px;border:1px solid #888;background:white url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 8 8'/%3E") no-repeat right 10px center/12px 12px;${css}}`, '<label>Size <select><option>Small</option></select></label>');
test('text-contrast measures a select with an arrow image', () => auditCases('select-arrow-contrast', 'text-contrast', [
  { name: 'readable text', html: select('color:#111'), expected: [] },
  { name: 'faint text', html: select('color:#aaa'), expected: [failed] },
  { name: 'arrow at the full end', html: select('color:#aaa;background-position:100% 50%'), expected: [failed] },
  { name: 'image below the text', html: select('color:#aaa;background-position:14px 50%'), expected: [failed] },
  { name: 'short option that ends before the arrow', html: select('color:#aaa;padding:0 12px'), expected: [failed] },
  { name: 'option that reaches the arrow', html: select('color:#aaa;padding:0 12px;width:60px'), expected: [failed] },
  { name: 'image that repeats', html: select('color:#aaa;background-repeat:repeat'), expected: [failed] },
]));

test('text-contrast measures a placeholder in a closed menu', () => auditCases('closed-placeholder-contrast', 'text-contrast', [
  { name: 'faint placeholder', html: html('nav{position:fixed;top:0;left:0;width:280px;height:100px;transform:translateX(-100%);background:#fff}input::placeholder{color:#bbb}', '<nav><input aria-label="Search" placeholder="Search docs"></nav>'), expected: [failed] },
  { name: 'readable placeholder', html: html('nav{position:fixed;top:0;left:0;width:280px;height:100px;transform:translateX(-100%);background:#fff}input::placeholder{color:#555}', '<nav><input aria-label="Search" placeholder="Search docs"></nav>'), expected: [] },
]));

const cutIcon = (color: string) => html(`.table{width:100px;overflow:hidden;background:#fff}.row{display:flex;width:200px}.name{flex:none;width:92px}.icon::before{content:"Sort";color:${color}}body{background:#456}`, '<div class="table"><div class="row"><span class="name">Name</span><span class="icon"></span></div></div>');
test('text-contrast measures generated text that a box cuts', () => auditCases('cut-generated-contrast', 'text-contrast', [
  { name: 'faint text', html: cutIcon('#bbb'), expected: [failed] },
  { name: 'readable text', html: cutIcon('#333'), expected: [] },
  { name: 'text that is scrolled out of view', html: cutIcon('#bbb').replace('width:92px', 'width:110px').replace('overflow:hidden', 'overflow:auto'), expected: [failed] },
  { name: 'text that the box cuts fully', html: cutIcon('#bbb').replace('width:92px', 'width:110px'), expected: [] },
]));

const shadowed = (css: string) => html('', `<button style="border:0;${css}">Apply filters</button>`);
test('text-contrast measures text with a shadow', () => auditCases('shadow-contrast', 'text-contrast', [
  { name: 'pale text with a light shadow', html: shadowed('color:#fff;background:#479eff;text-shadow:1px 1px 0 rgba(0,0,0,.07)'), expected: [failed] },
  { name: 'readable text with a shadow', html: shadowed('color:#fff;background:#333;text-shadow:1px 1px 0 rgba(0,0,0,.9)'), expected: [] },
  { name: 'shadow that makes pale text readable', html: shadowed('color:#fff;background:#bbb;text-shadow:1px 1px 0 rgba(0,0,0,.9)'), expected: [unresolved] },
  { name: 'shadow that crosses the text color', html: shadowed('color:#777;background:#fff;text-shadow:1px 1px 0 rgba(0,0,0,.9)'), expected: [unresolved] },
]));

const chart = (css: string) => html(`@keyframes appear{from{opacity:0}}@keyframes blink{50%{opacity:.5}}.chart{${css}}`, '<div class="chart"><svg width="200" height="60" role="img" aria-label="Orders"><text x="10" y="30" font-size="14" fill="#bbb">Orders</text></svg></div>');
// Each paint step of the check changes the text style. The box then changes its color.
const flicker = (level: number) => chart('').replace('<text', '<rect width="200" height="60" fill="#fff"/><text').replace('</div>', `</div><script>let step=0;new MutationObserver(()=>document.querySelector("rect").setAttribute("fill",++step%2?"#fff":"rgb(${level},${level},${level})")).observe(document.querySelector("text"),{attributes:true})</script>`);
test('text-contrast measures SVG text after an animation ends', () => auditCases('animated-svg-contrast', 'text-contrast', [
  { name: 'finished animation', html: chart('animation:appear 1ms linear -1s'), expected: [failed] },
  { name: 'text before the left page edge', html: chart('margin-left:-150px'), expected: [] },
  { name: 'chart that draws again after a capture', html: chart('').replace('<text', '<rect width="200" height="60" fill="#fff"/><text').replace('</div>', '</div><script>const bar=document.querySelector("rect"),watch=new MutationObserver(()=>{watch.disconnect();const start=performance.now();requestAnimationFrame(function draw(){const part=(performance.now()-start)/400;bar.setAttribute("fill",part<1?`rgb(${Math.round(part*255)},0,0)`:"#fff");if(part<1)requestAnimationFrame(draw)})});watch.observe(document.querySelector("text"),{attributes:true})</script>'), expected: [failed] },
  { name: 'small capture differences', html: flicker(253), expected: [failed] },
  { name: 'background that changes in each capture', html: flicker(200), expected: [unresolved] },
  { name: 'animation that repeats', html: chart('animation:blink 1s linear infinite'), expected: [unresolved] },
]));

// The root, or the body, has no height. The browser clips at the edges of the window only.
const shell = (css: string, color: string) => html(css, `<div style="position:absolute;top:20px;left:20px;color:${color}">Project details</div>`);
test('text-contrast checks a page whose root box has no height', () => auditCases('empty-root', 'text-contrast', [
  { name: 'fixed body', html: shell('html{overflow:hidden}body{position:fixed;inset:0;margin:0}', '#bbb'), expected: [failed] },
  { name: 'body with positioned content', html: shell('body{overflow:hidden;margin:0}', '#bbb'), expected: [failed] },
  { name: 'readable text in a fixed body', html: shell('html{overflow:hidden}body{position:fixed;inset:0;margin:0}', '#111'), expected: [] },
]));

// The delay puts each check at a different moment of the same fade.
const pulse = (from: number, to: number, delay: number) => html(`p{color:#000;animation:pulse 2s linear ${delay}s infinite}@keyframes pulse{from{opacity:${from}}50%{opacity:${to}}}`, '<p>Loading</p>');
test('text-contrast gives one result for text that never stops fading', () => auditCases('fading-text', 'text-contrast', [
  { name: 'near its faintest moment', html: pulse(.3, .9, -2), expected: [unresolved] },
  { name: 'near its strongest moment', html: pulse(.3, .9, -.8), expected: [unresolved] },
  { name: 'readable at each moment', html: pulse(.7, 1, -2), expected: [] },
  { name: 'fade that starts from nothing', html: pulse(0, 1, -.8), expected: [unresolved] },
  { name: 'pale at each moment', html: pulse(.5, 1, -.8).replace('color:#000', 'color:#999'), expected: [failed] },
  { name: 'pale text in a fade that starts from nothing', html: pulse(0, 1, -2).replace('color:#000', 'color:#999'), expected: [failed] },
]));

const nested = (outer: string, inner = '') => html('', `<svg width="200" height="60" role="img" aria-label="Orders"><rect width="200" height="60" fill="#fff"/><text x="10" y="30" font-size="14" fill="${outer}">All <tspan ${inner}>orders</tspan></text></svg>`);
test('text-contrast measures SVG text with nested parts', () => auditCases('nested-svg-contrast', 'text-contrast', [
  { name: 'dark text', html: nested('#111'), expected: [] },
  { name: 'pale text is reported once', html: nested('#bbb'), expected: [failed] },
  { name: 'pale part in dark text', html: nested('#111', 'fill="#bbb"'), expected: [failed] },
  { name: 'pale text around a dark part', html: nested('#bbb', 'fill="#111"'), expected: [failed] },
]));

const search = (css: string) => html(`input{box-sizing:border-box;width:200px;height:32px;padding:0 8px 0 32px;border:1px solid #111;font:inherit;background:#fff url("data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' width='16' height='16'><rect width='16' height='16'/></svg>") no-repeat 8px 8px/16px;${css}}`, '<input aria-label="Search">');
test('text-contrast measures a field with an icon beside its text', () => auditCases('icon-field-contrast', 'text-contrast', [
  { name: 'dark text', html: search('color:#111'), expected: [] },
  { name: 'pale text', html: search('color:#bbb'), expected: [failed] },
  { name: 'icon under the text', html: search('color:#111;padding-left:4px'), expected: [unresolved] },
  { name: 'field that shows only its icon', html: search('color:#bbb;width:42px'), expected: [] },
  { name: 'icon with its own size', html: search('color:#111;background-size:auto'), expected: [] },
  { name: 'pale placeholder beside an icon with its own size', html: search('color:#111;background-size:auto').replace('<input', '<style>input::placeholder{color:#bbb}</style><input').replace('aria-label="Search"', 'aria-label="Search" placeholder="Search orders"'), expected: [failed] },
  { name: 'icon without a known size', html: search('color:#111;background-size:auto').replace("width='16' height='16'><rect", 'viewBox=\'0 0 16 16\'><rect'), expected: [unresolved] },
]));

const label = (css: string, inside = '') => html(`.code{position:relative;width:200px;height:80px;background:#282c34;color:#fff}.code::before{content:"json";position:absolute;top:8px;right:12px;font-size:12px;line-height:16px;${css}}`, `<div class="code">${inside}</div>`);
test('text-contrast measures a positioned label', () => auditCases('label-contrast', 'text-contrast', [
  { name: 'readable label', html: label('color:#fff'), expected: [] },
  { name: 'faded label', html: label('color:rgba(255,255,255,.2)'), expected: [failed] },
  { name: 'label over another box', html: label('color:#fff', '<div style="height:80px;background:#eee"></div>'), expected: [failed] },
]));

const editor = (shown: string) => html('.editor{position:relative;width:300px;height:48px}pre,textarea{position:absolute;inset:0;margin:0;padding:0;border:0;font:14px/24px monospace;resize:none;background:none}textarea{-webkit-text-fill-color:transparent;color:#111}', `<div class="editor"><textarea aria-label="Code">const total = 1</textarea><pre aria-hidden="true" style="color:#111">${shown}</pre></div>`);
test('text-contrast skips the transparent field of a code editor', () => auditCases('editor-contrast', 'text-contrast', [
  { name: 'same text with other line breaks', html: editor('const total<br> = 1'), expected: [] },
  { name: 'same text behind the field', html: editor('<span>const</span> total = 1'), expected: [] },
  { name: 'pale text behind the field', html: editor('const total = 1').replace('style="color:#111"', 'style="color:#bbb"'), expected: [failed] },
  { name: 'other text behind the field', html: editor('Loading'), expected: [unresolved] },
]));

const heading = (stops: string, css = '') => html(`h1{width:max-content;margin:0;font:700 40px/48px Helvetica,Arial,sans-serif;background:-webkit-linear-gradient(0deg,${stops});-webkit-background-clip:text;background-clip:text;-webkit-text-fill-color:transparent;${css}}`, '<h1>Project details</h1>');
test('text-contrast measures each part of gradient text', () => auditCases('gradient-part-contrast', 'text-contrast', [
  { name: 'readable gradient', html: heading('#003,#246'), expected: [] },
  { name: 'one half is pale', html: heading('#246 40%,#cde 60%'), expected: [failed] },
  { name: 'one letter is pale', html: heading('#246 92%,#cde 96%'), expected: [] },
]));

const skip = (css: string) => html(`a{position:absolute;top:0;left:0;color:#ddd;background:#fff;${css}}`, '<nav style="position:relative;height:24px;background:#eee"><a href="#main">Skip to content</a></nav><main id="main">Orders</main>');
test('text-contrast skips text that waits for focus', () => auditCases('waiting-contrast', 'text-contrast', [
  { name: 'shown link', html: skip(''), expected: [failed] },
  { name: 'link in an empty clip', html: skip('clip-path:inset(0 100% 100% 0)'), expected: [] },
  { name: 'link behind the page', html: skip('z-index:-1;pointer-events:none;background:none').replace('position:relative;', ''), expected: [failed] },
  { name: 'transparent text', html: skip('color:transparent'), expected: [] },
  { name: 'text for screen readers', html: skip('opacity:.01'), expected: [] },
  { name: 'faint text', html: skip('opacity:.4'), expected: [failed] },
]));

test('text-contrast measures small and rotated SVG text', () => auditCases('small-svg-contrast', 'text-contrast', [
  { name: 'text smaller than a few pixels', html: html('', '<svg width="100" height="40" viewBox="0 0 2000 800" role="img" aria-label="Keys"><rect width="2000" height="800" fill="#333"/><text x="100" y="400" font-size="60" fill="#fff">Escape</text></svg>'), expected: [] },
  { name: 'pale text at a readable size', html: html('', '<svg width="100" height="40" role="img" aria-label="Keys"><text x="10" y="30" font-size="14" fill="#bbb">Escape</text></svg>'), expected: [failed] },
]));

// The page behind the panel changes all the time.
const frosted = (css: string, extra = '') => html(`canvas{position:absolute;inset:0;width:100%;height:300px}aside{position:fixed;top:20px;left:20px;width:240px;padding:16px;backdrop-filter:blur(12px);${css}}p{margin:0;font-size:16px}`,
  `<canvas></canvas><aside><p>Orders for this month</p>${extra}</aside><script>const c=document.querySelector('canvas').getContext('2d');setInterval(()=>{for(let x=0;x<300;x+=30){c.fillStyle='hsl(0 0% '+Math.random()*100+'%)';c.fillRect(x,0,30,300)}},30)</script>`);
test('text-contrast measures text on a panel over a page that moves', () => auditCases('frosted-panel', 'text-contrast', [
  { name: 'readable on each color', html: frosted('background:rgba(255,255,255,.9);color:#222'), expected: [] },
  { name: 'faint on each color', html: frosted('background:rgba(255,255,255,.9);color:#aaa'), expected: [failed] },
  { name: 'panel that shows too much of the page', html: frosted('background:rgba(255,255,255,.2);color:#222'), expected: [unresolved] },
  { name: 'text that is scrolled out of the panel', html: frosted('background:rgba(255,255,255,.9);color:#222;overflow:auto;white-space:nowrap', '<p style="width:max-content;padding-left:260px">Closed orders</p>'), expected: [] },
  { name: 'faint text that is scrolled out of the panel', html: frosted('background:rgba(255,255,255,.9);color:#222;overflow:auto;white-space:nowrap', '<p style="width:max-content;padding-left:260px;color:#aaa">Closed orders</p>'), expected: [failed] },
  { name: 'filter that inverts the layer behind the text', html: html('div{background:#fff}section{backdrop-filter:invert(1)}p{color:#222}', '<div><section><p>Orders for this month</p></section></div>'), expected: [failed] },
  { name: 'dark layer over the text', html: frosted('background:rgba(255,255,255,.9);color:#222', '<i style="position:absolute;inset:0;background:rgba(0,0,0,.7);pointer-events:none"></i>').replace('setInterval', 'void '), expected: [failed] },
]));

const field = (css: string, attributes = 'placeholder="Search orders"') => html(`header{padding:16px;background:linear-gradient(90deg,#9ecc4c,#45b3b2)}input{width:220px;padding:4px 8px;border:0;font:16px system-ui;color:#fff;background:rgba(0,0,0,.7)}input::placeholder{color:#eee;opacity:1}${css}`, `<header><input aria-label="Search" ${attributes}></header>`);
test('text-contrast measures a field over a gradient', () => auditCases('field-over-gradient', 'text-contrast', [
  { name: 'readable placeholder', html: field(''), expected: [] },
  { name: 'faint placeholder', html: field('input{background:rgba(0,0,0,.05)}'), expected: [failed] },
  { name: 'faded placeholder', html: field('input::placeholder{opacity:.4}'), expected: [failed] },
  { name: 'readable part beside a box with a shadow', html: field('input{background:#fff}input::placeholder{color:#757575}i{position:absolute;left:60px;top:8px;width:60px;height:60px;background:#222;box-shadow:0 0 0 3px rgba(0,0,0,.15)}').replace('</header>', '<i></i></header>'), expected: [] },
  { name: 'faint part beside a box', html: field('input{background:#fff}input::placeholder{color:#aaa}i{position:absolute;left:60px;top:8px;width:60px;height:60px;background:#222}').replace('</header>', '<i></i></header>'), expected: [failed] },
  { name: 'readable value', html: field('', 'value="Orders"'), expected: [] },
  { name: 'faint value', html: field('input{background:rgba(0,0,0,.05)}', 'value="Orders"'), expected: [failed] },
  { name: 'field that is only for scripts', html: field('input{position:absolute;clip:rect(0,0,0,0);width:1px;overflow:hidden}'), expected: [] },
]));

// The background moves less than one pixel between two captures.
const drifting = (color: string) => html(`div{height:200px;padding:20px;background:repeating-linear-gradient(120deg,#123 0 90px,#234 90px 180px) 0 0/400px 3000px;animation:drift 2000s linear infinite}@keyframes drift{to{background-position:0 -3000px}}p{margin:0;font-size:20px;color:${color}}`, '<div><p>Orders for this month</p></div>');
test('text-contrast measures text on a slow background', () => auditCases('slow-background', 'text-contrast', [
  { name: 'readable text', html: drifting('#fff'), expected: [] },
  { name: 'faint text', html: drifting('#567'), expected: [failed] },
]));

const captioned = (color: string, page = '#fff') => html(`body{background:${page}}table{width:200px;background:#fff}caption{width:0;white-space:nowrap;text-align:left;color:${color}}`, '<main><table><caption>Orders this month</caption><tr><td>Paid</td></tr></table></main>');
test('text-contrast measures a caption on the background of the page', () => auditCases('caption-contrast', 'text-contrast', [
  { name: 'readable caption', html: captioned('#333'), expected: [] },
  { name: 'faint caption', html: captioned('#bbb'), expected: [failed] },
  { name: 'caption that is readable only on the table', html: captioned('#333', '#222').replace('<td>', '<td style="color:#111">'), expected: [failed] },
]));

const list = (color: string) => html(`table{border-collapse:collapse;width:300px}td{padding:0;background:#fff}td:first-child{background:#246;color:#fff;width:100px}ol{margin:0;padding-left:24px}li::marker{color:${color}}`, '<table><tr><td>Orders</td><td><ol><li>Paid</li><li>Open</li></ol></td></tr></table>');
test('text-contrast measures a list marker beside another box', () => auditCases('marker-beside-contrast', 'text-contrast', [
  { name: 'readable marker', html: list('#333'), expected: [] },
  { name: 'faint marker', html: list('#bbb'), expected: [failed, failed] },
]));

const log = (color: string, far = '') => html(`.log{width:300px;height:60px;overflow-y:auto;background:linear-gradient(90deg,#fff,#eee)}p{margin:0;height:30px;color:${color}}.far{margin-top:200px;${far}}`, '<div class="log"><p>Orders</p><p>Billing</p><p class="far">Reports</p></div>');
test('text-contrast uses the visible text of a panel for text that is scrolled away', () => auditCases('panel-text-contrast', 'text-contrast', [
  { name: 'readable text', html: log('#222'), expected: [] },
  { name: 'text with another color', html: log('#222', 'color:#aaa'), expected: [unresolved] },
  { name: 'text with its own background', html: log('#222', 'background:#222'), expected: [failed] },
]));

const stacked = (cover: string) => html(`header{position:fixed;top:0;left:0;width:300px;height:50px;background:linear-gradient(#fff,#eee)}header p{margin:0;line-height:50px;color:#aaa}.cover{${cover}}`, '<header><p>Orders</p></header><header class="cover"></header>');
test('text-contrast ignores text that another fixed bar hides', () => auditCases('hidden-bar-contrast', 'text-contrast', [
  { name: 'opaque bar', html: stacked('background:#fff'), expected: [] },
  { name: 'translucent bar', html: stacked('background:rgba(255,255,255,.3)'), expected: ['failed'] },
]));

const under = (color: string, more = '') => html(`main{height:200vh;padding-top:20px;background:#fff}h2{margin:0;font-size:16px;line-height:40px;color:${color}}nav{position:fixed;top:0;left:0;width:100%;height:40px;background:#fff}${more}`, '<main><h2>⚡ Orders</h2></main><nav></nav>');
test('text-contrast measures text that the page scrolls away from a fixed bar', () => auditCases('fixed-bar-contrast', 'text-contrast', [
  { name: 'readable text', html: under('#333'), expected: [] },
  { name: 'faint text', html: under('#aaa'), expected: [failed] },
]));

const multiplied = (css: string, wrap = '') => html(`main{background:#e0f8e0;padding:16px}var{mix-blend-mode:multiply;${css}}${wrap}`, '<main><p>Return <var>order</var></p></main>');
test('text-contrast measures multiplied text', () => auditCases('multiplied-contrast', 'text-contrast', [
  { name: 'text that only the blend makes readable', html: multiplied('color:#207d73'), expected: [] },
  { name: 'faint text', html: multiplied('color:#8bb'), expected: [failed] },
  { name: 'text in a separate layer', html: multiplied('color:#207d73', 'p{isolation:isolate}'), expected: [failed] },
]));

const leaving = (background: string) => html(`ins{display:block;height:20px;text-decoration:none;background:${background}}h2{margin:0;font-size:18px;line-height:14px;color:#111}aside{position:absolute;top:0;left:0;width:300px;height:60px}`, '<div style="position:relative"><ins><h2>Bound names</h2></ins><aside></aside></div>');
test('text-contrast measures text that leaves its box a little', () => auditCases('leaving-contrast', 'text-contrast', [
  { name: 'readable on the box and beside it', html: leaving('#e0f8e0'), expected: [] },
  { name: 'readable on one of them only', html: leaving('#222'), expected: [failed] },
]));

test('text-contrast ignores hidden generated content and fields behind an editor', () => auditCases('unseen-contrast', 'text-contrast', [
  { name: 'hidden generated box', html: html('ol{padding-left:40px}li::before{content:"x";display:none;background:#222}li::marker{color:#bbb}', '<ol><li>Paid</li></ol>'), expected: [failed] },
  { name: 'key field of an editor', html: html('div{position:relative;z-index:0;height:40px;background:#222}textarea{position:absolute;z-index:-10;top:0;left:0;width:20px;height:20px;border:0;background:#222;color:#333}', '<div><textarea aria-label="Code"></textarea></div>'), expected: [] },
]));

const faded = (color: string) => html(`.row{width:300px;mask-image:linear-gradient(90deg,#000 calc(100% - 15px),transparent)}.row::before{content:"";position:absolute;width:20px;height:2px;background:#e90}label{position:relative;color:${color}}label::after{content:"";position:absolute}`, '<div class="row"><label><span>Billing</span></label></div>');
test('text-contrast measures text in a row with a faded end', () => auditCases('faded-row-contrast', 'text-contrast', [
  { name: 'readable text', html: faded('#333'), expected: [] },
  { name: 'faint text', html: faded('#bbb'), expected: [failed] },
]));

const arrow = (color: string) => html(`.box{position:relative;width:200px}.tabs{display:flex;overflow-x:auto}.tabs span{flex:0 0 70px;color:${color}}i{position:absolute;right:0;top:0;width:50px;height:20px;background:linear-gradient(90deg,transparent,#fff)}`, '<div class="box"><div class="tabs"><span>Orders</span><span>Billing</span><span>Reports</span><span>Members</span></div><i></i></div>');
test('text-contrast ignores an arrow that covers the end of a scrolling row', () => auditCases('arrow-row-contrast', 'text-contrast', [
  { name: 'readable text', html: arrow('#333'), expected: [] },
  { name: 'faint text', html: arrow('#bbb'), expected: [failed, failed, failed, failed] },
]));

const cycle = (colors: string, css = '') => html(`span{padding:4px;color:#222;animation:cycle 300s infinite;${css}}@keyframes cycle{${colors}}`, '<span>Orders</span>');
test('text-contrast measures text on each color of an endless animation', () => auditCases('cycle-contrast', 'text-contrast', [
  { name: 'readable on each color', html: cycle('from{background:#fff}to{background:#9cf}'), expected: [] },
  { name: 'readable at the start only', html: cycle('from{background:#fff}to{background:#444}'), expected: [failed] },
  { name: 'effects canvas over the page', html: cycle('from{background:#fff}to{background:#444}', '}canvas{position:fixed;inset:0;width:100%;height:100%;pointer-events:none').replace('</span>', '</span><canvas></canvas>'), expected: [failed] },
  { name: 'readable later only', html: cycle('from{background:#444}to{background:#fff}'), expected: [failed] },
]));

const tabs = (color: string, last = '') => html(`.tabs{display:flex;width:200px;overflow-x:auto;background:linear-gradient(#fff,#eee)}.tabs span{flex:0 0 90px;color:${color}}${last}`, '<div class="tabs"><span>Orders</span><span>Billing</span><span class="last">Reports for this month</span></div>');
test('text-contrast uses the visible text of a row for text that is scrolled away', () => auditCases('row-text-contrast', 'text-contrast', [
  { name: 'readable text', html: tabs('#222'), expected: [] },
  { name: 'faint text', html: tabs('#ccc'), expected: [failed, failed, failed] },
]));

test('text-contrast reports the best case of a translucent panel', async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.setContent(html('section{position:fixed;inset:0;background:radial-gradient(#142418,#030604)}div{margin:40px;padding:16px;width:300px;background:rgba(2,8,4,.58);color:rgba(166,220,142,.45)}', '<section><div>Orders this month</div></section>'));
    const [finding, ...others] = (await checkPage(page)).findings.filter(item => item.rule === 'text-contrast');
    // The page behind the panel is almost black. A white page gives 1.7:1.
    assert.deepEqual(others, []);
    assert.equal(finding.status, 'failed');
    assert.ok(finding.contrastRatio! > 2.5 && finding.contrastRatio! < 4.5, finding.actual);
  } finally { await browser.close(); }
});

const notice = (css: string, separate = false) => html(`body{margin:0}main{padding:300px 20px;${css}}.mask{position:fixed;inset:0;background:rgba(15,23,42,.5);backdrop-filter:blur(3px)}.card{position:fixed;top:20px;left:20px;background:#fff;color:#222}`,
  `<main><p>Orders for March</p></main>${separate ? '<div class="mask"></div><div class="card" role="dialog" aria-modal="true" aria-label="Notice">Saved</div>' : '<div class="mask" role="dialog" aria-modal="true" aria-label="Notice"><div class="card">Saved</div></div>'}`);
test('text-contrast measures text behind an open modal on its own background', () => auditCases('modal-contrast', 'text-contrast', [
  { name: 'readable text', html: notice('color:#222'), expected: [] },
  { name: 'readable text with a separate backdrop', html: notice('color:#222', true), expected: [] },
  { name: 'faint text', html: notice('color:#bbb'), expected: [failed] },
  { name: 'faint text with a separate backdrop', html: notice('color:#bbb', true), expected: [failed] },
  { name: 'text on a gradient', html: notice('color:#222;background:linear-gradient(#fff,#eee)'), expected: [] },
  { name: 'faint text on a gradient', html: notice('color:#aaa;background:linear-gradient(#fff,#eee)'), expected: [failed] },
  { name: 'faint text on a gradient with a separate backdrop', html: notice('color:#aaa;background:linear-gradient(#fff,#eee)', true), expected: [failed] },
  { name: 'backdrop without a dialog', html: notice('color:#222').replace(' role="dialog" aria-modal="true"', ''), expected: [] },
]));

const menu = (css: string) => html(`nav{position:fixed;top:0;left:0;width:240px;height:100%;background:rgba(26,26,46,.85);backdrop-filter:blur(20px);transform:translateX(-240px);color:rgba(255,255,255,.85)}nav p{margin:0;padding:8px}button{all:unset;padding:8px;opacity:.58}${css}`,
  '<p>Home</p><nav aria-label="Pages"><p class="far">Guides and tutorials</p><button aria-label="Open the list">❱</button></nav>');
test('text-contrast measures a closed translucent menu', () => auditCases('closed-translucent-menu', 'text-contrast', [
  { name: 'readable text and a faded arrow', html: menu(''), expected: [] },
  { name: 'dark text', html: menu('.far{color:#444}'), expected: [failed] },
  { name: 'arrow that is too faint', html: menu('button{opacity:.15}'), expected: [failed] },
  { name: 'text that is too faint', html: menu('.far{opacity:.2}'), expected: [failed] },
]));

const photo = "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='8' height='8'%3E%3Crect width='8' height='8' fill='%23407'/%3E%3C/svg%3E\")";
const hero = (color: string, css = '', menu = 'menu') => html(`body{margin:0}header{position:fixed;top:0;left:0;right:0;z-index:4;padding:12px;color:${color};font-size:20px}.banner{height:500px;background:#407 ${photo}}main{height:1600px;padding:24px}.icon::before{content:"${menu}"}${css}`,
  '<header>Material <span class="icon"></span></header><div class="banner"></div><main><p>Project details</p></main>');
test('text-contrast measures a clear header on the banner behind it', () => auditCases('clear-header', 'text-contrast', [
  { name: 'white text on a dark banner', html: hero('#fff'), expected: [] },
  { name: 'dark text on a dark banner', html: hero('#205'), expected: [failed, failed] },
  { name: 'white text on a solid header', html: hero('#fff', 'header{background:#222}'), expected: [] },
  { name: 'white text on a white header', html: hero('#fff', 'header{background:#eee}'), expected: [failed, failed] },
]));

const parallax = (color: string) => html(`body{margin:0}.hero{position:relative;z-index:0;height:400px;overflow:hidden}.frame{position:absolute;inset:0;overflow:hidden;z-index:-100;clip-path:polygon(0 0,100% 0,100% 100%,0 100%)}.photo{position:fixed;top:0;left:0;width:100%;height:600px;pointer-events:none;background:${photo}}h2{position:relative;z-index:80;margin:0;padding:80px 24px;color:${color}}main{height:1600px;padding:24px}`,
  '<div class="hero"><h2>Project details</h2><div class="frame"><div class="photo"></div></div></div><main><p>Project details</p></main>');
test('text-contrast measures text on a fixed photo behind the page', () => auditCases('fixed-photo', 'text-contrast', [
  { name: 'white text on a dark photo', html: parallax('#f4f4f4'), expected: [] },
  { name: 'dark text on a dark photo', html: parallax('#205'), expected: [failed] },
]));

const cells = (css: string) => html(`body{margin:0}.table{position:relative;width:360px;height:560px;overflow:auto}.row{position:absolute;display:flex;width:360px;height:40px;background:#fff}.cell{box-sizing:border-box;width:90px;padding:8px;overflow:hidden;font:14px/24px system-ui}.cell div{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#333}${css}`,
  `<div class="table">${Array.from({ length: 14 }, (_, row) => `<div class="row" style="top:${row * 40}px">${Array.from({ length: 4 }, (_, cell) => `<div class="cell"><div class="c${row}${cell}">Order ${row} from store ${cell}</div></div>`).join('')}</div>`).join('')}</div>`);
test('text-contrast measures only the part of a cell text that shows', () => auditCases('cut-cells', 'text-contrast', [
  { name: 'readable cells', html: cells(''), expected: [] },
  { name: 'one pale cell', html: cells('.cell .c12{color:#aaa}'), expected: [failed] },
]));

const code = (button: string, text = 'const columns = createColumns(10)') => html(`.box{position:relative;width:260px}pre{margin:0;overflow:auto;border-radius:4px}code{display:block;width:600px;height:90px;padding:12px;background:#282c34;color:#fff;font:14px/20px monospace}button{position:absolute;top:0;right:0;border:0;padding:4px 10px;background:#eee;color:#000;font:14px/18px system-ui;${button}}`,
  `<div class="box"><pre tabindex="0"><code>\n${text}</code></pre><button>Copy</button></div>`);
test('text-contrast measures a button on the content of a scroll region', () => auditCases('button-on-region', 'text-contrast', [
  { name: 'readable translucent button', html: code('opacity:.5'), expected: [] },
  { name: 'pale label on a clear button', html: code('background:none;color:#555'), expected: [failed] },
  { name: 'light label on a clear button', html: code('background:none;color:#ddd'), expected: [] },
]));

// The phone shows a small part of the table. Most cells are outside the window, and two of them start below a frozen column.
const frozen = (css: string) => html(`body{margin:0}.region{width:200px;overflow:auto}.table{position:relative;width:700px;height:80px;background:#fff}.main,.side{position:absolute;top:0;height:80px;background:#fff}.main{left:0;width:700px;overflow:hidden}.main{overflow-x:auto}.row{display:flex;width:900px}.row p,.side p{box-sizing:border-box;flex:0 0 150px;margin:0;padding:8px;font:14px/24px system-ui;color:#333}.row p{color:#345}.start{left:0;width:320px;display:flex}.end{left:550px;width:150px}${css}`,
  '<div class="region" tabindex="0"><div class="table"><div class="main" tabindex="0"><div class="row"><p>Order 1</p><p>March</p><p class="under">Store in Berlin</p><p>Paid</p><p>Open</p><p class="far">Notes</p></div></div><div class="side start"><p>Order 1</p><p>March</p></div><div class="side end"><p>Open</p></div></div></div>');
test('text-contrast measures cells that scroll below a frozen column', () => auditCases('frozen-column', 'text-contrast', [
  { name: 'readable cells', html: frozen(''), expected: [] },
  { name: 'pale cell below the column', html: frozen('.row .under{color:#aaa}'), expected: [failed] },
  { name: 'pale cell outside the region', html: frozen('.row .far{color:#aaa}'), expected: [failed] },
]));

const bar = (css: string) => html(`main{height:1800px;padding:1px 24px}li{padding:8px 0}.bar{position:fixed;left:0;right:0;bottom:0;height:120px;background:rgba(255,255,255,.96);backdrop-filter:blur(6px)}.bar p{margin:0;padding:8px 24px;font:16px/24px system-ui;color:#222}ul{margin-top:700px}${css}`,
  '<main><ul><li>Project details</li><li class="last">Release notes</li></ul></main><aside class="bar"><p>New version</p><p>Read the guide</p></aside>');
test('text-contrast measures page text below a fixed bar without the bar', () => auditCases('below-fixed-bar', 'text-contrast', [
  { name: 'readable text', html: bar(''), expected: [] },
  { name: 'pale text', html: bar('.last{color:#aaa}'), expected: [failed] },
]));

const anchor = (color: string) => html(`h3{margin:-60px 0 0;padding-top:90px}a{color:${color}}`, '<ul><li><a href="/fonts">Font files</a></li><li><a href="/icons">Icon files</a></li></ul><h3>Project details</h3>');
test('text-contrast ignores the empty part of a heading box above other text', () => auditCases('anchor-heading', 'text-contrast', [
  { name: 'readable links', html: anchor('#224'), expected: [] },
  { name: 'pale links', html: anchor('#aac'), expected: [failed, failed] },
]));

// The last link starts inside the fixed bar and ends outside the window. An inline link with a background is at the center of the page.
const wide = (css: string) => html(`html,body{margin:0;width:100%;height:100%}.bar{position:fixed;top:0;left:0;width:100%;height:50px;background:#182a3d;display:flex;white-space:nowrap}.bar a{flex:none;padding:14px 0;color:#bcc9d1;font:16px/22px system-ui;text-decoration:none}.bar .last{margin-left:calc(100vw - 100px)}main{height:100%;text-align:center;line-height:900px}main a{padding:30px 80px;background:#06c;color:#fff;font-size:16px}${css}`,
  '<nav class="bar" aria-label="Pages"><a class="last" href="/play">Playground and examples for tables</a></nav><main><a href="/start">Start</a></main>');
test('text-contrast measures a bar link that ends outside the window on its own bar', () => auditCases('wide-bar-link', 'text-contrast', [
  { name: 'readable link', html: wide(''), expected: [] },
  { name: 'pale link', html: wide('.bar .last{color:#456}'), expected: [failed] },
]));

const highlighted = (color: string) => html(`pre{margin:0;overflow:auto;background:#272822;color:#f8f8f2;text-shadow:0 1px rgba(0,0,0,.3);font:14px/21px monospace}code{display:block;overflow:auto;padding:12px;white-space:pre}i{font-style:normal;color:${color}}`, `<pre><code tabindex="0">${'const article = '.repeat(12)}<i>articleId</i></code></pre>`);
test('text-contrast measures code with a faint shadow outside its scroll region', () => auditCases('code-shadow', 'text-contrast', [
  { name: 'readable code', html: highlighted('#a6e22e'), expected: [] },
  { name: 'dark code', html: highlighted('#b3204f'), expected: [failed] },
  { name: 'code that is readable only on the shadow', html: highlighted('#f92672'), expected: [failed] },
]));

// The heading covers all of the first link. The region was scrolled before the check.
test('text-contrast measures a link that is fully under a sticky heading', () => auditCases('sticky-heading-covers', 'text-contrast', [
  { name: 'readable links', html: pages('#222').replace('scrollTop=51', 'scrollTop=31'), expected: [] },
  { name: 'pale link under the heading', html: pages('#222').replace('scrollTop=51', 'scrollTop=31').replace('</style>', 'a:nth-of-type(1){color:#bbb}</style>'), expected: [failed] },
]));

// The borders are images of one pixel, as in the tables of the French government design system.
const ruled = (css: string) => html(`div{position:relative;width:240px}section{overflow-x:auto}div::after{content:"";position:absolute;inset:0;pointer-events:none;background:linear-gradient(#929292,#929292) 0 0/100% 1px no-repeat,linear-gradient(#929292,#929292) 0 0/1px 100% no-repeat}table{border-spacing:0;white-space:nowrap}td{padding:8px 24px;background:#f6f6f6 linear-gradient(#929292,#929292) 0 100%/100% 1px no-repeat;color:#333}${css}`,
  `<div><section tabindex="0"><table><tr>${['Paris', 'Lyon', 'Lille', 'Nantes', 'Nice', 'Brest'].map(name => `<td>${name}</td>`).join('')}</tr></table></section></div>`);
test('text-contrast measures scrolled cells with borders that are images', () => auditCases('image-borders', 'text-contrast', [
  { name: 'readable cells', html: ruled(''), expected: [] },
  { name: 'pale cells', html: ruled('td{color:#aaa}'), expected: Array.from({ length: 6 }, () => failed) },
]));

// The letters of a logo fade out and in again. The delay puts the check at a moment without letters, or with letters.
const logo = (delay: number) => html(`a span{animation:blink 20s linear ${delay}s infinite}@keyframes blink{0%,45%{opacity:0}55%,100%{opacity:1}}`, '<a href="#top" aria-label="Website logo"><span>North</span><span>wind</span></a>');
test('label-consistency gives one result for text that never stops fading', () => auditCases('fading-logo', 'label-consistency', [
  { name: 'moment without letters', html: logo(-2), expected: [failed] },
  { name: 'moment with letters', html: logo(-14), expected: [failed] },
]));

// The background is a gradient, so the contrast comes from a picture of the page.
const letters = (color: string, visible: string) => html(`a{display:block;padding:20px;background:linear-gradient(90deg,#fff,#f4f4f4);color:${color}}a span{animation:blink 9s linear -1s infinite}@keyframes blink{0%,${visible}{opacity:0}${visible},100%{opacity:1}}`, '<a href="#top"><span>North</span></a>');
test('text-contrast measures fading text that shows for most of the time', () => auditCases('mostly-visible', 'text-contrast', [
  { name: 'readable text', html: letters('#333', '25%'), expected: [] },
  { name: 'pale text', html: letters('#bbb', '25%'), expected: [failed] },
]));
test('a page check lets endless fades continue', async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.setContent(letters('#333', '25%'));
    await checkPage(page);
    const state = () => page.evaluate(() => document.getAnimations().map(({ playState, playbackRate, currentTime }) => ({ playState, playbackRate, time: Number(currentTime) })));
    const [before] = await state();
    await page.waitForTimeout(100);
    const [after] = await state();
    assert.deepEqual([after.playState, after.playbackRate], ['running', 1]);
    assert.ok(after.time > before.time);
  } finally { await browser.close(); }
});

// Each link has a small picture before its text. Most links wait below the visible part of the menu, and some are below the end of the page.
const iconMenu = (icon: string, color = '#222') => html(`nav{height:200px;overflow:auto}nav a{display:block;position:relative;height:20px;line-height:20px;color:${color}}nav a::before{content:"";background-image:linear-gradient(45deg,#06c,#9cf);${icon}}`,
  `<nav aria-label="Exports">${Array.from({ length: 60 }, (_, index) => `<a href="#part">Export ${index}</a>`).join('')}</nav>`);
test('text-contrast measures a long menu with an icon before each link', () => auditCases('icon-menu', 'text-contrast', [
  { name: 'icon beside the text', html: iconMenu('display:inline-block;width:14px;height:14px;margin-right:4px'), expected: [] },
]));

const title = (colors: string) => html(`h1{display:inline-block;font:700 48px system-ui;text-shadow:0 10px 20px rgba(22,119,255,.15);background:linear-gradient(30deg,${colors}) text;-webkit-text-fill-color:transparent}`, '<h1>Order history</h1>');
test('text-contrast measures gradient text with a faint shadow', () => auditCases('shadowed-gradient', 'text-contrast', [
  { name: 'dark gradient', html: title('#036,#024'), expected: [] },
  { name: 'pale gradient', html: title('#90d5ff,#65a5ff'), expected: ['failed'] },
]));

// A style sheet can draw the arrow of a select with two small gradients.
const choice = (color: string, attributes = '') => html(`select{appearance:none;width:160px;padding:6px 28px 6px 8px;border:1px solid #444;font-size:16px;color:${color};background:linear-gradient(45deg,transparent 50%,#222 50%) calc(100% - 20px) 50%/4px 4px no-repeat,linear-gradient(135deg,#222 50%,transparent 50%) calc(100% - 16px) 50%/4px 4px no-repeat,#fff}`,
  `<label>Status <select ${attributes}><option>Delivered</option><option>Returned</option></select></label>`);
test('text-contrast measures the text of a closed select', () => auditCases('select-text', 'text-contrast', [
  { name: 'dark text', html: choice('#222'), expected: [] },
  { name: 'pale text', html: choice('#bbb'), expected: ['failed'] },
]));

// The code scrolls to the side in its box. The box is in a panel that also scrolls, and it is below the part of the panel that shows.
const codePanel = (color: string, back = '#f6f8fa') => html(`body{margin:0}.editor{position:relative;height:160px;background:#fff}.panel{position:absolute;inset:0 0 0 50%;overflow:auto}.panel p{height:300px;margin:0}pre{position:relative;margin:0;padding:12px;background:${back}}code{display:block;overflow:auto;white-space:pre;font:14px/20px monospace;color:${color}}`,
  `<div class="editor"><div class="panel" tabindex="0"><p></p><pre><code tabindex="0">const columns = createColumns(10, { <span>className</span> }, createRows(20, { <span>rowName</span> }), createCells(30))</code></pre><p></p></div></div><main>${'<p>Orders for this month and the next month in each of the regions</p>'.repeat(30)}</main>`);
test('text-contrast measures code in a scroll region inside another scroll region', () => auditCases('nested-scroll', 'text-contrast', [
  { name: 'readable code', html: codePanel('#234'), expected: [] },
  { name: 'pale code', html: codePanel('#aaa'), expected: ['failed', 'failed', 'failed'] },
  { name: 'readable code on a dark box', html: codePanel('#eee', '#222'), expected: [] },
]));
