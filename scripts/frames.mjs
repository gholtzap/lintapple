import { chromium } from 'playwright';
const sets = { default: [], nolimit: ['--disable-frame-rate-limit', '--disable-gpu-vsync'], nogpu: ['--disable-gpu'] };
const end = Date.now() + Number(process.argv[2]) * 1000;
do for (const [name, args] of Object.entries(sets)) {
  const browser = await chromium.launch({ args }), page = await browser.newPage(), times = [], shots = [];
  for (let i = 0; i < 12; i++) {
    await page.setContent(`<p>Frame ${i}`);
    let from = performance.now(); await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))); times.push(performance.now() - from);
    from = performance.now(); await page.screenshot(); shots.push(performance.now() - from);
  }
  const middle = list => list.sort((a, b) => a - b)[6].toFixed(0);
  console.log(`FRAMES ${process.argv[3]} ${name} two frames ${middle(times)} ms, screenshot ${middle(shots)} ms`);
  await browser.close();
} while (Date.now() < end && await new Promise(resolve => setTimeout(() => resolve(true), 15000)));
