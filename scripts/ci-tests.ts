import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';

const argument = process.argv[2];
const nodeOnly = argument === '--node-version';
const match = argument?.match(/^--shard=(\d+)\/(\d+)$/);
if (process.argv.length > 3 || (argument && !match && !nodeOnly)) throw new Error('Use --shard=index/count or --node-version.');
const index = match ? Number(match[1]) : 1;
const count = match ? Number(match[2]) : 1;
// These tests start Node.js, npm, or the installed package. The other tests check pages in Chromium, which does not change with Node.js.
const nodeTests = ['browser-setup', 'build-assets', 'cli-errors', 'playwright-integration', 'project-setup', 'source-cli'].map(name => `${name}.test.js`);
// A previous build can leave tests that have no source on the current branch.
const all = readdirSync('test').filter(name => name.endsWith('.test.ts'))
  .map(name => name.replace(/\.ts$/, '.js')).sort();
if (nodeOnly && nodeTests.some(file => !all.includes(file))) throw new Error('A Node.js version test is missing.');
const files = nodeOnly ? nodeTests : all;
const missing = files.filter(file => !existsSync(`dist/test/${file}`));
if (missing.length) throw new Error(`Missing compiled tests. Run npm run build. Missing files are ${missing.join(', ')}.`);
if (!Number.isInteger(index) || index < 1 || count < 1 || index > count || count > files.length) throw new Error('Shard index and count must select a nonempty test group.');
const timing: { durationsMs: Record<string, number> } = JSON.parse(readFileSync('scripts/test-timings.json', 'utf8'));
const fallback = Math.max(1, ...Object.values(timing.durationsMs));
const duration = (file: string): number => {
  const value = timing.durationsMs[file];
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fallback;
};
const shards = Array.from({ length: count }, () => ({ files: [] as string[], durationMs: 0 }));
for (const file of files.sort((a, b) => duration(b) - duration(a) || a.localeCompare(b))) {
  const shard = shards.reduce((best, candidate) => candidate.durationMs < best.durationMs ? candidate : best);
  shard.files.push(file);
  shard.durationMs += duration(file);
}
const selected = shards[index - 1];
if (!selected?.files.length) throw new Error('No test files were selected.');
mkdirSync('test-results', { recursive: true });
writeFileSync(`test-results/ci-tests-${index}.json`, JSON.stringify({ index, count, ...selected }, null, 2) + '\n');
const result = spawnSync(process.execPath, ['--test', '--test-concurrency=2', ...selected.files.map(file => `dist/test/${file}`)], { stdio: 'inherit' });
process.exitCode = result.status ?? 1;
