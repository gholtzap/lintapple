import type { CDPSession, JSHandle, Page } from 'playwright';
import { createVisibility } from './visibility.js';

export interface Clip { x: number; y: number; width: number; height: number }

export interface TextTools { visibility: ReturnType<typeof createVisibility>; painter: ReturnType<typeof createTextPainter> }

// Run a measurement that repaints text and captures page areas as PNG data. Always restore the page and release the browser handles.
export async function withTextCapture<Result>(page: Page, measure: (tools: JSHandle<TextTools>, take: (clip: Clip, scale?: number) => Promise<string>) => Promise<Result>): Promise<Result> {
  const tools = await page.evaluateHandle<TextTools>(`({ visibility: (${createVisibility.toString()})(), painter: (${createTextPainter.toString()})() })`);
  let session: CDPSession | null | undefined;
  try {
    return await measure(tools, async (clip, scale = 1) => {
      // Direct captures skip slow compression. Other browsers use the standard screenshot.
      if (session === undefined) session = await page.context().newCDPSession(page).catch(() => null);
      return session
        ? (await session.send('Page.captureScreenshot', { clip: { ...clip, scale }, captureBeyondViewport: true, optimizeForSpeed: true })).data
        : (await page.screenshot({ clip, fullPage: true })).toString('base64');
    });
  } finally {
    try { await tools.evaluate(({ painter }) => painter.restore()); }
    finally { await session?.detach(); await tools.dispose(); }
  }
}

// Runs in the browser. Highlights repaint text without a change to elements, attributes, styles, or layout.
export function createTextPainter() {
  const name = 'lintapple-text';
  const sheets = new Map<Document | ShadowRoot, CSSStyleSheet>();
  return {
    supported: 'highlights' in CSS,
    paint: async (nodes: Node[], color: string) => {
      const ranges = nodes.map(node => { const range = document.createRange(); range.selectNodeContents(node); return range; });
      const highlight = new Highlight(...ranges);
      highlight.priority = 2147483647;
      CSS.highlights.set(name, highlight);
      for (const root of new Set(nodes.map(node => node.getRootNode()))) {
        // The page can remove text between two captures.
        if (!(root instanceof Document || root instanceof ShadowRoot)) continue;
        const sheet = sheets.get(root) ?? new CSSStyleSheet();
        sheet.replaceSync(`::highlight(${name}){color:${color}!important;-webkit-text-fill-color:${color}!important}`);
        // Constructed sheets also work under a strict content security policy.
        if (!sheets.has(root)) { sheets.set(root, sheet); root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet]; }
      }
      await new Promise(resolve => requestAnimationFrame(resolve));
    },
    restore: () => {
      CSS.highlights?.delete(name);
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
