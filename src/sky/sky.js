// Two skies, ray-marched once into domes that the film blends between: fair-weather cumulus in the afternoon,
// and for the golden hour the thinner stuff evenings are made of. Costs nothing per frame, and the water
// reflects exactly what is overhead.
import * as THREE from 'three/webgpu';
import { wgslFn, texture, texture3D, sampler, uniform, screenCoordinate, positionWorld } from 'three/tsl';
import { config } from '../config.js';
import { U } from '../core/uniforms.js';
import { makePass, makeTarget } from '../core/gpu.js';
import { skyWithClouds } from './lib.js';
import { lightingAt } from '../film/light.js';

const cloudBake = wgslFn(/* wgsl */`
fn cloudBake(p: vec2f, size: vec2f, sun: vec3f, sunCol: vec3f, ambTop: vec3f, ambBot: vec3f, haze: vec3f,
             nz: texture_3d<f32>, s: sampler, steps: f32, cover: f32) -> vec4f {
  let uv = p / size;
  let az = (uv.x - 0.5) * 6.28318530718;
  let el = uv.y * uv.y * 1.57079632679;
  let d = vec3f(sin(az) * cos(el), sin(el), -cos(az) * cos(el));
  // units of 100 m; a curved layer so clouds crowd toward the horizon the way they really do
  let R = 1400.0;
  let h0 = 11.0;
  let h1 = 21.0;
  let b = R * d.y;
  let t0 = -b + sqrt(b * b + 2.0 * R * h0 + h0 * h0);
  let t1 = -b + sqrt(b * b + 2.0 * R * h1 + h1 * h1);
  let n = i32(steps);
  let seg = min((t1 - t0) / f32(n), 1.6);
  let j = fract(52.9829189 * fract(dot(floor(p), vec2f(0.06711056, 0.00583715))));
  let mu = dot(d, sun);
  let phase = mix(hg(mu, 0.55), hg(mu, -0.25), 0.35) * 5.5 + 0.35;
  var T = 1.0;
  var col = vec3f(0.0);
  var t = t0 + seg * j;
  for (var i = 0; i < n; i++) {
    if (t > t1 || T < 0.015) { break; }
    let pos = d * t;
    let alt = length(pos + vec3f(0.0, R, 0.0)) - R;
    let hf = clamp((alt - h0) / (h1 - h0), 0.0, 1.0);
    let dens = cloudDensity(pos, hf, nz, s, cover);
    if (dens > 0.001) {
      var od = 0.0;
      var step = 0.45;
      var lp = pos;
      for (var k = 0; k < 6; k++) {
        lp += sun * step;
        let la = length(lp + vec3f(0.0, R, 0.0)) - R;
        let lh = (la - h0) / (h1 - h0);
        if (lh > 1.0) { break; }
        od += cloudDensity(lp, clamp(lh, 0.0, 1.0), nz, s, cover) * step;
        step *= 1.55;
      }
      let beer = max(exp(-od * 1.7), exp(-od * 0.35) * 0.38);
      let light = sunCol * beer * phase * 0.34 + mix(ambBot, ambTop, smoothstep(0.0, 0.8, hf));
      let stepT = exp(-dens * seg * 2.4);
      col += T * light * (1.0 - stepT);
      T *= stepT;
    }
    t += seg;
  }
  let far = 1.0 - exp(-t0 * 0.0045);
  col = mix(col, haze * (1.0 - T), far);
  let fade = smoothstep(0.004, 0.06, el);
  return vec4f(col * fade, (1.0 - T) * fade * (1.0 - far * 0.35));
}
fn hg(mu: f32, g: f32) -> f32 {
  let g2 = g * g;
  return (1.0 - g2) / (12.5663706 * pow(1.0 + g2 - 2.0 * g * mu, 1.5));
}
fn cloudDensity(p: vec3f, hf: f32, nz: texture_3d<f32>, s: sampler, cover: f32) -> f32 {
  let weather = textureSampleLevel(nz, s, vec3f(p.x * 0.0068 + 0.13, 0.37, p.z * 0.0068 + 0.77), 0.0).b;
  let cov = clamp((weather - (1.0 - cover)) * 3.2, 0.0, 1.0);
  if (cov <= 0.0) { return 0.0; }
  let base = textureSampleLevel(nz, s, p * vec3f(0.029, 0.036, 0.029), 0.0).r;
  // flat bottoms, rounded tops
  let profile = smoothstep(0.0, 0.09, hf) * smoothstep(0.25 + cov * 0.75, 0.08, hf * 0.95);
  var d = clamp((base * profile - (1.0 - cov) * 0.85) * 2.6, 0.0, 1.0);
  if (d <= 0.0) { return 0.0; }
  let det = textureSampleLevel(nz, s, p * 0.115 + vec3f(0.5), 0.0);
  let det2 = textureSampleLevel(nz, s, p * 0.34, 0.0).g;
  d = clamp(d - (1.0 - det.g) * 0.38 - (1.0 - det2) * 0.16, 0.0, 1.0);
  return d * 1.5;
}
`);

// The evening sky, back to front: torn high cirrus, a low bank sitting on the horizon, and a thin layer of
// small cloud drawn out into rows. A sun this low lights all of it from underneath.
const eveningBake = wgslFn(/* wgsl */`
fn eveningBake(p: vec2f, size: vec2f, sun: vec3f, sunCol: vec3f, haze: vec3f,
               nz: texture_3d<f32>, s: sampler, steps: f32) -> vec4f {
  let uv = p / size;
  let az = (uv.x - 0.5) * 6.28318530718;
  let el = uv.y * uv.y * 1.57079632679;
  let d = vec3f(sin(az) * cos(el), sin(el), -cos(az) * cos(el));
  let R = 1400.0;
  let sxz = normalize(sun.xz);
  // the wind lays the cloud out in rows, a little off square to the sunset
  let across = vec2f(-sxz.y, sxz.x);
  let along = vec2f(across.x * 0.91 - across.y * 0.415, across.x * 0.415 + across.y * 0.91);
  let side = vec2f(-along.y, along.x);
  let mu = dot(d, sun);
  let toward = smoothstep(-0.5, 1.0, dot(normalize(d.xz), sxz));
  let near = pow(max(mu, 0.0), 6.0);

  // high ice: broad veils combed into fine fibres, hooked and torn by shear
  let hi = d * shell(d.y, R, 78.0);
  let u = dot(hi.xz, along);
  let v = dot(hi.xz, side);
  let w1 = textureSampleLevel(nz, s, vec3f(u * 0.0019, 0.11, v * 0.0031), 0.0).b - 0.5;
  let w2 = textureSampleLevel(nz, s, vec3f(u * 0.0083, 0.57, v * 0.0079), 0.0).b - 0.5;
  let vw = v + w1 * 46.0 + w2 * 7.0;
  let veil = smoothstep(0.42, 0.68, textureSampleLevel(nz, s, vec3f(u * 0.0029 + 0.3, 0.83, vw * 0.0057), 0.0).b);
  let f1 = textureSampleLevel(nz, s, vec3f(u * 0.0029, 0.31, vw * 0.027), 0.0).a;
  let f2 = textureSampleLevel(nz, s, vec3f(u * 0.0093 + 0.5, 0.67, vw * 0.074), 0.0).a;
  let f3 = textureSampleLevel(nz, s, vec3f(u * 0.061, 0.19, vw * 0.17), 0.0).a;
  let fibre = smoothstep(0.32, 0.84, f1 * 0.54 + f2 * 0.26 + f3 * 0.2);
  // broken up along its length, so no streak runs on for ever
  let gaps = smoothstep(0.36, 0.62, textureSampleLevel(nz, s, vec3f(u * 0.021 + 0.8, 0.47, vw * 0.019), 0.0).b);
  let ciA = veil * (0.2 + 0.8 * fibre * gaps) * 0.6 * smoothstep(0.03, 0.14, el);
  var ciC = mix(vec3f(0.98, 0.56, 0.62), vec3f(1.75, 1.02, 0.56), toward * toward);
  ciC = mix(vec3f(0.66, 0.55, 0.72), ciC, 0.45 + 0.55 * fibre) + sunCol * near * 0.16;
  var col = ciC * ciA;
  var A = ciA;

  // far bank: long flat bars just over the sea, dark against the glow with their upper edges on fire
  let wob = (textureSampleLevel(nz, s, vec3f(uv.x * 5.0, 0.07, 0.4), 0.0).b - 0.5) * 0.045;
  let bar = bankAt(uv.x, el + wob, nz, s);
  if (bar > 0.0) {
    let rim = max(bar - bankAt(uv.x, el + wob + 0.006, nz, s), 0.0);
    var bc = mix(vec3f(0.44, 0.34, 0.5), vec3f(0.78, 0.38, 0.27), toward * toward);
    bc = mix(bc, haze, 0.3) + sunCol * rim * (0.08 + near * 1.1);
    let a = bar * 0.82;
    col = bc * a + col * (1.0 - a);
    A = a + A * (1.0 - a);
  }

  // the near layer, thin enough that you see through its edges
  let h0 = 24.0;
  let h1 = 28.5;
  let t0 = shell(d.y, R, h0);
  let t1 = shell(d.y, R, h1);
  let n = i32(steps);
  let seg = min((t1 - t0) / f32(n), 1.4);
  let j = fract(52.9829189 * fract(dot(floor(p), vec2f(0.06711056, 0.00583715))));
  var T = 1.0;
  var low = vec3f(0.0);
  var t = t0 + seg * j;
  for (var i = 0; i < n; i++) {
    if (t > t1 || T < 0.02) { break; }
    let pos = d * t;
    let hf = clamp((length(pos + vec3f(0.0, R, 0.0)) - R - h0) / (h1 - h0), 0.0, 1.0);
    let dens = rowCloud(pos, hf, along, side, nz, s);
    if (dens > 0.001) {
      var od = 0.0;
      var step = 0.5;
      var lp = pos;
      for (var k = 0; k < 5; k++) {
        // toward the sun, and tipped downward: the light is coming up from under the cloud
        lp += normalize(vec3f(sun.x, -0.12, sun.z)) * step;
        let lh = (length(lp + vec3f(0.0, R, 0.0)) - R - h0) / (h1 - h0);
        if (lh < 0.0) { break; }
        od += rowCloud(lp, clamp(lh, 0.0, 1.0), along, side, nz, s) * step;
        step *= 1.6;
      }
      let reach = exp(-od * 1.5);
      let warm = mix(vec3f(0.98, 0.42, 0.44), vec3f(1.8, 0.8, 0.28), toward * toward);
      let shade = mix(vec3f(0.19, 0.18, 0.36), vec3f(0.31, 0.17, 0.22), toward);
      let k = clamp(reach * (1.02 - 0.62 * hf), 0.0, 1.0);
      let light = mix(shade, warm, k) + sunCol * exp(-od * 2.4) * near * 0.4;
      let stepT = exp(-dens * seg * 1.5);
      low += T * light * (1.0 - stepT);
      T *= stepT;
    }
    t += seg;
  }
  let far = 1.0 - exp(-t0 * 0.0034);
  low = mix(low, haze * (1.0 - T), far);
  let lowA = (1.0 - T) * (1.0 - far * 0.45);
  col = low * (1.0 - far * 0.45) + col * (1.0 - lowA);
  A = lowA + A * (1.0 - lowA);

  let fade = smoothstep(0.004, 0.035, el);
  return vec4f(col * fade, A * fade);
}
// distance to a shell this high above a curved earth
fn shell(dy: f32, R: f32, h: f32) -> f32 {
  let b = R * dy;
  return -b + sqrt(b * b + 2.0 * R * h + h * h);
}
fn bankAt(x: f32, el: f32, nz: texture_3d<f32>, s: sampler) -> f32 {
  let window = smoothstep(0.008, 0.022, el) * (1.0 - smoothstep(0.055, 0.115, el));
  if (window <= 0.0) { return 0.0; }
  let a = textureSampleLevel(nz, s, vec3f(x * 3.0, 0.43, el * 7.0), 0.0).b;
  let b = textureSampleLevel(nz, s, vec3f(x * 9.0, 0.77, el * 23.0), 0.0).a;
  let c = textureSampleLevel(nz, s, vec3f(x * 27.0, 0.29, el * 41.0), 0.0).a;
  return smoothstep(0.5, 0.62, a * 0.62 + b * 0.27 + c * 0.11) * window;
}
fn rowCloud(p: vec3f, hf: f32, along: vec2f, side: vec2f, nz: texture_3d<f32>, s: sampler) -> f32 {
  let u = dot(p.xz, along);
  let v = dot(p.xz, side);
  let warp = textureSampleLevel(nz, s, vec3f(u * 0.0074, 0.19, v * 0.0074), 0.0).b - 0.5;
  let vw = v + warp * 30.0;
  // long patches with clear sky between them
  let patchN = textureSampleLevel(nz, s, vec3f(u * 0.0041 + 0.41, 0.63, vw * 0.0112 + 0.2), 0.0).b;
  let cov = smoothstep(0.485, 0.66, patchN);
  if (cov <= 0.0) { return 0.0; }
  // inside a patch: small rolls, drawn out along the wind
  let roll = textureSampleLevel(nz, s, vec3f(u * 0.019, hf * 0.09 + 0.3, vw * 0.056), 0.0).g;
  let body = textureSampleLevel(nz, s, vec3f(u * 0.043 + 0.2, hf * 0.2, vw * 0.086), 0.0).b;
  let fray = textureSampleLevel(nz, s, vec3f(u * 0.12, hf * 0.45 + 0.7, vw * 0.22), 0.0).g;
  let fluff = textureSampleLevel(nz, s, vec3f(u * 0.34, hf * 1.1, vw * 0.52), 0.0).a;
  var q = (roll * 0.55 + body * 0.75 + cov * 0.36 - 0.92) * 3.4;
  q -= (1.0 - fray) * 0.42 + (fluff - 0.5) * 0.55;
  let profile = smoothstep(0.0, 0.3, hf) * smoothstep(1.0, 0.45, hf);
  return clamp(q, 0.0, 1.0) * profile;
}
`);

export class Sky {
  constructor(renderer, noise3D) {
    this.renderer = renderer;
    const [w, h] = config.cloudSize;
    const make = () => makeTarget(w, h, { wrapS: THREE.RepeatWrapping, mips: true });
    this.rtA = make();
    this.rtB = make();
    this.noise3D = noise3D;

    const mat = new THREE.NodeMaterial();
    mat.side = THREE.BackSide;
    mat.depthWrite = false;
    mat.depthTest = false;
    const frag = wgslFn(/* wgsl */`
      fn skyFrag(wp: vec3f, cam: vec3f, sun: vec3f, sunCol: vec3f, zen: vec3f, hor: vec3f, glow: vec3f, golden: f32,
                 cA: texture_2d<f32>, cB: texture_2d<f32>, s: sampler, alpha: f32) -> vec4f {
        let d = normalize(wp - cam);
        let sky = skyWithClouds(d, sun, zen, hor, glow, golden, cA, cB, s, 0.0);
        var col = sky.rgb;
        let mu = dot(d, sun);
        col += sunCol * smoothstep(0.999955, 0.999985, mu) * 40.0 * (1.0 - sky.a);
        // below the horizon (only seen past the edge of the sea) fade to a haze tone
        if (d.y < 0.0) { col = mix(col, hor * 0.8, clamp(-d.y * 12.0, 0.0, 1.0)); }
        return vec4f(col, alpha);
      }
    `, [skyWithClouds]);
    const a = texture(this.rtA.texture);
    mat.fragmentNode = frag({
      wp: positionWorld, cam: U.camPos, sun: U.sunDir, sunCol: U.sunColor, zen: U.zenith, hor: U.horizon,
      glow: U.glow, golden: U.golden, cA: a, cB: texture(this.rtB.texture), s: sampler(a), alpha: U.skyAlpha,
    });
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -100;
  }

  /** Marches both domes in strips so no single draw runs long enough to trip the driver watchdog. */
  async bake(onProgress = () => {}) {
    const r = this.renderer;
    const [w, h] = config.cloudSize;
    const noise = texture3D(this.noise3D);
    // the second dome is lit by the sun as it stands over the swell, near the end of the flight
    const day = lightingAt(2), evening = lightingAt(67);
    const states = [[this.rtA, day, 0], [this.rtB, evening, 1]];
    const strips = 8;
    let done = 0;
    for (const [rt, L, late] of states) {
      const shared = {
        p: screenCoordinate.xy,
        size: uniform(new THREE.Vector2(w, h)),
        sun: uniform(L.sunDir.clone()),
        sunCol: uniform(L.sunColor.clone()),
        haze: uniform(L.horizon.clone()),
        nz: noise,
        s: sampler(noise),
        steps: config.cloudSteps,
      };
      const node = late ? eveningBake(shared) : cloudBake({
        ...shared,
        ambTop: uniform(new THREE.Vector3(0.46, 0.6, 0.86).lerp(new THREE.Vector3(0.36, 0.4, 0.6), L.golden)),
        ambBot: uniform(new THREE.Vector3(0.34, 0.42, 0.56).lerp(new THREE.Vector3(0.52, 0.34, 0.3), L.golden)),
        cover: 0.5,
      });
      const quad = makePass(node);
      const auto = r.autoClear;
      r.autoClear = false;
      rt.scissorTest = true;
      for (let i = 0; i < strips; i++) {
        const y = Math.floor((h * i) / strips);
        rt.scissor.set(0, y, w, Math.floor((h * (i + 1)) / strips) - y);
        r.setRenderTarget(rt);
        quad.render(r);
        await r.backend.device.queue.onSubmittedWorkDone();
        onProgress(++done / (strips * 2));
      }
      rt.scissorTest = false;
      r.autoClear = auto;
      r.setRenderTarget(null);
    }
  }

  update(camera) {
    this.mesh.position.copy(camera.position);
    this.mesh.scale.setScalar(camera.far * 0.6);
  }

  get cloudA() { return this.rtA.texture; }
  get cloudB() { return this.rtB.texture; }
}
