export const overhangCases = [
  { name: 'overhang', offsets: [8], expected: 'after' },
  { name: 'aligned', offsets: [0], expected: '' },
  { name: 'inset', offsets: [-8], expected: 'before' },
  { name: 'left-aligned', offsets: [0], align: 'left', expected: 'before' },
  { name: 'positive-tolerance', offsets: [1], expected: '' },
  { name: 'positive-outside-tolerance', offsets: [1.25], expected: 'after' },
  { name: 'negative-tolerance', offsets: [-1], expected: '' },
  { name: 'negative-outside-tolerance', offsets: [-1.25], expected: 'before' },
  { name: 'scaled-overhang', offsets: [8], scale: 1.5, expected: 'after' },
  { name: 'mixed-lines', offsets: [-2, 8], expected: 'after' },
];

export const overhangFixture = (entry: typeof overhangCases[number]) => `<!doctype html><html lang="en"><meta charset="utf-8"><title>Project activity</title><style>
html{background:white;color:#171717;font:14px/20px "SF Pro Text",system-ui}body{margin:24px}main{display:flex;flex-direction:column;gap:24px}h1{font-size:24px;line-height:32px;font-weight:500;margin:0}
table{width:320px;border-spacing:0;table-layout:fixed;font-size:14px;line-height:20px}th,td{padding:8px 16px;border-bottom:1px solid #ddd;font-weight:400;text-align:left}th{color:#555}th:last-child,td:last-child{text-align:right;font-variant-numeric:tabular-nums}
#tasks{text-align:${entry.align ?? 'right'};scale:${entry.scale ?? 1};transform-origin:top right}
</style><body><main data-ui-stack><h1>Project activity</h1><table><colgroup><col style="width:220px"><col style="width:100px"></colgroup><thead><tr><th scope="col">Project</th><th scope="col">Tasks</th></tr></thead><tbody><tr><td>Field notes</td><td id="tasks">${entry.offsets.map((offset, index) => `<div><span class="digits" style="position:relative;left:${offset}px">${index ? '9' : '18'}</span></div>`).join('')}<span id="content-edge" style="display:block;height:0"></span></td></tr><tr><td>Research</td><td>9</td></tr></tbody></table></main></body></html>`;
