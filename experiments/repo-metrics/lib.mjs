import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { join, normalize, extname, resolve } from 'node:path';
import { chromium } from 'playwright';
// A default would measure the wrong build without a warning.
function need(name) { throw new Error(`Set ${name} first.`); }
export const repo = process.env.REPO ?? need('REPO');
export const config = JSON.parse(readFileSync(new URL(`./repos/${repo}.json`, import.meta.url)));
export const site = join(new URL('.', import.meta.url).pathname, 'sites', config.site);
export const label = process.env.LABEL ?? need('LABEL');
const base = new URL(`./out/${repo}/`, import.meta.url).pathname;
export const out = `${base}${label}/`;
mkdirSync(out, { recursive: true });
const checkout = resolve(process.env.DIST ?? need('DIST'));
export const lintapple = await import(`${checkout}/dist/src/index.js`);
const cache = base + 'external/';
mkdirSync(cache, { recursive: true });
export const routes = config.routes;
export const viewports = [{ width: 390, height: 844 }, { width: 1440, height: 900 }];
export const schemes = config.schemes ?? ['light'];
const types = { '.html': 'text/html', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.xml': 'application/xml', '.json': 'application/json', '.css': 'text/css', '.mjs': 'text/javascript', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.wasm': 'application/wasm' };
export const served = new Set();
export async function serve() {
  const server = createServer(async (q, s) => {
    let p = normalize(decodeURIComponent(new URL(q.url, 'http://x').pathname));
    if (config.base && p.startsWith(config.base)) p = p.slice(config.base.length) || '/';
    if (p.endsWith('/')) p += 'index.html';
    let f = join(site, p);
    if (!(await stat(f).catch(() => null))?.isFile()) f = existsSync(f + '.html') ? f + '.html' : existsSync(join(f, 'index.html')) ? join(f, 'index.html') : config.fallback ? join(site, config.fallback) : f;
    // A page can load its own files by the full address of the site. The browser must see them as local.
    try { let b = await readFile(f); if (config.home && f.endsWith('.html')) b = b.toString().replaceAll(config.home, ''); served.add(f); s.setHeader('content-type', ((t = types[extname(f)] ?? 'application/octet-stream') => /^text\/|javascript|json/.test(t) && !/charset/.test(t) ? t + '; charset=utf-8' : t)() /* GitHub Pages sends this encoding. */); s.end(b); }
    catch { s.statusCode = 404; s.end('missing'); }
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  return { origin: `http://127.0.0.1:${server.address().port}`, close: () => server.close() };
}
const trackers = /(^|\.)(hm\.baidu\.com|google-analytics\.com|analytics\.google\.com|doubleclick\.net|googletagmanager\.com|cnzz\.com|mmstat\.com|clarity\.ms|hotjar\.com|plausible\.io|umami\.is|matomo\.cloud)$/;
// Replay the first response from every other host, so each run sees the same page.
export async function freeze(context) {
  // A page that shows random values must show the same values in each run.
  await context.addInitScript(() => { let seed = 7; Math.random = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff; });
  // Live data changes between runs. The page sees an open connection that sends nothing.
  await context.routeWebSocket(/.*/, () => {});
  // A page that shows the time must start at the same time in each run.
  await context.addInitScript(() => { const real = Date, offset = real.UTC(2026, 11, 31, 9) - real.now(); globalThis.Date = class extends real { constructor(...args) { if (args.length) super(...args); else super(real.now() + offset); } static now() { return real.now() + offset; } }; });
  await context.route(u => u.hostname !== '127.0.0.1' && u.protocol.startsWith('http'), async route => {
    const key = cache + createHash('sha1').update(route.request().url()).digest('hex');
    if (existsSync(key + '.json')) {
      const m = JSON.parse(readFileSync(key + '.json', 'utf8'));
      if (m.failed) return route.abort();
      // Some servers repeat the address of the visitor. The recorded address is from another run.
      const headers = { ...m.headers }, allowed = headers['access-control-allow-origin'], origin = route.request().headers().origin;
      if (allowed && allowed !== '*' && origin) headers['access-control-allow-origin'] = origin;
      return route.fulfill({ status: m.status, headers, body: readFileSync(key) });
    }
    // A tracking request has a new random URL on each visit, so a replay never finds it. Do not send it.
    if (trackers.test(new URL(route.request().url()).hostname) && route.request().resourceType() !== 'script') return route.abort();
    try {
      const r = await route.fetch(); const body = await r.body(); const headers = { ...r.headers() };
      delete headers['content-encoding']; delete headers['content-length'];
      writeFileSync(key, body); writeFileSync(key + '.json', JSON.stringify({ url: route.request().url(), status: r.status(), headers }));
      await route.fulfill({ status: r.status(), headers, body });
    } catch (e) { /* The browser closed during the request. The next visit can record it. */ if (/disposed|has been closed/.test(String(e))) return; writeFileSync(key + '.json', JSON.stringify({ url: route.request().url(), failed: String(e).slice(0, 200) })); await route.abort().catch(() => {}); }
  });
}
// checkUrl starts its own browser. Freeze its contexts without changing the checker.
// The checkout under test can have its own copy of Playwright.
export function freezeLaunches() {
  const { chromium } = createRequire(checkout + '/package.json')('playwright');
  const launch = chromium.launch.bind(chromium);
  chromium.launch = async o => { const b = await launch(o); const n = b.newContext.bind(b); b.newContext = async c => { const x = await n(c); await freeze(x); return x; }; return b; };
}
export async function pool(items, size, fn) { const q = [...items.entries()]; const r = []; await Promise.all(Array.from({ length: size }, async () => { for (let e; (e = q.shift());) r[e[0]] = await fn(e[1], e[0]); })); return r; }
