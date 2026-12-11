// The page's three states: the title over a living first frame, the film in real time with its sound, and
// free flight inside the bottle with a way back out to the windowsill.
import { FreeFlight } from './free.js';
import { cameraAt, pullFrom, PULL_START, PULL_END } from '../film/camera.js';
import { lightingAt, freeLighting, blendLighting } from '../film/light.js';
import { revealFrom, revealAt } from '../film/timeline.js';
import { FILM_LENGTH, SETTLE } from '../film/script.js';
import { renderSoundtrack, liveEars } from '../audio/score.js';
import { clamp, lerp, smoothstep } from '../core/math.js';

// the pull-back in seconds, and how far along its own clock it travels
const PULL_SECONDS = PULL_END - PULL_START;
const PULL_SPAN = 7.4;
const DIVE_TO = [[262, 13, 178], [168, 17, 62]];
const DRY = { amount: 0, slide: 0 };

export function runPlayer({ ui, canvas, camera, draw, renderFilm }) {
  const flight = new FreeFlight(canvas);
  let mode = 'start';
  let t = 0, playing = false;
  let out = 0, outTarget = 0, drift = 0, light = null, before = null;
  let actx = null, master = null, source = null, ears = null, buffer = null, muted = false;
  let idleTimer = 0;

  // made quietly in the background so that play starts with sound
  const soundtrack = () => renderSoundtrack().then((b) => {
    buffer = b;
    if (mode === 'film' && playing) startSound();
  }).catch((e) => console.warn('[audio]', e));
  setTimeout(soundtrack, 300);

  const audio = () => {
    if (!actx) {
      actx = new AudioContext();
      master = actx.createGain();
      master.gain.value = muted ? 0 : 1;
      master.connect(actx.destination);
    }
    actx.resume();
  };
  const stopSound = () => {
    try { source?.stop(); } catch {}
    source?.disconnect();
    source = null;
  };
  const startSound = () => {
    stopSound();
    if (!buffer || !actx) return;
    source = actx.createBufferSource();
    source.buffer = buffer;
    source.connect(master);
    source.start(0, clamp(t, 0, buffer.duration - 0.05));
  };
  const hushEars = (quiet) => ears?.sound.master.gain.setTargetAtTime(quiet ? 0 : 0.9, actx.currentTime, 0.15);

  const wake = () => {
    ui.idle(false);
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => ui.idle(playing && mode === 'film'), 2200);
  };

  function watch() {
    audio();
    mode = 'film';
    t = 0;
    playing = true;
    flight.enabled = false;
    flight.release();
    hushEars(true);
    startSound();
    ui.show('film');
    ui.paused(false);
    wake();
  }

  function toggle() {
    playing = !playing;
    if (playing) { audio(); startSound(); } else stopSound();
    ui.paused(!playing);
    wake();
  }

  function fly(atWindow = false) {
    audio();
    stopSound();
    // taking over mid-flight starts you where the film camera is
    if (mode === 'film' && !atWindow && t < PULL_START) {
      const p = cameraAt(t, camera.aspect);
      flight.lookAt(p.pos.toArray(), p.look.toArray());
      light = lightingAt(t);
    } else {
      flight.lookAt(...DIVE_TO);
      light = null;
    }
    out = atWindow || (mode === 'film' && t >= PULL_START) ? 1 : 0;
    outTarget = atWindow ? 1 : 0;
    drift = atWindow ? FILM_LENGTH - SETTLE : 0;
    mode = 'free';
    flight.enabled = true;
    flight.moved = false;
    ears ??= liveEars(actx, master);
    hushEars(false);
    ui.show('free');
  }

  ui.bind({
    watch,
    toggle,
    fly: () => fly(false),
    pull: () => {
      outTarget = outTarget > 0.5 ? 0 : 1;
      if (outTarget === 1 && out === 0) drift = 0;
      flight.release();
    },
    mute: () => {
      muted = !muted;
      if (master) master.gain.setTargetAtTime(muted ? 0 : 1, actx.currentTime, 0.05);
      ui.muted(muted);
    },
    seek: (x) => {
      t = clamp(x) * (FILM_LENGTH - 0.1);
      if (playing) startSound();
      wake();
    },
    lift: (v) => { flight.lift = v; },
  });

  addEventListener('pointermove', () => mode === 'film' && wake());
  canvas.addEventListener('pointerup', () => mode === 'film' && toggle());
  addEventListener('keydown', (e) => {
    if (mode === 'film' && e.code === 'Space' && !e.target.closest?.('button')) {
      e.preventDefault();
      toggle();
    }
    if (mode === 'start' && e.code === 'Enter' && !e.target.closest?.('button')) watch();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      if (mode === 'film' && playing) toggle();
      actx?.suspend();
    } else actx?.resume();
  });

  let last = null, clock = 0;
  const loop = (now) => {
    const dt = last === null ? 0 : Math.min(0.1, (now - last) / 1000);
    last = now;
    clock += dt;

    if (mode === 'start') {
      draw({
        time: 200 + clock, light: lightingAt(0.4), pose: cameraAt(0.4, camera.aspect), near: 0.6,
        reveal: revealAt(0), shutter: 0, wet: DRY, free: true,
      });
    } else if (mode === 'film') {
      if (playing) t += dt;
      if (t >= FILM_LENGTH) {
        fly(true);
      } else {
        renderFilm(t, playing ? {} : { shutter: 0 });
        ui.progress(t, FILM_LENGTH);
      }
    } else {
      // free flight
      const step = dt / PULL_SECONDS * 1.25;
      out = outTarget > out ? Math.min(outTarget, out + step) : Math.max(outTarget, out - step);
      flight.enabled = out === 0;
      if (out === 0) flight.update(dt);
      drift = out >= 1 ? drift + dt : drift;

      const here = freeLighting(flight.pos);
      light = light ? blendLighting(light, here, 1 - Math.exp(-dt * 0.9)) : here;
      const r = 40 + out * PULL_SPAN;
      const morning = smoothstep(40.2, 44.5, r);
      const L = morning > 0 ? blendLighting(light, lightingAt(PULL_END + 1), morning) : light;
      const from = flight.pose(camera.aspect);
      // the slow drift at the window runs out gently so a visitor can leave the page open
      const pose = out > 0 ? pullFrom(from, out, 14 * Math.sin(Math.min(drift / 14, Math.PI / 2)), camera.aspect) : from;
      draw({
        time: 200 + clock, light: L, pose, prevPose: before || pose, near: lerp(0.6, 40, smoothstep(41.8, 46, r)),
        reveal: revealFrom(r), shutter: 0.55, wet: DRY, free: true,
      });
      before = pose;
      ears.update(pose, dt, out);
      ui.flying(outTarget > 0.5, flight.moved, flight.enabled);
    }
    requestAnimationFrame(loop);
  };
  ui.show('start');
  requestAnimationFrame(loop);
}
