// The recording path: each film frame is drawn the way a camera with an open shutter would see it, several
// instants averaged together, at twice the size, then scaled down. Far too slow for real time, which is the point.
import * as THREE from 'three/webgpu';
import { wgslFn, texture, sampler, uniform, screenCoordinate } from 'three/tsl';
import { makePass, runPass, makeTarget } from '../core/gpu.js';
import { shutterAt } from './timeline.js';

const share = wgslFn(/* wgsl */`
fn share(p: vec2f, res: vec2f, src: texture_2d<f32>, s: sampler, weight: f32) -> vec4f {
  return vec4f(textureSampleLevel(src, s, p / res, 0.0).rgb * weight, 1.0);
}
`);

// at half size each output pixel lands between four source pixels, so one linear tap is their average
const shrink = wgslFn(/* wgsl */`
fn shrink(p: vec2f, res: vec2f, src: texture_2d<f32>, s: sampler) -> vec4f {
  return vec4f(textureSampleLevel(src, s, p / res, 0.0).rgb, 1.0);
}
`);

export function createRecorder({ renderer, post, reveal, camera, prevCamera, renderFilm }) {
  let key = '';
  let frame, sum, out, addPass, shrinkPass;
  const weight = uniform(1);

  const setup = (w, h, scale) => {
    const next = `${w}x${h}x${scale}`;
    if (next === key) return;
    key = next;
    camera.aspect = prevCamera.aspect = w / h;
    post.setSize(w * scale, h * scale);
    reveal.setSize(w * scale, h * scale, post.u);
    frame = makeTarget(w * scale, h * scale);
    sum = makeTarget(w * scale, h * scale);
    out = makeTarget(w, h, { type: THREE.UnsignedByteType });
    const f = texture(frame.texture), a = texture(sum.texture);
    addPass = makePass(share({ p: screenCoordinate.xy, res: post.u.res, src: f, s: sampler(f), weight }));
    addPass.material.transparent = true;
    addPass.material.blending = THREE.CustomBlending;
    addPass.material.blendSrc = addPass.material.blendDst = THREE.OneFactor;
    shrinkPass = makePass(shrink({ p: screenCoordinate.xy, res: uniform(new THREE.Vector2(w, h)), src: a, s: sampler(a) }));
  };

  /** Film frame at time t as RGBA bytes, top row first. */
  return async function record(t, { width = 1920, height = 1080, scale = 2, samples = 4 } = {}) {
    setup(width, height, scale);
    const shutter = shutterAt(t);
    weight.value = 1 / samples;
    renderer.setRenderTarget(sum);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    for (let k = 0; k < samples; k++) {
      const at = Math.max(0, t + (((k + 0.5) / samples - 0.5) * shutter) / 60);
      // each instant still smears over its own share of the shutter, so there are no gaps between them
      renderFilm(at, { shutter: shutter / samples, output: frame });
      renderer.autoClear = false;
      runPass(renderer, addPass, sum);
      renderer.autoClear = true;
    }
    runPass(renderer, shrinkPass, out);
    const pixels = await renderer.readRenderTargetPixelsAsync(out, 0, 0, width, height);
    renderer.setRenderTarget(null);
    return pixels;
  };
}
