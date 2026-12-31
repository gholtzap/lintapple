// Totals over all sites for two labels. Usage: sum.mjs before after
import { readdirSync, readFileSync, existsSync } from 'node:fs';
for (const label of process.argv.slice(2)) {
  let views = 0, errors = 0, failed = 0, open = 0, openText = 0, repeats = 0; const ms = [], sites = new Set(), withOpen = new Set();
  for (const repo of readdirSync('out')) { const file = `out/${repo}/${label}/run1.json`; if (!existsSync(file)) continue; sites.add(repo);
    for (const view of JSON.parse(readFileSync(file))) { views++; if (view.error) { errors++; continue; } ms.push(view.ms / 1000); const seen = new Set();
      for (const f of view.findings) { const key = [f.rule, f.selector, f.sourceRule].join(); if (seen.has(key)) repeats++; seen.add(key); if (f.status === 'unresolved') { open++; withOpen.add(repo); if (f.rule === 'text-contrast') openText++; } else failed++; } } }
  ms.sort((a, b) => a - b); const at = share => ms[Math.floor((ms.length - 1) * share)].toFixed(2);
  console.log(label, { sites: sites.size, views, errors, failed, unresolved: open, unresolvedText: openText, sitesWithUnresolved: withOpen.size, exactRepeats: repeats, p50: at(.5), p95: at(.95) });
}
