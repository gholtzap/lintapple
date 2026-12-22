import { readFile } from 'node:fs/promises';
import { ruleIds } from './index.js';
import { validateScope } from './identity.js';
import { parseJson } from './project.js';
import { canonicalJson } from './report-provenance.js';
import { formatSummary, summarizeFindings } from './report.js';
import type { Finding, UrlReport } from './types.js';

type Occurrence = UrlReport['findings'][number];
type Viewport = Occurrence['viewport'];
type Counts = Map<string, number>;

function requireField(condition: unknown, field: string): asserts condition {
  if (!condition) throw new Error('Missing or invalid ' + field + '.');
}

function object(input: unknown, field: string): Record<string, unknown> {
  requireField(input && typeof input === 'object' && !Array.isArray(input), field);
  return input as Record<string, unknown>;
}

function list(input: unknown, field: string): unknown[] {
  requireField(Array.isArray(input), field);
  return input;
}

function string(input: unknown, field: string): string {
  requireField(typeof input === 'string', field);
  return input;
}

function viewport(input: unknown): Viewport {
  const { width, height } = object(input, 'viewport');
  const dimension = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 10000;
  requireField(dimension(width) && dimension(height), 'viewport dimensions');
  return { width, height };
}

function url(input: unknown, field: string): URL {
  const value = string(input, field);
  try { return new URL(value); }
  catch { throw new Error('Invalid ' + field + '.'); }
}

function readFinding(input: unknown): Finding {
  const item = object(input, 'finding');
  requireField(ruleIds.some(rule => rule === item.rule), 'finding rule');
  for (const key of ['selector', 'documentUrl', 'framePath', 'fix', 'message', 'actual', 'expected'] as const)
    string(item[key], 'finding ' + key);
  requireField(item.selector && item.framePath === 'main', 'finding selector or frame path');
  for (const key of ['elementKey', 'relatedElementKey', 'relatedSelector', 'phase', 'interaction', 'sourceRule', 'helpUrl', 'focusSelector', 'outcomeSelector', 'state', 'foreground', 'background'] as const)
    if (item[key] !== undefined) string(item[key], 'finding ' + key);
  for (const key of ['relatedSelector', 'focusSelector', 'outcomeSelector'] as const)
    requireField(item[key] === undefined || (item[key] as string).trim(), 'finding ' + key);
  requireField(item.status === undefined || item.status === 'failed' || item.status === 'unresolved', 'finding status');
  requireField(item.category === undefined || item.category === 'design' || item.category === 'accessibility', 'finding category');
  for (const key of ['contrastRatio', 'requiredContrastRatio'] as const)
    requireField(item[key] === undefined || Number.isFinite(item[key]), 'finding ' + key);
  requireField(!item.relatedElementKey || item.relatedSelector, 'finding related selector');
  return item as unknown as Finding;
}

function readReport(input: unknown) {
  const report = object(input, 'URL report');
  const provenance = object(report.provenance, 'comparison provenance (scan with --identity-attribute)');
  requireField(provenance.version === 1, 'report comparison version');
  const attribute = string(provenance.identityAttribute, 'identity attribute');
  requireField(/^data-[a-z][a-z0-9_-]*$/.test(attribute), 'identity attribute');
  for (const key of ['policyFingerprint', 'scanFingerprint'] as const)
    requireField(/^[0-9a-f]{64}$/.test(string(provenance[key], key)), key);
  const rules = list(report.rules, 'rule list');
  requireField(canonicalJson(rules) === canonicalJson(ruleIds), 'rule list (use the same Lintapple version)');
  const request = url(report.url, 'scan URL');
  requireField(['http:', 'https:', 'file:'].includes(request.protocol), 'scan URL protocol');
  const location = (input: unknown, field: string) => {
    const parsed = url(input, field);
    if (request.origin !== 'null' && parsed.origin === request.origin && ['http:', 'https:'].includes(parsed.protocol))
      return ['app', parsed.pathname, parsed.search, parsed.hash];
    return ['absolute', parsed.href];
  };
  const coverage = (input: unknown) => {
    const data = object(input, 'frame coverage');
    const frame = (input: unknown, pathPattern: RegExp) => {
      const { url, path, name } = object(input, 'frame location');
      requireField(pathPattern.test(string(path, 'frame path')), 'frame path');
      return { url: location(url, 'frame URL'), path, name: string(name, 'frame name') };
    };
    const checked = frame(data.checked, /^main$/);
    const omitted = list(data.omitted, 'omitted frames').map(item => frame(item, /^main(?:\/\d+)+$/));
    requireField(new Set(omitted.map(frame => frame.path)).size === omitted.length, 'unique omitted frame paths');
    return { checked, omitted };
  };

  const recorded = new Map<string, number>();
  const snapshots = new Set<string>();
  const runs = list(report.runs, 'scan runs');
  requireField(runs.length && runs.length === provenance.runCount, 'scan runs');
  const matrix = runs.map((input, runIndex) => {
    const run = object(input, 'run');
    const screen = viewport(run.viewport);
    const theme = run.colorScheme;
    requireField(theme === 'light' || theme === 'dark', 'run color scheme');
    const initialCoverage = coverage(run.frameCoverage);
    const states = list(run.states, 'run states').map((input, index) => {
      const state = object(input, 'state');
      const name = string(state.name, 'state name');
      requireField(name.trim() && (index === 0 ? name === 'initial' : name !== 'initial'), 'state name or initial snapshot');
      const stateUrl = location(state.url, 'state URL');
      const frames = coverage(state.frameCoverage);
      requireField(canonicalJson(stateUrl) === canonicalJson(frames.checked.url), 'matching state and checked frame URLs');
      validateScope(state.scope);
      const size = state.viewport === undefined ? screen : viewport(state.viewport);
      snapshots.add(canonicalJson([runIndex, name, size, stateUrl]));
      if (index === 0) requireField(!state.scope && canonicalJson(size) === canonicalJson(screen) &&
        canonicalJson(frames) === canonicalJson(initialCoverage), 'initial snapshot coverage');
      for (const item of list(state.findings, 'state findings')) {
        readFinding(item);
        const signature = canonicalJson({ ...object(item, 'state finding'), state: name, viewport: size, colorScheme: theme, runIndex });
        recorded.set(signature, (recorded.get(signature) ?? 0) + 1);
      }
      return { name, url: stateUrl, viewport: size, scope: state.scope, frames };
    });
    requireField(states.length, 'initial snapshot');
    return { viewport: screen, colorScheme: theme, states } as const;
  });

  const findings = list(report.findings, 'report findings').map(input => {
    const data = object(input, 'report finding');
    const item = readFinding(input);
    const { runIndex, colorScheme } = data;
    requireField(typeof runIndex === 'number' && Number.isInteger(runIndex) && matrix[runIndex], 'finding scan run');
    const run = matrix[runIndex];
    requireField(colorScheme === run.colorScheme, 'finding color scheme');
    const size = viewport(data.viewport);
    const document = location(item.documentUrl, 'finding document URL');
    const covered = item.state === undefined
      ? canonicalJson(size) === canonicalJson(run.viewport)
      : snapshots.has(canonicalJson([runIndex, item.state, size, document]));
    requireField(covered, 'finding snapshot');
    const signature = canonicalJson(input);
    if (recorded.has(signature)) recorded.set(signature, recorded.get(signature)! - 1);
    const finding: Occurrence = { ...item, viewport: size, colorScheme: run.colorScheme, runIndex };
    return { item: finding, document };
  });
  requireField(![...recorded.values()].some(count => count > 0), 'findings from page snapshots');
  requireField(object(report.summary, 'report summary').occurrences === findings.length, 'report occurrence count');
  return { attribute, provenance, matrix, findings, request: location(report.url, 'scan URL') };
}

function eligible({ elementKey, relatedSelector, relatedElementKey, status }: Finding) {
  return elementKey?.trim() && (!relatedSelector || relatedElementKey?.trim()) && status !== 'unresolved';
}

function occurrenceKey({ item: f, document }: ReturnType<typeof readReport>['findings'][number]) {
  return canonicalJson([f.elementKey, f.relatedElementKey, f.rule, document, f.framePath, f.runIndex, f.viewport, f.colorScheme,
    f.state, f.interaction, f.phase, f.sourceRule, f.category, f.focusSelector, f.outcomeSelector]);
}

function measurement(f: Finding) {
  return canonicalJson([f.expected, f.actual, f.fix, f.contrastRatio, f.requiredContrastRatio, f.foreground, f.background]);
}

function compareReports(baseline: ReturnType<typeof readReport>, current: ReturnType<typeof readReport>) {
  if (baseline.attribute !== current.attribute) throw new Error('Reports use different identity attributes.');
  if (baseline.provenance.policyFingerprint !== current.provenance.policyFingerprint) throw new Error('Reports use different policies.');
  if (baseline.provenance.scanFingerprint !== current.provenance.scanFingerprint) throw new Error('Reports use different scan options or interaction plans.');
  if (canonicalJson(baseline.request) !== canonicalJson(current.request) || canonicalJson(baseline.matrix) !== canonicalJson(current.matrix))
    throw new Error('Reports have different scan URLs, viewports, themes, states, scopes, or frame coverage.');

  const prior = new Map<string, Counts>();
  for (const entry of baseline.findings) {
    if (!eligible(entry.item)) continue;
    const key = occurrenceKey(entry);
    let counts = prior.get(key);
    if (!counts) { counts = new Map(); prior.set(key, counts); }
    const value = measurement(entry.item);
    counts.set(value, (counts.get(value) ?? 0) + 1);
  }
  let known = 0;
  const review: Occurrence[] = [];
  const remaining: { item: Occurrence; key: string }[] = [];
  // Remove exact matches before looking for changed measurements.
  for (const entry of current.findings) {
    if (!eligible(entry.item)) { review.push(entry.item); continue; }
    const key = occurrenceKey(entry);
    const counts = prior.get(key);
    const value = measurement(entry.item);
    const count = counts?.get(value) ?? 0;
    if (count > 0) { counts!.set(value, count - 1); known++; }
    else remaining.push({ item: entry.item, key });
  }
  const unmatched = new Map([...prior].map(([key, counts]) => [key, [...counts.values()].reduce((a, b) => a + b, 0)]));
  const added: Occurrence[] = [], changed: Occurrence[] = [];
  for (const { item, key } of remaining) {
    const count = unmatched.get(key) ?? 0;
    if (count > 0) { unmatched.set(key, count - 1); changed.push(item); }
    else added.push(item);
  }
  const fixed = [...unmatched.values()].reduce((a, b) => a + b, 0);
  return { known, added, changed, fixed, review };
}

export async function compareCommand(args: string[]) {
  const paths = new Map<string, string>();
  for (let i = 0; i < args.length; i += 2) {
    const flag = args[i], path = args[i + 1];
    if (!['--baseline', '--current'].includes(flag) || paths.has(flag) || !path || path.startsWith('--'))
      throw new Error('Use lintapple compare --baseline base.json --current head.json.');
    paths.set(flag, path);
  }
  const read = async (flag: string) => {
    const path = paths.get(flag);
    if (!path) throw new Error('Missing ' + flag + ' report path.');
    try { return readReport(parseJson(await readFile(path, 'utf8'), path)); }
    catch (error) { throw new Error(flag.slice(2) + ' report: ' + (error instanceof Error ? error.message : String(error)), { cause: error }); }
  };
  const { known, added, changed, fixed, review } = compareReports(await read('--baseline'), await read('--current'));
  console.log('Known: %d. New: %d. Changed: %d. Fixed keyed occurrences: %d. Needs review: %d.', known, added.length, changed.length, fixed, review.length);
  for (const [label, findings] of [['New findings', added], ['Changed findings', changed], ['Unkeyed or unresolved findings', review]] as const)
    if (findings.length) console.log('\n%s\n%s', label, formatSummary(summarizeFindings(findings)));
  return added.length || changed.length || review.length ? 1 : 0;
}
