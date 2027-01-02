import type { Frame, JSHandle, Page } from 'playwright';
import { finding } from './report.js';
import { withTextCapture, type Clip, type TextTools } from './capture.js';
import type { Finding } from './types.js';

// One capture holds at most this many device pixels.
const bandPixels = 8_640_000, maximumBands = 8;
// The time for a capture does not depend on its size. An empty area up to this limit costs less time than another capture. The browser cannot capture more than 16384 pixels in one direction.
const emptyPixels = 2_160_000, longestSide = 16_000;
// Slow pages keep the remaining findings unresolved instead of exceeding the page-check timeout.
// A slow page gets more time for its captures. The page check needs the last part of its time to finish the report.
const timeLimit = 8000, lastPart = 1500;
// A layer or a faded group changes the painted text color. A capture at the larger scale shows the solid part of small glyphs.
const closeScale = 3, solidScale = 8, solidPixels = 2_160_000;

// Text that already has a finding.
interface Reported { selector: string; failed: boolean; ratio: number; foreground: string; background: string }

// No capture starts after `until`. After `last`, the measurement stops.
interface Limits { until: number; last: number }
interface Result { index: number; status: 'passed' | 'failed' | 'thin' | 'moving' | 'behind' | 'absent' | 'unseen' | 'stale' | 'blank'; ratio: number; foreground: string; background: string }

// The result of the work, or null when the work is not ready in time.
async function before<Value>(time: number, work: Promise<Value>): Promise<Value | null> {
  if (time === Infinity) return work;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try { return await Promise.race([work, new Promise<null>(resolve => { timer = setTimeout(() => resolve(null), Math.max(0, time - performance.now())); })]); }
  finally {
    clearTimeout(timer);
    // The page can close before a late capture ends.
    work.catch(() => {});
  }
}

// The element that paints the text, also for generated text.
const elementOf = ({ selector }: Finding) => selector.replace(/::(?:before|after)$/, '');

// Measure text whose background has no computed color, such as gradients, images, and overlapping layers.
export async function measureTextContrast(page: Page | Frame, findings: Finding[], deadline = Infinity): Promise<Finding[]> {
  const pending = findings.filter(item => item.rule === 'text-contrast' && item.status === 'unresolved' && item.requiredContrastRatio && !/::(?!before$|after$)/.test(item.selector));
  // Frames have no screenshot API.
  if (!pending.length || !('screenshot' in page)) return findings;
  const last = deadline - lastPart, until = Math.min(performance.now() + timeLimit, last);
  const results = await withTextCapture(page, async (tools, take) => {
    const reported = findings.filter(item => item.rule === 'text-contrast').map(({ selector, status, contrastRatio = 0, foreground = '', background = '' }) => ({ selector, failed: status === 'failed', ratio: contrastRatio, foreground: String(foreground), background: String(background) }));
    const first = await measureSteady(tools, take, pending, reported, { until, last }), behind = first.filter(result => result.status === 'behind').map(result => result.index);
    if (!behind.length) return first;
    // The text behind an open dialog is measured as it looks after the dialog closes. Text under a see-through button is measured as it looks after the user scrolls.
    await tools.evaluate(({ visibility, painter }, selectors) => {
      const { resolveSelector, ownTextRects, modalLayer, floatingLayer, linePoints, openModals, selector } = visibility, modals = openModals(), layers = new Set(modals);
      for (const el of selectors.map(resolveSelector)) if (el) for (const line of [...ownTextRects(el), ...el.matches('input, textarea') ? [el.getBoundingClientRect()] : []]) {
        for (const node of document.elementsFromPoint((line.left + line.right) / 2, (line.top + line.bottom) / 2)) if (modalLayer(node, el, modals)) layers.add(node);
        for (const node of linePoints(line).flat()) { const layer = floatingLayer(node, el); if (layer) layers.add(layer); }
      }
      painter.hide([...layers].map(selector));
    }, behind.map(index => elementOf(pending[index])));
    const second = await measureTargets(tools, take, behind.map(index => pending[index]), reported, { until, last });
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

// A script can fade text during the captures. The painted color is then not the color that the page gives. A page can also draw a part late and move the text to another place.
async function measureSteady(tools: JSHandle<TextTools>, take: (clip: Clip, scale?: number) => Promise<string>, pending: Finding[], reported: Reported[], limits: Limits): Promise<Result[]> {
  const look = (items: Finding[], settle: boolean) => tools.evaluate(async ({ visibility }, { selectors, settle }) => {
    const { resolveSelector, settleOpacity, opacityOf } = visibility;
    const fades = settle ? await settleOpacity(selectors.map(resolveSelector).filter(el => el !== null)) : null;
    return selectors.map(resolveSelector).map(el => {
      const box = el?.getBoundingClientRect();
      return { opacity: el ? opacityOf(el) : 0, fades: !!el && !!fades?.get(el), place: box ? [box.left + scrollX, box.top + scrollY] : [] };
    });
  }, { selectors: items.map(elementOf), settle });
  // A lazy image outside the window has not started to load. The browser loads it when a user scrolls there. Load it now when it is behind this text.
  // Text over an image that does not load stays unresolved.
  const waiting = await tools.evaluate(async ({ visibility }, { selectors, wait }) => {
    const boxes = selectors.map(visibility.resolveSelector).map(el => el?.getBoundingClientRect());
    const over = (box: DOMRect | undefined, image: Element) => { const { left, top, right, bottom } = image.getBoundingClientRect(); return !!box && box.left < right && box.right > left && box.top < bottom && box.bottom > top; };
    const images = [...document.images].filter(image => image.loading === 'lazy' && !image.complete && boxes.some(box => over(box, image)));
    if (!images.length) return [];
    const missing = new Set(images);
    const loaded = images.map(image => new Promise<void>(resolve => {
      image.addEventListener('load', () => { missing.delete(image); resolve(); }, { once: true });
      image.addEventListener('error', () => resolve(), { once: true });
    }));
    for (const image of images) image.loading = 'eager';
    await Promise.race([Promise.all(loaded), new Promise(resolve => setTimeout(resolve, wait))]);
    for (const image of images) image.loading = 'lazy';
    return boxes.flatMap((box, index) => [...missing].some(image => over(box, image)) ? [index] : []);
  }, { selectors: pending.map(elementOf), wait: Math.max(0, Math.min(1500, limits.until - performance.now())) });
  // The first capture outside the window can draw parts that the browser skipped before. The text below these parts then moves. A capture of one pixel does this before the check reads the places.
  const lowest = await tools.evaluate(({ visibility }, selectors) => {
    const bottoms = selectors.map(visibility.resolveSelector).map(el => el?.getBoundingClientRect().bottom ?? 0), last = Math.max(...bottoms);
    return last > innerHeight ? Math.min(last + scrollY, document.documentElement.scrollHeight) : 0;
  }, pending.map(elementOf));
  if (lowest) {
    // On a large page, a capture before the browser draws its next frames can wait for more than two seconds.
    await tools.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    await take({ x: 0, y: Math.floor(lowest) - 1, width: 1, height: 1 });
  }
  const results: Result[] = [];
  let left = pending.map((_, index) => index).filter(index => !waiting.includes(index));
  for (let attempt = 0; attempt < 2 && left.length; attempt++) {
    const items = left.map(index => pending[index]), before = await look(items, true);
    const next = await measureTargets(tools, take, items, reported, limits);
    const after = await look(items, false);
    // The captures still show the text after a move of less than half a line. Text that moves all the time keeps its second result.
    const steady = (index: number) => !before[index].fades && Math.abs(before[index].opacity - after[index].opacity) <= .004 &&
      (attempt > 0 || before[index].place.every((value, side) => Math.abs(value - after[index].place[side]) <= 8));
    results.push(...next.filter(result => steady(result.index)).map(result => ({ ...result, index: left[result.index] })));
    left = left.filter((_, index) => !steady(index));
  }
  return results;
}

async function measureTargets(tools: JSHandle<TextTools>, take: (clip: Clip, scale?: number) => Promise<string>, pending: Finding[], reported: Reported[], { until, last }: Limits): Promise<Result[]> {
  const state = await tools.evaluateHandle(({ visibility, painter }, { selectors, required, reported, bandPixels, maximumBands, emptyPixels, longestSide }) => {
    painter.clear();
    const { copies, resolveSelector, ownTextNodes, ownTextRects, parent, identityFilter } = visibility, modals = visibility.openModals();
    const context = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    type Target = { panel: Element | null; away: boolean; buried: boolean; index: number; nodes: Node[]; root: Node; field: string; soft: string; color: number[]; alpha: number; opacity: number; glow: boolean; halo: boolean; sharp: boolean; shades: number[][]; exact: boolean; gradient: boolean; twin: boolean; tucked: boolean; leaves: number[] | null; readable: boolean; alone: boolean; single: boolean; renewed: boolean; unclear: boolean; covers: { left: number; top: number; right: number; bottom: number }[]; rects: { left: number; top: number; right: number; bottom: number }[]; top: number; bottom: number };
    // Text outside the window has no pixels. It can only get the result of other text in its panel.
    const targets: Target[] = [], beyond: Target[] = [], behind: number[] = [], hidden: number[] = [], sunk = new Set<number>(), gone = new Set<Node>();
    // A user can scroll a wide page sideways to its other text.
    const root = document.documentElement, cuts = [root, document.body].some(box => /^(?:hidden|clip)$/.test(getComputedStyle(box).overflowX));
    const pageWidth = cuts ? root.clientWidth : Math.max(root.clientWidth, Math.min(root.scrollWidth, 4000));
    const density = devicePixelRatio ** 2;
    const fits = ({ width, height }: { width: number; height: number }) => width * height * density <= bandPixels && height * devicePixelRatio <= longestSide;
    const images = [...document.images].filter(image => !image.complete).map(image => image.getBoundingClientRect());
    const supported = painter.supported && !!context;
    const ownPaint = (node: Element) => [undefined, '::before', '::after'].some(pseudo => { const paint = getComputedStyle(node, pseudo); return paint.backgroundImage !== 'none' || !/^rgba\(.*, 0\)$/.test(paint.backgroundColor); });
    // An icon before the text can be the background of generated content. It takes its own place in the line, so it is not behind the text.
    const paintsBehind = (node: Element) => [undefined, '::before', '::after'].some(pseudo => {
      const paint = getComputedStyle(node, pseudo), { display, position, float, transform, translate } = paint;
      if (paint.backgroundImage === 'none' && /^rgba\(.*, 0\)$/.test(paint.backgroundColor)) return false;
      return !pseudo || display !== 'inline-block' || position !== 'static' || float !== 'none' || transform !== 'none' || translate !== 'none' || ['Left', 'Right', 'Top', 'Bottom'].some(side => parseFloat(paint.getPropertyValue(`margin-${side.toLowerCase()}`)) < 0);
    });
    // A gradient with one opaque color paints like a background color. Tooltips use it to leave space for an arrow.
    const paintedAreas = (style: CSSStyleDeclaration, box: DOMRect) => {
      if (!style.backgroundImage.includes('linear-gradient(') || ['Top', 'Right', 'Bottom', 'Left'].some(side => parseFloat(style.getPropertyValue(`border-${side.toLowerCase()}-width`)) > 0) || !/^(?:none|matrix\(1, 0, 0, 1, .*\))$/.test(style.transform)) return [];
      const list = (value: string) => value.split(/, (?![^(]*\))/);
      const images = style.backgroundImage.split(/, (?=(?:[a-z-]+-gradient|url)\()/), sizes = list(style.backgroundSize), xs = list(style.backgroundPositionX), ys = list(style.backgroundPositionY), clips = list(style.backgroundClip);
      const length = (value: string, base: number) => value === 'auto' ? base : parseFloat(/(-?[\d.]+)%/.exec(value)?.[1] ?? '0') / 100 * base + parseFloat(/(?:^|[+-] )-?[\d.]+px/.exec(value)?.[0].replace(' ', '') ?? '0');
      return images.flatMap((image, index) => {
        if (!/^linear-gradient\((?:[\d.]+deg, )?(rgb\([^)]*\)), \1\)$/.test(image) || clips[index % clips.length] !== 'border-box') return [];
        const [wide, high = 'auto'] = sizes[index % sizes.length].split(/ (?![^(]*\))/);
        if (/cover|contain/.test(wide)) return [];
        const width = length(wide, box.width), height = length(high, box.height);
        const left = box.left + length(xs[index % xs.length], box.width - width), top = box.top + length(ys[index % ys.length], box.height - height);
        return [{ left, top, right: left + width, bottom: top + height }];
      });
    };
    // The page finds a web component at a point, and not the parts inside it.
    const pageElement = (el: Element): Element => { const root = el.getRootNode(); return root instanceof ShadowRoot ? pageElement(root.host) : el; };
    const pinned = (el: Element) => { for (let node: Element | null = el; node; node = parent(node)) if (/^(?:fixed|sticky)$/.test(getComputedStyle(node).position)) return true; return false; };
    const meets = (a: DOMRect, b: DOMRect) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
    const moving = [...document.querySelectorAll('[style*="fixed"]')].flatMap(photo => {
      for (let place = getComputedStyle(photo).position === 'fixed' ? parent(photo) : null; place; place = parent(place)) { const { position, zIndex } = getComputedStyle(place); if (position !== 'static' && position !== 'fixed' && parseFloat(zIndex) < 0) return [{ photo, place }]; }
      return [];
    });
    // Generated text in the flow is in the lines of its element. The place of positioned text comes from its computed style.
    const range = document.createRange();
    const generatedRects = (el: Element, pseudo: string) => {
      const style = getComputedStyle(el, pseudo);
      if (style.transform !== 'none' && style.transform !== 'matrix(1, 0, 0, 1, 0, 0)' || style.float !== 'none' || style.position === 'fixed') return [];
      if (style.position !== 'absolute') {
        // The other content of the element starts after ::before and ends before ::after.
        const shown = (rect: DOMRect) => rect.width > 0 && rect.height > 0;
        range.selectNodeContents(el);
        const boxes = [...el.getClientRects()].filter(shown), content = [...range.getClientRects()].filter(shown);
        if (!content.length || !boxes.length) return boxes;
        const first = pseudo === '::before', box = first ? boxes[0] : boxes.at(-1)!, next = first ? content[0] : content.at(-1)!;
        const inline = first ? next.left - box.left : box.right - next.right, block = first ? next.top - box.top : box.bottom - next.bottom;
        if (getComputedStyle(el).direction !== 'ltr') return [];
        const rect = /^(?:inline|inline-block|inline-flex)$/.test(style.display) || getComputedStyle(el).display.includes('flex')
          ? new DOMRect(first ? box.left : next.right, next.top, inline, next.height) : new DOMRect(box.left, first ? box.top : next.bottom, box.width, block);
        return shown(rect) ? [rect] : [];
      }
      if (!(el instanceof HTMLElement) || getComputedStyle(el).position === 'static') return [];
      const box = el.getBoundingClientRect(), px = (name: string) => parseFloat(style.getPropertyValue(name)) || 0, border = style.boxSizing === 'border-box';
      const extra = (sides: string[]) => border ? 0 : sides.reduce((sum, side) => sum + px(`padding-${side}`) + px(`border-${side}-width`), 0);
      if (Math.abs(el.offsetWidth - box.width) > 1) return [];
      return [new DOMRect(box.left + el.clientLeft + px('left') + px('margin-left'), box.top + el.clientTop + px('top') + px('margin-top'), px('width') + extra(['left', 'right']), px('height') + extra(['top', 'bottom']))].filter(rect => rect.width > 0 && rect.height > 0);
    };
    // A filter changes each color of the page. The browser gives the changed color of the text. The captures need black and white that stay black and white.
    const filtered = (color: string, filter: string): number[] => {
      context!.clearRect(0, 0, 1, 1);
      context!.filter = filter;
      context!.fillStyle = color;
      context!.fillRect(0, 0, 1, 1);
      context!.filter = 'none';
      return [...context!.getImageData(0, 0, 1, 1).data].slice(0, 3);
    };
    const keepsEnds = (filter: string) => /^(?:(?:brightness|contrast|grayscale|hue-rotate|saturate|sepia)\([^()]*\)\s*)+$/.test(filter) && filtered('#000', filter).every(value => value <= 2) && filtered('#fff', filter).every(value => value >= 253);
    for (const [index, selector] of selectors.entries()) {
      // Generated text has no text node. A style rule repaints it.
      const pseudo = selector.match(/::(?:before|after)$/)?.[0];
      const el = supported ? resolveSelector(pseudo ? selector.slice(0, -pseudo.length) : selector) : null;
      if (!(el instanceof HTMLElement) ) continue;
      const generated = pseudo ? generatedRects(el, pseudo) : [];
      // The backdrop of an open modal dialog changes the pixels of the page behind it. Measure this text again without the dialog.
      const field = el.matches('input, textarea, select') ? [el.getBoundingClientRect()] : generated;
      if ([...field, ...ownTextRects(el)].some(line => {
        const stack = document.elementsFromPoint((line.left + line.right) / 2, (line.top + line.bottom) / 2), own = stack.indexOf(pageElement(el));
        return own > 0 && stack.slice(0, own).some(node => visibility.modalLayer(node, el, modals)) ||
          visibility.linePoints(line).some(stack => stack.slice(0, Math.max(0, stack.indexOf(pageElement(el)))).some(node => visibility.floatingLayer(node, el)));
      })) { behind.push(index); continue; }
      // The text of a field has no text node. Its placeholder has a style of its own.
      // A closed select also shows one line that no range can reach.
      const input = el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement && !el.multiple && el.size < 2 ? el : null;
      if (input && Math.abs(input.offsetWidth - input.getBoundingClientRect().width) > 1) continue;
      const placeholder = input?.matches(':placeholder-shown');
      const style = getComputedStyle(el, pseudo ?? (placeholder ? '::placeholder' : undefined));
      const fieldBox = () => {
        const { left, top } = el.getBoundingClientRect(), box = getComputedStyle(el), px = (name: string) => parseFloat(box.getPropertyValue(name));
        const x = left + input!.clientLeft + px('padding-left'), y = top + input!.clientTop + px('padding-top');
        // The field can hold a key hint or an icon beside its text.
        const { textAlign, direction, letterSpacing, wordSpacing, font, textTransform } = style, simple = input instanceof HTMLInputElement && input.type !== 'password' && /^(?:start|left)$/.test(textAlign) && direction === 'ltr' && letterSpacing === 'normal' && wordSpacing === '0px' && textTransform === 'none';
        if (simple) context!.font = font;
        const width = input!.clientWidth - px('padding-left') - px('padding-right');
        return [new DOMRect(x, y, simple ? Math.min(width, Math.ceil(context!.measureText(input instanceof HTMLInputElement ? input.value || input.placeholder : '').width) + 2) : width, input!.clientHeight - px('padding-top') - px('padding-bottom'))];
      };
      // A cell can cut its text at an ellipsis. The next cell starts there. Measure only the part that shows.
      const cut = (lines: DOMRect[]) => {
        let shown = lines;
        for (let node: Element | null = el; node; node = parent(node)) {
          const { overflowX, overflowY, display, position } = getComputedStyle(node), box = node.getBoundingClientRect(), clips = /^(?:hidden|clip)$/;
          if (node.matches('html, body')) break;
          if (!/^(?:inline|contents)$/.test(display)) shown = shown.map(line => {
            const x = clips.test(overflowX), y = clips.test(overflowY), left = x ? Math.max(line.left, box.left) : line.left, top = y ? Math.max(line.top, box.top) : line.top;
            return new DOMRect(left, top, Math.max(0, (x ? Math.min(line.right, box.right) : line.right) - left), Math.max(0, (y ? Math.min(line.bottom, box.bottom) : line.bottom) - top));
          });
          if (/^(?:absolute|fixed)$/.test(position)) break;
        }
        shown = shown.filter(line => line.width > 0 && line.height > 0);
        return shown.length ? shown : lines;
      };
      const lines = pseudo ? generated : input ? fieldBox() : cut(ownTextRects(el));
      // A photo that a script moves behind the text comes to its place only when the page scrolls there.
      if (moving.some(({ photo, place }) => !place.contains(el) && lines.some(line => meets(place.getBoundingClientRect(), line) && !meets(photo.getBoundingClientRect(), line)))) continue;
      // The computed text color must be the painted color.
      // A thin glow in the text color makes the glyphs heavier. The background is measured beside the glyphs, where the glow does not reach.
      const glow = style.textShadow.match(/^(rgba?\([^)]*\)) 0px 0px (?:0(?:\.\d+)?|1)px$/)?.[1] === style.webkitTextFillColor;
      // An outline in another color is a part of the background. The text passes only when it is readable on the outline and beside it.
      // A faint shadow stays in each capture, so the measured background includes it.
      const shadows = style.textShadow.match(/rgba?\([^)]*\)/g) ?? [];
      // A sharp shadow on one side is not an outline. The other sides of the glyphs touch the background. axe also ignores this shadow.
      const oneSide = /^rgba?\([^)]*\) (?:0px -?(?:[01](?:\.\d+)?|2)px|-?(?:[01](?:\.\d+)?|2)px 0px) 0px$/.test(style.textShadow);
      const faint = oneSide || shadows.length > 0 && shadows.every(shadow => { const alpha = /^rgba\(.*, ([\d.]+)\)$/.exec(shadow); return !!alpha && parseFloat(alpha[1]) <= .3; });
      // A gradient clipped to transparent text gives each part of the glyphs its own color.
      const gradient = style.backgroundClip.split(', ').every(clip => clip === 'text') && style.backgroundImage !== 'none' && (style.textShadow === 'none' || faint) && /^rgba\(.*, 0\)$/.test(style.webkitTextFillColor);
      // Each other shadow is also a part of the background.
      // A soft glow in the text color is a decoration. The captures leave it out, and the background beyond the glow gives the contrast.
      const ink = /^rgb\(([^)]*)\)$/.exec(style.webkitTextFillColor)?.[1], soft = !glow && !faint && !input && !pseudo && !!ink && shadows.length > 0 && style.textShadow.split(/, (?=rgb)/).every(shadow => shadow.startsWith(`rgba(${ink}, `) && / 0px 0px \d+(?:\.\d+)?px$/.test(shadow)) &&
        shadows.reduce((sum, shadow) => sum + parseFloat(/([\d.]+)\)$/.exec(shadow)?.[1] ?? '1'), 0) <= .5;
      const halo = !glow && !faint && !soft && style.textShadow !== 'none';
      // A hard shadow in the background color can cut a gap in the underline beside each letter. It grows with the text.
      const sharp = halo && style.textShadow.split(/, (?=rgb)/).every(shadow => {
        const offsets = /^rgb\([^)]*\) (-?[\d.]+)px (-?[\d.]+)px 0px$/.exec(shadow)?.slice(1).map(offset => Math.abs(parseFloat(offset)));
        return !!offsets && Math.max(...offsets) <= Math.max(1, parseFloat(style.fontSize) * .16);
      });
      // A soft shadow in a color that is near the text color cannot help, with each font. An unknown color format gives no colors.
      const shades = halo && !sharp && shadows.length === style.textShadow.split(/, (?=[a-z])/).length ? shadows.map(shadow => shadow.match(/[\d.]+/g)!.slice(0, 3).map(Number)) : [];
      let plain = (style.textShadow === 'none' || glow || halo || faint || soft) && parseFloat(style.webkitTextStrokeWidth) === 0 && (gradient || !style.backgroundClip.includes('text')) &&
        (!!input || !!pseudo || ['::first-line', '::first-letter'].every(pseudo => getComputedStyle(el, pseudo).webkitTextFillColor === style.webkitTextFillColor));
      // Opacity fades the text only, when no box inside the faded group paints a background. A mask, such as the faded end of a row, can then only make text lighter.
      // A skip link can wait in a box without a width, or behind the page, until it has focus.
      if (pseudo) plain &&= identityFilter(style.filter) && style.mixBlendMode === 'normal' && style.maskImage === 'none' && parseFloat(style.opacity) >= .3;
      let tucked = false;
      let opacity = placeholder || pseudo ? parseFloat(style.opacity) : 1, ownBackground = !!pseudo && (style.backgroundImage !== 'none' || !/^rgba\(.*, 0\)$/.test(style.backgroundColor)), exact = false, solid = false;
      const filters: string[] = [];
      for (let node: Element | null = el; node && plain; node = parent(node)) {
        const effect = getComputedStyle(node);
        tucked ||= effect.position !== 'static' && parseFloat(effect.zIndex) < 0 || node instanceof HTMLElement && effect.overflowX === 'hidden' && effect.display !== 'inline' && (node.clientWidth < 1 || node.clientHeight < 1);
        ownBackground ||= effect.backgroundImage !== 'none' || !/^rgba\(.*, 0\)$/.test(effect.backgroundColor);
        // The shadow of a solid box is outside this box. It does not change the text in the box.
        const area = node.getBoundingClientRect();
        solid ||= !/^(?:inline|contents)$/.test(effect.display) && [/^rgb\(/.test(effect.backgroundColor) ? area : null, ...paintedAreas(effect, area)].some(box => !!box && lines.every(line => box.left <= line.left && box.right >= line.right && box.top <= line.top && box.bottom >= line.bottom));
        const filter = solid ? effect.filter.replace(/drop-shadow\((?:[^()]|\([^()]*\))*\)/g, '').trim() || 'none' : effect.filter;
        if (effect.display !== 'contents' && parseFloat(effect.opacity) !== 1) {
          opacity *= parseFloat(effect.opacity);
          exact ||= ownBackground;
          if (opacity < .18) plain = false;
        }
        if (effect.textDecorationLine.includes('line-through')) plain = false;
        else if (effect.display !== 'contents' && !identityFilter(filter) && keepsEnds(filter)) { filters.push(filter); plain &&= effect.mixBlendMode === 'normal' && effect.maskImage === 'none'; }
        else plain &&= effect.display === 'contents' || identityFilter(filter) && effect.mixBlendMode === 'normal' && (effect.maskImage === 'none' || !ownBackground);
      }
      if (!plain) continue;
      context!.clearRect(0, 0, 1, 1);
      context!.fillStyle = style.webkitTextFillColor;
      context!.fillRect(0, 0, 1, 1);
      const color = [...context!.getImageData(0, 0, 1, 1).data];
      // A filter can cut off strong colors. The color of see-through text is then not exact.
      if (filters.length && color[3] * opacity < 255) continue;
      for (const filter of filters) color.splice(0, 3, ...filtered(`rgb(${color.slice(0, 3).join()})`, filter));
      const alpha = color[3] / 255;
      color[3] *= opacity;
      // An image that loads later changes the background.
      if (images.some(image => lines.some(line => image.left < line.right && image.right > line.left && image.top < line.bottom && image.bottom > line.top))) continue;
      // An opaque box can hide a part of the text. The border and the shadow of that box are not the background of the other part.
      let twin = false;
      const hit = pageElement(el);
      const above = lines.flatMap(line => [.05, .2, .35, .5, .65, .8, .95].flatMap(part => {
        const stack = document.elementsFromPoint(line.left + (line.right - line.left) * part, (line.top + line.bottom) / 2), own = stack.indexOf(hit);
        // The glyphs of an exact copy below this text are not its background.
        twin ||= stack.slice(own + 1).some(node => copies(node, el));
        return stack.slice(0, Math.max(0, own)).filter(node => !node.contains(hit) && !hit.contains(node));
      }));
      const covers = [...new Set(above)].filter(node => { const box = getComputedStyle(node); return /^rgb\(/.test(box.backgroundColor) && box.opacity === '1'; })
        .map(node => node.getBoundingClientRect()).map(box => ({ left: box.left + scrollX - 4, top: box.top + scrollY - 4, right: box.right + scrollX + 4, bottom: box.bottom + scrollY + 4 }));
      const rects = lines.map(rect => ({ left: rect.left + scrollX, top: rect.top + scrollY, right: rect.right + scrollX, bottom: rect.bottom + scrollY }))
        .filter(rect => rect.right > 0 && rect.bottom > 0 && rect.left < pageWidth);
      const top = Math.min(...rects.map(rect => rect.top)), bottom = Math.max(...rects.map(rect => rect.bottom));
      // Transparent text usually has another paint source.
      if (!color[3] && !gradient || !lines.length || !fits({ width: Math.min(pageWidth, Math.max(...lines.map(line => line.right)) - Math.min(...lines.map(line => line.left))), height: bottom - top })) continue;
      // Text that is scrolled out of a panel has no pixels. It comes into view at the place of the other text of the panel.
      let scroller: Element | null = parent(el), flat = !paintsBehind(el);
      const scrolls = ({ overflowX, overflowY }: CSSStyleDeclaration, box: Element) => /^(?:auto|scroll)$/.test(overflowY) && box.scrollHeight > box.clientHeight || /^(?:auto|scroll)$/.test(overflowX) && box.scrollWidth > box.clientWidth;
      while (scroller && !scrolls(getComputedStyle(scroller), scroller)) { flat &&= !paintsBehind(scroller); scroller = parent(scroller); }
      const view = scroller && flat && !scroller.matches('html, body') ? scroller.getBoundingClientRect() : null;
      // A box outside the panel, such as an arrow at the end of a row, covers the text only until a user scrolls the panel. The same is true for a heading that sticks to the edge of the panel.
      const sticks = (node: Element) => { for (let box: Element | null = node; box && box !== scroller; box = parent(box)) if (getComputedStyle(box).position === 'sticky') return !box.contains(el); return false; };
      const away = !!view && (above.some(node => ownPaint(node) && (!scroller!.contains(node) || sticks(node))) || lines.some(line => line.top < view.top - 1 || line.bottom > view.bottom + 1 || line.left < view.left - 1 || line.right > view.right + 1));
      // A box that moves with the text can hide all of it, such as one fixed bar on another. The pixels show if the text is hidden.
      const over = (test: (node: Element) => boolean) => lines.every(line => [...new Set(above)].some(node => {
        const box = node.getBoundingClientRect();
        return ownPaint(node) && pinned(node) === pinned(el) && box.left <= line.left && box.right >= line.right && box.top <= line.top && box.bottom >= line.bottom && test(node);
      }));
      // The contrast on the nearest box that paints, when that box has one solid color. Text that is scrolled under a fixed column has this contrast when it comes into view.
      const readable = !pseudo && !input && !filters.length && opacity === 1 && (() => {
        for (let node: Element | null = el; node; node = parent(node)) if (paintsBehind(node)) {
          const { backgroundColor, backgroundImage } = getComputedStyle(node), back = backgroundColor.match(/[\d.]+/g)!.map(Number);
          if (backgroundImage !== 'none' || !/^rgb\(/.test(backgroundColor) || ['::before', '::after'].some(part => { const paint = getComputedStyle(node!, part); return paint.content !== 'none' && (paint.backgroundImage !== 'none' || !/^rgba\(.*, 0\)$/.test(paint.backgroundColor)); })) return false;
          const light = (rgb: number[]) => rgb.map(value => { value /= 255; return value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4; }).reduce((sum, value, index) => sum + value * [.2126, .7152, .0722][index], 0);
          const one = light(back), two = light(back.map((channel, index) => channel * (1 - alpha) + color[index] * alpha));
          return (Math.max(one, two) + .05) / (Math.min(one, two) + .05) >= required[index];
        }
        return false;
      })();
      if (readable && scroller && lines.every(line => above.some(node => {
        const box = node.getBoundingClientRect();
        return /^rgb\(/.test(getComputedStyle(node).backgroundColor) && visibility.opacityOf(node) === 1 && box.left <= line.left && box.right >= line.right && box.top <= line.top && box.bottom >= line.bottom && sticks(node);
      }))) { hidden.push(index); gone.add(el); continue; }
      const buried = over(() => true);
      if (buried && over(node => /^rgb\(/.test(getComputedStyle(node).backgroundColor) && visibility.opacityOf(node) >= .95)) sunk.add(index);
      // Text can be behind a drawing that moves with it, or almost fully outside the page. The pixels show if a part of it is visible.
      const drawn = [...new Set(above)].filter(node => (ownPaint(node) || node.matches('canvas, img, video, iframe, svg')) && pinned(node) === pinned(el)).map(node => node.getBoundingClientRect());
      tucked ||= lines.every(line => {
        const left = Math.max(line.left, -scrollX), right = Math.min(line.right, pageWidth - scrollX), top = Math.max(line.top, -scrollY);
        return right - left < (line.right - line.left) / 4 || line.bottom <= top || drawn.some(box => box.left <= left + 1 && box.right >= right - 1 && box.top <= top + 1 && box.bottom >= line.bottom - 1);
      });
      // Long text can go past the side of the box that gives its background.
      const leaves = !pseudo && !input && (() => {
        for (let node: Element | null = el; node && !node.matches('html, body'); node = parent(node)) {
          const box = node.getBoundingClientRect(), { backgroundColor, overflowX, display } = getComputedStyle(node);
          if (/^rgb\(/.test(backgroundColor)) return display !== 'inline' && overflowX === 'visible' && lines.some(line => line.right > box.right + 4 || line.left < box.left - 4) ? backgroundColor.match(/[\d.]+/g)!.map(Number) : null;
        }
        return null;
      })() || null;
      const nodes = ownTextNodes(el);
      if (rects.length || away) (rects.length ? targets : beyond).push({ panel: view ? scroller : null, away, buried, index, nodes, root: el.getRootNode(), soft: soft ? selector.split(' >> ').at(-1)!.replace(/^:scope > /, '') : '', field: pseudo || input ? `${selector}${placeholder ? '::placeholder' : ''}`.split(' >> ').at(-1)!.replace(/^:scope > /, '') : '', color, alpha, opacity, glow, halo, sharp, shades, exact, gradient, readable, twin, tucked, leaves, alone: false, single: false, renewed: false, unclear: false, rects, covers, top, bottom });
    }
    // Text that overlaps other measured text would remove part of its background.
    const crosses = (target: Target, others: Target[]) => others.some(other => other !== target && other.top < target.bottom && other.bottom > target.top && target.rects.some(a => other.rects.some(b => {
      const width = Math.min(a.right, b.right) - Math.max(a.left, b.left), height = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      return width > 0 && height > 0 && width * height > Math.min((a.right - a.left) * (a.bottom - a.top), (b.right - b.left) * (b.bottom - b.top)) / 4;
    })));
    const overlaps = (target: Target) => crosses(target, targets);
    // A box with almost full opacity hides the text below it. These texts share one capture, which is not necessary when such a box covers all of them.
    if (targets.every(target => !target.buried || sunk.has(target.index))) for (const target of targets.filter(target => target.buried)) { hidden.push(target.index); targets.splice(targets.indexOf(target), 1); }
    const separate = targets.filter(target => !target.buried && !overlaps(target));
    const bands: { targets: Target[]; clip: { x: number; y: number; width: number; height: number } }[] = [];
    let group: Target[] = [];
    const around = (targets: Target[]) => {
      const rects = targets.flatMap(target => target.rects);
      const x = Math.max(0, Math.floor(Math.min(...rects.map(rect => rect.left)))), y = Math.max(0, Math.floor(Math.min(...rects.map(rect => rect.top))));
      const right = Math.min(pageWidth, Math.ceil(Math.max(...rects.map(rect => rect.right))));
      const bottom = Math.min(document.documentElement.scrollHeight, Math.ceil(Math.max(...rects.map(rect => rect.bottom))));
      return { x, y, width: right - x, height: bottom - y };
    };
    const close = () => {
      const clip = group.length ? around(group) : null;
      if (clip && clip.width > 0 && clip.height > 0) bands.push({ targets: group, clip });
      group = [];
    };
    const size = ({ width, height }: { width: number; height: number }) => width * height * density;
    const divide = (list: Target[]) => {
      let current = { x: 0, y: 0, width: 0, height: 0 };
      for (const target of list.sort((a, b) => a.top - b.top)) {
        const own = around([target]), x = Math.min(current.x, own.x), y = Math.min(current.y, own.y);
        const next = { x, y, width: Math.max(current.x + current.width, own.x + own.width) - x, height: Math.max(current.y + current.height, own.y + own.height) - y };
        if (group.length && (!fits(next) || size(next) - size(current) - size(own) > emptyPixels)) close();
        current = group.length ? next : own;
        group.push(target);
      }
      close();
    };
    divide(separate);
    // One capture without the other text shows which of these texts are hidden.
    const buried = targets.filter(target => target.buried);
    if (buried.length) {
      group = buried;
      if (fits(around(buried))) close();
      group = [];
      if (bands.length > 1 && bands.at(-1)!.targets === buried) bands.unshift(bands.pop()!);
    }
    // A code editor can create its lines again when a capture resizes the page.
    const refresh = (target: Target) => {
      if (target.nodes.every(node => node.isConnected)) return target.nodes;
      target.renewed = true;
      const el = resolveSelector(selectors[target.index]);
      return target.nodes = el ? ownTextNodes(el) : [];
    };
    // A table with fixed columns can have many texts that share their place with other text. Texts that do not cross each other share one capture.
    // The other text stays in the capture, so the capture can only show that a text is readable. Text that is not visible does not count as other text.
    const layer = (indexes: number[], unseen: number[]) => {
      for (const index of unseen) { const at = targets.findIndex(target => target.index === index); if (at >= 0) for (const target of targets.splice(at, 1)) for (const { parentElement } of target.nodes) if (parentElement) gone.add(parentElement); }
      const group: Target[] = [], stays = new Map(targets.map(target => [target, target.nodes[0]?.parentElement ? pinned(target.nodes[0].parentElement) : false]));
      // The fixed columns are usually above the other text.
      for (const target of targets.filter(target => indexes.includes(target.index) && !target.buried).sort((a, b) => Number(stays.get(a)) - Number(stays.get(b)))) {
        if (crosses(target, group)) continue;
        target.alone = overlaps(target);
        if (!target.alone) separate.push(target);
        group.push(target);
      }
      bands.length = 0;
      divide(group);
      // A few texts are faster with only their own captures.
      if (!bands.length || bands.length > maximumBands || group.length < bands.length * 4) return null;
      state.bands = [...bands];
      return { clips: bands.map(({ clip }) => clip), indexes: group.map(({ index }) => index), crossed: group.filter(({ alone }) => alone).map(({ index }) => index) };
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
        // Text under a translucent box gets the color of that box too. Its own capture shows both colors.
        target.exact ||= target.buried;
        if (!target.single && !separate.includes(target) && (!target.buried || overlaps(target))) {
          target.single = true;
          // The letters that no other text crosses still show the result. Without enough of them, a capture can only show that the text is readable.
          const others = targets.filter(other => other !== target).flatMap(other => other.rects).filter(other => target.rects.some(rect => other.left < rect.right && other.right > rect.left && other.top < rect.bottom && other.bottom > rect.top));
          const places = target.rects.flatMap(rect => Array.from({ length: 20 }, (_, index) => ({ x: rect.left + (rect.right - rect.left) * (index + .5) / 20, rect })));
          const free = places.filter(({ x, rect }) => !others.some(other => other.left - 1 < x && other.right + 1 > x && other.top < rect.bottom && other.bottom > rect.top));
          if (target.buried && free.length * 4 >= places.length) target.covers.push(...others);
          else target.alone = true;
        }
        const last = groups.at(-1), shared = last && !target.single && !last[0].single && !target.buried && !last[0].buried ? boxOf([...last, target]) : null;
        if (shared && shared.width * shared.height <= largest) last!.push(target);
        else groups.push([target]);
      }
      state.bands = groups.map(targets => ({ targets, clip: boxOf(targets) }));
      return state.bands.map(({ targets, clip }) => ({ clip, indexes: targets.map(target => target.index) }));
    };
    // Other text shows the result of hidden text when it is fully in view, has the same style, and has no box of its own.
    const open = new Map(reported.map(item => [resolveSelector(item.selector), item]));
    const look = (node: Element) => { const { webkitTextFillColor, fontSize, fontWeight } = getComputedStyle(node); return [webkitTextFillColor, fontSize, fontWeight].join(); };
    const shownIn = new Map<Element, { node: Element; look: string }[]>();
    const textsOf = (panel: Element) => {
      const view = panel.getBoundingClientRect(), texts = [...panel.querySelectorAll('*')].filter(node => {
        const box = node.getBoundingClientRect();
        if (!(box.left >= view.left && box.right <= view.right && box.top >= view.top && box.bottom <= view.bottom)) return false;
        if (![...node.childNodes].some(child => child.nodeType === Node.TEXT_NODE && /[\p{L}\p{N}]/u.test(child.textContent ?? '')) || !visibility.visible(node)) return false;
        for (let box: Element | null = node; box && box !== panel; box = parent(box)) if (paintsBehind(box)) return false;
        return true;
      }).map(node => ({ node, look: look(node) }));
      shownIn.set(panel, texts);
      return texts;
    };
    const mates = ({ panel, nodes, opacity }: Target) => {
      const el = nodes[0]?.parentElement;
      if (!panel || !el || opacity !== 1) return [];
      const own = look(el);
      return (shownIn.get(panel) ?? textsOf(panel)).filter(text => text.node !== el && text.look === own).map(text => text.node);
    };
    // Text without a finding already passed.
    const agrees = (target: Target) => mates(target).some(node => !open.has(node));
    const fails = (target: Target) => {
      // Other text without a result is not evidence.
      const items = mates(target).map(node => open.get(node)).filter(item => !item || item.failed);
      return items.length > 2 && items.every(item => item?.failed) ? items.reduce((a, b) => a!.ratio >= b!.ratio ? a : b)! : null;
    };
    const state = { agrees, fails, behind, hidden, targets, beyond, crowded: targets.filter(target => !separate.includes(target)).map(target => target.index), required, painter, refresh, near, layer, gone, bands: bands.slice(0, maximumBands) };
    return state;
  }, { selectors: pending.map(item => item.selector), required: pending.map(item => item.requiredContrastRatio!), reported, bandPixels, maximumBands, emptyPixels, longestSide });
  const results: Result[] = [];
  try {
    const measureBand = async (band: number, clip: Clip, scale: number, late: boolean, slow: boolean): Promise<Result[]> => {
      const images: string[] = [];
      for (const paint of ['transparent', 'black', 'white', 'transparent']) {
        await state.evaluate((value, { band, paint }) => value.painter.paint(value.bands[band].targets.flatMap(value.refresh), paint, value.bands[band].targets.flatMap(({ root, field, soft }) => field || soft ? { root, selector: field || soft, glows: !!soft } : [])), { band, paint });
        // A page with large blurred layers can need seconds for one capture. Do not wait for a capture that is too late.
        // Without these results, the text stays unresolved. The other results of the page are kept.
        if (late || slow) await state.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
        const started = performance.now(), image = await before(last, take(clip, scale));
        if (image === null) return [];
        images.push(image);
        if (images.length < 4 && 2 * performance.now() - started > last) return [];
      }
      return state.evaluate(async (value, { band, images, scale, late, slow }) => {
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
          // A capture can still show the page before the paint. One of the two colors then changes a pixel that the other color did not change.
          // An emoji has its own colors, so both paints change it in the same way. Black changes a dark background only a little.
          // White text on a white box below a dark layer also does not change. The slow captures show this correctly.
          const unpainted = (i: number) => {
            const channel = hidden[i] < hidden[i + 1] ? i : i + 1, behind = hidden[channel], lighter = white[channel] - behind, darker = behind - black[channel];
            return lighter > 4 && Math.abs(darker) <= 4 && lighter / Math.max(1, 255 - behind) * behind >= 32 || !slow && !target.buried && darker > 4 && Math.abs(lighter) <= 4 && darker / behind * (255 - behind) >= 32;
          };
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
          // Text that is readable on its box is not hidden on purpose.
          const leaves = !!target.leaves && ratioOf(target.leaves, target.color.slice(0, 3)) >= 3;
          // The count of pixels in each letter of a text with a shadow that are hard to read, and that are clear.
          const shaded = new Map<string, number[]>();
          let strongest = 0, seen = 0, moved = 0, stale = 0;
          for (const [line, rect] of target.rects.entries()) {
            const endX = Math.min(width, Math.ceil((rect.right - clip.x) * scaleX)), endY = Math.min(height, Math.ceil((rect.bottom - clip.y) * scaleY));
            for (let y = Math.max(0, Math.floor((rect.top - clip.y) * scaleY)); y < endY; y++) for (let x = Math.max(0, Math.floor((rect.left - clip.x) * scaleX)); x < endX; x++) {
              if (covered(target, x, y)) continue;
              const i = (y * width + x) * 4;
              // A background that moves has no single contrast ratio.
              // The browser can scale a photo with a small difference between two captures.
              const change = Math.max(...[0, 1, 2].map(channel => Math.abs(hidden[i + channel] - again[i + channel])));
              if (change > 24) return [{ index: target.index, status: 'moving', ratio: 0, foreground: '', background: '' }];
              seen++;
              if (unpainted(i)) stale++;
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
              const sample = sampleOf(hidden, i);
              (beside ? around : samples).push(sample);
              if (target.halo) {
                const letter = `${line}:${Math.floor((x / scaleX + clip.x - rect.left) * 2 / (rect.bottom - rect.top))}`, count = shaded.get(letter) ?? [0, 0];
                count[sample.ratio < value.required[target.index] ? 0 : 1]++;
                shaded.set(letter, count);
              }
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
          // The browser can draw the part outside the window one frame late. The captures then show no glyph of a text that is there.
          const outside = scrollX > 0 || scrollY > 0 || target.rects.some(rect => rect.bottom > innerHeight || rect.right > innerWidth);
          if (!strongest && outside && scale === 1 && (!late || target.readable)) return [{ index: target.index, status: late ? 'unseen' : 'absent', ratio: 0, foreground: '', background: '' }];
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
          if (stale >= 8 && stale * 20 > samples.length) return [{ index: target.index, status: 'stale', ratio: 0, foreground: '', background: '' }];
          if (samples.length < 8) return [{ index: target.index, status: 'blank', ratio: 0, foreground: '', background: '' }];
          // Each still text has pixels beside its glyphs that do not change. Without them, the background moved between two captures and came back.
          if (!around.length && strongest >= 230 * target.opacity) { const [result] = onEachShade(); if (result.status !== 'moving') return [result]; }
          // Thin glyphs do not fill a pixel. The text is readable when it has enough contrast even if a pale layer gave it this strength.
          if (scale === 1 && strongest < 230 * target.opacity && !target.exact && !target.gradient && !target.twin && !target.glow && !target.halo && !target.unclear) {
            const share = strongest / 255 / target.opacity, faintest = samples.map(({ background, foreground }) => ratioOf(background, background.map((channel, index) => channel + (foreground[index] - channel) * share))).sort((a, b) => a - b);
            if (faintest[Math.floor((faintest.length - 1) * .02)] >= value.required[target.index]) return unmeasured('passed');
          }
          // A larger capture shows if the text is thin or covered.
          if (target.exact || target.gradient || target.twin || strongest < 230 * target.opacity || target.unclear) {
            if (scale === 1) return unmeasured('thin');
            const solid = exactSamples(target);
            if (!solid.length) return unmeasured('thin');
            solid.sort((a, b) => a.ratio - b.ratio);
            // One part of a photo or a gradient can be close to the text color. Report the text when a large part of it is hard to read.
            const required = value.required[target.index];
            let part = solid[Math.floor((solid.length - 1) * (target.gradient ? .25 : .5))];
            // One end of a line can reach a part of a photo that is a little too light. The text is readable when less than 10% of it is there, and each part keeps the contrast of large text.
            const slight = () => !target.gradient && solid[Math.floor((solid.length - 1) * .1)].ratio >= required && solid[0].ratio >= 3;
            const enough = solid[Math.floor((solid.length - 1) * (target.gradient ? .1 : .02))].ratio >= required;
            const letters = new Map<string, number[]>();
            if (!enough) for (const { ratio, letter } of solid) { const count = letters.get(letter) ?? [0, 0]; count[ratio < required ? 0 : 1]++; letters.set(letter, count); }
            const lost = [...letters].filter(([, [hard, clear]]) => hard > clear).map(([letter]) => letter);
            const pair = lost.some(letter => { const [line, place] = letter.split(':').map(Number); return lost.includes(`${line}:${place + 1}`); });
            // A pattern can put small spots behind the text. The text is readable when less than 10% of it is on these spots, most letters do not touch them, and no two letters side by side are mostly on them.
            const spotted = () => solid[Math.floor((solid.length - 1) * .1)].ratio >= required && [...letters.values()].filter(([hard]) => hard > 0).length * 3 <= letters.size && !pair;
            // A gradient, or the edge of a translucent box above the text, can cross a letter. The text is readable when most of each letter has enough contrast.
            const uneven = target.gradient || target.buried || leaves, readable = enough || uneven && part.ratio >= required && !lost.length || slight() || spotted();
            // One part can be too light. The text is hard to read when two letters side by side, or a quarter of a short word, are mostly in this part.
            const pale = uneven && !readable && (pair || lost.length * 4 >= letters.size) ? solid.filter(({ ratio }) => ratio < required) : [];
            const status = part.ratio < required || pale.length ? 'failed' : readable ? 'passed' : null;
            if (part.ratio >= required && pale.length) part = pale[pale.length >> 1];
            return status && !(status === 'failed' && (target.alone || target.unclear && !leaves)) ? [{ index: target.index, status, ratio: Math.floor(part.ratio * 100) / 100, foreground: css(part.foreground), background: css(part.background) }] : [];
          }
          if ((target.glow || target.halo) && around.length < 8) return [];
          for (const list of [samples, around]) list.sort((a, b) => a.ratio - b.ratio);
          const at = (share: number, list = target.glow ? around : samples) => list[Math.floor((list.length - 1) * share)];
          const required = value.required[target.index];
          // Report the part that fails when most of the text is readable.
          const share = at(.25).ratio < required ? .25 : .1, worst = at(share);
          const result = { index: target.index, ratio: Math.floor(worst.ratio * 100) / 100, foreground: css(worst.foreground), background: css(worst.background) };
          // A part of the text that leaves its box can have the color of the page. The other part shows that the text is not hidden on purpose.
          // Other text with the color of its background is hidden on purpose or has another paint source. Text that is faint everywhere, but not the same color, is a problem.
          const clearest = at(.9).ratio, shown = worst.ratio >= 1.1 || clearest >= 1.03 && clearest < required || leaves;
          if (at(.02).ratio >= required && (!target.halo || at(.02, around).ratio >= required)) return [{ ...result, status: 'passed' }];
          // Text with a shadow can cross a small part of a photo that is a little too light. The same limits apply as for text without a shadow.
          // Text that is hard to read on its shadow and on the background beside it has no readable edge. The strength of a soft shadow changes with the font, so its color must also be too near the text color.
          const useless = target.shades.length > 0 && target.shades.every(shade => ratioOf(shade, target.color.slice(0, 3)) < required * .95);
          if ((target.sharp || useless) && [samples, around].every(list => at(target.sharp ? .9 : .98, list).ratio < required * .95) && at(.1).ratio >= 1.1) return [{ ...result, status: 'failed' }];
          // The shadow keeps the text readable on a small bright part of a photo when most of each letter has enough contrast.
          const eachLetter = () => [samples, around].every(list => at(.25, list).ratio >= required * 1.5) && [...shaded.values()].every(([hard, clear]) => hard * 2 <= clear);
          if (target.halo) return [samples, around].every(list => at(.1, list).ratio >= required && at(0, list).ratio >= 3) || eachLetter() ? [{ ...result, status: 'passed' }] : [];
          // A copy of the text behind itself does not make the text hard to read. The pixels beside the glyphs must fail too.
          if (!target.alone && worst.ratio < required && shown && around.length && at(share, around).ratio < required) return [{ ...result, status: 'failed' }];
          // A close capture can show that the text is readable. It cannot show a problem that the first capture did not show.
          target.unclear = true;
          return scale === 1 ? unmeasured('thin') : [];
        });
      }, { band, images, scale, late, slow });
    };
    results.push(...(await state.evaluate(value => value.hidden)).map((index): Result => ({ index, status: 'passed', ratio: 0, foreground: '', background: '' })));
    const waiting = await state.evaluate(value => value.behind);
    // The text behind a dialog is measured after this text. It gets a part of the time that agrees with its number, and at most two thirds.
    const end = until - Math.max(0, until - performance.now()) * Math.min(2 / 3, waiting.length / pending.length);
    results.push(...waiting.map((index): Result => ({ index, status: 'behind', ratio: 0, foreground: '', background: '' })));
    const clips = await state.evaluate(value => value.bands.map(band => band.clip));
    // A large page has slow captures. A capture starts only when the slowest one before it also fits in the time that is left.
    let slowest = 0;
    const outOfTime = () => performance.now() > end || performance.now() + slowest * 1.25 > last + lastPart / 2;
    const timed = async (band: number, clip: Clip, scale: number, late = false): Promise<Result[]> => {
      const capture = async (slow: boolean) => {
        const started = performance.now();
        try { return await measureBand(band, clip, scale, late, slow); } finally { slowest = Math.max(slowest, performance.now() - started); }
      };
      let measured = await capture(false);
      // On a busy computer, a capture can show the page before the last paint. Then look again after more frames. This is slow on a large page, so a few texts in the first capture wait for their larger capture.
      // The first capture showed the text of a larger capture.
      const stale = measured.filter(({ status }) => status === 'stale').length;
      if ((scale > 1 ? stale || measured.some(({ status }) => status === 'blank') : stale && stale * 4 >= measured.length) && !outOfTime()) {
        const again = await capture(true);
        if (again.length) measured = again;
      }
      return measured.filter(({ status }) => status !== 'blank').map(result => result.status === 'stale' ? { ...result, status: 'moving' } : result);
    };
    // Text that is not visible now has the contrast of its own box when it comes into view.
    const seen = (result: Result): Result => result.status === 'unseen' ? { ...result, status: 'passed' } : result;
    for (const [band, clip] of clips.entries()) {
      if (outOfTime()) break;
      const measured = await timed(band, clip, 1), absent = new Set(measured.filter(result => result.status === 'absent').map(result => result.index));
      results.push(...measured.filter(result => !absent.has(result.index)));
      if (absent.size && !outOfTime()) results.push(...(await timed(band, clip, 1, true)).filter(result => result.status !== 'absent' && absent.has(result.index)).map(seen));
    }
    // Text that shares its place with other text needs its own capture. That capture can only show that the text is readable or not visible.
    const crowded = await state.evaluate(value => value.crowded), shared = crowded.filter(index => !results.some(result => result.index === index));
    for (let left = shared, unseen: number[] = []; left.length && !outOfTime();) {
      const next = await state.evaluate((value, { left, unseen }) => value.layer(left, unseen), { left, unseen });
      if (!next) break;
      unseen = [];
      for (const [band, clip] of next.clips.entries()) {
        if (outOfTime()) break;
        const measured = await timed(band, clip, 1, true);
        unseen.push(...measured.filter(result => result.status === 'unseen').map(result => result.index));
        results.push(...measured.map(seen).filter(result => result.status === 'passed' || result.status !== 'absent' && !next.crossed.includes(result.index)));
      }
      left = left.filter(index => !next.indexes.includes(index));
    }
    results.push(...crowded.filter(index => !results.some(result => result.index === index)).map((index): Result => ({ index, status: 'moving', ratio: 0, foreground: '', background: '' })));
    // Measure thin text at a larger scale. Measure moving text again, because the page can create the text again after the first capture.
    for (const statuses of [['thin', 'moving'], ['thin']]) {
      const again = statuses.flatMap(status => results.filter(result => result.status === status).map(result => result.index));
      if (!again.length) break;
      const clips = await state.evaluate((value, { indexes, largest }) => value.near(indexes, largest), { indexes: again, largest: solidPixels / solidScale ** 2 });
      const order = [...clips.entries()].sort(([, a], [, b]) => Math.min(...a.indexes.map(index => again.indexOf(index))) - Math.min(...b.indexes.map(index => again.indexOf(index))));
      for (const [band, { clip, indexes }] of order) {
        if (outOfTime()) break;
        const area = clip.width * clip.height, small = area * solidScale ** 2 <= solidPixels, first = statuses.length > 1;
        const scale = first && !small ? closeScale : solidScale;
        // Small text already had the larger scale. A large area at this scale takes too long.
        if (!first && small || area * scale ** 2 > bandPixels) continue;
        const next = await timed(band, clip, scale);
        for (const index of indexes) results.splice(results.findIndex(result => result.index === index), 1);
        results.push(...next);
      }
    }
    // Text outside the visible part of a panel gets the result of the visible text, when all of that text has the same result.
    const measured = results.length;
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
    const failed = results.slice(0, measured).filter(result => result.status === 'failed').map(result => result.index);
    const crossed = failed.length ? await state.evaluate(({ targets, gone }, { failed, tools }) => {
      const { visible, ownTextRects, parent, descendants, opacityOf } = tools.visibility;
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
        if (gone.has(el) || ![...el.childNodes].some(node => node.nodeType === Node.TEXT_NODE && node.textContent?.trim())) continue;
        const lines = ownTextRects(el).map(({ left, top, right, bottom }) => ({ left: left + scrollX, top: top + scrollY, right: right + scrollX, bottom: bottom + scrollY }));
        const meets = (a: Box, b: Box) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 2 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > Math.min(a.bottom - a.top, b.bottom - b.top) / 2;
        const near = checked.filter(target => !found.has(target.index) && !target.nodes.some(node => node.parentElement === el) && target.rects.some(rect => lines.some(line => meets(line, rect))));
        if (!near.length || !visible(el) || !paints(el)) continue;
        const clip = shown(el), painted = ownTextRects(el).map(clip).map(({ left, top, right, bottom }) => ({ left: left + scrollX, top: top + scrollY, right: right + scrollX, bottom: bottom + scrollY }));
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
