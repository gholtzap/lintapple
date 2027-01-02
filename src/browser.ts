import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import type { Frame, Page, Request } from 'playwright';

let installation: Promise<void> | undefined;

// A box can still slide to its place, such as a notification that a script adds after the load. Skip a long or endless movement.
export async function waitForSlides(page: Page | Frame, timeout = 1000) {
  await page.evaluate(async limit => {
    const slides = document.getAnimations().filter(({ playState, playbackRate, timeline, effect, currentTime }) => playState === 'running' && playbackRate === 1 && timeline === document.timeline && effect instanceof KeyframeEffect &&
      effect.getKeyframes().some(frame => ['transform', 'translate', 'left', 'right', 'top', 'bottom', 'marginLeft', 'marginRight', 'marginTop', 'marginBottom'].some(name => name in frame)) && Number(effect.getComputedTiming().endTime) - Number(currentTime) <= limit);
    if (slides.length) await Promise.race([Promise.allSettled(slides.map(slide => slide.finished)), new Promise(resolve => setTimeout(resolve, limit))]);
  }, Math.min(1000, timeout));
}

export async function waitForPageLayout(page: Page | Frame, timeout: number, timeoutMessage: string) {
  try {
    const settled = await page.waitForFunction(async () => {
      await document.fonts.ready;
      await new Promise<number>(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      return true;
    }, undefined, { timeout });
    await settled.dispose();
    await waitForSlides(page, timeout);
  } catch (error) {
    if (!(error instanceof Error) || error.name !== 'TimeoutError') throw error;
    throw new Error(timeoutMessage, { cause: error });
  }
}

// The time between two looks at a page that answers immediately, in milliseconds.
const pause = 25;

// Requests that stay open or that do not change the page.
const lasting = new Set(['websocket', 'eventsource', 'media', 'ping']);

// An application can fetch data and draw after the load event. Wait until the page is quiet, but never wait for a page that keeps changing.
export async function openPage(page: Page, url: string, timeout: number, { quiet = 150, limit = 3000 } = {}) {
  const active = new Set<Request>();
  let lastEnd = 0;
  const start = (request: Request) => { if (!lasting.has(request.resourceType())) active.add(request); };
  const end = (request: Request) => { if (active.delete(request)) lastEnd = performance.now(); };
  page.on('request', start); page.on('requestfinished', end); page.on('requestfailed', end);
  try {
    const response = await page.goto(url, { waitUntil: 'load', timeout });
    const deadline = performance.now() + Math.min(limit, timeout);
    let wait = quiet;
    for (let remaining = deadline - performance.now(); remaining > 0; remaining = deadline - performance.now()) {
      const started = performance.now();
      const settled = await page.evaluate(({ wait, remaining }) => new Promise<void>(resolve => {
        // A box can grow or fade in after the page loads. Skip an animation that repeats or lasts longer than the wait.
        const moving = () => document.getAnimations().filter(animation => animation.playState === 'running' && animation.timeline === document.timeline &&
          Number(animation.effect?.getComputedTiming().endTime) - Number(animation.currentTime) <= remaining);
        // A page without scripts does not change after its animations.
        if (!document.scripts.length && !moving().length) return resolve();
        const finish = () => { observer.disconnect(); clearTimeout(timer); clearTimeout(last); resolve(); };
        // A page that says it is busy still waits for its content. NProgress shows a thin line at the top of the page and removes it at the end.
        const busy = () => [...document.querySelectorAll('[aria-busy="true"], [role="progressbar"]:not([aria-valuenow]), #nprogress > .bar')].some(el => el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && el.getClientRects().length > 0);
        // A page can keep its main content clear until its data arrives. Follow only the boxes that fill at least half of the window.
        const hidden = (node: Element): boolean => [...node.children].some(child => {
          const { left, right, top, bottom } = child.getBoundingClientRect();
          const area = Math.max(0, Math.min(right, innerWidth) - Math.max(left, 0)) * Math.max(0, Math.min(bottom, innerHeight) - Math.max(top, 0));
          if (area < innerWidth * innerHeight / 2) return false;
          const { opacity, position } = getComputedStyle(child);
          return parseFloat(opacity) === 0 ? ['static', 'relative'].includes(position) && !!child.textContent?.trim() : hidden(child);
        });
        const check = () => {
          clearTimeout(timer);
          if (busy() || document.body && hidden(document.body)) { timer = setTimeout(check, wait); return; }
          // An animation can end while a script still changes the page.
          const rest = changed + wait - performance.now();
          if (rest > 0) { timer = setTimeout(check, rest); return; }
          const animations = moving();
          // A busy computer draws slowly. Movement by a script has ended only if some frames show no change.
          if (!animations.length) {
            const seen = changed;
            let frames = 3;
            const frame = () => {
              if (changed !== seen) return;
              if (frames-- > 0) requestAnimationFrame(frame); else finish();
            };
            frame();
          }
          else void Promise.allSettled(animations.map(animation => animation.finished)).then(() => { clearTimeout(timer); timer = setTimeout(check); });
        };
        let changed = -Infinity;
        let timer = setTimeout(check, wait);
        const last = setTimeout(finish, remaining);
        const observer = new MutationObserver(() => { changed = performance.now(); clearTimeout(timer); timer = setTimeout(check, wait); });
        // A script can also move an element or draw a chart step by step with these attributes. A tooltip library can take the title, and thus the name, from one link after another.
        observer.observe(document, { childList: true, subtree: true, attributeFilter: ['title', 'aria-label', 'style', 'd', 'points', 'transform', 'x', 'y', 'cx', 'cy', 'r', 'x1', 'x2', 'y1', 'y2'] });
      }), { wait, remaining }).then(() => true, () => false);
      // The content of a response can start another request or draw, so wait only for the rest of the quiet time after it.
      const rest = quiet - (performance.now() - lastEnd);
      if (settled && !active.size && rest <= 0) break;
      wait = active.size || !settled ? quiet : rest;
      // A page without scripts answers immediately. Wait here, because repeated calls keep the processor busy.
      if (performance.now() - started < pause) await new Promise(resolve => setTimeout(resolve, active.size || !settled ? pause : Math.max(rest, 1)));
    }
    return response;
  } finally { page.off('request', start); page.off('requestfinished', end); page.off('requestfailed', end); }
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
