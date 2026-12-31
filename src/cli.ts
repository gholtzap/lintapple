import { readFile } from 'node:fs/promises';
import { formatSummary, formatFrameCoverage, formatControlContentCoverage, formatTooltipCoverage } from './report.js';
import { formatCliError } from './cli-error.js';

const usage = `Usage: lintapple <url> [--config path] [--ready selector] [--interactions path] [--json]
       lintapple source [paths or globs] [--config eslint.config.mjs] [--json]
       lintapple init
URL checks load ui-policy.json. Source checks use ESLint configuration.
Use lintapple source --help for source options.
Domains use HTTPS by default. Localhost and loopback addresses use HTTP.
Check the page at each configured viewport. Exit 0: pass, 1: UI findings, 2: execution error.`;
const sourceUsage = `Usage: lintapple source [paths or globs] [--config eslint.config.mjs] [--json]
Run configured shadcn/* rules with the project's ESLint (9.30+ or 10).
Defaults to the current directory. Quote globs. Uses ESLint configuration and ignores.
Warnings and errors exit 1. A check that cannot finish exits 2. No files are changed.
See examples/source for setup. Run lintapple <url> separately for browser checks.`;

// Run a command and return its exit code. Load the browser modules only for a command that uses them, because they start slowly.
export async function runCli(args: readonly string[], output: { log: (text: string) => void; error: (text: string) => void } = console): Promise<number> {
  let url: string | undefined;
  try {
    if (args.includes('--help')) {
      output.log(args[0] === 'source' ? sourceUsage : usage);
      return 0;
    }
    if (args[0] === 'source') {
      const { sourceCommand } = await import('./source.js');
      return await sourceCommand(args.slice(1));
    }
    if (args[0] === 'init') {
      if (args.length !== 1) throw new Error('Use lintapple init without additional arguments.');
      const { initProject } = await import('./project.js');
      await initProject();
      return 0;
    }
    let config: string | undefined, ready: string | undefined, interactionsPath: string | undefined, json = false;
    for (let i = 0; i < args.length; i++) {
      const arg = args[i];
      if (arg === '--json') json = true;
      else if (arg === '--config' || arg === '--ready' || arg === '--interactions') {
        const value = args[++i];
        if (!value || value.startsWith('--')) throw new Error(`Missing value for ${arg}.`);
        if (arg === '--config') config = value;
        else if (arg === '--interactions') interactionsPath = value;
        else ready = value;
      } else if (arg.startsWith('-')) throw new Error(`Unknown option: ${arg}. Use lintapple <url>. Run lintapple --help for options.`);
      else if (url) throw new Error('Provide one URL.');
      else url = arg;
    }
    if (!url) throw new Error(usage);
    // A host followed by a numeric port is not a URL scheme.
    if (!/^[a-z][a-z\d+.-]*:(?!\d+(?:[/?#]|$))/i.test(url)) {
      const parsed = new URL(`https://${url}`);
      const hostname = parsed.hostname.replace(/\.$/, '');
      const local = hostname === 'localhost' || hostname === '[::1]' || /^127\.\d+\.\d+\.\d+$/.test(hostname);
      if (local) parsed.protocol = 'http:';
      if (local || parsed.hostname.includes('.')) url = parsed.href;
    }
    const [{ checkUrl, validatePolicy }, { loadProjectPolicy, parseJson }, { validateInteractions }] = await Promise.all([import('./index.js'), import('./project.js'), import('./interactions.js')]);
    const policy = await loadProjectPolicy(config);
    const interactions = interactionsPath ? validateInteractions(parseJson(await readFile(interactionsPath, 'utf8'), interactionsPath)) : undefined;
    const approved = validatePolicy(policy);
    output.error(`Policy: ${Object.keys(policy).length ? config ?? 'ui-policy.json' : 'package defaults'}. Approved fonts: ${approved.fonts.join(', ')}. Text sizes: ${approved.fontSizes.join(', ')}px. Font-family and font-size findings compare the page with this policy.`);
    const report = await checkUrl(url, policy, { ready, interactions });
    if (json) output.log(JSON.stringify(report, null, 2));
    else {
      const count = report.runs.reduce((sum, run) => sum + run.states.length, 0);
      output.log(`${report.findings.length ? 'Failed' : 'Passed'} across ${count} page checks. ${formatSummary(report.summary)}`);
      output.log(formatFrameCoverage(report.runs.flatMap(run => run.states.map(state => state.frameCoverage))));
      output.log(formatControlContentCoverage(report.runs.flatMap(run => run.states.map(state => state.controlContentCoverage))));
      output.log(formatTooltipCoverage(report.runs.map(run => run.accessibilityCoverage.tooltips)));
      const suppressed = report.runs.reduce((sum, run) => sum + run.suppressed.length, 0);
      if (suppressed) output.log(`\n${suppressed} findings excluded by policy. See the JSON report for reasons.`);
    }
    return report.findings.length ? 1 : 0;
  } catch (error) {
    const message = formatCliError(error, { url, initializing: args[0] === 'init' });
    output.error(`${args[0] === 'source' ? 'Source' : 'UI'} check could not finish: ${message}`);
    return 2;
  }
}
