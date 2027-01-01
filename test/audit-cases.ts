import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { after } from 'node:test';
import { pathToFileURL } from 'node:url';
import { chromium, type Browser, type Page } from 'playwright';
import { checkPage, checkUrl, defaultPolicy } from '../src/index.js';
import type { PageReport, Policy, RuleId, Status } from '../src/types.js';

export const html = (css: string, body: string) => `<!doctype html><html lang="en"><title>Rule regression</title><style>html{background:white;color:#111;font:16px/24px system-ui}body{margin:24px}p{margin:0}button,input,textarea,select{font:inherit;color:#111;background:white}${css}</style><body>${body}</body></html>`;

const usesColorScheme = /color-scheme|light-dark\(/i;
// Mark a script with data-static when it only builds content and its names are inside a block, so that nothing stays after the next content.
// Mark a control with data-static when its handler only changes the content.
const staticTags = /<[a-z]+ data-static\b[^>]*>/gi;
const keepsState = /<(?:script|iframe|object|embed)\b|http-equiv|\bon[a-z]+\s*=/i;
const activePages = new WeakSet<Page>();

// Show the next case in the same page, which keeps the compiled accessibility engine.
// New content replaces a static document. A navigation also removes scripts, timers, and security policies.
export async function showCase(page: Page, html: string) {
  if (activePages.has(page)) await page.goto('about:blank');
  if (keepsState.test(html.replace(staticTags, ''))) activePages.add(page);
  else activePages.delete(page);
  await page.setContent(html);
}

// The first check of a new page loads the accessibility engine, which costs about five times as much as a later check.
// So the tests of a process share one page for each size and color scheme. showCase replaces its content and state.
let browser: Promise<Browser> | undefined;
const pages = new Map<string, Promise<Page>>();
function casePage(width: number, colorScheme: 'light' | 'dark'): Promise<Page> {
  const key = `${width} ${colorScheme}`;
  browser ??= chromium.launch();
  const page = pages.get(key) ?? browser.then(value => value.newPage({ viewport: { width, height: 900 }, colorScheme }));
  pages.set(key, page);
  return page;
}
async function closePages(): Promise<void> {
  const open = browser;
  browser = undefined;
  pages.clear();
  await (await open)?.close();
}
after(closePages);

// Wait for all the work, also after a failure, so that nothing still uses a page when the next test starts.
async function together<T>(work: Promise<T>[]): Promise<T[]> {
  const results = await Promise.allSettled(work);
  return results.map(result => {
    if (result.status === 'rejected') throw result.reason;
    return result.value;
  });
}

// Check a page that does not load anything at the two default sizes. This costs much less than a URL check, which opens a new page for each size.
export async function checkSizes(html: string, policy: Partial<Policy> = {}): Promise<PageReport[]> {
  // The sizes use different pages, so they do not wait for each other.
  return together(defaultPolicy.viewports.map(async ({ width }) => {
    const page = await casePage(width, 'light');
    await showCase(page, html);
    return checkPage(page, policy);
  }));
}

// Scan the same content from a file, and compare the findings with those from checkSizes.
export async function assertUrlScan(path: string, runs: PageReport[], policy: Partial<Policy> = {}) {
  const url = pathToFileURL(path).href;
  const report = await checkUrl(url, policy);
  assert.deepEqual(report.runs.map(run => run.states[0].findings), runs.map(run => run.findings.map(finding => ({ ...finding, documentUrl: url }))), path);
}

export async function auditCases(id: string, rule: RuleId, cases: { name: string; html: string; expected: Status[]; policy?: Partial<Policy> }[]) {
  const reports: { name: string; width: number; colorScheme: string; report: PageReport }[] = [];
  await mkdir('test-results', { recursive: true });
  try {
    // Each size and color scheme has its own page, so the groups do not wait for each other.
    await together([390, 1440].flatMap(width => (['light', 'dark'] as const).map(async colorScheme => {
      // A page that does not refer to a color scheme renders the same in both.
      const selected = colorScheme === 'light' ? cases : cases.filter(entry => usesColorScheme.test(entry.html));
      if (!selected.length) return;
      const page = await casePage(width, colorScheme);
      for (const entry of selected) {
        await showCase(page, entry.html);
        const report = await checkPage(page, entry.policy);
        reports.push({ name: entry.name, width, colorScheme, report });
        assert.deepEqual(report.findings.filter(f => f.rule === rule).map(f => f.status ?? 'failed'), entry.expected, `${id}: ${entry.name}, ${width}px, ${colorScheme}: ${JSON.stringify(report.findings)}`);
      }
    })));
  } catch (error) {
    // A failed check can leave a page in an unknown state. The next test starts with new pages.
    await closePages();
    throw error;
  } finally {
    await writeFile(`test-results/${id}.json`, JSON.stringify(reports, null, 2));
  }
}

// Test fonts with known digit widths on every platform.
// "Proportional Digits" has proportional digits and a tnum feature. "Untabular Digits" has no tnum feature. "Fixed Digits" has equal digits by default.
const font = (family: string, data: string) => `@font-face{font-family:"${family}";src:url(data:font/woff2;base64,${data}) format("woff2")}`;
export const digitFonts = [
  font('Proportional Digits', 'd09GMgABAAAAAAIUAAsAAAAABlgAAAHHAAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAHEgGYABMCoR4gj4BNgIkA04LMgAEIAV1B4E2GyQEAC4G7Ib6BiHYxEGIx41z6XritgxBVcv17O1/JofyKSuUwThQAitRDsqjuP9T7326RCgUCmAwL7SmjdV9SdcAKoUKFC5QqFTBcPljeeh3/rtiDHseQUJppgluIxsXaf0PEI7T/zj1Yvkv2bZAAhgK2EbanTp9gq+hUirI2FqvYLVX0FrNXbVtLVHGtIeS8/MwArmpBTXdCAA5ABfGJh03gOgNPqfUiuXsK10FhKzpJeKcX+i2E8xdi3SH5vAGgDYnu4EA2jXR/e4Ccilj5hZWrldidvMO93k9BVb7fqUN6IE74AEAcAAC0ujqnSKqGF+UWKigtnJtcxruTj+CSi9wfNHjAxkDJjyA+LnJnwZAQJjs95DW1D8N4Qt8duW/3LaDDTaCwAAIZ7y1LTu7TE5lphY/O3+jnIkSCsuVlOlJWNHWaaJ13cpd5T8i0OcEwMgxdyIAUkX2vkRVoJohY5141FRtOx1e/+R25D99/TVgWCAHuU5nrSZ5IkcbntrM0Vpuh+kL+iCoaWhp6+jq6RsYGhkHU5ArUqxEqTLlKrL/UJMNdbGlOjAO57YmIk1qVQGCMkkgiolzzf3ikgJuRil+ZtWkBQEAAA=='),
  font('Untabular Digits', 'd09GMgABAAAAAAHsAAoAAAAABgAAAAGjAAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAABmAATAqEeII+ATYCJANOCzIABCAFeAeBNhvfAwCeBXbDdYMSbQeh2RBOH9wWIShyub0kXwutjG9doQxC4lAGK1EOxqO4OvPmKPkpHgqFwsFgfoq9zyb9HqBSqED1gpRKHX84XD4sge1+W5hRwml3IYecalz/A4Tj9D9uNVn/1a0FklBgN9J1gQQWeFkTYR5HgRx78voKXrTgq9sEVSwisDS/YH19IzYLvXic5hS6rYK5a8l/mCZvADBXMIYFbSW737mAWMgw5hZWrl9idvMK9/XxLrDa9y9tQA/cIZ4QAA6AgNS/uSbxMuOTjIUMxWBuPLW7O10qXUHwwoQnFNww4wwKPyvJwwAICI91l0JRf1TZL/AZ/d9v02A2fgDLABDueLE5dnYZ3MpcET+a/ypnoITKEiUVuhBVGHmaqavt2iH/E4E+RwAMOXJOBEAKVG8FCpZahEx1466RO8wa1q92BE/JF11XIVMNrMVGo05O3lfxWeHntNJmwhLmntAHVqHSaHV09fQNDI2MA8vKyZOvQKEixUqir0x7a9j01AB5oK13Q8WARGQljR6xhOjCBLX6qt5HWBlTBH3x0KEG'),
  font('Fixed Digits', 'd09GMgABAAAAAAG4AAoAAAAABfAAAAFvAAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAABmAATAqEfII+ATYCJAM6CzIABCAFeAeBNhvLAwCeBTkZz+pBTIkSEa2d9rB79bOgyOX2knxrtC5rVyiDRhiEMSgH41FYcztM05IM+bMhmgxFBj5yMG9DfzgePm9vf0s8GnACnae4CzKaycDLuvtJXW09dbO5tQdJAwlwIq0BFFjW+aRUogSK8wQXBZ5FnrmLzWwSJdpvOT93xMa0DBvHrELfZ8HEre55YBi8AQA7oY1mQaOQrneuIBYyjImltVsme2p7RK48S4SVjre0BW3wAF4AgAMgIHFvrky8TPnE/Iyo9nNMIj7/ftNmAAJCfFtnsX3J2i/gY+nflhlMjwmWASDEeLK5YPbRozLwyo/5W0Pv8fkRgQ5HAAzTOWdSSwHKghPKdlqEjLRq08gdType6OAWRd9xfQ3sSELWNIVbPdHgLgd364rsNeEdOsAqVOoamlraOrp6+gYlZOXkyVegUJFiJdG3pa1Qf1KVTzX+WiyAEGg+I0VYfCSBPV/wcQS4GFIAc2EHogA='),
].join('');
