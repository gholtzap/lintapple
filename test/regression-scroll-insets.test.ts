import { test } from 'node:test';
import { auditCases, html } from './audit-cases.js';

// Insets in a scroll container use the full scrollable area, so the scroll position does not change the result.
const panelCss = '.panel{width:200px;height:120px;overflow:auto;padding:8px;display:flex;flex-direction:column;gap:8px}.panel button{height:32px;flex:none;padding:0 8px;border:0}';
const buttons = ['One', 'Two', 'Three', 'Four', 'Five', 'Six'].map(label => `<button>${label}</button>`).join('');
const panel = (css: string, script = '') => html(panelCss + css, `<div class="panel" data-ui-container>${buttons}</div><script data-static>{${script}}</script>`);
const end = "document.querySelector('.panel').scrollTop = 1e5; document.querySelector('.panel').scrollLeft = 1e5";
const policy = { minControlSize: 1 };
test('Control insets in a scroll container do not depend on the scroll position', () => auditCases('scroll-insets-controls', 'control-inset', [
  { name: 'scroll start', html: panel(''), expected: [], policy },
  { name: 'scroll middle', html: panel('', "document.querySelector('.panel').scrollTop = 60"), expected: [], policy },
  { name: 'scroll end', html: panel('', end), expected: [], policy },
  { name: 'reversed column', html: panel('.panel{flex-direction:column-reverse}'), expected: [], policy },
  { name: 'reversed column at the end', html: panel('.panel{flex-direction:column-reverse}', end), expected: [], policy },
  { name: 'horizontal toolbar', html: panel('.panel{flex-direction:row;height:auto}'), expected: [], policy },
  { name: 'horizontal toolbar at the end', html: panel('.panel{flex-direction:row;height:auto}', end), expected: [], policy },
  { name: 'last button 2px from the scroll end', html: panel('.panel{padding-bottom:2px}'), expected: ['failed'], policy },
  { name: 'last button 2px from the scroll end, scrolled there', html: panel('.panel{padding-bottom:2px}', end), expected: ['failed'], policy },
  { name: 'first button 2px from the scroll start, scrolled away', html: panel('.panel{padding-top:2px}', end), expected: ['failed'], policy },
  { name: 'hidden overflow still uses the visible box', html: panel('.panel{overflow:hidden}'), expected: ['failed', 'failed', 'failed'], policy },
]));

const listCss = '.list{width:200px;height:100px;overflow-y:auto;padding:8px}.item{display:block;height:30px;line-height:30px}';
const items = ['One', 'Two', 'Three', 'Four', 'Five', 'Six'].map(label => `<span class="item">${label}</span>`).join('');
const list = (css: string, script = '') => html(listCss + css, `<div class="list">${items}</div><script data-static>{${script}}</script>`);
const rule = { contentInsetRules: [{ selector: '.list', contentSelector: '.item', insets: { top: 8, bottom: 8 } }] };
const listEnd = "document.querySelector('.list').scrollTop = 1e5";
test('Content insets in a scroll container do not depend on the scroll position', () => auditCases('scroll-insets-content', 'content-inset', [
  { name: 'scroll start', html: list(''), expected: [], policy: rule },
  { name: 'scroll end', html: list('', listEnd), expected: [], policy: rule },
  { name: 'last item 2px from the scroll end', html: list('.list{padding-bottom:2px}'), expected: ['failed'], policy: rule },
  { name: 'first item 2px from the scroll start, scrolled away', html: list('.list{padding-top:2px}', listEnd), expected: ['failed'], policy: rule },
]));
