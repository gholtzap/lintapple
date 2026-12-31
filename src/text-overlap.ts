import type { Frame, JSHandle, Page } from 'playwright';
import { withTextCapture, type Clip, type TextTools } from './capture.js';
import type { TextOverlap } from './types.js';

// Slow pages stop after this time instead of exceeding the page-check timeout.
const timeLimit = 3000, maximumPairs = 60;

// Find text painted on other text. Geometry selects the pairs, and pixels prove that both texts are visible in the same place.
export async function findTextOverlaps(page: Page | Frame): Promise<TextOverlap[]> {
  // Frames have no screenshot API.
  return 'screenshot' in page ? withTextCapture(page, (tools, take) => findPairs(page, tools, take)) : [];
}

async function findPairs(page: Page, tools: JSHandle<TextTools>, capture: (clip: Clip) => Promise<string>): Promise<TextOverlap[]> {
  const pairs = await tools.evaluateHandle(({ visibility, painter }, maximumPairs) => {
    const { descendants, visible, visuallyHidden, copies, openModals, parent, closest } = visibility;
    type Box = { left: number; top: number; right: number; bottom: number };
    type Run = { node: Text; el: HTMLElement; block: Element; modal: Element | null; line: Box; clip: Box };
    const context = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    const pairs: { a: Run; b: Run; clip: { x: number; y: number; width: number; height: number } }[] = [];
    if (!painter.supported || !context || !document.body) return pairs;
    const intersect = (a: Box, b: Box): Box => ({ left: Math.max(a.left, b.left), top: Math.max(a.top, b.top), right: Math.min(a.right, b.right), bottom: Math.min(a.bottom, b.bottom) });
    const area = (box: Box) => box.right - box.left >= 1 && box.bottom - box.top >= 1;
    // Return the area that can show the text, or null for faint, rotated, and hidden text.
    const paintArea = (el: Element): Box | null => {
      let opacity = 1, clip: Box = { left: -Infinity, top: -Infinity, right: Infinity, bottom: Infinity };
      for (let node: Element | null = el; node; node = parent(node)) {
        const style = getComputedStyle(node);
        if (style.display !== 'contents') opacity *= parseFloat(style.opacity);
        if (style.transform !== 'none') { const matrix = new DOMMatrixReadOnly(style.transform); if (!matrix.is2D || Math.abs(matrix.b) > 1e-3 || Math.abs(matrix.c) > 1e-3) return null; }
        if (style.rotate !== 'none') return null;
        if (node !== document.documentElement && node !== document.body && (style.overflowX !== 'visible' || style.overflowY !== 'visible')) {
          const box = node.getBoundingClientRect();
          clip = intersect(clip, { left: style.overflowX === 'visible' ? -Infinity : box.left, right: style.overflowX === 'visible' ? Infinity : box.right,
            top: style.overflowY === 'visible' ? -Infinity : box.top, bottom: style.overflowY === 'visible' ? Infinity : box.bottom });
        }
      }
      return opacity < .2 ? null : clip;
    };
    const page = { left: -scrollX, top: -scrollY, right: document.documentElement.clientWidth, bottom: document.documentElement.scrollHeight - scrollY };
    // The line height of one text block is a type decision, not a collision.
    const block = (el: Element) => {
      const text = closest(el, 'h1, h2, h3, h4, h5, h6, p, li, dt, dd, blockquote, figcaption, label, button, a, td, th, pre');
      let box: Element = el;
      for (let node = parent(box); node && /^(?:inline$|contents$)/.test(getComputedStyle(box).display); node = parent(node)) box = node;
      return text ?? box;
    };
    const runs: Run[] = [], layers = openModals();
    const range = document.createRange();
    for (const el of [document.body, ...descendants(document.body)]) {
      if (!(el instanceof HTMLElement) || el.matches('script, style, noscript, template, textarea, select, option')) continue;
      const nodes = [...el.childNodes].filter((node): node is Text => node instanceof Text && !!node.data.trim());
      if (!nodes.length || !visible(el) || visuallyHidden(el)) continue;
      const clip = paintArea(el);
      if (!clip) continue;
      const container = block(el), modal = closest(el, 'dialog:modal, [aria-modal="true"]') ?? layers.find(layer => layer.contains(el)) ?? null;
      // A block without width waits for its layout. A carousel can stack all its slides before its script runs.
      if (container.getBoundingClientRect().width < 1) continue;
      for (const node of nodes) {
        range.selectNodeContents(node);
        for (const { left, top, right, bottom } of range.getClientRects()) {
          const line = { left, top, right, bottom };
          if (area(intersect(intersect(line, clip), page))) runs.push({ node, el, block: container, modal, line, clip });
        }
      }
    }
    // Line boxes include empty space above and below the glyphs.
    const glyphs = ({ node, el, line, clip }: Run): Box & { baseline: number } => {
      const style = getComputedStyle(el);
      context.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      const text = node.data.trim(), metrics = context.measureText(style.textTransform === 'none' ? text : text + text.toUpperCase());
      const scale = (line.bottom - line.top) / (metrics.fontBoundingBoxAscent + metrics.fontBoundingBoxDescent || 1);
      const baseline = line.top + metrics.fontBoundingBoxAscent * scale;
      return { baseline, ...intersect({ left: line.left - 1, right: line.right + 1, top: baseline - metrics.actualBoundingBoxAscent * scale - 1, bottom: baseline + metrics.actualBoundingBoxDescent * scale + 1 }, clip) };
    };
    // Two texts can cross on more than one line. Keep the line where they share the largest area.
    const seen = new Map<Node, Map<Node, { pair: typeof pairs[number]; size: number }>>();
    runs.sort((a, b) => a.line.left - b.line.left);
    for (let i = 0; i < runs.length; i++) for (let j = i + 1; j < runs.length && runs[j].line.left < runs[i].line.right; j++) {
      const a = runs[i], b = runs[j];
      if (a.node === b.node || !area(intersect(a.line, b.line)) || a.block === b.block) continue;
      // An open dialog covers the text of the page. These pairs would use the limit before a real collision in the dialog.
      if (a.modal !== b.modal) continue;
      // An exact copy in the same place reads as one text.
      if (a.node.data.trim() === b.node.data.trim() && Math.abs(a.line.left - b.line.left) < 1 && Math.abs(a.line.top - b.line.top) < 1) continue;
      if (copies(a.block, b.block)) continue;
      const inkA = glyphs(a), inkB = glyphs(b), shared = intersect(intersect(inkA, inkB), page);
      // Descenders can reach the accents of the next line. A collision puts one text at least half into the other, or a quarter above the baseline. Each box has a 1px margin.
      const height = (box: Box) => box.bottom - box.top - 2, least = Math.min(height(inkA), height(inkB));
      const letters = { ...shared, bottom: Math.min(shared.bottom, Math.min(inkA.baseline, inkB.baseline) + 1) };
      if (!area(shared) || height(shared) < least / 2 && height(letters) < least / 4) continue;
      const first = a.node.compareDocumentPosition(b.node) & Node.DOCUMENT_POSITION_PRECEDING ? b : a;
      const second = first === a ? b : a, size = (shared.right - shared.left) * (shared.bottom - shared.top), known = seen.get(first.node)?.get(second.node);
      if (known && known.size >= size) continue;
      const x = Math.max(0, Math.floor(shared.left + scrollX) - 2), y = Math.max(0, Math.floor(shared.top + scrollY) - 2);
      const pair = { a: first, b: second, clip: { x, y, width: Math.ceil(shared.right + scrollX) + 2 - x, height: Math.ceil(shared.bottom + scrollY) + 2 - y } };
      if (known) { Object.assign(known.pair, pair); known.size = size; continue; }
      pairs.push(pair);
      seen.set(first.node, (seen.get(first.node) ?? new Map()).set(second.node, { pair, size }));
    }
    // A page can have many labels that touch by a pixel. Start with the pairs that share the largest area, because the time is limited.
    const size = (pair: typeof pairs[number]) => seen.get(pair.a.node)!.get(pair.b.node)!.size;
    return pairs.sort((a, b) => size(b) - size(a)).slice(0, maximumPairs);
  }, maximumPairs);
  const overlaps: TextOverlap[] = [], found: number[] = [];
  try {
    const clips = await pairs.evaluate(value => value.map(pair => pair.clip));
    const start = performance.now();
    for (const [index, clip] of clips.entries()) {
      if (performance.now() - start > timeLimit) break;
      // Report two blocks once, even when several of their texts touch.
      if (found.length && await pairs.evaluate((value, { index, found }) => found.some(other => [value[other].a.block, value[other].b.block].every(block => block === value[index].a.block || block === value[index].b.block)), { index, found })) continue;
      const take = async (hidden: 'a' | 'b' | null) => {
        await pairs.evaluate((value, { index, hidden, tools }) => tools.painter.paint(hidden ? [value[index][hidden].node] : [], 'transparent'), { index, hidden, tools });
        return capture(clip);
      };
      const measure = (images: string[]) => pairs.evaluate(async (value, { images, tools }) => {
        const { width, height, pixels } = await tools.painter.decode(images);
        const [shown, withoutA, withoutB, again] = pixels;
        const differs = (x: Uint8ClampedArray, y: Uint8ClampedArray, i: number, limit: number) => Math.max(Math.abs(x[i] - y[i]), Math.abs(x[i + 1] - y[i + 1]), Math.abs(x[i + 2] - y[i + 2])) > limit;
        const hasB = (x: number, y: number) => x >= 0 && y >= 0 && x < width && y < height && differs(shown, withoutB, (y * width + x) * 4, 48);
        let touching = 0, changed = 0;
        for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
          const i = (y * width + x) * 4;
          // Moving content cannot prove a collision.
          if (again && differs(shown, again, i, 48)) return 0;
          const inkA = differs(shown, withoutA, i, 48);
          // The browser can paint an edge near the texts again in another shade. Only the pixels of the two texts show movement.
          if (again && differs(shown, again, i, 8) && (inkA || differs(shown, withoutB, i, 48))) changed++;
          if (!inkA) continue;
          if ([-1, 0, 1].some(dy => [-1, 0, 1].some(dx => hasB(x + dx, y + dy)))) touching++;
        }
        // The browser can paint a few edge pixels of the same text again in a slightly different shade. Movement and fades change much more.
        return changed * 20 > touching ? 0 : touching / devicePixelRatio ** 2;
      }, { images, tools });
      const images = [await take(null), await take('a'), await take('b')];
      if (await measure(images) < 8) continue;
      // Transitions and carousels can cross for a moment. A second look must show the same pixels.
      await page.waitForTimeout(400);
      const pixels = await measure([...images, await take(null)]);
      if (pixels < 8) continue;
      found.push(index);
      overlaps.push(await pairs.evaluate((value, { index, pixels, tools }) => ({
        selector: tools.visibility.selector(value[index].b.el), otherSelector: tools.visibility.selector(value[index].a.el), pixels: Math.round(pixels),
      }), { index, pixels, tools }));
    }
  } finally { await pairs.dispose(); }
  return overlaps;
}
