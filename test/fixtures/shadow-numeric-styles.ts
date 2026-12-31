export interface NumberCase {
  name: string;
  tree: 'shadow' | 'light' | 'nested' | 'generated' | 'slotted';
  variant: 'proportional-nums' | 'tabular-nums';
  hidden?: boolean;
}
export const numberCases: NumberCase[] = [
  { name: 'shadow-proportional', tree: 'shadow', variant: 'proportional-nums' },
  { name: 'shadow-tabular', tree: 'shadow', variant: 'tabular-nums' },
  { name: 'light-proportional', tree: 'light', variant: 'proportional-nums' },
  { name: 'light-tabular', tree: 'light', variant: 'tabular-nums' },
  { name: 'nested-proportional', tree: 'nested', variant: 'proportional-nums' },
  { name: 'generated-proportional', tree: 'generated', variant: 'proportional-nums' },
  { name: 'generated-tabular', tree: 'generated', variant: 'tabular-nums' },
  { name: 'hidden-proportional', tree: 'shadow', variant: 'tabular-nums', hidden: true },
  { name: 'slotted-proportional', tree: 'slotted', variant: 'proportional-nums' },
];

export const numberFixture = (entry: NumberCase) => `<!doctype html><html lang="en"><meta charset="utf-8"><title>Project activity</title><style>
html{background:#fff;color:#171717;font:14px/20px "SF Pro Text",system-ui}body{margin:24px}
main{display:flex;flex-direction:column;gap:24px;max-width:360px}header{display:flex;flex-direction:column;gap:8px}
h1{font-size:24px;line-height:32px;font-weight:500;margin:0}p{margin:0}
#metric{display:flex;align-items:baseline;gap:8px}#total{font-size:24px;line-height:32px;font-variant-numeric:tabular-nums}
button{font:inherit;color:inherit;box-sizing:border-box;height:40px;padding:0 16px;border:1px solid #888;border-radius:4px;background:#f5f5f5}
button:focus-visible{outline:2px solid #171717;outline-offset:2px}
</style><body><main data-ui-stack><header data-ui-stack><h1>Project activity</h1><p id="project">Field notes</p></header>
<p id="metric"><span id="total" data-ui-number></span><span>open tasks</span></p>
<div data-ui-actions><button id="next" type="button">Next project</button></div></main><script data-static>{
const entry=${JSON.stringify(entry)};
const host=document.querySelector('#total');
let root=entry.tree==='light'?host:host.attachShadow({mode:'open'});
if(entry.tree==='nested'){const inner=document.createElement('span');root.append(inner);root=inner.attachShadow({mode:'open'});}
const value=document.createElement('span');value.id='value';value.style.fontVariantNumeric=entry.variant;
if(entry.tree==='slotted'){root.innerHTML='<slot></slot>';host.append(value);}else root.append(value);
if(entry.hidden){const hidden=document.createElement('span');hidden.hidden=true;hidden.style.fontVariantNumeric='proportional-nums';hidden.textContent='111';root.append(hidden);}
const sheet=document.createElement('style');root.append(sheet);
let second=false;
const render=()=>{const text=second?'888':'111';document.querySelector('#project').textContent=second?'Release plan':'Field notes';
if(entry.tree==='generated'){value.dataset.value=text;sheet.textContent='#value::before{content:attr(data-value)}';}else value.textContent=text;};
document.querySelector('#next').onclick=()=>{second=!second;render();};render();
}</script></body></html>`;
