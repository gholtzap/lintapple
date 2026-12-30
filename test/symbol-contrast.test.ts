import { test } from 'node:test';
import { auditCases, html } from './audit-cases.js';

test('text contrast checks symbols that carry meaning and ignores decoration', () => auditCases('symbol-contrast', 'text-contrast', [
  { name: 'faint icon button', html: html('button{color:#bbb}', '<button aria-label="Save">☆</button>'), expected: ['failed'] },
  { name: 'icon button above 3:1', html: html('button{color:#888}', '<button aria-label="Save">☆</button>'), expected: [] },
  { name: 'faint named result', html: html('', '<span style="color:#ccc" title="Failed">✗</span>'), expected: ['failed'] },
  { name: 'faint arrow beside text', html: html('i{color:#ccc}', '<button>Menu <i>▾</i></button>'), expected: [] },
  { name: 'faint breadcrumb separator', html: html('i{color:#ccc}', '<p><a href="/">Home</a> <i>/</i> <a href="/a">Orders</a></p>'), expected: [] },
  { name: 'faint generated separator', html: html('li{display:inline}li::after{content:" / ";color:#ccc}', '<ul><li>Home</li><li>Orders</li></ul>'), expected: [] },
  { name: 'faint generated icon button', html: html('button::before{content:"×";color:#ccc}', '<button aria-label="Close"></button>'), expected: ['failed'] },
  { name: 'faint text in a control', html: html('button{color:#bbb}', '<button>K ⌘</button>'), expected: ['failed'] },
  { name: 'emoji', html: html('', '<button aria-label="Launch">🚀</button>'), expected: [] },
]));

test('text contrast measures empty fields and list numbers', () => auditCases('field-and-marker-contrast', 'text-contrast', [
  { name: 'empty field with faint text', html: html('', '<label>Name <input style="color:#ccc"></label>'), expected: ['failed'] },
  { name: 'empty field with readable text', html: html('', '<label>Name <input></label>'), expected: [] },
  { name: 'transparent field that receives keys', html: html('', '<textarea aria-hidden="true" tabindex="-1" readonly style="color:transparent;background:transparent"></textarea>'), expected: [] },
  { name: 'numbers beside highlighted code', html: html('code{background:#eee}', '<ol><li><p>Run <code>npm test</code></p></li></ol>'), expected: [] },
  { name: 'numbers below a body that is one screen tall', html: html('html,body{height:100%;margin:0}body{background:#fff}div{height:890px}code{background:#eee}', '<div></div><ol><li><p>Run <code>npm test</code></p></li></ol>'), expected: [] },
  { name: 'faint numbers beside highlighted code', html: html('code{background:#eee}li::marker{color:#ccc}', '<ol><li><p>Run <code>npm test</code></p></li></ol>'), expected: ['failed'] },
]));
