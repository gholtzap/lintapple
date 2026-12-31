export interface SummaryCase {
  name: string;
  tree: 'shadow' | 'light' | 'nested' | 'slot';
  area: 'summary' | 'body' | 'second-summary' | 'nested-body';
  valid?: boolean;
  expected: number[];
}
export const summaryCases: SummaryCase[] = [
  { name: 'shadow-summary', tree: 'shadow', area: 'summary', expected: [1, 1, 1] },
  { name: 'light-summary', tree: 'light', area: 'summary', expected: [1, 1, 1] },
  { name: 'valid-shadow-summary', tree: 'shadow', area: 'summary', valid: true, expected: [0, 0, 0] },
  { name: 'nested-shadow-summary', tree: 'nested', area: 'summary', expected: [1, 1, 1] },
  { name: 'slotted-summary', tree: 'slot', area: 'summary', expected: [1, 1, 1] },
  { name: 'shadow-body', tree: 'shadow', area: 'body', expected: [0, 1, 0] },
  { name: 'second-summary', tree: 'shadow', area: 'second-summary', expected: [0, 1, 0] },
  { name: 'nested-body', tree: 'shadow', area: 'nested-body', expected: [0, 1, 0] },
];

export const summaryFixture = (entry: SummaryCase) => {
  const label = entry.area === 'summary' ? 'Project details' : entry.area === 'body' ? 'Alex Morgan' : 'Review notes';
  const target = `<span id="value" style="font-family:${entry.valid ? "'SF Pro Text',system-ui" : 'Georgia'}">${label}</span>`;
  const component = entry.tree === 'light' ? target : `<summary-title id="host">${entry.tree === 'slot' ? target : ''}</summary-title>`;
  return `<!doctype html><html lang="en"><meta charset="utf-8"><title>Field notes</title><style>
html{background:white;color:#171717;font:14px/20px "SF Pro Text",system-ui}body{margin:24px}main{display:flex;flex-direction:column;gap:24px}h1{font-size:24px;line-height:32px;font-weight:500;margin:0}
details{width:320px}summary{padding:12px 16px;border-bottom:1px solid #ddd;cursor:pointer}summary+summary{margin-top:8px}summary-title,nested-title{display:inline}dl{display:grid;grid-template-columns:100px 1fr;gap:8px;margin:16px}dt{color:#555}dd{margin:0}
</style><body><main data-ui-stack><h1>Field notes</h1><details id="panel"><summary id="toggle">${entry.area === 'summary' ? component : 'Project details'}</summary>${entry.area === 'second-summary' ? `<summary>${component}</summary>` : ''}<dl><dt>Owner</dt><dd>${entry.area === 'body' ? component : 'Alex Morgan'}</dd><dt>Next review</dt><dd>8 December</dd></dl>${entry.area === 'nested-body' ? `<details open><summary>${component}</summary></details>` : ''}</details></main>${entry.tree === 'light' ? '' : `<script data-static>{
const root=document.querySelector('#host').attachShadow({mode:'open'});
root.innerHTML=${JSON.stringify(entry.tree === 'slot' ? '<slot></slot>' : entry.tree === 'nested' ? '<nested-title></nested-title>' : target)};
${entry.tree === 'nested' ? `root.querySelector('nested-title').attachShadow({mode:'open'}).innerHTML=${JSON.stringify(target)};` : ''}
}</script>`}</body></html>`;
};
