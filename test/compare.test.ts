import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { chromium } from 'playwright';
import { checkInteractions } from '../src/index.js';
import type { UrlReport } from '../src/types.js';

const execute = promisify(execFile);
const cli = fileURLToPath(new URL('../bin/lintapple.js', import.meta.url));

async function command(...args: string[]) {
  try { return { code: 0, ...await execute(process.execPath, [cli, ...args]) }; }
  catch (error) {
    const { code, stdout, stderr } = error as { code: number; stdout: string; stderr: string };
    if (code === 1 || code === 2) return { code, stdout, stderr };
    throw error;
  }
}

test('compare uses occurrences and keys, and rejects incomplete or different scan coverage', async () => {
  let insertDefect = false;
  const server = createServer((_req, res) => {
    res.setHeader('Content-Type', 'text/html');
    res.end('<!doctype html><html lang="en"><title>Album</title><style>' +
      'html { background: white; color: #202020; font: 16px/24px system-ui } p { font-size: 17px } ' +
      'button { font: inherit; color: inherit; background: white; padding: 8px 12px }' +
      '</style><body><main>' +
      (insertDefect ? '<p data-testid="new-intro">A new lead paragraph</p>' : '') +
      '<p data-testid="intro">One photo</p><button id="reveal" onclick="document.querySelector(\'section\').hidden=false">Show details</button>' +
      '</main><section id="details" hidden>Details</section></body></html>');
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const directory = await mkdtemp(join(tmpdir(), 'lintapple-compare-'));
  try {
    const config = join(directory, 'policy.json'), plan = join(directory, 'states.json');
    const base = join(directory, 'base.json'), head = join(directory, 'head.json');
    const url = 'http://127.0.0.1:' + (server.address() as AddressInfo).port + '/album?view=full#main';
    await writeFile(config, JSON.stringify({ viewports: [{ width: 390, height: 844 }], colorSchemes: ['light'] }));
    await writeFile(plan, JSON.stringify({ states: [{
      name: 'Details', action: 'click', selector: '#reveal', ready: { selector: '#details' }, scope: ['#details'],
    }] }));
    const scan = async () => {
      const result = await command(url, '--config', config, '--interactions', plan, '--identity-attribute', 'data-testid', '--json');
      assert.equal(result.code, 1, result.stderr);
      return JSON.parse(result.stdout) as UrlReport;
    };
    const baseline = await scan();
    assert.equal(baseline.findings.length, 1);
    assert.deepEqual(baseline.runs[0].states[1].scope, ['#details']);
    assert.deepEqual(baseline.runs[0].states[1].findings, []);
    await writeFile(base, JSON.stringify(baseline));
    const compare = async (report: UrlReport, prior = base) => {
      await writeFile(head, JSON.stringify(report));
      return command('compare', '--baseline', prior, '--current', head);
    };
    insertDefect = true;
    const inserted = await scan();
    assert.equal(inserted.findings[0].selector, baseline.findings[0].selector);
    assert.notEqual(inserted.findings[1].selector, baseline.findings[0].selector);
    const newResult = await compare(inserted);
    assert.equal(newResult.code, 1, newResult.stderr);
    assert.match(newResult.stdout, /Known: 1\. New: 1\. Changed: 0\./);

    const altered = (edit: (item: UrlReport['findings'][number]) => void) => {
      const report = structuredClone(baseline);
      edit(report.findings[0]);
      const { state: _name, viewport: _size, colorScheme: _theme, runIndex: _run, ...snapshot } = report.findings[0];
      report.runs[0].states[0].findings[0] = snapshot;
      return report;
    };
    for (const edit of [
      (item: UrlReport['findings'][number]) => { item.actual = '19px'; },
      (item: UrlReport['findings'][number]) => { item.expected = 'a different result'; },
    ]) {
      const changed = await compare(altered(edit));
      assert.equal(changed.code, 1, changed.stderr);
      assert.match(changed.stdout, /Known: 0\. New: 0\. Changed: 1\./);
    }
    const doubled = structuredClone(baseline);
    doubled.findings.push(doubled.findings[0]);
    doubled.runs[0].states[0].findings.push(doubled.runs[0].states[0].findings[0]);
    doubled.summary.occurrences++;
    assert.match((await compare(doubled)).stdout, /Known: 1\. New: 1\./);
    for (const edit of [
      (item: UrlReport['findings'][number]) => { item.status = 'unresolved'; },
      (item: UrlReport['findings'][number]) => { delete item.elementKey; },
      (item: UrlReport['findings'][number]) => { item.relatedSelector = 'main > p:nth-of-type(2)'; },
    ]) {
      const report = altered(edit);
      await writeFile(base, JSON.stringify(report));
      const review = await compare(report);
      assert.equal(review.code, 1, review.stderr);
      assert.match(review.stdout, /Known: 0\. New: 0\. Changed: 0\. Fixed keyed occurrences: 0\. Needs review: 1\./);
    }
    await writeFile(base, JSON.stringify(baseline));
    for (const edit of [
      (report: UrlReport) => { report.runs.pop(); },
      (report: UrlReport) => { report.runs[0].states.shift(); },
      (report: UrlReport) => { report.runs[0].states.pop(); },
      (report: UrlReport) => { report.runs[0].states[1].scope = ['main']; },
      (report: UrlReport) => { report.runs[0].states[1].frameCoverage.omitted.push({ path: 'main/0', name: '', url: 'https://example.com/frame' }); },
      (report: UrlReport) => { report.runs[0].colorScheme = 'dark'; },
      (report: UrlReport) => { report.provenance!.policyFingerprint = '0'.repeat(64); },
      (report: UrlReport) => { delete report.provenance; },
      (report: UrlReport) => { report.findings = []; report.summary.occurrences = 0; },
    ]) {
      const report = structuredClone(baseline);
      edit(report);
      const malformed = await compare(report);
      assert.equal(malformed.code, 2, malformed.stdout || malformed.stderr);
      assert.match(malformed.stderr, /Report comparison could not finish/);
    }
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
    await rm(directory, { recursive: true, force: true });
  }
});

test('interaction keys are opt-in and are not reused when a target is replaced or duplicated', async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const plan = { timeout: 150, buttons: [{ selector: 'button', key: 'Enter' as const, outcome: '#result', expectedText: 'Saved' }] };
    const html = '<button data-testid="save">Save</button><p id="result">Waiting</p>';
    for (const variant of ['unique', 'duplicate', 'replaced', 'absent'] as const) {
      await page.setContent(html);
      if (variant === 'duplicate') await page.locator('#result').evaluate(el => el.setAttribute('data-testid', 'save'));
      if (variant === 'replaced') await page.locator('button').evaluate(el => el.onclick = () => el.replaceWith(el.cloneNode(true)));
      const report = await checkInteractions(page, plan, {}, variant === 'absent' ? {} : { identityAttribute: 'data-testid' });
      const failure = report.findings.find(item => item.outcomeSelector === '#result');
      assert.ok(failure, variant);
      assert.equal(failure.elementKey, variant === 'unique' ? '[data-testid=save]' : undefined, variant);
      assert.equal(failure.relatedElementKey, variant === 'absent' ? undefined : '[id=result]', variant);
      assert.equal(failure.interaction, variant === 'absent' ? undefined : 'buttons[0]', variant);
    }

    await page.setContent('<button type="button" onclick="document.querySelector(\'main\').hidden = false">Open</button><main hidden>Details</main>');
    await assert.rejects(checkInteractions(page, { states: [
      { name: 'Open', action: 'click', selector: 'button', ready: { selector: 'main' }, scope: ['['] },
    ] }), /State "Open".*not a valid selector/);
    assert.equal(await page.locator('main').isVisible(), false);
  } finally { await browser.close(); }
});
