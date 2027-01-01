import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright';
import { checkPage } from '../src/index.js';
import { auditCases, html } from './audit-cases.js';

const control = (state: string, css = '') => html(`.switch{display:block;position:relative;width:75px;height:34px;overflow:hidden}.words{display:block;width:200%;margin-left:${state}}.words::before,.words::after{display:block;float:left;width:50%;line-height:34px}.words::before{content:"YES"}.words::after{content:"NO"}${css}`,
  '<input id="wrap" type="checkbox" aria-label="Wrap lines"><label class="switch" for="wrap"><span class="words"></span></label>');
test('content-clipping accepts the hidden word of a switch', () => auditCases('switch-words', 'content-clipping', [
  { name: 'switch that is on', html: control('0'), expected: [] },
  { name: 'switch that is off', html: control('-100%'), expected: [] },
  { name: 'switch in a box that also hides the word', html: control('-100%', 'body{margin:0;overflow:hidden}html{overflow:auto}'), expected: [] },
  { name: 'word that the switch cuts', html: control('-20%'), expected: ['failed'] },
  { name: 'switch without a word in view', html: control('-200%'), expected: ['failed'] },
  { name: 'box that is not a switch', html: control('0').replace(/<label class="switch" for="wrap">(.*)<\/label>/, '<div class="switch">$1</div>'), expected: ['failed'] },
]));

const dialog = (fields: string, place = 'top:-80px') => html(`.go{position:fixed;right:20px;${place};padding:8px}`, `<h1>Slides</h1><div class="go">${fields}</div>`);
test('viewport-bounds accepts a waiting dialog with fields that are off', () => auditCases('waiting-dialog', 'viewport-bounds', [
  { name: 'field that is off', html: dialog('<input aria-label="Go to slide" disabled>'), expected: [] },
  { name: 'field that works', html: dialog('<input aria-label="Go to slide">'), expected: ['failed'] },
  { name: 'one field that works', html: dialog('<input aria-label="Go to slide" disabled><button>Go</button>'), expected: ['failed'] },
  { name: 'dialog that the edge cuts', html: dialog('<input aria-label="Go to slide" disabled>', 'top:-12px'), expected: ['failed'] },
]));

test('viewport-bounds waits for a notification that slides into view', async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    for (const [duration, end, expected] of [[600, 'none', 0], [600, 'translateX(60px)', 1]] as const) {
      await page.setContent(html('.note{position:fixed;top:20px;right:20px;width:200px;text-align:right}', '<h1>Orders</h1><div class="note">Saved</div>'));
      await page.evaluate(({ duration, end }) => { document.querySelector('.note')!.animate([{ transform: 'translateX(260px)' }, { transform: end }], { duration, fill: 'forwards' }); }, { duration, end });
      const { findings } = await checkPage(page);
      assert.equal(findings.filter(({ rule }) => rule === 'viewport-bounds').length, expected, `${duration} ms to ${end}`);
    }
  } finally { await browser.close(); }
});

const arrow = "url(\"data:image/svg+xml,%3csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3e%3cpath d='m2 5 6 6 6-6'/%3e%3c/svg%3e\")";
const select = (images: string, color: string, place = 'right 10px center,left 10px center') => html(`select{appearance:none;width:240px;padding:6px 36px 6px 10px;border:1px solid #888;background:#fff;color:${color};background-image:${images};background-repeat:no-repeat;background-position:${place};background-size:16px 12px,16px 12px}`,
  '<label>Status <select><option>Open</option></select></label>');
test('text-contrast measures a select with an arrow and an empty image', () => auditCases('select-images', 'text-contrast', [
  { name: 'dark text', html: select(`${arrow},none`, '#212529'), expected: [] },
  { name: 'pale text', html: select(`${arrow},none`, '#aaa'), expected: ['failed'] },
  { name: 'dark image below dark text', html: select('linear-gradient(#000,#000)', '#212529', 'left center;background-size:140px 100%!important'), expected: ['failed'] },
  { name: 'two images beside the text', html: select(`${arrow},${arrow}`, '#212529', 'right 10px center,right 32px center'), expected: [] },
]));

// A formula library gives each letter a place of its own and a clip. A long formula can go past the edge of a small screen.
const formula = (color: string) => html(`.formula{position:relative;display:inline-block;width:20px;height:24px;margin-left:500px}.place{position:absolute;left:0;top:0;clip:rect(0,20px,24px,0);color:${color}}`, '<p style="white-space:nowrap">Let <span class="formula"><span class="place"><span>\u210E</span></span></span> be the angle.</p>');
// The screenshots of a check can also measure this text. The limit of time for a long page makes a result from the layout necessary.
const sidebar = (css: string, color = '#335') => html(`body{margin:0}nav{position:fixed;top:0;left:0;bottom:0;width:240px;padding:20px 0 0 42px;overflow:auto;background:#f7f8f9 ${arrow} no-repeat fixed 0 0/25px auto}nav a{display:block;color:${color}}${css}`, '<nav aria-label="Contents"><a href="#a">Roles</a><a href="#b">States</a></nav>');
test('text-contrast measures links beside a fixed image of their sidebar', async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    for (const [name, content, expected] of [['image beside the links', sidebar(''), []], ['pale links', sidebar('', '#aaa'), ['failed', 'failed']], ['image on the links', sidebar('nav{padding-left:4px;background-size:120px auto}'), ['unresolved', 'unresolved']], ['links that scroll sideways', sidebar('nav a{width:400px}'), ['unresolved', 'unresolved']]] as const) {
      await page.setContent(content);
      // A check of a frame takes no screenshots, so only the layout gives a result.
      const { findings } = await checkPage(page.mainFrame());
      assert.deepEqual(findings.filter(({ rule }) => rule === 'text-contrast').map(({ status }) => status), expected, name);
    }
  } finally { await browser.close(); }
});

test('text-contrast measures the letters of a formula', () => auditCases('formula-letters', 'text-contrast', [
  { name: 'dark letter', html: formula('#111'), expected: [] },
  { name: 'pale letter', html: formula('#aaa'), expected: ['failed'] },
]));

const skip = (top: string) => html(`.skip{position:absolute;left:0;top:${top};color:#fff;z-index:2}.skip:focus{top:0}nav{position:fixed;top:-50px;left:0;right:0;height:110px;background:#234}main{padding-top:80px;height:3000px}`, '<div><a class="skip" href="#main">Skip to content</a></div><nav></nav><main id="main">Orders</main>');
test('text-contrast leaves a skip link that waits above a fixed bar', () => auditCases('waiting-skip-link', 'text-contrast', [
  { name: 'link above the page', html: skip('-40px'), expected: [] },
  { name: 'link across the edge of the bar', html: skip('45px'), expected: ['unresolved'] },
]));

const rates = (values: string[], css = '') => html(`table{border-collapse:collapse;font-variant-numeric:tabular-nums}td{padding:4px}${css}`, `<table><tbody>${values.map(value => `<tr><td>${value}</td><td>Liquid</td></tr>`).join('')}</tbody></table>`);
test('numeric-alignment accepts numbers that all fill their column', () => auditCases('even-column', 'numeric-alignment', [
  { name: 'same width', html: rates(['286.95', '288.15', '292.25']), expected: [] },
  { name: 'line number of a code block', html: html('td{padding:0}', '<table><tbody><tr><td><pre>1</pre></td><td><pre><code>mail from: user</code></pre></td></tr></tbody></table>'), expected: [] },
  { name: 'number in a pre beside text', html: html('td{padding:0}', '<table><tbody><tr><td><pre>1</pre></td><td>Liquid</td></tr></tbody></table>'), expected: ['failed'] },
  { name: 'one short number', html: rates(['286.95', '288.15', '92.25']), expected: ['failed', 'failed', 'failed'] },
  { name: 'space after the numbers', html: rates(['286.95', '288.15', '292.25'], 'td{width:200px}'), expected: ['failed', 'failed', 'failed'] },
]));

test('a button with a picture and a label outside its box does not stop the check', () => auditCases('icon-label-outside', 'content-clipping', [
  { name: 'visible icon', html: html('button{position:relative;width:40px;height:40px;padding:8px;overflow:hidden;border:0}svg{display:block;width:24px;height:24px}span{position:absolute;left:60px;top:8px;white-space:nowrap}', '<button aria-label="Search"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10" cy="10" r="7"/></svg><span>Search</span></button>'), expected: [] },
  { name: 'no icon', html: html('button{position:relative;width:40px;height:40px;padding:8px;overflow:hidden;border:0}span{position:absolute;left:60px;top:8px;white-space:nowrap}', '<button aria-label="Search"><span>Search</span></button>'), expected: ['failed'] },
]));

const outlined = (fill: string, stroke: string) => html('svg{display:block}text{font-size:20px}', `<svg width="300" height="60" role="img" aria-label="Chart"><rect width="300" height="60" fill="#fff"/><text x="10" y="40" fill="${fill}" stroke="${stroke}" stroke-width="1">Monthly total</text></svg>`);
test('text-contrast measures SVG text with a stroke in its own color', () => auditCases('same-stroke', 'text-contrast', [
  { name: 'dark text', html: outlined('#522', '#522'), expected: [] },
  { name: 'pale text', html: outlined('#ccc', '#ccc'), expected: ['failed'] },
  { name: 'another stroke color', html: outlined('#87cefa', '#4169e1'), expected: ['unresolved'] },
]));

const crossed = (css: string) => html(`p{margin:0;width:max-content}.under{color:#cbcfd7}.over{margin-top:-20px;color:#111}${css}`, '<div style="background:#f8fafc;padding:20px;font-size:16px;line-height:24px"><p class="under">Image processing</p><p class="over">Downsample</p></div>');
const late = (end: string) => html('ul{display:flex;gap:8px;margin:0;padding:0;list-style:none;font-size:12px;line-height:14px;overflow:hidden}li{overflow:hidden;animation:fact .95s linear both}@keyframes fact{0%,95%{transform:translateY(100%)}to{transform:' + end + '}}', `<svg width="200" height="40" role="img" aria-label="Chart"><text x="4" y="24" fill="#111">Total</text></svg><div id="facts"></div><script>
  new MutationObserver((_, observer) => { observer.disconnect(); document.querySelector('#facts').innerHTML = '<ul><li>39 stars</li><li>5 forks</li></ul>'; }).observe(document.querySelector('text'), { attributes: true });
</script>`);
test('content-clipping waits for a line that slides in during the SVG captures', () => auditCases('late-slide', 'content-clipping', [
  { name: 'ends in its place', html: late('none'), expected: [] },
  { name: 'ends below its box', html: late('translateY(60%)'), expected: ['failed', 'failed'] },
]));

const unsetPage = (css: string, scheme = 'dark') => `<!doctype html><html lang="en"><head><title>Unset page</title><style>html{color-scheme:${scheme};font:16px/24px system-ui}${css}</style></head><body><p>Return to top</p></body></html>`;
test('text-contrast uses the dark page that the browser paints without a background', () => auditCases('dark-canvas', 'text-contrast', [
  { name: 'pale text', html: unsetPage('p{color:#ebebf5}'), expected: [] },
  { name: 'dark text', html: unsetPage('p{color:#444}'), expected: ['failed'] },
  { name: 'pale text on a white page', html: unsetPage('p{color:#ebebf5}', 'light'), expected: ['failed'] },
  { name: 'pale text on its own white background', html: unsetPage('body{background:#fff}p{color:#ebebf5}'), expected: ['failed'] },
  { name: 'text on a part of a panel', html: unsetPage('p{color:#ebebf5;position:relative}p::before{content:"";position:absolute;z-index:-1;inset:0 50% 0 0;background:#222}'), expected: [] },
]));
test('the measurement on a dark page leaves its style sheets and background', async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.setContent(unsetPage('p{color:#444}'));
    await checkPage(page);
    assert.deepEqual(await page.evaluate(() => [document.adoptedStyleSheets.length, getComputedStyle(document.documentElement).backgroundColor]), [0, 'rgba(0, 0, 0, 0)']);
  } finally { await browser.close(); }
});

const fold = (button: string) => html('.code{position:relative;width:300px;background:#f6f6f7;margin:0 0 60px}pre{height:72px;overflow:hidden;margin:0;font-size:16px;line-height:24px;color:#222}.mask{position:absolute;left:0;right:0;top:36px;height:36px;background:linear-gradient(-180deg,rgba(0,0,0,0) 0%,#f6f6f7 100%)}.open{position:absolute;left:0;top:72px;height:36px}svg{display:block;margin:auto}', `<div class="code"><pre><span>first row</span>\n<span>second row</span>\n<span>third row</span>\n<span>fourth row</span>\n<span>fifth row</span></pre><div class="mask"></div>${button}</div>`);
const arrow16 = '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="m2 5 6 6 6-6" fill="none" stroke="#111"/></svg>';
test('a folded code block with an arrow below it has no cut text', () => auditCases('fold', 'content-clipping', [
  { name: 'arrow row', html: fold(`<div class="open" style="width:300px;cursor:pointer">${arrow16}</div>`), expected: [] },
  { name: 'no control', html: fold(''), expected: ['failed', 'failed'] },
  { name: 'small icon beside the box', html: fold(`<div class="open" style="width:16px;cursor:pointer">${arrow16}</div>`), expected: ['failed', 'failed'] },
]));
test('text-contrast skips the faded rows of a folded code block', () => auditCases('fold-contrast', 'text-contrast', [
  { name: 'arrow row', html: fold(`<div class="open" style="width:300px;cursor:pointer">${arrow16}</div>`), expected: [] },
  { name: 'pale first row', html: fold(`<div class="open" style="width:300px;cursor:pointer">${arrow16}</div>`).replace('<span>first', '<span style="color:#bbb">first'), expected: ['failed'] },
]));

const summary = (css: string) => html(`summary{width:16px;height:24px;overflow:hidden;white-space:nowrap;line-height:24px;${css}}`, '<details><summary>Details of this item</summary><p>More</p></details>');
test('a summary can show only its triangle', () => auditCases('triangle', 'content-clipping', [
  { name: 'triangle only', html: summary(''), expected: [] },
  { name: 'a part of the text', html: summary('width:60px'), expected: ['failed'] },
  { name: 'no triangle', html: summary('list-style:none'), expected: ['failed'] },
]));

const bullets = (type: string) => html(`ul,ol{padding-left:40px}li::marker{color:#ccc${type}}`, '<ul><li>Apples</li></ul>');
test('text-contrast does not read a bullet as text', () => auditCases('bullets', 'text-contrast', [
  { name: 'asterisk', html: bullets(';content:"\u2217 "'), expected: [] },
  { name: 'path', html: bullets(';content:"./"'), expected: [] },
  { name: 'word', html: bullets(';content:"Step "'), expected: ['failed'] },
  { name: 'number', html: bullets('').replaceAll('ul>', 'ol>'), expected: ['failed'] },
]));

const consent = (color: string, text = '#111') => html(`body{min-height:1200px}p{color:${color}}.layer{position:fixed;inset:0;background:rgba(255,255,255,.7);backdrop-filter:blur(4px)}aside{position:fixed;left:0;right:0;bottom:0;padding:20px;background:#fff;color:${text}}button{color:#111;margin:8px}header{position:sticky;top:0;background:rgba(255,255,255,.7);backdrop-filter:blur(8px)}`, '<header><p>Product news</p></header><div><div class="layer"></div><aside>We use cookies. <button>Accept</button></aside></div>');
test('text-contrast reads the page behind a cookie window as it looks without the window', () => auditCases('consent', 'text-contrast', [
  { name: 'dark page text', html: consent('#555'), expected: [] },
  { name: 'pale page text', html: consent('#bbb'), expected: ['failed'] },
  { name: 'pale text in the window', html: consent('#555', '#bbb'), expected: ['failed'] },
]));

test('the measurement behind a window does not start the animation of the window again', async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    const style = '@keyframes rise{from{opacity:0;transform:translateY(100%)}}p{color:#555}header{position:sticky;top:0;background:rgba(255,255,255,.7);backdrop-filter:blur(8px)}.layer{position:fixed;inset:0;background:rgba(255,255,255,.7);backdrop-filter:blur(4px);transition:opacity 9s}.window{position:fixed;left:0;right:0;bottom:0;padding:20px;background:#fff;color:#111;animation:rise .2s both;transition:opacity 9s}';
    for (const [name, role] of [['cookie window', ''], ['dialog', 'role="dialog" aria-modal="true" aria-label="Cookies"']]) {
      await page.setContent(html(style, `<header><p>Product news</p></header><div><div class="layer"></div><div class="window" ${role}>We use cookies. <button>Accept</button></div></div>`));
      // A restarted animation and a new transition are new objects.
      const known = await page.evaluateHandle(async () => { await Promise.all(document.getAnimations().map(animation => animation.finished)); return document.getAnimations(); });
      const contrast = (await checkPage(page)).findings.filter(item => item.rule === 'text-contrast');
      assert.deepEqual(contrast, [], name);
      assert.deepEqual(await known.evaluate(before => { const now = document.getAnimations(); return [before.length, now.length, now.every(animation => before.includes(animation))]; }), [1, 1, true], name);
    }
  } finally { await browser.close(); }
});

const tabs = (start: string, end: string) => html('.tabs{position:relative;width:160px;padding:0 20px;box-sizing:border-box;overflow:hidden}.view{overflow:hidden}.row{display:inline-flex;gap:24px;white-space:nowrap}.tabs>span{position:absolute;top:0;width:20px;height:24px}', `<div class="tabs"><span style="left:0;${start}"></span><span style="right:0;${end}"></span><div class="view"><div class="row" role="tablist" style="transform:translateX(0)"><div role="tab" aria-selected="true" tabindex="0">Connection</div><div role="tab" aria-selected="false" tabindex="-1">Advanced</div></div></div></div>`);
test('tabs between two arrows are not cut when the first arrow is off', () => auditCases('tab-arrows', 'content-clipping', [
  { name: 'first arrow is off', html: tabs('cursor:not-allowed', 'cursor:pointer'), expected: [] },
  { name: 'both arrows are off', html: tabs('cursor:not-allowed', 'cursor:not-allowed'), expected: ['failed'] },
  { name: 'no arrow at the end', html: tabs('cursor:pointer', 'display:none'), expected: ['failed'] },
]));

const sheet = (rows: string, width = 600) => html(`.table{width:300px}.head,.rows{overflow:hidden}.scroll{overflow:auto}.line{display:flex;width:600px}.line>*{width:200px;flex:none}.scroll .line{width:${width}px}.scroll .line>*{width:${width / 3}px}`, `<div class="table"><div class="head"><div class="line"><b>Name</b><b>Status and owner</b><b>Progress</b></div></div><div class="rows">${rows}</div></div>`);
const line = '<div class="line"><span>Report</span><span>Ready</span><span>Done</span></div>';
test('a table header follows rows that scroll inside a box', () => auditCases('header-rows', 'content-clipping', [
  { name: 'scroll area inside the box', html: sheet(`<div class="scroll" tabindex="0" role="region" aria-label="Rows">${line}</div>`), expected: [] },
  { name: 'rows without a scroll area', html: sheet('<p>No rows yet</p>'), expected: ['failed', 'failed'] },
  { name: 'rows with another width', html: sheet(`<div class="scroll" tabindex="0" role="region" aria-label="Rows">${line}</div>`, 420), expected: ['failed', 'failed'] },
]));

const search = (icon: string, css = '') => html(`label{display:block;width:40px;height:40px;overflow:hidden;position:relative;text-indent:60px;white-space:nowrap;line-height:40px${css}}label::before{content:"";position:absolute;left:0;top:0;width:40px;height:40px;${icon}}`, '<label for="q">Search</label><input id="q">');
test('a label can show an icon and keep its name outside its box', () => auditCases('search-label', 'content-clipping', [
  { name: 'icon', html: search(`background:${arrow} center no-repeat`), expected: [] },
  { name: 'no icon', html: search(''), expected: ['failed'] },
  { name: 'a part of the name shows', html: search(`background:${arrow} center no-repeat`, ';text-indent:20px'), expected: ['failed'] },
]));

// The browser can return an old picture of the part outside the window. This session does it for the first captures of each area.
test('text-contrast looks again when the first pictures show no letters', async () => {
  const browser = await chromium.launch();
  try {
    for (const [color, expected] of [['#ccc', ['failed']], ['#444', []]] as const) {
      const page = await browser.newPage({ viewport: { width: 390, height: 844 } }), context = page.context(), open = context.newCDPSession.bind(context);
      let old = 0;
      context.newCDPSession = async target => {
        const session = await open(target), send = session.send.bind(session), first = new Map<string, { count: number; picture: unknown }>();
        session.send = (async (method: Parameters<typeof send>[0], options: Parameters<typeof send>[1]) => {
          const picture = await send(method, options);
          if (method !== 'Page.captureScreenshot') return picture;
          const area = JSON.stringify(options), known = first.get(area) ?? { count: 0, picture };
          first.set(area, known);
          if (known.count++ >= 4) return picture;
          old++;
          return known.picture;
        }) as typeof session.send;
        return session;
      };
      await page.setContent(html(`pre{position:relative;margin:1000px 0 0;padding:0 8px;background:#f8f8f8;color:#222}code{display:block;padding:40px 0 20px;background:#f8f8f8}pre::after{content:"shell";position:absolute;top:0;right:0;padding:5px 10px;color:${color};font-size:14px}`, '<pre><code>npm run build</code></pre>'));
      const contrast = (await checkPage(page)).findings.filter(item => item.rule === 'text-contrast');
      assert.ok(old >= 4, 'The session returned old pictures.');
      assert.deepEqual(contrast.map(item => item.status), expected, color);
      await page.close();
    }
  } finally { await browser.close(); }
});

test('the measurement of SVG text puts its stroke back', async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.setContent(outlined('#522', '#522').replace('<text ', '<text style="stroke: #522 !important" '));
    const before = await page.content();
    const { findings } = await checkPage(page);
    assert.deepEqual(findings.filter(({ rule }) => rule === 'text-contrast'), []);
    assert.equal(await page.content(), before);
  } finally { await browser.close(); }
});

test('text-overlap reports small text on a pale label', () => auditCases('pale-overlap', 'text-overlap', [
  { name: 'pale label', html: crossed(''), expected: ['failed'] },
  { name: 'large pale word behind a title', html: crossed('.under{font-size:60px;line-height:60px;color:#e4e7ec}.over{margin-top:-40px;font-size:24px}'), expected: [] },
  { name: 'almost invisible label', html: crossed('.under{color:#f0f2f4}'), expected: [] },
]));

test('control-state accepts the generic role', () => auditCases('generic-role', 'control-state', [
  { name: 'generic', html: html('', '<div role="generic">Total</div>'), expected: [] },
  { name: 'unknown role', html: html('', '<div role="general">Total</div>'), expected: ['failed'] },
]));

const column = (sort: string) => html('', `<table><thead><tr><th aria-sort="${sort}"><button>Rating</button></th></tr></thead><tbody><tr><td>1200</td></tr></tbody></table>`);
test('control-state accepts an empty sort order', () => auditCases('empty-sort', 'control-state', [
  { name: 'empty value', html: column(''), expected: [] },
  { name: 'sorted column', html: column('ascending'), expected: [] },
  { name: 'unknown value', html: column('up'), expected: ['failed'] },
]));
