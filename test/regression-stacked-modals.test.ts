import { test } from 'node:test';
import { auditCases, html } from './audit-cases.js';

const settings = (attrs = '') => `<div ${attrs}><div role="dialog" aria-modal="true" aria-label="Settings" style="position:fixed;inset:40px;background:#eee;padding:16px"><button id="open">Open confirm</button></div></div>`;
const confirm = '<div role="alertdialog" aria-modal="true" aria-label="Confirm" style="position:fixed;inset:120px;background:#ddd;padding:16px"><button id="ok">OK</button></div>';
const page = (lower: string, focus: string) => html('', `<main><button id="page">Page</button></main>${lower}${confirm}<script>${focus}</script>`);

test('stacked modal dialogs require focus only in the top dialog', () => auditCases('regression-stacked-modals', 'dialog-focus', [
  { name: 'focus in the top dialog', html: page(settings(), 'ok.focus()'), expected: [] },
  { name: 'lower dialog inside aria-hidden', html: page(settings('aria-hidden="true"'), 'ok.focus()'), expected: [] },
  { name: 'lower dialog inside inert', html: page(settings('inert'), 'ok.focus()'), expected: [] },
  { name: 'focus in the lower dialog', html: page(settings(), 'open.focus()'), expected: ['failed'] },
  { name: 'focus outside both dialogs', html: page(settings(), 'page.focus()'), expected: ['failed'] },
  { name: 'only dialog inside aria-hidden', html: html('', `<button id="page">Page</button>${settings('aria-hidden="true"')}<script>page.focus()</script>`), expected: [] },
]));
