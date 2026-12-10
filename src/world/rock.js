// Sunlit limestone: warm layered beds, rust and water streaks, dark crevices, a wet black band at the
// waterline, scrub and dry grass wherever the ground is flat enough to hold soil.
import * as THREE from 'three/webgpu';
import { wgslFn, texture, texture3D, sampler, samplerComparison, uniform, attribute, positionWorld, normalWorldGeometry } from 'three/tsl';
import { U } from '../core/uniforms.js';
import { skyLib, shadowLib } from '../sky/lib.js';
import { bottleLib } from '../reveal/shape.js';

const rockShade = wgslFn(/* wgsl */`
fn rockShade(wp: vec3f, nrm: vec3f, ao: f32, vis: f32, cam: vec3f,
  sun: vec3f, sunCol: vec3f, zen: vec3f, hor: vec3f, glow: vec3f, fog: f32, skyAmb: vec3f, gndAmb: vec3f,
  time: f32, clip: f32,
  nz: texture_2d<f32>, sr: sampler, n3: texture_3d<f32>, s3: sampler,
  smap: texture_depth_2d, sh: sampler_comparison, smat: mat4x4f) -> vec4f {

  let n0 = normalize(nrm);
  var w = pow(abs(n0), vec3f(4.0));
  w /= (w.x + w.y + w.z);
  let toEye = cam - wp;
  let dist = length(toEye);
  let V = toEye / dist;

  let tx = textureSample(nz, sr, wp.zy * 0.037);
  let ty = textureSample(nz, sr, wp.xz * 0.037);
  let tz = textureSample(nz, sr, wp.xy * 0.037);
  let big = tx * w.x + ty * w.y + tz * w.z;
  let fx = textureSample(nz, sr, wp.zy * vec2f(0.17, 0.23));
  let fy = textureSample(nz, sr, wp.xz * 0.19);
  let fz = textureSample(nz, sr, wp.xy * vec2f(0.17, 0.23));
  let fine = fx * w.x + fy * w.y + fz * w.z;
  let side = w.x / (w.x + w.z + 1e-4);
  // stretched vertically: rain streaks
  let streak = mix(textureSample(nz, sr, vec2f(wp.x * 0.052, wp.y * 0.0065)), textureSample(nz, sr, vec2f(wp.z * 0.052, wp.y * 0.0065)), side);

  // rocky bumps from the slope of a 3D noise field
  let e = 0.012;
  let q = wp * vec3f(0.062, 0.1, 0.062);
  let h0 = textureSample(n3, s3, q).g;
  let g1 = vec3f(textureSample(n3, s3, q + vec3f(e, 0.0, 0.0)).g - h0,
                 textureSample(n3, s3, q + vec3f(0.0, e, 0.0)).g - h0,
                 textureSample(n3, s3, q + vec3f(0.0, 0.0, e)).g - h0);
  let q2 = wp * vec3f(0.27, 0.36, 0.27);
  let k0 = textureSample(n3, s3, q2).g;
  let g2 = vec3f(textureSample(n3, s3, q2 + vec3f(e, 0.0, 0.0)).g - k0,
                 textureSample(n3, s3, q2 + vec3f(0.0, e, 0.0)).g - k0,
                 textureSample(n3, s3, q2 + vec3f(0.0, 0.0, e)).g - k0);
  let bumpFade = 1.0 - smoothstep(140.0, 600.0, dist);
  var n = normalize(n0 - (g1 * 4.2 + g2 * 3.0 * bumpFade) * (1.0 + (1.0 - vis) * 0.9));

  if (bottleOutside(wp, clip)) { discard; }

  // beds of different stone, gently warped
  let ys = wp.y + (big.r - 0.5) * 7.0 + (wp.x + wp.z) * 0.012;
  let bedA = textureSampleLevel(nz, sr, vec2f(0.31, ys * 0.019), 0.0).r;
  let bedB = textureSampleLevel(nz, sr, vec2f(0.67, ys * 0.047), 0.0).r;
  var col = mix(vec3f(0.6, 0.43, 0.23), vec3f(0.52, 0.28, 0.105), smoothstep(0.44, 0.58, bedA));
  col = mix(col, vec3f(0.74, 0.62, 0.43), smoothstep(0.52, 0.66, bedB));
  col = mix(col, vec3f(0.34, 0.27, 0.19), smoothstep(0.62, 0.74, big.r) * 0.75);
  col = mix(col, vec3f(0.42, 0.16, 0.05), smoothstep(0.55, 0.78, streak.r) * 0.62);
  col *= 1.0 - smoothstep(0.52, 0.74, streak.g) * 0.38;
  // bedding cracks and joints
  let seam = abs(fract(ys / 2.7 + fine.r * 0.35) - 0.5);
  col *= 1.0 - (1.0 - smoothstep(0.015, 0.075, seam)) * 0.34 * (1.0 - w.y) * (0.3 + 0.7 * vis);
  // a few deep joints, only in places
  col *= 1.0 - (1.0 - smoothstep(0.0, 0.17, big.b)) * 0.13 * smoothstep(0.52, 0.7, big.a) * vis * vis;
  // pitted, weathered face
  let pit = textureSampleLevel(n3, s3, wp * vec3f(0.19, 0.31, 0.19), 0.0).r;
  col *= 0.8 + 0.34 * smoothstep(0.2, 0.75, pit);
  col *= 0.74 + 0.52 * fine.r;
  col *= 0.85 + 0.3 * fine.a;

  // soil, grass and scrub on the flats
  let flat = smoothstep(0.55, 0.82, n0.y + (fine.r - 0.5) * 0.35) * smoothstep(4.5, 9.0, wp.y);
  let patchy = textureSampleLevel(nz, sr, wp.xz * 0.013, 0.0).r + (fine.a - 0.5) * 0.4;
  var plant = mix(vec3f(0.31, 0.235, 0.085), vec3f(0.095, 0.125, 0.028), smoothstep(0.44, 0.56, patchy));
  plant = mix(plant, vec3f(0.032, 0.058, 0.014), smoothstep(0.58, 0.68, patchy + (fine.b - 0.3) * 0.18));
  plant = mix(plant, vec3f(0.52, 0.4, 0.22), smoothstep(0.66, 0.76, big.a) * 0.8);
  plant *= 0.62 + 0.76 * fine.a;
  col = mix(col, plant, flat * (1.0 - smoothstep(0.66, 0.8, big.g) * 0.7));
  // in the village: trodden earth, gravel and weedy yards
  let town = smoothstep(-360.0, -318.0, wp.x) * (1.0 - smoothstep(-96.0, -66.0, wp.x)) * smoothstep(-175.0, -135.0, wp.z) * (1.0 - smoothstep(20.0, 40.0, wp.z));
  if (town > 0.001) {
    let yard = textureSampleLevel(nz, sr, wp.xz * 0.061, 0.0);
    var soil = mix(vec3f(0.2, 0.145, 0.085), vec3f(0.33, 0.27, 0.18), smoothstep(0.45, 0.62, yard.r));
    soil = mix(soil, vec3f(0.07, 0.1, 0.022), smoothstep(0.5, 0.62, yard.g + (fine.a - 0.5) * 0.4));
    soil *= 0.6 + 0.8 * fine.a;
    col = mix(col, soil, town * smoothstep(0.55, 0.8, n0.y) * smoothstep(1.0, 1.8, wp.y));
  }

  // rock soaked and greened by the waterfall's spray
  let fx0 = (wp.x - 149.0 + (big.r - 0.5) * 9.0) / 11.5;
  let soaked = exp(-fx0 * fx0 * fx0 * fx0) * smoothstep(16.0, 24.0, wp.z) * (1.0 - smoothstep(60.0, 66.0, wp.y));
  if (soaked > 0.003) {
    let moss = mix(vec3f(0.012, 0.026, 0.005), vec3f(0.07, 0.1, 0.016), fine.a * fine.r * 1.7);
    // darkest straight behind the water, so the gaps between its ribbons read against it
    let behind = exp(-pow(abs(wp.x - 149.0) / 6.5, 4.0));
    col = mix(col, col * vec3f(0.3, 0.28, 0.25) * (1.0 - 0.42 * behind), soaked);
    let tuft = textureSampleLevel(n3, s3, wp * vec3f(0.23, 0.31, 0.23), 0.0).g;
    col = mix(col, moss, soaked * smoothstep(0.5, 0.66, big.g * 0.35 + fine.r * 0.4 + tuft * 0.35 + n0.y * 0.35) * 0.9);
  }
  // dry white sand in the lagoon, darker where the water laps it
  let sandy = (1.0 - smoothstep(18.0, 26.0, length((wp.xz - vec2f(55.0, -66.0)) * vec2f(1.0, 1.5)))) * (1.0 - smoothstep(2.2, 3.2, wp.y)) * smoothstep(0.35, 0.7, n0.y);
  if (sandy > 0.003) {
    var sand = vec3f(0.82, 0.68, 0.46) * (0.82 + 0.34 * fine.a) * (0.9 + 0.2 * big.r);
    sand *= mix(0.62, 1.0, smoothstep(0.15, 0.7, wp.y));
    col = mix(col, sand, sandy);
    n = normalize(mix(n, n0, sandy * 0.75));
  }

  // the sea's edge: black wet rock, a green-brown fringe, white wash
  let tide = 1.7 + (big.r - 0.5) * 2.4 + sin(time * 1.4 + wp.x * 0.11 + wp.z * 0.07) * 0.45;
  let wet = 1.0 - smoothstep(tide - 0.5, tide + 0.5, wp.y);
  col = mix(col, col * vec3f(0.27, 0.26, 0.24), wet);
  col = mix(col, vec3f(0.035, 0.042, 0.012), (1.0 - smoothstep(0.35, 1.15, wp.y)) * 0.75 * (1.0 - sandy));

  var lit = max(dot(n, sun), 0.0);
  lit *= smoothstep(-0.12, 0.2, dot(n0, sun));
  let shadow = sunShadow(wp + n0 * 0.9, smat, smap, sh, 1.6);
  let hemi = n.y * 0.5 + 0.5;
  var amb = mix(gndAmb * 0.85, skyAmb, hemi) * (0.22 + 0.78 * ao);
  // turquoise light thrown back up off the shallows
  amb += vec3f(0.02, 0.13, 0.13) * sunCol * 0.22 * (1.0 - hemi) * (1.0 - smoothstep(1.0, 22.0, wp.y));
  // warm light bouncing between the rock faces
  amb += vec3f(0.17, 0.1, 0.045) * sunCol * 0.2 * (1.0 - abs(n.y)) * ao;
  // in the cave the sky is gone. What is left comes in sideways through the two mouths, which is what picks
  // out every knob and ledge, plus a little warm light rattling round and turquoise off the water.
  amb *= mix(0.1, 1.0, vis);
  if (vis < 0.995) {
    let a1 = vec3f(105.0, 7.0, 38.0) - wp;
    let a2 = vec3f(62.0, 20.0, -33.0) - wp;
    let l1 = pow(max(dot(n, normalize(a1)), 0.0), 1.4) / (1.0 + dot(a1, a1) / 420.0);
    let l2 = pow(max(dot(n, normalize(a2)), 0.0), 1.4) / (1.0 + dot(a2, a2) / 520.0);
    var cave = vec3f(0.62, 0.72, 0.74) * l1 * 1.15 + vec3f(1.05, 0.8, 0.52) * l2 * 1.3;
    cave += vec3f(0.095, 0.058, 0.032);
    cave += vec3f(0.02, 0.1, 0.095) * (1.0 - smoothstep(0.5, 7.0, wp.y)) * (1.0 - n.y * 0.5);
    amb += cave * (1.0 - vis) * (0.15 + 0.85 * ao * ao);
    // damp dark seams running down the rock
    col *= 1.0 - smoothstep(0.5, 0.72, streak.g) * 0.4 * (1.0 - vis);
  }
  var out = col * (sunCol * lit * shadow * 0.93 + amb * 0.92);
  if (vis < 0.97) {
    // rippling light thrown up onto the walls
    let u1 = textureSampleLevel(nz, sr, vec2f(wp.x + wp.z, wp.y * 2.2) * 0.045 + vec2f(time * 0.031, -time * 0.047), 0.0).b;
    let u2 = textureSampleLevel(nz, sr, vec2f(wp.z - wp.x, wp.y * 2.2) * 0.038 + vec2f(-time * 0.027, -time * 0.036), 0.0).b;
    let net = pow(1.0 - clamp(min(u1, u2) * 2.4, 0.0, 1.0), 2.0) * smoothstep(0.3, 0.75, big.a);
    let low = max(wp.y, 0.0);
    out += (col + 0.1) * vec3f(0.1, 0.5, 0.48) * (0.16 * exp(-low / 5.0) + net * 0.17 * exp(-low / 2.8)) * (1.0 - vis);
  }
  let H = normalize(V + sun);
  out += sunCol * pow(max(dot(n, H), 0.0), 60.0) * wet * shadow * 0.22;
  // wash breaking against the foot
  let lap = sin(time * 1.9 + wp.x * 0.23 - wp.z * 0.19) * 0.4 + sin(time * 3.1 + wp.z * 0.41) * 0.2;
  let wash = 1.0 - smoothstep(0.1, 0.95, wp.y - lap - (fine.r - 0.5) * 1.3);
  let froth = textureSampleLevel(n3, s3, wp * 0.33 + vec3f(0.0, time * 0.21, 0.0), 0.0).r;
  // no surf where the water is shut in
  let still = max(1.0 - smoothstep(34.0, 48.0, distance(wp.xz, vec2f(48.0, -40.0))), 1.0 - vis);
  out = mix(out, vec3f(0.85, 0.89, 0.9) * (sunCol * 0.2 * (0.3 + 0.7 * shadow) + skyAmb * 0.7),
            wash * smoothstep(0.22, 0.75, froth) * 0.85 * (1.0 - 0.85 * still));

  out = aerial(out, cam, wp, sun, zen, hor, glow, fog);
  return vec4f(out, 2.0 + log(max(dist, 1.0)));
}
`, [skyLib, shadowLib, bottleLib]);

export function rockMaterial({ noise2D, noise3D, shadow }) {
  const m = new THREE.NodeMaterial();
  m.side = THREE.DoubleSide;
  const nz = texture(noise2D);
  const n3 = texture3D(noise3D);
  const smap = texture(shadow.map);
  m.fragmentNode = rockShade({
    wp: positionWorld, nrm: normalWorldGeometry, ao: attribute('ao', 'float'), vis: attribute('sky', 'float'), cam: U.camPos,
    sun: U.sunDir, sunCol: U.sunColor, zen: U.zenith, hor: U.horizon, glow: U.glow, fog: U.fog,
    skyAmb: U.skyAmb, gndAmb: U.gndAmb, time: U.time, clip: U.clip,
    nz, sr: sampler(nz), n3, s3: sampler(n3), smap, sh: samplerComparison(smap), smat: U.shadowMat,
  });
  return m;
}
