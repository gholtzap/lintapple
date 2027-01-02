import { test } from 'node:test';
import { auditCases, html } from './audit-cases.js';

test('label-consistency ignores a keyboard shortcut beside the label', () => auditCases('label-shortcut', 'label-consistency', [
  { name: 'symbol shortcut', html: html('', '<button aria-label="Search"><span>Search</span><span>⌘</span><span>K</span></button>'), expected: [] },
  { name: 'word shortcut', html: html('', '<button aria-label="Search">Search <span>Ctrl K</span></button>'), expected: [] },
  { name: 'key element', html: html('', '<button aria-label="Search">Search <kbd>/</kbd></button>'), expected: [] },
  { name: 'different name', html: html('', '<button aria-label="Find">Search <span>⌘K</span></button>'), expected: ['failed'] },
  { name: 'other visible text', html: html('', '<button aria-label="Search">Search orders</button>'), expected: ['failed'] },
]));

const key = (name: string, shown: string) => html('.quiet{font-size:1px;opacity:.01}', `<svg width="80" height="80" role="group" aria-label="Keyboard"><g role="button" tabindex="0" aria-label="${name}"><rect width="70" height="70" fill="#333"/><text class="quiet" x="30" y="30">${name}</text><text x="20" y="40" font-size="16" fill="#fff">${shown}</text></g></svg>`);
test('label-consistency ignores text that only a screen reader finds', () => auditCases('quiet-label', 'label-consistency', [
  { name: 'visible text inside the name', html: key('Key 8, Enter', 'Enter'), expected: [] },
  { name: 'visible text outside the name', html: key('Key 8, Enter', 'Delete'), expected: ['failed'] },
]));

const rows = (gap: number, item: string) => html('ul{list-style:none;margin:0;padding:0;width:200px}li{height:21px;position:relative}a,button{display:block;box-sizing:border-box;width:100%;height:21px;margin:0;padding:0;border:0;text-align:left;font-size:14px;line-height:21px}i{position:absolute;right:0;top:1px;width:18px;height:21px;background:#ddd}', `<ul style="display:grid;gap:${gap}px"><li>${item.replace('NAME', 'Orders')}</li><li>${item.replace('NAME', 'Invoices')}</li><li>${item.replace('NAME', 'Customers')}<i></i></li></ul>`);
test('target-size measures the space around the whole target', () => auditCases('target-space', 'target-size', [
  { name: 'icon over the end of a separate link', html: rows(4, '<a href="#NAME">NAME</a>').replace(/#NAME/g, '#x'), expected: [] },
  { name: 'links without space', html: rows(0, '<button>NAME</button>'), expected: ['failed', 'failed', 'failed'] },
  { name: 'items of an arrow-key list without space', html: rows(0, '<button class="item" tabindex="-1">NAME</button>'), expected: ['failed', 'failed', 'failed'] },
  { name: 'items of an arrow-key list with space', html: rows(4, '<button class="item" tabindex="-1">NAME</button>'), expected: [] },
]));

test('label-consistency ignores a symbol without words', () => auditCases('symbol-label', 'label-consistency', [
  { name: 'arrow', html: html('', '<button aria-label="Previous lesson">←</button><button aria-label="Close">✕</button>'), expected: [] },
  { name: 'arrow and another word', html: html('', '<button aria-label="Previous lesson">← Next</button>'), expected: ['failed'] },
]));

const tree = (label: string) => html('', `<ul role="tree" aria-label="Pages"><li role="treeitem" tabindex="0" aria-expanded="true" aria-label="Examples"><div>${label}</div><ul role="group"><li role="treeitem" aria-label="Profile">Profile</li><li role="treeitem" aria-label="Tasks">Tasks</li></ul></li></ul>`);
test('label-consistency compares an open tree item with its own label', () => auditCases('tree-label', 'label-consistency', [
  { name: 'same label', html: tree('Examples'), expected: [] },
  { name: 'different label', html: tree('Samples'), expected: ['failed'] },
]));
