export interface ClipCase {
  name: string;
  position: 'static' | 'absolute' | 'fixed';
  clip?: string;
  overflow?: string;
  expected: 'failed' | 'unresolved' | null;
  hitWidth?: number;
}

export const clipCases: ClipCase[] = [
  { name: 'absolute-clipped', position: 'absolute', clip: 'inset(0 120px 0 0)', expected: 'failed', hitWidth: 8 },
  { name: 'fixed-clipped', position: 'fixed', clip: 'inset(0 120px 0 0)', expected: 'failed', hitWidth: 8 },
  { name: 'flow-clipped', position: 'static', clip: 'inset(0 120px 0 0)', expected: 'failed', hitWidth: 8 },
  { name: 'absolute-valid', position: 'absolute', clip: 'inset(0)', expected: null, hitWidth: 128 },
  { name: 'fixed-valid', position: 'fixed', clip: 'inset(0)', expected: null, hitWidth: 128 },
  { name: 'absolute-at-minimum', position: 'absolute', clip: 'inset(0 113px 0 0)', expected: null, hitWidth: 15 },
  { name: 'absolute-below-minimum', position: 'absolute', clip: 'inset(0 114px 0 0)', expected: 'failed', hitWidth: 14 },
  { name: 'absolute-unsupported', position: 'absolute', clip: 'circle(4px at 4px 20px)', expected: 'unresolved' },
  { name: 'fixed-unsupported', position: 'fixed', clip: 'circle(4px at 4px 20px)', expected: 'unresolved' },
  { name: 'absolute-escapes-overflow', position: 'absolute', overflow: 'hidden', expected: null, hitWidth: 128 },
  { name: 'fixed-escapes-overflow', position: 'fixed', overflow: 'hidden', expected: null, hitWidth: 128 },
];

export const positionedClipFixture = (entry: ClipCase) => `<!doctype html>
<html lang="en"><meta charset="utf-8"><title>Project settings</title><style>
html{background:#fff;color:#171717;font:14px/20px "SF Pro Text",system-ui}
body{margin:24px}main{display:flex;flex-direction:column;gap:24px}
h1{font-size:24px;line-height:32px;font-weight:500;margin:0}p{margin:0}
#actions{position:relative;display:flex;gap:16px;align-items:start}
#frame{width:${entry.overflow ? 8 : 128}px;height:40px;clip-path:${entry.clip ?? 'none'};overflow:${entry.overflow ?? 'visible'}}
button{box-sizing:border-box;height:40px;padding:0 16px;border:1px solid #888;border-radius:4px;background:#f5f5f5;color:inherit;font:inherit}
#save{position:${entry.position};left:${entry.position === 'fixed' ? 24 : 0}px;top:${entry.position === 'fixed' ? 124 : 0}px;width:128px}
#cancel{${entry.overflow ? 'margin-left:120px;' : ''}}button:focus-visible{outline:2px solid #171717;outline-offset:2px}
</style><body><main data-ui-stack><h1>Project settings</h1><p id="name">Project name: Field notes</p>
<div id="actions" data-ui-actions><div id="frame"><button data-static id="save" type="button" onclick="document.querySelector('#name').textContent='Changes saved'">Save changes</button></div><button data-static id="cancel" type="button" onclick="document.querySelector('#name').textContent='Project name: Field notes'">Cancel</button></div>
</main></body></html>`;
