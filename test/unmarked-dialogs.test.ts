import { test } from 'node:test';
import { auditCases, html } from './audit-cases.js';

// Some libraries put a dialog in the body without dialog attributes, and hide the page from screen readers.
const css = 'body{margin:0;font:16px/1.5 system-ui}.stripes{background:repeating-linear-gradient(45deg,#fff,#eee 8px);padding:24px;min-height:300px}.layer{position:fixed;inset:0;z-index:9}.shade{position:fixed;inset:0;background:rgba(0,0,0,.6)}.sheet{position:fixed;left:0;right:0;bottom:0;top:120px;background:#fff;padding:24px}';
const guard = '<div tabindex="0"></div>';
const page = ({ color = '#222', hidden = ' aria-hidden="true"', guards = guard, layer = 'layer' } = {}) => html(`${css}.stripes p{color:${color}}`,
  `<div id="root"${hidden}><main class="stripes"><p>Orders are ready</p><p><button>Refresh orders</button></p></main></div><div class="${layer}" role="presentation"><div class="shade" aria-hidden="true"></div>${guards}<div class="sheet" tabindex="-1"><h2>Examples</h2><button>Close examples</button></div>${guards}</div>`);
test('text-contrast measures the page behind an unmarked dialog as it looks after the dialog closes', () => auditCases('unmarked-dialog-contrast', 'text-contrast', [
  { name: 'readable page', html: page(), expected: [] },
  { name: 'pale page', html: page({ color: '#bbb' }), expected: ['failed'] },
]));
test('keyboard-operation accepts a hidden page behind a dialog with focus guards', () => auditCases('unmarked-dialog-focus', 'keyboard-operation', [
  { name: 'focus guards', html: page(), expected: [] },
  { name: 'no focus guards', html: page({ guards: '' }), expected: ['unresolved'] },
  { name: 'a small box is not a dialog', html: page({ layer: 'note' }).replace('class="shade"', 'class="none"').replace('class="sheet"', 'class="none"'), expected: ['failed'] },
]));

// A popup can also leave the page behind it open to screen readers. Its layer covers the window and dims the page.
const popup = (color: string, layer: string) => html(`html,body{height:100%;overflow:hidden}body{margin:0;font:16px/1.5 system-ui}main{padding:24px}input{background:#fff;border:1px solid #666;padding:8px}main p{color:${color}}input::placeholder{color:${color};opacity:1}.layer{position:absolute;inset:0;z-index:50;${layer}}.shade{position:absolute;inset:0;background:#e3e8ec;opacity:.7}.box{position:absolute;left:20px;right:20px;bottom:20px;background:#fff;padding:16px}`,
  '<main><p>Connect to your server</p><input aria-label="Address" placeholder="Server address"></main><div class="layer"><div class="shade"></div><div class="box"><p style="color:#222">Welcome</p><button>Continue</button></div></div>');
test('text-contrast measures text and fields behind a popup as they look after it closes', () => auditCases('dimmed-popup', 'text-contrast', [
  { name: 'readable page', html: popup('#333', ''), expected: [] },
  { name: 'pale page', html: popup('#aaa', ''), expected: ['failed', 'failed'] },
]));
