import type { Page, Frame, JSHandle } from 'playwright';
import type { Policy, PageReport, InteractionPlan, InteractionReport, CheckOptions, PageCheckOptions, UrlReport, PageTools, Finding, SuppressedFinding, Visibility } from './types.js';
import policyDefaults from '../ui-policy.json' with { type: 'json' };
export type * from './types.js';
import { launchBrowser, openPage, waitForPageLayout, waitForSlides } from './browser.js';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { audit } from './audit.js';
import { auditAccessibility } from './accessibility.js';
import { finding, summarizeFindings } from './report.js';
export { summarizeFindings } from './report.js';
import { runInteractions, validateInteractions } from './interactions.js';
import { createVisibility } from './visibility.js';
import { scanTooltips } from './tooltip-scan.js';
import { svgTextContrast } from './svg-contrast.js';
import { findTextOverlaps } from './text-overlap.js';
import { measureTextContrast } from './pixel-contrast.js';

// Load the module export without assigning the app's global property.
const engineFile = readFileSync(fileURLToPath(import.meta.resolve('axe-core/axe.min.js')), 'utf8');
// Keep the engine out of the page's global object.
const engineSource = engineFile.replace('window.axe=axe', 'void 0');
if (engineSource === engineFile) throw new Error('The accessibility engine export could not be isolated.');
// A slow page can reach its time limit during the last captures. All other checks are then complete, so wait a short time for the captures to end.
const defaultPageTimeout = 15000, captureGrace = 5000;

// Chromium stores a text with other characters at double size, and then sends and reads each character more slowly.
// An escape after a backslash has another meaning, so leave a source with that combination unchanged.
const ascii = (source: string) => /\\[^\0-\x7f]/.test(source) ? source
  : source.replace(/[^\0-\x7f]/g, char => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`);
let tools: string | undefined;
const toolSource = () => tools ??= ascii(`({
  contrast: (() => { const module = { exports: {} }; const define = undefined; ${engineSource}\n return module.exports; })(),
  accessibility: (${auditAccessibility.toString()}),
  format: (${finding.toString()}),
  createVisibility: (${createVisibility.toString()}),
  audit: (${audit.toString()})
})`);

// The tools are large, so keep them in the document for the next check. A navigation removes them.
const idleTools = new WeakMap<Frame, JSHandle<PageTools>>();

async function takeTools(page: Page | Frame, frame: Frame): Promise<JSHandle<PageTools>> {
  const idle = idleTools.get(frame);
  // Checks that overlap must not share an engine, because a run changes its state.
  idleTools.delete(frame);
  if (idle) {
    try { await idle.evaluate(tools => tools.contrast.reset()); return idle; }
    catch { await idle.dispose(); /* The document was replaced. */ }
  }
  return page.evaluateHandle<PageTools>(toolSource());
}

export const ruleIds = ['font-family', 'font-size', 'copy', 'broken-text', 'control-size', 'control-gap', 'control-inset', 'control-content-gap', 'content-inset', 'icon-size', 'image-framing', 'layout-gap', 'layout-separation', 'layout-alignment', 'layout-stability', 'tabular-numbers', 'numeric-alignment', 'nested-radius', 'root-background', 'horizontal-overflow', 'viewport-bounds', 'content-clipping', 'content-overflow', 'text-overlap', 'text-contrast', 'font-loading', 'image-loading', 'image-distortion', 'accessible-name', 'form-label', 'aria-reference', 'label-consistency', 'control-state', 'keyboard-operation', 'focus-visible', 'focus-obscured', 'dialog-focus', 'icon-button-tooltip', 'native-tooltip-conflict', 'target-size'] as const;
export const defaultPolicy: Policy = { ...policyDefaults, colorSchemes: policyDefaults.colorSchemes.map(scheme => { if (scheme !== 'light' && scheme !== 'dark') throw new Error('Invalid default color scheme.'); return scheme; }) };

export function validatePolicy(input: unknown = {}): Policy {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Policy must be an object.');
  const policy = { ...structuredClone(defaultPolicy), ...input } as Policy;
  for (const key of Object.keys(input)) if (!(key in defaultPolicy)) throw new Error(`Unknown policy field: ${key}`);
  const strings = (value: unknown, name: string, nonempty = true) => {
    if (!Array.isArray(value) || (nonempty && !value.length) || [...value].some((v: unknown) => typeof v !== 'string' || !v.trim())) throw new Error(`${name} must be a list of nonempty strings.`);
  };
  const positive = (value: number, name: string) => { if (!Number.isFinite(value) || value <= 0) throw new Error(`${name} must be a positive number.`); };
  strings(policy.fonts, 'fonts'); strings(policy.bannedCopy, 'bannedCopy', false);
  if (!Array.isArray(policy.fontSizes) || !policy.fontSizes.length) throw new Error('fontSizes must be a nonempty list.');
  for (const n of policy.fontSizes) positive(n, 'fontSizes');
  if (!Array.isArray(policy.typeRules)) throw new Error('typeRules must be a list.');
  for (const rule of policy.typeRules) {
    if (!rule || Object.keys(rule).some(k => !['selector', 'sizes'].includes(k)) || typeof rule.selector !== 'string' || !rule.selector.trim() || !Array.isArray(rule.sizes) || !rule.sizes.length) throw new Error('Each type rule needs a selector and a nonempty size list.');
    for (const n of rule.sizes) positive(n, 'typeRules sizes');
  }
  positive(policy.minControlSize, 'minControlSize'); positive(policy.minControlGap, 'minControlGap');
  if (!Array.isArray(policy.controlSizeRules)) throw new Error('controlSizeRules must be a list.');
  for (const rule of policy.controlSizeRules) {
    if (!rule || Object.keys(rule).some(k => !['selector', 'minSize', 'minViewportWidth', 'maxViewportWidth'].includes(k)) || typeof rule.selector !== 'string' || !rule.selector.trim()) throw new Error('Each control size rule needs a selector and minSize.');
    positive(rule.minSize, 'control size rule minSize');
    for (const key of ['minViewportWidth', 'maxViewportWidth'] as const) {
      if (rule[key] !== undefined && (!Number.isInteger(rule[key]) || rule[key] < 1 || rule[key] > 10000)) throw new Error('Control size rule viewport bounds must be integers from 1 to 10000.');
    }
    if ((rule.minViewportWidth ?? 1) > (rule.maxViewportWidth ?? 10000)) throw new Error('Control size rule viewport bounds must be in increasing order.');
  }
  if (!Array.isArray(policy.controlGapRules)) throw new Error('controlGapRules must be a list.');
  for (const rule of policy.controlGapRules) {
    if (!rule || typeof rule !== 'object' || Array.isArray(rule) || Object.keys(rule).some(key => !['selector', 'minGap'].includes(key)) ||
        typeof rule.selector !== 'string' || !rule.selector.trim() || !Number.isFinite(rule.minGap) || rule.minGap < 0)
      throw new Error('Each control gap rule needs a selector and a finite nonnegative minGap.');
  }
  if (!Array.isArray(policy.contentInsetRules)) throw new Error('contentInsetRules must be a list.');
  for (const rule of policy.contentInsetRules) {
    if (!rule || typeof rule !== 'object' || Array.isArray(rule) || Object.keys(rule).some(key => !['selector', 'contentSelector', 'insets'].includes(key)) ||
      typeof rule.selector !== 'string' || !rule.selector.trim() || typeof rule.contentSelector !== 'string' || !rule.contentSelector.trim() ||
      !rule.insets || typeof rule.insets !== 'object' || Array.isArray(rule.insets) || !Object.keys(rule.insets).length)
      throw new Error('Each content-inset rule needs selector, contentSelector, and a nonempty insets object.');
    for (const [edge, value] of Object.entries<unknown>(rule.insets)) {
      if (!['left', 'top', 'right', 'bottom'].includes(edge) || typeof value !== 'number' || !Number.isFinite(value) || value < 0)
        throw new Error('Content-inset edges must be left, top, right, or bottom with finite nonnegative pixel values.');
    }
  }
  if (!Array.isArray(policy.iconSizeRules)) throw new Error('iconSizeRules must be a list.');
  for (const rule of policy.iconSizeRules) {
    if (!rule || typeof rule !== 'object' || Array.isArray(rule) || Object.keys(rule).some(key => !['selector', 'sizes'].includes(key)) ||
      typeof rule.selector !== 'string' || !rule.selector.trim() || !Array.isArray(rule.sizes) || !rule.sizes.length)
      throw new Error('Each icon-size rule needs a selector and a nonempty size list.');
    for (const size of rule.sizes) positive(size, 'icon-size sizes');
  }
  positive(policy.minLayoutGap, 'minLayoutGap');
  if (!Array.isArray(policy.alignmentRules)) throw new Error('alignmentRules must be a list.');
  for (const rule of policy.alignmentRules) {
    if (!rule || typeof rule !== 'object' || Array.isArray(rule) || Object.keys(rule).some(key => !['selector', 'itemSelector', 'alignment'].includes(key)) ||
        typeof rule.selector !== 'string' || !rule.selector.trim() || typeof rule.itemSelector !== 'string' || !rule.itemSelector.trim() ||
        !['start', 'center', 'end'].includes(rule.alignment))
      throw new Error('Each alignment rule needs a group selector, item selector, and start, center, or end alignment.');
  }
  if (!Array.isArray(policy.layoutSeparationRules)) throw new Error('layoutSeparationRules must be a list.');
  for (const rule of policy.layoutSeparationRules) {
    if (!rule || typeof rule !== 'object' || Array.isArray(rule) ||
        Object.keys(rule).some(key => !['selector', 'before', 'after', 'axis', 'minGap', 'maxGap'].includes(key)) ||
        [rule.selector, rule.before, rule.after].some(value => typeof value !== 'string' || !value.trim()) ||
        !['horizontal', 'vertical'].includes(rule.axis)) {
      throw new Error('Each layout separation rule needs a selector, before and after selectors, and an axis.');
    }
    if (!Number.isFinite(rule.minGap) || rule.minGap < 0 ||
        (rule.maxGap !== undefined && (!Number.isFinite(rule.maxGap) || rule.maxGap < rule.minGap))) {
      throw new Error('Layout separation gaps must be nonnegative numbers in increasing order.');
    }
  }
  positive(policy.minControlInset, 'minControlInset');
  if (typeof policy.minControlContentGap !== 'number' || !Number.isFinite(policy.minControlContentGap) || policy.minControlContentGap < 0)
    throw new Error('minControlContentGap must be a finite nonnegative number.');
  strings(policy.controlContainers, 'controlContainers');
  strings(policy.fullImageSelectors, 'fullImageSelectors', false);
  if (!Array.isArray(policy.viewports) || !policy.viewports.length) throw new Error('viewports must be a nonempty list.');
  for (const v of policy.viewports) if (!v || Object.keys(v).some(k => !['width', 'height'].includes(k)) || !Number.isInteger(v.width) || !Number.isInteger(v.height) || v.width < 1 || v.height < 1 || v.width > 10000 || v.height > 10000) throw new Error('Each viewport needs integer width and height from 1 to 10000.');
  if (!Array.isArray(policy.colorSchemes) || !policy.colorSchemes.length || [...policy.colorSchemes].some(s => !['light', 'dark'].includes(s))) throw new Error('colorSchemes must contain light or dark.');
  if (!Array.isArray(policy.exceptions)) throw new Error('exceptions must be a list.');
  for (const e of policy.exceptions) {
    if (!e || Object.keys(e).some(k => !['selector', 'rules', 'reason'].includes(k)) || typeof e.selector !== 'string' || !e.selector.trim() || typeof e.reason !== 'string' || !e.reason.trim()) throw new Error('Each exception needs a selector, rules, and a reason.');
    strings(e.rules, 'exception rules');
    for (const id of e.rules) if (!ruleIds.includes(id)) throw new Error(`Unknown rule: ${id}`);
  }
  return policy;
}

// Use this API after your test enters a dialog, error state, or signed-in page.
export async function checkPage(page: Page | Frame, input: Partial<Policy> = {}, options: PageCheckOptions = {}): Promise<PageReport> {
  return checkDocument(page, validatePolicy(input), options);
}

async function checkDocument(page: Page | Frame, policy: Policy, options: PageCheckOptions, timeout?: number): Promise<PageReport> {
  if (options.scope !== undefined && (!Array.isArray(options.scope) || !options.scope.length ||
      [...options.scope].some((selector: unknown) => typeof selector !== 'string' || !selector.trim())))
    throw new Error('Page scope must be a nonempty list of CSS selectors.');
  if (options.identityAttribute !== undefined && (typeof options.identityAttribute !== 'string' || !/^data-[a-z][a-z0-9_-]*$/.test(options.identityAttribute)))
    throw new Error('The identity attribute must be a lowercase data attribute.');
  const readyTimeout = options.readyTimeout === undefined ? timeout ?? defaultPageTimeout : options.readyTimeout;
  if (!Number.isInteger(readyTimeout) || readyTimeout < 1)
    throw new Error('Page readiness timeout must be a positive integer.');
  const started = performance.now();
  await waitForPageLayout(page, readyTimeout, 'Timeout waiting for fonts and layout before the page check. Check that the page can finish loading its fonts.');
  if (timeout === undefined) return auditPage(page, policy, options);

  const remaining = timeout - Math.ceil(performance.now() - started);
  if (remaining < 1) throw new Error('Page checks exceeded the time limit.');
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const progress = { audited: false };
    return await Promise.race([auditPage(page, policy, options, performance.now() + remaining, progress), new Promise<never>((_, reject: (reason?: unknown) => void) => {
      const stop = () => reject(new Error('Page checks exceeded the time limit.'));
      timer = setTimeout(() => { if (progress.audited) timer = setTimeout(stop, captureGrace); else stop(); }, remaining);
    })]);
  } finally { clearTimeout(timer); }
}

async function auditPage(page: Page | Frame, policy: Policy, options: PageCheckOptions, deadline = Infinity, progress = { audited: false }): Promise<PageReport> {
  const svgContrast = await svgTextContrast(page, options.scope);
  const textOverlaps = await findTextOverlaps(page);
  const frame = 'mainFrame' in page ? page.mainFrame() : page;
  const tools = await takeTools(page, frame);
  let reusable = false, fades: JSHandle<ReturnType<Visibility['holdFades']>> | undefined;
  try {
    // The captures can take some seconds. A script can add a box that slides to its place in that time.
    await waitForSlides(page);
    fades = await page.evaluateHandle(tools => tools.createVisibility().holdFades(), tools);
    const result = await page.evaluate(async ({ fades, tools, ...input }) => {
      try { return await tools.audit({ ...input, contrast: tools.contrast, accessibility: tools.accessibility, format: tools.format, visibility: tools.createVisibility(), fades: fades.targets, strongest: fades.strongest }); }
      finally { fades.release(false); }
    },
      { tools, fades, policy, svgContrast, textOverlaps, options });
    reusable = true;
    // Text on other text has no single background, also in the captured pixels. The overlap is the problem to fix.
    const overlapping = new Set(result.findings.filter(item => item.rule === 'text-overlap').flatMap(item => [item.selector, item.relatedSelector]));
    result.findings = result.findings.filter(item => item.rule !== 'text-contrast' || item.status !== 'unresolved' || !overlapping.has(item.selector));
    progress.audited = true;
    result.findings = await measureTextContrast(page, result.findings, deadline);
    const descendants = (parent: Frame): Frame[] => parent.childFrames().flatMap(child => [child, ...descendants(child)]);
    const path = (frame: Frame): string => {
      const parent = frame.parentFrame();
      return parent ? `${path(parent)}/${parent.childFrames().indexOf(frame)}` : 'main';
    };
    const describe = (frame: Frame) => ({ url: frame.url(), name: frame.name(), path: path(frame) });
    return { ...result, ...(options.scope ? { scope: options.scope } : {}), findings: result.findings.map(item => ({ ...item, documentUrl: frame.url(), framePath: path(frame) })), frameCoverage: { checked: describe(frame), omitted: descendants(frame).map(describe) } };
  }
  finally {
    await fades?.evaluate(held => held.release(true)).catch(() => {});
    await fades?.dispose();
    if (reusable && !idleTools.has(frame)) idleTools.set(frame, tools);
    else await tools.dispose();
  }
}

export async function checkInteractions(page: Page, plan: Partial<InteractionPlan>, input: Partial<Policy> = {}, { timeout = defaultPageTimeout } = {}): Promise<InteractionReport> {
  if (!Number.isInteger(timeout) || timeout < 1) throw new Error('Page-check timeout must be a positive integer.');
  const validated = validateInteractions(plan);
  const policy = validatePolicy(input);
  return runInteractions(page, validated, policy, (page, policy) => checkPageWithTooltipPlan(page, policy, timeout, validated), createVisibility, timeout);
}

async function checkPageWithTooltipPlan(page: Page, policy: Policy, timeout: number, plan?: Partial<InteractionPlan>): Promise<PageReport> {
  const report = await checkDocument(page, policy, {}, timeout);
  const triggers = plan?.tooltips?.filter(item => item.tooltip === undefined).map(item => item.trigger);
  if (!triggers?.length) return report;
  const candidates = report.findings.filter(item => item.rule === 'icon-button-tooltip' && item.actual === 'no linked text tooltip');
  if (!candidates.length) return report;
  // An explicit interaction check owns the closed-state finding for its trigger.
  const deferred = await page.evaluate(({ candidates, triggers }) => {
    const targets = triggers.map(value => document.querySelectorAll(value)).filter(matches => matches.length === 1).map(matches => matches[0]);
    return candidates.filter(value => !value.includes(' >> ') && targets.includes(document.querySelector(value)!));
  }, { candidates: candidates.map(item => item.selector), triggers });
  return { ...report, findings: report.findings.filter(item => !candidates.includes(item) || !deferred.includes(item.selector)) };
}

export async function checkUrl(url: string, input: Partial<Policy> = {}, { ready, timeout = defaultPageTimeout, interactions }: CheckOptions = {}): Promise<UrlReport> {
  const parsed = new URL(url);
  if (!['http:', 'https:', 'file:'].includes(parsed.protocol)) throw new Error('Use an HTTP, HTTPS, or file URL.');
  const policy = validatePolicy(input);
  const plan = interactions === undefined ? undefined : validateInteractions(interactions);
  const browser = await launchBrowser();
  const report: UrlReport = { url, rules: ruleIds, runs: [], findings: [], summary: summarizeFindings([]) };
  const tooltipFindings: UrlReport['findings'] = [];
  try {
    for (const viewport of policy.viewports) for (const colorScheme of policy.colorSchemes) {
      const context = await browser.newContext({ viewport, colorScheme, reducedMotion: 'reduce', locale: 'en-US', timezoneId: 'UTC', deviceScaleFactor: 1 });
      try {
        const page = await context.newPage();
        page.setDefaultTimeout(timeout);
        const response = await openPage(page, url, timeout);
        if (response && !response.ok()) {
          if (response.status() === 404) throw new Error(`Page not found: ${response.url()} (HTTP 404). Check the page path.`);
          throw new Error(`Page returned HTTP ${response.status()} at ${response.url()}.`);
        }
        if (ready) await page.locator(ready).waitFor({ state: 'visible' });
        const result = await checkPageWithTooltipPlan(page, policy, timeout, plan);
        const states = [{ name: 'initial', url: page.url(), ...result }];
        const findings: Finding[] = result.findings.map(f => ({ ...f, state: 'initial' }));
        const suppressed: SuppressedFinding[] = result.suppressed.map(f => ({ ...f, state: 'initial' }));
        const accessibilityCoverage = { ...result.accessibilityCoverage };
        if (interactions !== undefined) {
          const interaction = await checkInteractions(page, interactions, policy, { timeout });
          findings.push(...interaction.findings);
          suppressed.push(...interaction.suppressed);
          states.push(...interaction.states);
          accessibilityCoverage.interactions = interaction.checks;
          accessibilityCoverage.interactionRules = interaction.checks.length ? 'only listed interactions tested' : interaction.states.length ? 'not tested: page-state actions only' : 'not tested: empty interaction plan';
        }
        const automatic = await scanTooltips(page, policy, (page, policy) => checkPageWithTooltipPlan(page, policy, timeout, plan), createVisibility, plan);
        tooltipFindings.push(...automatic.findings.map(f => ({ ...f, viewport: f.viewport ?? viewport, colorScheme })));
        suppressed.push(...automatic.suppressed);
        states.push(...automatic.states);
        accessibilityCoverage.tooltips = automatic.coverage;
        if (automatic.checks.length) {
          accessibilityCoverage.interactions = [...(accessibilityCoverage.interactions ?? []), ...automatic.checks];
          accessibilityCoverage.interactionRules = 'only listed interactions and declared tooltip states tested';
        }
        report.runs.push({ viewport, colorScheme, frameCoverage: result.frameCoverage, elements: result.elements, controls: result.controls, insetControls: result.insetControls, controlContentCoverage: result.controlContentCoverage, numericElements: result.numericElements, alignmentGroups: result.alignmentGroups, radiusContracts: result.radiusContracts, suppressed, accessibilityCoverage, states });
        report.findings.push(...findings.map(f => ({ ...f, viewport: f.viewport ?? viewport, colorScheme })));
      } finally { await context.close(); }
    }
    // Each open tooltip gets a check of the full page. Keep only the problems that the page does not have at this size without the tooltip.
    const problem = (f: UrlReport['findings'][number]) => JSON.stringify([f.rule, f.status, f.selector, f.relatedSelector, f.documentUrl, f.framePath, f.viewport?.width, f.viewport?.height, f.colorScheme]);
    const known = new Set(report.findings.map(problem));
    for (const finding of tooltipFindings) {
      if (!finding.phase && known.has(problem(finding))) continue;
      known.add(problem(finding));
      report.findings.push(finding);
    }
    report.summary = summarizeFindings(report.findings);
    return report;
  } finally { await browser.close(); }
}
