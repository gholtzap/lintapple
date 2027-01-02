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

// This small font draws one filled box for the word "help". It has only the letters e, h, l, and p.
const iconFont = 'AAEAAAALAIAAAwAwR1NVQrEKtBIAAAC8AAAAVE9TLzJjZmNAAAABEAAAAGBjbWFwAPkBIAAAAXAAAABEZ2x5ZhbZMtIAAAG0AAAA2GhlYWRi/0QFAAACjAAAADZoaGVhB24DiwAAAsQAAAAkaG10eBdwAcIAAALoAAAAGGxvY2EA2ACiAAADAAAAAA5tYXhwAAgABgAAAxAAAAAgbmFtZQvYI54AAAMwAAAAwHBvc3T/uAAzAAAD8AAAACAAAQAAAAoAHgAsAAFERkxUAAgABAAAAAD//wABAAAAAWxpZ2EACAAAAAEAAAABAAQABAAAAAEACAABABYAAQAIAAEABAAFAAQAAQADAAQAAQABAAIABAPoAZAABQAAAooCWAAAAEsCigJYAAABXgAyAPoAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAVEVTVABAAGUAcAOE/5wAAAOEAGQAAAABAAAAAAH0ArwAAAAgAAQAAAABAAMAAQAAAAwABAA4AAAACgAIAAIAAgBlAGgAbABw//8AAABlAGgAbABw////nP+a/5f/lAABAAAAAAAAAAAAAAABADIAAAO2ArwAAwAAAQEBAQAyAAADhAAAAAACvAAA/UQAAAABAGQAAAOEArwAAwAAAQEBAQBkAAADIAAAAAACvAAA/UQAAAABAGQAAAOEArwAAwAAAQEBAQBkAAADIAAAAAACvAAA/UQAAAABAGQAAAOEArwAAwAAAQEBAQBkAAADIAAAAAACvAAA/UQAAAABAGQAAAOEArwAAwAAAQEBAQBkAAADIAAAAAACvAAA/UQAAAABAAD/nAPoA4QAAwAAAQEBAQAAAAAD6AAA/5wD6AAA/BgAAAABAAAAAQAA6SLIE18PPPUAAwPoAAAAAAAAAAAAAAAAAAAAAAAA/5wD6AOEAAAACAACAAAAAAAAAAEAAAOE/5wAAAPoAAAAAAPoAAEAAAAAAAAAAAAAAAAAAAAGA+gAMgPoAGQD6ABkA+gAZAPoAGQD6AAAAAAAEgAkADYASABaAGwAAAABAAAABgAEAAEAAAAAAAIAAAAAAAAAAAAAAAAAAAAAAAAABgBOAAMAAQQJAAEAFAAAAAMAAQQJAAIADgAUAAMAAQQJAAMAFAAiAAMAAQQJAAQAFAA2AAMAAQQJAAUAFgBKAAMAAQQJAAYAEgBgAFQAZQBzAHQAIABJAGMAbwBuAHMAUgBlAGcAdQBsAGEAcgBUAGUAcwB0ACAASQBjAG8AbgBzAFQAZQBzAHQAIABJAGMAbwBuAHMAVgBlAHIAcwBpAG8AbgAgADEALgAwAFQAZQBzAHQASQBjAG8AbgBzAAMAAAAAAAD/tQAyAAAAAQAAAAAAAAAAAAAAAAAAAAA=';
const icon = (css: string, body: string) => html(`@font-face{font-family:"Test Icons";src:url(data:font/ttf;base64,${iconFont})}body{background:#fff}button{border:0;background:none;font:16px/1.5 system-ui}.icon{font:24px/1 "Test Icons";${css}}`, body);
const only = '<button aria-label="Help"><span class="icon" aria-hidden="true">help</span></button>';
test('text contrast measures the icon that an icon font draws for a word', () => auditCases('icon-word-contrast', 'text-contrast', [
  { name: 'faint icon button', html: icon('color:#ccc', only), expected: ['failed'] },
  { name: 'icon button above 3:1', html: icon('color:#888', only), expected: [] },
  { name: 'faint icon beside text', html: icon('color:#ccc', '<button><span class="icon" aria-hidden="true">help</span> Help</button>'), expected: [] },
  { name: 'faint icon in a disabled button', html: icon('color:#ccc', only.replace('<button', '<button disabled')), expected: [] },
]));

// The link is beside the card, and both are in one box.
const corner = (card: string, color: string) => html(`body{background:#fff}.row{position:relative;width:260px;height:80px}.card{display:block;height:80px;background:${card}}.go{position:absolute;right:8px;top:24px;width:32px;height:32px;opacity:.5;color:${color}}.go::before{content:"→"}`, '<div class="row"><div class="card"></div><a class="go" href="/orders" aria-label="Orders"></a></div>');
test('text contrast measures a faded symbol on the card below it', () => auditCases('faded-symbol-on-card', 'text-contrast', [
  { name: 'light symbol on a dark card', html: corner('#123', '#fff'), expected: [] },
  { name: 'dark symbol on a dark card', html: corner('#123', '#000'), expected: ['failed'] },
  { name: 'dark symbol on a light card', html: corner('#eee', '#000'), expected: [] },
]));

// The link to the note is beside the box of the note. The box cuts it.
const noteLink = (place: string) => html(`body{background:#fff;padding:0 40px}.note{position:relative;overflow:auto;width:240px;height:60px;background:#fbe9e9}.note div{height:200px}.self{position:absolute;${place};color:#bbb;opacity:.5}.self::before{content:"¶"}`, '<div class="note"><div>Check the order.</div><a class="self" href="#note" aria-label="Link to this note"></a></div>');
test('text contrast skips a symbol that no scroll brings into view', () => auditCases('symbol-before-scroll-region', 'text-contrast', [
  { name: 'symbol to the left of the box', html: noteLink('left:-30px;top:0'), expected: [] },
  { name: 'link that is wider than its symbol', html: noteLink('left:-22px;top:0;width:30px;text-align:center'), expected: [] },
  { name: 'symbol below the visible part', html: noteLink('left:8px;top:150px'), expected: ['failed'] },
  { name: 'symbol above the view of a region in another region', html: html('body{margin:0;background:#fff}.outer{overflow:auto;height:200px}.inner{overflow:auto;height:200px}.inner div{height:600px}a{color:#ccc}a::before{content:"★"}', '<div class="outer"><div class="inner"><a href="#save" aria-label="Save"></a><div>Orders</div></div></div><script>document.querySelector(".inner").scrollTop=100</script>'), expected: ['failed'] },
  { name: 'symbol in a region that runs from right to left', html: noteLink('left:-30px;top:0').replace('class="note"', 'class="note" dir="rtl"'), expected: ['failed'] },
]));

test('text contrast measures a symbol that a style rule adds to a button with a title', () => auditCases('titled-sort-symbol', 'text-contrast', [
  { name: 'faint sort arrow', html: html('body{background:#fff}button{border:0;background:none;color:#222;font:16px/1.5 system-ui}button::after{content:" ↕";color:#bbb}', '<button title="Sort by date">Date</button>'), expected: ['failed'] },
]));

// A soft shadow lies around the icon.
const shadowed = (background: string, color: string, shadow: string) => html(`body{background:${background}}button{border:0;background:none;color:${color};font:16px/1.5 system-ui;filter:drop-shadow(0 0 2px ${shadow})}button::before{content:"\\2715"}`, '<button aria-label="Close"></button>');
test('text contrast measures a symbol with a drop shadow when the shadow cannot change the result', () => auditCases('shadowed-symbol', 'text-contrast', [
  { name: 'dark symbol on a dark page', html: shadowed('#171717', '#444', '#000'), expected: ['failed'] },
  { name: 'light symbol on a dark page', html: shadowed('#171717', '#ddd', '#000'), expected: [] },
  { name: 'light symbol on a light page', html: shadowed('#fff', '#ddd', '#000'), expected: ['unresolved'] },
]));

// The same character can come from a style rule. These fonts use private characters for their icons.
const generated = (color: string, body: string) => html(`body{background:#fff}button{border:0;background:none;font:16px/1.5 system-ui}i::before{content:"\\e001";font-style:normal;color:${color}}`, body);
test('text contrast measures a private character that is the only content of a control', () => auditCases('private-icon-contrast', 'text-contrast', [
  { name: 'faint icon button', html: generated('#ccc', '<button aria-label="Close"><i aria-hidden="true"></i></button>'), expected: ['failed'] },
  { name: 'icon button above 3:1', html: generated('#888', '<button aria-label="Close"><i aria-hidden="true"></i></button>'), expected: [] },
  { name: 'faint icon beside text', html: generated('#ccc', '<button><i aria-hidden="true"></i> Close</button>'), expected: [] },
  { name: 'faint icon beside the text of its element', html: generated('#ccc', '<p><i title="Opens in a new window">Order history</i></p>'), expected: [] },
]));
