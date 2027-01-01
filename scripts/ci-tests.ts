import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { availableParallelism, getPriority, setPriority } from 'node:os';
import { basename } from 'node:path';
import { run } from 'node:test';
import { spec } from 'node:test/reporters';

let nodeOnly = false;
// Several computers can divide the tests. Each one runs its own part.
let part = 1, parts = 1;
let concurrency = Math.max(2, Math.floor(availableParallelism() / 2));
for (const argument of process.argv.slice(2)) {
  const match = argument.match(/^--concurrency=([1-9]\d*)$/);
  const shard = argument.match(/^--shard=([1-9]\d*)\/([1-9]\d*)$/);
  if (argument === '--node-version') nodeOnly = true;
  else if (match) concurrency = Number(match[1]);
  else if (shard) [part, parts] = [Number(shard[1]), Number(shard[2])];
  else throw new Error('Use --concurrency=count, --shard=part/parts, or --node-version.');
}

if (part > parts || (nodeOnly && parts > 1)) throw new Error('Use a shard from 1 to the number of shards, and no shard with --node-version.');

// These tests start Node.js, npm, or the installed package. The other tests check pages in Chromium, which does not change with Node.js.
const nodeTests = ['browser-setup', 'build-assets', 'cli-errors', 'playwright-integration', 'project-setup', 'source-cli'].map(name => `${name}.test.js`);
// A previous build can leave tests that have no source on the current branch.
const all = readdirSync('test').filter(name => name.endsWith('.test.ts')).map(name => name.replace(/\.ts$/, '.js'));
let files = nodeOnly ? nodeTests : all;
if (!files.length) throw new Error('No test files were selected.');
const missing = files.filter(file => !all.includes(file) || !existsSync(`dist/test/${file}`));
if (missing.length) throw new Error(`Missing compiled tests. Run npm run build. Missing files are ${missing.join(', ')}.`);

const timing: { durationsMs: Record<string, number> } = JSON.parse(readFileSync('scripts/test-timings.json', 'utf8'));
const fallback = Math.max(1, ...Object.values(timing.durationsMs));
const duration = (file: string): number => {
  const value = timing.durationsMs[file];
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fallback;
};
// A slow file that starts last delays the result. The node --test command sorts its files by name, so use the API.
files.sort((a, b) => duration(b) - duration(a) || a.localeCompare(b));

// Each test process loads Playwright and the checker again, so small files share processes. Tests that start Node.js keep their own.
const small = files.filter(file => duration(file) < 8000 && !nodeTests.includes(file));
const groups = Array.from({ length: Math.ceil(small.reduce((total, file) => total + duration(file), 0) / 15_000) }, () => ({ files: [] as string[], duration: 0 }));
for (const file of small) {
  const group = groups.reduce((shortest, candidate) => candidate.duration < shortest.duration ? candidate : shortest);
  group.files.push(file);
  group.duration += duration(file);
}
let entries = files.filter(file => nodeTests.includes(file)).map(file => ({ path: `dist/test/${file}`, files: [file], duration: duration(file) }));
// A long file delays the result, so two processes divide its tests. The first one runs tests 1, 3, 5, and so on.
const halves = new Set<string>();
for (const file of files) {
  if (small.includes(file) || nodeTests.includes(file)) continue;
  const tests = readFileSync(`dist/test/${file}`, 'utf8').match(/^test\(/gm)?.length ?? 0;
  if (duration(file) < 25_000 || tests < 4) {
    groups.push({ files: [file], duration: duration(file) });
    continue;
  }
  for (const half of [0, 1]) {
    // Node.js reports the file that calls test(), so each half has its own file with this call.
    const name = `ci-half-${half + 1}-${file.replace(/\.test\.js$/, '.js')}`;
    halves.add(name);
    writeFileSync(`dist/test/${name}`, `import { createRequire, syncBuiltinESMExports } from 'node:module';
const runner = createRequire(import.meta.url)('node:test'), original = runner.test;
let count = 0;
runner.test = Object.assign((...test) => count++ % 2 === ${half} ? original(...test) : undefined, original);
syncBuiltinESMExports();
await import('./shared-browser.js');
await import('./${file}');
`);
    entries.push({ path: `dist/test/${name}`, files: [file], duration: duration(file) / 2 });
  }
}
for (const [index, group] of groups.entries()) {
  const path = `dist/test/ci-group-${index + 1}.js`;
  // The page tests in a process share one Chromium. The Node.js tests check how Chromium starts, so they do not.
  writeFileSync(path, ['shared-browser.js', ...group.files].map(file => `await import('./${file}');\n`).join(''));
  entries.push({ path, ...group });
}
entries.sort((a, b) => b.duration - a.duration || a.path.localeCompare(b.path));
// Every computer makes the same division, and the slowest processes come first, so the parts take about the same time.
const shards = Array.from({ length: parts }, () => ({ entries: [] as typeof entries, duration: 0 }));
for (const entry of entries) {
  const shard = shards.reduce((shortest, candidate) => candidate.duration < shortest.duration ? candidate : shortest);
  shard.entries.push(entry);
  shard.duration += entry.duration;
}
entries = shards[part - 1].entries;
if (!entries.length) throw new Error('This shard has no tests. Use fewer shards.');
files = [...new Set(entries.flatMap(entry => entry.files))];
mkdirSync('test-results', { recursive: true });
writeFileSync('test-results/ci-tests.json', JSON.stringify({ node: process.version, concurrency, files }, null, 2) + '\n');

// The CPU time of the whole CI container. A computer without this file reports nothing.
const cpuSeconds = (): number | undefined => {
  try { return Number(readFileSync('/sys/fs/cgroup/cpu.stat', 'utf8').match(/^usage_usec (\d+)$/m)?.[1]) / 1e6; } catch { return undefined; }
};
// A local run gives way to other work, such as a CI job on the same computer.
if (!process.env.CI && getPriority() < 10) setPriority(10);
const seen = new Set<string>();
const durations = new Map<string, number>();
const started = performance.now(), cpuBefore = cpuSeconds();
const results = run({ files: entries.map(entry => entry.path), concurrency });
const record = (data: { file?: string; nesting: number; details: { duration_ms: number } }): void => {
  if (!data.file || data.nesting) return;
  const reported = basename(data.file), file = reported.replace(/^ci-half-\d-(.*)\.js$/, '$1.test.js');
  seen.add(reported);
  durations.set(file, (durations.get(file) ?? 0) + data.details.duration_ms);
};
results.on('test:pass', record);
results.on('test:fail', data => { record(data); process.exitCode = 1; });
results.on('end', () => {
  // Use these durations to update scripts/test-timings.json. The slowest files are first.
  const durationsMs = Object.fromEntries([...durations].sort((a, b) => b[1] - a[1]).map(([file, value]) => [file, Math.round(value)]));
  const cpuAfter = cpuSeconds();
  const usage = { seconds: Math.round((performance.now() - started) / 1000), ...(cpuBefore && cpuAfter ? { cpuSeconds: Math.round(cpuAfter - cpuBefore) } : {}) };
  writeFileSync('test-results/ci-tests.json', JSON.stringify({ node: process.version, concurrency, files, ...usage, durationsMs }, null, 2) + '\n');
  console.log(`Test usage: ${JSON.stringify({ ...usage, durationsMs })}`);
  const lost = [...files.filter(file => !durations.has(file)), ...entries.map(entry => basename(entry.path)).filter(name => halves.has(name) && !seen.has(name))];
  if (!lost.length) return;
  console.error(`No test result from ${lost.join(', ')}.`);
  process.exitCode = 1;
});
results.compose(new spec()).pipe(process.stdout);
