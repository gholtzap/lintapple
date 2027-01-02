import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { checkPage } from '../src/index.js';
import { auditCases, html } from './audit-cases.js';

const failed = ['failed' as const];

test('text-overlap reports text that is painted on other text', () => auditCases('text-overlap', 'text-overlap', [
  { name: 'text escapes a fixed-height card', html: html('', '<div style="width:320px"><div style="height:24px">Plan details<p>Includes unlimited projects and support.</p></div><div><b>Billing</b> is sent monthly.</div></div>'), expected: failed },
  { name: 'two texts that cross on one line and touch on the next', html: html('p{position:absolute;top:40px;left:16px;margin:0;font-size:16px;line-height:24px;white-space:pre}', `<p id="a" style="text-indent:120px">Orders for March are ready\nTotals    </p><p id="b">It can seem complex but\nread it</p><script>const range=document.createRange();range.setStart(a.firstChild,27);range.setEnd(a.firstChild,33);b.style.left=range.getBoundingClientRect().right+4+"px"</script>`), expected: failed },
  { name: 'overlap in a dialog above a long page', html: html('body{margin:0}span{position:absolute}.mask{position:fixed;inset:0;background:rgba(0,0,0,.4)}.card{margin:20px;background:#fff}', `${Array.from({ length: 90 }, (_, i) => `<span style="left:${i % 3 * 120}px;top:${Math.floor(i / 3) * 20}px">Order ${i}</span>`).join('')}<div class="mask" role="dialog" aria-modal="true" aria-label="Notice"><div class="card">${Array.from({ length: 8 }, (_, i) => `<p style="margin:0">Fixed the order export for account number ${i}</p>`).join('')}<h2 style="margin:0">Recent fixes</h2><p style="margin-top:-24px">Send more feedback</p></div></div>`), expected: failed },
  { name: 'negative margin', html: html('', '<h1 style="font-size:40px;line-height:48px;margin:0">Ship today</h1><p style="margin-top:-30px;font-size:18px">The platform for teams.</p>'), expected: failed },
  { name: 'label wider than its column', html: html('', '<div style="display:flex;gap:8px"><span style="width:90px;white-space:nowrap">Account owner email</span><span>gavin@example.com</span></div>'), expected: failed },
  { name: 'column without width', html: html('', '<div style="display:grid;grid-template-columns:0 1fr;width:200px"><b>blockMarginBottom</b><span>spacing of the block</span></div>'), expected: ['failed'] },
  { name: 'two grid items in one cell', html: html('', '<div style="display:grid;width:300px"><div style="grid-area:1/1">Total for this month</div><div style="grid-area:1/1">$1,240.00 with tax</div></div>'), expected: failed },
  { name: 'transparent notice over text', html: html('', '<p style="width:300px">Your trial ends soon. Upgrade to keep access.</p><div style="position:relative"><span style="position:absolute;top:-22px;left:40px;color:#b91c1c">Payment failed</span></div>'), expected: failed },
]));

test('text-overlap accepts covered, hidden, decorative, and close text', () => auditCases('text-overlap-clean', 'text-overlap', [
  { name: 'open menu with a background', html: html('', '<div style="position:relative"><button>Menu</button><ul style="position:absolute;top:20px;left:0;margin:0;padding:8px;background:#fff;z-index:5"><li>Profile</li><li>Billing</li></ul></div><p>Paragraph under the menu that the menu covers.</p>'), expected: [] },
  { name: 'dialog over a dimmed page', html: html('', '<p>Page text behind the dialog.</p><div style="position:fixed;inset:0;background:#0008"></div><div style="position:fixed;top:20px;left:20px;right:20px;background:#fff;padding:16px">Delete project?</div>'), expected: [] },
  { name: 'hidden slides', html: html('', '<div style="position:relative;height:60px"><div style="position:absolute">Slide one text</div><div style="position:absolute;opacity:0">Slide two text</div><div style="position:absolute;visibility:hidden">Slide three</div></div>'), expected: [] },
  { name: 'tight display type', html: html('', '<h1 style="font-size:64px;line-height:.9;width:300px;margin:0">Jumpy glyphs Ågg</h1><p style="line-height:1">gypÅÉÍ</p>'), expected: [] },
  { name: 'descenders that touch the accents below', html: html('', '<h1 style="font-size:64px;line-height:64px;margin:0">gypgypgyp</h1><p style="font-size:20px;line-height:20px">ÅÉÍÅÉÍÅÉÍÅÉÍÅÉÍ</p>'), expected: [] },
  { name: 'carousel before its layout', html: html('', '<div style="display:flex;width:0">' + ['30% faster support', '21M+ messages sent', '97k+ hours saved'].map(text => `<a href="#x" style="width:0;white-space:nowrap">${text}</a>`).join('') + '</div>'), expected: [] },
  { name: 'watermark', html: html('', '<section style="position:relative"><div aria-hidden="true" style="position:absolute;font-size:120px;font-weight:900;color:#0001;line-height:1">2026</div><h2 style="position:relative">Annual report</h2></section>'), expected: [] },
  { name: 'notification count', html: html('', '<button style="position:relative;padding:8px 12px">Inbox<span style="position:absolute;top:-6px;right:-6px;background:#b91c1c;color:#fff;font-size:12px;padding:0 5px">3</span></button>'), expected: [] },
  { name: 'exact copy behind the text', html: html('', '<div style="position:relative"><p aria-hidden="true" style="position:absolute;color:#5fd5b6">Project details</p><p style="position:relative">Project details</p></div>'), expected: [] },
  { name: 'clipped text', html: html('', '<div style="display:flex"><span style="width:90px;overflow:hidden;white-space:nowrap">Account owner email</span><span>gavin@example.com</span></div>'), expected: [] },
  { name: 'inline formatting', html: html('', '<p style="width:300px">Text with <b>bold</b>, <a href="#x">links</a>, <sup>1</sup>, <sub>2</sub>, and <span style="font-size:24px">big</span> words on several lines.</p>'), expected: [] },
]));

// The browser can paint a few edge pixels in another shade when it draws the same text again.
const crossed = (extra: string, script: string) => html('p{margin:0;font-size:24px;white-space:nowrap}i{position:absolute;width:1px;height:1px;pointer-events:none}', `<div style="position:relative"><p>Orders for March are ready</p><p id="top" style="position:absolute;top:2px;left:4px">Totals for the last quarter</p>${extra}</div><script>${script}</script>`);
test('text-overlap ignores a few repaint traces, but not text that moves or fades', () => auditCases('text-overlap-second-look', 'text-overlap', [
  { name: 'faint traces', html: crossed(Array.from({ length: 8 }, (_, i) => `<i style="left:${20 + i * 24}px;top:8px"></i>`).join(''), "setInterval(()=>document.querySelectorAll('i').forEach(dot=>dot.style.background=Math.random()<.5?'#fff':'#ebebeb'),50)"), expected: failed },
  { name: 'a few strong repaint traces', html: crossed(Array.from({ length: 8 }, (_, i) => `<i style="left:${20 + i * 24}px;top:8px"></i>`).join(''), "setInterval(()=>document.querySelectorAll('i').forEach(dot=>dot.style.background=Math.random()<.5?'#fff':'#999'),50)"), expected: failed },
  // Each color channel has its own period, so two looks do not see the same color.
  { name: 'picture that changes behind the texts', html: crossed('<i style="left:0;top:0;width:300px;height:36px;z-index:-1"></i>', "setInterval(()=>{const shade=period=>255-performance.now()/period%1*200;document.querySelector('i').style.background=`rgb(${shade(1200)},${shade(1700)},${shade(2300)})`},30)"), expected: failed },
  { name: 'picture that changes behind texts that do not touch', html: crossed('<i style="left:0;top:0;width:300px;height:36px;z-index:-1"></i>', "setInterval(()=>{const shade=period=>255-performance.now()/period%1*200;document.querySelector('i').style.background=`rgb(${shade(1200)},${shade(1700)},${shade(2300)})`},30)").replace('Orders for March are ready', 'Seven new rooms are on sale').replace('Totals for the last quarter', 'our summer menu is on').replace('top:2px', 'top:20px'), expected: [] },
  // The strip is in the wide space of the first text, just before the second text.
  { name: 'shade that changes beside the glyphs', html: crossed('<i style="left:37px;top:0;width:3px;height:36px"></i>', "let on=0;setInterval(()=>{on^=1;document.querySelector('i').style.background=on?'#fff':'#ebebeb'},270)").replace('Orders for', 'A&emsp;&emsp;Orders for').replace('left:4px', 'left:41px'), expected: failed },
  { name: 'moving text', html: crossed('', "setInterval(()=>top.style.left=performance.now()/20%160+'px',30)".replace('top.', "document.querySelector('#top').")), expected: [] },
  { name: 'fading text', html: crossed('', "setInterval(()=>{const shade=performance.now()/25%200;document.querySelector('#top').style.color=`rgb(${shade},${shade},${shade})`},30)"), expected: [] },
]));

test('text-overlap works in shadow roots, follows exceptions, and leaves the page unchanged', async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.setContent(html('', '<div id="host"></div>'));
    await page.evaluate(() => { document.querySelector('#host')!.attachShadow({ mode: 'open' }).innerHTML = '<style>p{margin:0}</style><div style="position:relative"><p id="under">Monthly active users</p><p id="over" style="position:absolute;top:4px;left:30px">12,402 total</p></div>'; });
    const before = await page.evaluate(() => document.querySelector('#host')!.shadowRoot!.innerHTML);
    const [item, ...rest] = (await checkPage(page)).findings.filter(item => item.rule === 'text-overlap');
    assert.deepEqual(rest, []);
    assert.match(item.selector, />> :scope > .*p:nth-of-type\(2\)$/);
    assert.match(item.relatedSelector!, />> :scope > .*p:nth-of-type\(1\)$/);
    assert.deepEqual(await page.evaluate(() => [CSS.highlights.size, document.adoptedStyleSheets.length, document.querySelector('#host')!.shadowRoot!.adoptedStyleSheets.length]), [0, 0, 0]);
    assert.equal(await page.evaluate(() => document.querySelector('#host')!.shadowRoot!.innerHTML), before);
    const excepted = await checkPage(page, { exceptions: [{ selector: '#over', rules: ['text-overlap'], reason: 'The count overlaps on purpose.' }] });
    assert.ok(!excepted.findings.some(item => item.rule === 'text-overlap'));
  } finally { await browser.close(); }
});

// Each pair needed its own captures before, so the time ended after a few pairs.
const rows = (count: number, row: (index: number) => string) => html('.row{position:relative;height:60px}.row p{position:absolute;margin:0;left:20px;top:10px;font:16px/24px Arial,sans-serif;color:#111}.row p+p{left:60px;top:14px}', Array.from({ length: count }, (_, index) => `<div class="row">${row(index)}</div>`).join(''));
test('text-overlap finds each of many collisions on one page', () => auditCases('many-overlaps', 'text-overlap', [
  { name: '24 collisions', html: rows(24, index => `<p>Total for order ${index}</p><p>Paid by card ${index}</p>`), expected: Array(24).fill('failed') },
  // The middle text is the upper text of one pair and the lower text of the other pair.
  { name: 'three texts in one place', html: rows(1, () => '<p>Total for order</p><p>Paid by card</p><p style="left:100px;top:18px">Sent on Monday</p>'), expected: ['failed', 'failed', 'failed'] },
  { name: 'collisions beside separate texts', html: rows(6, index => index % 2 ? `<p>Total ${index}</p><p style="left:200px;top:10px">Paid ${index}</p>` : `<p>Total for order ${index}</p><p>Paid by card ${index}</p>`), expected: ['failed', 'failed', 'failed'] },
]));

// Each card covers the text of the cards before it. The pairs of the stack used all of the time before.
const stack = '<div style="position:relative;height:60px">' + Array.from({ length: 14 }, (_, index) => `<div style="position:absolute;left:0;top:0;width:340px;height:50px;background:#fff"><p style="margin:12px 0 0;font-size:26px">Summary for week ${index + 10}</p></div>`).join('') + '</div>';
const labels = '<div class="row"><p>Total for order</p><p>Paid by card</p></div>';
// The page puts its labels in place while the check looks at them.
const late = (left: number) => rows(1, () => '<p>Total for order</p><p class="late" style="left:20px;top:10px">Paid by card</p><p class="late" style="left:20px;top:10px">Sent on Monday</p>')
  + `<script>{const timer=setInterval(()=>{if(!CSS.highlights.size)return;clearInterval(timer);document.querySelectorAll('.late').forEach((label,index)=>{label.style.left=${left}+index*${left / 2}+'px';label.style.top=index?'14px':'10px'})},5)}</script>`;
test('text-overlap looks past covered text and waits for a late layout', () => auditCases('stacks-and-late-layout', 'text-overlap', [
  { name: 'collision below a stack of cards', html: rows(1, () => '<p>Total for order</p><p>Paid by card</p>').replace(labels, stack + labels), expected: ['failed'] },
  { name: 'stack of cards', html: html('', stack), expected: [] },
  { name: 'labels that collide after the page moves them', html: late(150), expected: ['failed'] },
  { name: 'labels that are apart after the page moves them', html: late(160).replace('Sent on Monday', '.'), expected: [] },
]));

const confetti = (texts: string) => html('canvas{position:fixed;inset:0;z-index:-1}p{margin:0;width:max-content;font-size:16px;line-height:24px;color:#111}', `<canvas id="c" width="390" height="400"></canvas><div style="padding:20px;height:80px">${texts}</div><script>
  const paint = c.getContext('2d'); let step = 0;
  (function draw() { paint.clearRect(0, 0, 390, 400); for (let i = 0; i < 90; i++) { paint.fillStyle = ['#ffe9a8', '#bfe3ff', '#ffc9de'][i % 3]; paint.fillRect((i * 37 + step) % 390, i * 53 % 120, 9, 9); } step += 3; requestAnimationFrame(draw); })();
</script>`);
test('text-overlap finds a collision while the picture behind the texts moves', () => auditCases('confetti', 'text-overlap', [
  { name: 'two texts in one place', html: confetti('<p>Quick start guide</p><p style="margin-top:-22px">Detailed documentation</p>'), expected: failed },
  { name: 'two texts in two places', html: confetti('<p>Quick start guide</p><p>Detailed documentation</p>'), expected: [] },
  { name: 'one text behind a card', html: confetti('<p>Quick start guide</p><p style="margin-top:-24px;position:relative;background:#fff;width:200px">Detailed documentation</p>'), expected: [] },
]));

// The card hides all letters of the first text, but not the free space above its small letters. The picture there changes in each frame.
const noise = (card: string) => html('canvas{position:fixed;inset:0;z-index:-1}p{margin:0;width:max-content;font-size:16px;line-height:24px;color:#111}', `<canvas id="c" width="390" height="60"></canvas><div style="padding:20px;height:80px"><p>Hours on our menu are new</p><p style="margin-top:-24px;position:relative;${card}">we are on a sea cruise</p></div><script>
  const paint = c.getContext('2d');
  (function draw() { paint.clearRect(0, 0, 390, 60); paint.fillStyle = '#ffe9a8'; for (let x = 0; x < 390; x += 2) for (let y = 0; y < 60; y += 2) if (Math.random() < .5) paint.fillRect(x, y, 2, 2); requestAnimationFrame(draw); })();
</script>`);
test('text-overlap does not take a moving picture for letters', () => auditCases('noise', 'text-overlap', [
  { name: 'card that hides the letters', html: noise('width:260px;background:linear-gradient(#fff,#fff) 0 0/16px 100% no-repeat,linear-gradient(#fff,#fff) 0 100%/100% 17px no-repeat'), expected: [] },
  { name: 'no card', html: noise(''), expected: failed },
]));
