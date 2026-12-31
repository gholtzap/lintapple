import { execFile } from 'node:child_process';
import { runCli } from '../src/cli.js';
import type { CliResult } from './types.js';

/**
 * Runs a lintapple page command and returns its exit code and output.
 * It runs in this process, so it does not start Node.js and Chromium again. LINTAPPLE_CLI selects the command file of a package, which needs a new process.
 * Tests of the process itself (its exit, output streams, and signals) start dist/bin/lintapple.js: browser-setup, check, cli-errors, product-rules, project-setup, and source-cli.
 */
export async function lintapple(...args: string[]): Promise<CliResult> {
  const file = process.env.LINTAPPLE_CLI;
  if (file) return new Promise(resolve => {
    const child = execFile(process.execPath, [file, ...args], { maxBuffer: Infinity }, (_, stdout, stderr) => resolve({ code: child.exitCode, stdout, stderr }));
  });
  let stdout = '', stderr = '';
  const code = await runCli(args, { log: text => { stdout += `${text}\n`; }, error: text => { stderr += `${text}\n`; } });
  return { code, stdout, stderr };
}
