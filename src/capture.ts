import type { CDPSession, JSHandle, Page } from 'playwright';
import { createVisibility } from './visibility.js';

export interface Clip { x: number; y: number; width: number; height: number }

export interface TextTools { visibility: ReturnType<typeof createVisibility>; painter: ReturnType<typeof createTextPainter> }

// The end of a session sets the screen of the page to 800 by 600 pixels. Thus each session stays open until its page closes.
const sessions = new WeakMap<Page, Promise<CDPSession | null>>();

// Run a measurement that repaints text and captures page areas as PNG data. Always restore the page and release the tools.
export async function withTextCapture<Result>(page: Page, measure: (tools: JSHandle<TextTools>, take: (clip: Clip, scale?: number) => Promise<string>) => Promise<Result>): Promise<Result> {
  const tools = await page.evaluateHandle<TextTools>(`({ visibility: (${createVisibility.toString()})(), painter: (${createTextPainter.toString()})() })`);
  let session: CDPSession | null | undefined;
  // A capture outside the viewport resizes the page. Editors and maps then draw their content again.
  const view = await page.evaluate(() => ({ right: scrollX || scrollY ? 0 : innerWidth, bottom: innerHeight, density: devicePixelRatio, screenWidth: screen.width, screenHeight: screen.height, type: screen.orientation.type, angle: screen.orientation.angle }));
  // Only a mobile page has a screen that can turn.
  const size = page.viewportSize(), mobile = view.type !== 'landscape-primary' || view.angle !== 0;
  const inView = (clip: Clip) => clip.x + clip.width <= view.right && clip.y + clip.height <= view.bottom;
  try {
    return await measure(tools, async (clip, scale = 1) => {
      // Direct captures skip slow compression. Other browsers use the standard screenshot.
      if (session === undefined) {
        if (!sessions.has(page)) sessions.set(page, page.context().newCDPSession(page).catch(() => null));
        session = await sessions.get(page)!;
        // Without these values, a capture also changes the screen size. Rules for a small screen then stop, and the layout changes.
        if (session && size) await session.send('Emulation.setDeviceMetricsOverride', {
          ...size, deviceScaleFactor: view.density, screenWidth: view.screenWidth, screenHeight: view.screenHeight, mobile,
          ...mobile && { screenOrientation: { type: view.type === 'portrait-primary' ? 'portraitPrimary' : 'landscapePrimary', angle: view.angle } },
        });
      }
      return session
        ? (await session.send('Page.captureScreenshot', { clip: { ...clip, scale: Math.max(1, scale / view.density) }, captureBeyondViewport: !inView(clip), optimizeForSpeed: true })).data
        : (await page.screenshot({ clip, fullPage: true })).toString('base64');
    });
  } finally {
    try { await tools.evaluate(({ painter }) => painter.restore()); }
    finally { await tools.dispose(); }
  }
}

// Runs in the browser. Highlights repaint text without a change to elements, attributes, styles, or layout.
export function createTextPainter() {
  const name = 'lintapple-text';
  const sheets = new Map<Document | ShadowRoot, CSSStyleSheet>();
  let hidden: { sheet: CSSStyleSheet; all: string } | undefined;
  // Decoration that never stops moving gives other colors in each capture, and the browser must draw it again for each one. Hold it at its start.
  // A rate of zero keeps the control of the page over the animation. A call to pause() does not.
  const held: { animation: Animation; time: CSSNumberish; rate: number }[] = [];
  for (const animation of document.getAnimations()) {
    const { effect, currentTime: time, playbackRate: rate } = animation, target = effect instanceof KeyframeEffect ? effect.target : null;
    if (!effect || !target || time === null || rate === 0 || animation.playState !== 'running' || animation.timeline !== document.timeline || effect.getTiming().iterations !== Infinity) continue;
    const pseudo = effect instanceof KeyframeEffect ? effect.pseudoElement : null;
    if (pseudo ? getComputedStyle(target, pseudo).content !== '""' : target.textContent?.trim() || target.shadowRoot || target.matches('input, textarea, select, img, video, canvas, svg, iframe, :has(input, textarea, select, img, video, canvas, svg, iframe)')) continue;
    animation.playbackRate = 0;
    animation.currentTime = Math.max(0, effect.getTiming().delay ?? 0);
    held.push({ animation, time, rate });
  }
  return {
    supported: 'highlights' in CSS,
    // Show the page behind an open dialog without a change to the elements or the layout.
    hide: (selectors: string[]) => {
      const sheet = new CSSStyleSheet(), all = selectors.flatMap(item => [item, `${item} *`, `${item}::backdrop`]).join(', ');
      // An important opacity is stronger than an animation. Do not stop the animation, because it then starts again after the measurement.
      sheet.replaceSync(`${all} { opacity: 0 !important; pointer-events: none !important; transition: none !important; }`);
      hidden = { sheet, all };
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    },
    // A highlight cannot reach the text of a field. A field selector, such as #name::placeholder, repaints it. A highlight also cannot remove the glow of a text.
    paint: async (nodes: Node[], color: string, fields: { root: Node; selector: string; glows?: boolean }[] = []) => {
      const ranges = nodes.map(node => { const range = document.createRange(); range.selectNodeContents(node); return range; });
      const highlight = new Highlight(...ranges);
      highlight.priority = 2147483647;
      CSS.highlights.set(name, highlight);
      for (const root of new Set([document, ...nodes.map(node => node.getRootNode()), ...fields.map(field => field.root)])) {
        // The page can remove text between two captures.
        if (!(root instanceof Document || root instanceof ShadowRoot)) continue;
        const sheet = sheets.get(root) ?? new CSSStyleSheet();
        const paint = `color:${color}!important;-webkit-text-fill-color:${color}!important`;
        // The caret of a field can blink over other text between two captures.
        const page = [root === document ? ':focus,:focus *{caret-color:transparent!important}' : '', ...fields.filter(field => field.root === root).map(field => `${field.selector}{${field.glows ? 'text-shadow:none!important' : paint};transition:none!important}`)].join('');
        sheet.replaceSync(`::highlight(${name}){${paint}}${page}`);
        // Constructed sheets also work under a strict content security policy.
        sheets.set(root, sheet);
        // A component can replace its style sheets between two captures.
        if (!root.adoptedStyleSheets.includes(sheet)) root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet];
      }
      // The first frame can still show the last color of a text in its own layer, such as a marker on a map.
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    },
    // The paint of a field also changes its computed color. Read the color of the page without it.
    clear: () => { for (const sheet of sheets.values()) sheet.replaceSync(''); },
    restore: () => {
      for (const { animation, time, rate } of held.splice(0)) { animation.playbackRate = rate; animation.currentTime = time; }
      CSS.highlights?.delete(name);
      if (hidden) {
        // Show the layers again before their transitions return. They would fade in if both changed together.
        const { sheet, all } = hidden;
        sheet.replaceSync(`${all} { transition: none !important; }`);
        void document.documentElement.offsetWidth;
        document.adoptedStyleSheets = document.adoptedStyleSheets.filter(item => item !== sheet);
      }
      for (const [root, sheet] of sheets) root.adoptedStyleSheets = root.adoptedStyleSheets.filter(item => item !== sheet);
      sheets.clear();
    },
    decode: async (images: string[]) => {
      let width = 0, height = 0;
      const pixels: Uint8ClampedArray[] = [];
      for (const encoded of images) {
        const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(encoded), char => char.charCodeAt(0))], { type: 'image/png' }));
        const canvas = document.createElement('canvas');
        width = canvas.width = bitmap.width; height = canvas.height = bitmap.height;
        const context = canvas.getContext('2d', { willReadFrequently: true })!;
        context.drawImage(bitmap, 0, 0); bitmap.close();
        pixels.push(context.getImageData(0, 0, width, height).data);
      }
      return { width, height, pixels };
    },
  };
}
