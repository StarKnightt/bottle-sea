// The sea simulation: time-evolve the spectrum, inverse FFT it in fragment passes (all three cascades share
// one atlas, so a pass covers everything), then unpack displacement, slopes and a foam history.
import * as THREE from 'three/webgpu';
import { wgslFn, texture, uniform, screenCoordinate } from 'three/tsl';
import { makePass, runPass, makeTarget } from '../core/gpu.js';
import { makeSpectrumTexture, CASCADES } from './spectrum.js';

const evolve = wgslFn(/* wgsl */`
fn evolve(p: vec2f, h0: texture_2d<f32>, t: f32, N: f32, L: vec3f) -> vec4f {
  let n = i32(N);
  let px = vec2i(p);
  let c = px.x / n;
  let pack = px.y / n;
  let x = px.x - c * n;
  let y = px.y - pack * n;
  var len = L.x;
  if (c == 1) { len = L.y; }
  if (c == 2) { len = L.z; }
  let k = vec2f(f32(x - n / 2), f32(y - n / 2)) * 6.28318530718 / len;
  let km = length(k);
  if (km < 1e-6) { return vec4f(0.0); }
  let w = sqrt(9.81 * km);
  let s = textureLoad(h0, vec2i(c * n + x, y), 0);
  let cw = cos(w * t);
  let sw = sin(w * t);
  let h = vec2f(s.x * cw + s.y * sw, s.y * cw - s.x * sw) + vec2f(s.z * cw - s.w * sw, s.w * cw + s.z * sw);
  let ih = vec2f(-h.y, h.x);
  let kn = k / km;
  if (pack == 0) {
    let dx = ih * kn.x;
    let dz = ih * kn.y;
    let dzdx = -h * (k.x * k.y / km);
    return vec4f(dx.x - dz.y, dx.y + dz.x, h.x - dzdx.y, h.y + dzdx.x);
  }
  let sx = ih * k.x;
  let sz = ih * k.y;
  let dxdx = -h * (k.x * k.x / km);
  let dzdz = -h * (k.y * k.y / km);
  return vec4f(sx.x - sz.y, sx.y + sz.x, dxdx.x - dzdz.y, dxdx.y + dzdz.x);
}
`);

// Stockham radix-2, gather form
const butterfly = wgslFn(/* wgsl */`
fn butterfly(p: vec2f, src: texture_2d<f32>, N: f32, Ns: f32, vertical: f32) -> vec4f {
  let n = i32(N);
  let ns = i32(Ns);
  let px = vec2i(p);
  let tile = px / n;
  let loc = px - tile * n;
  let vert = vertical > 0.5;
  let j = select(loc.x, loc.y, vert);
  let m = j % (2 * ns);
  let k = m % ns;
  let i0 = (j / (2 * ns)) * ns + k;
  let i1 = i0 + n / 2;
  var a0 = tile * n + vec2i(i0, loc.y);
  var a1 = tile * n + vec2i(i1, loc.y);
  if (vert) {
    a0 = tile * n + vec2i(loc.x, i0);
    a1 = tile * n + vec2i(loc.x, i1);
  }
  let u = textureLoad(src, a0, 0);
  let v = textureLoad(src, a1, 0);
  let ang = 3.14159265359 * f32(k) / f32(ns);
  let w = vec2f(cos(ang), sin(ang));
  let t0 = vec2f(v.x * w.x - v.y * w.y, v.x * w.y + v.y * w.x);
  let t1 = vec2f(v.z * w.x - v.w * w.y, v.z * w.y + v.w * w.x);
  let sgn = select(-1.0, 1.0, m < ns);
  return vec4f(u.xy + sgn * t0, u.zw + sgn * t1);
}
`);

const unpackDisp = wgslFn(/* wgsl */`
fn unpackDisp(p: vec2f, src: texture_2d<f32>, N: f32, c: f32, chop: f32) -> vec4f {
  let n = i32(N);
  let px = vec2i(p);
  let sgn = select(1.0, -1.0, ((px.x + px.y) & 1) == 1);
  let a = textureLoad(src, vec2i(i32(c) * n + px.x, px.y), 0) * sgn;
  let b = textureLoad(src, vec2i(i32(c) * n + px.x, n + px.y), 0) * sgn;
  let jxx = 1.0 + b.z * chop;
  let jzz = 1.0 + b.w * chop;
  let jxz = a.w * chop;
  return vec4f(a.x * chop, a.z, a.y * chop, jxx * jzz - jxz * jxz);
}
`);

const unpackSlope = wgslFn(/* wgsl */`
fn unpackSlope(p: vec2f, src: texture_2d<f32>, N: f32, c: f32, chop: f32) -> vec4f {
  let n = i32(N);
  let px = vec2i(p);
  let sgn = select(1.0, -1.0, ((px.x + px.y) & 1) == 1);
  let b = textureLoad(src, vec2i(i32(c) * n + px.x, n + px.y), 0) * sgn;
  return vec4f(b.x, b.y, b.z * chop, b.w * chop);
}
`);

// Foam lingers: remember where the surface folded and let it fade over a few seconds.
const foamStep = wgslFn(/* wgsl */`
fn foamStep(p: vec2f, d0: texture_2d<f32>, d1: texture_2d<f32>, d2: texture_2d<f32>, prev: texture_2d<f32>,
            dt: f32, reset: f32) -> vec4f {
  let px = vec2i(p);
  let J = vec3f(textureLoad(d0, px, 0).a, textureLoad(d1, px, 0).a, textureLoad(d2, px, 0).a);
  var old = textureLoad(prev, px, 0).rgb;
  if (reset > 0.5) { old = J; }
  let next = min(J, old + vec3f(dt * 0.42) / max(J, vec3f(0.5)));
  return vec4f(next, 1.0);
}
`);

export class OceanSim {
  constructor(renderer, N, chop = 0.92) {
    this.renderer = renderer;
    this.N = N;
    this.sizes = new THREE.Vector3(...CASCADES.map((c) => c.size));
    this.time = uniform(0);
    this.dt = uniform(1 / 60);
    this.reset = uniform(1);
    this.lastTime = null;

    const data = { type: THREE.FloatType, filter: THREE.NearestFilter };
    const work = [makeTarget(3 * N, 2 * N, data), makeTarget(3 * N, 2 * N, data)];
    const h0 = texture(makeSpectrumTexture(N));
    this.passes = [[makePass(evolve({ p: screenCoordinate.xy, h0, t: this.time, N, L: uniform(this.sizes) })), work[0]]];

    let read = 0;
    for (const vertical of [0, 1]) {
      for (let Ns = 1; Ns < N; Ns *= 2) {
        const quad = makePass(butterfly({ p: screenCoordinate.xy, src: texture(work[read].texture), N, Ns, vertical }));
        this.passes.push([quad, work[1 - read]]);
        read = 1 - read;
      }
    }
    const result = work[read].texture;

    const surf = { mips: true, wrap: THREE.RepeatWrapping, aniso: 8 };
    this.disp = [];
    this.slope = [];
    for (let c = 0; c < 3; c++) {
      const d = makeTarget(N, N, surf);
      const s = makeTarget(N, N, surf);
      this.passes.push([makePass(unpackDisp({ p: screenCoordinate.xy, src: texture(result), N, c, chop })), d]);
      this.passes.push([makePass(unpackSlope({ p: screenCoordinate.xy, src: texture(result), N, c, chop })), s]);
      this.disp.push(d.texture);
      this.slope.push(s.texture);
    }

    this.foamRT = [makeTarget(N, N, surf), makeTarget(N, N, surf)];
    this.foamPasses = [0, 1].map((i) => makePass(foamStep({
      p: screenCoordinate.xy,
      d0: texture(this.disp[0]), d1: texture(this.disp[1]), d2: texture(this.disp[2]),
      prev: texture(this.foamRT[1 - i].texture), dt: this.dt, reset: this.reset,
    })));
    this.foamIndex = 0;
    this.foamNode = texture(this.foamRT[0].texture);
  }

  step(time, dt, reset) {
    this.time.value = time;
    this.dt.value = dt;
    this.reset.value = reset ? 1 : 0;
    for (const [quad, target] of this.passes) runPass(this.renderer, quad, target);
    this.foamIndex = 1 - this.foamIndex;
    runPass(this.renderer, this.foamPasses[this.foamIndex], this.foamRT[this.foamIndex]);
    this.foamNode.value = this.foamRT[this.foamIndex].texture;
  }

  /** Advance to `time`. After a jump, replays a couple of seconds first so the foam trails are already there. */
  update(time) {
    const gap = this.lastTime === null ? Infinity : time - this.lastTime;
    if (gap < -0.001 || gap > 0.25) {
      for (let i = 24; i >= 0; i--) this.step(time - i * 0.1, 0.1, i === 24);
    } else {
      this.step(time, Math.max(0, gap), false);
    }
    this.lastTime = time;
    this.renderer.setRenderTarget(null);
  }
}
