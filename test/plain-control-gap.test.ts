import { test } from 'node:test';
import { auditCases, html } from './audit-cases.js';

const css = '.row{display:flex}.plain{background:none;border:0;padding:8px 12px}.boxed{background:#eee;border:1px solid #888;padding:8px 12px}';
const failed = ['failed' as const];
const pair = (first: string, second: string) => html(css, `<div class="row">${first}${second}</div>`);

test('control gaps are measured between visible edges', () => auditCases('plain-control-gap', 'control-gap', [
  { name: 'menu items with padding', html: pair('<button class="plain">Products</button>', '<button class="plain">Pricing</button>'), expected: [] },
  { name: 'selected tab beside a plain tab', html: pair('<button class="boxed">Preview</button>', '<button class="plain">Code</button>'), expected: [] },
  { name: 'stacked menu items', html: html(css, '<div style="width:200px;display:grid"><button class="plain">Profile</button><button class="plain">Billing</button></div>'), expected: [] },
  { name: 'icon buttons with padding', html: pair(...['Back', 'Next'].map(name => `<button class="plain" aria-label="${name}"><svg width="16" height="16"><circle cx="8" cy="8" r="6"/></svg></button>`) as [string, string]), expected: [] },
  { name: 'nodes of a graph', html: html('', `<svg width="200" height="60" viewBox="0 0 200 60"><g>${[0, 42].map(x => `<g role="button" tabindex="0" aria-label="Node ${x}"><rect x="${x}" width="40" height="40"/></g>`).join('')}</g></svg>`), expected: [] },
  { name: 'labels that touch', html: pair('<button class="plain" style="padding:0">Save</button>', '<button class="plain" style="padding:0">Cancel</button>'), expected: failed },
  { name: 'boxed buttons that touch', html: pair('<button class="boxed">Save</button>', '<button class="boxed">Cancel</button>'), expected: failed },
  { name: 'background inside a plain button', html: pair(...['Save', 'Cancel'].map(name => `<button class="plain" style="padding:0"><span class="boxed">${name}</span></button>`) as [string, string]), expected: failed },
  { name: 'plain buttons that overlap', html: pair('<button class="plain">Products</button>', '<button class="plain" style="margin-left:-10px">Pricing</button>'), expected: failed },
]));
