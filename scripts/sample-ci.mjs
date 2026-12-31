// Temporary: sample CPU use by process type while the tests run.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
const read = p => { try { return readFileSync(p, 'utf8'); } catch { return ''; } };
const seen = new Map(), rows = [], t0 = Date.now();
let last = 0;
const sample = () => {
  let count = 0, rss = 0;
  for (const pid of readdirSync('/proc')) {
    if (!/^\d+$/.test(pid)) continue;
    const s = read(`/proc/${pid}/stat`); if (!s) continue;
    const f = s.slice(s.lastIndexOf(')') + 2).split(' ');
    const key = pid + ':' + f[19];
    const cmd = seen.get(key)?.cmd ?? read(`/proc/${pid}/cmdline`).replaceAll('\0', ' ');
    const kind = /--type=(\S+)/.exec(cmd)?.[1] ?? (/headless.shell/.test(cmd) ? 'browser' : /bin\/lintapple/.test(cmd) ? 'cli-node' : /ci-group|\.test\.js/.test(cmd) ? 'test-node' : cmd.slice(0, 30));
    seen.set(key, { cmd, kind, u: +f[11], s: +f[12] }); count++;
  }
  const cpu = Number(/usage_usec (\d+)/.exec(read('/sys/fs/cgroup/cpu.stat'))?.[1] ?? 0) / 1e6;
  rows.push([Math.round((Date.now() - t0) / 1000), +(cpu - last).toFixed(1), count, Math.round(Number(read('/sys/fs/cgroup/memory.current')) / 1e6)]);
  last = cpu;
};
const done = () => {
  sample();
  const kinds = {};
  for (const v of seen.values()) { const k = kinds[v.kind] ??= { n: 0, user: 0, sys: 0 }; k.n++; k.user += v.u / 100; k.sys += v.s / 100; }
  console.log('SAMPLE kinds', JSON.stringify(kinds));
  console.log('SAMPLE cgroup', read('/sys/fs/cgroup/cpu.stat').replaceAll('\n', ' '), 'peak', read('/sys/fs/cgroup/memory.peak'), read('/sys/fs/cgroup/memory.events').replaceAll('\n', ' '));
  console.log('SAMPLE pressure', read('/proc/pressure/cpu').replaceAll('\n', ' '), read('/proc/pressure/memory').replaceAll('\n', ' '), 'load', read('/proc/loadavg'));
  console.log('SAMPLE rows [s, cpu seconds in 2 s, processes, MB]', JSON.stringify(rows));
  process.exit(0);
};
process.on('SIGTERM', done);
sample(); setInterval(sample, 2000);
