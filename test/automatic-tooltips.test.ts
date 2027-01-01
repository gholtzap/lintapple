import { test } from 'node:test';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expectUI } from '../src/playwright.js';
import { checkPage, checkUrl } from '../src/index.js';
import type { Policy, UrlReport } from '../src/types.js';
import { eachParallel } from './each-parallel.js';
import { lintapple } from './cli.js';
const directory = resolve('test-results/automatic-tooltips');
const policy: Partial<Policy> = { viewports: [{ width: 390, height: 844 }, { width: 1440, height: 900 }], colorSchemes: ['light', 'dark'] };
const fixture = (mode: string) => `<!doctype html><html lang="en"><style>
html{font:14px system-ui;background:white;color:#222}body{margin:24px}button{font:inherit;padding:8px;min-height:40px;margin-right:8px}
#tip{position:fixed;top:80px;right:8px;max-width:calc(100vw - 16px);padding:8px;background:#222;color:white;overflow-wrap:anywhere}
@media(prefers-color-scheme:dark){html{background:#222;color:white}#tip{background:white;color:#222}}
${mode === 'overflow' ? '#tip{right:-32px}' : mode === 'vertical' ? '#tip{position:absolute;top:calc(100vh + 8px)}' : ''}
</style><body><button id="trigger" aria-label="Download" ${mode.startsWith('lazy') ? 'data-ui-tooltip="tip"' : 'aria-describedby="tip"'}>${mode === 'lazy-icon' ? '<svg aria-hidden="true" width="16" height="16"><path d="M2 8h12" stroke="currentColor"/></svg>' : 'Download'}</button>
${mode.startsWith('lazy') ? '' : '<div id="tip" role="tooltip" hidden>Download review</div>'}
<button id="action" onclick="localStorage.setItem('clicked','yes')">Save</button>
<script>
const mode=${JSON.stringify(mode)},button=document.querySelector('#trigger');let tip=document.querySelector('#tip');let resized=false;
function open(){if(mode==='lazy-never-open')return;if(!tip){tip=document.createElement('div');tip.id='tip';tip.role='tooltip';tip.textContent='Download review';document.body.append(tip)}tip.hidden=false;if(mode==='resize')tip.style.right=resized?'-32px':'8px'}
function close(){if(tip)tip.hidden=true}
button.addEventListener('mouseenter',open);button.addEventListener('mouseleave',close);button.addEventListener('blur',close);
if(mode!=='hover-only')button.addEventListener('focus',open);
button.addEventListener('keydown',event=>{if(event.key==='Escape'&&mode!=='escape')close()});
window.addEventListener('resize',()=>{resized=true;if(mode==='resize'&&tip&&!tip.hidden)tip.style.right='-32px';if(mode==='close-on-resize')close()});
</script></body></html>`;

test('URL scans open declared tooltips and find defects that passive checks cannot see', async () => {
  await mkdir(directory, { recursive: true });
  const browser = await chromium.launch();
  try {
    await eachParallel(['lazy-icon', 'good', 'overflow', 'vertical', 'resize', 'close-on-resize', 'hover-only', 'escape', 'lazy'], 3, async mode => {
      const page = await browser.newPage();
      const file = resolve(directory, `${mode}.html`);
      await writeFile(file, fixture(mode));
      await page.goto(pathToFileURL(file).href);
      const passive = await checkPage(page);
      assert.equal(passive.findings.length, 0, `${mode}: passive check`);
      if (mode === 'lazy-icon') {
        assert.equal(passive.accessibilityCoverage.tooltips!.unmeasured.length, 1);
        const attachments: string[] = [];
        await expectUI(page, { attach: async name => { attachments.push(name); } });
        assert.deepEqual(attachments, ['lintapple coverage']);
      }
      assert.equal(await page.locator('#tip').isVisible(), false);
      const report = await checkUrl(pathToFileURL(file).href, policy);
      await writeFile(resolve(directory, `${mode}.json`), JSON.stringify(report, null, 2));
      if (['good', 'close-on-resize', 'lazy', 'lazy-icon'].includes(mode)) assert.deepEqual(report.findings, [], mode);
      else if (mode === 'hover-only') assert.ok(report.findings.some(item => item.phase === 'focus'), mode);
      else if (mode === 'escape') assert.ok(report.findings.some(item => item.phase === 'escape'), mode);
      else assert.ok(report.findings.some(item => item.rule === 'viewport-bounds'), mode);
      assert.ok(report.runs.every(run => run.states.some(state => state.name.includes('hover'))), mode);
      assert.ok(report.runs.every(run => run.states.some(state => state.name.includes('keyboard focus'))), mode);
      if (mode === 'resize') assert.ok(report.findings.some(item => item.state?.includes('resize') && item.viewport), 'Resize findings retain the actual viewport.');
      if (['good', 'lazy', 'lazy-icon'].includes(mode)) assert.ok(report.runs.every(run => run.accessibilityCoverage.tooltips?.checked.length === 1));
      if (mode === 'good' || mode === 'overflow') {
        await page.locator('#trigger').hover();
        await page.screenshot({ path: resolve(directory, `${mode}.png`) });
        await page.mouse.move(-1, -1);
      }
      await page.close();
    });
  } finally { await browser.close(); }
});

test('CLI checks tooltips without a plan and reports undiscoverable or blocked tooltips', async () => {
  await mkdir(directory, { recursive: true });
  const config = resolve(directory, 'policy.json');
  await writeFile(config, JSON.stringify({ viewports: [{ width: 390, height: 844 }] }));
  for (const mode of ['overflow', 'good', 'lazy-never-open']) {
    const file = resolve(directory, `cli-${mode}.html`);
    await writeFile(file, fixture(mode));
    const { code, stdout } = await lintapple(pathToFileURL(file).href, '--config', config, '--json');
    assert.equal(code, mode === 'good' ? 0 : 1);
    const report: UrlReport = JSON.parse(stdout);
    assert.equal(report.findings.some(item => item.rule === 'viewport-bounds'), mode === 'overflow');
    if (mode === 'lazy-never-open') assert.ok(report.findings.some(item => item.phase === 'hover'));
    await writeFile(resolve(directory, `cli-${mode}.json`), stdout);
  }
  const file = resolve(directory, 'unmeasured.html');
  await writeFile(file, fixture('good').replace('id="trigger"', 'id="trigger" disabled').replace('</body>', '<div role="tooltip" id="orphan" hidden>Unlinked tooltip</div><button title="Native tooltip">Help</button></body>'));
  const report = await checkUrl(pathToFileURL(file).href, { viewports: [{ width: 390, height: 844 }] });
  const coverage = report.runs[0]!.accessibilityCoverage.tooltips!;
  assert.equal(coverage.checked.length, 0);
  assert.equal(coverage.unmeasured.length, 3);
  const { stdout } = await lintapple(pathToFileURL(file).href, '--config', config);
  assert.match(stdout, /Unmeasured tooltip states/);
  await writeFile(resolve(directory, 'unmeasured-cli.txt'), stdout);
});

test('automatic scans preserve explicit tooltip plans and do not activate actions', async () => {
  const mutations: string[] = [];
  const server = createServer((request, response) => {
    if (request.method === 'POST') { mutations.push(request.url ?? ''); response.end('Saved'); return; }
    response.setHeader('Content-Type', 'text/html');
    response.end(fixture('good').replace("localStorage.setItem('clicked','yes')", "fetch('/save',{method:'POST'})"));
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    await assert.rejects(checkUrl(url, {}, { interactions: { states: [{ name: 'automatic tooltips[0]: hover', action: 'hover', selector: '#trigger', ready: { selector: '#tip' } }] } }), /State names must be unique/);
    const report = await checkUrl(url, { viewports: [{ width: 390, height: 844 }] }, { interactions: { tooltips: [{ trigger: '#trigger', tooltip: '#tip' }] } });
    assert.deepEqual(report.findings, []);
    assert.equal(report.runs[0]!.states.filter(state => state.name.endsWith(': hover')).length, 1);
    assert.deepEqual(report.runs[0]!.accessibilityCoverage.tooltips!.checked, []);
    const automatic = await checkUrl(url, { viewports: [{ width: 390, height: 844 }] });
    assert.deepEqual(automatic.findings, []);
    assert.deepEqual(mutations, []);
    await writeFile(resolve(directory, 'no-activation.json'), JSON.stringify({ mutations, report: automatic }, null, 2));
  } finally { await new Promise<void>(resolve => server.close(() => resolve())); }
});

test('an already open tooltip is unmeasured instead of a confirmed interaction failure', async () => {
  await mkdir(directory, { recursive: true });
  const file = resolve(directory, 'already-open.html');
  await writeFile(file, fixture('good').replace('role="tooltip" hidden', 'role="tooltip"'));
  const report = await checkUrl(pathToFileURL(file).href, { viewports: [{ width: 390, height: 844 }] });
  assert.ok(report.findings.some(item => item.phase === 'tooltip-baseline' && item.status === 'unresolved'));
  assert.equal(report.findings.filter(item => item.status !== 'unresolved').length, 0);
  assert.equal(report.runs[0]!.accessibilityCoverage.tooltips!.checked.length, 0);
  assert.match(report.runs[0]!.accessibilityCoverage.tooltips!.unmeasured[0]!.reason, /already open/);
  await writeFile(resolve(directory, 'already-open.json'), JSON.stringify(report, null, 2));
});

test('a visible hover label conflicts with the effective native title under the pointer', async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const asset = (ancestor: string, trigger: string, image: string) => fixture('good')
      .replace('<button id="trigger"', `<div id="card" ${ancestor}><button id="trigger" ${trigger}`)
      .replace('>Download</button>', `><img id="thumbnail" ${image} width="24" height="24" alt="" src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7"></button></div>`)
      .replace('Download review</div>', 'poster-final.png</div>');
    const cases = [
      { html: asset('', '', 'title="poster-final.png"'), source: '#thumbnail' },
      { html: asset('', 'title="poster-final.png"', ''), source: '#trigger' },
      { html: asset('title="poster-final.png"', '', ''), source: '#card' },
      { html: asset('title="poster-final.png"', '', 'title=""'), source: null },
      { html: asset('', '', ''), source: null },
      { html: asset('', '', 'title="poster-final.png"').replace('aria-describedby="tip"', 'data-ui-tooltip="tip"').replace('role="tooltip" hidden', 'hidden'), source: '#thumbnail' },
      { html: asset('', '', 'title="poster-final.png"').replace('role="tooltip" hidden', 'hidden'), source: null },
    ];
    for (const { html, source } of cases) {
      await page.goto('about:blank');
      await page.mouse.move(0, 0);
      await page.setContent(html);
      await page.locator('#trigger').focus();
      assert.ok(await page.locator('#tip').isVisible());
      assert.equal((await checkPage(page)).findings.some(item => item.rule === 'native-tooltip-conflict'), false);
      await page.locator('#thumbnail').hover();
      const report = await checkPage(page, {}, { scope: ['#card'] });
      const conflicts = report.findings.filter(item => item.rule === 'native-tooltip-conflict');
      assert.equal(conflicts.length, source ? 1 : 0, source ?? html);
      if (source) {
        const conflict = conflicts[0]!;
        assert.equal(await page.locator(conflict.relatedSelector ?? conflict.selector).getAttribute('id'), source.slice(1));
        assert.match(conflict.actual, /title="poster-final\.png"/);
      }
    }
  } finally { await browser.close(); }
});

test('an automatic tooltip scan reports a native title conflict in the hover state', async () => {
  await mkdir(directory, { recursive: true });
  const file = resolve(directory, 'native-title-conflict.html');
  await writeFile(file, fixture('lazy').replace('id="trigger"', 'id="trigger" title="Download review"'));
  const report = await checkUrl(pathToFileURL(file).href, { viewports: [{ width: 390, height: 844 }], colorSchemes: ['light'] });
  assert.deepEqual(report.findings.map(({ rule, phase, state }) => ({ rule, phase, state })), [
    { rule: 'native-tooltip-conflict', phase: 'hover', state: 'automatic tooltips[0]: hover' },
  ]);
});

test('native title conflicts use rendered label text', async () => {
  await mkdir(directory, { recursive: true });
  const browser = await chromium.launch();
  const mismatches: { width: number; colorScheme: string; generated: boolean; found: boolean }[] = [];
  try {
    for (const width of [390, 1440]) for (const colorScheme of ['light', 'dark'] as const) for (const generated of [true, false]) {
      const page = await browser.newPage({ viewport: { width, height: 900 }, colorScheme });
      try {
        const content = fixture('good').replace('id="trigger"', 'id="trigger" title="Download review"')
          .replace('Download review</div>', generated ? '</div>' : '<span hidden>Download review</span></div>')
          .replace('</style>', generated ? '#tip::before{content:"Download review"}</style>' : '</style>');
        await page.setContent(content);
        await page.locator('#trigger').hover();
        await page.locator('#tip').waitFor({ state: 'visible' });
        if (generated) assert.match(await page.locator('#tip').ariaSnapshot(), /Download review/);
        const report = await checkPage(page);
        const found = report.findings.some(f => f.rule === 'native-tooltip-conflict');
        await writeFile(resolve(directory, `rendered-${width}-${colorScheme}-${generated}.json`), JSON.stringify(report, null, 2));
        if (found !== generated) mismatches.push({ width, colorScheme, generated, found });
      } finally { await page.close(); }
    }
    assert.deepEqual(mismatches, []);
  } finally { await browser.close(); }
});

test('URL scans report a page problem once when a tooltip opens', async () => {
  await mkdir(directory, { recursive: true });
  const file = resolve(directory, 'repeated.html');
  await writeFile(file, fixture('good').replace('</style>', '.pale{color:#999}#tip b{font-weight:400;color:#555}</style>').replace('<body>', '<body><p class="pale">Notes</p>').replace('Download review', 'Download <b>review</b>'));
  const report = await checkUrl(pathToFileURL(file).href, { ...policy, colorSchemes: ['light'] });
  const found = report.findings.map(item => `${item.rule} ${item.viewport!.width} ${item.state === 'initial' ? 'page' : 'tooltip'}`);
  assert.deepEqual(found.sort(), ['text-contrast 1440 page', 'text-contrast 1440 tooltip', 'text-contrast 390 page', 'text-contrast 390 tooltip']);
});
