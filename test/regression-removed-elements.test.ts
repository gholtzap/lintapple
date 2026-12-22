import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { checkPage } from '../src/index.js';
import { html } from './audit-cases.js';

test('a page that replaces elements during the check still gets a report', async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    // Replace every slide, label, and field on each task turn, as a live carousel or a rerender does.
    await page.setContent(html('.slide::before{content:"New"}.field::placeholder{color:#555}.inline{font-size:0}.inline span{font-size:16px}', `
      <p id="stable" style="color:#ccc">Low contrast text</p><div id="live"></div>
      <script>
        const render = () => {
          document.querySelector('#live').innerHTML = '<button class="slide" aria-label="Next slide"><svg width="16" height="16"></svg></button><p class="slide">Slide</p><label>Name <input class="field" placeholder="Your name"></label><p class="slide" style="display:contents">Boxless</p><div role="dialog" aria-modal="true" aria-label="Offer">Offer</div>';
        };
        render();
        const channel = new MessageChannel();
        channel.port1.onmessage = () => { render(); channel.port2.postMessage(null); };
        channel.port2.postMessage(null);
      </script>`));
    for (let run = 0; run < 3; run++) {
      const report = await checkPage(page);
      assert.ok(report.findings.some(f => f.rule === 'text-contrast' && f.status === 'failed'), 'elements that stay on the page are still checked');
    }
  } finally { await browser.close(); }
});
