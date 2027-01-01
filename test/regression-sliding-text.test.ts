import { test } from 'node:test';
import { auditCases, html } from './audit-cases.js';

// The headline has its text in letters that a script moves.
const headline = (script: string) => html('.line{height:30px;overflow:hidden;font-size:18px;line-height:30px}.line span{display:inline-block}', `<div class="line"><span style="transform:translateY(14px)">News about orders</span></div><script>const text=document.querySelector('.line span');${script}</script>`);
test('content-clipping accepts text that a script moves, but not text that stays cut', () => auditCases('sliding-text', 'content-clipping', [
  { name: 'text that moves up and down', html: headline("setInterval(()=>text.style.transform=`translateY(${14+8*Math.sin(performance.now()/90)}px)`,16)"), expected: [] },
  { name: 'text that stays cut', html: headline(''), expected: ['failed'] },
  { name: 'text that stays cut while its color changes', html: headline("let on=0;setInterval(()=>text.style.color=(on^=1)?'#222':'#333',16)"), expected: ['failed'] },
]));
