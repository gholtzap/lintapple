import { test } from 'node:test';
import { auditCases, html } from './audit-cases.js';

// The back of a flip card has pale text. The browser draws it only when the card shows its back.
const card = (turn: string, back = 'backface-visibility:hidden;transform:rotateY(180deg)') => html(
  `.scene{width:240px;height:80px;perspective:600px}.card{position:relative;height:80px;transform-style:preserve-3d;${turn}}.side{position:absolute;inset:0;background:white}.back{${back};color:#bbb}`,
  '<div class="scene"><div class="card"><p class="side" style="backface-visibility:hidden">Order status</p><p class="side back">Order details</p></div></div>');
test('text-contrast ignores the side of a card that the browser does not draw', () => auditCases('turned-card', 'text-contrast', [
  { name: 'card that shows its front', html: card(''), expected: [] },
  { name: 'card that shows its back', html: card('transform:rotateY(180deg)'), expected: ['failed'] },
  { name: 'card that the rotate property turns', html: card('rotate:y 180deg'), expected: ['failed'] },
  { name: 'text that is not turned', html: card('', 'backface-visibility:hidden'), expected: ['failed'] },
]));
