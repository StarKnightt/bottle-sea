// Fair-weather cumulus, ray-marched once into two sky domes (afternoon light and golden light) that the
// film blends between. Costs nothing per frame, and the water reflects exactly what is overhead.
import * as THREE from 'three/webgpu';
import { wgslFn, texture, texture3D, sampler, uniform, screenCoordinate, positionWorld } from 'three/tsl';
import { config } from '../config.js';
import { U } from '../core/uniforms.js';
import { makePass, makeTarget } from '../core/gpu.js';
import { skyWithClouds } from './lib.js';
import { lightingAt } from '../film/light.js';

const cloudBake = wgslFn(/* wgsl */`
fn cloudBake(p: vec2f, size: vec2f, sun: vec3f, sunCol: vec3f, ambTop: vec3f, ambBot: vec3f, haze: vec3f,
             nz: texture_3d<f32>, s: sampler, steps: f32, cover: f32, low: f32) -> vec4f {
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
    var dens = cloudDensity(pos, hf, nz, s, cover);
    var wisp = 0.5;
    if (low > 0.5 && dens > 0.0) {
      // evening cloud is torn into thicker and thinner parts, soft enough at the edges for light to come through
      wisp = textureSampleLevel(nz, s, pos * vec3f(0.19, 0.3, 0.19) + vec3f(0.71, 0.13, 0.33), 0.0).r;
      dens *= 0.08 + 0.85 * smoothstep(0.34, 0.68, wisp);
    }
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
      var light = sunCol * beer * phase * 0.34 + mix(ambBot, ambTop, smoothstep(0.0, 0.8, hf));
      if (low > 0.5) {
        // a sun on the horizon lights cloud from underneath: gold on the bellies toward it, rose further round,
        // while the thick cores and the tops fall into violet shade. Thin edges near the sun burn bright.
        let lumps = textureSampleLevel(nz, s, pos * 0.075 + vec3f(0.21, 0.63, 0.4), 0.0).r;
        let belly = 1.0 - smoothstep(0.0, 0.42, hf + (lumps - 0.5) * 0.6);
        let reach = exp(-od * 2.6);
        let toward = smoothstep(-0.3, 0.95, mu);
        let warm = mix(vec3f(1.05, 0.40, 0.42), vec3f(1.85, 0.84, 0.27), toward * toward);
        let shade = mix(vec3f(0.17, 0.16, 0.30), vec3f(0.34, 0.19, 0.22), toward);
        let k = clamp((reach * 1.25 + 0.08) * (0.25 + 0.75 * belly) * smoothstep(0.32, 0.68, lumps * 0.6 + wisp * 0.4) * 1.5, 0.0, 1.0);
        light = mix(shade, warm, k) + sunCol * exp(-od * 3.0) * pow(max(mu, 0.0), 5.0) * 0.3;
      }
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
    const states = [[this.rtA, lightingAt(2), 0.5, 0], [this.rtB, lightingAt(67), 0.52, 1]];
    const strips = 8;
    let done = 0;
    for (const [rt, L, cover, low] of states) {
      const g = L.golden;
      const node = cloudBake({
        p: screenCoordinate.xy,
        size: uniform(new THREE.Vector2(w, h)),
        sun: uniform(L.sunDir.clone()),
        sunCol: uniform(L.sunColor.clone()),
        ambTop: uniform(new THREE.Vector3(0.46, 0.6, 0.86).lerp(new THREE.Vector3(0.36, 0.4, 0.6), g)),
        ambBot: uniform(new THREE.Vector3(0.34, 0.42, 0.56).lerp(new THREE.Vector3(0.52, 0.34, 0.3), g)),
        haze: uniform(L.horizon.clone()),
        nz: noise,
        s: sampler(noise),
        steps: config.cloudSteps,
        cover,
        low: uniform(low),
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
