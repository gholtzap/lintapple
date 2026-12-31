import { after, beforeEach } from 'node:test';
import { appendFileSync } from 'node:fs';
beforeEach(t => { process.env.LT_TEST = 'name' in t ? t.name : '-'; process.env.LT_START = String(Date.now()); });
const tally = (kind: string) => appendFileSync('/tmp/lintapple-tally', `${kind}\t${process.env.LT_TEST ?? '-'}\n`);
import { chromium } from 'playwright';
import type { Browser, BrowserContext, LaunchOptions } from 'playwright';

/**
 * CI imports this before the page tests, so that each test process starts Chromium once instead of once for each test.
 * Each launch still gets its own contexts, and close() closes only those. A launch with other options starts its own browser.
 *
 * Failure cases: a test leaves a page open (close() and the end of the process close it); the shared browser crashes
 * (the next launch starts a new one); the first launch fails (the error goes to that test, and the next launch tries again).
 */
const launch = chromium.launch.bind(chromium);
const shared = new Map<string, Promise<Browser>>();

const start = (options: LaunchOptions, key: string): Promise<Browser> => {
  tally('launch'); const browser = launch(options);
  shared.set(key, browser);
  const forget = () => { if (shared.get(key) === browser) shared.delete(key); };
  browser.then(value => value.on('disconnected', forget), forget);
  return browser;
};

chromium.launch = async (options: LaunchOptions = {}): Promise<Browser> => {
  if (Object.keys(options).some(name => name !== 'channel')) return launch(options);
  const key = options.channel ?? '';
  const browser = await (shared.get(key) ?? start(options, key));
  const own = new Set<BrowserContext>();
  const newContext: Browser['newContext'] = async contextOptions => {
    tally('context'); const context = await browser.newContext(contextOptions);
    own.add(context);
    context.on('close', () => own.delete(context));
    return context;
  };
  const replaced: Partial<Browser> = {
    newContext,
    newPage: async contextOptions => {
      const context = await newContext(contextOptions);
      const page = await context.newPage();
      // The page owns its context, as in Playwright. The caller waits for both to close, so nothing runs after its test.
      const closePage = page.close.bind(page);
      page.close = async closeOptions => {
        await closePage(closeOptions);
        await context.close();
      };
      return page;
    },
    contexts: () => [...own],
    close: async () => { await Promise.all([...own].map(context => context.close())); },
  };
  return new Proxy(browser, {
    get(target, name) {
      const value: unknown = Reflect.get(replaced, name) ?? Reflect.get(target, name);
      return typeof value === 'function' && !(name in replaced) ? value.bind(target) : value;
    },
  });
};

after(async () => {
  const browsers = await Promise.allSettled(shared.values());
  await Promise.all(browsers.map(result => result.status === 'fulfilled' ? result.value.close() : undefined));
});
