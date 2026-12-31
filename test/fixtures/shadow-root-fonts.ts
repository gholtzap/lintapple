export interface RootFontCase {
  name: string;
  tree: 'raw' | 'light' | 'wrapped' | 'nested' | 'slot' | 'code' | 'child-approved' | 'reprojected';
  approved?: boolean;
  size?: number;
  contents?: boolean;
  whitespace?: boolean;
  hidden?: boolean;
  expected: string[];
}
export const rootFontCases: RootFontCase[] = [
  { name: 'shadow-raw', tree: 'raw', expected: ['font-family'] },
  { name: 'light-raw', tree: 'light', expected: ['font-family'] },
  { name: 'shadow-approved', tree: 'raw', approved: true, expected: [] },
  { name: 'shadow-wrapped', tree: 'wrapped', expected: ['font-family'] },
  { name: 'shadow-nested', tree: 'nested', expected: ['font-family'] },
  { name: 'shadow-slotted', tree: 'slot', expected: ['font-family'] },
  { name: 'shadow-whitespace', tree: 'raw', whitespace: true, expected: [] },
  { name: 'shadow-code', tree: 'code', expected: [] },
  { name: 'shadow-child-approved', tree: 'child-approved', expected: [] },
  { name: 'shadow-hidden', tree: 'raw', hidden: true, expected: [] },
  { name: 'shadow-contents', tree: 'raw', contents: true, expected: ['font-family'] },
  { name: 'shadow-size', tree: 'raw', approved: true, size: 17, expected: ['font-size'] },
  { name: 'shadow-both', tree: 'raw', size: 17, expected: ['font-family', 'font-size'] },
  { name: 'shadow-reprojected', tree: 'reprojected', expected: ['font-family'] },
];

export const rootFontFixture = (entry: RootFontCase) => {
  const value = entry.whitespace ? ' ' : '8 December';
  const style = `font-family:${entry.approved ? "'SF Pro Text',system-ui" : 'Georgia'};font-size:${entry.size ?? 14}px;display:${entry.contents ? 'contents' : 'inline'};${entry.hidden ? 'visibility:hidden;' : ''}${entry.whitespace ? 'white-space:pre;' : ''}`;
  const component = entry.tree === 'light' ? `<span id="value" style="${style}">${value}</span>` : `<review-value id="${entry.tree === 'raw' || entry.tree === 'slot' ? 'value' : 'outer'}" style="${style}">${entry.tree === 'slot' || entry.tree === 'reprojected' ? value : ''}</review-value>`;
  const content = entry.tree === 'wrapped' ? `<span id="value">${value}</span>` : entry.tree === 'code' ? `<code id="value">${value}</code>` : entry.tree === 'child-approved' ? `<span id="value" style="font-family:'SF Pro Text',system-ui">${value}</span>` : entry.tree === 'nested' ? '<review-part id="value"></review-part>' : entry.tree === 'slot' ? '<slot></slot>' : entry.tree === 'reprojected' ? '<forward-value><slot id="value"></slot></forward-value>' : value;
  return `<!doctype html><html lang="en"><meta charset="utf-8"><title>Field notes</title><style>
html{background:white;color:#171717;font:14px/20px "SF Pro Text",system-ui}body{margin:24px}main{display:flex;flex-direction:column;gap:24px}h1{font-size:24px;line-height:32px;font-weight:500;margin:0}dl{display:grid;grid-template-columns:100px 1fr;gap:8px;margin:0}dt{color:#555}dd{margin:0}
</style><body><main data-ui-stack><h1>Field notes</h1><dl><dt>Owner</dt><dd>Alex Morgan</dd><dt>Next review</dt><dd id="component">${component}</dd></dl></main>${entry.tree === 'light' ? '' : `<script data-static>{
const host=document.querySelector('review-value');
const root=host.attachShadow({mode:'open'});root.innerHTML=${JSON.stringify(content)};
${entry.tree === 'nested' ? `root.querySelector('review-part').attachShadow({mode:'open'}).textContent=${JSON.stringify(value)};` : ''}
${entry.tree === 'reprojected' ? "root.querySelector('forward-value').attachShadow({mode:'open'}).innerHTML='<slot></slot>';" : ''}
}</script>`}</body></html>`;
};
