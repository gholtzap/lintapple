export interface ShadowPseudoCase {
  name: string;
  tree: 'raw' | 'wrapped' | 'nested' | 'light' | 'slot' | 'unslotted' | 'hidden-child';
  pseudo?: 'first-line' | 'first-letter';
  approved?: boolean;
  size?: number;
  empty?: boolean;
  whitespace?: boolean;
  hidden?: boolean;
  code?: boolean;
  inline?: boolean;
  expected: string[];
}
export const shadowPseudoCases: ShadowPseudoCase[] = [
  { name: 'raw-line', tree: 'raw', expected: ['font-family'] },
  { name: 'wrapped-line', tree: 'wrapped', expected: ['font-family'] },
  { name: 'nested-line', tree: 'nested', expected: ['font-family'] },
  { name: 'light-line', tree: 'light', expected: ['font-family'] },
  { name: 'approved-line', tree: 'raw', approved: true, expected: [] },
  { name: 'raw-letter', tree: 'raw', pseudo: 'first-letter', expected: ['font-family'] },
  { name: 'wrapped-letter', tree: 'wrapped', pseudo: 'first-letter', expected: ['font-family'] },
  { name: 'light-letter', tree: 'light', pseudo: 'first-letter', expected: ['font-family'] },
  { name: 'approved-letter', tree: 'raw', pseudo: 'first-letter', approved: true, expected: [] },
  { name: 'raw-size', tree: 'raw', approved: true, size: 17, expected: ['font-size'] },
  { name: 'raw-both', tree: 'raw', size: 17, expected: ['font-family', 'font-size'] },
  { name: 'empty', tree: 'raw', empty: true, expected: [] },
  { name: 'whitespace', tree: 'raw', whitespace: true, expected: [] },
  { name: 'hidden', tree: 'raw', hidden: true, expected: [] },
  { name: 'code', tree: 'raw', code: true, expected: [] },
  { name: 'inline', tree: 'raw', inline: true, expected: [] },
  { name: 'hidden-child', tree: 'hidden-child', expected: [] },
  { name: 'unslotted', tree: 'unslotted', expected: [] },
  { name: 'slotted-line', tree: 'slot', expected: ['font-family'] },
];

export const shadowPseudoFixture = (entry: ShadowPseudoCase) => {
  const value = entry.empty ? '' : entry.whitespace ? ' ' : 'Project ready for review';
  const component = entry.tree === 'light' ? `<p id="value">${value}</p>` : `<review-note id="value">${['slot', 'unslotted'].includes(entry.tree) ? value : ''}</review-note>`;
  const content = entry.tree === 'wrapped' ? `<span>${value}</span>` : entry.tree === 'nested' ? '<review-part></review-part>' : entry.tree === 'slot' ? '<slot></slot>' : entry.tree === 'unslotted' ? '' : entry.tree === 'hidden-child' ? `<span hidden>${value}</span>` : value;
  return `<!doctype html><html lang="en"><meta charset="utf-8"><title>Field notes</title><style>
html{background:white;color:#171717;font:14px/20px "SF Pro Text",system-ui}body{margin:24px}main{display:flex;flex-direction:column;gap:24px}h1{font-size:24px;line-height:32px;font-weight:500;margin:0}p,review-note{display:block;margin:0}#value{${entry.hidden ? 'visibility:hidden;' : ''}${entry.inline ? 'display:inline;' : ''}${entry.whitespace ? 'white-space:pre;' : ''}}#value::${entry.pseudo ?? 'first-line'}{font-family:${entry.approved ? 'system-ui' : 'Georgia'};font-size:${entry.size ?? 14}px}
</style><body><main data-ui-stack><h1>Field notes</h1>${entry.code ? `<code>${component}</code>` : entry.inline ? `<div>${component}</div>` : component}</main>${entry.tree === 'light' ? '' : `<script data-static>{
const root=document.querySelector('review-note').attachShadow({mode:'open'});root.innerHTML=${JSON.stringify(content)};
${entry.tree === 'nested' ? `root.querySelector('review-part').attachShadow({mode:'open'}).textContent=${JSON.stringify(value)};` : ''}
}</script>`}</body></html>`;
};
