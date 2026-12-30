import type { Frame, JSHandle, Page } from 'playwright';
import { finding } from './report.js';
import { withTextCapture, type Clip, type TextTools } from './capture.js';
import type { Finding } from './types.js';

// One capture holds at most this many device pixels.
const bandPixels = 8_640_000, maximumBands = 8;
// Slow pages keep the remaining findings unresolved instead of exceeding the page-check timeout.
const timeLimit = 4000;
const closeScale = 3;

interface Result { index: number; status: 'passed' | 'failed' | 'thin'; ratio: number; foreground: string; background: string }

// Measure text whose background has no computed color, such as gradients, images, and overlapping layers.
export async function measureTextContrast(page: Page | Frame, findings: Finding[]): Promise<Finding[]> {
  const pending = findings.filter(item => item.rule === 'text-contrast' && item.status === 'unresolved' && item.requiredContrastRatio && !item.selector.includes('::'));
  // Frames have no screenshot API.
  if (!pending.length || !('screenshot' in page)) return findings;
  const results = await withTextCapture(page, (tools, take) => measureTargets(tools, take, pending));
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

async function measureTargets(tools: JSHandle<TextTools>, take: (clip: Clip, scale?: number) => Promise<string>, pending: Finding[]): Promise<Result[]> {
  const state = await tools.evaluateHandle(({ visibility, painter }, { selectors, required, bandPixels, maximumBands }) => {
    const { resolveSelector, textRects, parent } = visibility;
    const context = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    type Target = { index: number; nodes: Node[]; color: number[]; opacity: number; glow: boolean; rects: { left: number; top: number; right: number; bottom: number }[]; top: number; bottom: number };
    const targets: Target[] = [];
    const bandHeight = bandPixels / document.documentElement.clientWidth / devicePixelRatio ** 2;
    const images = [...document.images].filter(image => !image.complete || !image.naturalWidth).map(image => image.getBoundingClientRect());
    const supported = painter.supported && !!context;
    for (const [index, selector] of selectors.entries()) {
      const el = supported ? resolveSelector(selector) : null;
      if (!(el instanceof HTMLElement)) continue;
      const style = getComputedStyle(el);
      // The computed text color must be the painted color.
      // A thin glow in the text color makes the glyphs heavier. The background is measured beside the glyphs, where the glow does not reach.
      const glow = style.textShadow.match(/^(rgba?\([^)]*\)) 0px 0px (?:0(?:\.\d+)?|1)px$/)?.[1] === style.webkitTextFillColor;
      let plain = (style.textShadow === 'none' || glow) && parseFloat(style.webkitTextStrokeWidth) === 0 && !style.backgroundClip.includes('text') &&
        ['::first-line', '::first-letter'].every(pseudo => getComputedStyle(el, pseudo).webkitTextFillColor === style.webkitTextFillColor);
      // Opacity fades the text only, when no box inside the faded group paints a background.
      let opacity = 1, ownBackground = false;
      for (let node: Element | null = el; node && plain; node = parent(node)) {
        const effect = getComputedStyle(node);
        ownBackground ||= effect.backgroundImage !== 'none' || !/^rgba\(.*, 0\)$/.test(effect.backgroundColor);
        if (effect.display !== 'contents' && parseFloat(effect.opacity) !== 1) {
          opacity *= parseFloat(effect.opacity);
          if (ownBackground || opacity < .3) plain = false;
        }
        if (effect.textDecorationLine.includes('line-through')) plain = false;
        else plain &&= effect.display === 'contents' || effect.filter === 'none' && effect.mixBlendMode === 'normal' && effect.maskImage === 'none';
      }
      if (!plain) continue;
      context!.clearRect(0, 0, 1, 1);
      context!.fillStyle = style.webkitTextFillColor;
      context!.fillRect(0, 0, 1, 1);
      const color = [...context!.getImageData(0, 0, 1, 1).data];
      color[3] *= opacity;
      const lines = textRects(el);
      // An image that loads later changes the background.
      if (images.some(image => lines.some(line => image.left < line.right && image.right > line.left && image.top < line.bottom && image.bottom > line.top))) continue;
      const rects = lines.map(rect => ({ left: rect.left + scrollX, top: rect.top + scrollY, right: rect.right + scrollX, bottom: rect.bottom + scrollY }))
        .filter(rect => rect.right > 0 && rect.bottom > 0 && rect.left < document.documentElement.clientWidth);
      const top = Math.min(...rects.map(rect => rect.top)), bottom = Math.max(...rects.map(rect => rect.bottom));
      // Transparent text usually has another paint source.
      if (!color[3] || !rects.length || bottom - top > bandHeight) continue;
      const nodes = [...el.childNodes].filter(node => node.nodeType === Node.TEXT_NODE && node.textContent?.trim());
      targets.push({ index, nodes, color, opacity, glow, rects, top, bottom });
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
    return { required, painter, bands: bands.slice(0, maximumBands) };
  }, { selectors: pending.map(item => item.selector), required: pending.map(item => item.requiredContrastRatio!), bandPixels, maximumBands });
  const results: Result[] = [];
  try {
    const start = performance.now();
    const measureBand = async (band: number, clip: Clip, scale: number): Promise<Result[]> => {
      const images: string[] = [];
      for (const paint of ['transparent', 'black', 'white', 'transparent']) {
        await state.evaluate((value, { band, paint }) => value.painter.paint(value.bands[band].targets.flatMap(target => target.nodes), paint), { band, paint });
        images.push(await take(clip, scale));
      }
      return state.evaluate(async (value, { band, images, scale }) => {
        const { targets, clip } = value.bands[band];
        const { width, height, pixels } = await value.painter.decode(images);
        const [hidden, black, white, again] = pixels;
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
              // The browser can scale a photo with a small difference between two captures.
              if ([0, 1, 2].some(channel => Math.abs(hidden[i + channel] - again[i + channel]) > 4)) return [];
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
          if (samples.length < 8) return [];
          // Thin glyphs do not fill a pixel. A larger capture shows if the text is thin or covered.
          if (strongest < 230 * target.opacity) return scale === 1 ? [{ index: target.index, status: 'thin', ratio: 0, foreground: '', background: '' }] : [];
          if (target.glow && around.length < 8) return [];
          for (const list of [samples, around]) list.sort((a, b) => a.ratio - b.ratio);
          const at = (share: number, list = target.glow ? around : samples) => list[Math.floor((list.length - 1) * share)];
          const required = value.required[target.index];
          // Report the part that fails when most of the text is readable.
          const share = at(.25).ratio < required ? .25 : .1, worst = at(share);
          const result = { index: target.index, ratio: Math.floor(worst.ratio * 100) / 100, foreground: css(worst.foreground), background: css(worst.background) };
          // Text with the color of its background is hidden on purpose or has another paint source.
          if (at(.02).ratio >= required) return [{ ...result, status: 'passed' }];
          // A copy of the text behind itself does not make the text hard to read. The pixels beside the glyphs must fail too.
          return worst.ratio < required && worst.ratio >= 1.1 && around.length && at(share, around).ratio < required ? [{ ...result, status: 'failed' }] : [];
        });
      }, { band, images, scale });
    };
    const clips = await state.evaluate(value => value.bands.map(band => band.clip));
    for (const [band, clip] of clips.entries()) {
      if (performance.now() - start > timeLimit) break;
      results.push(...await measureBand(band, clip, 1));
    }
    const thin = results.filter(result => result.status === 'thin').map(result => result.index);
    if (thin.length) {
      const closeClips = await state.evaluate((value, thin) => {
        const targets = value.bands.flatMap(band => band.targets).filter(target => thin.includes(target.index));
        value.bands = targets.map(target => {
          const x = Math.max(0, Math.floor(Math.min(...target.rects.map(rect => rect.left)))), y = Math.max(0, Math.floor(target.top));
          const right = Math.min(document.documentElement.clientWidth, Math.ceil(Math.max(...target.rects.map(rect => rect.right))));
          return { targets: [target], clip: { x, y, width: right - x, height: Math.ceil(target.bottom) - y } };
        });
        return value.bands.map(band => band.clip);
      }, thin);
      for (const [band, clip] of closeClips.entries()) {
        // A large area at this scale takes too long.
        if (performance.now() - start > timeLimit) break;
        if (clip.width * clip.height * closeScale ** 2 <= bandPixels) results.push(...await measureBand(band, clip, closeScale));
      }
    }
  } finally {
    await state.dispose();
  }
  return results.filter(result => result.status !== 'thin');
}
