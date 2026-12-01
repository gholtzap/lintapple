export interface AlignmentCase {
  name: string;
  transform?: string;
  scale?: string;
  zoom?: number;
  outer?: boolean;
  nested?: boolean;
  border?: boolean;
  align?: 'left' | 'right' | 'center';
  child?: 'left' | 'right';
  attribute?: boolean;
  expected: boolean;
}
export const alignmentCases: AlignmentCase[] = [
  { name: 'scaled-right', transform: 'scale(1.5)', expected: false },
  { name: 'unscaled-right', expected: false },
  { name: 'scaled-left', transform: 'scale(1.5)', align: 'left', expected: true },
  { name: 'unscaled-left', align: 'left', expected: true },
  { name: 'scaled-center', transform: 'scale(1.5)', align: 'center', expected: true },
  { name: 'scale-property', scale: '1.5', expected: false },
  { name: 'zoom', zoom: 1.5, expected: false },
  { name: 'reduced', transform: 'scale(.75)', expected: false },
  { name: 'asymmetric-border', transform: 'scale(1.5)', border: true, expected: false },
  { name: 'scaled-ancestor', outer: true, expected: false },
  { name: 'vertical-scale', transform: 'scale(1,1.5)', expected: false },
  { name: 'nested-scale', nested: true, expected: false },
  { name: 'align-attribute', transform: 'scale(1.5)', attribute: true, expected: false },
  { name: 'right-child', transform: 'scale(1.5)', align: 'left', child: 'right', expected: false },
  { name: 'left-child', transform: 'scale(1.5)', align: 'right', child: 'left', expected: true },
];

export const alignmentFixture = (entry: AlignmentCase) => `<!doctype html><html lang="en"><meta charset="utf-8"><title>Project activity</title><style>
html{background:white;color:#171717;font:14px/20px "SF Pro Text",system-ui}body{margin:24px}
main{display:flex;flex-direction:column;gap:24px}h1{font-size:24px;line-height:32px;font-weight:500;margin:0}
#preview{width:${entry.outer ? 220 : entry.nested ? 440 : 330}px;height:${entry.nested ? 160 : 120}px;transform:${entry.outer ? 'scale(1.5)' : entry.nested ? 'scale(.75)' : 'none'};transform-origin:top left}
table{width:220px;border-spacing:0;table-layout:fixed;font-size:12px;line-height:16px;transform:${entry.nested ? 'scale(2)' : entry.transform ?? 'none'};scale:${entry.scale ?? 'none'};zoom:${entry.zoom ?? 1};transform-origin:top left}
th,td{padding:8px 16px;border-bottom:1px solid #ddd;font-weight:400}th{color:#555}th:first-child,td:first-child{text-align:left}th:last-child{text-align:right}
#tasks{font-variant-numeric:tabular-nums;${entry.attribute ? '' : `text-align:${entry.align ?? 'right'};`}${entry.border ? 'border-left:2px solid #aaa;border-right:4px solid #aaa;' : ''}}
</style><body><main data-ui-stack><h1>Project activity</h1><div id="preview"><table><colgroup><col style="width:120px"><col style="width:100px"></colgroup><thead><tr><th scope="col">Project</th><th scope="col">Open tasks</th></tr></thead><tbody><tr><td>Field notes</td><td id="tasks"${entry.attribute ? ' align="right"' : ''}>${entry.child ? `<div id="value" style="text-align:${entry.child}">18</div>` : '<span id="value">18</span>'}<span id="content-edge" style="display:block;height:0"></span></td></tr></tbody></table></div></main></body></html>`;
