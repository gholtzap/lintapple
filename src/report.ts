import type { RuleId, Finding, FindingDetails, FindingSummary, FindingGroup, FindingCounts, Policy, FrameCoverage } from './types.js';
export function finding(rule: RuleId, selector: string, actual: string, expected: string, fix: string, details: FindingDetails = {}): Finding {
  return { rule, selector, message: `Expected ${expected}. Found ${actual}.`, actual, expected, fix, ...details };
}

// These rules need a separate label, text, or file for each element. Only repeated table rows and list items share a cause.
const contentRules: ReadonlySet<RuleId> = new Set(['copy', 'broken-text', 'image-loading', 'accessible-name', 'form-label', 'aria-reference', 'label-consistency', 'icon-button-tooltip', 'native-tooltip-conflict']);

// One change to a shared style or template fixes every element in a group.
function cause(item: Finding): unknown[] {
  // A key that the caller chose identifies one element.
  if (item.elementKey || !item.pattern) return [item.elementKey ? ['key', item.elementKey] : item.selector, item.relatedElementKey ? ['key', item.relatedElementKey] : item.relatedSelector];
  if (contentRules.has(item.rule)) return [item.pattern, item.selector.replace(/\b(tr|li):nth-of-type\(\d+\)/g, '$1'), item.actual];
  if (item.rule === 'font-family' || item.rule === 'font-size') return [item.actual];
  return [item.pattern];
}

// One text color on similar backgrounds needs one change, also over a gradient, in a striped row, or at a different opacity.
function sameColors(a: Finding, b: Finding): boolean {
  const near = (first = '', second = '') => first === second || [1, 3, 5].every(at => Math.abs(parseInt(first.slice(at, at + 2), 16) - parseInt(second.slice(at, at + 2), 16)) <= 16);
  return near(a.background, b.background) && (a.textColor ?? a.foreground) === (b.textColor ?? b.foreground);
}

export function summarizeFindings(findings: readonly (Finding & { viewport?: Policy['viewports'][number]; colorScheme?: 'light' | 'dark' })[]): FindingSummary {
  const groups = new Map<string, FindingGroup>();
  const byRule = new Map<RuleId, FindingCounts & { rule: RuleId }>();
  const contrasts: FindingGroup[] = [];
  let unresolved = 0;
  for (const item of findings) {
    const status = item.status === 'unresolved' ? 'unresolved' : 'failed';
    const colors = item.rule === 'text-contrast' && !item.elementKey && item.pattern && item.foreground ? item : null;
    const key = colors ? '' : JSON.stringify([item.rule, cause(item), item.expected, item.fix, status, item.phase, item.sourceRule, item.documentUrl, item.framePath, item.category, item.focusSelector, item.outcomeSelector]);
    let counts = byRule.get(item.rule);
    if (!counts) { counts = { rule: item.rule, occurrences: 0, problems: 0, failed: 0, unresolved: 0 }; byRule.set(item.rule, counts); }
    counts.occurrences++; counts[status]++;
    if (status === 'unresolved') unresolved++;
    let group = colors ? contrasts.find(group => sameColors(group.finding, colors) && group.finding.documentUrl === item.documentUrl && group.finding.framePath === item.framePath && group.finding.phase === item.phase) : groups.get(key);
    if (!group) {
      const { viewport: _viewport, colorScheme: _scheme, state: _state, ...finding } = item;
      group = { finding, elements: 0, occurrences: [] };
      if (colors) contrasts.push(group);
      groups.set(colors ? `colors ${contrasts.length}` : key, group); counts.problems++;
    }
    group.occurrences.push({ selector: item.selector, ...(item.elementKey ? { elementKey: item.elementKey } : {}), actual: item.actual, ...(item.state ? { state: item.state } : {}), ...(item.viewport ? { viewport: item.viewport } : {}), ...(item.colorScheme ? { colorScheme: item.colorScheme } : {}) });
  }
  for (const group of groups.values()) group.elements = new Set(group.occurrences.map(item => item.elementKey ?? item.selector)).size;
  return { occurrences: findings.length, problems: groups.size, failed: findings.length - unresolved, unresolved, byRule: [...byRule.values()], groups: [...groups.values()] };
}

export const terminalText = (value: string) => value.replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, character => `\\u${character.charCodeAt(0).toString(16).padStart(4, '0')}`);

export function formatSummary(summary: FindingSummary): string {
  const unique = (values: (string | undefined)[]) => [...new Set(values.filter((value): value is string => value !== undefined))].join(', ');
  return terminalText([
    `${summary.problems} distinct problems, ${summary.occurrences} occurrences: ${summary.failed} failed, ${summary.unresolved} unresolved.`,
    ...summary.byRule.map(count => `${count.rule}: ${count.problems} problems, ${count.failed} failed, ${count.unresolved} unresolved.`),
    ...summary.groups.map(({ finding: f, elements, occurrences }) => {
      const states = unique(occurrences.map(item => item.state));
      const screens = unique(occurrences.map(item => item.viewport ? `${item.viewport.width}×${item.viewport.height}` : undefined));
      const schemes = unique(occurrences.map(item => item.colorScheme));
      return `\n${f.rule} (${f.status === 'unresolved' ? 'unresolved' : 'failed'}; ${elements > 1 ? `${elements} elements, ` : ''}${occurrences.length} occurrences)\n${f.documentUrl ? `${f.documentUrl}\n` : ''}${f.framePath ? `Frame: ${f.framePath}\n` : ''}${f.selector}${f.relatedSelector ? `; related: ${f.relatedSelector}` : ''}${f.phase ? `\nPhase: ${f.phase}` : ''}\n${occurrences.length > 1 ? 'Example: ' : ''}${f.message}\n${[states && `States: ${states}`, screens && `Screens: ${screens}`, schemes && `Themes: ${schemes}`].filter(Boolean).join('\n')}\nFix: ${f.fix}`;
    }),
  ].join('\n'));
}

export function formatFrameCoverage(coverages: readonly FrameCoverage[]): string {
  const lines = new Set<string>();
  for (const coverage of coverages) {
    lines.add(`Checked document: ${coverage.checked.url} (frame: ${coverage.checked.path}; name: ${JSON.stringify(coverage.checked.name)}).`);
    for (const frame of coverage.omitted) lines.add(`Omitted child frame: ${frame.url} (frame: ${frame.path}; name: ${JSON.stringify(frame.name)}; checked document: ${coverage.checked.url}).`);
  }
  return terminalText(['Frame coverage: only the listed documents were checked. Child frames need separate checkPage calls.', ...lines].join('\n'));
}

export function formatControlContentCoverage(coverages: readonly import('./types.js').PageReport['controlContentCoverage'][]): string {
  const lines = new Set(coverages.flatMap(coverage => coverage.unmeasured.map(item => `${item.selector}: ${item.reason}`)));
  return terminalText([`Control content: ${coverages.reduce((sum, coverage) => sum + coverage.checked, 0)} control checks with measurable content.`, ...(lines.size ? ['Unmeasured control content:', ...lines] : [])].join('\n'));
}

export function formatTooltipCoverage(coverages: readonly (import('./types.js').TooltipCoverage | undefined)[]): string {
  const checked = coverages.reduce((count, coverage) => count + (coverage?.checked.length ?? 0), 0);
  const unmeasured = new Set(coverages.flatMap(coverage => (coverage?.unmeasured ?? []).map(item => `${item.selector}: ${item.reason}`)));
  return [`Automatic tooltip states: ${checked} declared trigger checks completed.`, ...(unmeasured.size ? ['Unmeasured tooltip states:', ...unmeasured] : [])].join('\n');
}
