import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

// Failure cases: a slow file that starts last, a small file that stops the others in its process, lost or duplicate files, a file with no test, invalid arguments, and a hidden child failure, and a start at a low priority.
test('CI tests start the slowest files first, run every file once, and retain failures', async () => {
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  const root = await mkdtemp(join(tmpdir(), 'lintapple-ci-'));
  try {
    await mkdir(join(root, 'dist/test'), { recursive: true });
    await mkdir(join(root, 'dist/scripts'), { recursive: true });
    await mkdir(join(root, 'scripts'), { recursive: true });
    await mkdir(join(root, 'test'));
    await writeFile(join(root, 'package.json'), '{"type":"module"}');
    const runner = join(root, 'dist/scripts/ci-tests.js');
    await cp(new URL('../scripts/ci-tests.js', import.meta.url), runner);
    await writeFile(join(root, 'dist/test/shared-browser.js'), '');
    await writeFile(join(root, 'scripts/test-timings.json'), JSON.stringify({ durationsMs: { 'a.test.js': 20, 'b.test.js': 9000, 'c.test.js': 40, 'd.test.js': 10 } }));
    const write = (name: string, body: string) => writeFile(join(root, `dist/test/${name}.test.js`), `import {appendFileSync} from 'node:fs'; import {test} from 'node:test'; appendFileSync('visited', '${name} '); appendFileSync('processes', '${name}' + process.pid + ' '); ${body}`);
    for (const name of ['a', 'b', 'c', 'd', 'new']) {
      await writeFile(join(root, `test/${name}.test.ts`), 'export {};');
      await write(name, `test('${name}', () => {});`);
    }
    await write('removed', `throw new Error('Stale output ran');`);
    const start = (...args: string[]) => spawnSync(process.execPath, [runner, ...args], { cwd: root, env, encoding: 'utf8' });
    const passed = start('--concurrency=1');
    assert.equal(passed.status, 0, passed.stdout + passed.stderr);
    // A file without a recorded time can be slow, so it starts with the slowest file.
    assert.equal(await readFile(join(root, 'visited'), 'utf8'), 'b new c a d ');
    // The small files share one process. Each slow file has its own.
    const processes = Object.fromEntries((await readFile(join(root, 'processes'), 'utf8')).trim().split(' ').map(entry => [entry.replace(/\d+$/, ''), entry.match(/\d+$/)![0]]));
    assert.equal(new Set([processes.a, processes.c, processes.d]).size, 1);
    assert.equal(new Set(Object.values(processes)).size, 3);
    // The parts of a divided run contain every file exactly once.
    const seen: string[] = [];
    for (const shard of ['1/3', '2/3', '3/3']) {
      await rm(join(root, 'visited'));
      const divided = start(`--shard=${shard}`, '--concurrency=1');
      assert.equal(divided.status, 0, divided.stdout + divided.stderr);
      seen.push(...(await readFile(join(root, 'visited'), 'utf8')).trim().split(' '));
    }
    assert.deepEqual(seen.sort(), ['a', 'b', 'c', 'd', 'new']);
    // Two processes divide a long file. Each test runs once, and a failure in either half fails the run.
    const long = (failing = 0) => write('b', [1, 2, 3, 4, 5].map(n => `\ntest('long ${n}', () => { appendFileSync('halves', '${n}:' + process.pid + ' '); ${n === failing ? `throw new Error('Half failed');` : ''} });`).join(''));
    await writeFile(join(root, 'scripts/test-timings.json'), JSON.stringify({ durationsMs: { 'a.test.js': 20, 'b.test.js': 30000, 'c.test.js': 40, 'd.test.js': 10 } }));
    await long();
    const halved = start('--concurrency=1');
    assert.equal(halved.status, 0, halved.stdout + halved.stderr);
    const runs = (await readFile(join(root, 'halves'), 'utf8')).trim().split(' ').map(entry => entry.split(':'));
    assert.deepEqual(runs.map(([n]) => n).sort(), ['1', '2', '3', '4', '5']);
    assert.equal(new Set(runs.map(([, pid]) => pid)).size, 2);
    assert.match(halved.stdout, /"b\.test\.js":/);
    for (const failing of [2, 3]) {
      await long(failing);
      assert.notEqual(start('--concurrency=1').status, 0, `Test ${failing} fails`);
    }
    await long();
    // A process cannot raise its own priority, so a local run that starts below the usual priority keeps its own.
    await write('a', `import {getPriority} from 'node:os'; test('a', () => { if (getPriority() < 15) throw new Error('The priority changed'); });`);
    const { CI: _, ...local } = env;
    const low = spawnSync('nice', ['-n', '15', process.execPath, runner, '--concurrency=1'], { cwd: root, env: local, encoding: 'utf8' });
    assert.equal(low.status, 0, low.stdout + low.stderr);
    for (const argument of ['--concurrency=0', '--concurrency=wat', '--shard=0/2', '--shard=3/2', '--shard=1', '--shard=9/9', '--node-version']) assert.notEqual(start(argument).status, 0, argument);
    for (const body of [`test('a', () => { throw new Error('Test failed'); });`, `process.exit(7);`, `throw new Error('File failed');`, `const lost = test;`]) {
      await write('a', body);
      assert.notEqual(start('--concurrency=2').status, 0, body);
    }
    await rm(join(root, 'dist/test/a.test.js'));
    const missing = start();
    assert.notEqual(missing.status, 0);
    assert.match(missing.stderr, /Missing compiled tests.*a\.test\.js/);
  } finally { await rm(root, { recursive: true, force: true }); }
});
