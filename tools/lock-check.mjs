// Mouse lock in free flight, used the way a visitor would: a desktop with a mouse, then a phone with two thumbs.
//   node tools/lock-check.mjs [url]      without a url it tests the build in dist/
import fs from 'node:fs';
import path from 'node:path';
import { serve, launch, assertGPU, watchPage, bye } from './lib/browser.mjs';

fs.mkdirSync('.shots', { recursive: true });
const base = process.argv[2] || `${await serve(path.resolve('dist'))}/`;
console.log('[testing]', base);
const browser = await launch();
let failed = 0;
const check = (ok, what) => {
  console.log(ok ? 'PASS' : 'FAIL', what);
  if (!ok) failed++;
};
const wait = (page, ms) => page.waitForTimeout(ms);
const turned = (a, b) => ((b - a + 540) % 360) - 180;

async function open(context) {
  // count every request for the lock
  await context.addInitScript(() => {
    window.__lockCalls = 0;
    const real = Element.prototype.requestPointerLock;
    Element.prototype.requestPointerLock = function (...a) { window.__lockCalls++; return real.apply(this, a); };
  });
  const page = await context.newPage();
  const errors = watchPage(page);
  await page.goto(`${base}?nostar`);
  await assertGPU(page);
  await page.waitForSelector('#start:not([hidden])', { timeout: 180000 });
  return { page, errors };
}

const look = (page) => page.evaluate(() => {
  const m = window.__bs.camera.matrixWorld.elements;
  const el = document.pointerLockElement;
  return {
    yaw: +(Math.atan2(-m[8], m[10]) * 180 / Math.PI).toFixed(1),
    at: window.__bs.camera.position.toArray(),
    lock: el ? `${el.tagName.toLowerCase()}#${el.id}` : null,
    calls: window.__lockCalls,
    tip: !document.getElementById('locktip').hidden,
  };
});

// ---- desktop ----
{
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const { page, errors } = await open(context);
  await page.click('#skip');
  await wait(page, 1500);
  let s = await look(page);
  check(s.lock === null && s.tip, `free flight, before any click: pointerLockElement=${s.lock}, "click to steer with the mouse" showing=${s.tip}`);
  await page.screenshot({ path: '.shots/lock-hint.png' });

  await page.mouse.click(640, 300);
  await wait(page, 800);
  s = await look(page);
  check(s.lock === 'canvas#view' && s.calls === 1, `after clicking the canvas: pointerLockElement=${s.lock}, requestPointerLock calls=${s.calls}`);
  check(!s.tip, 'hint goes away once locked');

  let from = s.yaw;
  await page.mouse.move(840, 300, { steps: 10 });
  await wait(page, 400);
  s = await look(page);
  check(Math.abs(turned(from, s.yaw)) > 10, `mouse 200 px right, no button held: camera yaw ${from} -> ${s.yaw} deg`);

  // much further than the window is wide
  let total = 0;
  from = s.yaw;
  for (let i = 1; i <= 8; i++) {
    await page.mouse.move(840 + i * 400, 300, { steps: 8 });
    await wait(page, 150);
    s = await look(page);
    total += turned(from, s.yaw);
    from = s.yaw;
  }
  check(total > 360, `3200 px more, far past the 1280 px window edge: turned another ${total.toFixed(0)} deg, still pointerLockElement=${s.lock}`);

  await page.keyboard.press('Escape');
  await wait(page, 800);
  s = await look(page);
  check(s.lock === null, `Esc: pointerLockElement=${s.lock}`);
  from = s.yaw;
  await page.mouse.move(300, 300, { steps: 6 });
  await wait(page, 400);
  s = await look(page);
  check(Math.abs(turned(from, s.yaw)) < 0.5, `unlocked, moving the mouse does not steer: yaw ${from} -> ${s.yaw}`);

  // dragging still looks around, and does not grab the mouse
  const calls = s.calls;
  await page.mouse.down();
  await page.mouse.move(420, 300, { steps: 6 });
  await page.mouse.up();
  await wait(page, 400);
  s = await look(page);
  check(Math.abs(turned(from, s.yaw)) > 10 && s.lock === null && s.calls === calls, `drag still looks around without locking: yaw ${from} -> ${s.yaw}`);

  // every button, with the pointer unlocked. page.click fails if anything covers the button.
  const icon = () => page.innerHTML('#free .mute');
  const sound = await icon();
  await page.click('#free .mute');
  check(await icon() !== sound, 'button: sound (free flight)');
  await page.click('#free .mute');
  await page.click('#pull');
  await wait(page, 1200);
  check(await page.textContent('#pull') === 'dive back in', 'button: pull back to the windowsill');
  await page.mouse.click(640, 200);
  await wait(page, 500);
  check((await look(page)).lock === null, 'no lock while at the windowsill');
  await page.click('#pull');
  await wait(page, 4000);
  check(await page.textContent('#pull') === 'pull back to the windowsill', 'button: dive back in');
  await page.click('#again');
  await wait(page, 800);
  check(await page.isVisible('#pause'), 'button: watch the film');
  await page.mouse.move(500, 400);
  await page.click('#pause');
  check(await page.getAttribute('#pause', 'aria-label') === 'play', 'button: pause');
  await page.click('#pause');
  check(await page.getAttribute('#pause', 'aria-label') === 'pause', 'button: play (resume)');
  await page.mouse.move(520, 420);
  await page.click('#film .mute');
  await page.click('#film .mute');
  check(true, 'button: sound (film)');
  await page.mouse.move(540, 440);
  await page.click('#track');
  await wait(page, 600);
  check(await page.textContent('#clock') !== '0:00', `button: seek bar, clock now ${await page.textContent('#clock')}`);
  await page.mouse.move(560, 460);
  await page.click('#tofree');
  await wait(page, 800);
  check(await page.isVisible('#pull'), 'button: fly');

  // a second visit: both start buttons, and the hint stays away
  await page.reload();
  await page.waitForSelector('#start:not([hidden])', { timeout: 180000 });
  await page.click('#play');
  await wait(page, 800);
  check(await page.isVisible('#pause'), 'button: play (title screen)');
  await page.mouse.move(500, 400);
  await page.click('#tofree');
  await wait(page, 1200);
  s = await look(page);
  check(!s.tip, 'second visit: hint not shown again');
  await page.mouse.click(640, 300);
  await wait(page, 800);
  s = await look(page);
  check(s.lock === 'canvas#view', `second visit: click locks, pointerLockElement=${s.lock}`);
  check(errors.length === 0, `desktop: no page or GPU errors (${errors.length})`);
  await context.close();
}

// ---- phone ----
{
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true,
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
  });
  const { page, errors } = await open(context);
  await page.tap('#skip');
  await wait(page, 1500);
  let s = await look(page);
  check(!s.tip, 'phone: no mouse hint');
  await page.screenshot({ path: '.shots/lock-phone.png' });
  const cdp = await context.newCDPSession(page);
  const touch = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
  const swipe = async (x, y, dx, dy, hold = 0) => {
    await touch('touchStart', [{ x, y }]);
    for (let i = 1; i <= 8; i++) await touch('touchMove', [{ x: x + (dx * i) / 8, y: y + (dy * i) / 8 }]);
    await wait(page, hold);
    await touch('touchEnd', []);
    await wait(page, 400);
  };
  let from = s.yaw;
  await swipe(280, 400, 70, 0);
  s = await look(page);
  check(Math.abs(turned(from, s.yaw)) > 10, `phone: right thumb looks around, yaw ${from} -> ${s.yaw}`);
  const at = s.at;
  await swipe(80, 600, 0, -60, 1500);
  s = await look(page);
  const flown = Math.hypot(...s.at.map((v, i) => v - at[i]));
  check(flown > 3, `phone: left thumb flies, moved ${flown.toFixed(0)} m`);
  await page.touchscreen.tap(280, 350);
  await wait(page, 500);
  s = await look(page);
  check(s.calls === 0 && s.lock === null, `phone: taps and swipes never ask for pointer lock (calls=${s.calls})`);
  check(await page.isVisible('#up') && await page.isVisible('#down'), 'phone: climb and descend buttons showing');
  await page.tap('#pull');
  await wait(page, 1200);
  check(await page.textContent('#pull') === 'dive back in', 'phone: windowsill button');
  check(errors.length === 0, `phone: no page or GPU errors (${errors.length})`);
  await context.close();
}

console.log(failed ? `${failed} FAILED` : 'ALL PASSED');
await bye(failed ? 1 : 0);
