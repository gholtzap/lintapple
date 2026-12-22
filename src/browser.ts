import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import type { Frame, Page } from 'playwright';

let installation: Promise<void> | undefined;

export async function waitForPageLayout(page: Page | Frame, timeout: number, timeoutMessage: string) {
  try {
    const settled = await page.waitForFunction(async () => {
      await document.fonts.ready;
      await new Promise<number>(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      return true;
    }, undefined, { timeout });
    await settled.dispose();
  } catch (error) {
    if (!(error instanceof Error) || error.name !== 'TimeoutError') throw error;
    throw new Error(timeoutMessage, { cause: error });
  }
}

export async function launchBrowser() {
  try { return await chromium.launch(); }
  catch (error) {
    if (!(error instanceof Error) || !error.message.includes("Executable doesn't exist at")) throw error;
  }
  if (!installation) {
    console.error('Downloading Chromium.');
    installation = new Promise<void>((resolve, reject: (reason?: unknown) => void) => {
      const cli = fileURLToPath(new URL('cli.js', import.meta.resolve('playwright/package.json')));
      const child = spawn(process.execPath, [cli, 'install', 'chromium', '--only-shell'], { stdio: ['ignore', 2, 'pipe'] });
      let stderr = '', noSpace = false;
      child.stderr!.on('data', (chunk: Buffer) => {
        stderr = (stderr + chunk).slice(-8192);
        noSpace ||= stderr.includes('ENOSPC');
      });
      child.on('error', reject);
      child.on('close', (code, signal) => {
        if (!noSpace && stderr) process.stderr.write(stderr);
        if (code === 0) return resolve();
        const error: NodeJS.ErrnoException = new Error(`Chromium setup failed (${signal || code}). See the download error above, then run lintapple again.`);
        if (noSpace) error.code = 'ENOSPC';
        reject(error);
      });
    }).finally(() => { installation = undefined; });
  }
  await installation;
  return chromium.launch();
}
