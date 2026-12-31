export interface RenderedNumericCase {
  name: string;
  tree: 'shadow' | 'light' | 'raw' | 'nested' | 'slot';
  offset: number;
  scale?: number;
  compact?: boolean;
  align?: 'left' | 'right';
  hidden?: boolean;
  expected: 'before' | 'after' | 'left' | '';
}
export const renderedNumericCases: RenderedNumericCase[] = [
  { name: 'shadow-inset', tree: 'shadow', offset: -24, expected: 'before' },
  { name: 'shadow-aligned', tree: 'shadow', offset: 0, expected: '' },
  { name: 'light-inset', tree: 'light', offset: -24, expected: 'before' },
  { name: 'light-aligned', tree: 'light', offset: 0, expected: '' },
  { name: 'shadow-overhang', tree: 'shadow', offset: 8, expected: 'after' },
  { name: 'raw-inset', tree: 'raw', offset: -24, expected: 'before' },
  { name: 'nested-inset', tree: 'nested', offset: -24, expected: 'before' },
  { name: 'slotted-inset', tree: 'slot', offset: -24, expected: 'before' },
  { name: 'compact-left', tree: 'shadow', offset: 0, compact: true, align: 'left', expected: 'left' },
  { name: 'compact-right', tree: 'shadow', offset: 0, compact: true, align: 'right', expected: '' },
  { name: 'hidden', tree: 'shadow', offset: -24, hidden: true, expected: '' },
  { name: 'scaled-inset', tree: 'shadow', offset: -24, scale: 1.5, expected: 'before' },
  { name: 'positive-tolerance', tree: 'shadow', offset: 1, expected: '' },
  { name: 'negative-tolerance', tree: 'shadow', offset: -1, expected: '' },
  { name: 'positive-outside-tolerance', tree: 'shadow', offset: 1.25, expected: 'after' },
  { name: 'negative-outside-tolerance', tree: 'shadow', offset: -1.25, expected: 'before' },
];

export const renderedNumericFixture = (entry: RenderedNumericCase) => {
  const valueStyle = `display:${entry.compact && entry.align === 'left' ? 'block' : 'inline-block'};text-align:${entry.align ?? 'right'};transform:translateX(${entry.offset}px);${entry.hidden ? 'visibility:hidden;' : ''}`;
  const component = entry.tree === 'light' ? `<span id="digits" style="${valueStyle}">128</span>` : `<stock-value${entry.tree === 'raw' ? ` style="${valueStyle}"` : ''}>128</stock-value>`;
  const shadow = entry.tree === 'raw' ? '128' : entry.tree === 'nested' ? '<stock-part></stock-part>' : `<span id="digits" style="${valueStyle}">${entry.tree === 'slot' ? '<slot></slot>' : '128'}</span>`;
  return `<!doctype html><html lang="en"><meta charset="utf-8"><title>Stock</title><style>
html{font:14px/20px "SF Pro Text",system-ui;color:#171717;background:white}body{margin:24px}main{display:flex;flex-direction:column;gap:24px}h1{font-size:24px;line-height:32px;font-weight:500;margin:0}
table{align-self:flex-start;width:${entry.compact ? 'auto' : '320px'};max-width:100%;border-spacing:0;table-layout:${entry.compact ? 'auto' : 'fixed'}}th,td{padding:8px 16px;border-bottom:1px solid #ddd;text-align:left;font-weight:400}th{font-weight:500}th:last-child,td:last-child{text-align:right;font-variant-numeric:tabular-nums}#quantity{scale:${entry.scale ?? 1};transform-origin:top right}#content-edge{display:block;height:0}
</style><body><main data-ui-stack><h1>Stock</h1><table>${entry.compact ? '' : '<colgroup><col style="width:220px"><col style="width:100px"></colgroup>'}<thead><tr><th scope="col">Item</th><th scope="col">${entry.compact ? 'Qty' : 'Available'}</th></tr></thead><tbody><tr><td>Field notebook</td><td id="quantity" data-ui-number>${component}<span id="content-edge"></span></td></tr>${entry.compact ? '' : '<tr><td>Pencil set</td><td>24</td></tr>'}</tbody></table></main>${entry.tree === 'light' ? '' : `<script data-static>{
const root=document.querySelector('stock-value').attachShadow({mode:'open'});root.innerHTML=${JSON.stringify(shadow)};
${entry.tree === 'nested' ? `root.querySelector('stock-part').attachShadow({mode:'open'}).innerHTML=${JSON.stringify(`<span id="digits" style="${valueStyle}">128</span>`)};` : ''}
}</script>`}</body></html>`;
};
