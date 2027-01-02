import type { Frame, JSHandle, Page } from 'playwright';
import { withTextCapture, type Clip, type TextTools } from './capture.js';
import type { TextOverlap } from './types.js';

// Slow pages stop after this time instead of exceeding the page-check timeout.
const timeLimit = 3000, secondTimeLimit = 1500, maximumPairs = 60;
// Pairs that do not touch share their captures. One group of captures covers at most this area.
const groupPixels = 2_000_000, longestSide = 8000;

// Find text painted on other text. Geometry selects the pairs, and pixels prove that both texts are visible in the same place.
export async function findTextOverlaps(page: Page | Frame): Promise<TextOverlap[]> {
  // Frames have no screenshot API.
  if (!('screenshot' in page)) return [];
  return withTextCapture(page, async (tools, take) => {
    const first = await findPairs(page, tools, take, timeLimit);
    // A page can put its content in place after a delay. The first pairs then show nothing about the final layout.
    return first.moved ? [...first.overlaps, ...(await findPairs(page, tools, take, secondTimeLimit)).overlaps.filter(({ selector, otherSelector }) => !first.overlaps.some(known => known.selector === selector && known.otherSelector === otherSelector))] : first.overlaps;
  });
}

async function findPairs(page: Page, tools: JSHandle<TextTools>, capture: (clip: Clip) => Promise<string>, limit: number): Promise<{ overlaps: TextOverlap[]; moved: boolean }> {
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
      // In a box that has its width, a column without width is the final layout, and its text goes over the next column.
      const around = parent(container);
      if (container.getBoundingClientRect().width < 1 && !(around && around.getBoundingClientRect().width >= 1)) continue;
      for (const node of nodes) {
        range.selectNodeContents(node);
        for (const { left, top, right, bottom } of range.getClientRects()) {
          const line = { left, top, right, bottom };
          const shown = intersect(line, clip);
          // The clipping check reports text that is cut to almost nothing.
          if (area(intersect(shown, page)) && shown.right - shown.left >= Math.min(4, right - left)) runs.push({ node, el, block: container, modal, line, clip });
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
    pairs.sort((a, b) => size(b) - size(a));
    // Texts can lie in one stack, where most of them are covered. Take one pair of each text before the second pair of a text.
    const used = new Map<Node, number>(), turns = new Map<typeof pairs[number], number>();
    for (const pair of pairs) {
      const nodes = [pair.a.node, pair.b.node], turn = Math.max(...nodes.map(node => used.get(node) ?? 0));
      turns.set(pair, turn);
      for (const node of nodes) used.set(node, turn + 1);
    }
    return pairs.sort((a, b) => turns.get(a)! - turns.get(b)!).slice(0, maximumPairs);
  }, maximumPairs);
  const overlaps: TextOverlap[] = [];
  let moved = false;
  const likely: { group: number; images: string[]; seen: number; pairs: number[]; at: string[] }[] = [];
  try {
    const groups = await pairs.evaluate((value, { groupPixels, longestSide }) => {
      type Group = { clip: Clip; pairs: number[] };
      const groups: Group[] = [], range = document.createRange();
      const lines = new Map<Node, Clip[]>();
      const linesOf = (node: Node) => {
        if (!lines.has(node)) { range.selectNodeContents(node); lines.set(node, [...range.getClientRects()].map(({ left, top, width, height }) => ({ x: left + scrollX, y: top + scrollY, width, height }))); }
        return lines.get(node)!;
      };
      // An accent or a shadow can go past the line box.
      const space = 4, crosses = (a: Clip, b: Clip) => a.x < b.x + b.width + space && b.x < a.x + a.width + space && a.y < b.y + b.height + space && b.y < a.y + a.height + space;
      // A capture hides the first text, or the second text, of each pair in the group. This must not change the place of another pair.
      const apart = (one: number, two: number) => {
        const p = value[one], q = value[two];
        return p.a.node !== q.b.node && p.b.node !== q.a.node && !crosses(p.clip, q.clip) && [[p, q], [q, p]].every(([here, there]) => (['a', 'b'] as const).every(side => here[side].node === there[side].node || !linesOf(here[side].node).some(line => crosses(line, there.clip))));
      };
      for (const [index, { clip }] of value.entries()) {
        const union = (group: Group) => {
          const x = Math.min(group.clip.x, clip.x), y = Math.min(group.clip.y, clip.y);
          return { x, y, width: Math.max(group.clip.x + group.clip.width, clip.x + clip.width) - x, height: Math.max(group.clip.y + group.clip.height, clip.y + clip.height) - y };
        };
        const group = groups.find(group => { const { width, height } = union(group); return width * height * devicePixelRatio ** 2 <= groupPixels && Math.max(width, height) * devicePixelRatio <= longestSide && group.pairs.every(other => apart(index, other)); });
        if (group) { group.clip = union(group); group.pairs.push(index); } else groups.push({ clip, pairs: [index] });
      }
      return groups;
    }, { groupPixels, longestSide });
    const start = performance.now();
    const take = async (group: number, hidden: 'a' | 'b' | null) => {
      await pairs.evaluate((value, { indexes, hidden, tools }) => tools.painter.paint(hidden ? [...new Set(indexes.map(index => value[index][hidden].node))] : [], 'transparent'), { indexes: groups[group].pairs, hidden, tools });
      return capture(groups[group].clip);
    };
    // Return the number of pixels where the two texts of each pair touch, and which of the texts show.
    const measure = (group: number, indexes: number[], images: string[]) => pairs.evaluate(async (value, { area, indexes, images, tools }) => {
      const { width, height, pixels } = await tools.painter.decode(images), scale = width / area.width;
      // Six pictures are two complete groups from two moments.
      const [shown, withoutA, withoutB] = pixels, again = pixels.length === 4 ? pixels[3] : null, later = pixels.length === 6 ? pixels.slice(3) : null;
      const differs = (x: Uint8ClampedArray, y: Uint8ClampedArray, i: number, limit: number) => Math.max(Math.abs(x[i] - y[i]), Math.abs(x[i + 1] - y[i + 1]), Math.abs(x[i + 2] - y[i + 2])) > limit;
      return indexes.map(index => {
        const { clip } = value[index];
        const left = Math.max(0, Math.round((clip.x - area.x) * scale)), top = Math.max(0, Math.round((clip.y - area.y) * scale));
        const right = Math.min(width, Math.round((clip.x + clip.width - area.x) * scale)), bottom = Math.min(height, Math.round((clip.y + clip.height - area.y) * scale));
        // Letters keep their color from the first moment to the second, and a pixel inside a letter is near the color of its text. A shape that moves past is not.
        const colors = (['a', 'b'] as const).map(side => {
          const { el } = value[index][side], color = /^rgb\((\d+), (\d+), (\d+)\)$/.exec(getComputedStyle(el).webkitTextFillColor);
          return color && tools.visibility.opacityOf(el) > .95 ? color.slice(1).map(Number) : null;
        });
        const far = (data: Uint8ClampedArray, i: number, color: number[]) => color.reduce((sum, channel, offset) => sum + Math.abs(data[i + offset] - channel), 0);
        const steady = (i: number, hidden: 1 | 2, limit: number) => {
          if (!later) return true;
          const color = colors[hidden - 1];
          return !!color && !differs(shown, later[0], i, 8) && differs(later[0], later[hidden], i, limit) &&
            [[shown, pixels[hidden]], [later[0], later[hidden]]].every(([text, without]) => far(text, i, color) * 2 < far(without, i, color));
        };
        const hasB = (x: number, y: number) => x >= left && y >= top && x < right && y < bottom && differs(shown, withoutB, (y * width + x) * 4, limitB) && steady((y * width + x) * 4, 2, limitB);
        // Small text in a pale color is there to be read, but it changes the picture only a little. Large pale text, such as a word behind a title, is often decoration.
        const limitOf = (side: 'a' | 'b', without: Uint8ClampedArray) => {
          if (parseFloat(getComputedStyle(value[index][side].el).fontSize) >= 24) return 48;
          let most = 0;
          for (let y = top; y < bottom; y++) for (let x = left; x < right; x++) for (let i = (y * width + x) * 4, end = i + 3; i < end; i++) most = Math.max(most, Math.abs(shown[i] - without[i]));
          return Math.min(48, Math.max(24, most / 2));
        };
        const limitA = limitOf('a', withoutA), limitB = limitOf('b', withoutB);
        let touching = 0, changed = 0, inked = 0, showsA = false, showsB = false;
        for (let y = top; y < bottom; y++) for (let x = left; x < right; x++) {
          const i = (y * width + x) * 4;
          const inkA = differs(shown, withoutA, i, limitA) && steady(i, 1, limitA);
          // The browser can paint an edge near the texts again in another shade. Only the pixels of the two texts show movement, and large changes beside them.
          if (again && differs(shown, again, i, inkA || differs(shown, withoutB, i, limitB) ? 8 : 48)) changed++;
          showsB ||= hasB(x, y);
          if (inkA || hasB(x, y)) inked++;
          if (!inkA) continue;
          showsA = true;
          if ([-1, 0, 1].some(dy => [-1, 0, 1].some(dx => hasB(x + dx, y + dy)))) touching++;
        }
        // Moving content cannot prove a collision. But the browser can paint a few edge pixels of the same text again in another shade, and on Linux the difference can be large.
        // Movement and fades change many more pixels.
        // Letters cover only a part of their place. A whole background that changes its color looks like text everywhere.
        const everywhere = !!later && inked > (right - left) * (bottom - top) * .7;
        return { pixels: everywhere || changed * 20 > touching ? 0 : touching / devicePixelRatio ** 2, showsA, showsB, busy: changed * 20 > touching && touching >= 8 * devicePixelRatio ** 2 };
      });
    }, { area: groups[group].clip, indexes, images, tools });
    // The place and the opacity of the two texts of each pair.
    const places = (indexes: number[]) => pairs.evaluate((value, { indexes, tools }) => indexes.map(index => JSON.stringify((['a', 'b'] as const).map(side => {
      const { node, el } = value[index][side], range = document.createRange();
      range.selectNodeContents(node);
      const { left, top, width } = range.getBoundingClientRect();
      return [...[left, top, width].map(Math.round), Math.round(tools.visibility.opacityOf(el) * 100), getComputedStyle(el).color];
    }))), { indexes, tools });
    const uncovered = (indexes: number[], covered: { index: number; side: 'a' | 'b' }[]) => pairs.evaluate((value, { indexes, covered }) => indexes.filter(index => {
      const { a, b, clip } = value[index];
      return !covered.some(({ index: known, side }) => {
        const { node } = value[known][side], area = value[known].clip;
        return (node === a.node || node === b.node) && clip.x >= area.x - 1 && clip.y >= area.y - 1 && clip.x + clip.width <= area.x + area.width + 1 && clip.y + clip.height <= area.y + area.height + 1;
      });
    }), { indexes, covered });
    // A covered text does not show in one capture, so it cannot touch another text in the same place.
    const covered: { index: number; side: 'a' | 'b' }[] = [];
    for (const [group, { pairs }] of groups.entries()) {
      if (performance.now() - start > limit) break;
      const indexes = covered.length ? await uncovered(pairs, covered) : pairs;
      if (!indexes.length) continue;
      const images = [await take(group, null), await take(group, 'a'), await take(group, 'b')];
      const results = await measure(group, indexes, images), touched = indexes.filter((_, position) => results[position].pixels >= 8);
      for (const [position, index] of indexes.entries()) {
        if (!results[position].showsA) covered.push({ index, side: 'a' });
        if (!results[position].showsB) covered.push({ index, side: 'b' });
      }
      if (touched.length) likely.push({ group, images, seen: performance.now(), pairs: touched, at: await places(touched) });
    }
    // Transitions and carousels can cross for a moment. A second look must show the same pixels. One wait is sufficient for all pairs.
    const proven: { index: number; pixels: number }[] = [];
    for (const { group, images, seen, pairs: indexes, at } of likely) {
      const wait = seen + 400 - performance.now();
      if (wait > 0) await page.waitForTimeout(wait);
      const results = await measure(group, indexes, [...images, await take(group, null)]);
      proven.push(...indexes.map((index, position) => ({ index, pixels: results[position].pixels })).filter(({ pixels }) => pixels >= 8));
      // A picture behind the texts can move while the texts stay in their places. The collision is then proven when the same pixels show it at two moments.
      const busy = indexes.filter((_, position) => results[position].busy);
      if (!busy.length || performance.now() - start > limit) continue;
      const later = await measure(group, busy, [...images, await take(group, null), await take(group, 'a'), await take(group, 'b')]), now = await places(busy);
      proven.push(...busy.map((index, position) => ({ index, pixels: now[position] === at[indexes.indexOf(index)] ? later[position].pixels : 0 })).filter(({ pixels }) => pixels >= 8));
    }
    moved = await pairs.evaluate(value => {
      const range = document.createRange();
      return value.some(({ a, b }) => [a, b].some(({ node, line }) => {
        range.selectNodeContents(node);
        return ![...range.getClientRects()].some(({ left, top }) => Math.abs(left - line.left) < 2 && Math.abs(top - line.top) < 2);
      }));
    });
    // Report two blocks once, even when several of their texts touch. The pairs with the largest shared area come first.
    proven.sort((a, b) => a.index - b.index);
    overlaps.push(...await pairs.evaluate((value, { proven, tools }) => proven.filter(({ index }, position) => !proven.slice(0, position).some(other => [value[other.index].a.block, value[other.index].b.block].every(block => block === value[index].a.block || block === value[index].b.block)))
      .map(({ index, pixels }) => ({ selector: tools.visibility.selector(value[index].b.el), otherSelector: tools.visibility.selector(value[index].a.el), pixels: Math.round(pixels) })), { proven, tools }));
  } finally { await pairs.dispose(); }
  return { overlaps, moved };
}
