import { test } from 'node:test';
import { auditCases, html } from './audit-cases.js';

// The headline has its text in letters that a script moves.
const headline = (script: string) => html('.line{height:30px;overflow:hidden;font-size:18px;line-height:30px}.line span{display:inline-block}', `<div class="line"><span style="transform:translateY(14px)">News about orders</span></div><script>const text=document.querySelector('.line span');${script}</script>`);
test('content-clipping accepts text that a script moves, but not text that stays cut', () => auditCases('sliding-text', 'content-clipping', [
  { name: 'text that moves up and down', html: headline("setInterval(()=>text.style.transform=`translateY(${14+8*Math.sin(performance.now()/90)}px)`,16)"), expected: [] },
  { name: 'text that stays cut', html: headline(''), expected: ['failed'] },
  { name: 'text that stays cut while its color changes', html: headline("let on=0;setInterval(()=>text.style.color=(on^=1)?'#222':'#333',16)"), expected: ['failed'] },
]));

// Each digit fills a window that cuts its content. The next digit waits below it.
const rolling = (strip: string, rule = '', turn = 4, size = 100) => html(`.hour{position:absolute;left:120px;top:160px;width:130px;height:120px;overflow:hidden;transform:rotate(${turn}deg)}.hour div div{height:120px;font:${size}px/120px system-ui;text-align:center}${rule}`,
  `<div class="hour">${strip}</div>`);
test('content-clipping accepts a clock that turns and rolls its digits', () => auditCases('rolling-clock', 'content-clipping', [
  { name: 'turned digit', html: rolling('<div><div>4</div></div>', '', 4, 120), expected: [] },
  { name: 'turned digit past its window', html: rolling('<div><div style="margin-top:-60px">4</div></div>'), expected: ['failed'] },
  { name: 'next digit below', html: rolling('<div class="strip"><div>4</div><div>5</div></div>', '.strip.next{transform:translateY(-50%)}'), expected: [] },
  { name: 'last digit above', html: rolling('<div style="transform:translateY(-120px)"><div>4</div><div>5</div></div>', '', 0), expected: [] },
  { name: 'second row that never shows', html: rolling('<div><div>4</div><div>5</div></div>'), expected: ['failed'] },
]));
