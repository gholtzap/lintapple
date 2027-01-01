import type { Finding } from '../src/types.js';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { checkPage } from '../src/index.js';

// An SVG is not an unknown image when its rendered text and background can be measured.
// Pale text must still fail; unsupported foreground paint must remain unresolved.
test('SVG contrast checks rendered backgrounds without changing the page', async () => {
  const browser = await chromium.launch({ channel: process.env.LINTAPPLE_BROWSER_CHANNEL || undefined });
  const results: {name: string | null; width: number; theme: string; status: string | null; findings: Finding[]}[] = [];
  try {
    const page = await browser.newPage();
    for (const width of [390, 1440]) for (const theme of ['light', 'dark'] as const) {
      await page.setViewportSize({ width, height: 844 });
      await page.emulateMedia({ colorScheme: theme as 'light' | 'dark' });
      for (const [name, foreground, background, status] of [
        ['readable light', '#111', '#fff', null], ['readable dark', '#fff', '#111', null],
        ['pale', '#aaa', '#fff', 'failed'], ['overlapping paint', '#111', '#222', 'failed'],
        ['foreground gradient', 'url(#paint)', '#fff', 'unresolved'],
      ]) {
        await page.setContent(`<html lang="en"><style>html{font:14px system-ui;background:#fff;color:#111}body{margin:24px}svg{display:block}</style><body><svg width="300" height="100"><defs><linearGradient id="paint"><stop stop-color="black"/><stop offset="1" stop-color="white"/></linearGradient></defs><rect width="300" height="100" fill="${background}"/><text x="20" y="50" style="fill:${foreground};font:14px system-ui">Chart label</text></svg></body></html>`);
        const before = await page.content();
        const report = await checkPage(page);
        const findings = report.findings.filter(row => row.rule === 'text-contrast');
        if (status) assert.ok(findings.some(row => row.status === status), `${name}: ${JSON.stringify(findings)}`);
        else assert.deepEqual(findings, [], name ?? '');
        assert.equal(await page.content(), before, 'Temporary paint changes must be restored.');
        results.push({ name, width, theme, status, findings });
      }
    }
    await mkdir('test-results', { recursive: true });
    await writeFile('test-results/svg-contrast.json', JSON.stringify({ passed: true, results }, null, 2));
  } finally { await browser.close(); }
});

test('SVG checks project visible clips through scrolled and cross-origin frames', async () => {
  const shell = (css: string, body: string) => `<!doctype html><html lang="en"><title>Chart</title>
    <style>html{font:16px/24px system-ui;color:#111;background:white}body{margin:0;min-height:500px}
    iframe{display:block;border:11px solid #5744b6;padding:7px}${css}</style>${body}`;
  const server = createServer((request, response) => {
    response.setHeader('Content-Type', 'text/html');
    if (request.url === '/outer') {
      const address = server.address();
      assert.ok(address && typeof address === 'object');
      response.end(shell('iframe{margin:42px 0 0 13px;width:244px;height:146px}',
        `<iframe name="chart" title="Chart" src="http://localhost:${address.port}/chart"></iframe>`));
    } else if (request.url === '/chart') {
      response.end(shell('svg{display:block;margin-left:9.5px}',
        `<div style="height:57px"></div><svg width="220" height="54">
          <rect width="110" height="54" fill="#111"/><rect x="110" width="110" height="54" fill="white"/>
          <text id="clear" x="6" y="35" fill="white">Clear label</text>
          <text id="pale" x="118" y="35" style="fill: #aaa !important;">Pale label</text>
        </svg>`));
    } else {
      response.end(shell('main{margin:70px 0 0 18px}iframe{width:320px;height:220px}',
        '<main><iframe name="outer" title="Section" src="/outer"></iframe></main>'));
    }
  });
  // Use different loopback host names to make the nested frame cross-origin.
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    const browser = await chromium.launch({ channel: process.env.LINTAPPLE_BROWSER_CHANNEL || undefined });
    try {
      const page = await browser.newPage({ viewport: { width: 460, height: 400 }, deviceScaleFactor: 2 });
      await page.goto(`http://127.0.0.1:${address.port}`);
      const outer = page.frame({ name: 'outer' }), chart = page.frame({ name: 'chart' });
      assert.ok(outer && chart);
      assert.notEqual(new URL(outer.url()).origin, new URL(chart.url()).origin);
      const documents = [page, outer, chart] as const;
      for (const [i, y] of [46, 23, 38].entries()) await documents[i].evaluate(y => scrollTo(0, y), y);
      const scroll = () => Promise.all(documents.map(doc => doc.evaluate(() => [scrollX, scrollY])));
      assert.deepEqual(await scroll(), [[0, 46], [0, 23], [0, 38]]);
      const before = await chart.content();
      const check = async () => {
        const positions = await scroll();
        const report = await checkPage(chart, {}, { identityAttribute: 'data-testid' });
        assert.deepEqual(await scroll(), positions);
        assert.equal(await chart.content(), before);
        assert.equal(report.frameCoverage.checked.path, 'main/0/0');
        const findings = report.findings.filter(item => item.rule === 'text-contrast');
        assert.ok(findings.every(item => item.documentUrl === chart.url() && item.framePath === 'main/0/0'));
        return findings;
      };
      const findings = await check();
      assert.deepEqual(findings.map(item => [item.elementKey, item.status, item.contrastRatio]), [['[id=pale]', 'failed', 2.32]]);

      const needsReview = Array<string>(2).fill('contrast could not be measured: SVG frame geometry needs review');
      for (const style of [
        'transform:scale(.95);transform-origin:top left',
        'height:85px;overflow:hidden',
        'margin-left:18.5px',
        'opacity:.9',
        'position:relative;top:-110px',
      ]) {
        await page.locator('main').evaluate((element, style) => element.setAttribute('style', style), style);
        assert.deepEqual((await check()).map(item => item.actual), needsReview, style);
      }
      await page.locator('main').evaluate(element => element.removeAttribute('style'));
      const screenshot = page.screenshot.bind(page);
      let captures = 0;
      page.screenshot = async options => {
        if (++captures === 2) throw new Error('Test capture failed');
        return screenshot(options);
      };
      assert.deepEqual((await check()).map(item => item.actual), Array<string>(2).fill('contrast could not be measured: Test capture failed'));
      assert.equal(captures, 2);
      assert.deepEqual(await check(), findings);
      // Zoom can change scroll coordinates in nested documents as it takes effect.
      for (const document of documents) await document.evaluate(() => scrollTo(0, 0));
      await page.locator('main').evaluate(element => element.setAttribute('style', 'zoom:1.1'));
      assert.deepEqual((await check()).map(item => item.actual), needsReview);
    } finally { await browser.close(); }
  } finally { await new Promise<void>(resolve => server.close(() => resolve())); }
});

test('SVG text below the viewport is measured without changing scroll or viewport state', async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    for (const color of ['#111', '#aaa']) {
      await page.setContent(`<html><style>html{font:14px system-ui;background:white;color:black}body{margin:24px}</style><body><div style="height:1200px"></div><svg width="300" height="100"><rect width="300" height="100" fill="white"/><text x="20" y="50" style="fill:${color};font:14px system-ui">Chart label</text></svg></body></html>`);
      const report = await checkPage(page);
      const findings = report.findings.filter(row => row.rule === 'text-contrast');
      if (color === '#111') assert.deepEqual(findings, []);
      else assert.ok(findings.some(row => row.status === 'failed'));
      assert.equal(await page.evaluate(() => scrollY), 0);
      assert.deepEqual(page.viewportSize(), { width: 390, height: 844 });
    }
  } finally { await browser.close(); }
});

test('SVG checks accept the main frame and a same-origin child frame', async () => {
  const browser = await chromium.launch({ channel: process.env.LINTAPPLE_BROWSER_CHANNEL || undefined });
  try {
    const page = await browser.newPage();
    const chart = '<style>html{background:white;color:black;font:16px system-ui}svg{display:block}</style><svg width="240" height="80"><text x="4" y="32" fill="#aaa">Chart label</text></svg>';
    await page.setContent(`<!doctype html><html lang="en">${chart}<iframe title="Chart"></iframe>`);
    const frame = page.frames()[1];
    await frame.setContent(`<!doctype html><html lang="en">${chart}`);
    for (const [document, path] of [[page, 'main'], [page.mainFrame(), 'main'], [frame, 'main/0']] as const) {
      const before = await document.content();
      const report = await checkPage(document);
      assert.equal(report.frameCoverage.checked.path, path);
      const findings = report.findings.filter(item => item.rule === 'text-contrast');
      assert.deepEqual(findings.map(item => [item.framePath, item.status, item.contrastRatio]), [[path, 'failed', 2.32]]);
      assert.equal(await document.content(), before);
    }
  } finally { await browser.close(); }
});

test('scoped SVG sampling keeps outside paint in the page and captures only scoped text', async () => {
  const browser = await chromium.launch({ channel: process.env.LINTAPPLE_BROWSER_CHANNEL || undefined });
  try {
    const page = await browser.newPage();
    await page.setContent(`<!doctype html><html lang="en"><title>Scope chart</title>
      <style>html{background:white;color:#222;font:16px system-ui}body{margin:24px}svg{display:block}</style>
      <svg width="200" height="40">
        <rect width="200" height="40" fill="white"/>
        <text id="unselected" x="4" y="25" fill="#aaa">Outside</text>
        <text id="selected" x="100" y="25" fill="#aaa">Selected</text>
      </svg>
      <svg width="130" height="40"><text id="outside-chart" x="4" y="25" fill="#aaa">Outside chart</text></svg>
      <section id="portal"><x-chart id="chart"></x-chart></section>
      <script>
        document.querySelector('x-chart').attachShadow({mode:'open'}).innerHTML =
          '<svg width="130" height="40"><text id="label" x="4" y="25" fill="#aaa">Portal label</text></svg>';
      </script>
    </html>`);

    const screenshot = page.screenshot.bind(page);
    let captures = 0;
    let outsideTextPainted = false;
    page.screenshot = async options => {
      captures++;
      outsideTextPainted ||= await page.locator('#unselected').evaluate(el => el.hasAttribute('style'));
      return screenshot(options);
    };

    const contrastKeys = (report: Awaited<ReturnType<typeof checkPage>>) => report.findings
      .filter(finding => finding.rule === 'text-contrast' && finding.status === 'failed')
      .map(finding => finding.elementKey);
    const full = await checkPage(page, {}, { identityAttribute: 'data-testid' });
    assert.deepEqual(contrastKeys(full), ['[id=unselected]', '[id=selected]', '[id=outside-chart]', '[id=chart] >> [id=label]']);
    assert.equal(outsideTextPainted, true);

    captures = 0;
    outsideTextPainted = false;
    const scoped = await checkPage(page, {}, { scope: ['#selected', '#portal'] });
    assert.deepEqual(contrastKeys(scoped), ['[id=selected]', '[id=chart] >> [id=label]']);
    assert.equal(scoped.elements, full.elements);
    assert.equal(captures, 4);
    assert.equal(outsideTextPainted, false);

    captures = 0;
    await assert.rejects(checkPage(page, {}, { scope: ['#unmatched'] }), /Page scope/);
    assert.equal(captures, 0);
  } finally { await browser.close(); }
});

test('SVG text with its own opacity is measured on the main background, not on small spots', async () => {
  const browser = await chromium.launch({ channel: process.env.LINTAPPLE_BROWSER_CHANNEL || undefined });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    const check = async (color: string, text = 'opacity=".85"', group = '') => {
      await page.setContent(`<!doctype html><html lang="en"><title>Scan</title><body style="background:#fff"><svg width="300" height="60"><defs><pattern id="dots" width="12" height="12" patternUnits="userSpaceOnUse"><circle cx="6" cy="6" r="1" fill="#888"/></pattern></defs><rect width="300" height="60" fill="url(#dots)"/><g ${group}><text x="8" y="36" font-size="16" font-family="system-ui" fill="${color}" ${text}>Scan complete</text></g></svg></body></html>`);
      return (await checkPage(page)).findings.filter(row => row.rule === 'text-contrast');
    };
    assert.deepEqual(await check('#222'), []);
    // The painted color is #aaaaaa. It has a contrast of 2.32:1 on white, and less on a dot.
    const [pale, ...others] = await check('#9b9b9b');
    assert.equal(others.length, 0);
    assert.equal(pale.status, 'failed');
    assert.match(pale.actual, /^2\.3\d:1 .*background rgb\(255, 255, 255\)/);
    assert.deepEqual((await check('#222', '', 'opacity=".5"')).map(row => row.status), ['unresolved']);
  } finally { await browser.close(); }
});

test('charts near each other share their captures, and only crossing labels need more', async () => {
  const browser = await chromium.launch({ channel: process.env.LINTAPPLE_BROWSER_CHANNEL || undefined });
  try {
    const page = await browser.newPage();
    const label = (x: number, color: string, text: string) => `<text x="${x}" y="40" fill="${color}"><tspan x="${x}">${text}</tspan><tspan x="${x}" dy="1em">AM</tspan></text>`;
    const charts = (crossing: string) => `<!doctype html><html lang="en"><title>Orders</title><body style="background:white;font:16px system-ui">
      <svg width="300" height="100">${label(10, '#222', '7:00')}${label(120, '#bbb', '8:00')}${crossing}</svg>
      <p style="margin:300px 0">Orders per hour</p><svg width="300" height="100">${label(10, '#bbb', '9:00')}</svg></body></html>`;
    const screenshot = page.screenshot.bind(page);
    let captures = 0;
    page.screenshot = async options => { captures++; return screenshot(options); };
    const failed = async () => (await checkPage(page)).findings.filter(({ rule, status }) => rule === 'text-contrast' && status === 'failed').length;
    await page.setContent(charts(''));
    assert.equal(await failed(), 4);
    assert.equal(captures, 4);
    // The line boxes of some fonts are higher than the letters, so two lines cross more.
    for (const font of ['Arial', 'Verdana', 'DejaVu Sans', 'monospace']) {
      captures = 0;
      await page.setContent(charts('').replace('16px system-ui', `16px ${font}`));
      assert.equal(await failed(), 4, font);
      assert.equal(captures, 4, font);
    }
    captures = 0;
    await page.setContent(charts('<text x="12" y="46" fill="#222">Peak</text>'));
    await failed();
    assert.ok(captures > 4, 'A label on another label needs its own captures.');
  } finally {
    await browser.close();
  }
});
