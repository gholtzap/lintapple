import { test } from 'node:test';
import { auditCases, html } from './audit-cases.js';

// The check reads the animations of the page, and then it waits for the end of a fade. The message changes again shortly after that.
const page = (after: string) => html('#message{color:#bbb}', `<p>Orders</p><p id="message">Saved</p><script>
let step=0,timer;const message=document.querySelector('#message'),read=document.getAnimations;
const fade=setInterval(()=>{message.style.opacity=String(.7+.2*Math.sin(step++/3))},16);
document.getAnimations=function(){clearTimeout(timer);timer=setTimeout(()=>{${after}},250);return read.call(this)};
</script>`);
test('text-contrast continues when the page removes a message that fades', () => auditCases('removed-fade', 'text-contrast', [
  { name: 'message removed during the fade', html: page('message.remove()'), expected: [] },
  { name: 'message that stays after the fade', html: page("clearInterval(fade);message.style.opacity='1'"), expected: ['failed'] },
]));

// The message becomes solid at the end of the measurement, before the check waits for a fade.
const late = (color: string) => html(`#message{color:${color};opacity:.35}`, `<p>Orders</p><p id="message">Saved</p><script>
const message=document.querySelector('#message'),read=document.getAnimations;
document.getAnimations=function(){setTimeout(()=>{message.style.opacity='1'});return read.call(this)};
</script>`);
test('text-contrast measures a message again when its fade ends during the check', () => auditCases('ended-fade', 'text-contrast', [
  { name: 'dark message', html: late('#333'), expected: [] },
  { name: 'pale message', html: late('#aaa'), expected: ['failed'] },
]));
