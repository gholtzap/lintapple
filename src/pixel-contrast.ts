import type { Frame, JSHandle, Page } from 'playwright';
import { finding } from './report.js';
import { withTextCapture, type Clip, type TextTools } from './capture.js';
import type { Finding } from './types.js';

// One capture holds at most this many device pixels.
const bandPixels = 8_640_000, maximumBands = 8;
// Slow pages keep the remaining findings unresolved instead of exceeding the page-check timeout.
const timeLimit = 4000;
// A layer or a faded group changes the painted text color. A capture at the larger scale shows the solid part of small glyphs.
const closeScale = 3, solidScale = 8, solidPixels = 2_160_000;

// Text that already has a finding.
interface Reported { selector: string; failed: boolean; ratio: number; foreground: string; background: string }

interface Result { index: number; status: 'passed' | 'failed' | 'thin' | 'moving' | 'behind'; ratio: number; foreground: string; background: string }

// Measure text whose background has no computed color, such as gradients, images, and overlapping layers.
export async function measureTextContrast(page: Page | Frame, findings: Finding[]): Promise<Finding[]> {
  const pending = findings.filter(item => item.rule === 'text-contrast' && item.status === 'unresolved' && item.requiredContrastRatio && !item.selector.includes('::'));
  // Frames have no screenshot API.
  if (!pending.length || !('screenshot' in page)) return findings;
  const results = await withTextCapture(page, async (tools, take) => {
    const reported = findings.filter(item => item.rule === 'text-contrast').map(({ selector, status, contrastRatio = 0, foreground = '', background = '' }) => ({ selector, failed: status === 'failed', ratio: contrastRatio, foreground: String(foreground), background: String(background) }));
    const first = await measureSteady(tools, take, pending, reported), behind = first.filter(result => result.status === 'behind').map(result => result.index);
    if (!behind.length) return first;
    // The text behind an open dialog is measured as it looks after the dialog closes.
    await tools.evaluate(({ visibility, painter }, selectors) => {
      const { resolveSelector, textRects, modalLayer, openModals, selector } = visibility, modals = openModals(), layers = new Set(modals);
      for (const el of selectors.map(resolveSelector)) if (el) for (const line of [...textRects(el), ...el.matches('input, textarea') ? [el.getBoundingClientRect()] : []])
        for (const node of document.elementsFromPoint((line.left + line.right) / 2, (line.top + line.bottom) / 2)) if (modalLayer(node, el, modals)) layers.add(node);
      painter.hide([...layers].map(selector));
    }, behind.map(index => pending[index].selector));
    const second = await measureTargets(tools, take, behind.map(index => pending[index]), reported);
    return [...first.filter(result => result.status !== 'behind'), ...second.map(result => ({ ...result, index: behind[result.index] }))];
  });
  const measured = new Map(results.map(result => [pending[result.index], result]));
  return findings.flatMap(item => {
    const result = measured.get(item);
    if (!result || result.status === 'behind') return [item];
    if (result.status === 'passed') return [];
    const { rule, selector, actual: _actual, expected, fix: _fix, message: _message, ...details } = item;
    return [finding(rule, selector, `${result.ratio}:1 text contrast (foreground ${result.foreground}, background ${result.background})`, expected,
      'Increase the contrast between the text and its background. Check text color, opacity, and background layers.',
      { ...details, status: 'failed', contrastRatio: result.ratio, foreground: result.foreground, background: result.background })];
  });
}

// A script can fade text during the captures. The painted color is then not the color that the page gives.
async function measureSteady(tools: JSHandle<TextTools>, take: (clip: Clip, scale?: number) => Promise<string>, pending: Finding[], reported: Reported[]): Promise<Result[]> {
  const settle = (items: Finding[]) => tools.evaluate(async ({ visibility }, selectors) => {
    const { resolveSelector, settleOpacity, opacityOf } = visibility;
    await settleOpacity(selectors.map(resolveSelector).filter(el => el !== null));
    return selectors.map(resolveSelector).map(el => el ? opacityOf(el) : 0);
  }, items.map(item => item.selector));
  const results: Result[] = [];
  let left = pending.map((_, index) => index);
  for (let attempt = 0; attempt < 2 && left.length; attempt++) {
    const items = left.map(index => pending[index]), before = await settle(items);
    const next = await measureTargets(tools, take, items, reported);
    const after = await tools.evaluate(({ visibility }, selectors) => selectors.map(value => { const el = visibility.resolveSelector(value); return el ? visibility.opacityOf(el) : 0; }), items.map(item => item.selector));
    const steady = (index: number) => Math.abs(before[index] - after[index]) <= .004;
    results.push(...next.filter(result => steady(result.index)).map(result => ({ ...result, index: left[result.index] })));
    left = left.filter((_, index) => !steady(index));
  }
  return results;
}

async function measureTargets(tools: JSHandle<TextTools>, take: (clip: Clip, scale?: number) => Promise<string>, pending: Finding[], reported: Reported[]): Promise<Result[]> {
  const state = await tools.evaluateHandle(({ visibility, painter }, { selectors, required, reported, bandPixels, maximumBands }) => {
    const { copies, resolveSelector, textRects, parent, identityFilter } = visibility, modals = visibility.openModals();
    const context = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    type Target = { panel: Element | null; away: boolean; buried: boolean; index: number; nodes: Node[]; field: string; color: number[]; alpha: number; opacity: number; glow: boolean; halo: boolean; exact: boolean; gradient: boolean; twin: boolean; tucked: boolean; alone: boolean; renewed: boolean; unclear: boolean; covers: { left: number; top: number; right: number; bottom: number }[]; rects: { left: number; top: number; right: number; bottom: number }[]; top: number; bottom: number };
    // Text outside the window has no pixels. It can only get the result of other text in its panel.
    const targets: Target[] = [], beyond: Target[] = [], behind: number[] = [];
    // A user can scroll a wide page sideways to its other text.
    const root = document.documentElement, cuts = [root, document.body].some(box => /^(?:hidden|clip)$/.test(getComputedStyle(box).overflowX));
    const pageWidth = cuts ? root.clientWidth : Math.max(root.clientWidth, Math.min(root.scrollWidth, 4000));
    const bandHeight = bandPixels / pageWidth / devicePixelRatio ** 2;
    const images = [...document.images].filter(image => !image.complete).map(image => image.getBoundingClientRect());
    const supported = painter.supported && !!context;
    const ownPaint = (node: Element) => [undefined, '::before', '::after'].some(pseudo => { const paint = getComputedStyle(node, pseudo); return paint.backgroundImage !== 'none' || !/^rgba\(.*, 0\)$/.test(paint.backgroundColor); });
    const pinned = (el: Element) => { for (let node: Element | null = el; node; node = parent(node)) if (/^(?:fixed|sticky)$/.test(getComputedStyle(node).position)) return true; return false; };
    for (const [index, selector] of selectors.entries()) {
      const el = supported ? resolveSelector(selector) : null;
      if (!(el instanceof HTMLElement)) continue;
      // The backdrop of an open modal dialog changes the pixels of the page behind it. Measure this text again without the dialog.
      const field = el.matches('input, textarea') ? [el.getBoundingClientRect()] : [];
      if ([...field, ...textRects(el)].some(line => {
        const stack = document.elementsFromPoint((line.left + line.right) / 2, (line.top + line.bottom) / 2), own = stack.indexOf(el);
        return own > 0 && stack.slice(0, own).some(node => visibility.modalLayer(node, el, modals));
      })) { behind.push(index); continue; }
      // The text of a field has no text node. Its placeholder has a style of its own.
      const input = el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement ? el : null;
      if (input && (input.getRootNode() !== document || Math.abs(input.offsetWidth - input.getBoundingClientRect().width) > 1)) continue;
      const placeholder = input?.matches(':placeholder-shown');
      const style = getComputedStyle(el, placeholder ? '::placeholder' : undefined);
      // The computed text color must be the painted color.
      // A thin glow in the text color makes the glyphs heavier. The background is measured beside the glyphs, where the glow does not reach.
      const glow = style.textShadow.match(/^(rgba?\([^)]*\)) 0px 0px (?:0(?:\.\d+)?|1)px$/)?.[1] === style.webkitTextFillColor;
      // A gradient clipped to transparent text gives each part of the glyphs its own color.
      const gradient = style.backgroundClip.split(', ').every(clip => clip === 'text') && style.backgroundImage !== 'none' && style.textShadow === 'none' && /^rgba\(.*, 0\)$/.test(style.webkitTextFillColor);
      // An outline in another color is a part of the background. The text passes only when it is readable on the outline and beside it.
      // A faint shadow stays in each capture, so the measured background includes it.
      const shadows = style.textShadow.match(/rgba?\([^)]*\)/g) ?? [];
      const faint = shadows.length > 0 && shadows.every(shadow => { const alpha = /^rgba\(.*, ([\d.]+)\)$/.exec(shadow); return !!alpha && parseFloat(alpha[1]) <= .2; });
      // Each other shadow is also a part of the background.
      const halo = !glow && !faint && style.textShadow !== 'none';
      let plain = (style.textShadow === 'none' || glow || halo || faint) && parseFloat(style.webkitTextStrokeWidth) === 0 && (gradient || !style.backgroundClip.includes('text')) &&
        (!!input || ['::first-line', '::first-letter'].every(pseudo => getComputedStyle(el, pseudo).webkitTextFillColor === style.webkitTextFillColor));
      // Opacity fades the text only, when no box inside the faded group paints a background. A mask, such as the faded end of a row, can then only make text lighter.
      // A skip link can wait in a box without a width, or behind the page, until it has focus.
      let tucked = false;
      let opacity = placeholder ? parseFloat(style.opacity) : 1, ownBackground = false, exact = false, solid = false;
      for (let node: Element | null = el; node && plain; node = parent(node)) {
        const effect = getComputedStyle(node);
        tucked ||= effect.position !== 'static' && parseFloat(effect.zIndex) < 0 || node instanceof HTMLElement && effect.overflowX === 'hidden' && effect.display !== 'inline' && (node.clientWidth < 1 || node.clientHeight < 1);
        ownBackground ||= effect.backgroundImage !== 'none' || !/^rgba\(.*, 0\)$/.test(effect.backgroundColor);
        // The shadow of a solid box is outside this box. It does not change the text in the box.
        const area = node.getBoundingClientRect();
        solid ||= /^rgb\(/.test(effect.backgroundColor) && !/^(?:inline|contents)$/.test(effect.display) && textRects(el).every(line => area.left <= line.left && area.right >= line.right && area.top <= line.top && area.bottom >= line.bottom);
        const filter = solid ? effect.filter.replace(/drop-shadow\((?:[^()]|\([^()]*\))*\)/g, '').trim() || 'none' : effect.filter;
        if (effect.display !== 'contents' && parseFloat(effect.opacity) !== 1) {
          opacity *= parseFloat(effect.opacity);
          exact ||= ownBackground;
          if (opacity < .3) plain = false;
        }
        if (effect.textDecorationLine.includes('line-through')) plain = false;
        else plain &&= effect.display === 'contents' || identityFilter(filter) && effect.mixBlendMode === 'normal' && (effect.maskImage === 'none' || !ownBackground);
      }
      if (!plain) continue;
      context!.clearRect(0, 0, 1, 1);
      context!.fillStyle = style.webkitTextFillColor;
      context!.fillRect(0, 0, 1, 1);
      const color = [...context!.getImageData(0, 0, 1, 1).data];
      const alpha = color[3] / 255;
      color[3] *= opacity;
      const fieldBox = () => {
        const { left, top } = el.getBoundingClientRect(), box = getComputedStyle(el), px = (name: string) => parseFloat(box.getPropertyValue(name));
        const x = left + input!.clientLeft + px('padding-left'), y = top + input!.clientTop + px('padding-top');
        return [new DOMRect(x, y, input!.clientWidth - px('padding-left') - px('padding-right'), input!.clientHeight - px('padding-top') - px('padding-bottom'))];
      };
      const lines = input ? fieldBox() : textRects(el);
      // An image that loads later changes the background.
      if (images.some(image => lines.some(line => image.left < line.right && image.right > line.left && image.top < line.bottom && image.bottom > line.top))) continue;
      // An opaque box can hide a part of the text. The border and the shadow of that box are not the background of the other part.
      let twin = false;
      const above = lines.flatMap(line => [.05, .2, .35, .5, .65, .8, .95].flatMap(part => {
        const stack = document.elementsFromPoint(line.left + (line.right - line.left) * part, (line.top + line.bottom) / 2);
        // The glyphs of an exact copy below this text are not its background.
        twin ||= stack.slice(stack.indexOf(el) + 1).some(node => copies(node, el));
        return stack.slice(0, Math.max(0, stack.indexOf(el))).filter(node => !node.contains(el) && !el.contains(node));
      }));
      const covers = [...new Set(above)].filter(node => { const box = getComputedStyle(node); return /^rgb\(/.test(box.backgroundColor) && box.opacity === '1'; })
        .map(node => node.getBoundingClientRect()).map(box => ({ left: box.left + scrollX - 4, top: box.top + scrollY - 4, right: box.right + scrollX + 4, bottom: box.bottom + scrollY + 4 }));
      const rects = lines.map(rect => ({ left: rect.left + scrollX, top: rect.top + scrollY, right: rect.right + scrollX, bottom: rect.bottom + scrollY }))
        .filter(rect => rect.right > 0 && rect.bottom > 0 && rect.left < pageWidth);
      const top = Math.min(...rects.map(rect => rect.top)), bottom = Math.max(...rects.map(rect => rect.bottom));
      // Transparent text usually has another paint source.
      if (!color[3] && !gradient || !lines.length || bottom - top > bandHeight) continue;
      // Text that is scrolled out of a panel has no pixels. It comes into view at the place of the other text of the panel.
      let scroller: Element | null = parent(el), flat = !ownPaint(el);
      const scrolls = ({ overflowX, overflowY }: CSSStyleDeclaration, box: Element) => /^(?:auto|scroll)$/.test(overflowY) && box.scrollHeight > box.clientHeight || /^(?:auto|scroll)$/.test(overflowX) && box.scrollWidth > box.clientWidth;
      while (scroller && !scrolls(getComputedStyle(scroller), scroller)) { flat &&= !ownPaint(scroller); scroller = parent(scroller); }
      const view = scroller && flat && !scroller.matches('html, body') ? scroller.getBoundingClientRect() : null;
      // A box outside the panel, such as an arrow at the end of a row, covers the text only until a user scrolls the panel. The same is true for a heading that sticks to the edge of the panel.
      const sticks = (node: Element) => { for (let box: Element | null = node; box && box !== scroller; box = parent(box)) if (getComputedStyle(box).position === 'sticky') return !box.contains(el); return false; };
      const away = !!view && (above.some(node => ownPaint(node) && (!scroller!.contains(node) || sticks(node))) || lines.some(line => line.top < view.top - 1 || line.bottom > view.bottom + 1 || line.left < view.left - 1 || line.right > view.right + 1));
      // A box that moves with the text can hide all of it, such as one fixed bar on another. The pixels show if the text is hidden.
      const buried = lines.every(line => [...new Set(above)].some(node => {
        const box = node.getBoundingClientRect();
        return ownPaint(node) && pinned(node) === pinned(el) && box.left <= line.left && box.right >= line.right && box.top <= line.top && box.bottom >= line.bottom;
      }));
      // Text can be behind a drawing that moves with it, or almost fully outside the page. The pixels show if a part of it is visible.
      const drawn = [...new Set(above)].filter(node => (ownPaint(node) || node.matches('canvas, img, video, iframe, svg')) && pinned(node) === pinned(el)).map(node => node.getBoundingClientRect());
      tucked ||= lines.every(line => {
        const left = Math.max(line.left, -scrollX), right = Math.min(line.right, pageWidth - scrollX), top = Math.max(line.top, -scrollY);
        return right - left < (line.right - line.left) / 4 || line.bottom <= top || drawn.some(box => box.left <= left + 1 && box.right >= right - 1 && box.top <= top + 1 && box.bottom >= line.bottom - 1);
      });
      const nodes = [...el.childNodes].filter(node => node.nodeType === Node.TEXT_NODE && node.textContent?.trim());
      if (rects.length || away) (rects.length ? targets : beyond).push({ panel: view ? scroller : null, away, buried, index, nodes, field: input ? `${selector}${placeholder ? '::placeholder' : ''}` : '', color, alpha, opacity, glow, halo, exact, gradient, twin, tucked, alone: false, renewed: false, unclear: false, rects, covers, top, bottom });
    }
    // Text that overlaps other measured text would remove part of its background.
    const separate = targets.filter(target => !target.buried && !targets.some(other => other !== target && other.top < target.bottom && other.bottom > target.top && target.rects.some(a => other.rects.some(b => {
      const width = Math.min(a.right, b.right) - Math.max(a.left, b.left), height = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      return width > 0 && height > 0 && width * height > Math.min((a.right - a.left) * (a.bottom - a.top), (b.right - b.left) * (b.bottom - b.top)) / 4;
    }))));
    const bands: { targets: Target[]; clip: { x: number; y: number; width: number; height: number } }[] = [];
    let group: Target[] = [];
    const close = () => {
      if (!group.length) return;
      const rects = group.flatMap(target => target.rects);
      const x = Math.max(0, Math.floor(Math.min(...rects.map(rect => rect.left)))), y = Math.max(0, Math.floor(Math.min(...rects.map(rect => rect.top))));
      const right = Math.min(pageWidth, Math.ceil(Math.max(...rects.map(rect => rect.right))));
      const bottom = Math.min(document.documentElement.scrollHeight, Math.ceil(Math.max(...rects.map(rect => rect.bottom))));
      if (right > x && bottom > y) bands.push({ targets: group, clip: { x, y, width: right - x, height: bottom - y } });
      group = [];
    };
    for (const target of separate.sort((a, b) => a.top - b.top)) {
      if (group.length && (target.bottom - group[0].top > bandHeight || target.top - Math.max(...group.map(item => item.bottom)) > 600)) close();
      group.push(target);
    }
    close();
    // One capture without the other text shows which of these texts are hidden.
    const buried = targets.filter(target => target.buried);
    if (buried.length) {
      const [firstTop, lastBottom] = [Math.min(...buried.map(target => target.top)), Math.max(...buried.map(target => target.bottom))];
      group = buried;
      if (lastBottom - firstTop <= bandHeight) close();
      group = [];
      if (bands.length > 1 && bands.at(-1)!.targets === buried) bands.unshift(bands.pop()!);
    }
    // A code editor can create its lines again when a capture resizes the page.
    const refresh = (target: Target) => {
      if (target.nodes.every(node => node.isConnected)) return target.nodes;
      target.renewed = true;
      const el = resolveSelector(selectors[target.index]);
      return target.nodes = el ? [...el.childNodes].filter(node => node.nodeType === Node.TEXT_NODE && node.textContent?.trim()) : [];
    };
    // Prepare close captures of these targets. Small texts beside each other share one capture. Text on other text gets its own capture.
    const near = (indexes: number[], largest: number) => {
      const boxOf = (targets: Target[]) => {
        const rects = targets.flatMap(target => target.rects);
        const x = Math.max(0, Math.floor(Math.min(...rects.map(rect => rect.left)))), y = Math.max(0, Math.floor(Math.min(...rects.map(rect => rect.top))));
        const right = Math.min(pageWidth, Math.ceil(Math.max(...rects.map(rect => rect.right)))), bottom = Math.ceil(Math.max(...rects.map(rect => rect.bottom)));
        return { x, y, width: right - x, height: bottom - y };
      };
      const groups: Target[][] = [];
      for (const target of targets.filter(target => indexes.includes(target.index)).sort((a, b) => a.top - b.top)) {
        target.alone ||= !separate.includes(target);
        const last = groups.at(-1), shared = last && !target.alone && !last[0].alone ? boxOf([...last, target]) : null;
        if (shared && shared.width * shared.height <= largest) last!.push(target);
        else groups.push([target]);
      }
      state.bands = groups.map(targets => ({ targets, clip: boxOf(targets) }));
      return state.bands.map(({ targets, clip }) => ({ clip, indexes: targets.map(target => target.index) }));
    };
    // Other text shows the result of hidden text when it is fully in view, has the same style, and has no box of its own.
    const open = new Map(reported.map(item => [resolveSelector(item.selector), item]));
    const mates = ({ panel, nodes, opacity }: Target) => {
      const el = nodes[0]?.parentElement;
      if (!panel || !el || opacity !== 1) return [];
      const view = panel.getBoundingClientRect(), look = (node: Element) => { const { webkitTextFillColor, fontSize, fontWeight } = getComputedStyle(node); return [webkitTextFillColor, fontSize, fontWeight].join(); };
      return [...panel.querySelectorAll('*')].filter(node => {
        if (node === el || ![...node.childNodes].some(child => child.nodeType === Node.TEXT_NODE && /[\p{L}\p{N}]/u.test(child.textContent ?? '')) || !visibility.visible(node) || look(node) !== look(el)) return false;
        for (let box: Element | null = node; box && box !== panel; box = parent(box)) if (ownPaint(box)) return false;
        const box = node.getBoundingClientRect();
        return box.left >= view.left && box.right <= view.right && box.top >= view.top && box.bottom <= view.bottom;
      });
    };
    // Text without a finding already passed.
    const agrees = (target: Target) => mates(target).some(node => !open.has(node));
    const fails = (target: Target) => {
      // Other text without a result is not evidence.
      const items = mates(target).map(node => open.get(node)).filter(item => !item || item.failed);
      return items.length > 2 && items.every(item => item?.failed) ? items.reduce((a, b) => a!.ratio >= b!.ratio ? a : b)! : null;
    };
    const state = { agrees, fails, behind, targets, beyond, crowded: targets.filter(target => !separate.includes(target)).map(target => target.index), required, painter, refresh, near, bands: bands.slice(0, maximumBands) };
    return state;
  }, { selectors: pending.map(item => item.selector), required: pending.map(item => item.requiredContrastRatio!), reported, bandPixels, maximumBands });
  const results: Result[] = [];
  try {
    const start = performance.now();
    const measureBand = async (band: number, clip: Clip, scale: number): Promise<Result[]> => {
      const images: string[] = [];
      for (const paint of ['transparent', 'black', 'white', 'transparent']) {
        await state.evaluate((value, { band, paint }) => value.painter.paint(value.bands[band].targets.flatMap(value.refresh), paint, value.bands[band].targets.flatMap(target => target.field || [])), { band, paint });
        images.push(await take(clip, scale));
      }
      return state.evaluate(async (value, { band, images, scale }) => {
        const { targets, clip } = value.bands[band];
        const { width, height, pixels } = await value.painter.decode(images);
        const [hidden, black, white, again] = pixels;
        const luminance = (rgb: number[]) => rgb.map(value => { value /= 255; return value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4; }).reduce((sum, value, index) => sum + value * [.2126, .7152, .0722][index], 0);
        const scaleX = width / clip.width, scaleY = height / clip.height;
        const covered = ({ covers }: { covers: { left: number; top: number; right: number; bottom: number }[] }, x: number, y: number) =>
          covers.some(box => x / scaleX + clip.x > box.left && x / scaleX + clip.x < box.right && y / scaleY + clip.y > box.top && y / scaleY + clip.y < box.bottom);
        const css = (rgb: number[]) => `#${rgb.map(value => Math.round(value).toString(16).padStart(2, '0')).join('')}`;
        const ratioOf = (one: number[], two: number[]) => { const a = luminance(one), b = luminance(two); return (Math.max(a, b) + .05) / (Math.min(a, b) + .05); };
        // Inside a solid part of a glyph, the black and white captures give the painted color of each layer above and below the text.
        const exactSamples = (target: typeof targets[number]) => {
          const found: { ratio: number; foreground: number[]; background: number[]; letter: string }[] = [];
          const strength = (i: number) => Math.max(white[i] - black[i], white[i + 1] - black[i + 1], white[i + 2] - black[i + 2]);
          // The background of gradient text is the nearest pixel in the same line without a glyph.
          const beside = (x: number, y: number) => {
            for (let step = 1; step < 24 * scaleX; step++) for (const side of [x - step, x + step])
              if (side >= 0 && side < width && strength((y * width + side) * 4) <= 2) { const i = (y * width + side) * 4; return [hidden[i], hidden[i + 1], hidden[i + 2]]; }
            return null;
          };
          for (const [line, rect] of target.rects.entries()) {
            const endX = Math.min(width, Math.ceil((rect.right - clip.x) * scaleX)) - 1, endY = Math.min(height, Math.ceil((rect.bottom - clip.y) * scaleY)) - 1;
            for (let y = Math.max(1, Math.floor((rect.top - clip.y) * scaleY)); y < endY; y++) for (let x = Math.max(1, Math.floor((rect.left - clip.x) * scaleX)); x < endX; x++) {
              // The paint is the same at each pixel of a solid part. It changes at the edge of a glyph.
              if (covered(target, x, y)) continue;
              const i = (y * width + x) * 4, level = strength(i);
              if (level < 60 || ![-1, 0, 1].every(dy => [-1, 0, 1].every(dx => Math.abs(strength(((y + dy) * width + x + dx) * 4) - level) <= 2))) continue;
              const shown = [hidden[i], hidden[i + 1], hidden[i + 2]], background = target.gradient || target.twin ? beside(x, y) : shown;
              if (!background) continue;
              const foreground = target.gradient ? shown : background.map((channel, index) => channel * (1 - target.alpha) + (black[i + index] + (white[i + index] - black[i + index]) * target.color[index] / 255) * target.alpha);
              found.push({ ratio: ratioOf(background, foreground), foreground, background, letter: `${line}:${Math.floor(x / scaleX * 2 / (rect.bottom - rect.top))}` });
            }
          }
          return found;
        };
        return targets.flatMap((target): Result[] => {
          type Sample = { ratio: number; foreground: number[]; background: number[] };
          const samples: Sample[] = [], around: Sample[] = [], drift: Sample[] = [];
          const known = new Map<number, Sample>();
          const painted = (i: number) => Math.min(white[i] - black[i], white[i + 1] - black[i + 1], white[i + 2] - black[i + 2]);
          const sampleOf = (data: Uint8ClampedArray, i: number) => {
            const key = data[i] << 16 | data[i + 1] << 8 | data[i + 2];
            let sample = known.get(key);
            if (!sample) {
              const background = [data[i], data[i + 1], data[i + 2]], alpha = target.color[3] / 255;
              const foreground = background.map((channel, index) => target.color[index] * alpha + channel * (1 - alpha));
              known.set(key, sample = { ratio: ratioOf(background, foreground), foreground, background });
            }
            return sample;
          };
          let strongest = 0, seen = 0, moved = 0;
          for (const rect of target.rects) {
            const endX = Math.min(width, Math.ceil((rect.right - clip.x) * scaleX)), endY = Math.min(height, Math.ceil((rect.bottom - clip.y) * scaleY));
            for (let y = Math.max(0, Math.floor((rect.top - clip.y) * scaleY)); y < endY; y++) for (let x = Math.max(0, Math.floor((rect.left - clip.x) * scaleX)); x < endX; x++) {
              if (covered(target, x, y)) continue;
              const i = (y * width + x) * 4;
              // A background that moves has no single contrast ratio.
              // The browser can scale a photo with a small difference between two captures.
              const change = Math.max(...[0, 1, 2].map(channel => Math.abs(hidden[i + channel] - again[i + channel])));
              if (change > 24) return [{ index: target.index, status: 'moving', ratio: 0, foreground: '', background: '' }];
              seen++;
              // A slow background changes a few pixels a little. The other pixels give the result.
              const paint = painted(i);
              if (change > 4) {
                moved++;
                if (paint > 25) { strongest = Math.max(strongest, paint); drift.push(sampleOf(hidden, i), sampleOf(again, i)); }
                continue;
              }
              const beside = paint <= 2 && (x > 1 && painted(i - 8) > 25 || x < width - 2 && painted(i + 8) > 25);
              if (paint <= 25 && !beside) continue;
              strongest = Math.max(strongest, paint);
              (beside ? around : samples).push(sampleOf(hidden, i));
            }
          }
          // The four captures must show about the same background. A shape that moves keeps the same shades. A background that changes its color does not.
          const background = () => {
            const ranges = [hidden, again].map(() => [255, 255, 255, 0, 0, 0]);
            let steady = true;
            for (const rect of target.rects) {
              const endX = Math.min(width, Math.ceil((rect.right - clip.x) * scaleX)), endY = Math.min(height, Math.ceil((rect.bottom - clip.y) * scaleY));
              for (let y = Math.max(0, Math.floor((rect.top - clip.y) * scaleY)); y < endY; y++) for (let x = Math.max(0, Math.floor((rect.left - clip.x) * scaleX)); x < endX; x++) {
                if (covered(target, x, y)) continue;
                const i = (y * width + x) * 4;
                for (let channel = 0; channel < 3; channel++) {
                  const at = i + channel, share = (white[at] - black[at]) / 255;
                  steady &&= Math.abs(black[at] - (1 - share) * hidden[at]) <= 26;
                  for (const [index, data] of [hidden, again].entries()) { ranges[index][channel] = Math.min(ranges[index][channel], data[at]); ranges[index][channel + 3] = Math.max(ranges[index][channel + 3], data[at]); }
                }
              }
            }
            return { steady, moves: ranges[0].every((value, index) => Math.abs(value - ranges[1][index]) <= 2) };
          };
          // A pale shape can move slowly behind the text. The result is clear when it is the same on each shade, with a margin for the shades between two captures.
          const onEachShade = (): Result[] => {
            const shades = [...samples, ...drift].sort((a, b) => a.ratio - b.ratio), required = value.required[target.index], worst = shades[0], best = shades.at(-1);
            const plain = !target.exact && !target.gradient && !target.twin && !target.glow && !target.halo && !target.alone && !target.buried && strongest >= 230 * target.opacity;
            const { steady, moves } = background();
            const status = !plain || shades.length < 8 || !steady ? 'moving' : worst.ratio >= required * 1.1 && moves ? 'passed' : best!.ratio < required * .95 && worst.ratio >= 1.1 ? 'failed' : 'moving';
            return [status === 'moving' ? { index: target.index, status, ratio: 0, foreground: '', background: '' }
              : { index: target.index, status, ratio: Math.floor(worst.ratio * 100) / 100, foreground: css(worst.foreground), background: css(worst.background) }];
          };
          if (moved > seen / 20) return onEachShade();
          const unmeasured = (status: 'thin' | 'passed'): Result[] => [{ index: target.index, status, ratio: 0, foreground: '', background: '' }];
          // Less than 5% of the paint of the text is not visible.
          if (target.buried && scale === 1) return target.rects.every(rect => {
            const endX = Math.min(width, Math.ceil((rect.right - clip.x) * scaleX)), endY = Math.min(height, Math.ceil((rect.bottom - clip.y) * scaleY));
            for (let y = Math.max(0, Math.floor((rect.top - clip.y) * scaleY)); y < endY; y++) for (let x = Math.max(0, Math.floor((rect.left - clip.x) * scaleX)); x < endX; x++)
              if (painted((y * width + x) * 4) > 12) return false;
            return true;
          }) ? unmeasured('passed') : [];
          if (target.tucked && !strongest && !samples.length && target.nodes.length && target.nodes.every(node => node.isConnected)) return unmeasured('passed');
          // The page created the text again between two captures.
          if (samples.length < 8 && target.renewed && scale === 1) return [{ index: target.index, status: 'moving', ratio: 0, foreground: '', background: '' }];
          if (samples.length < 8) return [];
          // Each still text has pixels beside its glyphs that do not change. Without them, the background moved between two captures and came back.
          if (!around.length && strongest >= 230 * target.opacity) { const [result] = onEachShade(); if (result.status !== 'moving') return [result]; }
          // Thin glyphs do not fill a pixel. A larger capture shows if the text is thin or covered.
          if (target.exact || target.gradient || target.twin || strongest < 230 * target.opacity || target.unclear) {
            if (scale === 1) return unmeasured('thin');
            const solid = exactSamples(target);
            if (!solid.length) return unmeasured('thin');
            solid.sort((a, b) => a.ratio - b.ratio);
            // One part of a photo or a gradient can be close to the text color. Report the text when a large part of it is hard to read.
            const required = value.required[target.index], part = solid[Math.floor((solid.length - 1) * (target.gradient ? .25 : .5))];
            // A pattern can put small spots behind the text. The text is readable when less than 10% of it is on these spots, most letters do not touch them, and no two letters side by side are mostly on them.
            const spotted = () => {
              const letters = new Map<string, number[]>();
              for (const { ratio, letter } of solid) { const count = letters.get(letter) ?? [0, 0]; count[ratio < required ? 0 : 1]++; letters.set(letter, count); }
              const touched = [...letters.values()].filter(([hard]) => hard > 0).length;
              return solid[Math.floor((solid.length - 1) * .1)].ratio >= required && touched * 3 <= letters.size && ![...letters].some(([letter, [hard, clear]]) => {
                const [line, place] = letter.split(':').map(Number), next = letters.get(`${line}:${place + 1}`);
                return hard > clear && !!next && next[0] > next[1];
              });
            };
            const status = part.ratio < required ? 'failed' : solid[Math.floor((solid.length - 1) * (target.gradient ? .1 : .02))].ratio >= required || spotted() ? 'passed' : null;
            return status && !(status === 'failed' && (target.alone || target.unclear)) ? [{ index: target.index, status, ratio: Math.floor(part.ratio * 100) / 100, foreground: css(part.foreground), background: css(part.background) }] : [];
          }
          if ((target.glow || target.halo) && around.length < 8) return [];
          for (const list of [samples, around]) list.sort((a, b) => a.ratio - b.ratio);
          const at = (share: number, list = target.glow ? around : samples) => list[Math.floor((list.length - 1) * share)];
          const required = value.required[target.index];
          // Report the part that fails when most of the text is readable.
          const share = at(.25).ratio < required ? .25 : .1, worst = at(share);
          const result = { index: target.index, ratio: Math.floor(worst.ratio * 100) / 100, foreground: css(worst.foreground), background: css(worst.background) };
          // Text with the color of its background is hidden on purpose or has another paint source. Text that is faint everywhere, but not the same color, is a problem.
          const clearest = at(.9).ratio, shown = worst.ratio >= 1.1 || clearest >= 1.03 && clearest < required;
          if (at(.02).ratio >= required && (!target.halo || at(.02, around).ratio >= required)) return [{ ...result, status: 'passed' }];
          if (target.halo) return [];
          // A copy of the text behind itself does not make the text hard to read. The pixels beside the glyphs must fail too.
          if (!target.alone && worst.ratio < required && shown && around.length && at(share, around).ratio < required) return [{ ...result, status: 'failed' }];
          // A close capture can show that the text is readable. It cannot show a problem that the first capture did not show.
          target.unclear = true;
          return scale === 1 ? unmeasured('thin') : [];
        });
      }, { band, images, scale });
    };
    results.push(...(await state.evaluate(value => value.behind)).map((index): Result => ({ index, status: 'behind', ratio: 0, foreground: '', background: '' })));
    const clips = await state.evaluate(value => value.bands.map(band => band.clip));
    for (const [band, clip] of clips.entries()) {
      if (performance.now() - start > timeLimit) break;
      results.push(...await measureBand(band, clip, 1));
    }
    // Text that shares its place with other text needs its own capture. That capture can only show that the text is readable or not visible.
    const crowded = await state.evaluate(value => value.crowded);
    results.push(...crowded.filter(index => !results.some(result => result.index === index)).map((index): Result => ({ index, status: 'moving', ratio: 0, foreground: '', background: '' })));
    // Measure thin text at a larger scale. Measure moving text again, because the page can create the text again after the first capture.
    for (const statuses of [['thin', 'moving'], ['thin']]) {
      const again = statuses.flatMap(status => results.filter(result => result.status === status).map(result => result.index));
      if (!again.length) break;
      const clips = await state.evaluate((value, { indexes, largest }) => value.near(indexes, largest), { indexes: again, largest: solidPixels / solidScale ** 2 });
      const order = [...clips.entries()].sort(([, a], [, b]) => Math.min(...a.indexes.map(index => again.indexOf(index))) - Math.min(...b.indexes.map(index => again.indexOf(index))));
      for (const [band, { clip, indexes }] of order) {
        if (performance.now() - start > timeLimit) break;
        const area = clip.width * clip.height, small = area * solidScale ** 2 <= solidPixels, first = statuses.length > 1;
        const scale = first && !small ? closeScale : solidScale;
        // Small text already had the larger scale. A large area at this scale takes too long.
        if (!first && small || area * scale ** 2 > bandPixels) continue;
        const next = await measureBand(band, clip, scale);
        for (const index of indexes) results.splice(results.findIndex(result => result.index === index), 1);
        results.push(...next);
      }
    }
    // Text outside the visible part of a panel gets the result of the visible text, when all of that text has the same result.
    const seen = results.length;
    results.push(...await state.evaluate((value, results) => {
      return [...value.targets, ...value.beyond].filter(target => target.away && !results.some(result => result.index === target.index && result.status === 'failed')).flatMap((target): Result[] => {
        const peers = value.targets.filter(other => other.panel === target.panel && !other.away && other.opacity === target.opacity && value.required[other.index] === value.required[target.index] && other.color.join() === target.color.join());
        const judged = peers.map(peer => results.find(result => result.index === peer.index));
        // The hidden text fails too, when each of several texts with its color fails in the same panel.
        if (peers.length > 2 && judged.every(result => result?.status === 'failed')) return [{ ...judged.reduce((a, b) => a!.ratio >= b!.ratio ? a : b)!, index: target.index }];
        const same = peers.length ? null : value.fails(target);
        if (same) return [{ index: target.index, status: 'failed', ratio: same.ratio, foreground: same.foreground, background: same.background }];
        const readable = judged.every(result => result?.status === 'passed');
        return readable && (peers.length || value.agrees(target)) ? [{ index: target.index, status: 'passed', ratio: 0, foreground: '', background: '' }] : [];
      });
    }, results));
    // The glyphs of other text are not the background. The pixels cannot show a problem where another text crosses this text.
    const failed = results.slice(0, seen).filter(result => result.status === 'failed').map(result => result.index);
    const crossed = failed.length ? await state.evaluate(({ targets }, { failed, tools }) => {
      const { visible, textRects, parent, descendants, opacityOf } = tools.visibility;
      type Box = { left: number; top: number; right: number; bottom: number };
      const shown = (el: Element) => {
        const boxes: Box[] = [];
        for (let node: Element | null = el; node && node !== document.body && node !== document.documentElement; node = parent(node)) if (getComputedStyle(node).overflow !== 'visible') boxes.push(node.getBoundingClientRect());
        return (line: Box) => boxes.reduce((a, b) => ({ left: Math.max(a.left, b.left), top: Math.max(a.top, b.top), right: Math.min(a.right, b.right), bottom: Math.min(a.bottom, b.bottom) }), line);
      };
      const paints = (el: Element) => {
        return opacityOf(el) > .1 && !/^rgba\(.*, 0\)$/.test(getComputedStyle(el).webkitTextFillColor);
      };
      const checked = targets.filter(target => failed.includes(target.index) && target.nodes.every(node => node.isConnected)), found = new Set<number>();
      for (const el of descendants(document.body)) {
        if (![...el.childNodes].some(node => node.nodeType === Node.TEXT_NODE && node.textContent?.trim())) continue;
        const lines = textRects(el).map(({ left, top, right, bottom }) => ({ left: left + scrollX, top: top + scrollY, right: right + scrollX, bottom: bottom + scrollY }));
        const meets = (a: Box, b: Box) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 2 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > Math.min(a.bottom - a.top, b.bottom - b.top) / 2;
        const near = checked.filter(target => !found.has(target.index) && !target.nodes.some(node => node.parentElement === el) && target.rects.some(rect => lines.some(line => meets(line, rect))));
        if (!near.length || !visible(el) || !paints(el)) continue;
        const clip = shown(el), painted = textRects(el).map(clip).map(({ left, top, right, bottom }) => ({ left: left + scrollX, top: top + scrollY, right: right + scrollX, bottom: bottom + scrollY }));
        for (const target of near) if (target.rects.some(rect => painted.some(line => meets(line, rect)))) found.add(target.index);
      }
      return [...found];
    }, { failed, tools }) : [];
    for (const index of crossed) results.splice(results.findIndex(result => result.index === index && result.status === 'failed'), 1);
  } finally {
    await state.dispose();
  }
  return results.filter(result => result.status === 'passed' || result.status === 'failed' || result.status === 'behind');
}
