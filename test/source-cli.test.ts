import { test } from 'node:test';
import type { SourceReport } from '../src/source.js';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { cp, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { sourceRunner } from './source-runner.js';

const run0 = promisify(execFile);
const begin = Date.now();
const mark = (name: string, from: number) => console.log(`STEP ${process.version} at ${Math.round((from - begin) / 1000)} took ${((Date.now() - from) / 1000).toFixed(1)} cpu ${((process.resourceUsage().userCPUTime + process.resourceUsage().systemCPUTime) / 1e6).toFixed(1)} ${name}`);
const execute = async (command: string, args: string[], options: { cwd?: string } = {}) => { const from = Date.now(); try { return await run0(command, args, options); } finally { mark(`${command} ${args.slice(0, 3).join(' ')}`, from); } };

// This test installs the package, so CI repeats it on each Node.js version. source-rules.test.ts checks the rules and configurations.
test('installed source command works with each supported ESLint version and reports missing setup', async () => {
  const cwd = await mkdtemp(join(tmpdir(), 'lintapple-source-'));
  const source = sourceRunner(cwd);
  let cli = resolve('dist/bin/lintapple.js');
  const run = (args: string[], expectedCode: number) => { const from = Date.now(); return source.run(cli, args, expectedCode).finally(() => mark(args.join(' '), from)); };
  try {
    await writeFile(join(cwd, 'package.json'), '{"private":true,"type":"module"}');
    assert.match((await run(['source'], 2)).stderr, /Install ESLint/);
    await cp(resolve('examples/source'), cwd, { recursive: true });
    const packed: { filename: string }[] = JSON.parse((await execute('npm', ['pack', '--ignore-scripts', '--silent', '--json', '--pack-destination', cwd])).stdout);
    await execute('npm', ['install', '--no-audit', '--no-fund', join(cwd, packed[0].filename)], { cwd });
    cli = join(cwd, 'node_modules/lintapple/dist/bin/lintapple.js');
    const defaults: SourceReport = JSON.parse((await run(['source', '--json'], 1)).stdout);
    assert.equal(defaults.files.length, 5);
    assert.ok(defaults.skipped.some(file => file.path === 'eslint.config.mjs'));
    const bad: SourceReport = JSON.parse((await run(['source', 'src/bad.tsx', '--json'], 1)).stdout);
    assert.equal(bad.status, 'failed');
    assert.equal(bad.engine.designPlugin.version, '0.2.5');
    assert.equal(bad.files[0].theme, 'src/theme.css');
    assert.equal(bad.files[0].config, 'eslint.config.mjs');
    assert.deepEqual(bad.diagnostics, []);
    assert.match((await run(['source', 'src/bad.tsx'], 1)).stdout, /Suggestions need a browser check/);
    assert.equal(bad.files.length, 1);
    assert.equal(bad.files[0].rules.length, 3);
    assert.ok(bad.findings.some(f => f.ruleId === 'shadcn/no-raw-colors'));
    assert.ok(bad.findings.some(f => f.ruleId === 'shadcn/no-arbitrary-values'));
    assert.ok(bad.findings.every(f => f.line > 0 && f.column > 0 && f.message));
    assert.match((await run(['source', 'src/bad.tsx'], 1)).stdout, /src\/bad.tsx:2:\d+/);
    assert.equal(bad.engine.version, '9.39.5');
    const good: SourceReport = JSON.parse((await run(['source', 'src/good.tsx', '--json'], 0)).stdout);
    assert.equal(good.status, 'passed');
    assert.deepEqual(good.findings, []);
    await run(['source', 'src/missing.tsx'], 2);
    await run(['source', '--fix'], 2);
    await run(['source', '--config'], 2);
    // URL help remains available with the source integration installed.
    assert.match((await run(['--help'], 0)).stdout, /lintapple <url>/);
    const [nodeMajor, nodeMinor] = process.versions.node.split('.').map(Number);
    if (nodeMajor > 22 || (nodeMajor === 22 && nodeMinor >= 13)) {
      await execute('npm', ['install', '--no-save', '--no-audit', '--no-fund', 'eslint@10.15.0'], { cwd });
      const newer: SourceReport = JSON.parse((await run(['source', 'src/bad.tsx', '--json'], 1)).stdout);
      assert.equal(newer.engine.version, '10.15.0');
      assert.equal(newer.findings.length, bad.findings.length);
      await run(['source', 'src/bad.vue'], 1);
    }
  } finally {
    await source.save('source-cli');
    await rm(cwd, { recursive: true, force: true });
  }
});
