// From scene-linear light to the screen: camera motion blur, bloom, tone map, grade, lens.
import * as THREE from 'three/webgpu';
import { wgslFn, texture, sampler, samplerComparison, uniform, screenCoordinate } from 'three/tsl';
import { U } from '../core/uniforms.js';
import { volume } from './volume.js';
import { config } from '../config.js';
import { makePass, runPass, makeTarget } from '../core/gpu.js';
import { dropTexture } from '../fx/lens.js';

const motion = wgslFn(/* wgsl */`
fn motionBlur(p: vec2f, res: vec2f, src: texture_2d<f32>, s: sampler,
              cam: vec3f, fwd: vec3f, right: vec3f, up: vec3f, tanh: vec2f, prevVP: mat4x4f, amount: f32,
              air: texture_2d<f32>, airOn: f32) -> vec4f {
  let c = blurred(p, res, src, s, cam, fwd, right, up, tanh, prevVP, amount);
  if (airOn < 0.5) { return c; }
  // lay the light in the air over the top
  let v = textureSampleLevel(air, s, p / res, 0.0);
  return vec4f(c.rgb * v.a + v.rgb, c.a);
}
fn blurred(p: vec2f, res: vec2f, src: texture_2d<f32>, s: sampler,
           cam: vec3f, fwd: vec3f, right: vec3f, up: vec3f, tanh: vec2f, prevVP: mat4x4f, amount: f32) -> vec4f {
  let uv = p / res;
  let c = textureSampleLevel(src, s, uv, 0.0);
  if (amount <= 0.0) { return c; }
  var dist = 20000.0;
  if (c.a > 1.5) { dist = exp(c.a - 2.0); }
  let ndc = vec2f(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0);
  let dir = normalize(fwd + right * ndc.x * tanh.x + up * ndc.y * tanh.y);
  let wp = cam + dir * dist;
  let q = prevVP * vec4f(wp, 1.0);
  if (q.w <= 0.0) { return c; }
  let prev = vec2f(q.x / q.w * 0.5 + 0.5, 0.5 - q.y / q.w * 0.5);
  var v = (uv - prev) * amount;
  let len = length(v);
  if (len > 0.075) { v *= 0.075 / len; }
  if (len * res.x < 1.0) { return c; }
  let j = fract(52.9829189 * fract(dot(p, vec2f(0.06711056, 0.00583715))));
  var sum = vec3f(0.0);
  let n = 14;
  for (var i = 0; i < n; i++) {
    let t = (f32(i) + j) / f32(n) - 0.5;
    sum += textureSampleLevel(src, s, uv + v * t, 0.0).rgb;
  }
  return vec4f(sum / f32(n), c.a);
}
`);

const bloomDown = wgslFn(/* wgsl */`
fn bloomDown(p: vec2f, res: vec2f, src: texture_2d<f32>, s: sampler, first: f32) -> vec4f {
  let uv = p / res;
  let t = 1.0 / vec2f(textureDimensions(src));
  var c = textureSampleLevel(src, s, uv, 0.0).rgb * 4.0;
  c += textureSampleLevel(src, s, uv + t * vec2f(-1.0, -1.0), 0.0).rgb;
  c += textureSampleLevel(src, s, uv + t * vec2f(1.0, -1.0), 0.0).rgb;
  c += textureSampleLevel(src, s, uv + t * vec2f(-1.0, 1.0), 0.0).rgb;
  c += textureSampleLevel(src, s, uv + t * vec2f(1.0, 1.0), 0.0).rgb;
  c *= 0.125;
  if (first > 0.5) {
    c = min(c, vec3f(24.0));
    let l = dot(c, vec3f(0.2126, 0.7152, 0.0722));
    c *= smoothstep(0.55, 2.2, l);
  }
  return vec4f(c, 1.0);
}
`);

const bloomUp = wgslFn(/* wgsl */`
fn bloomUp(p: vec2f, res: vec2f, small: texture_2d<f32>, same: texture_2d<f32>, s: sampler) -> vec4f {
  let uv = p / res;
  let t = 1.0 / vec2f(textureDimensions(small));
  var c = textureSampleLevel(small, s, uv, 0.0).rgb * 4.0;
  c += textureSampleLevel(small, s, uv + t * vec2f(-1.0, 0.0), 0.0).rgb * 2.0;
  c += textureSampleLevel(small, s, uv + t * vec2f(1.0, 0.0), 0.0).rgb * 2.0;
  c += textureSampleLevel(small, s, uv + t * vec2f(0.0, -1.0), 0.0).rgb * 2.0;
  c += textureSampleLevel(small, s, uv + t * vec2f(0.0, 1.0), 0.0).rgb * 2.0;
  c += textureSampleLevel(small, s, uv + t * vec2f(-1.0, -1.0), 0.0).rgb;
  c += textureSampleLevel(small, s, uv + t * vec2f(1.0, -1.0), 0.0).rgb;
  c += textureSampleLevel(small, s, uv + t * vec2f(-1.0, 1.0), 0.0).rgb;
  c += textureSampleLevel(small, s, uv + t * vec2f(1.0, 1.0), 0.0).rgb;
  return vec4f(c / 16.0 + textureSampleLevel(same, s, uv, 0.0).rgb, 1.0);
}
`);

const finish = wgslFn(/* wgsl */`
fn finish(p: vec2f, res: vec2f, src: texture_2d<f32>, bloom: texture_2d<f32>, s: sampler,
          exposure: f32, time: f32, golden: f32, fadeIn: f32, drops: texture_2d<f32>, wet: f32, slide: f32) -> vec4f {
  var uv = p / res;
  // water on the lens bends what is behind each drop
  var glint = 0.0;
  var soft = 0.0;
  if (wet > 0.001) {
    let d = textureSampleLevel(drops, s, uv - vec2f(0.0, slide), 0.0);
    let m = d.a * wet;
    soft = smoothstep(0.0, 0.55, m);
    uv -= (d.rg - 0.5) * 0.055 * soft;
    glint = d.b * m;
  }
  let cc = uv - 0.5;
  let r2 = dot(cc, cc);
  // a touch of lens colour fringing toward the corners
  let off = cc * r2 * 0.0042;
  var col = vec3f(
    textureSampleLevel(src, s, uv - off, 0.0).r,
    textureSampleLevel(src, s, uv, 0.0).g,
    textureSampleLevel(src, s, uv + off, 0.0).b);
  // unsharp mask, like a drone camera's own processing
  let t = 1.0 / res;
  let blur = (textureSampleLevel(src, s, uv + vec2f(t.x, 0.0), 0.0).rgb + textureSampleLevel(src, s, uv - vec2f(t.x, 0.0), 0.0).rgb
            + textureSampleLevel(src, s, uv + vec2f(0.0, t.y), 0.0).rgb + textureSampleLevel(src, s, uv - vec2f(0.0, t.y), 0.0).rgb) * 0.25;
  col = max(col + clamp(col - blur, vec3f(-0.2), vec3f(0.2)) * 0.3, vec3f(0.0));
  if (soft > 0.001) {
    // a drop sits far inside the focus distance, so what shows through it is blurred
    var sum = col;
    for (var i = 0; i < 8; i++) {
      let a = f32(i) * 0.7854;
      sum += textureSampleLevel(src, s, uv + vec2f(cos(a) * res.y / res.x, sin(a)) * 0.008, 0.0).rgb;
    }
    col = mix(col, sum / 9.0, soft);
  }
  let glow = textureSampleLevel(bloom, s, uv, 0.0).rgb;
  col += glow * 0.032 + vec3f(0.22) * glint;
  col *= exposure * (1.0 - r2 * 0.3);
  col = aces(col * 1.55);
  // grade: a little more colour and contrast, warm light, cool shade
  let l = dot(col, vec3f(0.2126, 0.7152, 0.0722));
  col = mix(vec3f(l), col, 1.03);
  col *= mix(vec3f(0.975, 0.995, 1.025), vec3f(1.02, 1.0, 0.965), smoothstep(0.05, 0.6, l));
  col = clamp(col, vec3f(0.0), vec3f(1.0));
  col = mix(col, col * col * (3.0 - 2.0 * col), 0.27);
  var srgb = select(1.055 * pow(col, vec3f(1.0 / 2.4)) - 0.055, col * 12.92, col <= vec3f(0.0031308));
  // sensor grain, which also hides banding in the sky
  let n = fract(sin(dot(p + vec2f(fract(time * 7.31) * 311.0, fract(time * 3.17) * 173.0), vec2f(12.9898, 78.233))) * 43758.5453);
  srgb += (n - 0.5) * (2.6 / 255.0);
  return vec4f(srgb * fadeIn, 1.0);
}
fn aces(c: vec3f) -> vec3f {
  let inm = mat3x3f(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777);
  let outm = mat3x3f(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602);
  let v = inm * c;
  let a = v * (v + 0.0245786) - 0.000090537;
  let b = v * (0.983729 * v + 0.4329510) + 0.238081;
  return clamp(outm * (a / b), vec3f(0.0), vec3f(1.0));
}
`);

const LEVELS = 6;

export class Post {
  constructor(renderer, { noise2D, shadow }) {
    this.renderer = renderer;
    this.noise2D = noise2D;
    this.shadowMap = shadow.map;
    this.width = 0;
    this.height = 0;
    this.u = {
      res: uniform(new THREE.Vector2()),
      cam: uniform(new THREE.Vector3()),
      fwd: uniform(new THREE.Vector3()),
      right: uniform(new THREE.Vector3()),
      up: uniform(new THREE.Vector3()),
      tanh: uniform(new THREE.Vector2()),
      prevVP: uniform(new THREE.Matrix4()),
      blur: uniform(0),
      exposure: uniform(1),
      time: uniform(0),
      golden: uniform(0),
      fadeIn: uniform(1),
      wet: uniform(0),
      slide: uniform(0),
      airOn: uniform(0),
      beams: uniform(0),
      mist: uniform(new THREE.Vector4()),
      airRes: uniform(new THREE.Vector2()),
    };
    this.drops = dropTexture();
  }

  setSize(w, h) {
    if (w === this.width && h === this.height) return;
    this.width = w;
    this.height = h;
    this.dispose();
    const u = this.u;
    u.res.value.set(w, h);
    this.scene = new THREE.RenderTarget(w, h, { type: THREE.HalfFloatType, samples: config.msaa });
    this.blurred = makeTarget(w, h);
    const aw = Math.max(1, w >> 1), ah = Math.max(1, h >> 1);
    this.air = makeTarget(aw, ah);
    u.airRes.value.set(aw, ah);

    const src = texture(this.scene.texture);
    const nz = texture(this.noise2D);
    const smap = texture(this.shadowMap);
    this.airPass = makePass(volume({
      p: screenCoordinate.xy, res: u.airRes, src, s: sampler(src), cam: u.cam, fwd: u.fwd, right: u.right, up: u.up,
      tanh: u.tanh, sun: U.sunDir, sunCol: U.sunColor, skyAmb: U.skyAmb, time: u.time, beams: u.beams, mist: u.mist,
      nz, sr: sampler(nz), smap, sh: samplerComparison(smap), smat: U.shadowMat,
    }));
    this.motionPass = makePass(motion({
      p: screenCoordinate.xy, res: u.res, src, s: sampler(src), cam: u.cam, fwd: u.fwd, right: u.right, up: u.up,
      tanh: u.tanh, prevVP: u.prevVP, amount: u.blur, air: texture(this.air.texture), airOn: u.airOn,
    }));
    /** What bloom and the final pass read: swapped to the reveal's output while the bottle is in view. */
    this.input = texture(this.blurred.texture);

    this.down = [];
    this.up = [];
    let bw = w, bh = h;
    let from = this.input;
    for (let i = 0; i < LEVELS; i++) {
      bw = Math.max(1, bw >> 1);
      bh = Math.max(1, bh >> 1);
      const rt = makeTarget(bw, bh);
      const res = uniform(new THREE.Vector2(bw, bh));
      this.down.push({ rt, res, pass: makePass(bloomDown({ p: screenCoordinate.xy, res, src: from, s: sampler(from), first: i === 0 ? 1 : 0 })) });
      from = texture(rt.texture);
    }
    for (let i = LEVELS - 2; i >= 0; i--) {
      const d = this.down[i];
      const rt = makeTarget(d.rt.width, d.rt.height);
      const smallTex = texture(i === LEVELS - 2 ? this.down[LEVELS - 1].rt.texture : this.up[this.up.length - 1].rt.texture);
      this.up.push({ rt, pass: makePass(bloomUp({ p: screenCoordinate.xy, res: d.res, small: smallTex, same: texture(d.rt.texture), s: sampler(smallTex) })) });
    }
    const bloomTex = texture(this.up[this.up.length - 1].rt.texture);
    this.finalPass = makePass(finish({
      p: screenCoordinate.xy, res: u.res, src: this.input, bloom: bloomTex, s: sampler(this.input),
      exposure: u.exposure, time: u.time, golden: u.golden, fadeIn: u.fadeIn,
      drops: texture(this.drops), wet: u.wet, slide: u.slide,
    }));
  }

  /** World -> screen. `reveal`, when given, composites the room and glass over the world first. */
  render(scene, camera, { reveal = null, output = null } = {}) {
    const r = this.renderer;
    r.setRenderTarget(this.scene);
    r.setClearColor(0x000000, 0);
    r.render(scene, camera);
    if (this.u.airOn.value > 0.5) runPass(r, this.airPass, this.air);
    runPass(r, this.motionPass, this.blurred);
    this.input.value = reveal ? reveal.render(this.blurred.texture, camera) : this.blurred.texture;
    for (const d of this.down) runPass(r, d.pass, d.rt);
    for (const u of this.up) runPass(r, u.pass, u.rt);
    runPass(r, this.finalPass, output);
  }

  dispose() {
    this.scene?.dispose();
    this.blurred?.dispose();
    this.air?.dispose();
    for (const d of this.down || []) d.rt.dispose();
    for (const u of this.up || []) u.rt.dispose();
  }
}
