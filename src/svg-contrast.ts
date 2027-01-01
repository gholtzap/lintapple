import type { Page, Frame, JSHandle } from 'playwright';
import type { SvgContrast, Visibility } from './types.js';
import { createVisibility } from './visibility.js';
const changedReason = 'SVG background changed during measurement';
const largestCapture = 4_000_000;

// Rasterize only SVG text whose foreground has a known solid paint.
// The black/white pair identifies glyph pixels; hidden text reveals their actual background.
export async function svgTextContrast(page: Page | Frame, scope?: readonly string[]): Promise<SvgContrast[]> {
  // Most pages and icons have no SVG text. Skip them before any other browser call.
  const drawings = await page.$$('svg:not(svg svg):has(text, tspan)');
  if (!drawings.length) return [];
  const results: SvgContrast[] = [];
  const visibility = await page.evaluateHandle<Visibility>(`(${createVisibility.toString()})()`);
  let inScope: JSHandle<(element: Element) => boolean> | undefined;
  try {
  if (scope) inScope = await page.evaluateHandle(({ visibility, scope }) => {
    const roots = visibility.scopeRoots(scope);
    return (element: Element) => roots.some(root => visibility.composedContains(root, element));
  }, { visibility, scope });
  const inPage = !('parentFrame' in page && page.parentFrame());
  const places = await page.evaluate(drawings => drawings.map(svg => {
    const { left, top, width, height } = svg.getBoundingClientRect();
    return { x: left + scrollX, y: top + scrollY, width, height };
  }), drawings);
  // A capture takes about the same time for one drawing or for several. Drawings near each other share their captures.
  const batches: { svgs: typeof drawings; area: Clip }[] = [];
  for (const [index, svg] of drawings.entries()) {
    const place = places[index], last = batches.at(-1);
    if (last && inPage && place.width * place.height > 0 && last.area.width * last.area.height > 0) {
      const x = Math.min(last.area.x, place.x), y = Math.min(last.area.y, place.y);
      const area = { x, y, width: Math.max(last.area.x + last.area.width, place.x + place.width) - x, height: Math.max(last.area.y + last.area.height, place.y + place.height) - y };
      if ((area.width + 2) * (area.height + 2) <= largestCapture) { last.svgs.push(svg); last.area = area; continue; }
    }
    batches.push({ svgs: [svg], area: place });
  }
  for (const { svgs } of batches) {
    const targets = (await Promise.all(svgs.map(svg => svg.$$('text,tspan')))).flat();
    // An element that only holds other text elements has no letters of its own.
    const selected = await page.evaluate(({ targets, inScope }) => targets.map(el => (!inScope || inScope(el)) &&
      [...el.childNodes].some(node => node.nodeType === Node.TEXT_NODE && node.textContent?.trim())), { targets, inScope });
    const boxes = await Promise.all(targets.map((target, index) => selected[index] ? target.boundingBox() : null));
    const overlaps = (a: number, b: number) => {
      const x = boxes[a], y = boxes[b];
      // The line boxes of two lines can cross a little where they have no letters. The height of this space depends on the font.
      return !!x && !!y && Math.min(x.x + x.width, y.x + y.width) - Math.max(x.x, y.x) > 2 &&
        Math.min(x.y + x.height, y.y + y.height) - Math.max(x.y, y.y) > Math.min(x.height, y.height) / 5;
    };
    const groups: number[][] = [];
    for (let index = 0; index < targets.length; index++) {
      if (!selected[index]) continue;
      const group = groups.find(items => items.every(other => !overlaps(index, other)));
      if (group) group.push(index); else groups.push([index]);
    }
    const screenshotPage = 'screenshot' in page ? page : page.page();
    const childFrame = 'parentFrame' in page && page.parentFrame() ? page : null;
    // Labels in one capture must not remove each other's text backgrounds.
    for (const group of groups) {
      const snapshot = await page.evaluateHandle(({ svgs, targets, visibility, inChildFrame }) => {
        const { selector, parent } = visibility;
        const canvas = document.createElement('canvas'); canvas.width = canvas.height = 1;
        const context = canvas.getContext('2d', { willReadFrequently: true })!;
        // The outer text also measures a nested part with the same color and size.
        const sharesPaint = (el: Element) => {
          const outer = el.localName === 'tspan' ? el.parentElement : null;
          if (!outer || ![...outer.childNodes].some(node => node.nodeType === Node.TEXT_NODE && node.textContent?.trim())) return false;
          const own = getComputedStyle(el), base = getComputedStyle(outer);
          return (['fill', 'fillOpacity', 'stroke', 'fontSize', 'fontWeight'] as const).every(name => own[name] === base[name]) && !el.hasAttribute('fill') && !(el as SVGElement).style.fill;
        };
        const texts = targets.filter(el => el instanceof SVGTextContentElement).filter(el =>
          !el.closest('button:disabled, [aria-disabled="true"]') &&
          [...el.childNodes].some(node => node.nodeType === Node.TEXT_NODE && node.textContent?.trim()) &&
          el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && el.getBoundingClientRect().width > 0 &&
          // The page cannot scroll to text before its left or top edge.
          (inChildFrame || el.getBoundingClientRect().right + scrollX > 0 && el.getBoundingClientRect().bottom + scrollY > 0)).map(el => {
          const style = getComputedStyle(el), bounds = el.getBoundingClientRect();
          const matrix = el.getScreenCTM();
          const size = parseFloat(style.fontSize) * (matrix ? Math.min(Math.hypot(matrix.a, matrix.b), Math.hypot(matrix.c, matrix.d)) : 1);
          let reason: string | null = null;
          if (!/^(rgb|hsl|color\(|#[\da-f]|[a-z]+$)/i.test(style.fill) || style.fill.startsWith('url(') || style.fill === 'none' || style.stroke !== 'none' && !(style.stroke === style.fill && style.strokeOpacity === style.fillOpacity)) reason = 'SVG text needs a solid fill without a stroke';
          for (let node: Element | null = el; node; node = parent(node)) {
            const effect = getComputedStyle(node);
            // The opacity of the text itself only changes its color.
            if (node !== el && parseFloat(effect.opacity) !== 1 || effect.filter !== 'none' || effect.backdropFilter !== 'none' || effect.mixBlendMode !== 'normal' || effect.textShadow !== 'none' || effect.maskImage !== 'none' || node.getAnimations().some(animation => animation.playState === 'running')) reason = 'SVG text effects need review';
          }
          context.clearRect(0, 0, 1, 1); context.fillStyle = style.fill; context.fillRect(0, 0, 1, 1);
          const rgba = [...context.getImageData(0, 0, 1, 1).data];
          const alpha = rgba[3] / 255 * parseFloat(style.fillOpacity) * parseFloat(style.opacity);
          const declarations = Array.from(el.style, property => ({ property, value: el.style.getPropertyValue(property), priority: el.style.getPropertyPriority(property) }));
          return { el, selector: selector(el), originalStyle: el.getAttribute('style'), declarations, painted: false, stroked: style.stroke !== 'none', // Pixels cannot show the color of text this small. The font-size rule reports its size.
            shared: size < 5 || sharesPaint(el), reason,
            rgba: [...rgba.slice(0, 3), alpha], rect: { x: bounds.x + scrollX, y: bounds.y + scrollY, width: bounds.width, height: bounds.height },
            required: size >= 24 || size >= 56 / 3 && parseFloat(style.fontWeight) >= 700 ? 3 : 4.5 };
        });
        const placeOf = (el: Element) => { const { x, y, width, height } = el.getBoundingClientRect(); return { x: x + scrollX, y: y + scrollY, width, height }; };
        const layout = () => {
          const boxes = svgs.map(svg => svg.getBoundingClientRect());
          const left = Math.min(...boxes.map(box => box.left)), top = Math.min(...boxes.map(box => box.top));
          const right = Math.max(...boxes.map(box => box.right)), bottom = Math.max(...boxes.map(box => box.bottom));
          const x = Math.floor(left), y = Math.floor(top);
          const viewportClip = { x, y, width: Math.ceil(right) - x, height: Math.ceil(bottom) - y };
          // Keep the sample rectangle in the same document coordinates as the text boxes.
          const clip = inChildFrame
            ? { ...viewportClip, x: x + scrollX, y: y + scrollY }
            : { x: Math.max(0, Math.floor(left + scrollX)), y: Math.max(0, Math.floor(top + scrollY)), width: Math.ceil(right - left), height: Math.ceil(bottom - top) };
          return { clip, viewportClip };
        };
        // A capture of the full page can load images that wait for the user to scroll. The drawing then has a new place.
        const value = { texts, ...layout(), inChildFrame, moved: () => {
          const rects = texts.map(text => placeOf(text.el));
          if (!texts.some(({ el, rect }, index) => el.isConnected && Math.hypot(rects[index].x - rect.x, rects[index].y - rect.y) > 1)) return false;
          texts.forEach((text, index) => { text.rect = rects[index]; });
          Object.assign(value, layout());
          return true;
        } };
        return value;
      }, { svgs, targets: group.map(index => targets[index]), visibility, inChildFrame: childFrame !== null });
      try {
        const info = await snapshot.evaluate(value => ({ clip: value.clip, viewportClip: value.viewportClip, count: value.texts.length, reviewed: value.texts.every(text => text.reason || text.shared) }));
        if (!info.count) continue;
        // No capture can resolve text that already needs review.
        if (info.reviewed) {
          results.push(...await snapshot.evaluate(value => value.texts.map((text): SvgContrast => text.shared ? { selector: text.selector, required: text.required, status: 'passed' } : { selector: text.selector, required: text.required, status: 'unresolved', reason: text.reason! })));
          continue;
        }
        const measure = async ({ clip: area, viewportClip }: { clip: Clip; viewportClip: Clip }) => {
          if (area.width * area.height > largestCapture || !area.width || !area.height) throw new Error('SVG capture size needs review');
          const clip = childFrame ? await projectFrameClip(childFrame, viewportClip) : area;
          if (!clip) throw new Error('SVG frame geometry needs review');
          const images: string[] = [];
          for (const paint of ['hidden', 'black', 'white', 'hidden']) {
            await snapshot.evaluate((value, paint) => {
              for (const text of value.texts) if (!text.reason) {
                text.painted = true;
                text.el.style.setProperty('opacity', paint === 'hidden' ? '0' : '1', 'important');
                text.el.style.setProperty('fill', paint === 'black' ? '#000' : '#fff', 'important');
                text.el.style.setProperty('fill-opacity', '1', 'important');
                // A stroke in the color of the fill only makes the letters thicker.
                if (text.stroked) text.el.style.setProperty('stroke', 'none', 'important');
              }
            }, paint);
            images.push((await screenshotPage.screenshot({ clip, fullPage: !childFrame })).toString('base64'));
          }
          return snapshot.evaluate(async (value, { images, changedReason }) => {
            const rasters: Uint8ClampedArray[] = [];
            let width = 0, height = 0;
            for (const encoded of images) {
              const bytes = Uint8Array.from(atob(encoded), char => char.charCodeAt(0));
              const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
              const canvas = document.createElement('canvas'); width = canvas.width = bitmap.width; height = canvas.height = bitmap.height;
              const context = canvas.getContext('2d', { willReadFrequently: true })!; context.drawImage(bitmap, 0, 0);
              rasters.push(context.getImageData(0, 0, width, height).data); bitmap.close();
            }
            const luminance = (rgb: number[]) => rgb.map(value => { value /= 255; return value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4; }).reduce((sum, value, index) => sum + value * [.2126, .7152, .0722][index], 0);
            // The browser can draw the same curve with a small difference between two captures.
            const noise = 4;
            return value.texts.map((text): SvgContrast => {
              const base = { selector: text.selector, required: text.required };
              if (text.shared) return { ...base, status: 'passed' };
              if (text.reason) return { ...base, status: 'unresolved', reason: text.reason };
              const scaleX = width / value.clip.width, scaleY = height / value.clip.height;
              const startX = Math.max(0, Math.floor((text.rect.x - value.clip.x) * scaleX)), endX = Math.min(width, Math.ceil((text.rect.x + text.rect.width - value.clip.x) * scaleX));
              const startY = Math.max(0, Math.floor((text.rect.y - value.clip.y) * scaleY)), endY = Math.min(height, Math.ceil((text.rect.y + text.rect.height - value.clip.y) * scaleY));
              // The place along the line of the text, for each pixel with low contrast.
              const wide = endX - startX >= endY - startY, low = new Set<number>(), poor: { ratio: number; foreground: number[]; background: number[] }[] = [];
              let clear = Infinity, pixels = 0, changed = 0;
              for (let y = startY; y < endY; y++) for (let x = startX; x < endX; x++) {
                const i = (y * width + x) * 4;
                if (Math.max(...[0, 1, 2].map(channel => Math.abs(rasters[1][i + channel] - rasters[2][i + channel]))) <= noise) continue;
                const background = [...rasters[0].slice(i, i + 3)];
                if (background.some((channel, index) => Math.abs(channel - rasters[3][i + index]) > noise)) changed++;
                const foreground = background.map((channel, index) => text.rgba[index] * text.rgba[3] + channel * (1 - text.rgba[3]));
                const a = luminance(background), b = luminance(foreground);
                const sample = (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
                if (sample < text.required) { low.add(wide ? x : y); poor.push({ ratio: sample, foreground, background }); } else clear = Math.min(clear, sample);
                pixels++;
              }
              // A rotated edge beside the text can change in a few pixels. A background that moves changes more.
              if (changed > pixels / 50) return { ...base, status: 'unresolved', reason: changedReason };
              // The page cannot scroll to the part of the text before its left or top edge.
              if (!pixels && !value.inChildFrame && (text.rect.x < 0 || text.rect.y < 0)) return { ...base, status: 'passed' };
              if (!pixels) return { ...base, status: 'unresolved', reason: 'SVG glyph pixels could not be measured' };
              // A thin line of a chart can go behind the text. The text is readable when less than 10% of it is on the line, and the line is behind less than one letter at a time.
              const letter = Math.min(endX - startX, endY - startY) / 2, places = [...low].sort((a, b) => a - b);
              let run = 0, start = places[0];
              places.forEach((place, index) => { if (index && place - places[index - 1] > 2) start = place; run = Math.max(run, place - start + 1); });
              if (poor.length && poor.length * 10 < pixels && run < letter && places.length * 3 <= Math.max(endX - startX, endY - startY)) return { ...base, status: 'passed', contrastRatio: Math.floor(clear * 100) / 100, pixels };
              if (!poor.length) return { ...base, status: 'passed', contrastRatio: Math.floor(clear * 100) / 100, pixels };
              // Small spots can be behind text that is pale on its main background too. Report the background of most of the text that is hard to read.
              const { ratio, foreground, background } = poor.sort((a, b) => a.ratio - b.ratio)[poor.length >> 1];
              return { ...base, status: 'failed', contrastRatio: Math.floor(ratio * 100) / 100, fgColor: `rgb(${foreground.map(Math.round).join(', ')})`, bgColor: `rgb(${background.join(', ')})`, pixels };
            });
          }, { images, changedReason });
        };
        let measured = await measure(info);
        // A capture can send a resize event, and a chart can then repeat its entry animation. Let it finish.
        for (let retry = 0; retry < 2; retry++) {
          const moved = await snapshot.evaluate(value => value.moved() ? { clip: value.clip, viewportClip: value.viewportClip } : null);
          if (!moved && !measured.some(item => item.reason === changedReason)) break;
          if (!moved) await new Promise(resolve => setTimeout(resolve, 500));
          measured = await measure(moved ?? info);
          if (moved) Object.assign(info, moved);
        }
        results.push(...measured);
      } catch (error) {
        results.push(...await snapshot.evaluate((value, reason) => value.texts.map(text => ({ selector: text.selector, required: text.required, status: 'unresolved' as const, reason })), error instanceof Error ? error.message : String(error)));
      } finally {
        await snapshot.evaluate(value => { for (const text of value.texts) {
          if (!text.painted) continue;
          for (const property of ['opacity', 'fill', 'fill-opacity', ...text.stroked ? ['stroke'] : []]) {
            const original = text.declarations.find(declaration => declaration.property === property);
            if (original) text.el.style.setProperty(property, original.value, original.priority);
            else text.el.style.removeProperty(property);
          }
          // Keep exact markup when the application has not changed other declarations.
          if (text.el.style.length === text.declarations.length && text.declarations.every(({ property, value, priority }) => text.el.style.getPropertyValue(property) === value && text.el.style.getPropertyPriority(property) === priority)) {
            if (text.originalStyle === null) {
              // Flush pending CSSOM changes before removing the style attribute.
              if (text.el.hasAttribute('style')) text.el.removeAttribute('style');
            } else text.el.setAttribute('style', text.originalStyle);
          }
        } });
        await snapshot.dispose();
      }
    }
    await Promise.all(targets.map(target => target.dispose()));
    await Promise.all(svgs.map(svg => svg.dispose()));
  }
  } finally { await Promise.all([visibility.dispose(), inScope?.dispose()]); }
  return results;
}

type Clip = { x: number; y: number; width: number; height: number };

// Project an intact child viewport clip through the content box of each iframe.
async function projectFrameClip(frame: Frame, clip: Clip): Promise<Clip | null> {
  for (let child = frame; ; ) {
    const fits = await child.evaluate(rect => {
      const root = document.compatMode === 'BackCompat' ? document.body : document.documentElement;
      const viewport = window.visualViewport;
      return (!viewport || (viewport.scale === 1 && viewport.offsetLeft === 0 && viewport.offsetTop === 0)) &&
        rect.x >= 0 && rect.y >= 0 && rect.x + rect.width <= root.clientWidth && rect.y + rect.height <= root.clientHeight;
    }, clip);
    if (!fits) return null;
    const parent = child.parentFrame();
    if (!parent) return clip;

    const owner = await child.frameElement();
    try {
      const projected = await owner.evaluate((el, rect) => {
        if (!(el instanceof HTMLIFrameElement) || !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return null;
        const box = el.getBoundingClientRect();
        const style = getComputedStyle(el);
        const x = box.x + parseFloat(style.borderLeftWidth) + parseFloat(style.paddingLeft);
        const y = box.y + parseFloat(style.borderTopWidth) + parseFloat(style.paddingTop);
        // Iframe paint can snap to a different pixel origin at fractional offsets.
        if (!Number.isInteger(x) || !Number.isInteger(y)) return null;
        const result = { ...rect, x: rect.x + x, y: rect.y + y };
        for (let node: Element | null = el; node;) {
          const css = getComputedStyle(node);
          if ([css.transform, css.translate, css.scale, css.rotate, css.perspective, css.filter,
            css.backdropFilter, css.clipPath, css.maskImage].some(value => value !== 'none') ||
            css.zoom !== '1' || css.mixBlendMode !== 'normal' || css.opacity !== '1' || css.clip !== 'auto' ||
            [css.borderTopLeftRadius, css.borderTopRightRadius, css.borderBottomLeftRadius, css.borderBottomRightRadius]
              .some(value => value !== '0px')) return null;

          if (node !== el && node !== document.scrollingElement && css.display !== 'contents') {
            const clipsPaint = /\b(paint|strict|content)\b/.test(css.contain) || css.contentVisibility === 'auto';
            const bounds = node.getBoundingClientRect();
            const left = bounds.x + node.clientLeft, top = bounds.y + node.clientTop;
            if ((clipsPaint || css.overflowX !== 'visible') && (result.x < left || result.x + result.width > left + node.clientWidth)) return null;
            if ((clipsPaint || css.overflowY !== 'visible') && (result.y < top || result.y + result.height > top + node.clientHeight)) return null;
          }
          const root = node.getRootNode();
          node = node.assignedSlot ?? node.parentElement ?? (root instanceof ShadowRoot ? root.host : null);
        }
        return result;
      }, clip);
      if (!projected) return null;
      clip = projected;
    } finally {
      await owner.dispose();
    }
    child = parent;
  }
}
