import type { Page, Locator } from 'playwright';
import type { InteractionPlan, Policy, PageReport, PageCheckOptions, InteractionReport, Finding, SuppressedFinding, InteractionCheck, StateReport, Status, RecordCheck, Wait, Visibility, Bound } from './types.js';
import { finding } from './report.js';
import { validateWidgets, runWidgets } from './widgets.js';
import { trackInteractionIdentity, validateScope } from './identity.js';

const boundProperties: Bound[] = ['x', 'y', 'width', 'height'];
type InspectPage = (page: Page, policy: Policy, scope?: PageCheckOptions['scope']) => Promise<PageReport>;

export function validateInteractions(input: unknown): InteractionPlan {
  const plan = input as Partial<InteractionPlan>;
  if (!plan || typeof plan !== 'object' || Array.isArray(plan)) throw new Error('Interaction plan must be an object.');
  const fields = ['focus', 'buttons', 'tooltips', 'dialogs', 'tabs', 'menus', 'states', 'timeout', 'maxTabStops'];
  for (const key of Object.keys(plan)) if (!fields.includes(key)) throw new Error(`Unknown interaction field: ${key}`);
  const result = { focus: [], buttons: [], tooltips: [], dialogs: [], tabs: [], menus: [], states: [], timeout: 1500, maxTabStops: 100, ...plan };
  for (const [key, max] of [['timeout', 10000], ['maxTabStops', 500]] as const) if (!Number.isInteger(result[key]) || result[key] < 1 || result[key] > max) throw new Error(`${key} must be an integer from 1 to ${max}.`);
  for (const kind of ['focus', 'buttons', 'tooltips', 'dialogs'] as const) {
    if (!Array.isArray(result[kind]) || result[kind].length > 100) throw new Error(`${kind} must be a list of at most 100 interaction checks.`);
    for (const candidate of result[kind]) {
      const item = candidate as { [key: string]: unknown; key?: string; returnFocus?: string };
      const keys = { focus: ['selector'], buttons: ['selector', 'key', 'outcome', 'expectedText'], tooltips: ['trigger', 'tooltip'], dialogs: ['open', 'dialog', 'close', 'returnFocus'] }[kind];
      if (!item || typeof item !== 'object' || Array.isArray(item) || Object.keys(item).some(key => !keys.includes(key))) throw new Error(`Invalid ${kind} interaction.`);
      for (const key of keys.filter(key => key !== 'returnFocus' && (key !== 'tooltip' || item.tooltip !== undefined))) if (typeof item[key] !== 'string' || !item[key].trim()) throw new Error(`${kind} interaction needs ${key}.`);
      if (kind === 'buttons' && !['Enter', 'Space'].includes(item.key ?? '')) throw new Error('Button key must be Enter or Space.');
      if (item.returnFocus !== undefined && (typeof item.returnFocus !== 'string' || !item.returnFocus.trim())) throw new Error('returnFocus must be a selector.');
    }
  }
  validateWidgets(result);
  if (!Array.isArray(result.states) || result.states.length > 100) throw new Error('states must be a list of at most 100 named page checks.');
  const names = new Set(['initial']);
  for (const item of result.states) {
    if (!item || typeof item !== 'object' || Array.isArray(item) || !['click', 'fill', 'press', 'hover'].includes(item.action)) throw new Error('Each named state needs a supported action.');
    const keys = ['name', 'action', 'selector', 'ready', 'scope', 'stableBounds', ...(item.action === 'fill' ? ['value'] : item.action === 'press' ? ['key'] : [])];
    if (Object.keys(item).some(key => !keys.includes(key))) throw new Error('Unknown named state field.');
    for (const key of ['name', 'selector'] as const) if (typeof item[key] !== 'string' || !item[key].trim()) throw new Error(`Named state needs ${key}.`);
    if (item.name.length > 100 || names.has(item.name) || /^(focus|buttons|tooltips|automatic tooltips|dialogs|tabs|menus)\[\d+\]:/.test(item.name)) throw new Error('State names must be unique, at most 100 characters, and cannot use initial or a generated interaction name.');
    names.add(item.name);
    if (item.action === 'fill' && typeof item.value !== 'string') throw new Error('Fill action needs a string value.');
    if (item.action === 'press' && (typeof item.key !== 'string' || !item.key.trim())) throw new Error('Press action needs a key.');
    const ready = item.ready;
    if (!ready || typeof ready !== 'object' || Array.isArray(ready) || Object.keys(ready).some(key => !['selector', 'state', 'expectedText'].includes(key)) || typeof ready.selector !== 'string' || !ready.selector.trim()) throw new Error('Named state needs a ready selector.');
    if (ready.state !== undefined && !['visible', 'hidden'].includes(ready.state)) throw new Error('Ready state must be visible or hidden.');
    if (ready.expectedText !== undefined && (typeof ready.expectedText !== 'string' || ready.state === 'hidden')) throw new Error('expectedText needs a visible ready element and a string.');
    validateScope(item.scope);
    if (item.stableBounds !== undefined) {
      if (!Array.isArray(item.stableBounds) || !item.stableBounds.length || item.stableBounds.length > 100)
        throw new Error('stableBounds must be a list of 1 to 100 checks.');
      for (const entry of item.stableBounds) {
        if (!entry || typeof entry !== 'object' || Array.isArray(entry) || Object.keys(entry).some(key => !['selector', 'properties', 'tolerance'].includes(key)) ||
            typeof entry.selector !== 'string' || !entry.selector.trim()) throw new Error('Stable bounds need an element selector.');
        if (entry.properties !== undefined && (!Array.isArray(entry.properties) || !entry.properties.length ||
            [...entry.properties].some(property => !boundProperties.includes(property)) || new Set(entry.properties).size !== entry.properties.length))
          throw new Error('Stable bounds properties must be unique values from x, y, width, and height.');
        if (entry.tolerance !== undefined && (!Number.isFinite(entry.tolerance) || entry.tolerance < 0))
          throw new Error('Stable bounds tolerance must be a finite nonnegative number of CSS pixels.');
      }
      if (new Set(item.stableBounds.map(entry => entry.selector)).size !== item.stableBounds.length)
        throw new Error('Stable bounds selectors must be unique within a state.');
    }
  }
  return result;
}

export async function runInteractions(page: Page, input: Partial<InteractionPlan>, policy: Policy, checkPage: InspectPage, createVisibility: () => Visibility, identityAttribute?: PageCheckOptions['identityAttribute']): Promise<InteractionReport> {
  const plan = validateInteractions(input);
  const identity = identityAttribute && trackInteractionIdentity(page, identityAttribute);
  try { return await inspectInteractions(page, plan, policy, checkPage, createVisibility, identity); }
  finally { await identity?.dispose(); }
}

async function inspectInteractions(page: Page, plan: InteractionPlan, policy: Policy, checkPage: InspectPage, createVisibility: () => Visibility, identity?: ReturnType<typeof trackInteractionIdentity>): Promise<InteractionReport> {
  const findings: Finding[] = [], suppressed: SuppressedFinding[] = [], checks: InteractionCheck[] = [], states: StateReport[] = [];
  const selectors = plan.focus.map(x => x.selector).concat(plan.buttons.flatMap(x => [x.selector, x.outcome]), plan.tooltips.flatMap(x => x.tooltip === undefined ? [x.trigger] : [x.trigger, x.tooltip]), plan.dialogs.flatMap(x => [x.open, x.dialog, x.close, x.returnFocus].filter((value): value is string => !!value)));
  await page.evaluate(selectors => selectors.forEach(selector => document.querySelector(selector)), selectors);
  const target = async (selector: string, track = true) => {
    const locator = page.locator(selector);
    if (await locator.count() !== 1) throw new Error(`Interaction selector must match one element: ${selector}`);
    if (!await locator.evaluate(el => el.getRootNode() === document)) throw new Error(`Interaction selector must name an element in the main document: ${selector}`);
    if (track) await identity?.track(selector);
    return locator;
  };
  const recordFor = (interaction?: string): RecordCheck => async (rule, selector, passed, actual, expected, fix, details = {}) => {
    const status = details.status || (passed ? 'passed' : 'failed');
    checks.push({ rule, selector, status, ...details });
    if (passed) return;
    const locator = page.locator(selector);
    const exception = await locator.count() === 1 ? await locator.evaluate((el, { exceptions, rule }) => exceptions.find(e => e.rules.includes(rule) && el.matches(e.selector)), { exceptions: policy.exceptions, rule }) : null;
    if (exception) { suppressed.push({ rule, selector, reason: exception.reason }); return; }
    const elementKey = await identity?.key(selector);
    const relatedSelector = identity && (details.relatedSelector ?? details.focusSelector ?? details.outcomeSelector);
    const relatedElementKey = relatedSelector ? await identity?.key(relatedSelector) : undefined;
    findings.push(finding(rule, selector, actual ?? '', expected, fix, {
      documentUrl: page.url(), framePath: 'main', category: rule === 'icon-button-tooltip' || rule === 'layout-stability' ? 'design' : 'accessibility',
      ...details, status, ...(elementKey ? { elementKey } : {}), ...(relatedSelector ? { relatedSelector } : {}),
      ...(relatedElementKey ? { relatedElementKey } : {}), ...(identity && interaction ? { interaction } : {}),
    }));
  };
  const wait: Wait = async (fn, argument) => {
    try { await page.waitForFunction(fn, argument, { timeout: plan.timeout }); return true; }
    catch (error) { if (!(error instanceof Error) || error.name !== 'TimeoutError') throw error; return false; }
  };
  const matchesContent = (input: { selector: string; expected: boolean; expectedText?: string }, createVisibility: () => Visibility) => {
    const { selector, expected, expectedText } = input;
    const elements = document.querySelectorAll(selector);
    if (elements.length > 1) throw new Error(`Interaction selector must match at most one element: ${selector}`);
    return createVisibility().hasVisibleContent(elements[0]) === expected &&
      (expectedText === undefined || elements[0]?.textContent?.trim() === expectedText);
  };
  // Serialize the visibility helper with the predicate so polling can resume in the next document.
  const contentPredicate = new Function('input', `return (${matchesContent.toString()})(input, (${createVisibility.toString()}));`) as
    (input: Parameters<typeof matchesContent>[0]) => boolean;
  const contentState = (selector: string, expected: boolean, expectedText?: string) =>
    wait(contentPredicate, { selector, expected, expectedText });
  const shown = (selector: string) => contentState(selector, true);
  const hidden = (selector: string) => contentState(selector, false);
  const focused = (locator: Locator) => locator.evaluate(el => el === document.activeElement);
  const inspect = async (name: string, scope?: PageCheckOptions['scope']) => {
    let result: PageReport;
    try { result = await checkPage(page, policy, scope); }
    catch (error) { throw new Error(`State "${name}" could not be checked: ${error instanceof Error ? error.message : String(error)}`, { cause: error }); }
    const viewport = page.viewportSize() ?? undefined;
    states.push({ name, url: page.url(), ...result, ...(viewport ? { viewport } : {}) });
    findings.push(...result.findings.map(item => ({ ...item, state: name, ...(viewport ? { viewport } : {}) })));
    suppressed.push(...result.suppressed.map(item => ({ ...item, state: name })));
  };
  const reach = async (locator: Locator) => {
    for (let step = 0; step < plan.maxTabStops; step++) {
      await page.keyboard.press('Tab');
      if (await focused(locator)) return true;
    }
    return false;
  };
  // Describe only the focus styles that paint pixels. A changed value that paints nothing is not an indicator.
  const signature = (locator: Locator) => locator.evaluate(el => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    const context = canvas.getContext('2d');
    const paints = (color: string) => {
      if (!context) return false;
      context.clearRect(0, 0, 1, 1);
      context.fillStyle = 'transparent';
      context.fillStyle = color;
      context.fillRect(0, 0, 1, 1);
      return context.getImageData(0, 0, 1, 1).data[3] > 0;
    };
    type Box = { left: number; top: number; right: number; bottom: number };
    const grow = (box: Box, amount: number, x = 0, y = 0): Box => ({ left: box.left + x - amount, top: box.top + y - amount, right: box.right + x + amount, bottom: box.bottom + y + amount });
    // Intersect the overflow and paint clips of the ancestors that can clip the element.
    const clip: Box = { left: -Infinity, top: -Infinity, right: Infinity, bottom: Infinity };
    let position = getComputedStyle(el).position;
    let block: Element | null = ['absolute', 'fixed'].includes(position) ? (el as HTMLElement).offsetParent ?? document.documentElement : null;
    for (let node = position === 'fixed' && !(el as HTMLElement).offsetParent ? null : el.parentElement; node && node !== document.body && node !== document.documentElement; node = node.parentElement) {
      if (block && node !== block) continue;
      const style = getComputedStyle(node);
      if (!['inline', 'contents'].includes(style.display)) {
        const paint = /paint|strict|content/.test(style.contain);
        const bounds = node.getBoundingClientRect();
        // Client sizes are rounded to whole pixels, so use the fractional box minus borders and scrollbars.
        const [borderTop, borderRight, borderBottom, borderLeft] = ['top', 'right', 'bottom', 'left'].map(side => parseFloat(style.getPropertyValue(`border-${side}-width`)) || 0);
        const html = node as HTMLElement;
        const scrollbar = (value: number) => value >= 2 ? value : 0;
        const scrollX = scrollbar(html.offsetWidth - node.clientWidth - borderLeft - borderRight), scrollY = scrollbar(html.offsetHeight - node.clientHeight - borderTop - borderBottom);
        const left = bounds.left + borderLeft, top = bounds.top + borderTop, width = bounds.width - borderLeft - borderRight - scrollX, height = bounds.height - borderTop - borderBottom - scrollY;
        const margin = parseFloat(style.overflowClipMargin) || 0;
        for (const [axis, overflow] of [['x', style.overflowX], ['y', style.overflowY]] as const) {
          if (overflow === 'visible' && !paint) continue;
          const extra = overflow === 'clip' || overflow === 'visible' ? margin : 0;
          if (axis === 'x') { clip.left = Math.max(clip.left, left - extra); clip.right = Math.min(clip.right, left + width + extra); }
          else { clip.top = Math.max(clip.top, top - extra); clip.bottom = Math.min(clip.bottom, top + height + extra); }
        }
      }
      position = style.position;
      if (position === 'fixed' && !(node as HTMLElement).offsetParent) break;
      block = ['absolute', 'fixed'].includes(position) ? (node as HTMLElement).offsetParent ?? document.documentElement : null;
    }
    // A ring paints between its outer and inner edges. It is visible when part of that area is inside the clip.
    // A partly clipped ring is still visible.
    const unclipped = (outer: Box, inner: Box | null) => {
      const left = Math.max(outer.left, clip.left), right = Math.min(outer.right, clip.right);
      const top = Math.max(outer.top, clip.top), bottom = Math.min(outer.bottom, clip.bottom);
      // Ignore subpixel slivers that rounding can leave at a clip edge.
      if (right - left < 0.5 || bottom - top < 0.5) return false;
      return !inner || left < inner.left - 0.5 || right > inner.right + 0.5 || top < inner.top - 0.5 || bottom > inner.bottom + 0.5;
    };
    const box = el.getBoundingClientRect();
    return [null, '::before', '::after'].map(pseudo => {
      const style = getComputedStyle(el, pseudo);
      // Pseudo-element geometry is not measured, so only the element's own ring is checked against clips.
      const own = pseudo === null;
      if (!own && ['none', 'normal'].includes(style.content)) return null;
      const shadows = style.boxShadow.split(/,(?![^()]*\))/).map(shadow => shadow.trim()).filter(shadow => {
        const color = shadow.match(/[a-z][\w-]*\([^)]*\)/i)?.[0];
        const lengths = (shadow.replace(color ?? '', '').match(/-?(?:\d*\.)?\d+(?:e[+-]?\d+)?px/gi) ?? []).map(parseFloat);
        if (!color || !lengths.some(length => length !== 0) || !paints(color)) return false;
        const [x = 0, y = 0, blur = 0, spread = 0] = lengths;
        if (!own) return true;
        return /\binset\b/.test(shadow) ? unclipped(box, null) : unclipped(grow(box, spread + blur, x, y), box);
      });
      const outlineWidth = parseFloat(style.outlineWidth), outlineOffset = parseFloat(style.outlineOffset) || 0;
      const outline = style.outlineStyle !== 'none' && outlineWidth > 0 && paints(style.outlineColor) && (!own || unclipped(grow(box, outlineOffset + outlineWidth), grow(box, outlineOffset)))
        ? `${style.outlineStyle} ${style.outlineWidth} ${style.outlineColor}` : '';
      // A border side paints only with a nonzero width and a visible style.
      const border = (['Top', 'Right', 'Bottom', 'Left'] as const).map(side => {
        const width = style.getPropertyValue(`border-${side.toLowerCase()}-width`), lineStyle = style.getPropertyValue(`border-${side.toLowerCase()}-style`), color = style.getPropertyValue(`border-${side.toLowerCase()}-color`);
        return parseFloat(width) > 0 && !['none', 'hidden'].includes(lineStyle) && paints(color) ? `${width} ${lineStyle} ${color}` : '';
      }).join('|');
      // Text color and decoration paint only on text. Inline SVG icons often use currentColor.
      const text = own
        ? Boolean(el.textContent?.trim() || el.querySelector('svg') || (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) && (el.value || el.placeholder) || el instanceof HTMLSelectElement)
        : /"[^"]*[^\s"][^"]*"|counters?\(|attr\(/.test(style.content);
      return { outline, shadows, border, background: paints(style.backgroundColor) ? style.backgroundColor : '', text: text ? `${style.color} ${style.textDecorationLine}` : '' };
    });
  });
  for (const [index, item] of plan.focus.entries()) {
    const record = recordFor('focus[' + index + ']');
    const locator = await target(item.selector);
    await locator.evaluate(el => (el as HTMLElement).blur());
    const before = await signature(locator);
    const reachable = await reach(locator);
    await record('keyboard-operation', item.selector, reachable, 'not reached by Tab within the configured limit', 'the planned control to receive keyboard focus', 'Review the tab order, configured limit, and keyboard navigation.', { phase: 'tab-reachability', ...(reachable ? {} : { status: 'unresolved' }) });
    if (!reachable) { await inspect(`focus[${index}]: unreachable`); continue; }
    const after = await signature(locator);
    const indicator = after.some((state, index) => {
      if (!state) return false;
      const prior = before[index];
      return (state.outline !== '' && state.outline !== prior?.outline) || (state.shadows.length > 0 && JSON.stringify(state.shadows) !== JSON.stringify(prior?.shadows ?? [])) ||
        (['border', 'background', 'text'] as const).some(key => state[key] !== (prior?.[key] ?? (key === 'border' ? '|||' : '')));
    });
    await record('focus-visible', item.selector, indicator, 'no focus indicator detected in the computed styles', 'a visible keyboard focus indicator', 'Add a clear :focus-visible style. Review custom indicators that the checker cannot measure.', { ...(indicator ? {} : { status: 'unresolved' }), phase: 'keyboard-focus' });
    const exposure = await locator.evaluate(el => {
      const rect = el.getBoundingClientRect();
      const left = Math.max(0, rect.left), top = Math.max(0, rect.top), right = Math.min(innerWidth, rect.right), bottom = Math.min(innerHeight, rect.bottom);
      if (left >= right || top >= bottom) return { status: 'failed' as const, actual: 'focused control is outside the viewport' };
      const points = [[left + 1, top + 1], [right - 1, top + 1], [left + 1, bottom - 1], [right - 1, bottom - 1], [(left + right) / 2, (top + bottom) / 2]];
      // Hit testing omits painted layers with pointer-events:none.
      const overrides = [...document.querySelectorAll<HTMLElement | SVGElement>('*')].filter(node => node.style && getComputedStyle(node).pointerEvents === 'none').map(node => ({ node, style: node.getAttribute('style') }));
      try {
        for (const { node } of overrides) node.style.setProperty('pointer-events', 'auto', 'important');
        const covers: Element[] = [];
        for (const [x, y] of points) {
          let uncertain = false;
          for (const node of document.elementsFromPoint(x, y)) {
            // A transparent control, such as a styled native checkbox, is not covered by itself.
            if (node === el || el.contains(node)) {
              if (!uncertain) return { status: 'passed' as const };
              break;
            }
            let hidden = false, effects = false;
            for (let ancestor: Element | null = node; ancestor; ancestor = ancestor.parentElement) {
              const style = getComputedStyle(ancestor);
              hidden ||= parseFloat(style.opacity) === 0;
              effects ||= parseFloat(style.opacity) !== 1 || style.filter !== 'none' || style.backdropFilter !== 'none' || style.mixBlendMode !== 'normal' || style.clipPath !== 'none' || style.maskImage !== 'none' || style.transform !== 'none';
            }
            if (hidden) continue;
            const style = getComputedStyle(node);
            const textClip = style.backgroundClip.split(',').some(value => value.trim() === 'text');
            const pseudo = ['::before', '::after'].some(pseudo => !['none', 'normal', '""'].includes(getComputedStyle(node, pseudo).content));
            if (node.contains(el)) { uncertain ||= pseudo; continue; }
            if (!effects && !textClip && /^rgb\(/.test(style.backgroundColor) && style.borderRadius === '0px') {
              covers.push(node);
              break;
            }
            const clear = (['transparent', 'rgba(0, 0, 0, 0)'].includes(style.backgroundColor) || textClip && !node.childNodes.length) && style.backgroundImage === 'none' && style.boxShadow === 'none' && style.outlineStyle === 'none' && ['borderTopWidth', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth'].every(key => style[key as keyof CSSStyleDeclaration] === '0px') && !pseudo && ![...node.childNodes].some(child => child.nodeType === Node.TEXT_NODE && child.textContent?.trim()) && !node.matches('img,svg,canvas,video,iframe,input,textarea,select');
            uncertain ||= effects || !clear;
          }
        }
        const cover = covers[0];
        if (covers.length === points.length && covers.every(node => node === cover)) {
          const box = cover.getBoundingClientRect();
          if (box.left <= rect.left && box.top <= rect.top && box.right >= rect.right && box.bottom >= rect.bottom) return { status: 'failed' as const, actual: 'an opaque element covers the focused control' };
        }
        return { status: 'unresolved' as const, actual: 'painted focus coverage needs review' };
      } finally {
        // This measurement is synchronous, so no user action runs during the overrides.
        for (const { node, style } of overrides) {
          if (style === null) node.removeAttribute('style'); else node.setAttribute('style', style);
        }
      }
    });
    await record('focus-obscured', item.selector, exposure.status === 'passed', exposure.actual, 'the focused control to remain visible', 'Keep focused controls in view and clear of sticky bars and overlays.', { status: exposure.status, phase: 'keyboard-focus' });
    await inspect(`focus[${index}]: keyboard focus`);
  }
  const linkedTooltip = ({ trigger, visibility }: { trigger: string; visibility: Visibility }) => {
    const element = document.querySelector(trigger);
    const ids = new Set((element?.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(Boolean));
    const visibleTips = [...ids].flatMap(id => {
      const selector = `#${CSS.escape(id)}`;
      const tips = document.querySelectorAll(selector);
      const tip = tips[0];
      return tips.length === 1 && tip.getAttribute('role') === 'tooltip' && tip.textContent?.trim() &&
        visibility.hasVisibleContent(tip) ? [selector] : [];
    });
    return visibleTips.length === 1 ? visibleTips[0] : null;
  };
  const getLinkedTooltip = async (trigger: string, waitUntilOpen: boolean) => {
    const visibility = await page.evaluateHandle<Visibility>(`(${createVisibility.toString()})()`);
    try {
      const input = { trigger, visibility };
      if (!waitUntilOpen) return await page.evaluate(linkedTooltip, input);
      let result: import('playwright').JSHandle<string | null>;
      try { result = await page.waitForFunction(linkedTooltip, input, { timeout: plan.timeout }); }
      catch (error) { if (!(error instanceof Error) || error.name !== 'TimeoutError') throw error; return null; }
      try { return await result.jsonValue(); }
      finally { await result.dispose(); }
    } finally { await visibility.dispose(); }
  };
  for (const [index, item] of plan.tooltips.entries()) {
    const record = recordFor('tooltips[' + index + ']');
    const trigger = await target(item.trigger);
    const leaveHover = async () => {
      await page.mouse.move(-1, -1);
      if (item.tooltip !== undefined) return;
      // Hoverable tooltips can wait for a pointer move in the document after pointer leave.
      const point = await trigger.evaluate(async el => {
        await new Promise<number>(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        const points = [[1, 1], [innerWidth - 2, 1], [1, innerHeight - 2], [innerWidth - 2, innerHeight - 2]];
        return points.find(([x, y]) => {
          const target = document.elementFromPoint(x, y);
          return target && !el.contains(target) &&
            !target.closest('a, button, input, select, textarea, [tabindex], [role], [title], [aria-describedby], [data-ui-tooltip]');
        });
      });
      if (point) await page.mouse.move(point[0], point[1]);
    };
    await leaveHover();
    await trigger.evaluate(el => (el as HTMLElement).blur());
    const openTooltip = async () => item.tooltip === undefined
      ? getLinkedTooltip(item.trigger, true)
      : await shown(item.tooltip) ? item.tooltip : null;
    const alreadyOpen = item.tooltip === undefined
      ? Boolean(await getLinkedTooltip(item.trigger, false))
      : !await hidden(item.tooltip);
    if (alreadyOpen) {
      await record('icon-button-tooltip', item.trigger, false, 'tooltip is already visible before hover or focus', 'a tooltip that opens for its trigger', 'Use the tooltip open state or use a visible text label.', { phase: 'tooltip-baseline' });
      continue;
    }
    await trigger.hover({ timeout: plan.timeout });
    let hoverTip = await openTooltip();
    const linked = item.tooltip === undefined ? Boolean(hoverTip) : await trigger.evaluate((el, selector) => {
      const tip = document.querySelector(selector);
      const ids = `${el.getAttribute('aria-describedby') || ''} ${el.getAttribute('data-ui-tooltip') || ''}`.split(/\s+/);
      return tip?.getAttribute('role') === 'tooltip' && tip?.textContent?.trim() && tip?.id && ids.includes(tip?.id);
    }, item.tooltip);
    await record('icon-button-tooltip', item.trigger, !!linked, 'tooltip has no text, role, or trigger reference', 'a linked role="tooltip" element with text', 'Connect the text tooltip to its trigger.', { phase: 'tooltip-link' });
    await record('icon-button-tooltip', item.trigger, Boolean(hoverTip), item.tooltip === undefined ? 'no linked text tooltip appeared on hover' : 'tooltip did not appear on hover', 'a text tooltip on hover', 'Show the tooltip on pointer hover.', { phase: 'hover' });
    await inspect(`tooltips[${index}]: hover`);
    const resize = async (viewport: Policy['viewports'][number]) => {
      await page.setViewportSize(viewport);
      await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    };
    const originalViewport = page.viewportSize();
    if (hoverTip && originalViewport) {
      try {
        for (const viewport of policy.viewports) {
          if (viewport.width === originalViewport.width && viewport.height === originalViewport.height) continue;
          await resize(originalViewport);
          await leaveHover();
          await trigger.hover({ timeout: plan.timeout });
          const reopened = await openTooltip();
          if (!reopened) {
            await record('icon-button-tooltip', item.trigger, false, 'tooltip did not reopen before resize', 'an open tooltip before the resize check', 'Show the tooltip on hover.', { phase: 'tooltip-resize', status: 'unresolved' });
            continue;
          }
          hoverTip = reopened;
          await resize(viewport);
          await inspect(`tooltips[${index}]: resize ${viewport.width}×${viewport.height}`);
        }
      } finally { await resize(originalViewport); }
    }

    await leaveHover();
    const hoverSelector = item.tooltip ?? hoverTip;
    const reset = !hoverSelector || await hidden(hoverSelector);
    const reachable = await reach(trigger);
    await record('keyboard-operation', item.trigger, reachable, 'tooltip trigger was not reached within the configured Tab limit', 'a keyboard-reachable tooltip trigger', 'Review the tab order, configured limit, and keyboard navigation.', { phase: 'tooltip-tab', ...(reachable ? {} : { status: 'unresolved' }) });
    const focusTip = reset && reachable ? await openTooltip() : null;
    await record('icon-button-tooltip', item.trigger, Boolean(focusTip), reset ? 'tooltip did not appear on keyboard focus' : 'hover tooltip did not reset before the focus check', 'a text tooltip on keyboard focus', 'Show the tooltip for keyboard focus and clear its hover state.', { phase: 'focus', ...(!reset || !reachable ? { status: 'unresolved' } : {}) });
    await inspect(`tooltips[${index}]: keyboard focus`);
    if (focusTip) {
      const visibility = await page.evaluateHandle<Visibility>(`(${createVisibility.toString()})()`);
      try {
        const beforeEscape = await page.evaluateHandle(({ visibility, selector }) => ({
          tooltip: document.querySelector(selector),
          tooltips: [...document.querySelectorAll('[role="tooltip"]')].filter(visibility.hasVisibleContent),
        }), { visibility, selector: focusTip });
        try {
          await page.keyboard.press('Escape');
          const dismissed = await wait(({ before, visibility }) => !visibility.hasVisibleContent(before.tooltip),
            { before: beforeEscape, visibility }) && await hidden(focusTip) &&
            (item.tooltip !== undefined || !await getLinkedTooltip(item.trigger, false));
          const replacement = item.tooltip === undefined && await page.evaluate(({ before, visibility, trigger }) => {
            const current = document.querySelector(trigger);
            const otherOwners = [...document.querySelectorAll('[aria-describedby], [data-ui-tooltip]')]
              .filter(el => el !== current && visibility.hasVisibleContent(el));
            return [...document.querySelectorAll('[role="tooltip"]')].some(el => {
              if (before.tooltips.includes(el) || !visibility.hasVisibleContent(el)) return false;
              if (!el.id || document.querySelectorAll(`#${CSS.escape(el.id)}`).length !== 1) return true;
              return !otherOwners.some(owner => owner !== el && !el.contains(owner) &&
                `${owner.getAttribute('aria-describedby') ?? ''} ${owner.getAttribute('data-ui-tooltip') ?? ''}`.split(/\s+/).includes(el.id));
            });
          }, { before: beforeEscape, visibility, trigger: item.trigger });
          const uncertain = dismissed && replacement;
          await record('icon-button-tooltip', item.trigger, dismissed && !replacement,
            uncertain ? 'a new unlinked tooltip is visible after Escape' : 'tooltip remained visible after Escape',
            'Escape to dismiss the tooltip', 'Close the tooltip on Escape without moving focus.',
            { phase: 'escape', ...(uncertain ? { status: 'unresolved' } : {}) });
          await record('keyboard-operation', item.trigger, await focused(trigger), 'Escape moved focus away from the tooltip trigger', 'focus to stay on the tooltip trigger', 'Dismiss the tooltip without moving focus.', { phase: 'tooltip-escape-focus' });
          await inspect(`tooltips[${index}]: Escape`);
        } finally { await beforeEscape.dispose(); }
      } finally { await visibility.dispose(); }
    }
    await trigger.evaluate(el => (el as HTMLElement).blur());
  }
  for (const [index, item] of plan.buttons.entries()) {
    const record = recordFor('buttons[' + index + ']');
    const button = await target(item.selector);
    const reached = await reach(button);
    await record('keyboard-operation', item.selector, reached, 'button was not reached within the configured Tab limit', 'a keyboard-reachable button', 'Review the tab order, configured limit, and keyboard navigation.', { phase: item.key, ...(reached ? {} : { status: 'unresolved' }) });
    if (!reached) continue;
    const matches = ({ selector, text }: { selector: string; text: string }) => {
      const elements = document.querySelectorAll(selector);
      if (elements.length > 1) throw new Error(`Button outcome must match one element: ${selector}`);
      return elements[0]?.textContent?.trim() === text;
    };
    const witness = { selector: item.outcome, text: item.expectedText };
    if (await page.evaluate(matches, witness)) throw new Error(`Button outcome already matches before activation: ${item.outcome}`);
    if (identity && await page.locator(item.outcome).count() === 1) await identity.track(item.outcome);
    await page.keyboard.press(item.key);
    const activated = await wait(matches, witness);
    await record('keyboard-operation', item.selector, activated, `${item.key} did not produce the declared result`, `${item.key} to produce text "${item.expectedText}" at ${item.outcome}`, 'Handle the keyboard action or use a native button.', { phase: item.key, outcomeSelector: item.outcome });
    await inspect(`buttons[${index}]: ${item.key}`);
  }
  for (const [index, item] of plan.dialogs.entries()) {
    const opener = await target(item.open);
    const returnSelector = item.returnFocus || item.open;
    for (const closeMethod of ['button', 'Escape']) {
      const record = recordFor('dialogs[' + index + ']: ' + closeMethod);
      await opener.click({ timeout: plan.timeout });
      const opened = await shown(item.dialog);
      await identity?.track(item.dialog);
      if (!opened) {
        await record('dialog-focus', item.dialog, false, 'dialog did not open', 'the planned dialog to open', 'Correct the open action or interaction selectors.', { phase: 'open' });
        break;
      }
      const inside = (selector: string) => document.querySelector(selector)?.contains(document.activeElement);
      await record('dialog-focus', item.dialog, await wait(inside, item.dialog), 'focus stayed outside the open dialog', 'focus to enter the dialog', 'Move focus into the dialog when it opens.', { phase: 'entry' });
      await inspect(`dialogs[${index}]: open for ${closeMethod}`);
      for (const key of ['Tab', 'Shift+Tab']) {
        const seen = new Set<number>();
        let status: Status = 'unresolved';
        for (let step = 0; step < plan.maxTabStops; step++) {
          await page.keyboard.press(key);
          if (!await page.evaluate(inside, item.dialog)) {
            const browserFocus = await page.evaluate(() => !document.hasFocus() && document.activeElement === document.body);
            if (browserFocus) continue;
            status = 'failed'; break;
          }
          const position = await page.evaluate(() => [...document.querySelectorAll('*')].indexOf(document.activeElement!));
          if (seen.has(position)) { status = 'passed'; break; }
          seen.add(position);
        }
        await record('dialog-focus', item.dialog, status === 'passed', status === 'failed' ? `${key} moved focus outside the modal` : 'focus cycle exceeded the configured limit', 'keyboard focus to stay inside the modal', 'Contain Tab and Shift+Tab inside the modal.', { status, phase: key });
      }
      if (closeMethod === 'Escape') await page.keyboard.press('Escape');
      else await (await target(item.close)).click({ timeout: plan.timeout });
      const closed = await hidden(item.dialog);
      await record('dialog-focus', item.dialog, closed, `${closeMethod} did not close the modal`, 'the close action to close the modal', 'Connect the close action and handle Escape.', { phase: `close-${closeMethod}` });
      if (!closed) { await inspect(`dialogs[${index}]: close with ${closeMethod}`); break; }
      const returned = await wait((selector: string) => document.querySelector(selector) === document.activeElement, returnSelector);
      await record('dialog-focus', returnSelector, returned, 'focus did not return to the planned control', 'focus to return to the opener or declared workflow target', 'Restore focus when the modal closes.', { phase: `return-${closeMethod}` });
      await inspect(`dialogs[${index}]: close with ${closeMethod}`);
    }
  }
  await runWidgets(page, plan, { target, recordFor, wait, reach, shown, hidden, inspect, createVisibility });
  const record = recordFor();
  const settleBounds = async (phase: 'before' | 'after') => {
    try {
      const settled = await page.waitForFunction(async () => {
        await document.fonts.ready;
        await new Promise<number>(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        return true;
      }, undefined, { timeout: plan.timeout });
      await settled.dispose();
    } catch (error) {
      if (!(error instanceof Error) || error.name !== 'TimeoutError') throw error;
      throw new Error(`Timeout waiting for fonts and layout ${phase} the action.`, { cause: error });
    }
  };
  const measureBounds = async (selector: string, track: boolean) => {
    const locator = await target(selector, track);
    const visibility = await page.evaluateHandle<Visibility>(`(${createVisibility.toString()})()`);
    try {
      if (!await locator.evaluate((el, visibility) => visibility.visible(el), visibility)) return null;
      return await locator.boundingBox({ timeout: plan.timeout });
    } finally { await visibility.dispose(); }
  };
  for (const item of plan.states) {
    try {
      await page.evaluate(selectors => selectors.forEach(selector => document.querySelector(selector)),
        [item.selector, item.ready.selector, ...(item.scope ?? []), ...(item.stableBounds ?? []).map(entry => entry.selector)]);
      const locator = await target(item.selector);
      if (item.stableBounds) await settleBounds('before');
      const before = await Promise.all((item.stableBounds ?? []).map(async entry => {
        const bounds = await measureBounds(entry.selector, true);
        if (!bounds?.width || !bounds.height) throw new Error(`Stable bounds element must be visible before the action: ${entry.selector}`);
        return { entry, bounds };
      }));
      if (item.action === 'fill') await locator.fill(item.value, { timeout: plan.timeout });
      else if (item.action === 'press') await locator.press(item.key, { timeout: plan.timeout });
      else await locator[item.action]({ timeout: plan.timeout });
      const ready = page.locator(item.ready.selector);
      if (await ready.count() > 1) throw new Error(`Ready selector must match at most one element: ${item.ready.selector}`);
      if (!await contentState(item.ready.selector, item.ready.state !== 'hidden', item.ready.expectedText))
        throw new Error(item.ready.expectedText === undefined ? 'Timeout waiting for the ready element.' : 'Ready text did not match.');
      if (await ready.count() > 1) throw new Error(`Ready selector must match at most one element: ${item.ready.selector}`);
      if (await ready.count() === 1) await target(item.ready.selector, false);
      if (before.length) await settleBounds('after');
      for (const { entry, bounds } of before) {
        const { selector, properties = ['width', 'height'], tolerance = 1 } = entry;
        const matches = await page.locator(selector).count();
        const after = matches ? await measureBounds(selector, false) : null;
        const measurable = after && after.width > 0 && after.height > 0;
        const changes = measurable ? properties.filter(key => Math.abs(after[key] - bounds[key]) > tolerance) : [];
        const actual = measurable ? changes.map(key => `${key} changed from ${Number(bounds[key].toFixed(3))}px to ${Number(after[key].toFixed(3))}px`).join(', ') : 'element disappeared after the action';
        await record('layout-stability', selector, Boolean(measurable && !changes.length), actual,
          `${properties.join(', ')} to change by at most ${tolerance}px`,
          'Reserve space for changing content or keep the measured element anchored.',
          { state: item.name, phase: 'stable-bounds', ...(page.viewportSize() ? { viewport: page.viewportSize()! } : {}) });
      }
    } catch (error) { throw new Error(`State "${item.name}" could not be checked: ${error instanceof Error ? error.message : String(error)}`, { cause: error }); }
    await inspect(item.name, item.scope);
  }
  return { findings, suppressed, checks, states };
}
