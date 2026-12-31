import { readdirSync as list, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { availableParallelism, setPriority } from 'node:os';
import { basename } from 'node:path';
import { run } from 'node:test';
import { spec } from 'node:test/reporters';

let nodeOnly = false;
let concurrency = Math.max(2, Math.floor(availableParallelism() / 2));
for (const argument of process.argv.slice(2)) {
  const match = argument.match(/^--concurrency=([1-9]\d*)$/);
  if (argument === '--node-version') nodeOnly = true;
  else if (match) concurrency = Number(match[1]);
  else throw new Error('Use --concurrency=count or --node-version.');
}

// These tests start Node.js, npm, or the installed package. The other tests check pages in Chromium, which does not change with Node.js.
const nodeTests = ['browser-setup', 'build-assets', 'cli-errors', 'playwright-integration', 'project-setup', 'source-cli'].map(name => `${name}.test.js`);
// A previous build can leave tests that have no source on the current branch.
const all = readdirSync('test').filter(name => name.endsWith('.test.ts')).map(name => name.replace(/\.ts$/, '.js'));
const files = nodeOnly ? nodeTests : all;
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
const entries = files.filter(file => nodeTests.includes(file)).map(file => ({ path: `dist/test/${file}`, duration: duration(file) }));
for (const file of files) if (!small.includes(file) && !nodeTests.includes(file)) groups.push({ files: [file], duration: duration(file) });
for (const [index, group] of groups.entries()) {
  const path = `dist/test/ci-group-${index + 1}.js`;
  // The page tests in a process share one Chromium. The Node.js tests check how Chromium starts, so they do not.
  writeFileSync(path, ['shared-browser.js', ...group.files].map(file => `await import('./${file}');\n`).join(''));
  entries.push({ path, duration: group.duration });
}
entries.sort((a, b) => b.duration - a.duration);
mkdirSync('test-results', { recursive: true });
writeFileSync('test-results/ci-tests.json', JSON.stringify({ node: process.version, concurrency, files }, null, 2) + '\n');

// The CPU time of the whole CI container. A computer without this file reports nothing.
const cpuSeconds = (): number | undefined => {
  try { return Number(readFileSync('/sys/fs/cgroup/cpu.stat', 'utf8').match(/^usage_usec (\d+)$/m)?.[1]) / 1e6; } catch { return undefined; }
};
// A local run gives way to other work, such as a CI job on the same computer.
if (!process.env.CI) setPriority(10);
const durations = new Map<string, number>();
const started = performance.now(), cpuBefore = cpuSeconds();
const results = run({ files: entries.map(entry => entry.path), concurrency });
const record = (data: { file?: string; nesting: number; details: { duration_ms: number } }): void => {
  if (!data.file || data.nesting) return;
  const file = basename(data.file);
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
  const lost = files.filter(file => !durations.has(file));
  if (!lost.length) return;
  console.error(`No test result from ${lost.join(', ')}.`);
  process.exitCode = 1;
});
results.compose(new spec()).pipe(process.stdout);

// EXPERIMENT: CPU by test process and process type.
const seen = new Map<string, { ppid: string; kind: string; label: string; cpu: number }>();
const look = () => {
  for (const pid of list('/proc').filter(name => /^\d+$/.test(name))) try {
    const stat = readFileSync(`/proc/${pid}/stat`, 'utf8'), rest = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
    const cpu = (Number(rest[11]) + Number(rest[12])) / 100, key = `${pid}:${rest[19]}`, old = seen.get(key);
    if (old) { old.cpu = Math.max(old.cpu, cpu); if (old.kind !== 'node') continue; }
    const command = readFileSync(`/proc/${pid}/cmdline`, 'utf8').replaceAll('\0', ' ');
    const label = command.match(/dist\/test\/([\w-]+)/)?.[1] ?? '';
    const kind = command.match(/--type=([\w-]+)/)?.[1] ?? (command.includes('headless') ? 'browser' : 'node');
    seen.set(key, { ppid: rest[1], kind, label, cpu });
  } catch { /* The process ended. */ }
};
const timer = setInterval(look, 200);
results.on('end', () => {
  clearInterval(timer);
  const byPid = new Map([...seen].map(([key, value]) => [key.split(':')[0], value]));
  const owner = (value: { ppid: string; label: string }): string => { let item: { ppid: string; label: string } | undefined = value; for (let i = 0; item && i < 12; i++) { if (item.label) return item.label; item = byPid.get(item.ppid); } return 'other'; };
  const totals: Record<string, Record<string, number>> = {};
  for (const value of seen.values()) { const row = totals[owner(value)] ??= {}; row[value.kind] = (row[value.kind] ?? 0) + value.cpu; row.count = (row.count ?? 0) + 1; }
  for (const [name, row] of Object.entries(totals)) console.log(`CPU ${name} ${JSON.stringify(row)}`);
  for (const [index, group] of groups.entries()) console.log(`GROUP ci-group-${index + 1} ${group.files.join(' ')}`);
});
