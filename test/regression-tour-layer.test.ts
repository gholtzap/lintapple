import { test } from 'node:test';
import { auditCases, html } from './audit-cases.js';

// A guided tour dims the page with a shape in a drawing. Its box has an absolute position.
const tour = (color: string, modal = ' role="alertdialog" aria-modal="true" aria-label="Welcome"') => html(
  `body{margin:0}main{padding:24px;color:${color}}.layer{position:absolute;inset:0;z-index:9;pointer-events:none}.layer svg{position:absolute;inset:0;width:100%;height:100%}.layer path{pointer-events:auto;fill:rgba(10,15,20,.75)}.step{position:fixed;left:40px;top:300px;width:240px;padding:16px;background:white;z-index:10}`,
  `<main><p>Orders are ready</p></main><div class="layer"><svg aria-hidden="true"><path d="M0 0H3000V3000H0Z"/></svg></div><div class="step"${modal}><p>Welcome to your orders</p><button>Next</button></div>`);
test('text-contrast measures the page behind a tour as it looks after the tour closes', () => auditCases('tour-layer', 'text-contrast', [
  { name: 'readable page', html: tour('#222'), expected: [] },
  { name: 'pale page', html: tour('#bbb'), expected: ['failed'] },
]));
