import { test } from 'node:test';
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
  { name: 'image below the text', html: select('color:#aaa;background-position:14px 50%'), expected: [unresolved] },
  { name: 'short option that ends before the arrow', html: select('color:#aaa;padding:0 12px'), expected: [failed] },
  { name: 'option that reaches the arrow', html: select('color:#aaa;padding:0 12px;width:60px'), expected: [unresolved] },
  { name: 'image that repeats', html: select('color:#aaa;background-repeat:repeat'), expected: [unresolved] },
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
test('text-contrast measures SVG text after an animation ends', () => auditCases('animated-svg-contrast', 'text-contrast', [
  { name: 'finished animation', html: chart('animation:appear 1ms linear -1s'), expected: [failed] },
  { name: 'text before the left page edge', html: chart('margin-left:-150px'), expected: [] },
  { name: 'chart that draws again after a capture', html: chart('').replace('<text', '<rect width="200" height="60" fill="#fff"/><text').replace('</div>', '</div><script>const bar=document.querySelector("rect"),watch=new MutationObserver(()=>{watch.disconnect();const start=performance.now();requestAnimationFrame(function draw(){const part=(performance.now()-start)/400;bar.setAttribute("fill",part<1?`rgb(${Math.round(part*255)},0,0)`:"#fff");if(part<1)requestAnimationFrame(draw)})});watch.observe(document.querySelector("text"),{attributes:true})</script>'), expected: [failed] },
  { name: 'animation that repeats', html: chart('animation:blink 1s linear infinite'), expected: [unresolved] },
]));
