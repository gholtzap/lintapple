export interface RawDigitCase {
  name: string;
  tree: 'raw' | 'wrapped' | 'light' | 'nested' | 'mixed' | 'child-tabular' | 'slotted' | 'raw-slot' | 'unslotted' | 'generated';
  variant: 'proportional-nums' | 'tabular-nums';
  contents?: boolean;
  hidden?: boolean;
  empty?: boolean;
  expected: boolean;
}
export const rawDigitCases: RawDigitCase[] = [
  { name: 'raw-proportional', tree: 'raw', variant: 'proportional-nums', expected: true },
  { name: 'raw-tabular', tree: 'raw', variant: 'tabular-nums', expected: false },
  { name: 'wrapped-proportional', tree: 'wrapped', variant: 'proportional-nums', expected: true },
  { name: 'light-proportional', tree: 'light', variant: 'proportional-nums', expected: true },
  { name: 'light-tabular', tree: 'light', variant: 'tabular-nums', expected: false },
  { name: 'nested-proportional', tree: 'nested', variant: 'proportional-nums', expected: true },
  { name: 'contents-proportional', tree: 'raw', variant: 'proportional-nums', contents: true, expected: true },
  { name: 'hidden', tree: 'raw', variant: 'proportional-nums', hidden: true, expected: false },
  { name: 'empty', tree: 'raw', variant: 'proportional-nums', empty: true, expected: false },
  { name: 'mixed-proportional', tree: 'mixed', variant: 'proportional-nums', expected: true },
  { name: 'child-tabular', tree: 'child-tabular', variant: 'proportional-nums', expected: false },
  { name: 'slotted-proportional', tree: 'slotted', variant: 'proportional-nums', expected: true },
  { name: 'raw-slotted-proportional', tree: 'raw-slot', variant: 'proportional-nums', expected: true },
  { name: 'unslotted', tree: 'unslotted', variant: 'tabular-nums', expected: false },
  { name: 'generated-proportional', tree: 'generated', variant: 'proportional-nums', expected: true },
];

export const rawDigitFixture = (entry: RawDigitCase) => {
  const value = entry.empty ? '' : '1188';
  const component = entry.tree === 'light' ? `<span id="value">${value}</span>` : `<span id="value">${entry.tree === 'slotted' ? '<span id="digits">1188</span>' : entry.tree === 'raw-slot' ? value : entry.tree === 'unslotted' ? '<span style="font-variant-numeric:proportional-nums">1188</span>' : ''}</span>`;
  const content = entry.tree === 'wrapped' ? `<span id="digits">${value}</span>` : entry.tree === 'nested' ? '<span id="inner"></span>' : entry.tree === 'mixed' ? '11<span id="digits" style="font-variant-numeric:tabular-nums">88</span>' : entry.tree === 'child-tabular' || entry.tree === 'unslotted' ? '<span id="digits" style="font-variant-numeric:tabular-nums">1188</span>' : entry.tree === 'slotted' || entry.tree === 'raw-slot' ? '<slot></slot>' : entry.tree === 'generated' ? '<style>:host::before{content:"1188"}</style>' : value;
  return `<!doctype html><html lang="en"><meta charset="utf-8"><title>Project activity</title><style>
html{background:white;color:#171717;font:14px/20px "SF Pro Text",system-ui}body{margin:24px}main,header{display:flex;flex-direction:column;gap:24px}header{gap:8px}h1{font-size:24px;line-height:32px;font-weight:500;margin:0}p{margin:0}#metric{display:flex;align-items:baseline;gap:8px}#total{font-size:24px;line-height:32px;font-variant-numeric:tabular-nums}#value{font-variant-numeric:${entry.tree === 'nested' ? 'tabular-nums' : entry.variant};${entry.contents ? 'display:contents;' : ''}${entry.hidden ? 'visibility:hidden;' : ''}}
</style><body><main data-ui-stack><header data-ui-stack><h1>Project activity</h1><p>Field notes</p></header><p id="metric"><span id="total" data-ui-number>${component}</span><span>open tasks</span></p></main>${entry.tree === 'light' ? '' : `<script data-static>{
const root=document.querySelector('#value').attachShadow({mode:'open'});root.innerHTML=${JSON.stringify(content)};
${entry.tree === 'nested' ? `const inner=root.querySelector('#inner');inner.style.fontVariantNumeric=${JSON.stringify(entry.variant)};inner.attachShadow({mode:'open'}).textContent=${JSON.stringify(value)};` : ''}
}</script>`}</body></html>`;
};
