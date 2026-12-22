import type { Page, Frame } from 'playwright';
import { finding } from './report.js';
import { createVisibility } from './visibility.js';
import type { Finding } from './types.js';

// One capture holds at most this many device pixels.
const bandPixels = 8_640_000, maximumBands = 8;
// Slow pages keep the remaining findings unresolved instead of exceeding the page-check timeout.
const timeLimit = 4000;

// Measure text whose background has no computed color, such as gradients, images, and overlapping layers.
// Highlights repaint the text without a change to styles, attributes, or layout.
export async function measureTextContrast(page: Page | Frame, findings: Finding[]): Promise<Finding[]> {
  const pending = findings.filter(item => item.rule === 'text-contrast' && item.status === 'unresolved' && item.requiredContrastRatio && !item.selector.includes('::'));
  // Frames have no screenshot API.
  if (!pending.length || !('screenshot' in page)) return findings;
  const visibility = await page.evaluateHandle<ReturnType<typeof createVisibility>>(`(${createVisibility.toString()})()`);
  const state = await page.evaluateHandle(({ selectors, required, visibility, bandPixels, maximumBands }) => {
    const { resolveSelector, textRects, parent } = visibility;
    const context = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    type Target = { index: number; ranges: Range[]; root: Document | ShadowRoot; color: number[]; rects: { left: number; top: number; right: number; bottom: number }[]; top: number; bottom: number };
    const targets: Target[] = [];
    const bandHeight = bandPixels / document.documentElement.clientWidth / devicePixelRatio ** 2;
    const images = [...document.images].filter(image => !image.complete || !image.naturalWidth).map(image => image.getBoundingClientRect());
    const supported = 'highlights' in CSS && !!context;
    for (const [index, selector] of selectors.entries()) {
      const el = supported ? resolveSelector(selector) : null;
      if (!(el instanceof HTMLElement)) continue;
      const style = getComputedStyle(el);
      // The computed text color must be the painted color.
      let plain = style.textShadow === 'none' && parseFloat(style.webkitTextStrokeWidth) === 0 && !style.backgroundClip.includes('text') &&
        ['::first-line', '::first-letter'].every(pseudo => getComputedStyle(el, pseudo).webkitTextFillColor === style.webkitTextFillColor);
      for (let node: Element | null = el; node && plain; node = parent(node)) {
        const effect = getComputedStyle(node);
        if (effect.textDecorationLine.includes('line-through')) plain = false;
        else plain = effect.display === 'contents' || parseFloat(effect.opacity) === 1 && effect.filter === 'none' && effect.mixBlendMode === 'normal' && effect.maskImage === 'none';
      }
      if (!plain) continue;
      context!.clearRect(0, 0, 1, 1);
      context!.fillStyle = style.webkitTextFillColor;
      context!.fillRect(0, 0, 1, 1);
      const color = [...context!.getImageData(0, 0, 1, 1).data];
      const lines = textRects(el);
      // An image that loads later changes the background.
      if (images.some(image => lines.some(line => image.left < line.right && image.right > line.left && image.top < line.bottom && image.bottom > line.top))) continue;
      const rects = lines.map(rect => ({ left: rect.left + scrollX, top: rect.top + scrollY, right: rect.right + scrollX, bottom: rect.bottom + scrollY }))
        .filter(rect => rect.right > 0 && rect.bottom > 0 && rect.left < document.documentElement.clientWidth);
      const top = Math.min(...rects.map(rect => rect.top)), bottom = Math.max(...rects.map(rect => rect.bottom));
      // Transparent text usually has another paint source.
      if (!color[3] || !rects.length || bottom - top > bandHeight) continue;
      const ranges = [...el.childNodes].filter(node => node.nodeType === Node.TEXT_NODE && node.textContent?.trim()).map(node => { const range = document.createRange(); range.selectNodeContents(node); return range; });
      targets.push({ index, ranges, root: el.getRootNode() as Document | ShadowRoot, color, rects, top, bottom });
    }
    // Text that overlaps other measured text would remove part of its background.
    const separate = targets.filter(target => !targets.some(other => other !== target && other.top < target.bottom && other.bottom > target.top && target.rects.some(a => other.rects.some(b => {
      const width = Math.min(a.right, b.right) - Math.max(a.left, b.left), height = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      return width > 0 && height > 0 && width * height > Math.min((a.right - a.left) * (a.bottom - a.top), (b.right - b.left) * (b.bottom - b.top)) / 4;
    }))));
    const bands: { targets: Target[]; clip: { x: number; y: number; width: number; height: number } }[] = [];
    let group: Target[] = [];
    const close = () => {
      if (!group.length) return;
      const rects = group.flatMap(target => target.rects);
      const x = Math.max(0, Math.floor(Math.min(...rects.map(rect => rect.left)))), y = Math.max(0, Math.floor(Math.min(...rects.map(rect => rect.top))));
      const right = Math.min(document.documentElement.clientWidth, Math.ceil(Math.max(...rects.map(rect => rect.right))));
      const bottom = Math.min(document.documentElement.scrollHeight, Math.ceil(Math.max(...rects.map(rect => rect.bottom))));
      if (right > x && bottom > y) bands.push({ targets: group, clip: { x, y, width: right - x, height: bottom - y } });
      group = [];
    };
    for (const target of separate.sort((a, b) => a.top - b.top)) {
      if (group.length && (target.bottom - group[0].top > bandHeight || target.top - Math.max(...group.map(item => item.bottom)) > 600)) close();
      group.push(target);
    }
    close();
    return { required, bands: bands.slice(0, maximumBands), sheets: new Map<Document | ShadowRoot, CSSStyleSheet>() };
  }, { selectors: pending.map(item => item.selector), required: pending.map(item => item.requiredContrastRatio!), visibility, bandPixels, maximumBands });
  type Result = { index: number; status: 'passed' | 'failed'; ratio: number; foreground: string; background: string };
  const results: Result[] = [];
  // Direct captures skip slow compression. Other browsers use the standard screenshot.
  const session = await page.context().newCDPSession(page).catch(() => null);
  const capture = async (clip: { x: number; y: number; width: number; height: number }) => session
    ? (await session.send('Page.captureScreenshot', { clip: { ...clip, scale: 1 }, captureBeyondViewport: true, optimizeForSpeed: true })).data
    : (await page.screenshot({ clip, fullPage: true })).toString('base64');
  try {
    const clips = await state.evaluate(value => value.bands.map(band => band.clip));
    const start = performance.now();
    for (const [band, clip] of clips.entries()) {
      if (performance.now() - start > timeLimit) break;
      const images: string[] = [];
      for (const paint of ['transparent', 'black', 'white', 'transparent']) {
        await state.evaluate(async (value, { band, paint }) => {
          const targets = value.bands[band].targets;
          const highlight = new Highlight(...targets.flatMap(target => target.ranges));
          highlight.priority = 2147483647;
          CSS.highlights.set('lintapple-contrast', highlight);
          for (const root of new Set(targets.map(target => target.root))) {
            const sheet = value.sheets.get(root) ?? new CSSStyleSheet();
            sheet.replaceSync(`::highlight(lintapple-contrast){color:${paint}!important;-webkit-text-fill-color:${paint}!important}`);
            if (!value.sheets.has(root)) { value.sheets.set(root, sheet); root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet]; }
          }
          await new Promise(resolve => requestAnimationFrame(resolve));
        }, { band, paint });
        images.push(await capture(clip));
      }
      results.push(...await state.evaluate(async (value, { band, images }) => {
        const { targets, clip } = value.bands[band];
        const rasters: Uint8ClampedArray[] = [];
        let width = 0, height = 0;
        for (const encoded of images) {
          const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(encoded), char => char.charCodeAt(0))], { type: 'image/png' }));
          const canvas = document.createElement('canvas');
          width = canvas.width = bitmap.width; height = canvas.height = bitmap.height;
          const context = canvas.getContext('2d', { willReadFrequently: true })!;
          context.drawImage(bitmap, 0, 0); bitmap.close();
          rasters.push(context.getImageData(0, 0, width, height).data);
        }
        const [hidden, black, white, again] = rasters;
        const luminance = (rgb: number[]) => rgb.map(value => { value /= 255; return value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4; }).reduce((sum, value, index) => sum + value * [.2126, .7152, .0722][index], 0);
        const scaleX = width / clip.width, scaleY = height / clip.height;
        const css = (rgb: number[]) => `#${rgb.map(value => Math.round(value).toString(16).padStart(2, '0')).join('')}`;
        return targets.flatMap((target): Result[] => {
          type Sample = { ratio: number; foreground: number[]; background: number[] };
          const samples: Sample[] = [], around: Sample[] = [];
          const known = new Map<number, Sample>();
          const painted = (i: number) => Math.min(white[i] - black[i], white[i + 1] - black[i + 1], white[i + 2] - black[i + 2]);
          let strongest = 0;
          for (const rect of target.rects) {
            const endX = Math.min(width, Math.ceil((rect.right - clip.x) * scaleX)), endY = Math.min(height, Math.ceil((rect.bottom - clip.y) * scaleY));
            for (let y = Math.max(0, Math.floor((rect.top - clip.y) * scaleY)); y < endY; y++) for (let x = Math.max(0, Math.floor((rect.left - clip.x) * scaleX)); x < endX; x++) {
              const i = (y * width + x) * 4;
              // A background that moves has no single contrast ratio.
              if (hidden[i] !== again[i] || hidden[i + 1] !== again[i + 1] || hidden[i + 2] !== again[i + 2]) return [];
              const paint = painted(i);
              const beside = paint <= 2 && (x > 1 && painted(i - 8) > 25 || x < width - 2 && painted(i + 8) > 25);
              if (paint <= 25 && !beside) continue;
              strongest = Math.max(strongest, paint);
              const key = hidden[i] << 16 | hidden[i + 1] << 8 | hidden[i + 2];
              let sample = known.get(key);
              if (!sample) {
                const background = [hidden[i], hidden[i + 1], hidden[i + 2]], alpha = target.color[3] / 255;
                const foreground = background.map((channel, index) => target.color[index] * alpha + channel * (1 - alpha));
                const a = luminance(background), b = luminance(foreground);
                known.set(key, sample = { ratio: (Math.max(a, b) + .05) / (Math.min(a, b) + .05), foreground, background });
              }
              (beside ? around : samples).push(sample);
            }
          }
          // Another layer covers the text, or the text is outside its clip.
          if (strongest < 230 || samples.length < 8) return [];
          for (const list of [samples, around]) list.sort((a, b) => a.ratio - b.ratio);
          const at = (share: number, list = samples) => list[Math.floor((list.length - 1) * share)];
          const required = value.required[target.index];
          const worst = at(.25);
          const result = { index: target.index, ratio: Math.floor(worst.ratio * 100) / 100, foreground: css(worst.foreground), background: css(worst.background) };
          // Text with the color of its background is hidden on purpose or has another paint source.
          if (at(.02).ratio >= required) return [{ ...result, status: 'passed' }];
          // A copy of the text behind itself does not make the text hard to read. The pixels beside the glyphs must fail too.
          return worst.ratio < required && worst.ratio >= 1.1 && around.length && at(.25, around).ratio < required ? [{ ...result, status: 'failed' }] : [];
        });
      }, { band, images }));
    }
  } finally {
    await state.evaluate(value => {
      CSS.highlights?.delete('lintapple-contrast');
      for (const [root, sheet] of value.sheets) root.adoptedStyleSheets = root.adoptedStyleSheets.filter(item => item !== sheet);
    });
    await session?.detach();
    await state.dispose();
    await visibility.dispose();
  }
  const measured = new Map(results.map(result => [pending[result.index], result]));
  return findings.flatMap(item => {
    const result = measured.get(item);
    if (!result) return [item];
    if (result.status === 'passed') return [];
    const { rule, selector, actual: _actual, expected, fix: _fix, message: _message, ...details } = item;
    return [finding(rule, selector, `${result.ratio}:1 text contrast (foreground ${result.foreground}, background ${result.background})`, expected,
      'Increase the contrast between the text and its background. Check text color, opacity, and background layers.',
      { ...details, status: 'failed', contrastRatio: result.ratio, foreground: result.foreground, background: result.background })];
  });
}
