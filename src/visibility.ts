// Runs in the browser. A semantic group can be visible without its own box.
export function createVisibility() {
  const parent = (el: Element): Element | null => el.assignedSlot ?? el.parentElement ?? (el.getRootNode() instanceof ShadowRoot ? (el.getRootNode() as ShadowRoot).host : null);
  const renderedChildNodes = (el: Element): Node[] => el instanceof HTMLSlotElement ? el.assignedNodes({ flatten: true }) : [...(el.shadowRoot ?? el).childNodes];
  // Match the flat tree that rendering uses: slots and hosts are ancestors.
  const closest = (el: Element | null, query: string): Element | null => {
    for (let node = el; node; node = parent(node)) if (node.matches(query)) return node;
    return null;
  };
  const composedContains = (ancestor: Element, el: Element): boolean => {
    for (let node: Element | null = el; node; node = parent(node)) if (node === ancestor) return true;
    return false;
  };
  const descendants = (root: Element | Document | ShadowRoot): Element[] => [
    ...(root instanceof Element && root.shadowRoot ? descendants(root.shadowRoot) : []),
    ...[...root.querySelectorAll('*')].flatMap(el => [el, ...(el.shadowRoot ? descendants(el.shadowRoot) : [])]),
  ];
  const selector = (el: Element): string => {
    const parts: string[] = [];
    for (let node: Element | null = el; node; node = node.parentElement) {
      const tag = node.tagName.toLowerCase();
      const root = node.getRootNode() as Document | ShadowRoot;
      if (node === document.documentElement) { parts.unshift(tag); break; }
      const siblings = [...(node.parentElement ?? root).children].filter(other => other.tagName === node!.tagName);
      parts.unshift(`${tag}:nth-of-type(${siblings.indexOf(node) + 1})`);
      if (!node.parentElement && root instanceof ShadowRoot) return `${selector(root.host)} >> :scope > ${parts.join(' > ')}`;
    }
    return parts.join(' > ');
  };
  // A search for a long selector looks at each element of the page. Follow the path from parent to child, which is much faster on a large page.
  const followPath = (root: Document | ShadowRoot, path: string): Element | null | undefined => {
    let node: Element | null = null;
    for (const [index, step] of path.split(' > ').entries()) {
      if (index === 0 && step === 'html' && root === document) { node = document.documentElement; continue; }
      const [, tag, place] = /^([a-z][\w-]*):nth-of-type\((\d+)\)$/.exec(step) ?? [];
      if (!tag || index === 0 && root === document) return undefined;
      let child: Element | null = (index ? node! : root).firstElementChild;
      for (let left = Number(place); child; child = child.nextElementSibling) if (child.tagName.toLowerCase() === tag && --left === 0) break;
      if (!child) return null;
      node = child;
    }
    return node;
  };
  const resolveSelector = (value: string): Element | null => {
    let root: Document | ShadowRoot | null = document, element: Element | null = null;
    for (const part of value.split(' >> ')) {
      const path = part.replace(/^:scope > /, ''), found: Element | null | undefined = root && followPath(root, path);
      element = found === undefined ? root?.querySelector(path) ?? null : found;
      root = element?.shadowRoot ?? null;
    }
    return element;
  };
  const opacityOf = (el: Element): number => {
    let opacity = 1;
    for (let node: Element | null = el; node; node = parent(node)) opacity *= parseFloat(getComputedStyle(node).opacity);
    return opacity;
  };
  // Pages can put an exact copy on a text to give a part of it a different color. The two read as one text.
  const copies = (one: Element, two: Element) => {
    const a = one.getBoundingClientRect(), b = two.getBoundingClientRect();
    return one !== two && !one.contains(two) && !two.contains(one) && one.textContent!.trim() === two.textContent!.trim() && getComputedStyle(one).font === getComputedStyle(two).font &&
      Math.max(Math.abs(a.left - b.left), Math.abs(a.right - b.right), Math.abs(a.top - b.top), Math.abs(a.bottom - b.bottom)) < 1;
  };
  // A script can fade text in or out. Wait for the end of the fade. Return the elements that changed, and tell if each one still changes.
  const settleOpacity = async (elements: Element[], limit = 1500): Promise<Map<Element, boolean>> => {
    // Text that pulses stands still for a moment at the end of each cycle, so the end of a fade needs two equal steps.
    const last = new Map(elements.map(el => [el, opacityOf(el)])), still = new Map<Element, number>(), end = performance.now() + limit;
    // A fade that repeats without end does not settle. Do not wait for it.
    const endless = new Set(document.getAnimations().flatMap(({ effect, playState, playbackRate }) => playState === 'running' && playbackRate !== 0 && effect instanceof KeyframeEffect && effect.target && !effect.pseudoElement && effect.getTiming().iterations === Infinity && effect.getKeyframes().some(frame => 'opacity' in frame) ? [effect.target] : []));
    const pulses = new Set(endless.size ? elements.filter(el => { for (let node: Element | null = el; node; node = parent(node)) if (endless.has(node)) return true; return false; }) : []);
    const settled = (el: Element) => pulses.has(el) || !el.isConnected || last.get(el) === 1 || (still.get(el) ?? 0) >= 2;
    const changed = new Set<Element>();
    while (!elements.every(settled) && performance.now() < end) {
      // A busy page can stand still between two times. It moves the text only when it draws a frame.
      await new Promise(resolve => setTimeout(resolve, 60));
      await Promise.race([new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))), new Promise(resolve => setTimeout(resolve, 500))]);
      for (const el of elements) {
        if (!el.isConnected) continue;
        const opacity = opacityOf(el), moved = Math.abs(opacity - last.get(el)!) > .004;
        still.set(el, moved ? 0 : (still.get(el) ?? 0) + 1);
        if (moved) { changed.add(el); last.set(el, opacity); }
      }
    }
    return new Map([...changed, ...pulses].map(el => [el, pulses.has(el) || !settled(el)]));
  };
  // Screen reader styles use several clips that leave no visible area, such as rect(1px, 1px, 1px, 1px) and inset(100%).
  const emptyClip = (clip: string) => {
    const [top, right, bottom, left] = clip.match(/^rect\((.*)\)$/)?.[1].split(/,\s*/).map(parseFloat) ?? [];
    return right <= left || bottom <= top;
  };
  const emptyInset = (path: string) => {
    // A polygon with each point on one place, or on one line, shows nothing.
    const points = path.match(/^polygon\((?:(?:nonzero|evenodd),? )?([^()]*)\)$/)?.[1].split(',').map(point => point.trim().split(/\s+/));
    if (points) return [0, 1].some(axis => points.every(point => point[axis] === points[0][axis]));
    const values = path.match(/^inset\(([^()]*)\)$/)?.[1].trim().split(/\s+/) ?? [];
    if (!values.length || values.some(value => !/^(?:[\d.]+%|0px)$/.test(value))) return false;
    const [top, right = top, bottom = top, left = right] = values.map(parseFloat);
    return top + bottom >= 100 || left + right >= 100;
  };
  // Content placed far before the start of the page is hidden on purpose. A user cannot scroll to it.
  const parked = (node: HTMLElement, style: CSSStyleDeclaration) => {
    const distance = 900;
    if (!(parseFloat(style.left) <= -distance || parseFloat(style.top) <= -distance)) return false;
    const bounds = node.getBoundingClientRect();
    return bounds.right + scrollX <= -distance || bounds.bottom + scrollY <= -distance;
  };
  // An empty clip hides the element completely.
  const clippedAway = (el: Element) => {
    for (let node: Element | null = el; node; node = parent(node)) {
      const style = getComputedStyle(node);
      if (node instanceof HTMLElement && ['absolute', 'fixed'].includes(style.position) && (emptyInset(style.clipPath) || emptyClip(style.clip))) return true;
    }
    return false;
  };
  const visuallyHidden = (el: Element) => {
    for (let node: Element | null = el; node; node = parent(node)) {
      const style = getComputedStyle(node);
      if (!(node instanceof HTMLElement) || style.display === 'contents') continue;
      // Screen reader styles remove the box from the layout. An empty clip on a box that keeps its space can be a mistake.
      if ((style.position === 'absolute' || style.position === 'fixed') && (emptyInset(style.clipPath) || emptyClip(style.clip) || parked(node, style))) return true;
    }
    return false;
  };
  // The browser updates every range when a node leaves the page. A new range for each text makes these changes slow.
  const range = document.createRange();
  const textNodeRects = (nodes: Iterable<Node>, { includeWhitespace = false } = {}) => {
    const rects: DOMRect[] = [];
    for (const node of nodes) {
      if (node.nodeType !== Node.TEXT_NODE || !node.textContent || !includeWhitespace && !node.textContent.trim()) continue;
      range.selectNodeContents(node);
      rects.push(...[...range.getClientRects()].filter(rect => rect.width > 0 && rect.height > 0));
    }
    return rects;
  };
  const textRects = (el: Element) => textNodeRects(el.childNodes);
  // A link in a web component can show its text through a slot. This text is then a part of the line of the link.
  const ownTextNodes = (el: Element) => [...el.childNodes].flatMap(node => node instanceof HTMLSlotElement ? node.assignedNodes({ flatten: true }) : [node]).filter(node => node.nodeType === Node.TEXT_NODE && node.textContent?.trim());
  const ownTextRects = (el: Element) => textNodeRects(ownTextNodes(el));
  // An open modal dialog covers the page until a user closes it. Its backdrop can be the dialog, a parent, or a separate fixed box.
  // A page can open a dialog without dialog attributes. Its layer covers the window, dims the page, and has a control.
  const dimmedLayer = () => {
    const width = document.documentElement.clientWidth, height = innerHeight;
    const corners = [[1, 1], [width - 2, 1], [1, height - 2], [width - 2, height - 2]].map(([x, y]) => document.elementFromPoint(x, y));
    const still = getComputedStyle(document.documentElement).overflowY === 'hidden' || document.documentElement.scrollHeight <= height;
    const alphaOf = (style: CSSStyleDeclaration) => parseFloat(/^rgba\(.*, ([\d.]+)\)$/.exec(style.backgroundColor)?.[1] ?? '1') * parseFloat(style.opacity);
    // The layer of the dialog can be clear, with an empty box directly below it that dims the page.
    const dimsBelow = (layer: Element) => {
      const below = document.elementsFromPoint(1, 1).find(other => !layer.contains(other)), box = below?.getBoundingClientRect();
      if (!below || !box || below.contains(layer) || below.textContent?.trim() || box.left > 0 || box.top > 0 || box.right < width || box.bottom < height) return false;
      const style = getComputedStyle(below), alpha = alphaOf(style);
      return style.position === 'fixed' && alpha > 0 && alpha < 1;
    };
    let dims = false;
    for (let node = corners[0]; node && !node.matches('html, body'); node = node.parentElement) {
      const box = node.getBoundingClientRect(), style = getComputedStyle(node);
      if (box.left > 0 || box.top > 0 || box.right < width || box.bottom < height) return null;
      const alpha = alphaOf(style);
      dims ||= alpha > 0 && alpha < 1 || style.backdropFilter !== 'none';
      if (!node.querySelector('button, a[href], [role="button"], input, select')) {
        // The layer that blurs the page and the window with its controls can be beside each other.
        const layer = node, panel = dims && style.position === 'fixed' && [...node.parentElement?.children ?? []].find(other => {
          const place = other.getBoundingClientRect();
          return other !== layer && corners.every(corner => layer.contains(corner) || other.contains(corner)) && getComputedStyle(other).position === 'fixed' && !!other.querySelector('button, a[href], [role="button"], input, select') && other.contains(document.elementFromPoint((place.left + place.right) / 2, (place.top + place.bottom) / 2));
        });
        if (panel) return panel;
        continue;
      }
      return (dims || dimsBelow(node)) && (style.position === 'fixed' || style.position === 'absolute' && still) && corners.every(corner => node!.contains(corner)) ? node : null;
    }
    return null;
  };
  const openModals = () => {
    const modals = [...document.querySelectorAll('dialog:modal, [role="dialog"][aria-modal="true"], [role="alertdialog"][aria-modal="true"]')].filter(visible), layer = dimmedLayer();
    return layer && !modals.some(modal => layer.contains(modal) || modal.contains(layer)) ? [...modals, layer] : modals;
  };
  // Empty elements at both ends of a dialog return the focus to the dialog. A user cannot reach the page behind it with the Tab key.
  const guardsFocus = (modal: Element) => [modal, modal.parentElement].some(box => {
    const guards = box && box !== document.body ? [...box.children].filter(node => node.getAttribute('tabindex') === '0' && !node.childNodes.length) : [];
    return guards.length > 1 && !!(guards[0].compareDocumentPosition(guards.at(-1)!) & Node.DOCUMENT_POSITION_FOLLOWING) && guards[0].nextElementSibling !== guards.at(-1);
  });
  // A see-through button can stay at one place of the window while the page scrolls. It covers the text of the page only until the user scrolls.
  const floatingLayer = (node: Element, el: Element): Element | null => {
    const style = getComputedStyle(node), alpha = parseFloat(/^rgba\(.*, ([\d.]+)\)$/.exec(style.backgroundColor)?.[1] ?? '1');
    if (!alpha || alpha === 1 && style.opacity === '1' || document.documentElement.scrollHeight < innerHeight * 1.25) return null;
    let layer: Element | null = node;
    while (layer && getComputedStyle(layer).position !== 'fixed') layer = parent(layer);
    if (!layer || composedContains(layer, el) || layer.getBoundingClientRect().height > innerHeight / 4) return null;
    for (let box: Element | null = el; box; box = parent(box)) if (/^(?:fixed|sticky)$/.test(getComputedStyle(box).position)) return null;
    return layer;
  };
  const linePoints = (line: DOMRect) => [.05, .2, .35, .5, .65, .8, .95].map(part => document.elementsFromPoint(line.left + (line.right - line.left) * part, (line.top + line.bottom) / 2));
  const modalLayer = (node: Element, el: Element, modals = openModals()) => {
    if (!modals.length || modals.some(modal => modal.contains(el)) || node.contains(el)) return false;
    if (modals.some(modal => modal.contains(node))) return true;
    const box = node.getBoundingClientRect();
    if (box.left > 0 || box.top > 0 || box.right < document.documentElement.clientWidth || box.bottom < innerHeight) return false;
    // The layer can also be a shape in a drawing. The box around the drawing then has the position.
    for (let layer: Element | null = node; layer && !layer.contains(el); layer = parent(layer)) if (/^(?:fixed|absolute)$/.test(getComputedStyle(layer).position)) return true;
    return false;
  };
  const identityFilter = (filter: string) => filter === 'none' || (filter.match(/[a-z-]+\([^()]*\)|\S+/g) ?? []).every(part =>
    /^(?:blur\(0(?:px)?\)|hue-rotate\(0(?:deg)?\)|(?:grayscale|invert|sepia)\(0%?\)|(?:brightness|contrast|opacity|saturate)\((?:1|100%)\))$/.test(part));
  const renderedTextRects = (el: Element) => textNodeRects(renderedChildNodes(el));
  const generatedTextStyles = (el: Element) => ['::before', '::after'].flatMap(pseudo => {
    const style = getComputedStyle(el, pseudo);
    const fragments: string[] = [];
    for (const token of style.content.match(/"(?:[^"\\]|\\.)*"|[a-z-]+\((?:[^()"\\]|"(?:[^"\\]|\\.)*")*\)|\/|\S+/gi) ?? []) {
      if (token === '/') break;
      const literal = token.startsWith('"') ? token.slice(1, -1) : null;
      fragments.push(literal?.replace(/\\([\da-f]{1,6})\s?|\\(.)/gi, (_: string, hex: string | undefined, escaped: string) => hex ? String.fromCodePoint(Math.min(parseInt(hex, 16), 0x10ffff)) : escaped) ?? '\0');
    }
    const text = fragments.some(fragment => fragment !== '\0' && fragment.trim()) ? fragments.join('') : '';
    const counter = [...style.content.matchAll(/(?:^|\s)(counters?\([^)]*\))/g)].some(([, value]) => !/,\s*none\)$/.test(value));
    if ((!text.trim() && !counter) || style.display === 'none' || style.visibility !== 'visible' || (style.display !== 'contents' && parseFloat(style.opacity) === 0) || parseFloat(style.fontSize) === 0) return [];
    return [{ pseudo, style, text }];
  });
  // A copy of the generated text gives its place. The browser lays out the page again after each change, so measure many elements with one change.
  const measureGeneratedText = (targets: Element[]): Map<Element, DOMRect[] | null> => {
    const results = new Map<Element, DOMRect[] | null>(), attribute = 'data-lintapple-measure', token = Math.random().toString(36).slice(2);
    const probes = targets.flatMap(el => {
      const styles = generatedTextStyles(el);
      results.set(el, []);
      if (!styles.length) return [];
      // shortcut: Counter text needs review inside clips; add browser text geometry to measure it.
      if (styles.some(({ text }) => !text || text.includes('\0'))) { results.set(el, null); return []; }
      const copies = styles.map(({ pseudo, style, text }) => {
        const span = document.createElement('span');
        for (const property of style) span.style.setProperty(property, style.getPropertyValue(property), 'important');
        span.style.setProperty('content', 'normal', 'important');
        span.textContent = text;
        span.setAttribute(attribute, `${token}-text`);
        return { pseudo, span };
      });
      return [{ el, copies, box: el.getBoundingClientRect(), previous: el.getAttribute(attribute) }];
    });
    const sheets = new Map([...new Set(probes.map(({ el }) => el.getRootNode() as Document | ShadowRoot))].map(root => [root, [...root.adoptedStyleSheets]]));
    const rule = (pseudo: string) => `[${attribute}~="${token}"][${attribute}~="${pseudo}"]${pseudo}, [${attribute}="${token}-text"]${pseudo}{content:none!important}`;
    const moved: Element[] = [];
    try {
      for (const { el, copies } of probes) el.setAttribute(attribute, [token, ...copies.map(({ pseudo }) => pseudo)].join(' '));
      for (const [root, own] of sheets) {
        const sheet = new CSSStyleSheet();
        sheet.replaceSync(rule('::before') + rule('::after'));
        root.adoptedStyleSheets = [...own, sheet];
      }
      const replaced = probes.filter(({ el, copies }) => {
        if (copies.every(({ pseudo }) => getComputedStyle(el, pseudo).content === 'none')) return true;
        results.set(el, null);
        return false;
      });
      for (const { el, copies } of replaced) for (const { pseudo, span } of copies) el.insertBefore(span, pseudo === '::before' ? el.firstChild : null);
      for (const { el, copies, box } of replaced) {
        const now = el.getBoundingClientRect();
        // A copy can change the layout of the other elements in the group.
        if (probes.length > 1 && (['left', 'top', 'right', 'bottom'] as const).some(edge => Math.abs(now[edge] - box[edge]) > .1)) moved.push(el);
        else results.set(el, copies.flatMap(({ span }) => textRects(span)));
      }
    } finally {
      for (const { copies } of probes) for (const { span } of copies) span.remove();
      for (const [root, own] of sheets) root.adoptedStyleSheets = own;
      for (const { el, previous } of probes) if (previous === null) el.removeAttribute(attribute); else el.setAttribute(attribute, previous);
    }
    for (const el of moved) results.set(el, measureGeneratedText([el]).get(el)!);
    return results;
  };
  const generatedTextRects = (el: Element) => measureGeneratedText([el]).get(el)!;
  // Some interfaces keep text for screen readers at an opacity such as 0.01. A user cannot see it.
  const faint = .03;
  // The browser does not draw the back of a box with a hidden back, such as the other side of a flip card. An outer 3D box can turn this box again.
  const turnedAway = (el: Element): boolean => {
    const turn = (node: Element) => {
      const { transform, rotate } = getComputedStyle(node), parts = rotate.split(' '), angle = parts.pop();
      const own = rotate === 'none' ? '' : parts.length === 3 ? `rotate3d(${parts.join(', ')}, ${angle})` : `rotate${(parts[0] ?? 'z').toUpperCase()}(${angle})`;
      return new DOMMatrix(own).multiply(new DOMMatrix(transform === 'none' ? '' : transform));
    };
    let matrix = turn(el);
    for (let node = parent(el); node && getComputedStyle(node).transformStyle === 'preserve-3d'; node = parent(node)) matrix = turn(node).multiply(matrix);
    return matrix.m33 < .001;
  };
  const ancestorsVisible = (el: Element): boolean => {
    for (let node: Element | null = el; node; node = parent(node)) {
      const style = getComputedStyle(node);
      if (node instanceof HTMLDetailsElement && !node.open && el !== node) {
        const summary: Element | undefined = [...node.children].find(child => child.tagName === 'SUMMARY');
        if (!summary || !composedContains(summary, el)) return false;
      }
      if (style.backfaceVisibility === 'hidden' && turnedAway(node)) return false;
      if (node.hasAttribute('inert') || style.display === 'none' || (style.display !== 'contents' && (style.contentVisibility === 'hidden' || parseFloat(style.opacity) < faint))) return false;
    }
    return true;
  };
  const visible = (el: Element | null | undefined): boolean => {
    if (!el?.isConnected || el.closest('[inert]')) return false;
    const bounds = el.getBoundingClientRect();
    const boxVisible = el.checkVisibility({ checkVisibilityCSS: true }) && bounds.width > 0 && bounds.height > 0;
    if (!boxVisible && !generatedTextStyles(el).length && (getComputedStyle(el).visibility !== 'visible' || !textRects(el).length)) return false;
    return ancestorsVisible(el);
  };
  // Rendered text can belong to a host or slot without giving that element a box.
  const hasRenderedText = (el: Element, { includeWhitespace = true } = {}): boolean => el.isConnected && getComputedStyle(el).visibility === 'visible' && textNodeRects(renderedChildNodes(el), { includeWhitespace }).length > 0 && ancestorsVisible(el);
  const hasVisibleContent = (el: Element | null | undefined): boolean => !!el?.isConnected && (visible(el) || hasRenderedText(el) || descendants(el).some(visible) || el instanceof HTMLSlotElement && el.assignedElements({ flatten: true }).some(hasVisibleContent));
  const scopeRoots = (selectors: readonly string[]): Element[] => selectors.map(value => {
    const matches = document.querySelectorAll(value);
    if (matches.length !== 1 || !hasVisibleContent(matches[0]))
      throw new Error(`Page scope must match one visible element: ${value}`);
    return matches[0];
  });
  // Text that never stops fading looks different at each moment. Hold it at one moment, so each check gives the same result.
  // Use its faintest visible moment. Text that shows completely for more than half of the time is readable then, so use that moment.
  const holdFades = () => {
    const held: { animation: Animation; target: Element; time: CSSNumberish; rate: number; shown: boolean; at: CSSNumberish; best: CSSNumberish }[] = [], moment = new Map<string, { at: number | null; best: number; shown: boolean }>();
    for (const animation of document.getAnimations()) {
      const { effect, currentTime: time, playbackRate: rate } = animation, target = effect instanceof KeyframeEffect ? effect.target : null;
      if (!(effect instanceof KeyframeEffect) || !target || effect.pseudoElement || time === null || animation.playState !== 'running' || animation.timeline !== document.timeline || !target.textContent?.trim()) continue;
      const { iterations, duration, delay = 0, direction, easing } = effect.getTiming(), frames = effect.getKeyframes();
      if (iterations !== Infinity || typeof duration !== 'number' || duration <= 0 || !frames.some(frame => 'opacity' in frame)) continue;
      // A rate of zero stops the animation, but a later style change can still pause it.
      animation.playbackRate = 0;
      const key = JSON.stringify([duration, delay, direction, easing, frames, getComputedStyle(target).animationTimingFunction]);
      if (!moment.has(key)) {
        // A negative delay skips the start of the animation. Use the first cycle that shows completely.
        const start = delay + duration * Math.ceil(Math.max(0, -delay) / duration);
        const moments = Array.from({ length: 20 }, (_, index) => start + duration * index / 20).map(at => { animation.currentTime = at; return { at, opacity: parseFloat(getComputedStyle(target).opacity) }; });
        const full = moments.filter(({ opacity }) => opacity >= .99), shown = full.length > moments.length / 2;
        moment.set(key, { at: (shown ? full[full.length >> 1] : moments.filter(({ opacity }) => opacity >= .1).sort((a, b) => a.opacity - b.opacity)[0])?.at ?? null, best: moments.reduce((a, b) => b.opacity > a.opacity ? b : a).at, shown });
      }
      const { at, best, shown } = moment.get(key)!;
      animation.currentTime = at ?? time;
      held.push({ animation, target, time, rate, shown, at: at ?? time, best });
    }
    // Text that is not readable at its strongest moment is never readable.
    const strongest = (on: boolean) => { for (const { animation, shown, at, best } of held) if (!shown) animation.currentTime = on ? best : at; };
    return { strongest, targets: held.filter(({ shown }) => !shown).map(({ target }) => target), release: (all: boolean) => { for (const entry of held.splice(0)) { if (entry.shown && !all) { held.push(entry); continue; } entry.animation.playbackRate = entry.rate; entry.animation.currentTime = entry.time; } } };
  };
  return { holdFades, visuallyHidden, clippedAway, opacityOf, settleOpacity, copies, openModals, guardsFocus, identityFilter, parent, closest, composedContains, descendants, renderedChildNodes, selector, resolveSelector, textNodeRects, textRects, ownTextNodes, ownTextRects, renderedTextRects, measureGeneratedText, generatedTextRects, visible, hasRenderedText, hasVisibleContent, generatedTextStyles, scopeRoots, modalLayer, floatingLayer, linePoints };
}
