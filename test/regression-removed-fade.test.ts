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

// An empty section lies over this text while the text is partly transparent. The check then calculates the color of the text from the styles of the page.
const section = '<div style="position:relative;margin-top:-30px;height:60px"></div>';
const beside = (color: string, after: string) => page(after).replace('<p id="message">Saved</p>', `<div id="message" style="position:relative;color:${color}"><a style="position:relative;z-index:3">Saved</a></div>${section}`).replace('.7+.2*', '.4+.2*');
test('text-contrast waits for the end of a fade before it reports a calculated color', () => auditCases('faded-calculation', 'text-contrast', [
  { name: 'dark text', html: beside('#333', "clearInterval(fade);message.style.opacity='1'"), expected: [] },
  { name: 'pale text', html: beside('#aaa', "clearInterval(fade);message.style.opacity='1'"), expected: ['failed'] },
  { name: 'text that stays pale', html: html('', `<div style="position:relative;color:#333;opacity:.4"><a style="position:relative;z-index:3">Saved</a></div>${section}`), expected: ['failed'] },
]));
