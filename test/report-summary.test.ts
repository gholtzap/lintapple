import assert from 'node:assert/strict';
import { test } from 'node:test';
import { summarizeFindings } from '../src/index.js';
import { formatSummary } from '../src/report.js';
import type { Finding } from '../src/types.js';

const base: Finding = { rule: 'font-size', selector: '#save', actual: '11px', expected: '14px or 16px', message: 'Expected 14px or 16px. Found 11px.', fix: 'Use the configured size.', documentUrl: 'https://example.test/' };

test('summary groups repeated problems without losing states or measurements', () => {
  const findings = Array.from({ length: 4000 }, (_, index) => ({ ...base, state: index % 2 ? 'Menu open' : 'initial', viewport: { width: index % 2 ? 1440 : 390, height: 900 }, colorScheme: 'light' as const, actual: index % 2 ? '13px' : '11px' }));
  const summary = summarizeFindings(findings);
  assert.equal(summary.occurrences, 4000);
  assert.equal(summary.problems, 1);
  assert.equal(summary.failed, 4000);
  assert.equal(summary.unresolved, 0);
  assert.equal(summary.groups[0].occurrences.length, 4000);
  assert.deepEqual(summary.byRule, [{ rule: 'font-size', occurrences: 4000, problems: 1, failed: 4000, unresolved: 0 }]);
  const output = formatSummary(summary);
  assert.equal(output.match(/Fix:/g)?.length, 1);
  assert.match(output, /Menu open/);
  assert.match(output, /390×900/);
  assert.match(output, /1440×900/);
  assert.ok(output.length < 1000);
  assert.equal(findings[0].state, 'initial');
});

test('summary keeps documents, related elements, phases, and unresolved findings separate', () => {
  const summary = summarizeFindings([base, { ...base, status: 'unresolved' }, { ...base, phase: 'hover' }, { ...base, relatedSelector: '#cancel' }, { ...base, documentUrl: 'https://example.test/other' }, { ...base, framePath: 'main/1' }]);
  assert.equal(summary.problems, 6);
  assert.equal(summary.failed, 5);
  assert.equal(summary.unresolved, 1);
  assert.match(formatSummary(summary), /5 failed, 1 unresolved/);
  assert.match(formatSummary(summary), /unresolved/);
  assert.deepEqual(summarizeFindings([]).groups, []);
});

test('summary groups elements from one template and keeps each element', () => {
  const cell = (row: number, details: Partial<Finding> = {}): Finding => ({ ...base, rule: 'tabular-numbers', selector: `table > tr:nth-of-type(${row}) > td:nth-of-type(1)`, pattern: 'table > tr > td.amount', ...details });
  const cells = summarizeFindings([cell(1), cell(2), cell(2, { actual: '12px' }), cell(3, { pattern: 'table > tr > td.total' })]);
  assert.deepEqual(cells.groups.map(group => group.elements), [2, 1]);
  assert.deepEqual(cells.groups[0].occurrences.map(item => item.selector), [cell(1).selector, cell(2).selector, cell(2).selector]);
  assert.match(formatSummary(cells), /2 elements, 3 occurrences/);

  // Two fields need two labels. The same field in each row needs one change.
  const field = (selector: string): Finding => ({ ...base, rule: 'form-label', selector, pattern: 'form > div > input' });
  assert.equal(summarizeFindings([field('form > div:nth-of-type(1) > input'), field('form > div:nth-of-type(2) > input')]).problems, 2);
  assert.equal(summarizeFindings([field('table > tr:nth-of-type(1) > input'), field('table > tr:nth-of-type(2) > input')]).problems, 1);

  // One color pair is one problem in any place.
  const text = (pattern: string, foreground: string): Finding => ({ ...base, rule: 'text-contrast', selector: pattern, pattern, foreground, background: '#ffffff' });
  assert.equal(summarizeFindings([text('header > p', '#aaaaaa'), text('footer > a', '#aaaaaa'), text('footer > b', '#bbbbbb')]).problems, 2);
  // A gradient or a striped row changes the measured colors, but not the change that the text needs.
  assert.equal(summarizeFindings([{ ...text('a.btn', '#bfd9da'), textColor: 'rgba(0, 0, 0, 0.3)' }, { ...text('a.link', '#bfddd7'), textColor: 'rgba(0, 0, 0, 0.3)', background: '#fafafa' }]).problems, 1);
  assert.equal(summarizeFindings([text('a.blue', '#ffffff'), { ...text('a.green', '#ffffff'), background: '#16a34a' }]).problems, 2);
});
