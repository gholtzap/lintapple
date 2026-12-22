import { test } from 'node:test';
import { auditCases, html } from './audit-cases.js';

const css = '.sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}.row{display:flex;align-items:center;gap:12px}.column{display:flex;flex-direction:column;align-items:center;gap:16px}';
test('layout-gap ignores visually hidden stack children and still checks visible ones', () => auditCases('hidden-layout-gap', 'layout-gap', [
  { name: 'hidden row label', html: html(css, '<div class="row" data-ui-stack><span class="sr-only">Filters:</span><span>Open</span><span>Closed</span><span>All</span></div>'), expected: [] },
  { name: 'hidden column heading', html: html(css, '<section class="column" data-ui-stack><h2 class="sr-only">No results</h2><p>No projects yet</p><p>Create one</p></section>'), expected: [] },
  { name: 'touching visible children', html: html(css, '<div class="row" data-ui-stack style="gap:0"><span class="sr-only">Filters:</span><span>Open</span><span>Closed</span></div>'), expected: ['failed'] },
]));
test('layout-alignment ignores visually hidden items and still checks visible ones', () => auditCases('hidden-layout-alignment', 'layout-alignment', [
  { name: 'hidden heading at the group edge', html: html(css, '<section data-ui-align="start" style="position:relative;padding-left:40px"><h2 class="sr-only" style="left:0;top:0" data-ui-align-item>Account</h2><p data-ui-align-item>First row</p><p data-ui-align-item>Second row</p></section>'), expected: [] },
  { name: 'misaligned visible item', html: html(css, '<section data-ui-align="start" style="padding-left:40px"><h2 class="sr-only" data-ui-align-item>Account</h2><p data-ui-align-item>First row</p><p data-ui-align-item style="margin-left:12px">Second row</p></section>'), expected: ['failed'] },
]));
