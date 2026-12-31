import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { chromium } from 'playwright';
import type { UrlReport } from '../src/types.js';
import { html } from './audit-cases.js';
import { lintapple } from './cli.js';

const editor = html('label{display:block;margin-bottom:8px}textarea{display:block;width:260px;height:96px;padding:12px}', '<label for="summary">Project summary</label><textarea id="summary">A game-changing project.</textarea>');
const edits = [
  { name: 'Cleared summary', value: '', phrases: [] },
  { name: 'Approved summary', value: 'Review project requirements.', phrases: [] },
  { name: 'Prohibited summary', value: 'Unlock your potential with this project.', phrases: ['unlock your potential'] },
];

test('CLI copy checks read the displayed textarea value after real editing', async () => {
  await mkdir('test-results', { recursive: true });
  const directory = await mkdtemp(resolve('test-results/textarea-value-'));
  await writeFile(join(directory, 'editor.html'), editor);
  await writeFile(join(directory, 'policy.json'), JSON.stringify({}));
  const plan = { states: edits.map(({ name, value }) => ({ name, action: 'fill', selector: '#summary', value, ready: { selector: '#summary' } })) };
  await writeFile(join(directory, 'plan.json'), JSON.stringify(plan));
  const server = createServer((_request, response) => {
    response.setHeader('Content-Type', 'text/html; charset=utf-8');
    response.end(editor);
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const browser = await chromium.launch();
  try {
    for (const width of [390, 1440]) {
      const page = await browser.newPage({ viewport: { width, height: 900 } });
      try {
        await page.goto(origin);
        for (const [index, edit] of edits.entries()) {
          await page.locator('#summary').fill(edit.value);
          assert.equal(await page.locator('#summary').inputValue(), edit.value);
          await page.screenshot({ path: join(directory, `${width}-${index}.png`), fullPage: true });
        }
      } finally { await page.close(); }
    }
    const result = await lintapple(origin, '--json', '--config', join(directory, 'policy.json'), '--interactions', join(directory, 'plan.json'));
    await writeFile(join(directory, 'report.json'), result.stdout);
    assert.equal(result.code, 1, result.stderr);
    const report = JSON.parse(result.stdout) as UrlReport;
    assert.equal(report.runs.length, 2);
    for (const run of report.runs) {
      assert.equal(run.states.length, 4);
      assert.deepEqual(run.states[0].findings.map(item => [item.rule, item.actual]), [['copy', 'game-changing']]);
      for (const [index, edit] of edits.entries()) {
        const state = run.states[index + 1];
        assert.equal(state.name, edit.name);
        assert.deepEqual(state.findings.map(item => [item.rule, item.actual]), edit.phrases.map(phrase => ['copy', phrase]), edit.name);
      }
    }
  } finally {
    await browser.close();
    await new Promise<void>((resolve, reject: (reason?: unknown) => void) => server.close(error => error ? reject(error) : resolve()));
  }
});
