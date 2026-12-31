import { assertProcessError } from './assert-process-error.js';
import type { AddressInfo } from 'node:net';
import type { UrlReport } from '../src/types.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdir, mkdtemp, rm, writeFile, stat } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';

const run = promisify(execFile);
const good = `<!doctype html><html lang="en"><style>
html { background: white; color: #202020; font: 16px/24px system-ui; }
body { margin: 24px; } p { margin: 0; }
.panel { width: 224px; padding: 8px; }
.heading { margin-inline: 8px; }
.actions { display: flex; gap: 8px; padding: 8px; }
button, input { font: 14px system-ui; min-height: 40px; padding: 8px; color: #202020; background: white; }
.name { width: 180px; overflow-wrap: anywhere; }
label, input { display: block; margin-top: 8px; }
</style><body>
<section class="panel" data-ui-align="start">
  <p class="heading" data-ui-align-item>Edit project</p>
  <div class="actions" data-ui-actions data-ui-container>
    <button data-ui-align-item aria-describedby="help">Cancel</button><button>Save</button>
  </div>
</section>
<p id="help">Cancel the changes.</p>
<p class="name">Customer research archive with interviews, notes, and recordings</p>
<label for="project">Project name</label><input id="project" value="Research">
</body></html>`;
const cases: Record<string, string> = {
  'layout-alignment': good.replace('margin-inline: 8px', 'margin-inline: 0'),
  'content-clipping': good.replace('overflow-wrap: anywhere', 'overflow: hidden; white-space: nowrap; text-overflow: ellipsis'),
  'content-overflow': good.replace('<p class="name">', '<p class="name" data-ui-content style="white-space: nowrap; width: 80px;">').replace('Customer research archive with interviews, notes, and recordings', 'Customer research archive'),
  'accessible-name': good.replace('<button>Save</button>', '<button><span aria-hidden="true">Save</span></button>'),
  'form-label': good.replace('for="project"', 'for="missing"'),
  'aria-reference': good.replace('aria-describedby="help"', 'aria-describedby="missing"'),
  'label-consistency': good.replace('<button>Save</button>', '<button aria-label="Delete project">Save</button>'),
};

test('packaged product checks alignment, clipping, names, labels, references, and matching names', async () => {
  await mkdir('test-results', { recursive: true });
  const directory = await mkdtemp(resolve('test-results/product-rules-'));
  const server = createServer((request, response) => {
    response.setHeader('Content-Type', 'text/html');
    response.end(cases[(request.url ?? '/').slice(1)] || good);
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  try {
    // npm test builds once; package checks must not rewrite parallel CLI inputs.
    const buildTime = (await stat(resolve('dist/src/widgets.js'))).mtimeMs;
    const packed: {filename: string; integrity: string} = JSON.parse((await run('npm', ['pack', '--ignore-scripts', '--silent', '--json', '--pack-destination', directory])).stdout)[0];
    assert.equal((await stat(resolve('dist/src/widgets.js'))).mtimeMs, buildTime, 'Packing must keep the build used by parallel CLI tests unchanged.');
    await run('tar', ['-xzf', join(directory, packed.filename), '-C', directory]);
    const product = await import(pathToFileURL(join(directory, 'package/dist/src/index.js')).href) as typeof import('../src/index.js');
    for (const rule of Object.keys(cases)) assert.ok(product.ruleIds.some(id => id === rule), `Missing product rule: ${rule}`);
    const cli = async (path: string) => {
      try {
        return { code: 0, ...(await run(process.execPath, [join(directory, 'package/dist/bin/lintapple.js'), `${origin}/${path}`, '--json'])) };
      } catch (error) { assertProcessError(error);
        if (typeof error.code !== 'number') throw error;
        return { code: error.code, stdout: error.stdout, stderr: error.stderr };
      }
    };
    const passed = await cli('');
    assert.equal(passed.code, 0, passed.stderr || passed.stdout);
    assert.deepEqual(JSON.parse(passed.stdout).findings, []);
    const reports: {rule: string; report: UrlReport}[] = [];
    // The command needs one page that passes and one that fails. The same package checks the other pages in this process.
    for (const rule of Object.keys(cases)) {
      const report = await product.checkUrl(`${origin}/${rule}`);
      if (!reports.length) {
        const failed = await cli(rule);
        assert.equal(failed.code, 1, `${rule}: ${failed.stderr || failed.stdout}`);
        assert.deepEqual(JSON.parse(failed.stdout), JSON.parse(JSON.stringify(report)));
      }
      const expected = [rule];
      assert.deepEqual([...new Set(report.findings.map(finding => finding.rule))].sort(), expected);
      for (const viewport of product.defaultPolicy.viewports) {
        assert.ok(report.findings.some(finding => finding.rule === rule && finding.viewport.width === viewport.width), `${rule}: missing ${viewport.width}px check`);
      }
      assert.ok(report.findings.every(finding => finding.selector && finding.actual && finding.expected && finding.fix));
      reports.push({ rule, report });
    }
    const corrected = await product.checkUrl(`${origin}/`);
    assert.deepEqual(corrected.findings, []);
    await writeFile('test-results/product-rules-receipt.json', JSON.stringify({ package: packed.filename, integrity: packed.integrity, reports, corrected }, null, 2));
  } finally {
    await new Promise<void>((resolve, reject: (reason?: unknown) => void) => server.close(error => error ? reject(error) : resolve()));
    await rm(directory, { recursive: true, force: true });
  }
});
