import * as THREE from 'three/webgpu';
import { config } from './config.js';
import { U } from './core/uniforms.js';
import { World } from './world/world.js';
import { Post } from './post/post.js';
import { cameraAt, placeCamera } from './film/camera.js';
import { lightingAt, applyLighting } from './film/light.js';
import { smoothstep, lerp } from './core/math.js';
import { revealAt, shutterAt } from './film/timeline.js';
import { seaClock, FILM_LENGTH } from './film/script.js';
import { dropsAt } from './fx/lens.js';
import { Reveal } from './reveal/reveal.js';
import { fallsPath } from './fx/falls.js';
import { FALLS, caveness } from './world/places.js';
import { createUI, showFallback, hideAll } from './ui/ui.js';
import { runPlayer } from './ui/player.js';
import { renderSoundtrack, toWav } from './audio/score.js';
import { SHOTS } from './film/shots.js';
import { createRecorder } from './film/record.js';

const canvas = document.getElementById('view');
const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.6, 60000);
const prevCamera = camera.clone();

async function createRenderer() {
  if (!navigator.gpu) throw new Error('no-webgpu');
  const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
  if (!adapter) throw new Error('no-webgpu');
  const requiredLimits = {};
  for (const [key, want] of [['maxSampledTexturesPerShaderStage', 24], ['maxTextureDimension2D', 8192]]) {
    requiredLimits[key] = Math.min(want, adapter.limits[key]);
  }
  const renderer = new THREE.WebGPURenderer({ canvas, antialias: false, powerPreference: 'high-performance', requiredLimits });
  await renderer.init();
  if (!renderer.backend.isWebGPUBackend) throw new Error('no-webgpu');
  const info = renderer.backend.device.adapterInfo;
  console.log(`[bottle sea] gpu: ${info?.vendor} ${info?.architecture} ${info?.description || ''} · tier ${config.tier}`);
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;
  return renderer;
}

async function main() {
  const ui = config.hud && config.startTime === null ? createUI() : null;
  if (!ui) hideAll();
  let renderer;
  try {
    renderer = await createRenderer();
  } catch (err) {
    if (String(err.message) !== 'no-webgpu') throw err;
    showFallback();
    return;
  }
  const world = new World(renderer);
  let post = null, reveal = null;
  // shrinks the picture on machines that cannot hold the frame rate
  let scale = 1;

  const resize = () => {
    const cssW = window.innerWidth, cssH = window.innerHeight;
    let w = cssW * Math.min(devicePixelRatio, config.maxDpr), h = cssH * Math.min(devicePixelRatio, config.maxDpr);
    const k = Math.min(1, Math.sqrt(config.maxPixels / (w * h))) * scale;
    w = Math.max(2, Math.round(w * k));
    h = Math.max(2, Math.round(h * k));
    renderer.setPixelRatio(1);
    renderer.setSize(w, h, false);
    camera.aspect = prevCamera.aspect = cssW / cssH;
    post.setSize(w, h);
    reveal.setSize(w, h, post.u);
  };

  await world.build((f, label) => {
    console.log(`[load] ${Math.round(f * 100)}% ${label}`);
    ui?.loading(f, label);
  });
  reveal = new Reveal(renderer, { noise2D: world.noise2D, coast: world.coast });
  post = new Post(renderer, world);
  resize();
  addEventListener('resize', resize);

  const u = post.u;
  const foot = fallsPath().at(FALLS.lipY);
  const caveSpot = new THREE.Vector3(70, 10, -15), fallSpot = new THREE.Vector3(FALLS.x, 12, foot);

  const setPose = (cam, pose, near) => {
    placeCamera(cam, pose);
    cam.near = near;
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
  };

  /** Draw one frame from fully described conditions. */
  function draw({ time, light, pose, prevPose = pose, near, reveal: R, shutter, wet, free = false, output = null }) {
    applyLighting(U, light);
    U.time.value = time;
    U.clip.value = R.clip;
    U.skyAlpha.value = R.skyAlpha;
    reveal.appear.value = R.appear;
    setPose(camera, pose, near);
    setPose(prevCamera, prevPose, near);
    U.camPos.value.copy(camera.position);
    world.update(time, camera, prevCamera, free);
    u.wet.value = wet.amount;
    u.slide.value = wet.slide;

    const e = camera.matrixWorld.elements;
    u.cam.value.copy(camera.position);
    u.right.value.set(e[0], e[1], e[2]);
    u.up.value.set(e[4], e[5], e[6]);
    u.fwd.value.set(-e[8], -e[9], -e[10]);
    const th = Math.tan((camera.fov * Math.PI) / 360);
    u.tanh.value.set(th * camera.aspect, th);
    u.prevVP.value.multiplyMatrices(prevCamera.projectionMatrix, prevCamera.matrixWorldInverse);
    u.blur.value = shutter;
    u.exposure.value = light.exposure * (1 + 0.75 * caveness(camera.position));
    u.time.value = time;
    u.golden.value = light.golden;
    // light in the air only where there is air worth lighting
    const close = (spot, a, b) => 1 - smoothstep(a, b, camera.position.distanceTo(spot));
    u.beams.value = close(caveSpot, 75, 105);
    u.mist.value.set(FALLS.x, 1, foot + 2.5, R.active ? 0 : close(fallSpot, 150, 230));
    u.airOn.value = u.beams.value + u.mist.value.w > 0.001 ? 1 : 0;
    post.render(world.scene, camera, { reveal: R.active ? reveal : null, output });
  }

  /** The film at time t. `pose` replaces the film camera (stills and close inspection). */
  function renderFilm(t, { shutter = shutterAt(t), pose = null, output = null } = {}) {
    draw({
      time: t,
      light: lightingAt(t),
      pose: pose || cameraAt(t, camera.aspect),
      prevPose: pose || cameraAt(Math.max(0, t - 1 / 60), camera.aspect),
      near: pose ? 0.6 : lerp(0.6, 40, smoothstep(41.8, 46, seaClock(t))),
      reveal: revealAt(t),
      shutter,
      wet: dropsAt(t),
      output,
    });
  }

  const gpuDone = () => renderer.backend.device.queue.onSubmittedWorkDone();

  window.__bs = {
    ready: true,
    length: FILM_LENGTH,
    renderer,
    world,
    camera,
    async frame(t, { shutter, cam } = {}) {
      // cam = [x, y, z, lookX, lookY, lookZ, vfov]
      const pose = cam ? { pos: new THREE.Vector3(...cam.slice(0, 3)), look: new THREE.Vector3(...cam.slice(3, 6)), roll: 0, fov: cam[6] || 60 } : null;
      const opts = { pose, ...(shutter === undefined ? {} : { shutter }) };
      renderFilm(t, opts);
      renderFilm(t, opts);
      await gpuDone();
    },
    /** Average frame time over a stretch of the film, in ms, with two frames in flight as a browser runs it. */
    async bench(from = 0, frames = 60) {
      const flight = [];
      const run = async (n) => {
        for (let i = 0; i < n; i++) {
          renderFilm(from + (i % 60) / 60);
          flight.push(gpuDone());
          if (flight.length > 2) await flight.shift();
        }
        await Promise.all(flight.splice(0));
      };
      // settle first: shader compiles and the clocks coming up are not frame time
      await run(30);
      const start = performance.now();
      await run(frames);
      return (performance.now() - start) / frames;
    },
    /** The film's soundtrack as WAV bytes. */
    async soundtrack() {
      return toWav(await renderSoundtrack(48000));
    },
    renderFilm,
    /** One frame through the offline recording path, for tools/record.mjs. */
    record: createRecorder({ renderer, post, reveal, camera, prevCamera, renderFilm }),
  };

  if (config.startTime !== null) {
    renderFilm(config.startTime);
    return;
  }

  // keep the frame rate: drop resolution when frames run long, take it back when there is room
  let frames = 0, since = performance.now(), good = 0;
  const watchRate = (now) => {
    if (++frames === 45) {
      const ms = (now - since) / frames;
      frames = 0;
      since = now;
      if (document.hidden || ms > 200) good = 0;
      else if (ms > 21 && scale > 0.55) { scale = Math.max(0.55, scale - 0.12); good = 0; resize(); }
      else if (ms < 17.5 && scale < 1) {
        if (++good >= 6) { scale = Math.min(1, scale + 0.08); good = 0; resize(); }
      } else good = 0;
    }
    requestAnimationFrame(watchRate);
  };

  if (ui) {
    // shaders compile the first time they are drawn: draw each part of the film once while the loading screen is
    // still up, so nothing stutters when it first comes into view (the bottle above all)
    for (const t of [17, 55, 66, 76, 82]) {
      renderFilm(t, { shutter: 0 });
      await gpuDone();
    }
    requestAnimationFrame(watchRate);
    runPlayer({ ui, canvas, camera, draw, renderFilm });
  } else {
    // ?hud=0: just the film, over and over, for screen recording. ?cam=name holds on one moment of it.
    let start = null, held = SHOTS[config.cam] !== undefined ? { t: SHOTS[config.cam], at: 0, rate: 0 } : null;
    const now = () => (held ? held.t + ((performance.now() - held.at) / 1000) * held.rate : 0);
    window.__worldTaste = {
      ready: true,
      cameras: Object.keys(SHOTS),
      setCamera(name) { held = { t: SHOTS[name], at: performance.now(), rate: 0 }; },
      setTimeScale(rate) { held = { t: now(), at: performance.now(), rate }; },
    };
    const loop = (stamp) => {
      start ??= stamp;
      renderFilm(held ? now() : ((stamp - start) / 1000) % FILM_LENGTH);
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }
}

main().catch((err) => {
  console.error(err);
  window.__bsError = String(err.stack || err);
});
