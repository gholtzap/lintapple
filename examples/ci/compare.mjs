import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fixture, interactions, policy } from './fixture.mjs';

const cli = fileURLToPath(new URL('../bin/lintapple.js', import.meta.resolve('lintapple')));
const directory = await mkdtemp(join(tmpdir(), 'lintapple-ci-'));
const config = join(directory, 'policy.json');
const plan = join(directory, 'interactions.json');

function run(args, output) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [cli, ...args], { stdio: ['ignore', output ? 'pipe' : 'inherit', 'inherit'] });
    let json = '';
    child.stdout?.setEncoding('utf8').on('data', chunk => { json += chunk; });
    child.on('error', reject);
    child.on('close', async code => {
      try {
        if (code !== 0 && code !== 1) throw new Error('Lintapple could not complete. Exit code: ' + code);
        if (output) await writeFile(output, json);
        resolve(code);
      } catch (error) { reject(error); }
    });
  });
}

async function scan(name, options) {
  const server = createServer((_request, response) => {
    response.setHeader('Content-Type', 'text/html');
    response.end(fixture(options));
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const report = join(directory, name + '.json');
  try {
    await run([
      'http://127.0.0.1:' + server.address().port + '/album',
      '--config', config, '--interactions', plan, '--identity-attribute', 'data-testid', '--json',
    ], report);
    return report;
  } finally { await new Promise(resolve => server.close(resolve)); }
}

try {
  await writeFile(config, JSON.stringify(policy));
  await writeFile(plan, JSON.stringify(interactions));
  const baseline = await scan('baseline');
  const compare = current => run(['compare', '--baseline', baseline, '--current', current]);
  console.log('\nA sibling moves the known finding. The comparison passes.');
  assert.equal(await compare(await scan('moved', { insertSibling: true })), 0);
  console.log('\nThe caption overlaps the image in the open preview. The comparison fails.');
  assert.equal(await compare(await scan('regression', { insertSibling: true, overlap: true })), 1);
  console.log('\nThe original typography defect is fixed. The comparison passes.');
  assert.equal(await compare(await scan('fixed', { insertSibling: true, oldSize: 16 })), 0);
} finally {
  await rm(directory, { recursive: true, force: true });
}
