export const shadowCopyCases = [
  { name: 'shadow-split', tree: 'shadow', content: 'Unlock your <span>potential</span>', expected: 1 },
  { name: 'plain-split', tree: 'plain', content: 'Unlock your <span>potential</span>', expected: 1 },
  { name: 'shadow-valid', tree: 'shadow', content: 'Review your <span>projects</span>', expected: 0 },
  { name: 'shadow-text', tree: 'shadow', content: 'Unlock your potential', expected: 1 },
  { name: 'shadow-wrapped', tree: 'shadow', content: '<span>Unlock your potential</span>', expected: 1 },
  { name: 'shadow-nested', tree: 'nested', content: 'Unlock your <product-word></product-word>', expected: 1 },
  { name: 'shadow-hidden-child', tree: 'shadow', content: 'Unlock your <span hidden>potential</span>', expected: 0 },
  { name: 'shadow-code-boundary', tree: 'shadow', content: 'Unlock <code>your</code> potential', expected: 0 },
  { name: 'shadow-br', tree: 'shadow', content: 'Unlock your<br>potential', expected: 1 },
  { name: 'shadow-generated', tree: 'shadow', content: '<style>:host::before{content:"Unlock your "}</style><span>potential</span>', expected: 1 },
  { name: 'shadow-unassigned', tree: 'unassigned', content: 'Review your <span>projects</span>', expected: 0 },
  { name: 'shadow-slot', tree: 'slot', content: '<slot></slot>', expected: 1 },
  { name: 'shadow-slot-elements', tree: 'slot-elements', content: '<slot></slot>', expected: 1 },
  { name: 'shadow-slot-reordered', tree: 'slot-reordered', content: '<slot name="start"></slot><slot name="end"></slot>', expected: 1 },
  { name: 'shadow-slot-valid', tree: 'slot-valid', content: '<slot></slot>', expected: 0 },
  { name: 'shadow-slot-hidden', tree: 'slot', content: '<slot style="display:none"></slot>', expected: 0 },
  { name: 'shadow-contents', tree: 'contents', content: 'Unlock your <span>potential</span>', expected: 1 },
  { name: 'shadow-whitespace', tree: 'shadow', content: '<span>Unlock</span> <span>your potential</span>', expected: 1 },
  { name: 'shadow-slot-whitespace', tree: 'slot-whitespace', content: '<slot></slot>', expected: 1 },
];

export const shadowCopyFixture = (entry: typeof shadowCopyCases[number]) => `<!doctype html><html lang="en"><meta charset="utf-8"><title>Project overview</title><style>
html{background:white;color:#171717;font:14px/20px "SF Pro Text",system-ui}body{margin:24px}main{display:flex;flex-direction:column;gap:24px}h1{font-size:24px;line-height:32px;font-weight:500;margin:0}p{margin:0}product-message,product-word{display:inline}#message{display:${entry.tree === 'contents' ? 'contents' : 'block'}}
</style><body><main data-ui-stack><h1>Project overview</h1>${entry.tree === 'plain' ? `<p id="message">${entry.content}</p>` : `<product-message id="message">${entry.tree === 'unassigned' ? 'Unlock your potential' : entry.tree === 'slot' ? 'Unlock your <span>potential</span>' : entry.tree === 'slot-elements' ? '<span>Unlock your </span><span>potential</span>' : entry.tree === 'slot-reordered' ? '<span slot="end">potential</span><span slot="start">Unlock your </span>' : entry.tree === 'slot-valid' ? 'Review your <span>projects</span>' : entry.tree === 'slot-whitespace' ? '<span>Unlock</span> <span>your potential</span>' : ''}</product-message>`}</main>${entry.tree === 'plain' ? '' : `<script data-static>{
const host=document.querySelector('product-message');
const root=host.attachShadow({mode:'open'});
root.innerHTML=${JSON.stringify(entry.content)};
${entry.tree === 'nested' ? "root.querySelector('product-word').attachShadow({mode:'open'}).textContent='potential';" : ''}
}</script>`}</body></html>`;
