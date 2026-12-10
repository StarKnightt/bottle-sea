// The water you see: a fan of rings centred under the drone, displaced by the simulation, shaded as water
// (sky reflection, cliff reflection, turquoise over sand, light through the crests, sun glitter, foam).
import * as THREE from 'three/webgpu';
import { wgslFn, texture, sampler, samplerComparison, uniform, attribute, positionWorld, varying } from 'three/tsl';
import { config } from '../config.js';
import { U } from '../core/uniforms.js';
import { skyWithClouds, skyLib, shadowLib } from '../sky/lib.js';
import { bottleLib } from '../reveal/shape.js';

export const coastLib = wgslFn(/* wgsl */`
fn coastAnchor() -> f32 { return 0.0; }
// r = ground height (negative: seabed), g = distance to shore, b = rocky seabed, a = shelter from waves
fn coastAt(t: texture_2d<f32>, s: sampler, box: vec4f, p: vec2f) -> vec4f {
  let uv = (p - box.xy) / box.zw;
  let c = textureSampleLevel(t, s, uv, 0.0);
  let e = max(max(-uv.x, uv.x - 1.0), max(-uv.y, uv.y - 1.0));
  return mix(c, vec4f(-40.0, 300.0, 0.0, 1.0), smoothstep(-0.04, 0.0, e));
}
// the one big swell the camera flies through
fn heroWave(p: vec2f, hero: vec4f, dir: vec2f) -> vec3f {
  if (hero.z <= 0.001) { return vec3f(0.0); }
  let rel = p - hero.xy;
  let s = dot(rel, dir);
  let across = dot(rel, vec2f(-dir.y, dir.x));
  let w = select(hero.w * 1.7, hero.w * 0.72, s > 0.0);
  let ridge = exp(-(s * s) / (w * w));
  let q = (across / 75.0) * (across / 75.0);
  let along = exp(-q * q) * (0.86 + 0.09 * sin(across * 0.21) + 0.05 * sin(across * 0.57 + 1.7));
  let h = hero.z * ridge * along;
  let lean = h * smoothstep(0.35, 1.0, ridge) * 0.55;
  return vec3f(dir.x * lean, h, dir.y * lean);
}
`);

const oceanBase = wgslFn(/* wgsl */`
fn oceanBase(a: vec3f, cam: vec3f, yaw: f32, arc: f32) -> vec2f {
  let ang = yaw + a.x * arc;
  return cam.xz + vec2f(sin(ang), -cos(ang)) * a.z;
}
`);

const oceanDisplace = wgslFn(/* wgsl */`
fn oceanDisplace(base: vec2f, a: vec3f, d0: texture_2d<f32>, d1: texture_2d<f32>, d2: texture_2d<f32>, s: sampler,
                 L: vec3f, N: f32, amp: vec3f, coast: texture_2d<f32>, sc: sampler, box: vec4f,
                 hero: vec4f, heroDir: vec2f, time: f32) -> vec3f {
  let spacing = max(a.y, 0.001);
  let c = coastAt(coast, sc, box, base);
  let damp = mix(0.28, 1.0, smoothstep(0.0, 55.0, c.y)) * c.a;
  var p = vec3f(base.x, 0.0, base.y);
  let l0 = max(log2(spacing / (L.x / N)) + 0.3, 0.0);
  let l1 = max(log2(spacing / (L.y / N)) + 0.3, 0.0);
  let l2 = max(log2(spacing / (L.z / N)) + 0.3, 0.0);
  p += textureSampleLevel(d0, s, base / L.x, l0).xyz * amp.x * damp;
  p += textureSampleLevel(d1, s, base / L.y, l1).xyz * amp.y * mix(1.0, damp, 0.6);
  p += textureSampleLevel(d2, s, base / L.z, l2).xyz * amp.z * smoothstep(2.0, 0.5, spacing) * c.a;
  p += heroWave(base, hero, heroDir);
  if (c.y < 9.0 && c.y > -2.0) {
    let heave = sin(c.y * 0.62 + time * 1.65 + sin(base.x * 0.19) * 2.0 + sin(base.y * 0.23) * 2.0);
    let churn = sin(base.x * 1.3 + time * 3.1) * sin(base.y * 1.1 - time * 2.7);
    p.y += (1.0 - smoothstep(0.5, 9.0, c.y)) * c.a * (0.22 + 0.42 * heave + 0.16 * churn);
  }
  // slip under the ground where there is land
  if (c.y < -4.0) { p.y = min(p.y, -1.5); }
  return p;
}
`, [coastLib]);

const waterShade = wgslFn(/* wgsl */`
fn waterShade(wp: vec3f, base: vec2f, cam: vec3f,
  sun: vec3f, sunCol: vec3f, zen: vec3f, hor: vec3f, glow: vec3f, golden: f32, fog: f32, skyAmb: vec3f,
  L: vec3f, amp: vec3f, time: f32, clip: f32,
  s0: texture_2d<f32>, s1: texture_2d<f32>, s2: texture_2d<f32>, foamT: texture_2d<f32>, nz: texture_2d<f32>, sr: sampler,
  coast: texture_2d<f32>, sc: sampler, box: vec4f,
  cA: texture_2d<f32>, cB: texture_2d<f32>, ssky: sampler,
  smap: texture_depth_2d, sh: sampler_comparison, smat: mat4x4f,
  hero: vec4f, heroDir: vec2f, wake: vec4f, froth: texture_2d<f32>) -> vec4f {

  let toEye = cam - wp;
  let dist = length(toEye);
  let V = toEye / dist;
  let near = 1.0 - smoothstep(60.0, 420.0, dist);

  let c = coastAt(coast, sc, box, wp.xz);
  let shore = c.y;
  let damp = mix(0.35, 1.0, smoothstep(0.0, 55.0, shore)) * c.a;

  // slopes from the three cascades (mips filter them with distance)
  let g0 = textureSample(s0, sr, base / L.x) * (amp.x * damp);
  let g1 = textureSample(s1, sr, base / L.y) * (amp.y * mix(1.0, damp, 0.6));
  let g2 = textureSample(s2, sr, base / L.z) * (amp.z * c.a);
  // wind ripples finer than the simulation
  let ru = base * 0.062 + vec2f(time * 0.021, -time * 0.016);
  let r0 = textureSample(nz, sr, ru).a;
  let rx = textureSample(nz, sr, ru + vec2f(0.006, 0.0)).a;
  let rz = textureSample(nz, sr, ru + vec2f(0.0, 0.006)).a;
  let ripple = vec2f(rx - r0, rz - r0) * 1.1 * (1.0 - smoothstep(20.0, 140.0, dist)) * c.a;

  let slope = g0.xy + g1.xy + g2.xy + ripple;
  let stretch = g0.zw + g1.zw + g2.zw;
  var sl = slope / max(vec2f(1.0) + stretch, vec2f(0.35));

  // slopes of the hero swell
  if (hero.z > 0.001) {
    let e = 0.6;
    let h0w = heroWave(base, hero, heroDir).y;
    sl += vec2f(heroWave(base + vec2f(e, 0.0), hero, heroDir).y - h0w,
                heroWave(base + vec2f(0.0, e), hero, heroDir).y - h0w) / e;
  }

  // foam inputs (sampled here, while control flow is still uniform)
  let f0 = textureSample(foamT, sr, base / L.x).r;
  let f1 = textureSample(foamT, sr, base / L.y).g;
  let drift = vec2f(time * 0.011, -time * 0.008);
  let lace1 = textureSample(nz, sr, base * 0.052 + drift).b;
  let lace2 = textureSample(nz, sr, base * 0.19 - drift * 2.0 + g0.xy * 0.06).b;
  let lace3 = textureSample(nz, sr, base * 0.013 + drift * 0.5).r;
  // white water: broad drifts, fine lace, and its own bumps
  let stir = g0.xy * 0.05 + g1.xy * 0.018;
  let wa = textureSample(froth, sr, base * 0.037 + drift * 0.6 + stir);
  let ub = base * 0.131 - drift * 1.7 + stir * 2.6;
  let wb = textureSample(froth, sr, ub);
  let wx = textureSample(froth, sr, ub + vec2f(0.014, 0.0));
  let wz = textureSample(froth, sr, ub + vec2f(0.0, 0.014));

  if (bottleOutside(wp, clip)) { discard; }

  var N = normalize(vec3f(-sl.x, 1.0, -sl.y));
  var NoV = dot(N, V);
  if (NoV < 0.02) {
    N = normalize(N + V * (0.02 - NoV));
    NoV = max(dot(N, V), 0.02);
  }

  // what the pixel cannot resolve becomes roughness
  let alpha = sqrt(0.0016 + 0.012 * smoothstep(15.0, 350.0, dist) + 0.03 * smoothstep(350.0, 2600.0, dist));
  let shadow = sunShadow(wp + vec3f(0.0, 0.6, 0.0), smat, smap, sh, 2.0);

  // reflection
  var R = reflect(-V, N);
  R.y = abs(R.y) + 0.012;
  R = normalize(R);
  var refl = skyWithClouds(R, sun, zen, hor, glow * 0.7, golden, cA, cB, ssky, alpha * 14.0).rgb;
  if (shore < 150.0) {
    var t = 1.5;
    for (var i = 0; i < 11; i++) {
      let q = wp + R * t;
      let cq = coastAt(coast, sc, box, q.xz);
      if (cq.x > 1.0 && q.y < cq.x - 1.0) {
        let rock = mix(vec3f(0.3, 0.19, 0.09), vec3f(0.1, 0.1, 0.045), smoothstep(cq.x - 7.0, cq.x, q.y));
        refl = rock * (skyAmb * 0.8 + sunCol * 0.2);
        break;
      }
      t *= 1.44;
    }
  }
  var F = 0.02 + 0.98 * pow(1.0 - NoV, 5.0);
  F = F / (1.0 + alpha * 2.2);

  // light going into the water and coming back: sand through turquoise, deep blue offshore
  let T = refract(-V, N, 0.75);
  let depth = max(-c.x, 0.4);
  let path = min(depth / max(-T.y, 0.4), 60.0);
  let bp = wp.xz + T.xz * path;
  let cb = coastAt(coast, sc, box, bp);
  let bdepth = max(-cb.x, 0.4);
  let nb = textureSampleLevel(nz, sr, bp * 0.011, 0.0);
  let nb2 = textureSampleLevel(nz, sr, bp * 0.063, 1.0);
  let rocky = smoothstep(0.5, 0.6, nb.r * 0.75 + nb2.r * 0.25 + cb.z * 0.22);
  var bed = mix(vec3f(0.78, 0.66, 0.42), vec3f(0.052, 0.066, 0.028), rocky);
  bed *= 0.75 + 0.5 * nb2.g;
  let cu = bp * 0.021 + N.xz * 0.012;
  let k1 = textureSampleLevel(nz, sr, cu + vec2f(time * 0.0071, time * 0.0043), 0.0).b;
  let k2 = textureSampleLevel(nz, sr, cu * 1.37 - vec2f(time * 0.0052, time * 0.0067), 0.0).b;
  let caustic = (1.0 - smoothstep(0.0, 0.2, k1)) + (1.0 - smoothstep(0.0, 0.2, k2));
  bed *= 0.89 + caustic * 0.36 * exp(-bdepth * 0.16) * near * (0.55 + 0.9 * nb.g);

  let down = sunCol * (0.28 + 0.72 * max(sun.y, 0.1)) * (0.35 + 0.65 * shadow) + skyAmb * 0.75;
  let absorb = vec3f(0.36, 0.062, 0.055);
  let through = exp(-absorb * (path + bdepth) * 0.85);
  let deepness = smoothstep(4.0, 24.0, depth);
  let scatter = mix(vec3f(0.004, 0.19, 0.185), vec3f(0.003, 0.04, 0.078), deepness);
  var body = (bed * through * 0.62 + scatter * (1.0 - exp(-path * 0.2)) * 0.78) * down * 0.5;

  // sun coming through the thin tops of the waves
  let sunH = normalize(vec3f(sun.x, 0.0, sun.z));
  let toward = pow(max(dot(-V, sunH), 0.0), 3.0);
  let crest = smoothstep(-0.1, 1.6 + hero.z * 0.5, wp.y);
  let lean = clamp(1.0 - N.y, 0.0, 0.6) * 2.4;
  let sss = crest * (0.15 + toward * 1.5) * (0.25 + lean) * near;
  body += mix(vec3f(0.006, 0.12, 0.095), vec3f(0.07, 0.13, 0.045), golden) * sunCol * sss * shadow * 0.55;

  var col = mix(body, refl, F);

  // glitter
  let H = normalize(V + sun);
  let NoH = max(dot(N, H), 0.0);
  let a2 = alpha * alpha;
  let den = NoH * NoH * (a2 - 1.0) + 1.0;
  let D = a2 / (3.14159265 * den * den);
  let Fh = 0.02 + 0.98 * pow(1.0 - max(dot(V, H), 0.0), 5.0);
  let spec = D * Fh * 0.25 / max(NoV * 0.75 + 0.25, 0.1);
  col += sunCol * min(spec, 38.0) * shadow * step(0.0, sun.y);

  // foam: whitecaps where waves fold, surf where they meet rock, the wake behind the boat
  var foam = clamp((0.4 - f0) * 1.5, 0.0, 1.0) * smoothstep(30.0, 90.0, shore) + clamp((0.28 - f1) * 1.2, 0.0, 0.7) * smoothstep(0.45, 0.7, lace3);
  let pulse = sin(shore * 0.62 + time * 1.65 + lace3 * 13.0);
  let surfW = 3.0 + 11.0 * smoothstep(0.35, 0.75, lace3);
  let surf = clamp(1.15 - shore / (surfW * 0.8), 0.0, 1.0) + smoothstep(0.7, 0.98, pulse) * clamp(1.0 - shore / (surfW * 2.8), 0.0, 1.0) * 0.72;
  foam += surf * c.a * smoothstep(-6.0, -1.0, shore) * (0.72 + 0.56 * lace3);
  if (hero.z > 0.001) {
    let rel = base - hero.xy;
    let s = dot(rel, heroDir);
    let hw = heroWave(base, hero, heroDir).y / hero.z;
    foam += smoothstep(0.78, 0.99, hw) * smoothstep(-3.0, 1.0, s) * (0.35 + lace3);
    foam += smoothstep(0.2, 0.9, hw) * step(0.0, s) * smoothstep(0.55, 0.75, lace3) * 0.4;
  }
  if (wake.z != 0.0 || wake.w != 0.0) {
    let rel = wp.xz - wake.xy;
    let behind = -dot(rel, wake.zw);
    let side = abs(dot(rel, vec2f(-wake.w, wake.z)));
    if (behind > -3.0 && behind < 90.0) {
      let fade = 1.0 - smoothstep(10.0, 90.0, behind);
      let churn = (1.0 - smoothstep(1.0, 2.6 + behind * 0.07, side)) * fade;
      let arm = (1.0 - smoothstep(0.2, 1.3, abs(side - 1.5 - behind * 0.31))) * fade;
      foam += churn * 0.95 + arm * 0.6;
    }
  }
  foam = clamp(foam, 0.0, 1.15);
  // coverage grows from the lace outward, so thin foam is a net with water showing through
  let body2 = wa.g * 0.42 + wb.r * 0.4 + wa.r * 0.24 + (wb.a - 0.5) * 0.3 * near;
  let level = 1.04 - foam * 1.02;
  let cover = smoothstep(level - 0.05, level + 0.17, body2) * smoothstep(0.02, 0.12, foam);
  let thick = smoothstep(level + 0.05, level + 0.5, body2 + (wb.b - 0.4) * 0.22);
  // lumps catch the sun on one side and shade on the other
  let bump = vec2f(wx.r + wx.b * 0.4 - wb.r - wb.b * 0.4, wz.r + wz.b * 0.4 - wb.r - wb.b * 0.4) * near;
  let Nf = normalize(N - vec3f(bump.x, 0.0, bump.y) * 1.7);
  let foamLight = sunCol * (0.1 + 0.3 * max(dot(Nf, sun), 0.0)) * shadow + skyAmb * (0.52 + 0.3 * Nf.y);
  let grain = 0.8 + 0.28 * wb.b + 0.2 * (wb.a - 0.5);
  let thinCol = mix(vec3f(0.5, 0.78, 0.76), vec3f(0.8, 0.74, 0.62), golden);
  let foamCol = mix(thinCol, vec3f(0.95, 0.97, 0.97), thick) * foamLight * grain;
  // aerated water around the foam glows pale turquoise
  col = mix(col, vec3f(0.12, 0.45, 0.43) * foamLight * 0.55, clamp(foam * 0.75 - cover * 0.35, 0.0, 0.6) * (0.5 + 0.5 * wa.g) * (1.0 - golden * 0.5));
  col = mix(col, foamCol, cover * mix(0.5, 0.96, thick));
  // stray bubbles drifting away from the edges
  col = mix(col, vec3f(0.85, 0.9, 0.9) * foamLight, smoothstep(0.72, 0.95, wb.b) * smoothstep(0.05, 0.5, foam) * 0.4 * near);

  col = aerial(col, cam, wp, sun, zen, hor, glow, fog);
  return vec4f(col, 2.0 + log(max(dist, 1.0)));
}
`, [coastLib, skyWithClouds, skyLib, shadowLib, bottleLib]);

function fanGeometry(rings, segments) {
  const pos = new Float32Array((rings + 1) * (segments + 1) * 3);
  const radius = (i) => {
    const f = i / rings;
    // dense under the drone, stretching out to the horizon
    return 0.6 + 26 * f + Math.expm1(f * f * 6.4 + f * 3.4) * 1.55;
  };
  let o = 0;
  for (let i = 0; i <= rings; i++) {
    const r = i === 0 ? 0.05 : radius(i);
    const spacing = radius(Math.min(rings, i + 1)) - radius(Math.max(0, i - 1));
    for (let j = 0; j <= segments; j++) {
      pos[o++] = j / segments - 0.5;
      pos[o++] = spacing * 0.5;
      pos[o++] = r;
    }
  }
  const index = new Uint32Array(rings * segments * 6);
  o = 0;
  for (let i = 0; i < rings; i++) {
    for (let j = 0; j < segments; j++) {
      const a = i * (segments + 1) + j, b = a + segments + 1;
      index.set([a, a + 1, b, a + 1, b + 1, b], o);
      o += 6;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(new THREE.BufferAttribute(index, 1));
  return g;
}

export class OceanSurface {
  constructor({ sim, coast, sky, noise2D, shadow, froth }) {
    this.yaw = uniform(0);
    this.arc = uniform(Math.PI * 2);
    this.hero = uniform(new THREE.Vector4(0, 0, 0, 6));
    this.heroDir = uniform(new THREE.Vector2(1, 0));
    this.wake = uniform(new THREE.Vector4(0, 0, 0, 0));

    const a = attribute('position', 'vec3');
    const base = oceanBase({ a, cam: U.camPos, yaw: this.yaw, arc: this.arc });
    const d0 = texture(sim.disp[0]);
    const coastNode = texture(coast.texture);
    const box = uniform(coast.box);
    const L = uniform(sim.sizes);

    const mat = new THREE.NodeMaterial();
    mat.side = THREE.DoubleSide;
    mat.positionNode = oceanDisplace({
      base, a, d0, d1: texture(sim.disp[1]), d2: texture(sim.disp[2]), s: sampler(d0), L, N: sim.N, amp: U.waveAmp,
      coast: coastNode, sc: sampler(coastNode), box, hero: this.hero, heroDir: this.heroDir, time: U.time,
    });

    const s0 = texture(sim.slope[0]);
    const cA = texture(sky.cloudA);
    const smapNode = texture(shadow.map);
    mat.fragmentNode = waterShade({
      wp: positionWorld, base: varying(base, 'vBase'), cam: U.camPos,
      sun: U.sunDir, sunCol: U.sunColor, zen: U.zenith, hor: U.horizon, glow: U.glow, golden: U.golden, fog: U.fog,
      skyAmb: U.skyAmb, L, amp: U.waveAmp, time: U.time, clip: U.clip,
      s0, s1: texture(sim.slope[1]), s2: texture(sim.slope[2]), foamT: sim.foamNode, nz: texture(noise2D), sr: sampler(s0),
      coast: coastNode, sc: sampler(coastNode), box,
      cA, cB: texture(sky.cloudB), ssky: sampler(cA),
      smap: smapNode, sh: samplerComparison(smapNode), smat: U.shadowMat,
      hero: this.hero, heroDir: this.heroDir, wake: this.wake, froth: texture(froth),
    });

    this.mesh = new THREE.Mesh(fanGeometry(config.oceanRings, config.oceanSegments), mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
    this.forward = new THREE.Vector3();
  }

  /** Aim the fan where the camera looks; widen to a full circle when looking down or from high up. */
  update(camera) {
    camera.getWorldDirection(this.forward);
    const flat = Math.hypot(this.forward.x, this.forward.z);
    const full = this.forward.y < -0.5 || camera.position.y > 220 || flat < 0.3;
    this.arc.value = full ? Math.PI * 2 : Math.PI * 1.25;
    this.yaw.value = Math.atan2(this.forward.x, -this.forward.z);
  }
}
