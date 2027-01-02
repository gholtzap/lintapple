import type { AuditInput, PageReport, Finding, SuppressedFinding, AddFinding, RuleId, ContrastData, PageCheckOptions, Color } from './types.js';
type Bounds = Pick<DOMRect, 'left' | 'top' | 'right' | 'bottom'>;
interface Clip { element: Element; bounds: Bounds; x: boolean; y: boolean }
// Runs in the browser. Use one report shape for all design rules.
export async function audit({ policy, contrast, accessibility, format, visibility, svgContrast = [], textOverlaps = [], fades = [], strongest, options }: AuditInput & { options?: PageCheckOptions }): Promise<Omit<PageReport, 'frameCoverage'>> {
  for (const rule of [...policy.typeRules, ...policy.controlSizeRules, ...policy.iconSizeRules, ...policy.exceptions]) document.querySelector(rule.selector);
  for (const rule of policy.controlGapRules) document.querySelector(rule.selector);
  for (const container of policy.controlContainers) document.querySelector(container);
  for (const rule of policy.alignmentRules) { document.querySelector(rule.selector); document.querySelector(rule.itemSelector); }
  for (const selector of policy.fullImageSelectors) document.querySelector(selector);
  for (const rule of policy.contentInsetRules) { document.querySelector(rule.selector); document.querySelector(rule.contentSelector); }
  for (const rule of policy.layoutSeparationRules) {
    document.querySelector(rule.selector);
    document.querySelector(rule.before);
    document.querySelector(rule.after);
  }
  const { visuallyHidden, clippedAway, opacityOf, settleOpacity, openModals, guardsFocus, identityFilter, parent, closest, composedContains, descendants, renderedChildNodes, selector, resolveSelector, textNodeRects, textRects, renderedTextRects, measureGeneratedText, generatedTextRects, visible, hasRenderedText, hasVisibleContent, generatedTextStyles, modalLayer } = visibility;
  const ownText = (el: Element) => [...el.childNodes].map(node => node.nodeType === Node.TEXT_NODE ? node.textContent : '').join('');
  const roots = options?.scope && visibility.scopeRoots(options.scope);
  const inReportScope = (el: Element): boolean => {
    if (!roots) return true;
    for (let node: Element | null = el; node; node = parent(node))
      if (roots.includes(node)) return true;
    return false;
  };
  const stableKey = (el: Element): string | undefined => {
    const root = el.getRootNode() as Document | ShadowRoot;
    const attributes = options?.identityAttribute ? [options.identityAttribute, 'id'] : ['id'];
    for (const attribute of attributes) {
      const value = el.getAttribute(attribute);
      if (!value) continue;
      const key = `[${attribute}=${CSS.escape(value)}]`;
      if (root.querySelectorAll(key).length !== 1) continue;
      if (!(root instanceof ShadowRoot)) return key;
      const host = stableKey(root.host);
      if (host) return `${host} >> ${key}`;
    }
    return undefined;
  };
  // Elements from one template have the same tags and classes up to their list, table, or section.
  const patternOf = (el: Element): string => {
    const parts: string[] = [];
    for (let node: Element | null = el; node && parts.length < 4; node = parent(node))
      parts.unshift([node.localName, ...node.classList].join('.'));
    return parts.join(' > ');
  };
  const findings: Finding[] = [];
  const add: AddFinding = (rule, element, actual, expected, fix, related, details = {}) => {
    if (!inReportScope(element) && !(related && inReportScope(related))) return;
    const pseudo = details.selector?.match(/::[\w-]+$/)?.[0];
    const exception = policy.exceptions.find(e => e.rules.includes(rule) && (element.matches(e.selector) || !!pseudo && e.selector.endsWith(pseudo) && element.matches(e.selector.slice(0, -pseudo.length))));
    if (exception) { suppressed.push({ rule, selector: selector(element), reason: exception.reason }); return; }
    const elementKey = options?.identityAttribute || roots ? stableKey(element) : undefined;
    const pattern = patternOf(element) + (pseudo ?? '');
    const relatedElementKey = related && (options?.identityAttribute || roots) ? stableKey(related) : undefined;
    findings.push(format(rule, selector(element), actual, expected, fix, {
      pattern,
      ...(related ? { relatedSelector: selector(related) } : {}),
      ...(elementKey ? { elementKey: elementKey + (pseudo ?? '') } : {}),
      ...(relatedElementKey ? { relatedElementKey } : {}),
      ...details,
    }));
  };
  const suppressed: SuppressedFinding[] = [];
  const allElements = document.body ? [document.body, ...descendants(document.body)] : [];
  const elements = allElements.filter(visible);
  const places = new Map<Element, { container: Element | ShadowRoot; index: number }>();
  const setPlaces = (containers: Element[]) => {
    for (const element of containers) for (const container of [element, element.shadowRoot]) if (container) [...container.children].forEach((child, index) => places.set(child, { container, index }));
  };
  // A clock or a live list can put a new element in the place of an element.
  const current = (el: Element): Element | null => {
    if (el.isConnected) return el;
    const place = places.get(el);
    if (!place) return null;
    const container = place.container instanceof ShadowRoot ? place.container : current(place.container), next = container?.children[place.index];
    return next?.isConnected && next.localName === el.localName ? next : null;
  };
  setPlaces(allElements);
  if (!elements.length) throw new Error('Page has no visible body. Wait for the interface before checking it.');
  if (elements.length > 20000) throw new Error('Page exceeds the 20000 element limit. Check a smaller page or component.');
  const hovered = allElements.findLast(el => el.matches(':hover'));
  let titleOwner: Element | null | undefined = hovered;
  // Follow the flat tree, as the browser does when it finds the title to show.
  while (titleOwner && !(titleOwner instanceof HTMLElement && titleOwner.hasAttribute('title')))
    titleOwner = parent(titleOwner);
  const title = titleOwner?.getAttribute('title');
  if (title?.trim()) {
    for (let trigger = hovered; trigger; trigger = parent(trigger) ?? undefined) {
      const declared = (trigger.getAttribute('data-ui-tooltip') ?? '').split(/\s+/).filter(Boolean);
      const described = (trigger.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(Boolean);
      const root = trigger.getRootNode() as Document | ShadowRoot;
      const openLabel = [...new Set([...declared, ...described])].some(id => {
        const matches = root.querySelectorAll(`#${CSS.escape(id)}`);
        const label = matches[0];
        return matches.length === 1 && (declared.includes(id) || label.matches('[role="tooltip"]')) &&
          hasVisibleContent(label) && !visuallyHidden(label) &&
          [label, ...descendants(label)].some(node => visible(node) && !visuallyHidden(node) &&
            (textRects(node).length > 0 || generatedTextStyles(node).length > 0));
      });
      if (!openLabel) continue;
      add('native-tooltip-conflict', trigger, `an open custom tooltip and a native title=${JSON.stringify(title)}`,
        'only the custom tooltip on hover', 'Remove the HTML title. Keep the accessible name.',
        titleOwner === trigger ? null : titleOwner, { category: 'design', phase: 'hover', status: 'failed' });
      break;
    }
  }
  // DOM elements that paint an icon box. CSS images and generated content are not included.
  const domIcons = 'svg, img, canvas';
  const styles = new Map(elements.map(el => [el, getComputedStyle(el)]));
  const styleOf = (el: Element) => styles.get(el) ?? getComputedStyle(el);
  // The alpha is the fourth comma-separated value or the value after the slash.
  const clearColor = (color: string) => {
    const args = /\(([^()]*)\)$/.exec(color.trim())?.[1];
    const alpha = args?.includes('/') ? args.split('/')[1].trim() : args?.split(',')[3]?.trim();
    return color === 'transparent' || alpha !== undefined && (alpha === 'none' || parseFloat(alpha) <= 0);
  };
  const semanticControls: Element[] = [];
  const dropdownControls: Element[] = [];
  // The engine stops at a table cell that is not in a row. This cell has no table role in a browser. The engine reads a plain group instead.
  const looseCells = [document.documentElement, ...descendants(document.documentElement)].filter(el => el instanceof HTMLTableCellElement && (el.cellIndex < 0 || !el.closest('table')) && !el.hasAttribute('role'));
  const readLooseCells = () => { for (const cell of looseCells) cell.getAttribute = name => name === 'role' ? 'group' : Element.prototype.getAttribute.call(cell, name); };
  const restoreLooseCells = () => { for (const cell of looseCells) delete (cell as Partial<Element>).getAttribute; };
  readLooseCells();
  contrast.setup(document);
  try {
    for (const el of elements) {
      // The engine's tree omits some rendered elements, such as slots.
      const role = contrast.utils.getNodeFromTree(el) ? contrast.commons.aria.getRole(el, { fallback: true }) : null;
      if (el.matches('button, input[type="button"], input[type="submit"], input[type="reset"], input[type="image"]') || role === 'button') semanticControls.push(el);
      if (el.matches('select') || role === 'combobox') dropdownControls.push(el);
    }
  } finally { contrast.teardown(); restoreLooseCells(); }
  const controls = semanticControls.filter(el => !visuallyHidden(el));
  const loadedImages = new Set<Element>();
  const pendingImages = new Map<Element, HTMLImageElement>();
  const imageControls = elements.filter(el => el.matches('input[type="image"][src]') && inReportScope(el) && !visuallyHidden(el));
  if (imageControls.length) {
    const decodes = imageControls.map(async el => {
      const image = new Image();
      pendingImages.set(el, image);
      image.src = (el as HTMLInputElement).src;
      try { await image.decode(); loadedImages.add(el); }
      catch { /* A failed image can paint its alternate text. */ }
      finally { pendingImages.delete(el); }
    });
    // Use one budget for all probes so a pending image cannot stop the page check.
    let timer: number | undefined;
    try {
      await Promise.race([Promise.all(decodes), new Promise<void>(resolve => { timer = window.setTimeout(resolve, 500); })]);
    } finally { window.clearTimeout(timer); }
  }
  const unresolvedImageText = new Set(pendingImages.keys());
  for (const image of pendingImages.values()) image.removeAttribute('src');
  const isText = (el: Element) => {
    let groupLabel = false;
    if (el instanceof HTMLOptGroupElement && el.label.trim()) {
      const select = el.closest('select');
      groupLabel = !!select && !(getComputedStyle(select).appearance === 'base-select' && el.querySelector(':scope > legend'));
    }
    // Include direct shadow-root text while preserving light-DOM and native-control ownership.
    return textRects(el).length > 0 || !!el.shadowRoot && hasRenderedText(el, { includeWhitespace: false }) || el.matches('textarea, select') || groupLabel ||
      el instanceof HTMLOptionElement && el.text.trim().length > 0 && !!el.closest('select')?.matches('select[multiple], select[size]:not([size="0"]):not([size="1"])') ||
      el instanceof HTMLInputElement && !['checkbox', 'radio', 'range', 'color'].includes(el.type) && !loadedImages.has(el);
  };
  // Rendered size: CSS zoom and SVG viewport scaling change the layout size. CSS transforms do not.
  const textScale = (el: Element): number | null => {
    let scale = (el as Element & { currentCSSZoom?: number }).currentCSSZoom ?? 1;
    let graphic: Element | null = el instanceof SVGGraphicsElement ? el : closest(el, 'foreignObject');
    while (graphic instanceof SVGGraphicsElement) {
      let root: SVGGraphicsElement = graphic;
      while (root.ownerSVGElement) root = root.ownerSVGElement;
      // Map to the outer SVG viewport without HTML transforms or zoom. getCTM stops at nested viewports.
      const viewBox = root.getCTM(), screen = root.getScreenCTM(), own = graphic.getScreenCTM();
      if (!viewBox || !screen || !own) return null;
      const matrix = viewBox.multiply(screen.inverse().multiply(own));
      const x = Math.hypot(matrix.a, matrix.b), y = Math.hypot(matrix.c, matrix.d);
      if (!(x > 0 && y > 0) || Math.abs(x - y) > 1e-3 * Math.max(x, y) || Math.abs(matrix.a * matrix.c + matrix.b * matrix.d) > 1e-3 * x * y) return null;
      scale *= x;
      graphic = closest(parent(root), 'foreignObject');
    }
    return scale;
  };
  // A pending image can still load, so its button text is not confirmed.
  const fontFinding = (rule: 'font-size' | 'font-family', el: Element, actual: string, expected: string, fix: string, pseudo: string, status?: 'unresolved') => {
    const pending = !pseudo && unresolvedImageText.has(el);
    add(rule, el, pending ? `${actual} with unconfirmed image fallback text` : actual, expected,
      pending ? 'Wait for the image to load or fail. Check the fallback text if it appears.' : fix, undefined,
      { selector: `${selector(el)}${pseudo}`, ...(pending || status ? { status: 'unresolved' as const } : {}) });
  };
  const checkFontSize = (el: Element, style: CSSStyleDeclaration, pseudo = '') => {
    const scale = textScale(el);
    if (scale === null) {
      fontFinding('font-size', el, 'text with a stretched or skewed SVG scale', 'a measurable text size', 'Use a uniform SVG scale for text, or review the text size.', pseudo, 'unresolved');
      return;
    }
    const size = parseFloat(style.fontSize) * scale;
    const tooltip = closest(el, '[role="tooltip"]');
    const sizes = policy.typeRules.find(rule => {
      const role = closest(el, rule.selector);
      return role && (!tooltip || composedContains(tooltip, role));
    })?.sizes ?? policy.fontSizes;
    if (!sizes.some(allowed => Math.abs(size - allowed) < 0.1))
      fontFinding('font-size', el, `${scale === 1 ? size : Number(size.toFixed(3))}px`, `one of ${sizes.join(', ')}px`, 'Use a configured size for this text role.', pseudo);
  };
  const unescapeFamily = (value: string) => value.replace(/\\([\da-f]{1,6})\s?|\\(.)/gi, (_: string, hex: string | undefined, escaped: string) => hex ? String.fromCodePoint(Math.min(parseInt(hex, 16), 0x10ffff)) : escaped);
  const fontFamilies = (value: string) => [...value.matchAll(/\s*(?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'|([^,]*))\s*(?:,|$)/g)]
    .map(match => unescapeFamily(match[1] ?? match[2] ?? match[3].trim().replace(/\s+/g, ' '))).filter(Boolean);
  const approvedFont = (family: string) => policy.fonts.some(font => font.toLowerCase() === family.toLowerCase());
  // Generic families and the Apple system aliases always resolve to a platform font.
  const systemFamilies = new Set(['serif', 'sans-serif', 'monospace', 'cursive', 'fantasy', 'math', 'emoji', 'fangsong', 'system-ui', 'ui-serif', 'ui-sans-serif', 'ui-monospace', 'ui-rounded', '-apple-system', 'blinkmacsystemfont']);
  const familyStates = new Map<string, 'available' | 'missing' | 'loading' | 'unmeasured'>();
  let probe: CanvasRenderingContext2D | null | undefined;
  const familyState = (family: string) => {
    const key = family.toLowerCase();
    if (systemFamilies.has(key)) return 'available';
    if (familyStates.has(key)) return familyStates.get(key)!;
    // An @font-face rule hides a local font with the same name.
    const faces = [...document.fonts].filter(face => face.family.replace(/^(["'])(.*)\1$/, '$2').toLowerCase() === key);
    let state: 'available' | 'missing' | 'loading' | 'unmeasured';
    if (faces.length) state = faces.some(face => face.status === 'loaded') ? 'available' : faces.some(face => face.status === 'loading') ? 'loading' : 'missing';
    else {
      probe ??= document.createElement('canvas').getContext('2d');
      if (!probe) state = 'unmeasured';
      else {
        const context = probe;
        const width = (font: string) => { context.font = `72px ${font}`; return context.measureText('mmmmmmmmmmlli1WQ@#').width; };
        const quoted = `"${family.replace(/["\\]/g, '\\$&')}"`;
        state = ['monospace', 'serif', 'sans-serif'].some(base => width(`${quoted}, ${base}`) !== width(base)) ? 'available' : 'missing';
      }
    }
    familyStates.set(key, state);
    return state;
  };
  const checkFont = (el: Element, style: CSSStyleDeclaration, pseudo = '') => {
    const families = fontFamilies(style.fontFamily);
    const family = families[0] ?? '';
    if (!approvedFont(family))
      fontFinding('font-family', el, family, `one of ${policy.fonts.join(', ')}`, 'Use the approved interface font.', pseudo);
    else {
      // Check the first family in the stack that can render the text.
      let rendered: string | undefined;
      for (const name of families) {
        const state = familyState(name);
        if (state === 'loading' || state === 'unmeasured') {
          fontFinding('font-family', el, `${name} could not be checked: font is ${state === 'loading' ? 'still loading' : 'not measurable'}`, `one of ${policy.fonts.join(', ')}`, 'Wait for the fonts to load, or review the rendered font.', pseudo, 'unresolved');
          rendered = name;
          break;
        }
        if (state === 'available') { rendered = name; if (!approvedFont(name)) fontFinding('font-family', el, `${name} (${family} is not available)`, `one of ${policy.fonts.join(', ')}`, 'Load or install the approved font. Check the @font-face family name and URL.', pseudo); break; }
      }
      if (rendered === undefined)
        fontFinding('font-family', el, `the browser default font (${families.join(', ')} are not available)`, `one of ${policy.fonts.join(', ')}`, 'Load or install the approved font. Check the @font-face family name and URL.', pseudo);
    }
    checkFontSize(el, style, pseudo);
  };
  const placeholderStyle = (el: Element) => {
    if (!el.matches('input:placeholder-shown, textarea:placeholder-shown') || !el.getAttribute('placeholder')?.trim()) return null;
    const style = getComputedStyle(el, '::placeholder');
    // A page can hide the placeholder with a transparent color and show its own text in the same place.
    return style.display !== 'none' && style.visibility === 'visible' && parseFloat(style.opacity) > 0 && parseFloat(style.fontSize) > 0 && (!clearColor(style.webkitTextFillColor || style.color) || parseFloat(style.webkitTextStrokeWidth) > 0) ? style : null;
  };
  const hasTextMarker = (el: Element, style: CSSStyleDeclaration) => {
    if (style.display !== 'list-item') return false;
    const marker = getComputedStyle(el, '::marker');
    return !['none', 'normal', '""'].includes(marker.content) || marker.content === 'normal' && style.listStyleImage === 'none' && /^(decimal|lower-|upper-)/.test(style.listStyleType);
  };
  const textPseudos = (el: Element) => {
    const pseudos: string[] = [];
    if (el.matches('input[type="file"]')) pseudos.push('::file-selector-button');
    const style = styles.get(el)!;
    if (hasTextMarker(el, style)) pseudos.push('::marker');
    if (['block', 'list-item', 'inline-block', 'flow-root', 'table-cell', 'table-caption'].includes(style.display)) pseudos.push('::first-letter', '::first-line');
    return pseudos.flatMap(pseudo => {
      const style = getComputedStyle(el, pseudo);
      if (['::first-letter', '::first-line'].includes(pseudo)) {
        if (style.fontFamily === styles.get(el)!.fontFamily && style.fontSize === styles.get(el)!.fontSize) return [];
        if (![el, ...descendants(el)].some(node => visible(node) && (textRects(node).length > 0 || hasRenderedText(node, { includeWhitespace: false })))) return [];
      }
      return style.display !== 'none' && style.visibility === 'visible' && parseFloat(style.opacity) > 0 && parseFloat(style.fontSize) > 0 ? [{ pseudo, style }] : [];
    });
  };
  // Measure digits 0 to 9 with the font, features, and spacing that paint the number.
  const digitWidths = (host: Element, style: CSSStyleDeclaration) => {
    const attribute = 'data-lintapple-digits';
    const span = document.createElement('span');
    span.setAttribute(attribute, '');
    for (const property of style) if (property.startsWith('font') || property === 'letter-spacing') span.style.setProperty(property, style.getPropertyValue(property), 'important');
    for (const [property, value] of [['position', 'absolute'], ['display', 'inline'], ['white-space', 'pre'], ['text-transform', 'none'], ['visibility', 'hidden']])
      span.style.setProperty(property, value, 'important');
    const root = host.getRootNode() as Document | ShadowRoot;
    const sheets = [...root.adoptedStyleSheets];
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(`[${attribute}]::before,[${attribute}]::after{content:none!important}`);
    try {
      root.adoptedStyleSheets = [...sheets, sheet];
      (host.shadowRoot ?? host).append(span);
      return [...'0123456789'].map(digit => { span.textContent = digit; return span.getBoundingClientRect().width; });
    } finally {
      span.remove();
      root.adoptedStyleSheets = sheets;
    }
  };
  const rightAligned = (style: CSSStyleDeclaration) => ['right', '-webkit-right', style.direction === 'rtl' ? 'start' : 'end'].includes(style.textAlign);
  // Measure where the digits paint. Without free space in the cell, use the declared alignment of the blocks that hold the digits.
  const numericAlignment = (cell: Element, style: CSSStyleDeclaration): { gap: number } | { declared: string } => {
    const { left, right } = clientBounds(cell, 'content-box');
    const owners = [cell, ...descendants(cell)].filter(node => hasRenderedText(node, { includeWhitespace: false }));
    const lines: { top: number; bottom: number; start: number; end: number }[] = [];
    for (const rect of owners.flatMap(renderedTextRects).sort((a, b) => a.top - b.top)) {
      const line = lines.find(line => Math.min(line.bottom, rect.bottom) - Math.max(line.top, rect.top) > Math.min(line.bottom - line.top, rect.height) / 2);
      if (line) Object.assign(line, { start: Math.min(line.start, rect.left), end: Math.max(line.end, rect.right) });
      else lines.push({ top: rect.top, bottom: rect.bottom, start: rect.left, end: rect.right });
    }
    const measured = lines.filter(line => right - left - (line.end - line.start) > 1);
    if (measured.length) return { gap: measured.reduce((gap, line) => Math.abs(right - line.end) > Math.abs(gap) ? right - line.end : gap, 0) };
    const blocks = owners.map(node => {
      let block = node;
      while (block !== cell && /^inline|^contents$/.test(getComputedStyle(block).display)) block = parent(block)!;
      return getComputedStyle(block);
    });
    const declared = (blocks.length ? blocks : [style]).find(block => !rightAligned(block));
    return declared ? { declared: declared.textAlign } : { gap: 0 };
  };
  for (const el of allElements.filter(hasVisibleContent)) {
    const style = styles.get(el) ?? getComputedStyle(el);
    styles.set(el, style);
    if (!visuallyHidden(el) && isText(el) && !closest(el, 'pre, code, kbd, samp')) checkFont(el, style);
    if (!visuallyHidden(el) && !closest(el, 'pre, code, kbd, samp'))
      for (const { pseudo, style: textStyle } of [...generatedTextStyles(el), ...textPseudos(el)]) checkFont(el, textStyle, pseudo);
    const placeholder = placeholderStyle(el);
    if (placeholder && !visuallyHidden(el) && !closest(el, 'pre, code, kbd, samp')) checkFont(el, placeholder, '::placeholder');
  }
  // One amount, percentage, or time. Dates, versions, IP addresses, and phone numbers are identifiers and do not align as numbers.
  const isNumber = (text: string) => {
    const value = text.trim().replace(/^\((.*)\)$/s, '$1').trim();
    const amount = /^[+−–-]?\s*\p{Sc}?\s*[+−–-]?\s*(?:\d{1,3}(?:([,.'’\s])\d{3})(?:\1\d{3})*(?:(?!\1)[.,]\d+)?|\d{1,3}(?:,\d{2})+,\d{3}(?:\.\d+)?|\d*[.,]?\d+)\s*(?:[%‰]|\p{Sc})?$/u;
    const time = /^[+−–-]?\d+(?::[0-5]\d){1,2}(?:\.\d+)?$/;
    const address = /^\d{1,3}(?:\.\d{1,3}){3}$/;
    // A code such as 012 starts with zeros.
    // A long row of digits without separators is an identifier, such as a card number.
    return (amount.test(value) || time.test(value)) && !address.test(value) && !/^(?:0\d+|\d{11,})$/.test(value);
  };
  // A version such as 1.2 looks like a number. Its column shows what it is.
  const identifierColumn = /(?:^|[\s_-])(?:versions?|releases?|codes?|defaults?|default values?)$|(?:^|[\s_-])ids?(?:[\s_-]|$)|^(?:paragraphs?|sections?|clauses?|chapters?)\b/i;
  const columnNumbers = new Map<Element, Map<number, boolean>>();
  const inNumericColumn = (cell: Element) => {
    const body = cell.closest('tbody, thead, tfoot, table');
    // A script can add rows to a table without a body.
    if (!(cell instanceof HTMLTableCellElement) || !(body instanceof HTMLTableSectionElement || body instanceof HTMLTableElement)) return true;
    let columns = columnNumbers.get(body);
    if (!columns) columnNumbers.set(body, columns = new Map());
    let numeric = columns.get(cell.cellIndex);
    if (numeric === undefined) {
      // A table without a head can have its column names in the first row.
      const table = body instanceof HTMLTableElement ? body : body.parentElement, top = table instanceof HTMLTableElement ? table.tHead?.rows[0] ?? table.rows[0] : null;
      const names = top && (top.parentElement?.matches('thead') || [...top.cells].every(item => item.matches('th'))) ? top : null, name = names?.cells[cell.cellIndex]?.textContent?.trim() ?? '';
      const values = [...body.rows].filter(row => row !== names).flatMap(row => row.cells[cell.cellIndex]?.textContent?.trim() ?? []).filter(text => /[\p{L}\p{N}]/u.test(text) && !/^(?:n\/?a|tbd)$/i.test(text));
      // The numbers of the rows and years are not amounts.
      const counter = values.length > (cell.cellIndex ? 3 : 1) && values.every((text, index) => /^\d+$/.test(text) && Number(text) === Number(values[0]) + index);
      const years = values.length > 1 && values.every(text => /^(?:19|20)\d\d$/.test(text));
      columns.set(cell.cellIndex, numeric = !identifierColumn.test(name) && !counter && !years && values.filter(isNumber).length * 2 > values.length);
    }
    return numeric;
  };
  // When the numbers of a column have the same width and fill it, they end at the same place with each alignment.
  const evenColumns = new Map<Element, Map<number, boolean>>();
  const endsEven = (cell: Element) => {
    const body = cell.closest('tbody, tfoot, table');
    if (!(cell instanceof HTMLTableCellElement) || !(body instanceof HTMLTableSectionElement || body instanceof HTMLTableElement)) return false;
    let columns = evenColumns.get(body);
    if (!columns) evenColumns.set(body, columns = new Map());
    let even = columns.get(cell.cellIndex);
    if (even === undefined) {
      const ends = [...body.rows].flatMap(row => row.cells[cell.cellIndex] ?? []).filter(item => isNumber(item.textContent ?? '')).map(item => Math.max(...[item, ...descendants(item)].flatMap(renderedTextRects).map(rect => rect.right)));
      columns.set(cell.cellIndex, even = ends.length > 1 && Math.max(...ends) - Math.min(...ends) <= 1);
    }
    return even;
  };
  // A code block can show its line numbers in a table cell beside the code. They are not data of a column.
  const besideCode = (cell: Element) => !!cell.querySelector('pre') && [...parent(cell)?.children ?? []].some(other => other !== cell && other.querySelector('pre, code'));
  let numericElements = 0;
  for (const el of elements) {
    const style = styles.get(el)!;
    // Numeric meaning is explicit for live values. Numeric table cells are inferred.
    const numericCell = el.matches('td') && isNumber(el.textContent ?? '') && inNumericColumn(el) && !besideCode(el);
    if (el.matches('[data-ui-number]') || numericCell) {
      numericElements++;
      const numberStyles = [el, ...descendants(el)].filter(hasVisibleContent).flatMap(node => {
        const ownDigits = textRects(node).length && [...node.childNodes].some(child => child.nodeType === Node.TEXT_NODE && /\d/.test(child.textContent ?? ''));
        const shadowDigits = node.shadowRoot && renderedTextRects(node).length && renderedChildNodes(node).some(child => child.nodeType === Node.TEXT_NODE && /\d/.test(child.textContent ?? ''));
        const own = ownDigits || shadowDigits ? [{ host: node, style: styles.get(node)! }] : [];
        return [...own, ...generatedTextStyles(node).filter(item => /\d/.test(item.text)).map(item => ({ host: node, style: item.style }))];
      });
      if (!numberStyles.length) numberStyles.push({ host: el, style });
      for (const { host, style: textStyle } of numberStyles) {
        const widths = digitWidths(host, textStyle);
        const [min, max] = [Math.min(...widths), Math.max(...widths)];
        if (!(max > 0)) {
          add('tabular-numbers', el, 'digit widths could not be measured', 'tabular digits', 'Review the digit widths of this number.', undefined, { status: 'unresolved' });
          break;
        }
        if (max - min > Math.max(0.05, max * 0.01)) {
          add('tabular-numbers', el, `${textStyle.fontVariantNumeric} digits ${Number(min.toFixed(2))} to ${Number(max.toFixed(2))}px wide in ${textStyle.fontFamily}`, 'tabular digits', 'Set font-variant-numeric: tabular-nums. Use a font that supports tabular figures.');
          break;
        }
      }
      if (numericCell) {
        const alignment = numericAlignment(el, style);
        if ('declared' in alignment ? !endsEven(el) : Math.abs(alignment.gap) > 1)
          add('numeric-alignment', el, 'declared' in alignment ? alignment.declared : `digits end ${Number(Math.abs(alignment.gap).toFixed(2))}px ${alignment.gap < 0 ? 'after' : 'before'} the right content edge`, 'right-aligned numeric table cells', 'Set text-align: right on the numeric column. Remove offsets that move the digits away from the right content edge.');
      }
    }
  }
  const copyText = new Map<Element, string>();
  // Soft hyphens and zero-width characters do not change the words that people read.
  const invisibleFormat = (text: string) => text.replace(/[\u00ad\u200b-\u200d\u2060\ufeff]/g, '');
  const textOf = (el: Element): string => {
    if (copyText.has(el)) return copyText.get(el)!;
    if (el.matches('pre, code, kbd, samp')) return '\0';
    if (!hasVisibleContent(el)) return '';
    const generated = generatedTextStyles(el);
    const generatedText = (pseudo: string) => {
      const item = generated.find(item => item.pseudo === pseudo);
      if (!item) return '';
      return item.style.display.startsWith('inline') || item.style.display === 'contents' ? item.text : `\n${item.text}\n`;
    };
    // A closed select shows only its chosen option. The option boxes have no size.
    // A list box paints option labels in a browser shadow tree, so their text nodes have no boxes.
    const closedSelect = el instanceof HTMLSelectElement && !el.matches('select[multiple], select[size]:not([size="0"]):not([size="1"])');
    const content = (placeholderStyle(el) ? el.getAttribute('placeholder')! : closedSelect ? el.selectedOptions[0]?.label ?? '' : el instanceof HTMLOptionElement ? (visible(el) ? el.label : '') : el instanceof HTMLTextAreaElement ? el.value : el.matches('input[type="button"], input[type="submit"], input[type="reset"]') ? (el as HTMLInputElement).value : renderedChildNodes(el).map(node => {
      if (node.nodeType === Node.TEXT_NODE) return hasRenderedText(el) ? node.textContent : '';
      if (node.nodeType !== Node.ELEMENT_NODE) return '';
      if ((node as Element).tagName === 'BR') return '\n';
      const content = textOf(node as Element);
      const display = getComputedStyle(node as Element).display;
      return display.startsWith('inline') || display === 'contents' ? content : `\n${content}\n`;
    }).join(''));
    const text = invisibleFormat(generatedText('::before') + content + generatedText('::after')).replace(/\s+/g, ' ');
    copyText.set(el, text);
    return text;
  };
  // Use only forms that no author writes on purpose. A bare "NaN" or "undefined" can be a term in documentation.
  const brokenText = /\[object (?:Object|Promise)\]|[$€£¥]\s?NaN\b|(?<![\w.])(?:NaN|undefined|null)%|\bNaN([/:.-])NaN\b|\ufffd|â€[™œ\u009d“”˜¦¢]/;
  for (const el of allElements.filter(el => hasVisibleContent(el) && !closest(el, 'pre, code, kbd, samp'))) {
    const text = textOf(el), copy = text.toLowerCase();
    const inChild = (matches: (text: string) => boolean) => renderedChildNodes(el).some(child => child instanceof Element && matches(textOf(child)));
    const field = el instanceof HTMLInputElement && ['text', 'search', 'email', 'tel', 'url'].includes(el.type) ? el.value : '';
    const broken = brokenText.exec(field || text)?.[0] ?? (text.trim() === 'Invalid Date' && closest(el, 'time, td, [role="cell"], [role="gridcell"]') ? 'Invalid Date' : undefined);
    if (broken && !inChild(text => text.includes(broken)))
      add('broken-text', el, broken, 'text that people can read', 'Fix the value or the text encoding before it is shown. Show a clear fallback when the value is not available.');
    for (const phrase of policy.bannedCopy) {
      const normalized = invisibleFormat(phrase).replace(/\s+/g, ' ').toLowerCase();
      if (copy.includes(normalized) && !inChild(text => text.toLowerCase().includes(normalized)))
        add('copy', el, phrase, 'text without prohibited phrases', 'Remove the phrase or use specific text that helps the user.');
    }
  }
  const groups = new Map<Node, Element[]>();
  const actionGroups = ['[data-ui-actions]', ...policy.controlGapRules.map(rule => rule.selector)].join(', ');
  for (const el of controls) {
    const group = closest(el, actionGroups) ?? el.parentElement ?? el.getRootNode();
    const list = groups.get(group) ?? [];
    list.push(el); groups.set(group, list);
  }
  type Side = 'Left' | 'Right' | 'Top' | 'Bottom';
  const paintsEdge = (style: CSSStyleDeclaration, side: Side) => style.backgroundImage !== 'none' || style.boxShadow !== 'none' || !clearColor(style.backgroundColor) ||
    parseFloat(style[`border${side}Width`]) > 0 && !clearColor(style[`border${side}Color`]);
  const paintsSide = (el: Element, side: Side) => paintsEdge(styleOf(el), side) || ['::before', '::after'].some(pseudo => {
    const style = getComputedStyle(el, pseudo);
    return style.content !== 'none' && style.content !== 'normal' && style.display !== 'none' && paintsEdge(style, side);
  });
  const paintsOwnEdge = (control: Element, side: Side) => [control, ...descendants(control)].some(el => (el === control || el instanceof HTMLElement && visible(el)) && paintsSide(el, side));
  // People see only the label of a button without a background, border, or shadow. Its padding is part of the gap.
  const visibleBox = (control: Element) => {
    const box = control.getBoundingClientRect();
    if (control.matches('input, select, textarea') || (['Left', 'Right', 'Top', 'Bottom'] as const).some(side => paintsOwnEdge(control, side))) return box;
    const rects = [control, ...descendants(control)].filter(visible).flatMap(el => {
      if (el.matches('svg, img, canvas')) return [el.getBoundingClientRect()];
      return el.closest('svg') || visuallyHidden(el) ? [] : [...textRects(el), ...(generatedTextRects(el) ?? [box])];
    });
    if (!rects.length) return box;
    return { left: Math.min(...rects.map(rect => rect.left)), right: Math.max(...rects.map(rect => rect.right)), top: Math.min(...rects.map(rect => rect.top)), bottom: Math.max(...rects.map(rect => rect.bottom)) };
  };
  // Use the same geometry for control groups and component stacks.
  type Edges = Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom'>;
  const gapBetween = (a: Edges, b: Edges) => {
    const xOverlap = Math.min(a.right, b.right) - Math.max(a.left, b.left);
    const yOverlap = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
    return yOverlap > 0 ? Math.max(a.left - b.right, b.left - a.right) : xOverlap > 0 ? Math.max(a.top - b.bottom, b.top - a.bottom) : Infinity;
  };
  const checkGap = (group: Element[], rule: RuleId, minimum: number) => {
    if (group.length < 2) return;
    const rects = group.map(element => element.getBoundingClientRect());
    for (let i = 0; i < group.length; i++) for (let j = i + 1; j < group.length; j++) {
      let gap = gapBetween(rects[i], rects[j]);
      // Overlapping controls compete for the same click, even when their labels are apart.
      if (rule === 'control-gap' && gap > -0.1 && gap + 0.1 < minimum) gap = gapBetween(visibleBox(group[i]), visibleBox(group[j]));
      if (gap + 0.1 < minimum)
        add(rule, group[i], `${Number(gap.toFixed(2))}px`, `a gap of at least ${minimum}px`, 'Use a layout group with an approved gap. Check for overlap.', group[j]);
    }
  };
  for (const [owner, group] of groups) {
    // The nodes of an SVG drawing, such as a graph, are not a row of buttons.
    if (owner instanceof SVGElement && !owner.closest('[data-ui-actions]')) continue;
    const rule = owner instanceof Element ? policy.controlGapRules.find(rule => owner.matches(rule.selector)) : undefined;
    checkGap(group, 'control-gap', rule?.minGap ?? policy.minControlGap);
  }
  // Visually hidden children have no visual position in the stack.
  const layoutChildren = (el: Element): Element[] => renderedChildNodes(el).flatMap(child => {
    if (!(child instanceof Element)) return [];
    if (getComputedStyle(child).display === 'contents') return layoutChildren(child);
    return visible(child) && !visuallyHidden(child) ? [child] : [];
  });
  for (const el of allElements.filter(el => el.matches('[data-ui-stack]')).filter(hasVisibleContent))
    checkGap(layoutChildren(el), 'layout-gap', policy.minLayoutGap);
  for (const rule of policy.layoutSeparationRules) {
    for (const group of allElements.filter(el => el.matches(rule.selector) && hasVisibleContent(el))) {
      const targets = (query: string) => [...group.querySelectorAll(query)].filter(el => {
        const bounds = el.getBoundingClientRect();
        return el.closest(rule.selector) === group && bounds.width > 0 && bounds.height > 0 && visible(el) && !visuallyHidden(el);
      });
      const before = targets(rule.before), after = targets(rule.after);
      const relation = `${rule.axis} separation from ${rule.before} to ${rule.after}`;
      const range = rule.maxGap === undefined ? `at least ${rule.minGap}px` : `${rule.minGap} to ${rule.maxGap}px`;
      if (before.length !== 1 || after.length !== 1 || before[0] === after[0]) {
        const actual = before.length === 1 && after.length === 1 ? 'both selectors match the same element' : `${before.length} before and ${after.length} after matches`;
        add('layout-separation', group, actual, `one distinct visible element per selector for ${relation}`,
          'Use selectors that match one visible element in this group and state.', undefined, { status: 'unresolved' });
        continue;
      }
      const a = before[0].getBoundingClientRect(), b = after[0].getBoundingClientRect();
      const gap = rule.axis === 'vertical' ? b.top - a.bottom
        : getComputedStyle(group).direction === 'rtl' ? a.left - b.right : b.left - a.right;
      if (gap < rule.minGap - 0.1 || gap > (rule.maxGap ?? Infinity) + 0.1) {
        add('layout-separation', after[0], `${Number(gap.toFixed(2))}px`, `${relation} of ${range}`,
          'Place the elements in the expected order with the specified gap.', before[0]);
      }
    }
  }
  let alignmentGroups = 0;
  const alignments = ['[data-ui-align]', ...policy.alignmentRules.map(rule => rule.selector)].join(', ');
  for (const group of allElements.filter(el => el.matches(alignments)).filter(hasVisibleContent)) {
    const rule = policy.alignmentRules.find(rule => group.matches(rule.selector));
    const alignment = rule?.alignment ?? group.getAttribute('data-ui-align');
    const items = [...group.querySelectorAll(rule?.itemSelector ?? '[data-ui-align-item]')]
      .filter(el => el.closest(alignments) === group);
    if (!['start', 'center', 'end'].includes(alignment ?? '') || items.length < 2) {
      add('layout-alignment', group, `${alignment || 'empty alignment'} with ${items.length} marked items`, 'start, center, or end alignment with at least two marked items',
        rule ? 'Select at least two items in the alignment rule.' : 'Set data-ui-align and mark the elements that must align with data-ui-align-item.');
      continue;
    }
    const targets = items.filter(el => visible(el) && !visuallyHidden(el));
    if (targets.length < 2) continue;
    alignmentGroups++;
    const rtl = getComputedStyle(group).direction === 'rtl';
    const position = (element: Element) => {
      const rect = element.getBoundingClientRect();
      return alignment === 'center' ? (rect.left + rect.right) / 2 : rect[(alignment === 'start') !== rtl ? 'left' : 'right'];
    };
    const reference = targets[0];
    for (const target of targets.slice(1)) {
      const distance = Math.abs(position(target) - position(reference));
      if (distance > 1)
        add('layout-alignment', target, `${Number(distance.toFixed(2))}px horizontal misalignment`, `horizontal ${alignment} alignment within 1px`, 'Align the marked elements. Use matching margins and container padding.', reference);
    }
  }
  const edgeInsets = (outer: Bounds, inner: Bounds) => ({
    left: inner.left - outer.left,
    top: inner.top - outer.top,
    right: outer.right - inner.right,
    bottom: outer.bottom - inner.bottom,
  });
  function transformFor(container: Element) {
    let transform = new DOMMatrix();
    for (let node: Element | null = container; node; node = parent(node)) {
      const style = getComputedStyle(node);
      let matrix = new DOMMatrix(style.transform === 'none' ? undefined : style.transform);
      const [x, y = x] = style.scale === 'none' ? [1, 1] : style.scale.split(/\s+/).map(Number);
      const rotate = /^-?[\d.]+deg$/.test(style.rotate) ? parseFloat(style.rotate) : 0;
      if (x !== 1 || y !== 1) matrix = new DOMMatrix().scale(x, y).multiply(matrix);
      if (rotate) matrix = new DOMMatrix().rotate(rotate).multiply(matrix);
      transform = matrix.multiply(transform);
    }
    return transform;
  }
  function scaleFor(container: Element) {
    const bounds = container.getBoundingClientRect();
    const style = styles.get(container) ?? getComputedStyle(container);
    const length = (axis: 'width' | 'height') => {
      const edges: (keyof CSSStyleDeclaration)[] = axis === 'width' ? ['paddingLeft', 'paddingRight', 'borderLeftWidth', 'borderRightWidth'] : ['paddingTop', 'paddingBottom', 'borderTopWidth', 'borderBottomWidth'];
      return parseFloat(style[axis]) + (style.boxSizing === 'border-box' ? 0 : edges.reduce<number>((sum, key) => sum + parseFloat(String(style[key])), 0));
    };
    const width = length('width') || (container as HTMLElement).offsetWidth;
    const height = length('height') || (container as HTMLElement).offsetHeight;
    const transform = transformFor(container);
    return { x: width ? bounds.width / width : Math.hypot(transform.a, transform.b), y: height ? bounds.height / height : Math.hypot(transform.c, transform.d) };
  }
  // One client-box primitive for control insets and text clipping.
  function clientBounds(container: Element, box: 'padding-box' | 'content-box' | 'border-box' = 'padding-box', inset = [0, 0, 0, 0]) {
    const bounds = container.getBoundingClientRect();
    // Client dimensions use rounded layout pixels, so their scale uses offset dimensions.
    const scaleX = (container as HTMLElement).offsetWidth ? bounds.width / (container as HTMLElement).offsetWidth : container instanceof SVGSVGElement ? scaleFor(container).x : 1;
    const scaleY = (container as HTMLElement).offsetHeight ? bounds.height / (container as HTMLElement).offsetHeight : container instanceof SVGSVGElement ? scaleFor(container).y : 1;
    const width = container instanceof HTMLElement ? container.offsetWidth : bounds.width / scaleX;
    const height = container instanceof HTMLElement ? container.offsetHeight : bounds.height / scaleY;
    const style = getComputedStyle(container);
    const inline = container instanceof HTMLElement && style.display === 'inline';
    let clientLeft = inline ? parseFloat(style.borderLeftWidth) : container.clientLeft;
    let clientTop = inline ? parseFloat(style.borderTopWidth) : container.clientTop;
    let clientWidth = inline ? width - clientLeft - parseFloat(style.borderRightWidth) : container.clientWidth;
    let clientHeight = inline ? height - clientTop - parseFloat(style.borderBottomWidth) : container.clientHeight;
    if (box === 'border-box') {
      clientLeft = clientTop = 0;
      clientWidth = width;
      clientHeight = height;
    } else if (box === 'content-box') {
      clientLeft += parseFloat(style.paddingLeft);
      clientTop += parseFloat(style.paddingTop);
      clientWidth -= parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
      clientHeight -= parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);
    }
    clientLeft += inset[3]; clientTop += inset[0];
    clientWidth = Math.max(0, clientWidth - inset[1] - inset[3]);
    clientHeight = Math.max(0, clientHeight - inset[0] - inset[2]);
    const transform = transformFor(container);
    const projectedWidth = Math.abs(transform.a) * width + Math.abs(transform.c) * height;
    const projectedHeight = Math.abs(transform.b) * width + Math.abs(transform.d) * height;
    const zoomX = projectedWidth ? bounds.width / projectedWidth : 1, zoomY = projectedHeight ? bounds.height / projectedHeight : 1;
    const originX = transform.e + Math.min(0, transform.a * width) + Math.min(0, transform.c * height);
    const originY = transform.f + Math.min(0, transform.b * width) + Math.min(0, transform.d * height);
    const corners = [[clientLeft, clientTop], [clientLeft + clientWidth, clientTop], [clientLeft, clientTop + clientHeight], [clientLeft + clientWidth, clientTop + clientHeight]]
      .map(([x, y]) => new DOMPoint(x, y).matrixTransform(transform));
    const result = {
      left: bounds.left + (Math.min(...corners.map(point => point.x)) - originX) * zoomX,
      top: bounds.top + (Math.min(...corners.map(point => point.y)) - originY) * zoomY,
      right: bounds.left + (Math.max(...corners.map(point => point.x)) - originX) * zoomX,
      bottom: bounds.top + (Math.max(...corners.map(point => point.y)) - originY) * zoomY,
    };
    if (!Object.values(result).every(Number.isFinite)) throw new Error('A clipping or control container must have a measurable HTML box.');
    return result;
  }
  const outside = (bounds: Bounds, rect: Bounds, x: boolean, y: boolean) => Object.entries(edgeInsets(bounds, rect)).filter(([edge, distance]) => distance < -1 && ((edge === 'left' || edge === 'right') ? x : y));
  // The viewport uses the overflow of html, or of body when html overflow is visible.
  // That element is the viewport and does not clip or scroll as a box.
  const viewportOverflowElement = (() => {
    const root = document.documentElement, body = document.body, rootStyle = styleOf(root);
    const contained = (style: CSSStyleDeclaration) => style.contain !== 'none' || style.contentVisibility !== 'visible';
    if (!body || rootStyle.overflowX !== 'visible' || rootStyle.overflowY !== 'visible' || contained(rootStyle) || contained(styleOf(body)) || styleOf(body).display === 'none') return root;
    return body;
  })();
  const scrolls = (node: Element, axis: 'X' | 'Y') => node !== viewportOverflowElement && /^(auto|scroll)$/.test(styleOf(node)[`overflow${axis}`]) && !['inline', 'contents'].includes(styleOf(node).display) && node.clientWidth > 0 && node.clientHeight > 0;
  // The visual distance that content can move from its current position when a scroll container scrolls.
  const scrollShift = (node: Element, bounds = clientBounds(node), transform = transformFor(node)) => {
    const style = styleOf(node), scrollX = scrolls(node, 'X'), scrollY = scrolls(node, 'Y');
    const vertical = style.writingMode !== 'horizontal-tb';
    let reverseX = vertical ? style.writingMode.endsWith('-rl') : style.direction === 'rtl';
    let reverseY = vertical && ((style.direction === 'rtl') !== (style.writingMode === 'sideways-lr'));
    if (style.display.includes('flex')) {
      const mainX = style.flexDirection.startsWith('row') !== vertical;
      if (style.flexDirection.endsWith('reverse')) {
        if (mainX) reverseX = !reverseX; else reverseY = !reverseY;
      }
      if (style.flexWrap === 'wrap-reverse') {
        if (mainX) reverseY = !reverseY; else reverseX = !reverseX;
      }
    }
    const rangeX = scrollX ? node.scrollWidth - node.clientWidth : 0, rangeY = scrollY ? node.scrollHeight - node.clientHeight : 0;
    const startX = scrollX ? node.scrollLeft : 0, startY = scrollY ? node.scrollTop : 0;
    const minX = startX - (reverseX ? 0 : rangeX), maxX = startX + (reverseX ? rangeX : 0);
    const minY = startY - (reverseY ? 0 : rangeY), maxY = startY + (reverseY ? rangeY : 0);
    const projectedWidth = Math.abs(transform.a) * node.clientWidth + Math.abs(transform.c) * node.clientHeight;
    const projectedHeight = Math.abs(transform.b) * node.clientWidth + Math.abs(transform.d) * node.clientHeight;
    const zoomX = projectedWidth ? (bounds.right - bounds.left) / projectedWidth : 1;
    const zoomY = projectedHeight ? (bounds.bottom - bounds.top) / projectedHeight : 1;
    return {
      left: (Math.min(transform.a * minX, transform.a * maxX) + Math.min(transform.c * minY, transform.c * maxY)) * zoomX,
      right: (Math.max(transform.a * minX, transform.a * maxX) + Math.max(transform.c * minY, transform.c * maxY)) * zoomX,
      top: (Math.min(transform.b * minX, transform.b * maxX) + Math.min(transform.d * minY, transform.d * maxY)) * zoomY,
      bottom: (Math.max(transform.b * minX, transform.b * maxX) + Math.max(transform.d * minY, transform.d * maxY)) * zoomY,
    };
  };
  // Inside a scroll container, measure insets against the full scrollable area.
  // Then the result does not depend on the current scroll position.
  // The browser rounds the scroll size to whole pixels, so a scrolling axis allows 0.5px more.
  const insetBounds = (container: Element) => {
    const bounds = clientBounds(container), x = scrolls(container, 'X'), y = scrolls(container, 'Y');
    const tolerance = { left: x ? 0.5 : 0, right: x ? 0.5 : 0, top: y ? 0.5 : 0, bottom: y ? 0.5 : 0 };
    if (!x && !y) return { bounds, tolerance };
    const shift = scrollShift(container, bounds);
    return { bounds: { left: bounds.left - shift.right, right: bounds.right - shift.left, top: bounds.top - shift.bottom, bottom: bounds.bottom - shift.top }, tolerance };
  };
  let insetControls = 0;
  for (const el of controls) {
    const container = closest(parent(el), policy.controlContainers.join(', '));
    if (!container || !visible(container)) continue;
    insetControls++;
    const { bounds: innerBounds, tolerance } = insetBounds(container);
    for (const [edge, distance] of Object.entries(edgeInsets(innerBounds, el.getBoundingClientRect())) as [keyof Bounds, number][]) {
      if (distance + 0.1 + tolerance[edge] < policy.minControlInset)
        add('control-inset', el, `${edge} inset ${Number(distance.toFixed(2))}px`, `at least ${policy.minControlInset}px from the container's inner ${edge} edge`, 'Add container padding or correct the button position. Check absolute offsets, transforms, and negative margins.', container);
    }
  }
  // Measure from the icon box to the painted label glyphs on the same line.
  // Leading and trailing spaces are not glyphs, so a real space character counts as part of the gap.
  const glyphRange = document.createRange();
  const glyphRects = (node: Node) => {
    const text = node.textContent ?? '';
    const start = text.search(/\S/);
    if (start < 0) return [];
    glyphRange.setStart(node, start);
    glyphRange.setEnd(node, text.trimEnd().length);
    return [...glyphRange.getClientRects()].filter(rect => rect.width > 0 && rect.height > 0);
  };
  for (const el of controls) {
    const content = [el, ...descendants(el)];
    const insideIcon = (node: Element) => { const icon = closest(node, domIcons); return !!icon && composedContains(el, icon); };
    const icons = content.filter(node => node !== el && node.matches(domIcons) && !(parent(node) && insideIcon(parent(node)!)) && visible(node) && !visuallyHidden(node));
    if (!icons.length) continue;
    const labels = content.filter(node => !insideIcon(node) && !visuallyHidden(node) && hasRenderedText(node, { includeWhitespace: false }))
      .flatMap(node => renderedChildNodes(node).filter(child => child.nodeType === Node.TEXT_NODE).flatMap(glyphRects));
    for (const icon of icons) {
      const box = icon.getBoundingClientRect();
      let gap = Infinity;
      for (const text of labels) {
        const overlap = Math.min(box.bottom, text.bottom) - Math.max(box.top, text.top);
        if (overlap <= Math.min(box.height, text.height) / 2) continue;
        // A picture that spans the full label is behind it, not beside it.
        if (text.left >= box.left && text.right <= box.right) continue;
        gap = Math.min(gap, Math.max(text.left - box.right, box.left - text.right));
      }
      if (gap + 0.1 < policy.minControlContentGap)
        add('control-content-gap', el, `${Number(gap.toFixed(2))}px`, `a gap of at least ${policy.minControlContentGap}px between the icon and the label`, 'Add a gap between the icon and the label. Check flex gap overrides, negative margins, and transforms.', icon);
    }
  }
  const checkContentInsets = (container: Element, content: Element, rects: Bounds[], insets: Partial<Record<'left' | 'top' | 'right' | 'bottom', number>>) => {
    const { bounds, tolerance } = insetBounds(container);
    for (const edge of ['left', 'top', 'right', 'bottom'] as const) {
      const minimum = insets[edge];
      const distance = Math.min(...rects.map(rect => edgeInsets(bounds, rect)[edge]));
      if (minimum !== undefined && distance + 0.1 + tolerance[edge] < minimum)
        add('content-inset', content, `${edge} inset ${Number(distance.toFixed(2))}px`, `at least ${minimum}px from the container's inner ${edge} edge`, 'Add content padding or correct the content position. Borders do not count as padding.', container);
    }
  };
  for (const outer of elements.filter(el => el.matches('[data-ui-radius]'))) {
    const inner = [...outer.children].find(el => el.matches('[data-ui-radius-inner]') && visible(el));
    if (!inner) { add('nested-radius', outer, 'no visible direct inner element', 'a direct child with data-ui-radius-inner', 'Mark the inner surface or remove the radius contract.'); continue; }
    const a = outer.getBoundingClientRect(), b = inner.getBoundingClientRect();
    const insets = Object.values(edgeInsets(a, b));
    const corners: (keyof CSSStyleDeclaration)[] = ['borderTopLeftRadius', 'borderTopRightRadius', 'borderBottomRightRadius', 'borderBottomLeftRadius'];
    const outerValues = corners.map(key => String(styles.get(outer)![key]));
    const innerValues = corners.map(key => String(getComputedStyle(inner)[key]));
    const outerScale = scaleFor(outer), innerScale = scaleFor(inner);
    const round = [outer, inner].every(el => ['top-left', 'top-right', 'bottom-right', 'bottom-left'].every(corner => {
      const shape = getComputedStyle(el).getPropertyValue(`corner-${corner}-shape`);
      return !shape || shape === 'round' || shape === 'superellipse(1)';
    }));
    if (!round || [outerScale, innerScale].some(scale => !Number.isFinite(scale.x) || !Number.isFinite(scale.y) || Math.abs(scale.x - scale.y) > 0.01) || insets.some(n => n < 0 || Math.abs(n - insets[0]) > 1) || [...outerValues, ...innerValues].some(n => !/^\d+(?:\.\d+)?px$/.test(n)) || new Set(outerValues).size !== 1 || new Set(innerValues).size !== 1) {
      add('nested-radius', outer, 'unequal insets or unsupported corner shapes', 'equal insets and circular pixel radii', 'Use this contract only for concentric, equally inset surfaces. Use a reasoned exception for other shapes.');
      continue;
    }
    const outerRadius = Math.min(parseFloat(outerValues[0]) * outerScale.x, a.width / 2, a.height / 2);
    const innerRadius = Math.min(parseFloat(innerValues[0]) * innerScale.x, b.width / 2, b.height / 2);
    const expected = Math.max(0, outerRadius - insets[0]);
    if (Math.abs(innerRadius - expected) > 1)
      add('nested-radius', inner, innerValues[0], `${Number((expected / innerScale.x).toFixed(2))}px inner radius`, 'Set the inner radius to max(0px, outer radius minus the inset). The inset includes the border.');
  }
  const scrollsWithin = (ancestors: Element[], clip: Pick<Clip, 'element' | 'bounds'>, axis: 'X' | 'Y') => {
    for (const node of ancestors) {
      if (node === clip.element || !composedContains(clip.element, node)) break;
      if (!scrolls(node, axis)) continue;
      const bounds = node.getBoundingClientRect();
      const edges: (keyof Bounds)[] = axis === 'X' ? ['left', 'right'] : ['top', 'bottom'];
      if (bounds[edges[0]] >= clip.bounds[edges[0]] - 1 && bounds[edges[1]] <= clip.bounds[edges[1]] + 1) return true;
    }
    return false;
  };
  const viewport = { left: 0, top: 0, right: document.documentElement.clientWidth, bottom: document.documentElement.clientHeight };
  const containsPaint = (style: CSSStyleDeclaration) => /(?:^|\s)(paint|strict|content)(?:\s|$)/.test(style.contain);
  const overflowClipBounds = (el: Element) => {
    const value = styleOf(el).overflowClipMargin;
    const reference = value.includes('content-box') ? 'content-box' : value.includes('border-box') ? 'border-box' : 'padding-box';
    const margin = parseFloat(value.match(/[\d.]+px/)?.[0] ?? '0');
    const bounds = clientBounds(el, reference), scale = scaleFor(el);
    return {
      left: bounds.left - margin * scale.x,
      right: bounds.right + margin * scale.x,
      top: bounds.top - margin * scale.y,
      bottom: bounds.bottom + margin * scale.y,
    };
  };
  // offsetParent is retargeted across shadow roots and ignores transforms, so walk the flat tree.
  const containingBlockOf = (el: Element, position: string): Element | null => {
    for (let node = parent(el); node; node = parent(node)) {
      const style = styleOf(node);
      if (style.display === 'contents') continue;
      if (position === 'absolute' && style.position !== 'static') return node;
      if (style.transform !== 'none' || style.translate !== 'none' || style.rotate !== 'none' || style.scale !== 'none' ||
          style.perspective !== 'none' || style.filter !== 'none' || style.backdropFilter !== 'none' ||
          /(?:^|\s)(layout|paint|strict|content)(?:\s|$)/.test(style.contain) || /(?:^|,\s*)(transform|translate|rotate|scale|perspective|filter|backdrop-filter|contain)(?:,|$)/.test(style.willChange) ||
          ['size', 'inline-size'].includes(style.containerType)) return node;
    }
    return null;
  };
  const contextFor = (el: Element) => {
    const ancestors: Element[] = [];
    let containingBlock: Element | null = null;
    let overlay = false;
    for (let node: Element | null = el; node; node = parent(node)) {
      overlay ||= styleOf(node).position === 'fixed' || node.matches('dialog[open], [role="dialog"], [role="alertdialog"], [role="tooltip"], [data-ui-overlay]');
      // Overflow below an absolute box's containing block cannot clip that box.
      if (containingBlock && node !== containingBlock) continue;
      ancestors.push(node);
      const position: string = styleOf(node).position;
      const block: Element | null = ['absolute', 'fixed'].includes(position) ? containingBlockOf(node, position) : null;
      // Only a viewport-fixed box escapes all ancestor clips.
      if (position === 'fixed' && !block) break;
      containingBlock = ['absolute', 'fixed'].includes(position) ? block ?? document.documentElement : null;
    }
    // The box of a nested svg holds its content, not its view. The view is an area in the coordinates of the outer svg.
    const nestedView = (node: Element) => {
      const matrix = node instanceof SVGSVGElement && node.ownerSVGElement ? (node.parentElement as Element as SVGGraphicsElement).getScreenCTM?.() : null;
      if (!matrix) return null;
      const { x, y, width, height } = node as SVGSVGElement, left = x.baseVal.value, top = y.baseVal.value;
      const corners = [[left, top], [left + width.baseVal.value, top], [left, top + height.baseVal.value], [left + width.baseVal.value, top + height.baseVal.value]].map(([x, y]) => new DOMPoint(x, y).matrixTransform(matrix));
      return { left: Math.min(...corners.map(point => point.x)), right: Math.max(...corners.map(point => point.x)), top: Math.min(...corners.map(point => point.y)), bottom: Math.max(...corners.map(point => point.y)) };
    };
    const clips = ancestors.filter(node => node instanceof SVGSVGElement || node instanceof HTMLElement && !['inline', 'contents'].includes(styleOf(node).display)).map(node => {
      const style = styleOf(node);
      const paint = containsPaint(style);
      const viewportX = node === viewportOverflowElement ? 'visible' : style.overflowX;
      const viewportY = node === viewportOverflowElement ? 'visible' : style.overflowY;
      const overflowX = paint && viewportX === 'visible' ? 'clip' : viewportX;
      const overflowY = paint && viewportY === 'visible' ? 'clip' : viewportY;
      return { element: node, overflowX, overflowY, x: /^(hidden|clip)$/.test(overflowX) || /^(auto|scroll)$/.test(overflowX) && !scrolls(node, 'X'), y: /^(hidden|clip)$/.test(overflowY) || /^(auto|scroll)$/.test(overflowY) && !scrolls(node, 'Y') };
    }).filter(clip => clip.x || clip.y).map(clip => {
      const base = nestedView(clip.element) ?? clientBounds(clip.element);
      const x = clip.overflowX === 'clip', y = clip.overflowY === 'clip';
      const expanded = x || y ? overflowClipBounds(clip.element) : base;
      return { ...clip, bounds: {
        left: x ? expanded.left : base.left,
        right: x ? expanded.right : base.right,
        top: y ? expanded.top : base.top,
        bottom: y ? expanded.bottom : base.bottom,
      } };
    });
    return {
      ancestors,
      clips,
      overlay,
      boxScrollX: ancestors.slice(1).some(node => scrolls(node, 'X') && node !== document.body && node !== document.documentElement),
      boxScrollY: ancestors.slice(1).some(node => scrolls(node, 'Y') && node !== document.body && node !== document.documentElement),
      textScrollX: ancestors.some(node => scrolls(node, 'X') && node !== document.body && node !== document.documentElement),
      textScrollY: ancestors.some(node => scrolls(node, 'Y') && node !== document.body && node !== document.documentElement),
    };
  };
  const controlContentCoverage: PageReport['controlContentCoverage'] = { checked: 0, unmeasured: [] };
  // A text button without a background or border has no edge that its label can touch.
  const visibleEdge = (control: Element, side: 'Left' | 'Right', minimum: number) => {
    if (paintsOwnEdge(control, side)) return true;
    const edge = (el: Element) => el.getBoundingClientRect()[side === 'Left' ? 'left' : 'right'];
    for (let el = parent(control); el && el !== document.body && el !== document.documentElement; el = parent(el))
      if (Math.abs(edge(el) - edge(control)) < minimum && paintsSide(el, side)) return true;
    return false;
  };
  const contentControls = new Set([...controls, ...dropdownControls.filter(el => !visuallyHidden(el))]);
  for (const container of elements) {
    const rule = policy.contentInsetRules.find(rule => container.matches(rule.selector));
    let customContent = 0;
    if (rule) {
      const content = [...container.querySelectorAll(rule.contentSelector)].filter(el => visible(el) && el.parentElement?.closest(rule.selector) === container);
      customContent = content.length;
      for (const el of content) checkContentInsets(container, el, [el.getBoundingClientRect()], rule.insets);
    }
    if (!contentControls.has(container)) continue;
    const reasons = new Set<string>();
    const box = container.getBoundingClientRect();
    if (!box.width || !box.height) reasons.add('The control has no measurable box.');
    else if (container.matches('select')) reasons.add('Native select label and arrow have no separate DOM boxes.');
    else if (container.matches('input')) reasons.add('Native input content has no separate DOM box.');
    else if (!rule) {
      let measured = false;
      const insets = { ...(visibleEdge(container, 'Left', 8) ? { left: 8 } : {}), ...(visibleEdge(container, 'Right', 8) ? { right: 8 } : {}) };
      for (const el of [container, ...container.querySelectorAll('*')]) {
        if (!visible(el)) continue;
        // Nested controls and popup content do not belong to this control's label.
        const popup = el.closest('[role="listbox"], [role="menu"], [role="dialog"]');
        if (el !== container && (contentControls.has(el) || (popup && container.contains(popup)))) continue;
        let owner = el.parentElement;
        while (owner && owner !== container && !contentControls.has(owner)) owner = owner.parentElement;
        if (el !== container && owner !== container) continue;
        if (el.closest('svg') && !el.matches('svg')) continue;
        const rects = el.matches(domIcons) ? [el.getBoundingClientRect()] : textRects(el);
        const style = getComputedStyle(el);
        // Text ranges include the hidden tail of an ellipsized label.
        let clipped = contextFor(el).clips.some(clip => rects.some(rect => outside(clip.bounds, rect, clip.x, clip.y).length > 0));
        for (let node: Element | null = el; node; node = parent(node)) {
          const item = getComputedStyle(node);
          if (item.clip !== 'auto' || item.clipPath !== 'none') { clipped = true; break; }
          if (node === container) break;
        }
        if (clipped) { reasons.add('Clipped control content needs visual review.'); continue; }
        if (rects.length) {
          checkContentInsets(container, el, rects, insets);
          measured = true;
        }
        if (style.backgroundImage !== 'none' || ['::before', '::after'].some(pseudo => {
          const item = getComputedStyle(el, pseudo);
          return item.content !== 'none' && item.content !== 'normal' && item.display !== 'none' && item.visibility === 'visible' && parseFloat(item.opacity) > 0;
        })) reasons.add('CSS images and generated content have no separate DOM boxes.');
      }
      if (measured) controlContentCoverage.checked++;
      else reasons.add('No measurable control text or icon.');
    } else if (customContent) controlContentCoverage.checked++;
    else reasons.add('The content-inset rule has no matching content.');
    for (const reason of reasons) controlContentCoverage.unmeasured.push({ selector: selector(container), reason });
  }
  // A label can wrap or grow past a control with a fixed height. Report text that crosses the painted top or bottom edge.
  for (const control of contentControls) {
    if (control.matches('input, select')) continue;
    const box = control.getBoundingClientRect(), style = styleOf(control);
    const paintsBox = paintsEdge(style, 'Top') || paintsEdge(style, 'Bottom');
    if (!box.width || !box.height || !paintsBox) continue;
    // A container can cut off the full control. The clipping check reports this.
    if (contextFor(control).clips.some(({ bounds, x, y }) => x && (box.left >= bounds.right || box.right <= bounds.left || bounds.right <= bounds.left) || y && (box.top >= bounds.bottom || box.bottom <= bounds.top || bounds.bottom <= bounds.top))) continue;
    const spill = { top: 0, bottom: 0 };
    for (const node of [control, ...descendants(control)]) {
      if (visuallyHidden(node) || !hasRenderedText(node, { includeWhitespace: false })) continue;
      // Badges, popups, and nested controls are placed on purpose. Clipped text belongs to the clipping check.
      let label = true;
      for (let owner = node; label && owner !== control; owner = parent(owner)!)
        label = !contentControls.has(owner) && !['absolute', 'fixed'].includes(styleOf(owner).position) && !owner.matches('[role="tooltip"], [role="listbox"], [role="menu"], [role="dialog"]');
      if (!label || contextFor(node).clips.some(clip => clip.y && composedContains(control, clip.element))) continue;
      for (const rect of renderedTextRects(node)) {
        // Text boxes include empty space above capitals and below the baseline. A quarter of the height always contains glyphs.
        const space = rect.height / 4;
        if (box.top - rect.top > space) spill.top = Math.max(spill.top, box.top - rect.top);
        if (rect.bottom - box.bottom > space) spill.bottom = Math.max(spill.bottom, rect.bottom - box.bottom);
      }
    }
    const edges = Object.entries(spill).filter(([, amount]) => amount > 1);
    if (edges.length)
      add('content-overflow', control, edges.map(([edge, amount]) => `${edge} text overflow ${Number(amount.toFixed(2))}px`).join(', '), 'label text inside the painted control', 'Use a minimum height instead of a fixed height, or give the label enough width to stay on one line.');
  }
  // The corners of a polygon clip in the window. A rotated or scaled box has no simple corners.
  const polygonCorners = (el: Element) => {
    const points = /^polygon\((?:(?:nonzero|evenodd), )?(.*)\)(?: border-box)?$/.exec(styleOf(el).clipPath)?.[1].split(/, ?/);
    if (!points || !(el instanceof HTMLElement)) return null;
    const box = el.getBoundingClientRect();
    if (Math.abs(box.width - el.offsetWidth) > 1 || Math.abs(box.height - el.offsetHeight) > 1) return null;
    const place = (value: string, size: number) => {
      const [, percent, , sign, pixels] = /^(?:calc\()?(-?[\d.]+)(%|px)(?: ([+-]) ([\d.]+)px\))?$/.exec(value) ?? [], unit = value.match(/%|px/)?.[0];
      return percent === undefined ? NaN : parseFloat(percent) * (unit === '%' ? size / 100 : 1) + (pixels ? parseFloat(pixels) * (sign === '-' ? -1 : 1) : 0);
    };
    const corners = points.map(point => { const [x, y] = point.match(/calc\([^)]*\)|\S+/g) ?? []; return { x: box.left + place(x ?? '', box.width), y: box.top + place(y ?? '', box.height) }; });
    return corners.length > 2 && corners.every(({ x, y }) => Number.isFinite(x) && Number.isFinite(y)) ? corners : null;
  };
  // Check that a rectangle is fully inside the polygon. No corner of the polygon is then in the rectangle.
  const insidePolygon = (corners: { x: number; y: number }[], { left, right, top, bottom }: Bounds) => {
    const within = (x: number, y: number) => corners.reduce((inside, a, index) => {
      const b = corners[(index + 1) % corners.length];
      return (a.y > y) !== (b.y > y) && x < (b.x - a.x) * (y - a.y) / (b.y - a.y) + a.x ? !inside : inside;
    }, false);
    const steps = [.01, .25, .5, .75, .99];
    return !corners.some(({ x, y }) => x > left + 1 && x < right - 1 && y > top + 1 && y < bottom - 1) &&
      steps.every(across => steps.every(down => within(left + (right - left) * across, top + (bottom - top) * down)));
  };
  const shapeBounds = (el: Element): Bounds | null => {
    const value = styleOf(el).clipPath;
    if (value === 'none') return null;
    const corners = polygonCorners(el);
    if (corners) {
      const xs = corners.map(({ x }) => x), ys = corners.map(({ y }) => y);
      return { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) };
    }
    const match = /^inset\(([^()]*)\)(?: border-box)?$/.exec(value);
    const values = match?.[1].split(/\s+round\s+/)[0].trim().split(/\s+/);
    if (!(el instanceof HTMLElement) || !values?.length || values.length > 4 || values.some(value => !/^-?[\d.]+(?:px|%)$/.test(value))) return null;
    const [top, right = top, bottom = top, left = right] = values;
    const inset = [top, right, bottom, left].map((value, index) => parseFloat(value) * (value.endsWith('%') ? (index % 2 ? el.offsetWidth : el.offsetHeight) / 100 : 1));
    return clientBounds(el, 'border-box', inset);
  };
  // A display: contents element has no box. Its rendered children and text are its boxes.
  const contentsBoxes = (el: Element): Bounds[] => renderedChildNodes(el).flatMap(node => {
    if (node.nodeType === Node.TEXT_NODE) {
      return textNodeRects([node]);
    }
    if (!(node instanceof Element) || !visible(node)) return [];
    return styleOf(node).display === 'contents' ? contentsBoxes(node) : [node.getBoundingClientRect()];
  });
  const reachableSize = (el: Element, minimum: number) => {
    let { left, right, top, bottom }: Bounds = el.getBoundingClientRect();
    let split = false;
    if (styleOf(el).display === 'contents') {
      const boxes = contentsBoxes(el);
      // Several boxes or generated content do not make one measurable hit area.
      split = boxes.length > 1 || generatedTextStyles(el).length > 0;
      if (boxes.length === 1) ({ left, right, top, bottom } = boxes[0]);
    }
    const { ancestors: layoutAncestors, clips } = contextFor(el);
    // Clip paths apply through the rendered ancestry, including outside the containing block.
    const ancestors: Element[] = [];
    for (let node: Element | null = el; node; node = parent(node)) {
      ancestors.push(node);
      // Top-layer boxes escape the clips of their DOM ancestors.
      if (node.matches(':modal, :popover-open, :fullscreen')) break;
    }
    const ownShape = shapeBounds(el);
    if (ownShape) {
      left = Math.max(left, ownShape.left); right = Math.min(right, ownShape.right);
      top = Math.max(top, ownShape.top); bottom = Math.min(bottom, ownShape.bottom);
    }
    // A square of the minimum size inside the shape is a sufficient hit area. The shape of a parent must not cut the control.
    const across = (left + right) / 2, down = (top + bottom) / 2, own = el.getBoundingClientRect();
    const square = { left: across - minimum / 2, right: across + minimum / 2, top: down - minimum / 2, bottom: down + minimum / 2 };
    const cutByShape = ancestors.some(node => { const corners = polygonCorners(node); return !!corners && !insidePolygon(corners, node === el ? square : own); });
    let maxWidth = Math.max(0, right - left), maxHeight = Math.max(0, bottom - top);
    // Carry reachable positions out through nested scrollports without scrolling the app.
    for (const node of ancestors.slice(1)) {
      const scrollX = layoutAncestors.includes(node) && scrolls(node, 'X'), scrollY = layoutAncestors.includes(node) && scrolls(node, 'Y');
      const clip = clips.find(clip => clip.element === node), shape = shapeBounds(node);
      if (!scrollX && !scrollY && !clip && !shape) continue;
      const bounds = clientBounds(node), transform = transformFor(node);
      if (scrollX || scrollY) {
        const shift = scrollShift(node, bounds, transform);
        left += shift.left; right += shift.right; top += shift.top; bottom += shift.bottom;
      }
      const swapped = Math.abs(transform.a) < 1e-8 && Math.abs(transform.d) < 1e-8;
      if (scrollX || scrollY) {
        left = Math.max(left, bounds.left); right = Math.min(right, bounds.right);
        top = Math.max(top, bounds.top); bottom = Math.min(bottom, bounds.bottom);
      } else if (clip) {
        if (swapped ? clip.y : clip.x) { left = Math.max(left, clip.bounds.left); right = Math.min(right, clip.bounds.right); }
        if (swapped ? clip.x : clip.y) { top = Math.max(top, clip.bounds.top); bottom = Math.min(bottom, clip.bounds.bottom); }
      }
      if (shape) {
        left = Math.max(left, shape.left); right = Math.min(right, shape.right);
        top = Math.max(top, shape.top); bottom = Math.min(bottom, shape.bottom);
      }
      maxWidth = Math.min(maxWidth, Math.max(0, right - left));
      maxHeight = Math.min(maxHeight, Math.max(0, bottom - top));
    }
    const small = maxWidth + .1 < minimum || maxHeight + .1 < minimum;
    const unresolved = ancestors.some(node => styleOf(node).clipPath !== 'none' && !shapeBounds(node)) || cutByShape && !small;
    return { width: maxWidth, height: maxHeight, unresolved, split };
  };
  for (const el of controls) {
    const minimum = policy.controlSizeRules.find(rule => el.matches(rule.selector) && innerWidth >= (rule.minViewportWidth ?? 1) && innerWidth <= (rule.maxViewportWidth ?? 10000))?.minSize ?? policy.minControlSize;
    const rect = reachableSize(el, minimum);
    if (rect.split) {
      add('control-size', el, 'display: contents hit area has several boxes', 'a measurable control hit area', 'Review the control hit area. Give the control its own box to make it measurable.', undefined, { status: 'unresolved' });
      continue;
    }
    if (rect.unresolved) add('control-size', el, 'clip-path hit area could not be measured', 'a measurable control hit area', 'Review the clipped control hit area.', undefined, { status: 'unresolved' });
    if (rect.width + 0.1 < minimum || rect.height + 0.1 < minimum)
      add('control-size', el, `${Number(rect.width.toFixed(2))} × ${Number(rect.height.toFixed(2))}px`, `at least ${minimum}px in each dimension`, 'Increase the control hit area.');
  }
  for (const el of elements) {
    const rule = policy.iconSizeRules.find(rule => el.matches(rule.selector));
    if (!rule) continue;
    const rect = reachableSize(el, policy.minControlSize);
    if (rect.unresolved) add('icon-size', el, 'clip-path bounds could not be measured', 'measurable icon bounds', 'Review the clipped icon bounds.', undefined, { status: 'unresolved' });
    if (!rule.sizes.some(size => Math.abs(rect.width - size) <= 0.1 && Math.abs(rect.height - size) <= 0.1))
      add('icon-size', el, `${Number(rect.width.toFixed(2))} × ${Number(rect.height.toFixed(2))}px`, `a square icon of one of ${rule.sizes.join(', ')}px`, 'Use an allowed icon size. Check the rendered width, height, borders, and transforms.');
  }
  const imageSelector = policy.fullImageSelectors.join(', ');
  const checkFullImage = (el: HTMLImageElement, context: ReturnType<typeof contextFor>) => {
    const expected = 'the full image inside its frame';
    const unresolved = (actual: string) => add('image-framing', el, actual, expected, 'Check this image in the tested state.', undefined, { status: 'unresolved' });
    if (!el.complete || !el.naturalWidth || !el.naturalHeight) {
      unresolved('image dimensions are unavailable');
      return;
    }
    const style = styleOf(el);
    const fit = style.objectFit;
    const viewBox = style.getPropertyValue('object-view-box');
    if (!['fill', 'contain', 'cover', 'none', 'scale-down'].includes(fit) ||
        (viewBox && viewBox !== 'none') || !['normal', 'none'].includes(style.content)) {
      unresolved('the image uses unsupported sizing or replacement');
      return;
    }
    const content = clientBounds(el, 'content-box');
    const scale = scaleFor(el);
    const width = (content.right - content.left) / scale.x;
    const height = (content.bottom - content.top) / scale.y;
    const transform = transformFor(el);
    const rectangular = (node: Element) => {
      const style = styleOf(node);
      const matrix = transformFor(node);
      return matrix.is2D && Math.abs(matrix.b) < 1e-8 && Math.abs(matrix.c) < 1e-8 &&
        style.perspective === 'none' && style.rotate.split(' ').length === 1 &&
        style.clip === 'auto' && style.maskImage === 'none' && style.clipPath === 'none';
    };
    let measurable = width > 0 && height > 0;
    for (let node: Element | null = el; node && measurable; node = parent(node)) measurable = rectangular(node);
    if (!measurable) {
      unresolved('image or clip bounds could not be measured as rectangles');
      return;
    }
    const contain = Math.min(width / el.naturalWidth, height / el.naturalHeight);
    const cover = Math.max(width / el.naturalWidth, height / el.naturalHeight);
    const factor = fit === 'contain' ? contain : fit === 'cover' ? cover : fit === 'scale-down' ? Math.min(1, contain) : 1;
    const imageWidth = fit === 'fill' ? width : el.naturalWidth * factor;
    const imageHeight = fit === 'fill' ? height : el.naturalHeight * factor;
    // Let the browser normalize keywords and edge offsets to two coordinates.
    const position = document.createElement('div').style;
    position.backgroundPosition = style.objectPosition;
    const offset = (value: string, space: number) => {
      const simple = /^(-?[\d.]+)(px|%)$/.exec(value);
      if (simple) return Number(simple[1]) * (simple[2] === '%' ? space / 100 : 1);
      try {
        return [...CSSNumericValue.parse(value).toSum('px', 'percent').values].reduce((sum, part) => {
          const unit = part as CSSUnitValue;
          return sum + unit.value * (unit.unit === 'percent' ? space / 100 : 1);
        }, 0);
      } catch { return NaN; }
    };
    const x = offset(position.backgroundPositionX, width - imageWidth);
    const y = offset(position.backgroundPositionY, height - imageHeight);
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      unresolved('object-position could not be measured');
      return;
    }
    const left = content.left + (transform.a < 0 ? width - imageWidth - x : x) * scale.x;
    const top = content.top + (transform.d < 0 ? height - imageHeight - y : y) * scale.y;
    const image = { left, top, right: left + imageWidth * scale.x, bottom: top + imageHeight * scale.y };
    const clips = context.clips.filter(clip => clip.element !== el);
    // Chromium uses the clip margin for replaced content even for hidden or auto overflow.
    if (style.overflowX !== style.overflowY) {
      unresolved('the image uses different overflow modes on each axis');
      return;
    }
    if (style.overflowX !== 'visible' || containsPaint(style))
      clips.unshift({ element: el, bounds: overflowClipBounds(el), x: true, y: true, overflowX: 'clip', overflowY: 'clip' });
    for (const clip of clips) {
      const cut = outside(clip.bounds, image, clip.x && !scrollsWithin(context.ancestors, clip, 'X'), clip.y && !scrollsWithin(context.ancestors, clip, 'Y'));
      if (!cut.length) {
        const clipStyle = styleOf(clip.element);
        const radii = [clipStyle.borderTopLeftRadius, clipStyle.borderTopRightRadius,
          clipStyle.borderBottomRightRadius, clipStyle.borderBottomLeftRadius];
        const radius = Math.max(...radii.map(Number.parseFloat));
        if (radii.some(value => value !== '0px')) {
          const scale = scaleFor(clip.element);
          const inset = radius + parseFloat(clipStyle.overflowClipMargin.match(/[\d.]+px/)?.[0] ?? '0');
          const horizontal = image.left >= clip.bounds.left + inset * scale.x && image.right <= clip.bounds.right - inset * scale.x;
          const vertical = image.top >= clip.bounds.top + inset * scale.y && image.bottom <= clip.bounds.bottom - inset * scale.y;
          if (radii.some(value => !/^\d+(?:\.\d+)?px$/.test(value)) || !(horizontal || vertical)) {
            unresolved('rounded image clips need review');
            return;
          }
        }
        continue;
      }
      add('image-framing', el, cut.map(([edge, distance]) => `${edge} crop ${Number((-distance).toFixed(2))}px`).join(', '), expected,
        'Fit the image within its content box and check the size and overflow of its frame.', clip.element === el ? undefined : clip.element);
      return;
    }
  };
  // Line boxes include empty space above and below the glyphs. A tight line height can clip that space without cutting text.
  let glyphContext: CanvasRenderingContext2D | null | undefined;
  const textGlyphRects = (el: Element): Bounds[] => [...el.childNodes].flatMap((node): Bounds[] => {
    const lines = textNodeRects([node]);
    const style = styleOf(el), transform = transformFor(el), text = node.textContent ?? '';
    glyphContext ??= document.createElement('canvas').getContext('2d');
    // A turned line has a larger box. Its empty space above and below the glyphs turns with it.
    const turned = Math.abs(transform.b) > 1e-8 || Math.abs(transform.c) > 1e-8, size = Math.hypot(transform.a, transform.b), cos = transform.a / size, sin = transform.b / size;
    if (!lines.length || !glyphContext || !(el instanceof HTMLElement) || style.writingMode !== 'horizontal-tb' || style.textDecorationLine !== 'none' ||
        !transform.is2D || transform.d <= 0 || turned && (cos < .9 || Math.abs(transform.a - transform.d) > 1e-6 || Math.abs(transform.b + transform.c) > 1e-6)) return lines;
    glyphContext.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    const metrics = glyphContext.measureText(style.textTransform === 'none' ? text : text + text.toUpperCase());
    const height = metrics.fontBoundingBoxAscent + metrics.fontBoundingBoxDescent;
    const scale = turned ? size : scaleFor(el).y;
    return lines.map(line => {
      // Keep the full line when the measured font does not match the rendered line.
      const upright = turned ? (line.height * cos - line.width * Math.abs(sin)) / (cos ** 2 - sin ** 2) : line.height;
      if (!(height > 0) || Math.abs(upright - height * scale) > 2 * scale) return line;
      const above = Math.max(0, metrics.fontBoundingBoxAscent - metrics.actualBoundingBoxAscent) * scale;
      const below = Math.max(0, metrics.fontBoundingBoxDescent - metrics.actualBoundingBoxDescent) * scale;
      if (turned) return { left: line.left + (sin > 0 ? below : above) * Math.abs(sin), right: line.right - (sin > 0 ? above : below) * Math.abs(sin), top: line.top + above * cos, bottom: line.bottom - below * cos };
      return { left: line.left, right: line.right, top: line.top + above, bottom: line.bottom - below };
    });
  });
  const clippedRect = (rect: Bounds, clips: Clip[], el: Element, includeSelf: boolean) => {
    const result = { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom };
    for (const clip of clips) {
      if ((!includeSelf && clip.element === el) || clip.element === viewportOverflowElement) continue;
      if (clip.x) { result.left = Math.max(result.left, clip.bounds.left); result.right = Math.min(result.right, clip.bounds.right); }
      if (clip.y) { result.top = Math.max(result.top, clip.bounds.top); result.bottom = Math.min(result.bottom, clip.bounds.bottom); }
    }
    return result;
  };
  // The part of the text that shows. A cell can cut its text at an ellipsis, and the next cell starts there.
  const cutTextRects = (el: Element): Bounds[] => {
    const rects = textRects(el), { clips } = contextFor(el);
    const shown = rects.map(rect => clippedRect(rect, clips, el, true)).filter(rect => rect.left < rect.right && rect.top < rect.bottom);
    return shown.length ? shown : rects;
  };
  // An icon button can keep its label outside its box, where no letter shows. The icon is then the content that people see.
  const iconLabel = (el: Element) => {
    // The label of a field can be an icon that opens the field, such as the search of a page.
    const button = closest(el, 'button, a[href], [role="button"], summary, label');
    if (!button || !['hidden', 'clip'].includes(styleOf(button).overflowX)) return false;
    const box = clientBounds(button), rects = textRects(el), width = box.right - box.left;
    const beside = (rect: Bounds) => rect.left >= box.right - 1 || rect.right <= box.left + 1 || rect.top >= box.bottom - 1 || rect.bottom <= box.top + 1;
    if (!rects.length || width > (box.bottom - box.top) * 1.5 || !rects.every(beside)) return false;
    // A summary can show only its triangle.
    if (button instanceof HTMLElement && button.matches('summary') && styleOf(button).display === 'list-item' && styleOf(button).listStyleType !== 'none' && !['none', '""'].includes(getComputedStyle(button, '::marker').content)) return true;
    return ['::before', '::after'].some(pseudo => {
      const style = getComputedStyle(button, pseudo);
      return !['none', 'normal'].includes(style.content) && style.display !== 'none' && style.visibility === 'visible' && parseFloat(style.opacity) > 0 && parseFloat(style.width) >= 8 && parseFloat(style.height) >= 8 && (style.maskImage !== 'none' || style.backgroundImage !== 'none');
    }) || [...button.querySelectorAll('svg, img')].some(icon => visible(icon) && !beside(icon.getBoundingClientRect()));
  };
  const hasFocusStyle = (el: Element, changes = (_style: CSSStyleDeclaration) => true) => {
    const applies = (rules: CSSRuleList): boolean => [...rules].some(rule => {
      if (rule instanceof CSSStyleRule && rule.selectorText.includes(':focus') && changes(rule.style)) {
        try { if (el.matches(rule.selectorText.replace(/:not\(:focus(?:-visible|-within)?\)|:focus(?:-visible|-within)?/g, ''))) return true; } catch { /* The rest of the selector is not valid without the focus state. */ }
      }
      return 'cssRules' in rule && applies(rule.cssRules as CSSRuleList);
    });
    const root = el.getRootNode() as Document | ShadowRoot;
    return [...root.styleSheets, ...root.adoptedStyleSheets].some(sheet => { try { return applies(sheet.cssRules); } catch { return false; } });
  };
  // A skip link waits outside the viewport until it has focus. After focus, it must fit like other content.
  const waitingSkipLink = (el: Element) => {
    const link = closest(el, 'a[href^="#"]');
    if (!link || link.matches(':focus-within')) return false;
    // Some skip links use a script and an empty fragment. A focus style shows that such a link comes into view.
    if (link.getAttribute('href') === '#' && !hasFocusStyle(link)) return false;
    let positioned = false;
    for (let node: Element | null = link; node && !positioned; node = parent(node)) positioned = ['absolute', 'fixed'].includes(styleOf(node).position);
    const bounds = link.getBoundingClientRect();
    return positioned && (bounds.right <= viewport.left || bounds.left >= viewport.right || bounds.bottom <= viewport.top);
  };
  const someRule = (el: Element, accepts: (selector: string, style: CSSStyleDeclaration, narrow: boolean) => boolean) => {
    const applies = (rules: CSSRuleList, narrow = false): boolean => [...rules].some(rule => {
      if (rule instanceof CSSMediaRule && !matchMedia(rule.conditionText).matches) return false;
      if (rule instanceof CSSStyleRule && rule.selectorText.split(/,(?![^(]*\))/).some(selector => accepts(selector.trim(), rule.style, narrow))) return true;
      return 'cssRules' in rule && applies(rule.cssRules as CSSRuleList, narrow || rule instanceof CSSMediaRule && /max-width|width\s*</.test(rule.conditionText));
    });
    const root = el.getRootNode() as Document | ShadowRoot;
    return [...root.styleSheets, ...root.adoptedStyleSheets].some(sheet => { try { return applies(sheet.cssRules); } catch { return false; } });
  };
  // Find a CSS rule that changes the element in its open state.
  const openedByRule = (el: Element, changes: (style: CSSStyleDeclaration) => boolean) => {
    // The state can be on the element, such as .drawer.open, or before it, such as .open .drawer.
    const opens = (selector: string) => {
      const last = selector.match(/(?:\[[^\]]*\]|\([^()]*\)|[^\s>+~[\]()])+$/)?.[0] ?? '';
      const parts = last.match(/::?[\w-]+(?:\([^()]*\))?|\[[^\]]*\]|[.#]?(?:[\w-]|\\.)+/g) ?? [];
      try {
        if (!parts.length || parts.some(part => /^::|^:(?:hover|active|focus)/.test(part)) || el.matches(selector)) return false;
        // A state class can also repeat the class of the element, such as .drawer-open or .drawer--open.
        const own = parts.length === 1 && parts[0].match(/^\.(.+?)[-_]+(?:is-)?(?:on|open|opened|active|show|shown|visible|expanded)$/);
        if (own && el.classList.contains(own[1])) return true;
        // The state can also be on a box around the element, such as .row.open > span.
        const closed = selector.replace(/\.(?:is-)?(?:on|open|opened|active|show|shown|visible|expanded)(?![\w-])|\[(?:open|aria-expanded=["']?true["']?)\]/g, '');
        if (closed !== selector && /[\w*\])]$/.test(closed) && el.matches(closed)) return true;
        const matched = parts.filter(part => el.matches(part));
        return matched.some(part => /^[.#[]/.test(part)) && matched.length >= parts.length - 1;
      } catch { return false; }
    };
    return someRule(el, (selector, style) => changes(style) && opens(selector));
  };
  // A closed drawer waits outside the viewport. A transform moves it by its own size, or a CSS rule for its open state moves it back.
  const movedByRule = (el: Element) => openedByRule(el, style => /translate|matrix/.test(style.transform) || ['translate', 'left', 'right', 'top', 'bottom', 'inset-inline-start', 'inset-inline-end'].some(name => style.getPropertyValue(name)));
  // A short box can fade its last row and show a control for the other rows. The user reads this row after the box opens.
  const fadesOut = (el: Element, faded = false) => {
    const lines = textRects(el), last = lines.at(-1);
    if (!last) return false;
    for (let box = parent(el); box && box !== document.body; box = parent(box)) {
      if (!/hidden|clip/.test(styleOf(box).overflowY)) continue;
      const { left, right, top, bottom } = box.getBoundingClientRect();
      if (!faded && last.bottom <= bottom + 1 || !parent(box)) return false;
      const near = [...box.children, ...parent(box)!.children].filter(node => node !== box && !node.contains(el));
      const fade = near.find(node => {
        const area = node.getBoundingClientRect(), { backgroundImage, position } = styleOf(node);
        return position !== 'static' && /^linear-gradient\((?!.*gradient\()(?=.*rgba\(.*, 0\)).*rgb\(/.test(backgroundImage) && area.top > top && area.top < bottom && area.bottom >= bottom - 1 && area.left <= Math.max(left, last.left) + 1 && area.right >= Math.min(right, last.right) - 1;
      });
      if (!fade || faded && last.bottom <= fade.getBoundingClientRect().top) return false;
      return near.some(node => [node, ...descendants(node)].some(item => {
        if (!visible(item) || !item.matches('a, button, summary, label, [role="button"]') && styleOf(item).cursor !== 'pointer') return false;
        const place = item.getBoundingClientRect();
        // A control without text, such as an arrow, belongs to the box when it is a wide row directly below.
        return item.textContent?.trim() ? Math.abs(place.top - bottom) < 80 : !!item.querySelector('svg, img') && Math.abs(place.top - bottom) < 8 && place.width > (right - left) / 2;
      }));
    }
    return false;
  };
  // A closed section has no height or width. A CSS rule for its open state, or a transition, gives it a size.
  const closedSections = new Map<Element, boolean>();
  const closedSection = ({ element, bounds }: ReturnType<typeof contextFor>['clips'][number]) => {
    const names = [...(bounds.bottom - bounds.top < 1 ? ['height', 'max-height', 'grid-template-rows'] : []), ...(bounds.right - bounds.left < 1 ? ['width', 'max-width', 'grid-template-columns'] : [])];
    if (!names.length) return false;
    const known = closedSections.get(element);
    if (known !== undefined) return known;
    const resizes = (el: Element) => { const { transitionProperty, transitionDuration } = styleOf(el); return /[1-9]/.test(transitionDuration) && transitionProperty.split(', ').some(name => names.includes(name)); };
    // The grid around the section can change the size of its row.
    const boxes = [element, parent(element)].filter(el => el !== null);
    // A rule can also close the section only while a class or an attribute is missing, such as .panel:not(.open) .body, or only on a small screen, such as the menu of a phone.
    const closes = (el: Element) => someRule(el, (selector, style, narrow) => names.some(name => parseFloat(style.getPropertyValue(name)) === 0) && (narrow || /:not\([.[]/.test(selector)) && el.matches(selector));
    const closed = boxes.some(el => resizes(el) || closes(el) || openedByRule(el, style => names.some(name => { const size = style.getPropertyValue(name); return !!size && parseFloat(size) !== 0; })));
    closedSections.set(element, closed);
    return closed;
  };
  // A page can repeat its name in a box without a height, for search engines. A reader sees the name in the title.
  const repeatsTitle = (el: Element, { bounds }: Pick<Clip, 'bounds'>) => {
    const words = (text: string) => ` ${text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `, own = words(el.textContent ?? '');
    return bounds.bottom - bounds.top < 1 && !!own.trim() && words(document.title).includes(own);
  };
  // A switch can hold a word for each of its two states. It shows one word and hides the other.
  const otherState = ({ element, bounds }: Pick<Clip, 'element' | 'bounds'>, rect: Bounds) => {
    if (rect.right > bounds.left + 1 && rect.left < bounds.right - 1) return false;
    const label = closest(element, 'label'), field = label instanceof HTMLLabelElement ? label.control : null;
    if (!(field instanceof HTMLInputElement && /^(?:checkbox|radio)$/.test(field.type)) && !closest(element, '[role="switch"]')) return false;
    return [element, ...descendants(element)].some(node => visible(node) && [...textRects(node), ...generatedTextRects(node) ?? []].some(word => word.left >= bounds.left - 1 && word.right <= bounds.right + 1));
  };
  // A skip button can have almost no width until it has focus.
  const growsOnFocus = ({ element, bounds }: Pick<Clip, 'element' | 'bounds'>) => element.matches('a[href], button') && !element.matches(':focus-within') && (bounds.right - bounds.left < 4 || bounds.bottom - bounds.top < 4) &&
    hasFocusStyle(element, style => ['width', 'min-width', 'height', 'min-height', 'clip', 'clip-path'].some(name => style.getPropertyValue(name)));
  // An icon can show its text while the pointer is on it. The box then hides all the text until a rule for the pointer makes the box larger.
  const opensOnHover = (rects: Bounds[], { element, bounds }: Pick<Clip, 'element' | 'bounds'>) => {
    const wide = rects.every(rect => rect.left >= bounds.right - 1), tall = rects.every(rect => rect.top >= bounds.bottom - 1);
    if (!rects.length || !wide && !tall) return false;
    const names = wide ? ['width', 'max-width'] : ['height', 'max-height'];
    const needed = wide ? Math.max(...rects.map(rect => rect.right)) - bounds.left : Math.max(...rects.map(rect => rect.bottom)) - bounds.top;
    const around = parent(element), area = around && clientBounds(around, 'content-box'), space = area ? wide ? area.right - area.left : area.bottom - area.top : 0;
    return someRule(element, (selector, style) => {
      if (!selector.includes(':hover') || selector.includes('&')) return false;
      try { if (!element.matches(selector.replace(/:hover(?![\w-])/g, ':is(:hover, :not(:hover))'))) return false; } catch { return false; }
      return names.some(name => { const size = style.getPropertyValue(name); return !!size && (/px$/.test(size) ? parseFloat(size) >= needed : /^[\d.]+%$/.test(size) ? space * parseFloat(size) / 100 >= needed : /^(?:auto|none|(?:max|fit)-content)$/.test(size)); });
    });
  };
  // A script can draw a scrollbar at the edge of the box and move the content itself.
  const hasDrawnScrollbar = ({ element }: Pick<Clip, 'element'>, axis: 'X' | 'Y') => [...element.querySelectorAll('*'), ...parent(element)?.children ?? []].some(bar => {
    if (bar === element || !bar.matches('[role="scrollbar"], [class*="scrollbar" i], [class*="ps__rail"]') || styleOf(bar).display === 'none') return false;
    const { left, right, bottom, width, height } = bar.getBoundingClientRect(), box = element.getBoundingClientRect(), long = axis === 'X' ? width : height, thin = axis === 'X' ? height : width;
    const near = axis === 'X' ? Math.abs(bottom - box.bottom) < 4 : Math.min(Math.abs(right - box.right), Math.abs(left - box.left)) < 4;
    // An editor has one scrollbar at its side. This scrollbar also moves the column with the line numbers.
    const shared = axis === 'Y' && parent(bar) === parent(element) && scrolls(bar, 'Y') && bar.scrollHeight > bar.clientHeight && Math.abs(bar.getBoundingClientRect().top - box.top) < 2 && Math.abs(bottom - box.bottom) < 2;
    return (near || shared) && thin > 0 && thin <= 20 && long >= (axis === 'X' ? element.clientWidth : element.clientHeight) / 2;
  });
  // A table can have its header in a box of its own. A script moves this header when a user scrolls the rows, which have the same width.
  const followsRows = ({ element }: Pick<Clip, 'element'>) => element.scrollWidth > element.clientWidth && [...parent(element)?.children ?? []].some(rows => {
    const a = element.getBoundingClientRect(), b = rows.getBoundingClientRect();
    if (rows === element || Math.abs(a.left - b.left) >= 2 || Math.abs(a.right - b.right) >= 2) return false;
    // The part that scrolls can be inside the box of the rows, with the same width.
    return [rows, ...rows.querySelectorAll(':scope > *, :scope > * > *')].some(part => scrolls(part, 'X') && Math.abs(part.scrollWidth - element.scrollWidth) < 2 && Math.abs(part.clientWidth - element.clientWidth) < 2);
  });
  // A row of tabs can have an arrow at each end. A user presses an arrow to move the hidden tabs into view.
  const hasArrows = ({ element }: Pick<Clip, 'element'>) => {
    if (!element.querySelector(':scope > [role="tablist"], :scope > [style*="transform"], :scope > [style*="translate"]')) return false;
    const box = element.getBoundingClientRect(), besides = [...parent(element)?.children ?? []].filter(arrow => {
      const { top, bottom, width } = arrow.getBoundingClientRect();
      return arrow !== element && width > 0 && top < box.bottom && bottom > box.top && !/[\p{L}\p{N}]/u.test(arrow.textContent ?? '') && (arrow.matches('button, [role="button"]') || /^(?:pointer|not-allowed)$/.test(styleOf(arrow).cursor));
    });
    // The arrow at the start is off until a user moves the tabs. One arrow must work.
    if (!besides.some(arrow => arrow.matches('button:enabled, [role="button"]:not([aria-disabled="true"])') || styleOf(arrow).cursor === 'pointer')) return false;
    const places = besides.map(arrow => arrow.getBoundingClientRect());
    return places.some(({ right }) => Math.abs(right - box.left) < 8) && places.some(({ left }) => Math.abs(left - box.right) < 8);
  };
  // When an outer box also cuts the moving box, a part of the content stays hidden at each position.
  const insideX = (inner: Element, outer: Element) => { const a = inner.getBoundingClientRect(), b = outer.getBoundingClientRect(); return a.left >= b.left - 1 && a.right <= b.right + 1; };
  // A box around the scrolling box cuts the same text.
  const drawnScrollbar = (clip: Pick<Clip, 'element'>, axis: 'X' | 'Y', clips: Pick<Clip, 'element'>[]) => clips.some(inner => composedContains(clip.element, inner.element) && (hasDrawnScrollbar(inner, axis) || axis === 'X' && insideX(inner.element, clip.element) && (followsRows(inner) || hasArrows(inner))));
  // A box without content or paint can wait before the page, such as the glow of a loading bar. The page cannot scroll there.
  const paintsNothing = (el: Element) => {
    const style = styleOf(el);
    return !el.matches('input, select, textarea, img, svg, video, canvas, iframe, object, embed') && style.backgroundImage === 'none' && clearColor(style.backgroundColor) &&
      ['top', 'right', 'bottom', 'left'].every(side => !parseFloat(style.getPropertyValue(`border-${side}-width`)));
  };
  // A script can draw the soft shadow of a window as the border image of an empty box. The shadow can go past the edge of the screen when the page does not become wider.
  const shadowEdge = (el: Element, edge: string) => {
    const style = styleOf(el), box = el.getBoundingClientRect(), place = edge as 'left' | 'right' | 'top' | 'bottom';
    return style.borderImageSource !== 'none' && style.backgroundImage === 'none' && clearColor(style.backgroundColor) && style.pointerEvents === 'none' && /^(?:absolute|fixed)$/.test(style.position) &&
      el.getAttribute('aria-hidden') === 'true' && !el.childElementCount && !el.textContent?.trim() && !(generatedTextRects(el) ?? []).length &&
      Math.abs(box[place] - viewport[place]) <= parseFloat(style.getPropertyValue(`border-${edge}-width`)) && (edge !== scrollEdge || document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
  };
  // The empty height of a transparent box is not visible, when the other part of the box is in view.
  const emptyEdge = (el: Element, edge: string) => {
    const box = el.getBoundingClientRect();
    if (shadowEdge(el, edge)) return true;
    const vertical = edge === 'top' || edge === 'bottom';
    // The page cannot scroll toward its start, and it cannot scroll a fixed box. A grid can move its empty edge there.
    if (edge === scrollEdge && styleOf(el).position !== 'fixed' || (vertical ? box.bottom <= viewport.top || box.top >= viewport.bottom : box.right <= viewport.left || box.left >= viewport.right) || !paintsNothing(el)) return false;
    const crosses = (rect: Bounds) => edge === 'top' ? rect.top < viewport.top - 1 : edge === 'bottom' ? rect.bottom > viewport.bottom + 1 : edge === 'left' ? rect.left < viewport.left - 1 : rect.right > viewport.right + 1;
    // An empty row in the page flow shows nothing. An empty box with its own position can be a component without its content.
    return (vertical || !!el.textContent?.trim() || ['static', 'relative'].includes(styleOf(el).position)) && !descendants(el).some(node => visible(node) && (!paintsNothing(node) && crosses(node.getBoundingClientRect()) || textRects(node).some(crosses)));
  };
  // A round corner button can have extra space on the side that leaves the window. Its text and icons stay in view.
  const extraSpaceOutside = (el: Element, edge: string, overflow: number) => {
    if (edge !== 'top' && edge !== 'bottom' || !el.matches('a[href], button, [role="button"]')) return false;
    const inside = descendants(el).filter(visible), box = el.getBoundingClientRect();
    if (inside.some(node => node.matches('a[href], button, input, select, textarea') || !paintsNothing(node) && !textRects(node).length && node.childElementCount > 0)) return false;
    const content = [...textRects(el), ...inside.flatMap(node => [...textRects(node), ...(paintsNothing(node) ? [] : [node.getBoundingClientRect()])])];
    if (!content.length) return false;
    const before = Math.min(...content.map(rect => rect.top)) - box.top, after = box.bottom - Math.max(...content.map(rect => rect.bottom));
    const [near, far] = edge === 'bottom' ? [before, after] : [after, before];
    return near >= 0 && far >= overflow && far - near >= .75 * overflow;
  };
  // A tooltip that is open beside its trigger on another part of the page comes into view together with the trigger.
  const besideFarTrigger = (el: Element) => {
    const tip = closest(el, '[role="tooltip"][id], [data-ui-overlay][id]');
    const triggers = tip ? elements.filter(node => node.getRootNode() === tip.getRootNode() && ['aria-describedby', 'data-ui-tooltip'].some(name => node.getAttribute(name)?.split(/\s+/).includes(tip.id))) : [];
    return triggers.length > 0 && triggers.every(trigger => { const { top, bottom } = trigger.getBoundingClientRect(); return bottom <= viewport.top || top >= viewport.bottom; });
  };
  const emptyOutside = (el: Element) => {
    const { left, right, top, bottom } = el.getBoundingClientRect();
    // An empty fixed bar can wait directly above or below the window. It does not make the page larger, so the user does not see it.
    if (styleOf(el).position === 'fixed' && left <= viewport.left + 1 && right >= viewport.right - 1 && (Math.abs(bottom - viewport.top) <= 1 || Math.abs(top - viewport.bottom) <= 1) && !el.textContent?.trim() &&
      ![el, ...descendants(el)].some(node => node.matches('a[href], button, input, select, textarea, img, svg, video, canvas, iframe, [tabindex]') || (generatedTextRects(node) ?? []).length)) return true;
    // A chart library can keep a drawing with one small mark before the start of the page, to measure its text there.
    if (el instanceof SVGSVGElement && bottom <= viewport.top && (scrollEdge === 'right' ? right <= viewport.left : left >= viewport.right) && !el.textContent?.trim() && !el.querySelector('a, image, use, foreignObject, [tabindex]')) { const { width, height } = el.getBBox(); if (width <= 2 && height <= 2) return true; }
    return (bottom <= viewport.top || (scrollEdge === 'right' ? right <= viewport.left : left >= viewport.right)) && !el.childElementCount && !el.textContent?.trim() && !el.matches('a[href], button, [tabindex]') && paintsNothing(el);
  };
  const closedDrawer = (el: Element) => {
    const style = styleOf(el), { left, right, top, bottom, width, height } = el.getBoundingClientRect();
    if (!['absolute', 'fixed'].includes(style.position) || !(right <= viewport.left || left >= viewport.right || bottom <= viewport.top || style.position === 'fixed' && top >= viewport.bottom)) return false;
    // A dialog can also turn off its fields while it waits. No user can reach it there.
    const fields = el.querySelectorAll('input, select, textarea, button');
    if (style.position === 'fixed' && fields.length && [...fields].every(field => field.matches(':disabled')) && !el.querySelector('a[href], [tabindex]')) return true;
    const { m41, m42 } = new DOMMatrix(style.transform === 'none' ? '' : style.transform);
    const [x = 0, y = 0] = style.translate === 'none' ? [] : style.translate.split(' ').map((value, axis) => parseFloat(value) * (value.endsWith('%') ? [width, height][axis] / 100 : 1));
    const moveX = m41 + x, moveY = m42 + y;
    const inside = left - moveX < viewport.right && right - moveX > viewport.left && top - moveY < viewport.bottom && bottom - moveY > viewport.top;
    // The CSS of another site is not readable. A box that waits exactly at the edge of the window, and has a transition for its position, is also a closed drawer.
    const atEdge = Math.min(Math.abs(right - viewport.left), Math.abs(left - viewport.right), Math.abs(bottom - viewport.top), style.position === 'fixed' ? Math.abs(top - viewport.bottom) : Infinity) <= 1;
    const durations = style.transitionDuration.split(','), slides = style.transitionProperty.split(',').some((name, i) => /^(?:all|transform|translate|left|right|top|bottom)$/.test(name.trim()) && parseFloat(durations[i % durations.length]) > 0);
    return inside && (Math.abs(moveX) >= width - 1 || Math.abs(moveY) >= height - 1) || atEdge && slides || movedByRule(el);
  };
  // A bar can wait outside the box that clips it, such as the controls of a video player. A CSS rule for its open state moves it back.
  const waitsOutside = (el: Element, clip: ReturnType<typeof contextFor>['clips'][number]) => {
    for (let node: Element | null = el; node && node !== clip.element; node = parent(node)) {
      if (!['absolute', 'fixed'].includes(styleOf(node).position)) continue;
      const box = node.getBoundingClientRect();
      const beyond = clip.x && (box.right <= clip.bounds.left || box.left >= clip.bounds.right) || clip.y && (box.bottom <= clip.bounds.top || box.top >= clip.bounds.bottom);
      // A transform can also move the bar by its own size, such as a banner above a page.
      const { transform } = styleOf(node), { m41, m42 } = new DOMMatrixReadOnly(transform === 'none' ? '' : transform);
      const sideways = clip.x && (box.right <= clip.bounds.left && m41 < 0 || box.left >= clip.bounds.right && m41 > 0) && Math.abs(m41) >= box.width - 1;
      const upright = clip.y && (box.bottom <= clip.bounds.top && m42 < 0 || box.top >= clip.bounds.bottom && m42 > 0) && Math.abs(m42) >= box.height - 1;
      if (beyond && (sideways || upright || movedByRule(node))) return true;
    }
    return false;
  };
  // A clock can roll its digits in a window. The strip moves, one digit fills the window, and the next digit waits outside.
  const rolledOut = (el: Element, clip: Pick<Clip, 'element' | 'bounds'>) => {
    for (let node: Element | null = el; node && node !== clip.element; node = parent(node)) {
      const strip = parent(node);
      if (!strip || strip === clip.element || !clip.element.contains(strip)) return false;
      if (![...strip.children].every(digit => /^\d{1,2}$/.test(digit.textContent?.trim() ?? ''))) continue;
      const box = node.getBoundingClientRect(), { bounds } = clip, window = clip.element;
      const fills = [...strip.children].some(other => {
        const shown = other.getBoundingClientRect();
        return other !== node && Math.abs(shown.width - box.width) <= 1 && Math.abs(shown.height - box.height) <= 1 &&
          [shown.left - bounds.left, shown.top - bounds.top, shown.right - bounds.right, shown.bottom - bounds.bottom].every(distance => Math.abs(distance) <= 1);
      });
      if (!fills || !(window instanceof HTMLElement)) continue;
      // The boxes of two turned digits can share a corner. Measure the distance along the sides of the window.
      const { a, b, c, d } = transformFor(window), x = (box.left + box.right - bounds.left - bounds.right) / 2, y = (box.top + box.bottom - bounds.top - bounds.bottom) / 2, area = a * d - b * c;
      const waits = Math.abs((d * x - c * y) / area) >= window.offsetWidth - 2 || Math.abs((a * y - b * x) / area) >= window.offsetHeight - 2;
      if (waits && (styleOf(strip).transform !== 'none' || styleOf(strip).translate !== 'none' || movedByRule(strip))) return true;
    }
    return false;
  };
  // A user drags the content of a timeline or a map to see the other parts. This surface turns off the panning of the browser on that axis, and a script gives the content its place.
  const draggable = (el: Element, clip: Pick<Clip, 'element'>, axis: 'X' | 'Y') => {
    const shifted = (node: Element) => node instanceof HTMLElement && !!(node.style.transform || node.style.translate);
    // The window stays in its place on the surface. An item that moves with the surface can still cut its own text.
    let surface: Element | null = clip.element;
    while (surface && !(axis === 'X' ? /^(?:none|pan-(?:y|up|down))$/ : /^(?:none|pan-(?:x|left|right))$/).test(styleOf(surface).touchAction)) { if (shifted(surface)) return false; surface = parent(surface); }
    if (!surface || surface.matches('html, body') || shifted(surface)) return false;
    for (let node: Element | null = el; node && node !== clip.element; node = parent(node)) if (shifted(node) || node instanceof HTMLElement && node.style[axis === 'X' ? 'left' : 'top'] && /^(?:absolute|relative)$/.test(styleOf(node).position)) return true;
    return false;
  };
  // A script moves the rows of a wheel, such as a date picker. The wheel shows the selected row, and the user turns it to see the others.
  const wheelRow = (el: Element, clip: Pick<Clip, 'element' | 'bounds'>) => {
    const list = closest(el, '[role="option"]') && closest(el, '[role="listbox"]');
    if (!(list instanceof HTMLElement) || !clip.element.contains(list) || !(list.style.top || list.style.transform || list.style.translate || list.style.marginTop)) return false;
    const chosen = list.querySelector('[role="option"][aria-selected="true"]')?.getBoundingClientRect();
    return !!chosen && chosen.height > 0 && chosen.top >= clip.bounds.top - 1 && chosen.bottom <= clip.bounds.bottom + 1;
  };
  // A ribbon is a strip that goes past its parent by the same small distance on the left and the right. The end of the ribbon can go past the edge of the page. This cuts nothing when its text, images, and controls stay inside the parent or the page.
  const ribbon = (el: Element) => {
    const around = parent(el);
    if (!around || !['static', 'relative'].includes(styleOf(el).position) || paintsNothing(el) || !el.textContent?.trim()) return false;
    const box = el.getBoundingClientRect(), outer = around.getBoundingClientRect(), left = outer.left - box.left, right = box.right - outer.right;
    const cut = (rect: Bounds) => rect.left < Math.min(outer.left, viewport.left) - 1 || rect.right > Math.max(outer.right, viewport.right) + 1;
    return left > 1 && left <= 32 && Math.abs(left - right) <= 1 && ![el, ...descendants(el)].some(node => visible(node) && (textRects(node).some(cut) || (generatedTextRects(node) ?? []).some(cut) ||
      node.matches('a[href], button, input, select, textarea, img, svg, video, canvas, iframe') && cut(node.getBoundingClientRect())));
  };
  // A band that turns across a corner of the page has corners outside the page on purpose. The page cannot scroll there. This cuts nothing when its text and images stay in view.
  const cornerBand = (el: Element) => {
    const { transform, rotate } = styleOf(el), turn = new DOMMatrix(transform === 'none' ? '' : transform), angle = Math.abs(Math.atan2(turn.b, turn.a) * 180 / Math.PI + (rotate === 'none' ? 0 : parseFloat(rotate)));
    if (!turn.is2D || !(Math.abs(angle % 90 - 45) <= 30)) return false;
    const box = el.getBoundingClientRect(), shown = [el, ...descendants(el)].filter(visible), words = shown.flatMap(textRects);
    const cut = (rect: Bounds) => rect.left < viewport.left - 1 || rect.right > viewport.right + 1 || rect.top < viewport.top - 1;
    return box.top <= viewport.top && words.length > 0 && !words.some(cut) && !shown.some(node => node.matches('button, input, select, textarea, img, svg, video, canvas, iframe') && cut(node.getBoundingClientRect()));
  };
  // A bar that turns in 3D is nearer to the user, so the browser draws it larger than the window. The bar is fixed, so it does not make the page wider. This cuts nothing when its content stays in the window.
  const nearBar = (el: Element) => {
    const box = el.getBoundingClientRect(), past = viewport.left - box.left;
    if (past <= 1 || Math.abs(past - (box.right - viewport.right)) > 1 || past > (viewport.right - viewport.left) / 10) return false;
    let deep = false, fixed = false;
    for (let node: Element | null = el; node; node = parent(node)) { const { transform, position } = styleOf(node); deep ||= transform !== 'none' && !new DOMMatrix(transform).is2D; fixed ||= position === 'fixed'; }
    const beside = (rect: Bounds) => rect.left < viewport.left - 1 || rect.right > viewport.right + 1;
    const cut = (rect: Bounds) => beside(rect) || rect.top < viewport.top - 1 || rect.bottom > viewport.bottom + 1;
    const cutLine = (node: Element, line: Bounds) => beside(line) || line.top < viewport.top && lettersOutside(node, line, 'top') || line.bottom > viewport.bottom && lettersOutside(node, line, 'bottom');
    return deep && fixed && ![el, ...descendants(el)].some(node => visible(node) && (textRects(node).some(line => cutLine(node, line)) || (generatedTextRects(node) ?? []).some(cut) ||
      node.matches('a[href], button, input, select, textarea, img, svg, video, canvas, iframe') && cut(node.getBoundingClientRect())));
  };
  // The line of a text has empty space above and below its letters. Only the letters must be in the window.
  const lettersOutside = (el: Element, line: Bounds, edge: string) => {
    const style = styleOf(el), context = glyphContext ??= document.createElement('canvas').getContext('2d'), text = [...el.childNodes].map(node => node.nodeType === Node.TEXT_NODE ? node.textContent ?? '' : '').join('').trim();
    if (!context || !text || style.writingMode !== 'horizontal-tb') return true;
    context.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    const metrics = context.measureText(style.textTransform === 'none' ? text : text + text.toUpperCase()), height = metrics.fontBoundingBoxAscent + metrics.fontBoundingBoxDescent;
    if (!(height > 0)) return true;
    const scale = (line.bottom - line.top) / height;
    return edge === 'top' ? line.top + (metrics.fontBoundingBoxAscent - metrics.actualBoundingBoxAscent) * scale < viewport.top - .5 : line.bottom - (metrics.fontBoundingBoxDescent - metrics.actualBoundingBoxDescent) * scale > viewport.bottom + .5;
  };
  // A box that leaves the viewport takes its content with it. Report the box, and a child only when the child goes further.
  // A box that is fully outside covers its content at any distance.
  const outsideEdges = new Map<Element, Map<string, number>>();
  // The page scrolls toward the end of its text direction. The browser takes this direction from the body, if the body has a box.
  const scrollEdge = styleOf(document.body && styleOf(document.body).display !== 'contents' ? document.body : document.documentElement).direction === 'rtl' ? 'left' : 'right';
  let reportedOverflow = 0;
  const reportedCuts = new Map<Element, { container: Element; cuts: Map<string, number> }>();
  // A script can move text into view and out of view, such as a headline that changes. A cut does not stay when the text moves in its container.
  const placeIn = (el: Element, container: Element) => { const box = el.getBoundingClientRect(), outer = container.getBoundingClientRect(); return { x: box.left - outer.left, y: box.top - outer.top }; };
  const slid: { finding: typeof findings[number]; el: Element; container: Element; x: number; y: number }[] = [];
  // A box can grow to show its text letter by letter. It does not have its final size, so it cannot prove that the text is cut.
  const growing = new Set(document.getAnimations().flatMap(({ effect, playState }) => playState === 'running' && effect instanceof KeyframeEffect && effect.target && !effect.pseudoElement &&
    effect.getKeyframes().some(frame => ['width', 'height', 'maxWidth', 'maxHeight', 'inlineSize', 'blockSize', 'maxInlineSize', 'maxBlockSize'].some(name => name in frame)) ? [effect.target] : []));
  const placed = elements.filter(el => el instanceof HTMLElement || el instanceof SVGSVGElement || el instanceof SVGTextContentElement);
  // The text of a CSS counter is not known. When the box of its element holds it, and no container cuts this box, the text is not cut.
  const counterFits = (el: Element, context: ReturnType<typeof contextFor>) => {
    if (!el.clientWidth || el.scrollWidth > el.clientWidth || el.scrollHeight > el.clientHeight || parseFloat(styleOf(el).textIndent) < 0) return false;
    if (!generatedTextStyles(el).every(({ style }) => style.position === 'static' && ['transform', 'translate', 'rotate', 'scale'].every(name => style.getPropertyValue(name) === 'none') && parseFloat(style.marginLeft) >= 0 && parseFloat(style.marginTop) >= 0 && parseFloat(style.textIndent) >= 0)) return false;
    return context.clips.every(clip => !outside(clip.bounds, el.getBoundingClientRect(), clip.x && !scrollsWithin(context.ancestors, clip, 'X'), clip.y && !scrollsWithin(context.ancestors, clip, 'Y')).length);
  };
  const withGeneratedText = placed.filter(el => generatedTextStyles(el).length), groupSize = 100;
  const generatedPlaces = new Map(Array.from({ length: Math.ceil(withGeneratedText.length / groupSize) }, (_, index) => [...measureGeneratedText(withGeneratedText.slice(index * groupSize, (index + 1) * groupSize))]).flat());
  for (const el of placed) {
    const context = contextFor(el);
    if (imageSelector && el instanceof HTMLImageElement && el.matches(imageSelector) && !visuallyHidden(el))
      checkFullImage(el, context);
    // Check the current style so text that appears on focus can still fail.
    const checkClipping = context.clips.length > 0 && !visuallyHidden(el);
    const generated = generatedPlaces.get(el) ?? (generatedPlaces.has(el) ? null : []);
    if (generated === null && checkClipping && !counterFits(el, context))
      add('content-clipping', el, 'generated text geometry could not be measured', 'text lines inside the clipping area', 'Review the generated text and its clipping area.', undefined, { status: 'unresolved' });
    const rects = [...textRects(el), ...(generated ?? [])];
    const escaped = new Map<string, number>(), farTooltip = context.overlay && besideFarTrigger(el);
    for (const [rect, scrollX, scrollY, isTextRect] of ([[el.getBoundingClientRect(), context.boxScrollX, context.boxScrollY, false], ...rects.map(rect => [rect, context.textScrollX, context.textScrollY, true])] as [DOMRect, boolean, boolean, boolean][])) {
      const painted = clippedRect(rect, context.clips, el, isTextRect);
      if (painted.left >= painted.right || painted.top >= painted.bottom) continue;
      for (const [edge, distance] of outside(viewport, painted, !scrollX, context.overlay && !scrollY && !farTooltip))
        if (isTextRect ? edge === 'left' || edge === 'right' || lettersOutside(el, rect, edge) : !emptyEdge(el, edge) && !extraSpaceOutside(el, edge, -distance)) escaped.set(edge, Math.max(escaped.get(edge) ?? 0, -distance));
    }
    for (const ancestor of context.ancestors) if (ancestor !== el) for (const [edge, amount] of outsideEdges.get(ancestor) ?? [])
      if ((escaped.get(edge) ?? 0) <= amount + 1) escaped.delete(edge);
    if (escaped.has('left') && escaped.has('right') && nearBar(el)) {
      outsideEdges.set(el, new Map(escaped));
      escaped.clear();
    }
    if ((escaped.has('left') || escaped.has('right')) && ribbon(el)) {
      // The page cannot scroll toward its start. Toward its end, the ribbon makes the page wider, unless a box around it already does.
      const wider = escaped.get(scrollEdge), known = context.ancestors.some(ancestor => ancestor !== el && outsideEdges.get(ancestor)?.has(scrollEdge));
      const ends = [...escaped].filter(([edge]) => edge === 'left' || edge === 'right').filter(([edge]) => edge !== scrollEdge || known);
      outsideEdges.set(el, new Map(ends));
      for (const [edge] of ends) escaped.delete(edge);
      if (known && wider && reportedOverflow) reportedOverflow = Math.max(reportedOverflow, wider);
    }
    const start = scrollEdge === 'right' ? 'left' : 'right';
    if (escaped.has(start) && cornerBand(el)) { outsideEdges.set(el, new Map([...outsideEdges.get(el) ?? [], [start, escaped.get(start)!]])); escaped.delete(start); }
    const waiting = escaped.size > 0 && (emptyOutside(el) || closedDrawer(el));
    if (waiting) outsideEdges.set(el, new Map([...escaped.keys()].map(edge => [edge, Infinity])));
    if (escaped.size && !waiting && !visuallyHidden(el) && !waitingSkipLink(el)) {
      const { left, right, top, bottom } = el.getBoundingClientRect();
      const beyond: Record<string, boolean> = { left: right <= viewport.left, right: left >= viewport.right, top: bottom <= viewport.top, bottom: top >= viewport.bottom };
      outsideEdges.set(el, new Map([...outsideEdges.get(el) ?? [], ...[...escaped].map(([edge, amount]): [string, number] => [edge, beyond[edge] ? Infinity : amount])]));
      const before = findings.length;
      add('viewport-bounds', el, [...escaped].map(([edge, amount]) => `${edge} overflow ${Number(amount.toFixed(2))}px`).join(', '), 'content inside the horizontal viewport; fixed elements and open overlays also fit vertically', 'Use responsive widths and wrapping. Constrain the overlay size and use a local scroll region for long content.');
      // The margin of the box also widens the page.
      const margin = Math.max(0, parseFloat(scrollEdge === 'right' ? styleOf(el).marginRight : styleOf(el).marginLeft) || 0);
      if (findings.length > before && escaped.has(scrollEdge)) reportedOverflow = Math.max(reportedOverflow, escaped.get(scrollEdge)! + margin);
    }
    const container = closest(el, '[data-ui-content]');
    if (container && rects.length) {
      const contract = { element: container, bounds: clientBounds(container) };
      const overflow = new Map<string, number>();
      const checkX = !(context.ancestors.includes(container) && scrolls(container, 'X')) && !scrollsWithin(context.ancestors, contract, 'X');
      const checkY = !(context.ancestors.includes(container) && scrolls(container, 'Y')) && !scrollsWithin(context.ancestors, contract, 'Y');
      for (const rect of rects) {
        const painted = clippedRect(rect, context.clips, el, true);
        if (painted.left >= painted.right || painted.top >= painted.bottom) continue;
        for (const [edge, distance] of outside(contract.bounds, painted, checkX, checkY))
          overflow.set(edge, Math.max(overflow.get(edge) ?? 0, -distance));
      }
      if (overflow.size)
        add('content-overflow', el, [...overflow].map(([edge, amount]) => `${edge} text overflow ${Number(amount.toFixed(2))}px`).join(', '), 'text inside the nearest data-ui-content container', 'Let text wrap or provide a local scroll region inside the marked container.', container);
    }
    if (!checkClipping) continue;
    // Hidden from assistive technology and fully clipped: a waiting slide or a repeated copy, not cut-off text.
    if (closest(el, '[aria-hidden="true"]') && rects.every(rect => {
      const painted = clippedRect(rect, context.clips, el, true);
      return painted.left >= painted.right || painted.top >= painted.bottom;
    })) continue;
    const glyphs = context.clips.some(clip => clip.y && rects.some(rect => outside(clip.bounds, rect, false, true).length)) ? [...textGlyphRects(el), ...(generated ?? [])] : rects;
    // A large negative indent hides the text of an icon button or an image link on purpose.
    const indented = parseFloat(styleOf(el).textIndent) <= -900 || iconLabel(el);
    // A box with a picture, such as a logo, can also push its text out with its padding.
    const pictured = context.clips.some(({ element }) => styleOf(element).backgroundImage.includes('url(') && element.textContent?.trim() === el.textContent?.trim()) &&
      glyphs.every(rect => { const painted = clippedRect(rect, context.clips, el, true); return painted.left >= painted.right || painted.top >= painted.bottom; });
    const shown = glyphs.filter(rect => {
      const painted = clippedRect(rect, context.clips, el, true);
      return !(indented && painted.left >= painted.right) && !pictured && !context.clips.some(clip => otherState(clip, rect));
    });
    // A list hides the separator at the start of each line on purpose, when the separator is completely outside.
    const marks = (generated ?? []).length > 0 && generatedTextStyles(el).every(({ text }) => /^[\s|\/·•,;:‐-―›»→>]+$/.test(text)) ? new Set(generated) : null;
    // Nested containers can cut the same text. Report it once, with the container that cuts the most.
    const cuts = new Map<string, number>();
    let tightest: { element: Element; amount: number } | undefined;
    for (const clip of context.clips) {
      if (growing.has(clip.element) || !inReportScope(el) && !inReportScope(clip.element)) continue;
      for (const rect of shown) if (!marks?.has(rect as DOMRect) || rect.right > clip.bounds.left + .5 && rect.left < clip.bounds.right - .5) for (const [edge, distance] of outside(clip.bounds, rect, clip.x && !scrollsWithin(context.ancestors, clip, 'X') && !drawnScrollbar(clip, 'X', context.clips) && !draggable(el, clip, 'X'), clip.y && !scrollsWithin(context.ancestors, clip, 'Y') && !drawnScrollbar(clip, 'Y', context.clips) && !draggable(el, clip, 'Y'))) {
        cuts.set(edge, Math.max(cuts.get(edge) ?? 0, -distance));
        if (!tightest || -distance > tightest.amount) tightest = { element: clip.element, amount: -distance };
      }
    }
    // A container that cuts an element also cuts the text inside that element. Report it once, on the outer element.
    // Inline content continues the line of the outer element, so the container can cut more of it.
    const inline = styleOf(el).display.startsWith('inline');
    const sameCut = !!tightest && context.ancestors.some(ancestor => {
      const outer = ancestor !== el && reportedCuts.get(ancestor);
      return !!outer && outer.container === tightest!.element && [...cuts].every(([edge, amount]) => outer.cuts.has(edge) && (inline || amount <= outer.cuts.get(edge)! + 1));
    });
    if (tightest && !sameCut && !waitingSkipLink(el) && !context.clips.some(clip => waitsOutside(el, clip) || rolledOut(el, clip) || closedSection(clip) || opensOnHover(shown, clip) || repeatsTitle(el, clip) || growsOnFocus(clip) || wheelRow(el, clip)) && !(cuts.size === 1 && cuts.has('bottom') && fadesOut(el))) {
      const before = findings.length;
      add('content-clipping', el, [...cuts].map(([edge, amount]) => `${edge} text clipping ${Number(amount.toFixed(2))}px`).join(', '), 'text lines inside the clipping area', 'Allow text to wrap, increase the container size, or provide a local scroll region. Use a reasoned exception for intentional truncation.', tightest.element);
      if (findings.length > before) {
        reportedCuts.set(el, { container: tightest.element, cuts });
        const { element: container } = tightest;
        if (context.ancestors.some(node => node !== container && composedContains(container, node) && node instanceof HTMLElement && ['transform', 'translate', 'left', 'top', 'marginLeft', 'marginTop'].some(name => node.style[name as 'left']))) slid.push({ finding: findings[findings.length - 1], el, container, ...placeIn(el, container) });
      }
    }
  }
  const checked = new Set(elements);
  for (const { selector, otherSelector, pixels } of textOverlaps) {
    const el = resolveSelector(selector), other = resolveSelector(otherSelector);
    if (el && other && (checked.has(el) || checked.has(other)))
      add('text-overlap', checked.has(el) ? el : other, `text painted on other text in ${pixels} pixels`, 'text that does not touch other text', 'Move the elements apart, let the text wrap, or give the top element an opaque background.', checked.has(el) ? other : el);
  }
  const root = document.documentElement;
  const background = getComputedStyle(root).backgroundColor;
  if (clearColor(background))
    add('root-background', root, background, 'an explicit root background color', 'Set the page background on html. Use the active theme color.');
  // When html has its own overflow, the body is a separate box. A body that hides its overflow does not make the page wider. It is an error only when it cuts visible text or a control.
  const cutsOverflow = !!document.body && getComputedStyle(root).overflowX !== 'visible' && /^(?:hidden|clip)$/.test(getComputedStyle(document.body).overflowX) &&
    !elements.some(el => (textRects(el).length > 0 || el.matches('a[href], button, input, select, textarea, img')) && el.getBoundingClientRect().right > root.clientWidth + 8 && visible(el));
  const overflow = Math.max(root.scrollWidth, cutsOverflow ? 0 : document.body?.scrollWidth ?? 0) - root.clientWidth;
  // An element finding that explains the full overflow already names the cause.
  if (overflow > reportedOverflow + 1) add('horizontal-overflow', root, `${overflow}px of overflow`, 'no page-level horizontal overflow', 'Fix the element that is wider than the page. Use a local scroll region for wide content.');
  // A page can name only fonts of the computer as a stand-in for its own font. Such a font has no file, and no computer has all of them.
  // Another font then shows the letters. No other font shows the characters of an icon font.
  const plainFamily = (family: string) => family.replace(/^["']|["']$/g, '');
  const localFamilies = new Map<string, boolean>();
  const readFonts = (rules: CSSRuleList): void => {
    for (const rule of rules) {
      if (rule instanceof CSSFontFaceRule) {
        const family = plainFamily(rule.style.getPropertyValue('font-family')), source = rule.style.getPropertyValue('src');
        localFamilies.set(family, localFamilies.get(family) !== false && /\blocal\(/.test(source) && !/\burl\(/.test(source));
      } else if (rule instanceof CSSImportRule) { try { if (rule.styleSheet) readFonts(rule.styleSheet.cssRules); } catch { /* The page cannot read this style sheet. */ } }
      else if ('cssRules' in rule) readFonts(rule.cssRules as CSSRuleList);
    }
  };
  const failedFonts = new Set([...document.fonts].filter(font => font.status === 'error').map(font => font.family));
  if (failedFonts.size) for (const sheet of [...document.styleSheets, ...document.adoptedStyleSheets]) try { readFonts(sheet.cssRules); } catch { /* The page cannot read this style sheet. */ }
  // A family can have a file for each weight and language. Report the family once.
  for (const family of failedFonts) {
    const name = plainFamily(family), iconText = /[\uE000-\uF8FF]/;
    const uses = (style: CSSStyleDeclaration) => style.fontFamily.split(',').some(item => plainFamily(item.trim()) === name);
    if (localFamilies.get(name) && !allElements.some(el => iconText.test(ownText(el)) && uses(getComputedStyle(el)) || generatedTextStyles(el).some(({ text, style }) => iconText.test(text) && uses(style)))) continue;
    add('font-loading', root, `failed font ${family}`, 'all requested font files to load', 'Fix the font URL or font file.');
  }
  // The browser gives a failed image with an empty alt an empty box and shows no icon. A block or a flex item keeps the size from its CSS. A tracking image is only 1px.
  const lostPicture = (el: Element) => {
    if (!(el instanceof HTMLImageElement) || el.alt || visible(el) || !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false;
    // A link that contains only the image also has an empty box.
    let holder = parent(el);
    while (holder && !visible(holder) && styleOf(holder).overflow === 'visible' && !holder.textContent?.trim()) holder = parent(holder);
    const sizes = el.computedStyleMap();
    // An image file of the site itself is a part of the page, also when nothing gives it a size.
    const own = URL.canParse(el.currentSrc) && new URL(el.currentSrc).origin === location.origin && /\.(?:avif|jpe?g|png|svg|webp)$/i.test(new URL(el.currentSrc).pathname) && !['width', 'height'].some(side => { const size = sizes.get(side); return size instanceof CSSUnitValue && size.value <= 2; });
    return !!holder && visible(holder) && (own || ['width', 'height'].some(side => { const size = sizes.get(side); return size instanceof CSSUnitValue && (size.unit === 'px' ? size.value >= 12 : size.unit === 'percent' && size.value > 0); }));
  };
  for (let look = 0; look < 2 && slid.length; look++) {
    await new Promise(resolve => setTimeout(resolve, 80));
    for (const { finding, el, container, x, y } of slid) {
      const now = placeIn(el, container), at = findings.indexOf(finding);
      if (at >= 0 && (!el.isConnected || Math.abs(now.x - x) > .5 || Math.abs(now.y - y) > .5)) findings.splice(at, 1);
    }
  }
  // An image without a source, or a lazy image that has not started, is not a failed image.
  const failedImages = await Promise.all([...elements.filter(el => el instanceof HTMLImageElement && Math.max(el.offsetWidth, el.offsetHeight) > 2), ...allElements.filter(lostPicture)].filter((el): el is HTMLImageElement => el instanceof HTMLImageElement && el.complete && !el.naturalWidth && !!el.currentSrc && !visuallyHidden(el))
    .map(async el => { try { await el.decode(); return null; } catch { return el; } }));
  for (const el of failedImages) {
    // The app can replace a failed source while the browser decodes it.
    if (!el?.isConnected || !el.complete || el.naturalWidth) continue;
    const source = el.currentSrc.length > 200 ? `${el.currentSrc.slice(0, 200)}…` : el.currentSrc;
    add('image-loading', el, `failed image ${source}`, 'visible images to load', 'Fix the image URL or image file, or show a fallback when the image is not available.');
  }
  // SVG files keep their proportions in any box. An unknown format is not checked.
  const raster = (source: string) => {
    const type = (performance.getEntriesByName(source)[0] as (PerformanceEntry & { contentType?: string }) | undefined)?.contentType || /^data:([^;,]+)/.exec(source)?.[1];
    return type ? type.startsWith('image/') && !type.includes('svg') : !/svg/i.test(source) && /\b(?:avif|gif|jpe?g|png|webp)\b/i.test(source);
  };
  // A positioned image, or a positioned wrapper that holds only the image, usually paints a background.
  const backdrop = (el: Element) => {
    for (let node: Element | null = el; node; node = parent(node)) {
      if (['absolute', 'fixed'].includes(styleOf(node).position)) return true;
      const wrapper = parent(node);
      if (!wrapper || renderedChildNodes(wrapper).some(child => child !== node && (child instanceof Element ? visible(child) : child.nodeType === Node.TEXT_NODE && !!child.textContent?.trim()))) return false;
    }
    return false;
  };
  for (const el of elements) {
    if (!(el instanceof HTMLImageElement) || !el.complete || el.naturalWidth < 8 || el.naturalHeight < 8) continue;
    const style = styleOf(el);
    // Empty alternate text and aria-hidden mark decoration, such as a gradient that can stretch.
    if (style.objectFit !== 'fill' || el.getAttribute('alt') === '' ||
        closest(el, '[aria-hidden="true"]') || el.matches('[role="presentation"], [role="none"]') || visuallyHidden(el) || !raster(el.currentSrc) || backdrop(el)) continue;
    const width = el.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    const height = el.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
    if (width < 16 || height < 16) continue;
    const stretch = width / height / (el.naturalWidth / el.naturalHeight);
    if (Math.max(stretch, 1 / stretch) > 1.1)
      add('image-distortion', el, `${Math.round(width)}x${Math.round(height)}px box for a ${el.naturalWidth}x${el.naturalHeight} image`, 'image proportions within 10% of the source', 'Set one dimension to auto, or use object-fit: cover or contain.');
  }
  // A single character can be meaningful text, such as a counter or initial.
  contrast.configure({ checks: [{ id: 'color-contrast', options: {
    ignoreUnicode: true, ignoreLength: true, ignorePseudo: false,
    boldValue: 700, boldTextPt: 14, largeTextPt: 18,
    contrastRatio: { normal: { expected: 4.5 }, large: { expected: 3 } },
    pseudoSizeThreshold: 0.25, shadowOutlineEmMax: 0.2, textStrokeEmMin: 0.03,
  } }] });
  // The browser applies the overflow of the root, or of the body, to the window. The box itself can have no height, such as with a fixed body.
  // axe then takes all text for clipped text and skips it. Give axe the area of the page as the place of this box.
  const clipping = styleOf(root).overflowX !== 'visible' || styleOf(root).overflowY !== 'visible' ? root : document.body;
  // One box around all boxes.
  const union = (boxes: DOMRect[]) => {
    const left = Math.min(...boxes.map(box => box.left)), top = Math.min(...boxes.map(box => box.top));
    return new DOMRect(left, top, Math.max(...boxes.map(box => box.right)) - left, Math.max(...boxes.map(box => box.bottom)) - top);
  };
  // The boxes that are partly transparent when the engine reads the colors.
  const faint = new Map<Element, number>();
  // The browser paints an unset page in the dark color scheme almost black. The engine takes it for white. A style sheet that sets the same color on the root changes nothing on the screen.
  const canvasSheet = new CSSStyleSheet();
  canvasSheet.replaceSync('html { background-color: Canvas !important; transition: none !important; }');
  const withCanvasSheet = (action: () => void) => {
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, canvasSheet];
    try { action(); } finally { document.adoptedStyleSheets = document.adoptedStyleSheets.filter(sheet => sheet !== canvasSheet); }
  };
  // A frame can show the page behind it.
  const unset = window.parent === window && [root, document.body].every(el => { const style = el && getComputedStyle(el); return !style || style.backgroundImage === 'none' && clearColor(style.backgroundColor); });
  let canvas = 'rgb(255, 255, 255)';
  if (unset) withCanvasSheet(() => { canvas = getComputedStyle(root).backgroundColor; });
  const darkCanvas = canvas !== 'rgb(255, 255, 255)';
  const measure = async (context: Parameters<typeof contrast.run>[0], extended = new Map<Element, DOMRect>()) => {
    for (const el of elements) { const opacity = parseFloat(getComputedStyle(el).opacity); if (opacity < 1) faint.set(el, opacity); else faint.delete(el); }
    const places = new Map(extended);
    if (styleOf(clipping).overflowX !== 'visible' || styleOf(clipping).overflowY !== 'visible')
      places.set(clipping, union([extended.get(clipping) ?? clipping.getBoundingClientRect(), new DOMRect(-scrollX, -scrollY, Math.max(root.scrollWidth, innerWidth + scrollX), Math.max(root.scrollHeight, innerHeight + scrollY))]));
    // axe takes a word that is narrower than its separate letters for the name of an icon, and skips it. Then it skips all text with the same font.
    // Letters that join, such as in Arabic, have the same effect. The name of an icon has only ASCII letters. axe does not do this test on text with a private-use character.
    const text = Object.getOwnPropertyDescriptor(Node.prototype, 'nodeValue')!;
    const words = elements.flatMap(el => [...el.childNodes]).filter(node => node instanceof Text && /[^\P{L}\x00-\x7F]/u.test(node.data));
    for (const node of words) Object.defineProperty(node, 'nodeValue', { configurable: true, get() { return `${text.get!.call(this)}\uE000`; }, set(value: string | null) { text.set!.call(this, value); } });
    for (const [box, place] of places) Object.defineProperties(box, { getBoundingClientRect: { configurable: true, value: () => place }, getClientRects: { configurable: true, value: () => [place] } });
    // axe stops the check of all text when it cannot calculate the color of one text, such as text on a map that uses the blend mode plus-lighter.
    const check = contrast._audit.checks['color-contrast'], { evaluate } = check;
    check.evaluate = function (...values) {
      try { return evaluate.apply(this, values); }
      catch { this.data({ messageKey: 'engineError' }); return undefined; }
    };
    if (darkCanvas) document.adoptedStyleSheets = [...document.adoptedStyleSheets, canvasSheet];
    try {
      return await contrast.run(context, {
        runOnly: ['color-contrast'], iframes: false, elementRef: true,
        resultTypes: ['violations', 'incomplete'],
      });
    } finally {
      check.evaluate = evaluate;
      if (darkCanvas) document.adoptedStyleSheets = document.adoptedStyleSheets.filter(sheet => sheet !== canvasSheet);
      for (const node of words) Reflect.deleteProperty(node, 'nodeValue');
      for (const box of places.keys()) for (const name of ['getBoundingClientRect', 'getClientRects']) Reflect.deleteProperty(box, name);
    }
  };
  const contrastResult = await measure(document);
  // A card with hidden overflow can contain a panel that scrolls. axe skips the text that is outside the card, but a user can scroll this text into the card.
  // Measure this text with the card as large as the content of the panel.
  const cards = new Map<Element, DOMRect>(), beyond = new Set<Element>(), words = document.createRange(), outerBoxes = new Map<Element, DOMRect>();
  for (const el of elements) {
    if (!(el instanceof HTMLElement)) continue;
    // The box of a table cell can start in the card when its text does not.
    const lines = [...el.childNodes].filter(node => node instanceof Text && node.data.trim()).flatMap(node => { words.selectNodeContents(node); return [...words.getClientRects()]; }).filter(line => line.width >= 1 && line.height >= 1);
    if (!lines.length) continue;
    const box = union(lines), outer: { card: Element; panels: Element[] }[] = [];
    let across: Element | null = null, down: Element | null = null;
    for (const node of contextFor(el).ancestors) {
      const { overflowX, overflowY } = styleOf(node), place = outerBoxes.get(node) ?? node.getBoundingClientRect();
      outerBoxes.set(node, place);
      if (scrolls(node, 'X') && node.scrollWidth > node.clientWidth + 1) across = node;
      if (scrolls(node, 'Y') && node.scrollHeight > node.clientHeight + 1) down = node;
      const besides = overflowX !== 'visible' && (box.left >= place.right || box.right <= place.left), below = overflowY !== 'visible' && (box.top >= place.bottom || box.bottom <= place.top);
      // No panel can scroll this text into view.
      if (besides && !across || below && !down) { outer.length = 0; break; }
      if ((besides || below) && node !== across && node !== down) outer.push({ card: node, panels: [across, down].filter(panel => panel !== null) });
    }
    for (const { card, panels } of outer) {
      const place = cards.get(card) ?? card.getBoundingClientRect(), areas = panels.map(panel => {
        const view = panel.getBoundingClientRect();
        return new DOMRect(view.left - panel.scrollLeft, view.top - panel.scrollTop, panel.scrollWidth, panel.scrollHeight);
      });
      cards.set(card, union([place, ...areas]));
      beyond.add(el);
    }
  }
  if (beyond.size) {
    const reported = new Set([...contrastResult.violations, ...contrastResult.incomplete].flatMap(result => result.nodes.map(node => node.element)));
    const more = await measure({ include: [...beyond] }, cards);
    for (const result of [...more.violations, ...more.incomplete]) result.nodes = result.nodes.filter(node => beyond.has(node.element) && !reported.has(node.element));
    contrastResult.violations.push(...more.violations); contrastResult.incomplete.push(...more.incomplete);
  }
  // Text that is not readable at its faintest moment has no fixed color.
  const unsteady = new Set(contrastResult.violations.flatMap(result => result.nodes.map(node => node.element)).filter(el => fades.some(target => composedContains(target, el))));
  // The page can replace elements while the engine runs. Measure the new elements, because their colors can be different.
  for (let attempt = 0, checked = elements; attempt < 4; attempt++) {
    const failed = contrastResult.violations.flatMap(result => result.nodes.map(node => node.element)).filter(el => el.isConnected && !unsteady.has(el)), before = new Map(faint);
    const fades = await settleOpacity(failed);
    for (const [el, moving] of fades) if (moving) unsteady.add(el);
    // A fade in or out can also end after the engine reads the colors and before this wait starts.
    for (const el of failed) if (!fades.has(el) && [...before].some(([box, opacity]) => box.isConnected && composedContains(box, el) && Math.abs(parseFloat(getComputedStyle(box).opacity) - opacity) > .004)) fades.set(el, false);
    if (attempt === 3) { for (const el of fades.keys()) unsteady.add(el); break; }
    // The page can replace a text that fades. The result of the removed element then shows a moment of the fade.
    const gone = [...contrastResult.violations, ...contrastResult.incomplete].flatMap(result => result.nodes.map(node => node.element)).filter(el => !el.isConnected);
    const include = [...new Set([...[...checked.filter(el => !el.isConnected), ...gone].map(current), ...fades.keys()])].filter(el => el !== null).filter(el => el.isConnected && !unsteady.has(el)); // The page can remove an element while it fades.
    if (!include.length) break;
    setPlaces([...include.map(parent).filter(el => el !== null), ...include.flatMap(el => [el, ...descendants(el)])]);
    const again = await measure({ include });
    for (const result of [...contrastResult.violations, ...contrastResult.incomplete]) result.nodes = result.nodes.filter(node => node.element.isConnected && !include.some(el => composedContains(el, node.element)));
    contrastResult.violations.push(...again.violations); contrastResult.incomplete.push(...again.incomplete);
    checked = include;
  }
  // Text that also fails at its strongest moment is never readable. Report the contrast of that moment.
  const pulsing = [...unsteady].filter(el => el.isConnected && fades.some(target => composedContains(target, el)));
  if (strongest && pulsing.length) {
    strongest(true);
    try {
      const best = await measure({ include: pulsing }), failing = new Set(best.violations.flatMap(result => result.nodes.map(node => node.element)).filter(el => pulsing.includes(el)));
      for (const el of failing) unsteady.delete(el);
      for (const result of contrastResult.violations) result.nodes = result.nodes.filter(node => !failing.has(node.element));
      for (const result of best.violations) result.nodes = result.nodes.filter(node => failing.has(node.element));
      contrastResult.violations.push(...best.violations);
    } finally { strongest(false); }
  }
  // The remaining checks use the elements that are still present.
  const known = new Set(elements);
  const present = [...new Set(elements.map(current))].filter(el => el !== null).filter(el => known.has(el) || visible(el));
  const inScope = new Set(present);
  // WCAG large text uses the rendered size. axe uses the computed size before CSS zoom.
  const requiredContrast = (el: Element, style: CSSStyleDeclaration) => {
    const size = parseFloat(style.fontSize) * ((el as Element & { currentCSSZoom?: number }).currentCSSZoom ?? 1);
    return size >= 24 || (parseFloat(style.fontWeight) >= 700 && size >= 56 / 3) ? 3 : 4.5;
  };
  // A script can fade text while the check calculates its color. Keep these results until the fade ends.
  const fadedText: { el: Element; data: ContrastData; reason?: string; pseudo?: string; opacity: number }[] = [];
  const reportContrast = (el: Element, status: 'failed' | 'unresolved', data: ContrastData, reason?: string, pseudo?: string, steady = false) => {
    const opacity = status === 'failed' && !steady ? opacityOf(el) : 1;
    if (opacity < 1) { fadedText.push({ el, data, reason, pseudo, opacity }); return; }
    if (!pseudo && (fadesOut(el) || fadesOut(el, true))) return;
    if (status === 'unresolved' && contextFor(el).clips.some(clip => rolledOut(el, clip))) return;
    const required = parseFloat(data.expectedContrastRatio ?? '');
    const paint = getComputedStyle(el, pseudo);
    const textColor = data.textColor ?? (el instanceof SVGElement ? paint.fill : paint.webkitTextFillColor || paint.color);
    const actual = status === 'failed' ? `${data.contrastRatio}:1 text contrast (foreground ${data.fgColor}, background ${data.bgColor})` : `contrast could not be measured: ${reason ?? 'background or text needs review'}`;
    add('text-contrast', el, actual, Number.isFinite(required) ? `text contrast of at least ${required}:1` : 'a measurable WCAG AA text contrast ratio',
      status === 'failed' ? 'Increase the contrast between the text and its background. Check text color, opacity, and background layers.' : 'Use a measurable background or review the text and background. Record a scoped exception with a reason after review.',
      null, { status, textColor, ...(pseudo ? { selector: `${selector(el)}${pseudo}` } : {}), ...(Number.isFinite(required) ? { requiredContrastRatio: required } : {}), ...(status === 'failed' ? { contrastRatio: data.contrastRatio, foreground: data.fgColor, background: data.bgColor } : {}) });
  };
  // Filters such as blur(0) only create a containing block and keep every pixel.
  // axe finds the background at the screen position of the text. Text that is scrolled out of a local scroll region has no such position.
  // Its background is the layers of its ancestors, when no other box overlaps the text and no effect changes the paint.
  const meets = (a: Bounds, b: Bounds) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
  const paintsBackground = (style: CSSStyleDeclaration) => style.backgroundImage !== 'none' || !clearColor(style.backgroundColor);
  const paintedPseudos = (node: Element) => ['::before', '::after'].filter(pseudo => {
    const style = getComputedStyle(node, pseudo);
    return !['none', 'normal'].includes(style.content) && style.display !== 'none' && style.visibility === 'visible' && parseFloat(style.opacity) > 0 && paintsBackground(style);
  });
  const generatedPaints = (node: Element) => paintedPseudos(node).length > 0;
  // A small image can sit beside the text, such as the arrow of a select.
  const imageBeside = (node: Element, style: CSSStyleDeclaration, rects: Bounds[]) => {
    // An inline svg without a background size keeps its own width.
    // A list of images can end with empty ones. The values of the first image are then the first in each list.
    const first = (value: string) => value.split(', ')[0];
    const own = style.backgroundSize === 'auto' ? style.backgroundImage.match(/^url\("data:image\/svg\+xml[^>]*?\swidth=\\?['"]([\d.]+)(?:px)?\\?['"]/)?.[1] : undefined;
    const width = parseFloat(own ?? style.backgroundSize), images = own ? '' : style.backgroundImage.replace(/(?:, none)+$/, '');
    if (/,(?![^(]*\))/.test(images) || first(style.backgroundRepeat) !== 'no-repeat' || !own && !/^[\d.]+px\b/.test(style.backgroundSize) || first(style.backgroundOrigin) !== 'padding-box') return false;
    // A fixed image keeps its place in the window. In a box that moves with a transform, it does not.
    const fixed = first(style.backgroundAttachment) === 'fixed';
    for (let box: Element | null = node; fixed && box; box = parent(box)) if (['transform', 'translate', 'rotate', 'scale', 'filter', 'perspective'].some(name => styleOf(box!).getPropertyValue(name) !== 'none')) return false;
    if (!fixed && first(style.backgroundAttachment) !== 'scroll') return false;
    const area = fixed ? viewport : clientBounds(node), free = area.right - area.left - width, position = first(style.backgroundPositionX);
    const end = position.match(/^(?:right |calc\(100% - )([\d.]+)px\)?$/), share = position.match(/^([\d.]+)%$/), start = position.match(/^([\d.]+)px$/);
    if (!end && !share && !start) return false;
    const left = area.left + (end ? free - Number(end[1]) : share ? free * Number(share[1]) / 100 : Number(start![1]));
    return rects.every(rect => rect.right <= left || rect.left >= left + width);
  };
  // Tables can draw their borders as images of one or two pixels. These lines are not the background of text.
  const onlyLines = (style: CSSStyleDeclaration) => style.backgroundImage !== 'none' && style.backgroundRepeat.split(', ').every(value => value === 'no-repeat') &&
    style.backgroundSize.split(', ').every(size => size.split(' ').some(length => /^[\d.]+px$/.test(length) && parseFloat(length) <= 2));
  const layeredBackground = (el: Element, rects: Bounds[]) => { const colors = layeredBackgrounds(el, rects); return colors?.length === 1 ? colors[0] : null; };
  // A generated box with one color can be behind the text of its element, such as the stroke of a highlighter.
  const strokeBehind = (el: Element, style: CSSStyleDeclaration) => {
    const own = styleOf(el);
    return /^["']{2}$/.test(style.content) && parseFloat(style.zIndex) < 0 && style.position !== 'static' && own.position !== 'static' && own.zIndex !== 'auto' &&
      style.backgroundImage === 'none' && style.mixBlendMode === 'normal' && style.filter === 'none' && style.backdropFilter === 'none';
  };
  // A scroll region can fade its two ends. A user can scroll the text to the middle, where no mask changes it.
  const fadedEnds = (node: Element, style: CSSStyleDeclaration) => (scrolls(node, 'X') || scrolls(node, 'Y')) && /^linear-gradient\((?!.*gradient\()/.test(style.maskImage) &&
    (style.maskImage.match(/rgb\(/g) ?? []).length > 1;
  // Text that leaves a box can have the color of the box and the color behind it.
  const layeredBackgrounds = (el: Element, rects: Bounds[]) => {
    const color = contrast.commons.color;
    const layers: { color: Color; partial: boolean }[] = [];
    for (let node: Element | null = el; node; node = parent(node)) {
      const nodeStyle = styleOf(node);
      // The background of a table does not reach its caption.
      if (nodeStyle.display === 'contents' || node instanceof HTMLTableElement && node.caption?.contains(el)) continue;
      if (parseFloat(nodeStyle.opacity) !== 1 || !identityFilter(nodeStyle.filter) || nodeStyle.mixBlendMode !== 'normal' || nodeStyle.maskImage !== 'none' && !fadedEnds(node, nodeStyle) || nodeStyle.clipPath !== 'none') return null;
      const generated = paintedPseudos(node).map(pseudo => getComputedStyle(node!, pseudo)).filter(style => { const place = generatedBox(node!, style); return !(onlyLines(style) && clearColor(style.backgroundColor)) && (!place || rects.some(rect => meets(place, rect))); });
      if (!generated.every(style => strokeBehind(node!, style))) return null;
      // A part of the text, or all of it, can be on the stroke.
      for (const style of generated) { const stroke = new color.Color().parseString(style.backgroundColor); stroke.alpha *= parseFloat(style.opacity); layers.push({ color: stroke, partial: true }); }
      // After scrolling, the text can be anywhere in the visible part of the scroll region. It keeps its place on an axis that does not scroll.
      if (scrolls(node, 'X') || scrolls(node, 'Y')) {
        const area = clientBounds(node), sideways = scrolls(node, 'X') && node.scrollWidth > node.clientWidth, upright = scrolls(node, 'Y') && node.scrollHeight > node.clientHeight;
        rects = rects.map(rect => ({
          left: sideways ? area.left : Math.max(rect.left, area.left), right: sideways ? area.right : Math.min(rect.right, area.right),
          top: upright ? area.top : Math.max(rect.top, area.top), bottom: upright ? area.bottom : Math.min(rect.bottom, area.bottom),
        })).filter(rect => rect.left < rect.right && rect.top < rect.bottom);
        if (!rects.length) return null;
      } else {
        // Only the part that the box shows needs a background.
        const clip = contextFor(el).clips.find(item => item.element === node);
        if (clip) rects = rects.map(rect => ({
          left: clip.x ? Math.max(rect.left, clip.bounds.left) : rect.left, right: clip.x ? Math.min(rect.right, clip.bounds.right) : rect.right,
          top: clip.y ? Math.max(rect.top, clip.bounds.top) : rect.top, bottom: clip.y ? Math.min(rect.bottom, clip.bounds.bottom) : rect.bottom,
        })).filter(rect => rect.left < rect.right && rect.top < rect.bottom);
        if (!rects.length) return null;
      }
      // The body background covers the page when the root element has none.
      const root = node === document.documentElement || node === document.body && !paintsBackground(styleOf(document.documentElement));
      if (!root && !rects.some(rect => meets(boxOf(node!), rect))) continue;
      if (nodeStyle.backgroundImage !== 'none' && !onlyLines(nodeStyle) && !imageBeside(node, nodeStyle, rects)) return null;
      const layer = new color.Color().parseString(nodeStyle.backgroundColor);
      if (!layer.alpha) continue;
      const partial = !root && rects.some(rect => outside(boxOf(node!), rect, true, true).length > 0);
      layers.push({ color: layer, partial });
      if (layer.alpha === 1 && !partial) break;
    }
    // The browser paints an unset page white, or almost black in the dark color scheme.
    const bottom = layers.at(-1);
    if (bottom?.color.alpha !== 1 || bottom.partial) {
      if (!darkCanvas && styleOf(document.documentElement).colorScheme.includes('dark')) return null;
      layers.push({ color: new color.Color().parseString(canvas), partial: false });
    }
    let colors = [layers.pop()!.color];
    for (const { color: above, partial } of layers.reverse()) {
      const next = colors.map(below => color.flattenColors(above, below));
      colors = [...new Map((partial ? [...colors, ...next] : next).map(item => [item.toHexString(), item])).values()];
      if (colors.length > 4) return null;
    }
    return colors;
  };
  // The background behind one part of an element, when no other box paints there.
  const boxBackground = (el: Element, bounds: Bounds, inside = false) =>
    someNear(paintedNear([bounds]), node => meets(boxOf(node), bounds) && !node.contains(el) && (inside || !el.contains(node))) ? null : layeredBackground(el, [bounds]);
  // A faded element can be on a box beside it, such as a card below the link in its corner.
  const besideBackground = (behind: Element, bounds: Bounds, faded: Element) => {
    const near = [...paintedNear([bounds])].filter(node => meets(boxOf(node), bounds) && !node.contains(behind) && !faded.contains(node));
    if (!near.length) return layeredBackground(behind, [bounds]);
    const [card] = near;
    if (near.length > 1 || !behind.contains(card) || outside(boxOf(card), bounds, true, true).length || !(card.compareDocumentPosition(faded) & Node.DOCUMENT_POSITION_FOLLOWING)) return null;
    for (let node: Element | null = card; node && node !== behind; node = parent(node)) if (styleOf(node).zIndex !== 'auto') return null;
    return layeredBackground(card, [bounds]);
  };
  // The place of a positioned label, such as the language name in the corner of a code block.
  const generatedBox = (el: Element, style: CSSStyleDeclaration): Bounds | null => {
    const { a, b, c, d } = transformFor(el);
    if (style.position !== 'absolute' || styleOf(el).position === 'static' || parseFloat(style.zIndex) < 0 || a <= 0 || b || c || d <= 0 ||
        ![style.transform, style.translate, style.rotate, style.scale].every(value => value === 'none')) return null;
    const box = clientBounds(el), sum = (...names: string[]) => names.reduce((total, name) => total + parseFloat(style.getPropertyValue(name)), 0);
    const left = box.left + a * sum('left', 'margin-left', 'border-left-width', 'padding-left'), top = box.top + d * sum('top', 'margin-top', 'border-top-width', 'padding-top');
    const place = { left, top, right: left + a * sum('width'), bottom: top + d * sum('height') };
    return Object.values(place).every(Number.isFinite) && place.right > place.left ? place : null;
  };
  // The two generated boxes of an element can be a label and the solid bar behind it.
  const pairBackground = (el: Element, pseudo: string, style: CSSStyleDeclaration, place: Bounds) => {
    const bar = paintedPseudos(el).find(other => other !== pseudo);
    if (!bar || someNear(paintedNear([place]), node => meets(boxOf(node), place) && !node.contains(el))) return null;
    const barStyle = getComputedStyle(el, bar), box = generatedBox(el, barStyle), order = (value: CSSStyleDeclaration) => parseFloat(value.zIndex) || 0;
    const behind = order(style) > order(barStyle) || order(style) === order(barStyle) && pseudo === '::after';
    return behind && box && !outside(box, place, true, true).length && /^rgb\(/.test(barStyle.backgroundColor) && barStyle.backgroundImage === 'none' && barStyle.opacity === '1'
      ? new contrast.commons.color.Color().parseString(barStyle.backgroundColor) : null;
  };
  const paints = (node: Element) => node.matches('img, video, canvas, iframe, object, embed, svg') || paintsBackground(styleOf(node)) || generatedPaints(node);
  // The browser paints a box on a negative layer before the boxes beside it.
  const lowerLayer = (node: Element, el: Element) => {
    const layer = (from: Element, until: Element) => {
      let behind = false;
      for (let item: Element | null = from; item && !item.contains(until); item = parent(item)) {
        const style = styleOf(item);
        if (style.position !== 'static' && style.zIndex !== 'auto') behind = parseFloat(style.zIndex) < 0;
        else if (style.transform !== 'none' || style.opacity !== '1' || style.filter !== 'none') behind = false;
      }
      return behind;
    };
    return layer(node, el) && !layer(el, node);
  };
  // A box on a negative layer, such as a glow, paints behind each card in the page. It cannot change the background of text on an opaque card.
  const behindCard = (node: Element, el: Element, rects: Bounds[]) => {
    if (!lowerLayer(node, el)) return false;
    for (let card = parent(el); card && !card.contains(node); card = parent(card)) {
      const style = styleOf(card);
      if (/^rgb\(/.test(style.backgroundColor) && style.opacity === '1' && rects.every(rect => !outside(boxOf(card!), rect, true, true).length)) return true;
    }
    return false;
  };
  let painting: Element[] | undefined;
  const painted = () => painting ??= present.filter(paints);
  // Generated text has no box of its own. Its area is the lines of its element, or the space beside a list item.
  const generatedBackground = (el: Element, pseudo: string) => {
    let rects: Bounds[] = [...el.getClientRects()];
    if (!rects.length) return null;
    if (pseudo === '::marker') {
      const { left, right, top, bottom } = boxOf(el), size = parseFloat(styleOf(el).fontSize) * 3;
      const start = styleOf(el).direction === 'rtl' ? { left: Math.max(left, right - size), right: right + size } : { left: left - size, right: Math.min(right, left + size) };
      // The marker is in the space that the list keeps for it. It does not reach the box beside the list.
      const rtl = styleOf(el).direction === 'rtl';
      let space = parent(el);
      while (space && (rtl ? boxOf(space).right <= right : boxOf(space).left >= left)) space = parent(space);
      if (space && rtl) start.right = Math.min(start.right, boxOf(space).right);
      else if (space) start.left = Math.max(start.left, boxOf(space).left);
      rects = [{ ...start, top, bottom: Math.min(bottom, top + size) }];
    }
    if (someNear(paintedNear(rects), node => rects.some(rect => meets(boxOf(node), rect)) && !node.contains(el) && !el.contains(node) && !(node instanceof SVGElement && node.ownerSVGElement))) return null;
    return layeredBackground(el, rects);
  };
  const boxes = new Map<Element, DOMRect>();
  let openLayers: Element[] | undefined;
  const behindModal = (node: Element, el: Element) => modalLayer(node, el, openLayers ??= openModals());
  const boxOf = (el: Element) => { let box = boxes.get(el); if (!box) boxes.set(el, box = el.getBoundingClientRect()); return box; };
  // A long page has many elements. Compare a text only with the elements at the same height of the page.
  const rowIndex = (list: () => Element[]) => {
    const size = 128, rows = new Map<number, Element[]>();
    let ready = false;
    const span = (box: Bounds) => [Math.floor(box.top / size), Math.floor(box.bottom / size)];
    return (rects: Bounds[]): Set<Element> => {
      if (!ready) for (const el of list()) {
        const box = boxOf(el), [first, last] = span(box);
        if (box.bottom - box.top > 1 && box.right - box.left > 1) for (let row = first; row <= last; row++) { const found = rows.get(row); if (found) found.push(el); else rows.set(row, [el]); }
      }
      ready = true;
      const near = new Set<Element>();
      for (const rect of rects) for (let [row, last] = span(rect); row <= last; row++) for (const el of rows.get(row) ?? []) near.add(el);
      return near;
    };
  };
  const presentNear = rowIndex(() => present), paintedNear = rowIndex(() => painted());
  const someNear = (near: Set<Element>, test: (node: Element) => boolean) => { for (const node of near) if (test(node)) return true; return false; };
  // Gradient text has many colors. The result is certain when all colors of the gradient pass, or when all of them fail.
  const gradientText = (el: Element, required: number) => {
    const color = contrast.commons.color, style = styleOf(el), rects: Bounds[] = textRects(el), container = parent(el);
    const image = style.backgroundImage;
    if (!rects.length || !container || style.backgroundClip !== 'text' || !clearColor(style.webkitTextFillColor || style.color) || !clearColor(style.backgroundColor)) return null;
    if (!/^(?:-webkit-)?(?:linear|radial|conic)-gradient\((?:[^()]|\([^()]*\))*\)$/.test(image) || style.textShadow !== 'none' || parseFloat(style.webkitTextStrokeWidth) > 0 || parseFloat(style.opacity) !== 1 || !identityFilter(style.filter) || style.mixBlendMode !== 'normal') return null;
    const stops = (image.match(/(?:rgba?|color|oklch|oklab|lab|lch|hsla?|hwb)\([^()]*\)/g) ?? []).map(value => new color.Color().parseString(value));
    if (stops.length < 2 || stops.some(stop => stop.alpha !== 1)) return null;
    if (someNear(presentNear(rects), node => !node.contains(el) && !el.contains(node) && rects.some(rect => meets(boxOf(node), rect)) && paints(node))) return null;
    const background = layeredBackground(container, rects);
    if (!background) return null;
    const ratios = stops.map(stop => color.getContrast(background, stop)), light = background.getRelativeLuminance();
    const sides = new Set(stops.map(stop => stop.getRelativeLuminance() > light));
    // A gradient between a darker and a lighter color crosses the color of the background.
    if (ratios.some(ratio => !Number.isFinite(ratio)) || sides.size > 1 || new Set(ratios.map(ratio => ratio >= required)).size > 1) return null;
    const best = ratios.indexOf(Math.max(...ratios));
    return { ratio: ratios[best], foreground: stops[best].toHexString(), background: background.toHexString() };
  };
  // The text of a chosen option or a placeholder can be shorter than its field, and then it does not reach an arrow or another box at the end.
  const lineBounds = (el: HTMLElement, style: CSSStyleDeclaration, text: string): Bounds => {
    const bounds = clientBounds(el, 'content-box');
    glyphContext ??= document.createElement('canvas').getContext('2d');
    if (!glyphContext || style.direction !== 'ltr' || !['start', 'left'].includes(style.textAlign) || style.textTransform !== 'none' || style.letterSpacing !== 'normal') return bounds;
    glyphContext.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    return { ...bounds, right: Math.min(bounds.right, bounds.left + glyphContext.measureText(text).width * scaleFor(el).x + 2) };
  };
  const optionBounds = (el: HTMLSelectElement): Bounds => el.multiple || el.size > 1 ? clientBounds(el, 'content-box') : lineBounds(el, styleOf(el), el.selectedOptions[0]?.label ?? '');
  // A shadow only changes the background beside the glyphs. The result is certain when the text passes, or fails, on every mix of the background and the shadows.
  const shadowedText = (el: Element, required: number) => {
    const color = contrast.commons.color, style = styleOf(el), rects: Bounds[] = textRects(el);
    const shadows = style.textShadow === 'none' ? [] : style.textShadow.match(/(?:rgba?|color|oklch|oklab|lab|lch|hsla?|hwb)\([^()]*\)/g) ?? [];
    if (!rects.length || !shadows.length || shadows.length > 3 || parseFloat(style.webkitTextStrokeWidth) > 0 || style.backgroundClip.includes('text')) return null;
    if (someNear(presentNear(rects), node => !node.contains(el) && !el.contains(node) && rects.some(rect => meets(boxOf(node), rect)) && paints(node))) return null;
    const background = layeredBackground(el, rects);
    if (!background) return null;
    let mixes = [background];
    for (const shadow of shadows) mixes = [...mixes, ...mixes.map(mix => color.flattenColors(new color.Color().parseString(shadow), mix))];
    const text = new color.Color().parseString(style.webkitTextFillColor || style.color);
    if (text.alpha !== 1) return null;
    const ratios = mixes.map(mix => color.getContrast(mix, text)), sides = new Set(mixes.map(mix => mix.getRelativeLuminance() > text.getRelativeLuminance()));
    if (ratios.some(ratio => !Number.isFinite(ratio)) || sides.size > 1 || new Set(ratios.map(ratio => ratio >= required)).size > 1) return null;
    return { ratio: ratios[0], foreground: text.toHexString(), background: background.toHexString() };
  };
  const fixedBar = (el: Element) => { for (let node: Element | null = el; node; node = parent(node)) if (styleOf(node).position === 'fixed') return node; return null; };
  // axe compares fixed boxes only with other fixed boxes when the page scrolls. It then does not see a banner behind a clear header, or a fixed photo behind the text of the page.
  let fixedPaint: { node: Element; place: Bounds; below: Element | null }[] | undefined;
  let pageScrolls: boolean | undefined;
  // A layer below the page, such as a photo that moves slower than the text, comes behind the text when the page scrolls.
  const placeOf = (node: Element, el?: Element) => {
    let below: Element | null = null;
    for (let box: Element | null = node; box && !(el && box.contains(el)); box = parent(box)) if (styleOf(box).position !== 'static' && parseFloat(styleOf(box).zIndex) < 0) below = box;
    const { left, top, right, bottom, width, height } = boxOf(below ?? node);
    return { node, below, place: { left, right, width, height, ...below && styleOf(below).position === 'fixed' ? { top: -Infinity, bottom: Infinity } : { top, bottom } } };
  };
  // The stacking order of the outermost layer of a box that does not contain the other box. Text without a layer is at the bottom.
  const layerOf = (node: Element, other: Element) => {
    let layer = -.5;
    for (let box: Element | null = node; box && !box.contains(other); box = parent(box)) if (styleOf(box).position !== 'static') layer = parseFloat(styleOf(box).zIndex) || 0;
    return layer;
  };
  const apart = (el: Element, rects: Bounds[]) => {
    if (!rects.length) return false;
    pageScrolls ??= document.documentElement.scrollHeight > innerHeight + 1;
    const bar = fixedBar(el);
    const others = !pageScrolls ? [] : bar ? [...paintedNear(rects)].filter(node => rects.some(rect => meets(boxOf(node), rect)) && !fixedBar(node)).map(node => ({ node, place: boxOf(node) as Bounds, below: null }))
      : (fixedPaint ??= painted().filter(node => fixedBar(node)).map(node => placeOf(node))).filter(({ place }) => rects.some(rect => meets(place, rect)));
    // A solid box around the text hides what is behind it. Text in a panel that scrolls is visible only on this panel.
    let cover: Element | null | undefined;
    const solid = () => {
      if (cover !== undefined) return cover;
      cover = el;
      while (cover && !(/^rgb\(/.test(styleOf(cover).backgroundColor) && styleOf(cover).opacity === '1' && (rects.every(rect => !outside(boxOf(cover!), rect, true, true).length) || /^(?:auto|scroll|hidden|clip)$/.test(styleOf(cover).overflowY) && /^(?:auto|scroll|hidden|clip)$/.test(styleOf(cover).overflowX) && !/^(?:BODY|HTML)$/.test(cover.tagName)))) cover = parent(cover);
      return cover;
    };
    for (const { node } of others) {
      if (node.contains(el) || el.contains(node) || solid() && !solid()!.contains(node) || behindModal(node, el)) continue;
      const { place, below } = bar ? { place: boxOf(node) as Bounds, below: null } : placeOf(node, el);
      if (!rects.some(rect => meets(place, rect))) continue;
      // The page scrolls the text away from a fixed box above it.
      if (!bar && !below) {
        const order = layerOf(node, el) - layerOf(el, node);
        if (order > 0 || order === 0 && el.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING) continue;
      }
      return true;
    }
    // The engine also compares the content of a scroll region only with other content of this region. It then does not see the code behind a button above the region.
    return someNear(paintedNear(rects), node => {
      if (node.contains(el) || el.contains(node) || !rects.some(rect => meets(boxOf(node), rect))) return false;
      let region = parent(node);
      while (region && !region.contains(el) && !scrolls(region, 'X') && !scrolls(region, 'Y')) region = parent(region);
      if (!region || region.contains(el) || !rects.some(rect => meets(boxOf(region!), rect)) || solid() && !solid()!.contains(node) || behindModal(node, el)) return false;
      const order = layerOf(node, el) - layerOf(el, node);
      return order < 0 || order === 0 && !!(el.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_PRECEDING);
    });
  };
  // A box that the engine does not know has no result.
  const engineBackground = (el: Element, rects: Bounds[] = [boxOf(el)]) => {
    if (apart(el, rects)) return null;
    try { return contrast.commons.color.getBackgroundColor(el); } catch { return null; }
  };
  // The engine also reads the boxes behind the text. It stops when it finds none.
  const engineForeground = (el: Element, background: ReturnType<typeof engineBackground>) => {
    if (!background) return null;
    const { color } = contrast.commons;
    try { return color.getForegroundColor(el, false, background); } catch { /* Use the color of the text. */ }
    for (let node: Element | null = el; node; node = parent(node)) if (parseFloat(styleOf(node).opacity) !== 1) return null;
    return color.flattenColors(new color.Color().parseString(styleOf(el).webkitTextFillColor || styleOf(el).color), background);
  };
  // A multiplied text color is darker than its computed color on each background that is not white.
  const multipliedText = (el: Element) => {
    const color = contrast.commons.color, style = styleOf(el), rects: Bounds[] = textRects(el), container = parent(el);
    if (style.mixBlendMode !== 'multiply' || !container || !rects.length || paints(el) || parseFloat(style.opacity) !== 1 || !identityFilter(style.filter) || style.textShadow !== 'none' || parseFloat(style.webkitTextStrokeWidth) > 0) return null;
    if (someNear(paintedNear(rects), node => rects.some(rect => meets(boxOf(node), rect)) && !node.contains(el) && !el.contains(node))) return null;
    // A separate layer without a background keeps the text away from the page behind it.
    for (let node: Element | null = container; node && node !== document.documentElement; node = parent(node)) {
      const own = styleOf(node);
      if (/^rgb\(/.test(own.backgroundColor) && !rects.some(rect => outside(boxOf(node!), rect, true, true).length)) break;
      if (own.position !== 'static' && own.zIndex !== 'auto' || ['fixed', 'sticky'].includes(own.position) || own.transform !== 'none' || own.isolation !== 'auto' || own.willChange !== 'auto' || own.contain !== 'none' || own.perspective !== 'none' || own.containerType !== 'normal') return null;
    }
    const background = layeredBackground(container, rects), text = new color.Color().parseString(style.webkitTextFillColor || style.color);
    if (!background || text.alpha !== 1) return null;
    const channels = (item: Color) => (item.toHexString().match(/[\da-f]{2}/gi) ?? []).slice(0, 3).map(value => parseInt(value, 16));
    const behind = channels(background), mixed = new color.Color().parseString(`rgb(${channels(text).map((value, index) => Math.round(value * behind[index] / 255)).join(', ')})`);
    return { ratio: color.getContrast(background, mixed), foreground: mixed.toHexString(), background: background.toHexString() };
  };
  // A grayscale filter changes the text and the solid box around it in the same way.
  const grayText = (el: Element) => {
    const { color } = contrast.commons, style = styleOf(el), rects: Bounds[] = textRects(el);
    if (!rects.length || style.textShadow !== 'none' || parseFloat(style.webkitTextStrokeWidth) > 0 || style.backgroundClip.includes('text')) return null;
    const layers: Color[] = [];
    let amount = 0, solid = false;
    for (let node: Element | null = el; node; node = parent(node)) {
      const own = styleOf(node), gray = own.filter.match(/^grayscale\((\d*\.?\d+)\)$/);
      if (!gray && !identityFilter(own.filter) || own.mixBlendMode !== 'normal' || own.maskImage !== 'none') return null;
      if (!solid) {
        if (parseFloat(own.opacity) !== 1 || own.backgroundImage !== 'none' || generatedPaints(node)) return null;
        const layer = new color.Color().parseString(own.backgroundColor);
        if (layer.alpha && rects.some(rect => outside(boxOf(node!), rect, true, true).length)) return null;
        if (layer.alpha) layers.push(layer);
        solid = layer.alpha === 1;
      }
      // Opacity of the box around it also mixes in the page. Another filter needs review.
      if (gray && (!solid || amount || parseFloat(own.opacity) !== 1)) return null;
      if (gray) amount = Math.min(1, parseFloat(gray[1]));
      else if (solid && parseFloat(own.opacity) !== 1) return null;
    }
    if (!amount || !solid || !alone(el)) return null;
    const background = layers.reduceRight((below, above) => color.flattenColors(above, below));
    const text = color.flattenColors(new color.Color().parseString(style.webkitTextFillColor || style.color), background);
    const [front, back] = [text, background].map(item => {
      const [red, green, blue] = (item.toHexString().match(/[\da-f]{2}/gi) ?? []).slice(0, 3).map(value => parseInt(value, 16)), light = .2126 * red + .7152 * green + .0722 * blue;
      return new color.Color().parseString(`rgb(${[red, green, blue].map(value => Math.round(value + (light - value) * amount)).join(', ')})`);
    });
    return { ratio: color.getContrast(back, front), foreground: front.toHexString(), background: back.toHexString() };
  };
  // The page scrolls the text away from a fixed bar above it. A table scrolls its cells away from a frozen column above them.
  const scrollsAway = (node: Element, el: Element, rects: Bounds[]) => {
    const region = contextFor(el).ancestors.find(item => item !== el && !item.matches('html, body') && (scrolls(item, 'X') || scrolls(item, 'Y')));
    const under = rects.filter(rect => meets(boxOf(node), rect));
    if (region) {
      const area = clientBounds(region), box = boxOf(node), order = layerOf(node, el) - layerOf(el, node);
      // A heading can stay at the top of the region while the text scrolls out from under it.
      if (region.contains(node)) {
        let heading: Element | null = node;
        while (heading && heading !== region && styleOf(heading).position !== 'sticky') heading = parent(heading);
        return !!heading && heading !== region && !heading.contains(el) && styleOf(heading).top !== 'auto' && scrolls(region, 'Y') &&
          under.every(rect => region.scrollTop >= box.bottom - rect.top && area.bottom - box.bottom >= rect.bottom - rect.top);
      }
      if (order < 0 || order === 0 && !(el.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING)) return false;
      // The free part of the region must have space for the text.
      return under.every(rect => scrolls(region, 'X') && Math.max(box.left - area.left, area.right - box.right) >= rect.right - rect.left ||
        scrolls(region, 'Y') && Math.max(box.top - area.top, area.bottom - box.bottom) >= rect.bottom - rect.top);
    }
    return document.documentElement.scrollHeight > innerHeight + 1 && !fixedBar(el) && !!fixedBar(node) && under.every(rect => {
      const box = boxOf(node), stack = document.elementsFromPoint((Math.max(rect.left, box.left) + Math.min(rect.right, box.right)) / 2, (Math.max(rect.top, box.top) + Math.min(rect.bottom, box.bottom)) / 2);
      return stack.includes(node) && stack.includes(el) && stack.indexOf(node) < stack.indexOf(el);
    });
  };
  const opaqueBox = (box: Element) => /^rgb\(/.test(styleOf(box).backgroundColor) && styleOf(box).opacity === '1';
  const above = (node: Element, el: Element) => {
    const top = layerOf(node, el), own = layerOf(el, node);
    return top >= 0 && (top > own || top === own && !!(el.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING));
  };
  // A table can keep a copy of a heading behind its frozen column. The captures cannot show this when the column is beside the window.
  const coveredBeside = (el: Element) => {
    const rects = cutTextRects(el);
    return rects.length > 0 && rects.every(rect => rect.left >= innerWidth || rect.right <= 0) &&
      someNear(paintedNear(rects), node => !node.contains(el) && !el.contains(node) && opaqueBox(node) && above(node, el) && rects.every(rect => !outside(boxOf(node), rect, true, true).length));
  };
  // Two opaque boxes keep the background of the text the same: a box above that hides only a part of the text, and the panel of the text above the other box.
  const separated = (node: Element, el: Element, rects: Bounds[]) => {
    const inside = (box: Element, rect: Bounds) => !outside(boxOf(box), rect, true, true).length;
    if (above(node, el)) {
      for (let box: Element | null = node; box && !box.contains(el); box = parent(box)) {
        const cover = box;
        if (opaqueBox(cover) && inside(cover, boxOf(node)) && rects.some(rect => boxOf(cover).left > rect.left + 1 || boxOf(cover).right < rect.right - 1 || boxOf(cover).top > rect.top + 1 || boxOf(cover).bottom < rect.bottom - 1)) return true;
      }
      return false;
    }
    if (layerOf(el, node) < 0) return false;
    let panel = false, covers = false;
    for (let box: Element | null = el; box && !box.contains(node); box = parent(box)) {
      const cover = box;
      panel ||= opaqueBox(cover) && rects.every(rect => inside(cover, rect));
      covers ||= panel && styleOf(cover).position !== 'static';
    }
    return covers;
  };
  const layeredColors = (el: Element, overlapped: boolean, required: number) => {
    const color = contrast.commons.color, style = styleOf(el);
    const { ancestors } = contextFor(el);
    const scroller = ancestors.find(node => node !== el && (scrolls(node, 'X') || scrolls(node, 'Y')));
    const field = el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement;
    const rects: Bounds[] = el instanceof HTMLSelectElement ? [optionBounds(el)] : field ? [clientBounds(el, 'content-box')] : cutTextRects(el);
    if (!rects.length || !(el instanceof HTMLElement)) return null;
    const area = scroller && clientBounds(scroller);
    const scrolled = !!area && rects.some(rect => outside(area, rect, true, true).length);
    // A row of a wheel turns to the middle, where no layer fades it.
    const wheel = contextFor(el).clips.find(clip => wheelRow(el, clip))?.element, rows = wheel && closest(el, '[role="listbox"]');
    if (!scrolled && !overlapped && !wheel) return null;
    // A faint shadow, such as the shadow of a code highlighter, can change the background a little. The background beside it decides, but the text must also be readable on the shadow.
    const shadows = (style.textShadow.match(/rgba?\([^)]*\)/g) ?? []).map(shadow => new color.Color().parseString(shadow));
    if (style.textShadow !== 'none' && !shadows.length || shadows.some(({ alpha }) => alpha > .3) || parseFloat(style.webkitTextStrokeWidth) > 0 || style.backgroundClip.includes('text')) return null;
    // Only a box that paints can change the background. A box outside the scroll region matters only where the region shows the text.
    const shown = area ? rects.map(rect => ({ left: Math.max(rect.left, area.left), right: Math.min(rect.right, area.right), top: Math.max(rect.top, area.top), bottom: Math.min(rect.bottom, area.bottom) })) : rects;
    if (someNear(presentNear([...rects, ...shown]), node => !node.contains(el) && (scroller?.contains(node) ? rects : shown).some(rect => meets(boxOf(node), rect)) && paints(node) && !(wheel?.contains(node) && !rows?.contains(node)) && !behindCard(node, el, rects) && !scrollsAway(node, el, rects) && !separated(node, el, rects) && !behindModal(node, el))) return null;
    const text = new color.Color().parseString(style.webkitTextFillColor || style.color);
    const backgrounds = layeredBackgrounds(el, rects);
    const results = backgrounds?.map(background => {
      const foreground = color.flattenColors(text, background);
      return { ratio: color.getContrast(background, foreground), foreground: foreground.toHexString(), background: background.toHexString() };
    }).sort((a, b) => b.ratio - a.ratio);
    if (results?.every(({ ratio }) => ratio >= required) && backgrounds!.some(background => shadows.some(shadow => { const veil = color.flattenColors(shadow, background); return color.getContrast(veil, color.flattenColors(text, veil)) < required; }))) return null;
    // The result is certain when the text passes, or fails, on each of the colors.
    return results?.length && results.every(({ ratio }) => ratio >= required === results[0].ratio >= required) ? results[0] : null;
  };
  // A translucent panel can be opaque enough for each color behind it. The text on it is then readable when the page behind it moves or is blurred.
  const draws = (node: Element) => paints(node) || !!ownText(node).trim();
  // axe can report another box for text that starts with a line break, when no box is there.
  const alone = (el: Element) => { const rects: Bounds[] = el instanceof HTMLSelectElement ? [optionBounds(el)] : cutTextRects(el); return rects.length > 0 && !someNear(presentNear(rects), node => rects.some(rect => meets(boxOf(node), rect)) && !node.contains(el) && !el.contains(node) && (paints(node) || !!ownText(node).trim() && textRects(node).some(line => rects.some(rect => meets(line, rect)))) &&
    !behindModal(node, el) && !behindCard(node, el, rects) && !scrollsAway(node, el, rects) && !separated(node, el, rects)); };
  const recolored = (el: Element) => {
    for (let node: Element | null = el; node; node = parent(node)) {
      const { display, filter } = styleOf(node);
      if (display !== 'contents' && !identityFilter(filter) && /(?:brightness|contrast|grayscale|hue-rotate|invert|saturate|sepia)\(/.test(filter)) return true;
    }
    return false;
  };
  const panelText = (el: Element, required: number) => {
    const color = contrast.commons.color, style = styleOf(el), rects: Bounds[] = el instanceof HTMLSelectElement ? [optionBounds(el)] : textRects(el);
    if (!(el instanceof HTMLElement) || !rects.length || style.textShadow !== 'none' || parseFloat(style.webkitTextStrokeWidth) > 0 || style.backgroundClip.includes('text')) return null;
    // A panel can scroll, also inside another panel that scrolls. Text outside the part that shows comes into view at the same place as the other text.
    const near = (value: number, start: number, end: number) => Math.min(Math.max(value, start + 1), end - 1);
    const steps: { scroller: Element; inside: Bounds[]; shown: Bounds[] }[] = [];
    let shown = rects;
    for (const scroller of contextFor(el).ancestors.filter(node => node !== el && !node.matches('html, body') && (scrolls(node, 'X') || scrolls(node, 'Y')))) {
      const area = clientBounds(scroller), inside = shown;
      if (inside.some(rect => outside(area, rect, true, true).length)) shown = inside.map(rect => ({ left: near(rect.left, area.left, area.right), right: near(rect.right, area.left, area.right), top: near(rect.top, area.top, area.bottom), bottom: near(rect.bottom, area.top, area.bottom) }));
      steps.push({ scroller, inside, shown });
    }
    // The last panel that hides a part of the text. Each panel in it moves with the text.
    while (steps.length && steps.at(-1)!.shown === steps.at(-1)!.inside) steps.pop();
    const scroller = steps.at(-1)?.scroller, hidden = !!scroller;
    const panels: { node: Element; layer: ReturnType<InstanceType<typeof color.Color>['parseString']> }[] = [];
    let covered = true, fade = 1;
    for (let node: Element | null = el; node; node = parent(node)) {
      const own = styleOf(node);
      if (own.mixBlendMode !== 'normal' || !identityFilter(own.filter) || own.maskImage !== 'none') return null;
      if (own.display !== 'contents' && parseFloat(own.opacity) !== 1) {
        // A faded box without a background, inside the panel, fades only the text. The opacity must not change during the check.
        if (unsteady.has(el) || panels.length || !covered || own.backgroundImage !== 'none' || !clearColor(own.backgroundColor)) return null;
        fade *= parseFloat(own.opacity);
      }
      const generated = generatedPaints(node);
      const box = node.getBoundingClientRect(), place = steps.findLast(step => node!.contains(step.scroller))?.shown ?? rects;
      covered &&= !generated && own.backgroundImage === 'none' && (clearColor(own.backgroundColor) || !place.some(rect => outside(box, rect, true, true).length));
      if (generated && !panels.length) return null;
      if (covered && !clearColor(own.backgroundColor)) panels.push({ node, layer: new color.Color().parseString(own.backgroundColor) });
      // This filter can change each color behind the box.
      covered &&= identityFilter(own.backdropFilter);
    }
    if (steps.some(({ scroller, inside }, index) => someNear(presentNear(inside), node => !node.contains(el) && !el.contains(node) && scroller.contains(node) && !steps[index - 1]?.scroller.contains(node) && inside.some(rect => meets(boxOf(node), rect)) && draws(node)))) return null;
    const covers = (node: Element) => !node.contains(el) && !el.contains(node) && !(hidden && scroller!.contains(node)) && draws(node);
    const stacks = shown.flatMap(rect => [rect.left + 1, (rect.left + rect.right) / 2, rect.right - 1].map(x => document.elementsFromPoint(x, (rect.top + rect.bottom) / 2)));
    // A box that ignores the pointer, or that is behind an open dialog, is not in these lists. It can be above or below the panel.
    // A box on a lower layer is behind each panel that does not contain it.
    const lower: Element[] = [];
    if (someNear(presentNear(shown), node => shown.some(rect => meets(boxOf(node), rect)) && covers(node) && !stacks.some(stack => stack.includes(node)) && !(lowerLayer(node, el) && lower.push(node)))) return null;
    // These lists are empty outside the window, such as in a closed menu. The search above found no other box at the place of the text.
    const away = shown.every(rect => rect.right <= 0 || rect.left >= innerWidth || rect.bottom <= 0 || rect.top >= innerHeight);
    const text = new color.Color().parseString(style.webkitTextFillColor || style.color);
    text.alpha *= fade;
    for (const [index, { node }] of panels.entries()) {
      if (lower.some(box => node.contains(box))) return null;
      // Nothing else in the scrolled panel is at the place of the text. Only a box outside this panel can cover it.
      const front = hidden && scroller!.contains(node) ? scroller! : node;
      // Each other box at the place of the text must be behind the panel.
      if (!away && stacks.some(stack => !stack.includes(front) || stack.slice(0, stack.indexOf(front)).some(covers))) return null;
      // The page behind the panel has a color between black and white.
      const ends = ['#000', '#fff'].map(value => panels.slice(0, index + 1).reduceRight((below, { layer }) => color.flattenColors(layer, below), new color.Color().parseString(value)));
      const painted = ends.map(end => color.flattenColors(text, end)), ratios = ends.map((end, side) => color.getContrast(end, painted[side])), best = ratios[0] < ratios[1] ? 1 : 0;
      const [dark, light] = ends.map(end => end.getRelativeLuminance());
      const between = painted.some(paint => { const level = paint.getRelativeLuminance(); return level >= dark && level <= light; });
      // The text fails on each color. Report the best case, because the page can be close to it.
      if (Math.max(...ratios) < required || !between && Math.min(...ratios) >= required)
        return { ratio: ratios[best], foreground: painted[best].toHexString(), background: ends[best].toHexString() };
    }
    return null;
  };
  // A separator or an arrow beside text is decoration. A symbol that is the only content of a control, or that has a name, must reach 3:1.
  const symbols = (text: string) => !!text.trim() && !/[\p{L}\p{N}*]/u.test(text);
  // An icon font can draw one icon for a word, such as "help". The icon is as wide as one letter of the font.
  const iconWords = new Map<string, boolean>();
  let letterContext: CanvasRenderingContext2D | null = null;
  const iconWord = (el: Element) => {
    const word = ownText(el).trim();
    if (!/^[a-z][a-z0-9_]+$/.test(word) || el.matches('input, textarea, select')) return false;
    const { fontFamily, fontWeight, fontVariantLigatures } = styleOf(el), key = `${fontWeight} ${fontFamily} ${word}`;
    if (fontVariantLigatures === 'none') return false;
    let icon = iconWords.get(key);
    if (icon === undefined) {
      letterContext ??= document.createElement('canvas').getContext('2d')!;
      letterContext.font = `${fontWeight} 30px ${fontFamily}`;
      const width = letterContext.measureText(word).width, letters = [...word].reduce((sum, letter) => sum + letterContext!.measureText(letter).width, 0);
      icon = width > 0 && width <= 45 && (letters === 0 || width < letters * .7);
      iconWords.set(key, icon);
    }
    return icon;
  };
  const namesSymbol = (el: Element, named = true) => {
    const control = closest(el, 'a[href], button, summary, [role="button"], [role="link"], [role="tab"], [role^="menuitem"]');
    // A symbol beside the words of its element is decoration.
    const alone = (box: Element) => { const words = box.textContent?.trim() ?? ''; return !/[\p{L}\p{N}*]/u.test(words) || words === ownText(el).trim() && iconWord(el); };
    return !!control && alone(control) || named && el.matches('[title], [aria-label], [role="img"]');
  };
  // axe skips symbols and empty fields. Their colors are measurable.
  const deferred: { el: Element; required: number }[] = [];
  const axeReported = new Set<Element>();
  // A background that changes color without end gives a different result at each moment. Measure the text on each color of the cycle.
  const cycled = new Set<Element>();
  for (const animation of document.getAnimations()) {
    const effect = animation.effect, target = effect instanceof KeyframeEffect ? effect.target : null;
    if (!(effect instanceof KeyframeEffect) || !target || effect.pseudoElement || effect.getTiming().iterations !== Infinity || animation.playState !== 'running') continue;
    const color = contrast.commons.color, stops = effect.getKeyframes().flatMap(frame => typeof frame.backgroundColor === 'string' ? new color.Color().parseString(frame.backgroundColor) : []);
    if (stops.length < 2 || stops.some(stop => stop.alpha !== 1)) continue;
    for (const el of [target, ...descendants(target)]) {
      const style = styleOf(el);
      if (!(el instanceof HTMLElement) || !inScope.has(el) || !visible(el) || !/[\p{L}\p{N}]/u.test(ownText(el)) || style.textShadow !== 'none' || el.closest('button:disabled, [aria-disabled="true"]')) continue;
      let direct = true;
      for (let node: Element | null = el; node; node = parent(node)) {
        const own = styleOf(node);
        if (parseFloat(own.opacity) !== 1 || !identityFilter(own.filter) || own.mixBlendMode !== 'normal' || node !== target && target.contains(node) && paints(node) || node === target && (own.backgroundImage !== 'none' || generatedPaints(node))) direct = false;
      }
      // A layer that ignores the pointer, such as a canvas for effects, does not hide the text.
      const decoration = (node: Element) => styleOf(node).pointerEvents === 'none' && clearColor(styleOf(node).backgroundColor);
      if (!direct || someNear(paintedNear(textRects(el)), node => !decoration(node) && !node.contains(el) && !el.contains(node) && textRects(el).some(rect => meets(boxOf(node), rect)))) continue;
      cycled.add(el);
      const required = requiredContrast(el, style), text = new color.Color().parseString(style.webkitTextFillColor || style.color);
      const [worst] = stops.map(stop => ({ stop, text: color.flattenColors(text, stop) })).map(pair => ({ ...pair, ratio: color.getContrast(pair.stop, pair.text) })).sort((a, b) => a.ratio - b.ratio);
      if (worst.ratio < required) reportContrast(el, 'failed', { expectedContrastRatio: `${required}:1`, contrastRatio: Math.floor(worst.ratio * 100) / 100, fgColor: worst.text.toHexString(), bgColor: worst.stop.toHexString() });
    }
  }
  // An editable field in the tab order, with a caret, its own solid background, and no other box on it.
  const typedText = (el: Element) => {
    if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) || el.readOnly || el.disabled || el.tabIndex < 0 || el.closest('[aria-hidden="true"], [inert]')) return false;
    const style = styleOf(el), { left, right, top, bottom } = el.getBoundingClientRect();
    if (!/^rgb\(/.test(style.backgroundColor) || style.backgroundImage !== 'none' || clearColor(style.caretColor)) return false;
    const inWindow = left >= 0 && right <= innerWidth && top >= 0 && bottom <= innerHeight;
    return inWindow ? document.elementFromPoint((left + right) / 2, (top + bottom) / 2) === el : !someNear(paintedNear([boxOf(el)]), node => node !== el && !node.contains(el) && meets(boxOf(node), boxOf(el)));
  };
  // A link or a button with words, in the tab order, directly on the background of the page.
  const lostControl = (el: Element) => {
    const control = closest(el, 'a[href], button');
    if (!(control instanceof HTMLElement) || control.tabIndex < 0 || !/\p{L}{2}/u.test(ownText(el)) || el.closest('[aria-hidden="true"], [inert]')) return false;
    for (let node: Element | null = el; node && !node.matches('html, body'); node = parent(node)) if (paints(node) || generatedPaints(node)) return false;
    const rects: Bounds[] = textRects(el);
    return rects.length > 0 && rects.every(rect => el.contains(document.elementFromPoint((rect.left + rect.right) / 2, (rect.top + rect.bottom) / 2))) && !someNear(paintedNear(rects), node => !node.contains(el) && !el.contains(node) && rects.some(rect => meets(boxOf(node), rect)));
  };
  // When the center of the text is outside its fixed bar or its scroll region, the engine uses the color at the center of the page. This color can be on a box in another place.
  const elsewhere = (el: Element, node: (typeof contrastResult)['violations'][number]['nodes'][number]) => {
    const rects: Bounds[] = textRects(el), related = [...node.any, ...node.all, ...node.none].flatMap(check => check.id === 'color-contrast' ? check.relatedNodes ?? [] : []).flatMap(({ element }) => element ? [element] : []);
    return rects.length > 0 && related.length > 0 && related.every(box => !composedContains(box, el) && !composedContains(el, box) && !rects.some(rect => meets(boxOf(box), rect)));
  };
  // Text that is reported as cut can show less than 4 pixels of itself. No person can read it, so its contrast has no meaning.
  const cutAway = (el: Element) => [el, ...contextFor(el).ancestors].some(node => reportedCuts.has(node)) && textRects(el).every(rect => { const shown = clippedRect(rect, contextFor(el).clips, el, true); return Math.min(shown.right - shown.left, shown.bottom - shown.top) < 4; });
  for (const [group, results] of [['failed', contrastResult.violations], ['unresolved', contrastResult.incomplete]] as const) {
    for (const result of results) for (const node of result.nodes) {
      const el = node.element, layered = apart(el, textRects(el)), misplaced = group === 'failed' && elsewhere(el, node), status = unsteady.has(el) || layered || misplaced ? 'unresolved' : group;
      axeReported.add(el);
      if (cycled.has(el) || !inScope.has(el) || !visible(el) || el.closest('button:disabled, [aria-disabled="true"]')) continue;
      if (el.matches('input:placeholder-shown, textarea:placeholder-shown') && el.getAttribute('placeholder')?.trim()) continue;
      if (svgContrast.some(result => resolveSelector(result.selector) === el)) continue;
      // Text in an empty clip or a transparent color is not shown. A gradient or a shadow can still draw transparent text.
      const paint = styleOf(el);
      if (clippedAway(el) || !el.matches('input, textarea, select') && clearColor(paint.webkitTextFillColor || paint.color) && !paint.backgroundClip.includes('text') && paint.textShadow === 'none' && parseFloat(paint.webkitTextStrokeWidth) === 0) continue;
      // A skip link that waits above the page comes into view on focus. Its background there is not known now.
      if (layered && waitingSkipLink(el)) continue;
      const check = [...node.any, ...node.all, ...node.none].find(check => check.id === 'color-contrast');
      const data = { ...check?.data };
      let required = requiredContrast(el, styleOf(el));
      // Text without a box has a check of its own.
      if (status === 'unresolved' && !(el instanceof SVGElement) && textRects(el).length && (!boxOf(el).width || !boxOf(el).height)) continue;
      if (symbols(ownText(el)) && !el.matches('input, textarea, select')) {
        // An emoji paints its own colors.
        if (!namesSymbol(el) || /\p{Emoji_Presentation}|\uFE0F/u.test(ownText(el))) continue;
        required = 3;
        if (data.messageKey === 'nonBmp') { deferred.push({ el, required }); continue; }
      }
      // A code editor draws its colored text in another box behind a field with transparent text.
      if (status === 'unresolved' && (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) && el.value.trim() && clearColor(styleOf(el).webkitTextFillColor) &&
          present.some(node => !node.contains(el) && node.textContent?.replace(/\s+/g, '') === el.value.replace(/\s+/g, '') && meets(boxOf(node), boxOf(el)))) continue;
      if (status === 'unresolved' && (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) && !el.value) {
        const field = styleOf(el);
        // Editors use a transparent field, or a field behind the text, to receive keys. It never shows text.
        if (clearColor(field.webkitTextFillColor || field.color) || field.position !== 'static' && parseFloat(field.zIndex) < 0) continue;
        if (data.messageKey === 'emptyValue') { deferred.push({ el, required }); continue; }
      }
      // The engine cannot tell if text in the color of its background is hidden on purpose. In a field that a user can type in, or in a link or a button on the page background, it is an error.
      if (status === 'unresolved' && data.messageKey === 'equalRatio' && (typedText(el) || lostControl(el))) {
        const color = new contrast.commons.color.Color().parseString(paint.webkitTextFillColor || paint.color).toHexString();
        reportContrast(el, 'failed', { expectedContrastRatio: `${required}:1`, contrastRatio: 1, fgColor: color, bgColor: color });
        continue;
      }
      const mixed = multipliedText(el) ?? grayText(el);
      if (mixed && Number.isFinite(mixed.ratio)) {
        if (mixed.ratio < required) reportContrast(el, 'failed', { expectedContrastRatio: `${required}:1`, contrastRatio: Math.floor(mixed.ratio * 100) / 100, fgColor: mixed.foreground, bgColor: mixed.background });
        continue;
      }
      // axe compares the colors from before a filter. The captures show the colors that the filter paints.
      if (status === 'failed' && !(el instanceof SVGElement) && recolored(el)) {
        reportContrast(el, 'unresolved', { expectedContrastRatio: `${required}:1` }, 'filters or blend modes change the painted text and background colors');
        continue;
      }
      // For a shadow on several sides of the text, and after an error, axe does not give the required ratio.
      if (data.messageKey === 'complexTextShadows' || data.messageKey === 'engineError') data.expectedContrastRatio ??= `${required}:1`;
      if (data.expectedContrastRatio && parseFloat(data.expectedContrastRatio) !== required) {
        if (status === 'failed' && Number(data.contrastRatio) >= required) continue;
        data.expectedContrastRatio = `${required}:1`;
      }
      if (status === 'unresolved' && !(el instanceof SVGElement) && (coveredBeside(el) || iconLabel(el))) continue;
      if (status === 'unresolved' && cutAway(el)) continue;
      if (status === 'unresolved' && !unsteady.has(el)) {
        // axe does not measure text that shares its place with another box, also when that box is transparent.
        let known: ReturnType<typeof layeredColors> = null;
        try { known = gradientText(el, required) ?? shadowedText(el, required) ?? layeredColors(el, (el instanceof HTMLInputElement ? /^(?:elmPartially|bgImage$|pseudoContent|bgOverlap|nonBmp)/ : /^(?:elmPartially|bgImage$|imgNode|pseudoContent|nonBmp)/).test(data.messageKey ?? '') || data.messageKey === 'bgOverlap' && alone(el), required) ?? panelText(el, required); } catch { /* An unparsed color stays unresolved. */ }
        if (known && Number.isFinite(known.ratio)) {
          if (known.ratio < required) reportContrast(el, 'failed', { expectedContrastRatio: `${required}:1`, contrastRatio: Math.floor(known.ratio * 100) / 100, fgColor: known.foreground, bgColor: known.background });
          continue;
        }
      }
      reportContrast(el, status, layered ? { expectedContrastRatio: `${required}:1` } : data, layered ? 'fixed and scrolling boxes share the place of the text' : unsteady.has(el) ? 'the opacity of the text keeps changing' : check?.message ?? node.failureSummary);
    }
  }
  // axe skips the words of an icon font.
  for (const el of present) {
    if (axeReported.has(el) || !(el instanceof HTMLElement) || !iconWord(el)) continue;
    axeReported.add(el);
    if (textRects(el).length && visible(el) && !visuallyHidden(el) && !el.closest(':disabled, [aria-disabled="true"]') && !cutAway(el) && namesSymbol(el, false)) deferred.push({ el, required: 3 });
  }
  // axe measures text colors before filters and blend modes repaint them.
  for (const el of present) {
    if (axeReported.has(el) || el instanceof SVGElement || visuallyHidden(el) || el.closest(':disabled, [aria-disabled="true"]')) continue;
    const rects = textRects(el);
    const bounds = el.getBoundingClientRect();
    if (!rects.length || !bounds.width || !bounds.height || iconLabel(el)) continue;
    // An opaque background at or below an effect hides what the effect paints behind it.
    let covered = false, repainted = false;
    for (let node: Element | null = el; node && !repainted; node = parent(node)) {
      const nodeStyle = styleOf(node);
      if (nodeStyle.mixBlendMode !== 'normal') repainted = true;
      if (nodeStyle.display !== 'contents' && !covered && nodeStyle.backgroundImage === 'none') {
        const box = boxOf(node);
        try {
          covered = new contrast.commons.color.Color().parseString(nodeStyle.backgroundColor).alpha === 1 &&
            rects.every(rect => !outside(box, rect, true, true).length);
        } catch { /* An unparsed color does not cover the text. */ }
      }
      if (!identityFilter(nodeStyle.filter) && !(covered && /^(?:drop-shadow\([^()]*(?:\([^()]*\)[^()]*)*\)\s*)+$/.test(nodeStyle.filter))) repainted = true;
      if (nodeStyle.backdropFilter !== 'none' && !covered) repainted = true;
    }
    // A fixed layer is behind each part of the page in turn. The first screen shows if it changes the result of text that passed.
    const layered = !repainted && rects.some(rect => rect.top < innerHeight) && !waitingSkipLink(el) && apart(el, rects);
    if (!repainted && !layered || cutAway(el)) continue;
    axeReported.add(el);
    const symbol = symbols(ownText(el)) && !el.matches('input, textarea, select');
    if (symbol && (!namesSymbol(el) || /\p{Emoji_Presentation}|\uFE0F/u.test(ownText(el)))) continue;
    const required = symbol ? 3 : requiredContrast(el, styleOf(el));
    try {
      const panel = multipliedText(el) ?? grayText(el) ?? panelText(el, required);
      if (panel && panel.ratio < required) reportContrast(el, 'failed', { expectedContrastRatio: `${required}:1`, contrastRatio: Math.floor(panel.ratio * 100) / 100, fgColor: panel.foreground, bgColor: panel.background });
      if (panel) continue;
    } catch { /* An unparsed color stays unresolved. */ }
    reportContrast(el, 'unresolved', { expectedContrastRatio: `${required}:1` }, layered ? 'fixed and scrolling boxes share the place of the text' : 'filters or blend modes change the painted text and background colors');
  }
  for (const result of svgContrast) {
    if (result.status === 'passed') continue;
    const el = resolveSelector(result.selector);
    if (!el || !inScope.has(el)) continue;
    reportContrast(el, result.status, { expectedContrastRatio: `${result.required}:1`, contrastRatio: result.contrastRatio, fgColor: result.fgColor, bgColor: result.bgColor }, result.reason);
  }
  // axe checks input text color, not the separately styled placeholder.
  // Use its color and background primitives without changing form values.
  contrast.setup(document);
  try {
    // A search field can shrink to its icon until it has focus. It shows no text.
    const collapsed = (el: Element) => { const { left, right } = clientBounds(el, 'content-box'); return right - left < 1; };
    for (const { el, required } of deferred) {
      if (el instanceof HTMLInputElement && collapsed(el)) continue;
      const data = { expectedContrastRatio: `${required}:1` };
      try {
        const color = contrast.commons.color;
        const background = engineBackground(el) ?? (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement ? boxBackground(el, clientBounds(el, 'content-box')) : boxBackground(el, el.getBoundingClientRect())), foreground = engineForeground(el, background);
        const ratio = background && foreground ? color.getContrast(background, foreground) : NaN;
        if (!Number.isFinite(ratio)) reportContrast(el, 'unresolved', data, 'symbol or field background needs review');
        else if (ratio < required) reportContrast(el, 'failed', { ...data, contrastRatio: Math.floor(ratio * 100) / 100, fgColor: foreground!.toHexString(), bgColor: background!.toHexString() });
      } catch (error) { reportContrast(el, 'unresolved', data, `symbol or field calculation failed: ${error instanceof Error ? error.message : String(error)}`); }
    }
    // axe passed this text against 3:1 at its size before CSS zoom.
    for (const el of present) {
      if (axeReported.has(el) || el instanceof SVGElement || visuallyHidden(el) || el.closest(':disabled, [aria-disabled="true"]')) continue;
      const style = styleOf(el), bounds = el.getBoundingClientRect();
      if (!textRects(el).length || !bounds.width || !bounds.height) continue;
      const unzoomed = parseFloat(style.fontSize) >= 24 || (parseFloat(style.fontWeight) >= 700 && parseFloat(style.fontSize) >= 56 / 3);
      if (!unzoomed || requiredContrast(el, style) !== 4.5) continue;
      const data = { expectedContrastRatio: '4.5:1' };
      try {
        const background = engineBackground(el);
        const foreground = engineForeground(el, background);
        if (!background || !foreground) { reportContrast(el, 'unresolved', data, 'zoomed text background needs review'); continue; }
        const blended = contrast.commons.color.flattenColors(foreground, background);
        const ratio = contrast.commons.color.getContrast(background, blended);
        if (!Number.isFinite(ratio)) { reportContrast(el, 'unresolved', data, 'zoomed text color could not be parsed'); continue; }
        if (ratio < 4.5) reportContrast(el, 'failed', { ...data, contrastRatio: Math.floor(ratio * 100) / 100, fgColor: blended.toHexString(), bgColor: background.toHexString() });
      } catch (error) { reportContrast(el, 'unresolved', data, `zoomed text calculation failed: ${error instanceof Error ? error.message : String(error)}`); }
    }
    for (const el of present.filter(el => textRects(el).length && (!el.getBoundingClientRect().width || !el.getBoundingClientRect().height) && !el.closest(':disabled, [aria-disabled="true"]'))) {
      const style = styleOf(el);
      const required = requiredContrast(el, style);
      const data = { expectedContrastRatio: `${required}:1` };
      const rects = textRects(el);
      let box = parent(el), unsupported = false;
      // The background of a table does not reach its caption.
      const captioned = (node: Element) => node instanceof HTMLTableElement && !!node.caption?.contains(el);
      while (box && (captioned(box) || rects.some(rect => outside(box!.getBoundingClientRect(), rect, true, true).length))) box = parent(box);
      for (let node: Element | null = el; node; node = parent(node)) {
        const nodeStyle = styleOf(node);
        if ((nodeStyle.display !== 'contents' && parseFloat(nodeStyle.opacity) !== 1) || nodeStyle.filter !== 'none' || nodeStyle.backdropFilter !== 'none' || nodeStyle.mixBlendMode !== 'normal' || nodeStyle.textShadow !== 'none' || parseFloat(nodeStyle.webkitTextStrokeWidth) > 0) unsupported = true;
        if (box && node !== box && box.contains(node) && nodeStyle.display !== 'contents' && !captioned(node)) {
          const bounds = node.getBoundingClientRect();
          if (rects.some(rect => bounds.left < rect.right && bounds.right > rect.left && bounds.top < rect.bottom && bounds.bottom > rect.top)) {
            try { if (nodeStyle.backgroundImage !== 'none' || new contrast.commons.color.Color().parseString(nodeStyle.backgroundColor).alpha > 0) unsupported = true; }
            catch { unsupported = true; }
          }
        }
        for (const pseudo of ['::before', '::after']) {
          // An empty pseudo-element without a background, such as a clearfix, paints nothing.
          const generated = getComputedStyle(node, pseudo);
          if (!/^(?:none|normal|"\s*")$/.test(generated.content) || paintsBackground(generated)) unsupported = true;
        }
      }
      // The ancestor background is valid only when no other painted box overlaps the text.
      if (someNear(presentNear(rects), node => rects.some(rect => meets(boxOf(node), rect)) && node !== el && !node.contains(el) && draws(node))) unsupported = true;
      // A box without a height or a width hides all of its text. The clipping check reports text that must be visible.
      if (contextFor(el).clips.some(clip => clip.y && clip.bounds.bottom - clip.bounds.top < 1 || clip.x && clip.bounds.right - clip.bounds.left < 1)) continue;
      if (unsupported) { reportContrast(el, 'unresolved', data, 'boxless text effects or background layers need review'); continue; }
      try {
        // Text that is wider than each box around it is painted on the page.
        let background = box ? engineBackground(box, rects) : null;
        if (!background && box === root && styleOf(root).backgroundImage === 'none') {
          background = new contrast.commons.color.Color().parseString(styleOf(root).backgroundColor);
          if (background.alpha !== 1) background = null;
        }
        background ??= layeredBackground(el, rects);
        if (!background) { reportContrast(el, 'unresolved', data, 'boxless text background needs review'); continue; }
        const foreground = new contrast.commons.color.Color().parseString(style.webkitTextFillColor || style.color);
        const blended = contrast.commons.color.flattenColors(foreground, background);
        const ratio = contrast.commons.color.getContrast(background, blended);
        if (!Number.isFinite(ratio)) { reportContrast(el, 'unresolved', data, 'boxless text color could not be parsed'); continue; }
        if (ratio < required) reportContrast(el, 'failed', { ...data, contrastRatio: Math.floor(ratio * 100) / 100, fgColor: blended.toHexString(), bgColor: background.toHexString() });
      } catch (error) { reportContrast(el, 'unresolved', data, `boxless text calculation failed: ${error instanceof Error ? error.message : String(error)}`); }
    }
    // axe does not check text that pseudo-elements paint.
    for (const el of present.filter(el => !visuallyHidden(el) && !(el instanceof SVGElement) && !el.closest(':disabled, [aria-disabled="true"]'))) {
      const style = styleOf(el);
      const ownColor = style.webkitTextFillColor || style.color;
      const pseudos = [
        // Private characters are the icons of a font. They can also decorate a label, so only the icon of a control counts.
        ...generatedTextStyles(el).filter(({ text }) => !!text.trim() && (!symbols(text) || namesSymbol(el, !/^[\s\uE000-\uF8FF\u{F0000}-\u{10FFFD}]*$/u.test(text)))).map(({ pseudo, style, text }) => ({ pseudo, style, symbol: symbols(text) })),
        // A marker without a letter or a number, such as an asterisk, is a bullet.
        ...(hasTextMarker(el, style) && !/^"[^"\p{L}\p{N}\\]*"$/u.test(getComputedStyle(el, '::marker').content) ? [{ pseudo: '::marker', style: getComputedStyle(el, '::marker'), symbol: false }] : []),
        ...(['block', 'list-item', 'inline-block', 'flow-root', 'table-cell', 'table-caption'].includes(style.display) && textRects(el).length ? ['::first-letter', '::first-line'] : [])
          .map(pseudo => ({ pseudo, style: getComputedStyle(el, pseudo), symbol: false }))
          .filter(({ style }) => (style.webkitTextFillColor || style.color) !== ownColor),
      ].filter(({ style }) => style.display !== 'none' && style.visibility === 'visible' && parseFloat(style.opacity) > 0 && parseFloat(style.fontSize) > 0);
      if (!pseudos.length) continue;
      // A box can cut all of the generated text. Text in a scroll region can come into view.
      // The box of a link can be wider than its symbol, so use the place of the symbol when it is known.
      const places = pseudos.every(({ pseudo }) => pseudo === '::before' || pseudo === '::after') ? generatedTextRects(el) : null;
      const lines = places?.length ? places : [...el.getClientRects()], context = contextFor(el);
      // A scroll region cuts the text before its start, and a user cannot scroll to it. A region that runs the other way can show this text.
      const unreachable = (node: Element) => {
        const { direction, writingMode, flexDirection, flexWrap } = styleOf(node);
        if (direction !== 'ltr' || writingMode !== 'horizontal-tb' || `${flexDirection} ${flexWrap}`.includes('reverse')) return false;
        const { left, top } = clientBounds(node);
        return lines.every(line => node.scrollLeft === 0 && line.right <= left || node.scrollTop === 0 && line.bottom <= top);
      };
      // The nearest region moves the text inside each region around it.
      const scrollable = context.ancestors.find(node => scrolls(node, 'X') || scrolls(node, 'Y'));
      if (lines.length && !textRects(el).length && scrollable && unreachable(scrollable)) continue;
      if (!scrollable && lines.length && !textRects(el).length && lines.every(line => { const shown = clippedRect(line, context.clips, el, true); return shown.left >= shown.right || shown.top >= shown.bottom; })) continue;
      // Opacity fades only the text, when no box inside the faded group paints a background.
      let effects = false, opacity = 1, painting = false, faded: Element | null = null;
      const oneShadow = /^drop-shadow\((rgba?\([^)]*\))[^()]*\)$/, shade = oneShadow.exec(style.filter)?.[1];
      for (let node: Element | null = el; node; node = parent(node)) {
        const nodeStyle = styleOf(node);
        painting ||= paintsBackground(nodeStyle);
        if (nodeStyle.display !== 'contents' && parseFloat(nodeStyle.opacity) !== 1) {
          opacity *= parseFloat(nodeStyle.opacity);
          faded = node;
          if (painting || generatedPaints(el)) effects = true;
        }
        if (!identityFilter(nodeStyle.filter) && !(node === el && oneShadow.test(nodeStyle.filter)) || nodeStyle.backdropFilter !== 'none' || nodeStyle.mixBlendMode !== 'normal') effects = true;
      }
      for (const { pseudo, style: textStyle, symbol } of pseudos) {
        const required = symbol ? 3 : requiredContrast(el, textStyle);
        const data = { expectedContrastRatio: `${required}:1` };
        if (effects || faded && paintsBackground(textStyle) || textStyle.textShadow !== 'none' || parseFloat(textStyle.webkitTextStrokeWidth) > 0 || textStyle.filter !== 'none' || textStyle.mixBlendMode !== 'normal' || textStyle.backgroundClip === 'text') {
          reportContrast(el, 'unresolved', data, 'pseudo-element text effects or opacity need review', pseudo);
          continue;
        }
        try {
          const color = contrast.commons.color;
          if (textStyle.backgroundImage !== 'none') { reportContrast(el, 'unresolved', data, 'pseudo-element background image needs review', pseudo); continue; }
          // Generated text paints on its own background, then on the element background.
          const own = new color.Color().parseString(textStyle.backgroundColor);
          let background = own.alpha === 1 && pseudo !== '::first-line' && pseudo !== '::first-letter' ? own : null;
          if (!background) {
            // A boxless element paints its generated text on its parent box.
            let box: Element | null = el;
            while (box && styleOf(box).display === 'contents') box = parent(box);
            const positioned = ['absolute', 'fixed'].includes(textStyle.position), place = positioned ? generatedBox(el, textStyle) : null;
            let base = positioned ? place && (pairBackground(el, pseudo, textStyle, place) ?? boxBackground(el, place, true)) : faded ? null : box && engineBackground(box);
            if (positioned && !base) { reportContrast(el, 'unresolved', data, 'positioned pseudo-element background needs review', pseudo); continue; }
            // An image beside the text does not change the background.
            const behind = faded ? parent(faded) : box;
            if (!base && !positioned && box && behind) {
              const { left, right, top, bottom } = box.getBoundingClientRect(), marker = pseudo === '::marker' ? 2 * parseFloat(style.fontSize) : 0;
              const place = { left: left - marker, right: right + marker, top, bottom };
              if (right > left && bottom > top) base = faded ? besideBackground(behind, place, faded) : boxBackground(behind, place);
            }
            if (!base && !faded && box === document.body && styleOf(document.documentElement).backgroundImage === 'none') {
              base = new color.Color().parseString(styleOf(document.documentElement).backgroundColor);
              if (base.alpha !== 1) base = null;
            }
            base ??= box === el && !faded ? generatedBackground(el, pseudo) : null;
            if (!base) { reportContrast(el, 'unresolved', data, 'pseudo-element background needs review', pseudo); continue; }
            background = own.alpha > 0 ? color.flattenColors(own, base) : base;
          }
          const foreground = new color.Color().parseString(textStyle.webkitTextFillColor || textStyle.color);
          if (pseudo === '::before' || pseudo === '::after') foreground.alpha *= parseFloat(textStyle.opacity);
          foreground.alpha *= opacity;
          const blended = color.flattenColors(foreground, background);
          const ratio = color.getContrast(background, blended);
          if (!Number.isFinite(ratio)) { reportContrast(el, 'unresolved', data, 'pseudo-element text color could not be parsed', pseudo); continue; }
          const failure = { ...data, contrastRatio: Math.floor(ratio * 100) / 100, fgColor: blended.toHexString(), bgColor: background.toHexString() };
          if (shade) {
            // The color behind the glyphs is between the background and the shadow. The result is certain when both give the same one.
            const shadow = new color.Color().parseString(shade), light = (value: Color) => value.getRelativeLuminance();
            shadow.alpha *= opacity;
            const shaded = color.flattenColors(shadow, background), side = (value: Color) => light(blended) > light(value);
            if (own.alpha > 0 || side(shaded) !== side(background) || color.getContrast(shaded, blended) < required !== ratio < required) { reportContrast(el, 'unresolved', data, 'pseudo-element shadow needs review', pseudo); continue; }
          }
          if (ratio < required) reportContrast(el, 'failed', failure, undefined, pseudo);
        } catch (error) { reportContrast(el, 'unresolved', data, `pseudo-element contrast calculation failed: ${error instanceof Error ? error.message : String(error)}`, pseudo); }
      }
    }
    const coversPlaceholder = (node: Element, style: CSSStyleDeclaration, content: Bounds) => {
      if (!(node instanceof HTMLElement) || node.getClientRects().length !== 1 ||
          style.backgroundImage !== 'none' || style.clipPath !== 'none' ||
          style.maskImage !== 'none' || !['border-box', 'padding-box', 'content-box'].includes(style.backgroundClip)) return false;
      const transform = transformFor(node);
      if (transform.b !== 0 || transform.c !== 0 || transform.a <= 0 || transform.d <= 0) return false;
      const corners = [style.borderTopLeftRadius, style.borderTopRightRadius, style.borderBottomRightRadius, style.borderBottomLeftRadius];
      if (corners.some(radius => !/^\d+(?:\.\d+)?px$/.test(radius))) return false;
      const radius = Math.max(...corners.map(Number.parseFloat));
      // The middle strips of a rounded box are opaque even when its corners are not.
      const box = style.backgroundClip as 'border-box' | 'padding-box' | 'content-box';
      const fits = (bounds: Bounds) => Object.values(edgeInsets(bounds, content)).every(distance => distance >= 0);
      if (!fits(clientBounds(node, box, [0, radius, 0, radius])) &&
          !fits(clientBounds(node, box, [radius, 0, radius, 0]))) return false;
      try { return new contrast.commons.color.Color().parseString(style.backgroundColor).alpha === 1; }
      catch { return false; }
    };
    for (const el of present.filter(el => el.matches('input:placeholder-shown, textarea:placeholder-shown') && !el.matches(':disabled') && !el.closest('[aria-disabled="true"]'))) {
      const style = placeholderStyle(el);
      if (!style) continue;
      const required = requiredContrast(el, style);
      const data = { expectedContrastRatio: `${required}:1`, textColor: style.webkitTextFillColor || style.color };
      let unsupported = false, opaqueBackdrop = false;
      const content = clientBounds(el, 'content-box');
      if (collapsed(el) || visuallyHidden(el)) continue;
      for (let node: Element | null = el; node; node = parent(node)) {
        const nodeStyle = getComputedStyle(node);
        if (!opaqueBackdrop) {
          if (nodeStyle.backdropFilter !== 'none') unsupported = true;
          opaqueBackdrop = coversPlaceholder(node, nodeStyle, content);
        }
        if ((nodeStyle.display !== 'contents' && (parseFloat(nodeStyle.opacity) !== 1 || nodeStyle.maskImage !== 'none' && !fadedEnds(node, nodeStyle))) || nodeStyle.filter !== 'none' || nodeStyle.mixBlendMode !== 'normal') unsupported = true;
      }
      if (unsupported || parseFloat(style.webkitTextStrokeWidth) > 0 || style.textShadow !== 'none' || style.filter !== 'none' || style.mixBlendMode !== 'normal') {
        reportContrast(el, 'unresolved', data, 'placeholder opacity, strokes, filters, blend modes, or text shadows need review');
        continue;
      }
      try {
        // A closed menu can hold the field outside the viewport, where axe finds no background.
        const background = engineBackground(el) ?? boxBackground(el, el instanceof HTMLInputElement ? lineBounds(el, style, el.placeholder) : content);
        if (!background) { reportContrast(el, 'unresolved', data, 'placeholder background needs review'); continue; }
        const foreground = new contrast.commons.color.Color().parseString(style.webkitTextFillColor || style.color);
        foreground.alpha *= parseFloat(style.opacity);
        const blended = contrast.commons.color.flattenColors(foreground, background);
        const ratio = contrast.commons.color.getContrast(background, blended);
        if (!Number.isFinite(ratio)) { reportContrast(el, 'unresolved', data, 'placeholder color could not be parsed'); continue; }
        if (ratio < required) reportContrast(el, 'failed', { ...data, contrastRatio: Math.floor(ratio * 100) / 100, fgColor: blended.toHexString(), bgColor: background.toHexString() });
      } catch (error) { reportContrast(el, 'unresolved', data, `placeholder calculation failed: ${error instanceof Error ? error.message : String(error)}`); }
    }
    const fades = await settleOpacity(fadedText.map(item => item.el));
    for (const { el, data, reason, pseudo, opacity } of fadedText) {
      const shown = current(el);
      if (!shown) continue;
      if (shown === el && !fades.has(el) && Math.abs(opacityOf(el) - opacity) <= .004) reportContrast(el, 'failed', data, reason, pseudo, true);
      // Text that the page hides at the end of a fade does not need a color.
      else if (opacityOf(shown) > .004) reportContrast(shown, 'unresolved', { expectedContrastRatio: data.expectedContrastRatio }, 'the opacity of the text changed during the check', pseudo);
    }
  } finally { contrast.teardown(); }
  readLooseCells();
  const accessibilityCoverage = await accessibility({ elements: present, controls: semanticControls, visible, hasVisibleContent, parent, descendants, generatedTextStyles, openModals, guardsFocus, add, engine: contrast }).finally(restoreLooseCells);
  return { findings, suppressed, accessibilityCoverage, elements: elements.length, controls: semanticControls.length, insetControls, controlContentCoverage, numericElements, alignmentGroups, radiusContracts: elements.filter(el => el.matches('[data-ui-radius]')).length };
}
