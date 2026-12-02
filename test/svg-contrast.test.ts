import type { Finding } from '../src/types.js';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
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

test('SVG checks in a frame keep the existing unresolved report and restore the document', async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.setContent('<iframe title="Chart"></iframe>');
    const frame = page.frames()[1];
    await frame.setContent('<html lang="en"><style>html{background:white;color:black;font:16px system-ui}</style><body><svg width="240" height="80"><text x="4" y="32" style="font:16px system-ui;fill:#aaa">Chart label</text></svg></body></html>');
    const before = await frame.content();
    const report = await checkPage(frame);
    const finding = report.findings.find(item => item.rule === 'text-contrast');
    assert.ok(finding);
    assert.equal(finding.status, 'unresolved');
    assert.equal(finding.actual, 'contrast could not be measured: page.screenshot is not a function');
    assert.equal(await frame.content(), before);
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
    assert.equal(captures, 8);
    assert.equal(outsideTextPainted, false);

    captures = 0;
    await assert.rejects(checkPage(page, {}, { scope: ['#unmatched'] }), /Page scope/);
    assert.equal(captures, 0);
  } finally { await browser.close(); }
});
