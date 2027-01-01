import { test } from 'node:test';
import { auditCases, html } from './audit-cases.js';

// A headline with a soft dark shadow is above a dark picture with bright parts.
const headline = (bright: string, shadow = 'text-shadow:0 2px 4px rgba(5,5,5,.8)') => html('.photo{position:relative;width:340px;height:100px}.photo svg{position:absolute;inset:0}h2{position:relative;margin:0;padding:30px 10px;color:white;font:700 32px/40px Arial,sans-serif;' + shadow + '}',
  `<div class="photo"><svg width="340" height="100" aria-hidden="true"><rect width="340" height="100" fill="#234"/>${bright}</svg><h2>Beautiful stories</h2></div>`);
const spots = [30, 90, 150, 210, 270].map(x => `<rect x="${x}" y="30" width="3" height="40" fill="#fff"/>`).join('');
test('text-contrast measures a headline with a shadow above a photo', () => auditCases('shadow-photo', 'text-contrast', [
  { name: 'small bright spots', html: headline(spots), expected: [] },
  { name: 'bright area behind some words', html: headline('<rect x="120" width="220" height="100" fill="#fff"/>'), expected: ['unresolved'] },
]));
