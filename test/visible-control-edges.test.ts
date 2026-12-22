import { test } from 'node:test';
import { auditCases, html } from './audit-cases.js';

const button = (css: string, body = '<button>Solutions</button>') => html(`button{border:0;padding:0;background:none;${css}}.card{width:200px;background:#dde}.wide{padding:0 20px}.fill{display:block;background:#dde}`, body);
const both = ['failed' as const, 'failed' as const];
test('control insets apply to edges that people can see', () => auditCases('visible-control-edges', 'content-inset', [
  { name: 'plain text button', html: button(''), expected: [] },
  { name: 'transparent border', html: button('border:2px solid transparent'), expected: [] },
  { name: 'plain button in a padded card', html: button('', '<div class="card wide"><button>Solutions</button></div>'), expected: [] },
  { name: 'background', html: button('background:#dde'), expected: both },
  { name: 'border', html: button('border:1px solid #888'), expected: both },
  { name: 'border on one side', html: button('border-left:1px solid #888'), expected: ['failed'] },
  { name: 'shadow', html: button('box-shadow:0 0 0 1px #888'), expected: both },
  { name: 'background on a pseudo-element', html: button('position:relative', '<style>button::before{content:"";position:absolute;inset:0;z-index:-1;background:#dde}</style><button>Solutions</button>'), expected: both },
  { name: 'background on a child', html: button('', '<button><span class="fill">Solutions</span></button>'), expected: both },
  { name: 'full-width button in an unpadded card', html: button('width:100%;text-align:left', '<div class="card"><button>Solutions</button></div>'), expected: ['failed'] },
]));
