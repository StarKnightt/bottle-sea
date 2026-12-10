// The scale flip. Every pixel's ray is traced against the bottle: rays that miss it see the room, rays that
// hit it see the sea we just flew through, behind real glass (reflections, thick base, the water seen from the
// side down to its sandy bottom, twine and cork). Before the camera leaves, the bottle is drawn huge around it
// and shrinks to its true size, which is what makes the horizon bend and a glass edge appear.
import * as THREE from 'three/webgpu';
import { wgslFn, texture, sampler, uniform, screenCoordinate } from 'three/tsl';
import { U } from '../core/uniforms.js';
import { makePass, runPass, makeTarget } from '../core/gpu.js';
import { bottleLib } from './shape.js';
import { roomLib } from './room.js';
import { coastLib } from '../ocean/surface.js';

const composite = wgslFn(/* wgsl */`
fn composite(p: vec2f, res: vec2f, world: texture_2d<f32>, sw: sampler,
  cam: vec3f, fwd: vec3f, right: vec3f, up: vec3f, tanh: vec2f,
  clip: f32, time: f32, appear: f32, sun: vec3f, sunCol: vec3f,
  nz: texture_2d<f32>, sr: sampler, coast: texture_2d<f32>, sc: sampler, box: vec4f) -> vec4f {
  let uv = p / res;
  let ndc = vec2f(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0);
  let rd = normalize(fwd + right * ndc.x * tanh.x + up * ndc.y * tanh.y);
  let w = textureSampleLevel(world, sw, uv, 0.0);
  var cover = 1.0;
  if (w.a <= 1.0) { cover = clamp(w.a, 0.0, 1.0); }

  let k = clip;
  let inside = glassAt(cam, k) < 0.0;
  var col = w.rgb;

  if (inside) {
    // still within: the glass is the far wall of the sky
    var t = 0.0;
    var hit = false;
    for (var i = 0; i < 90; i++) {
      let d = -glassAt(cam + rd * t, k);
      if (d < 0.25 * k + t * 0.0006) { hit = true; break; }
      t += d;
      if (t > 90000.0) { break; }
    }
    let present = appear * (1.0 - smoothstep(7.0, 22.0, k));
    if (hit && present > 0.0) {
      let P = cam + rd * t;
      let n = glassNormal(P, k);
      let c = clamp(dot(rd, n), 0.0, 1.0);
      let room = roomColor(P, rd, nz, sr, time);
      col = mix(room, w.rgb, mix(1.0, cover, present));
      // light caught in the curved wall, and the dim reflection of the room's window
      let F = 0.03 + 0.97 * pow(1.0 - c, 5.0);
      let R = reflect(rd, -n);
      col = mix(col, roomColor(P, R, nz, sr, time) * 0.8, F * present * 0.65);
      let rim = pow(1.0 - c, 3.0);
      col = mix(col, col * vec3f(0.74, 0.93, 0.88), rim * present);
      col += vec3f(0.8, 0.95, 0.95) * min(streaks(P, n, rd, k), 0.3) * present * 0.3;
    } else if (cover < 1.0) {
      col = mix(roomColor(cam, rd, nz, sr, time), w.rgb, mix(1.0, cover, appear));
    }
    return vec4f(col, w.a);
  }

  // outside: march to the glass (and to the cork)
  var t = 0.0;
  var hit = false;
  var nearest = 1e9;
  for (var i = 0; i < 110; i++) {
    let d = glassAt(cam + rd * t, k);
    nearest = min(nearest, d / max(t, 1.0));
    if (d < 0.35 + t * 0.00012) { hit = true; break; }
    t += d;
    if (t > 12000.0) { break; }
  }
  var tc = 0.0;
  var corkHit = false;
  if (k < 1.6) {
    for (var i = 0; i < 70; i++) {
      let d = corkSDF(cam + rd * tc);
      if (d < 0.5) { corkHit = true; break; }
      tc += d;
      if (tc > 12000.0) { break; }
    }
  }

  let outerRoom = roomColor(cam, rd, nz, sr, time);
  if (corkHit && (!hit || tc < t)) {
    let P = cam + rd * tc;
    return vec4f(corkColor(P, nz, sr) + dust(cam, rd, tc, time) * 0.8, w.a);
  }
  if (!hit) {
    // a bright hairline where the ray only just grazes the glass keeps the silhouette crisp
    let edge = (1.0 - smoothstep(0.0, 0.0017, nearest));
    col = mix(outerRoom, outerRoom * vec3f(0.5, 0.68, 0.63), edge * 0.75);
    return vec4f(col + dust(cam, rd, 1e9, time), w.a);
  }

  let P = cam + rd * t;
  let n = glassNormal(P, k);
  let c = clamp(dot(-rd, n), 0.0, 1.0);
  // far side of the bottle
  var t2 = t + 14.0;
  for (var i = 0; i < 70; i++) {
    let d = -glassAt(cam + rd * t2, k);
    if (d < 0.5) { break; }
    t2 += max(d, 2.0);
  }
  let P2 = cam + rd * t2;
  let n2 = glassNormal(P2, k);

  let thick = 1.0 - smoothstep(-735.0, -655.0, P.x);
  let ripple = textureSampleLevel(nz, sr, vec2f(atan2(P.z, P.y - 100.0) * 0.9, P.x * 0.004), 1.0);
  // glass bends what is behind it, most at the edges and in the thick base
  var bend = vec2f(dot(n, right), -dot(n, up)) * pow(1.0 - c, 2.2) * 0.045;
  bend += (ripple.ra - 0.5) * (0.0025 + thick * 0.03);

  let through = normalize(rd - n * pow(1.0 - c, 2.0) * 0.22 + n2 * pow(1.0 - clamp(dot(rd, n2), 0.0, 1.0), 2.0) * 0.16
              + vec3f(ripple.ra - 0.5, 0.0) * (0.004 + thick * 0.14));
  let backRoom = roomColor(P2, through, nz, sr, time);

  let corkInside = corkHit && tc < t2;
  var behind: vec3f;
  if (P.y < 1.0) {
    // looking in below the waterline: the sea seen from the side
    behind = underwater(P, rd, t2 - t, sun, sunCol, time, nz, sr, coast, sc, box, backRoom);
  } else {
    let ws = textureSampleLevel(world, sw, uv + bend, 0.0);
    var cv = 1.0;
    if (ws.a <= 1.0) {
      // the sky inside is thin: the room shows through it, more toward the edges
      cv = clamp(ws.a, 0.0, 1.0) * mix(1.0, 0.35, pow(1.0 - c, 1.2));
    }
    behind = mix(backRoom, ws.rgb, cv);
  }
  if (corkInside) { behind = corkColor(cam + rd * tc, nz, sr) * 0.92; }

  // the glass itself: faintly green, greener where there is more of it
  let path = clamp(1.0 / max(c, 0.12), 1.0, 8.0) + thick * 7.0;
  behind *= exp(-vec3f(0.048, 0.011, 0.024) * path);

  let F = 0.04 + 0.96 * pow(1.0 - c, 5.0);
  let refl = roomColor(P, reflect(rd, n), nz, sr, time);
  col = mix(behind, refl, clamp(F, 0.0, 0.92));
  // second reflection off the inside of the far wall
  let c2 = clamp(dot(rd, n2), 0.0, 1.0);
  col += roomBehind(reflect(rd, -n2)) * (0.03 + 0.5 * pow(1.0 - c2, 4.0)) * 0.3;
  col += vec3f(1.0, 1.02, 1.05) * streaks(P, n, rd, k) * 1.5;
  // the window behind the viewer, lying across the shoulder of the glass in crisp panes
  let rr = reflect(rd, n);
  let wu = atan2(rr.x, rr.z) + 0.78;
  let wv = rr.y - 0.34;
  let pane = (1.0 - smoothstep(0.2, 0.225, abs(wu))) * (1.0 - smoothstep(0.17, 0.195, abs(wv)));
  let bars = smoothstep(0.009, 0.02, abs(wu)) * smoothstep(0.008, 0.018, abs(wv));
  col += vec3f(0.95, 1.0, 1.04) * pane * bars * (0.34 + 0.25 * smoothstep(-0.1, 0.15, wv)) * smoothstep(1.0, 2.2, 1.0 / max(k - 0.2, 0.35));
  // thick glass reads dark and green toward the silhouette, with one thin bright line at the very edge
  let rim = 1.0 - c;
  col *= mix(vec3f(1.0), vec3f(0.36, 0.55, 0.5), smoothstep(0.48, 0.9, rim) * 0.82);
  col += vec3f(0.75, 0.95, 0.9) * smoothstep(0.935, 0.99, rim) * 0.6;
  // thick base: a green lens
  col = mix(col, col * vec3f(0.72, 0.96, 0.86) + vec3f(0.02, 0.07, 0.055) * (0.5 + ripple.r), thick * 0.7);
  // the waterline pressed against the glass
  let wl = P.y - sin(P.x * 0.045 + time * 1.4) * 1.1 - sin(P.x * 0.017 - time) * 0.9;
  col += vec3f(0.75, 0.95, 0.95) * exp(-wl * wl / 9.0) * 0.75;
  // embossed rings at the base and shoulder
  col += vec3f(0.2, 0.28, 0.26) * (exp(-pow2((P.x + 662.0) / 4.0)) + exp(-pow2((P.x - 868.0) / 3.5)) * 1.4) * (0.35 + rim);
  // old twine wound round the neck
  let band = smoothstep(826.0, 829.0, P.x) * (1.0 - smoothstep(862.0, 865.0, P.x));
  if (band > 0.0) {
    let ang = atan2(P.z, P.y - 100.0);
    let turn = fract((P.x + ang * 1.6) / 7.2);
    let twist = 0.75 + 0.25 * sin(ang * 70.0 + P.x * 1.9);
    let lit = 0.35 + 1.9 * max(dot(n, vec3f(-0.482, 0.723, -0.494)), 0.0) + 0.4 * max(n.y, 0.0) + 0.35 * max(n.z, 0.0);
    let twine = vec3f(0.36, 0.25, 0.12) * lit * twist * (0.45 + 0.75 * sin(turn * 3.14159));
    col = mix(col, twine, band);
  }
  col += dust(cam, rd, t, time) * 0.8;
  return vec4f(col, w.a);
}

fn pow2(x: f32) -> f32 { return x * x; }

// the bottle scaled up by k about its middle
fn glassAt(p: vec3f, k: f32) -> f32 {
  let c = vec3f(-110.0, 100.0, 0.0);
  return bottleSDF(c + (p - c) / k) * k;
}
fn glassNormal(p: vec3f, k: f32) -> vec3f {
  let e = 0.9 * k;
  return normalize(vec3f(
    glassAt(p + vec3f(e, 0.0, 0.0), k) - glassAt(p - vec3f(e, 0.0, 0.0), k),
    glassAt(p + vec3f(0.0, e, 0.0), k) - glassAt(p - vec3f(0.0, e, 0.0), k),
    glassAt(p + vec3f(0.0, 0.0, e), k) - glassAt(p - vec3f(0.0, 0.0, e), k)));
}

// long soft highlights of two windows on a cylinder
fn streaks(P: vec3f, n: vec3f, rd: vec3f, k: f32) -> f32 {
  let r = reflect(rd, n);
  let along = smoothstep(-700.0, -560.0, P.x / max(k, 1.0)) * (1.0 - smoothstep(380.0, 520.0, P.x / max(k, 1.0)));
  let broken = 0.75 + 0.25 * sin(P.x * 0.013) * sin(P.x * 0.0047 + 1.3);
  let a = exp(-pow2((n.y - 0.83) / 0.022)) * 0.55;
  let b = exp(-pow2((n.y - 0.7) / 0.008)) * 0.28;
  let c = exp(-pow2((n.y + 0.66) / 0.03)) * 0.16;
  let win = pow(max(dot(r, vec3f(-0.482, 0.723, -0.494)), 0.0), 220.0) * 5.0;
  return (a + b + c) * along * broken * smoothstep(-0.2, 0.5, n.z) + win;
}

fn corkSDF(p: vec3f) -> f32 {
  let a = p.x;
  let r = length(vec2f(p.y - 100.0, p.z));
  // tapered, a little proud of the lip
  let rad = 78.0 + clamp((a - 880.0) / 120.0, 0.0, 1.0) * 14.0;
  let q = vec2f(abs(a - 935.0) - 62.0, r - rad) + 9.0;
  return length(max(q, vec2f(0.0))) + min(max(q.x, q.y), 0.0) - 9.0;
}
fn corkColor(P: vec3f, nz: texture_2d<f32>, s: sampler) -> vec3f {
  let e = 1.5;
  let n = normalize(vec3f(
    corkSDF(P + vec3f(e, 0.0, 0.0)) - corkSDF(P - vec3f(e, 0.0, 0.0)),
    corkSDF(P + vec3f(0.0, e, 0.0)) - corkSDF(P - vec3f(0.0, e, 0.0)),
    corkSDF(P + vec3f(0.0, 0.0, e)) - corkSDF(P - vec3f(0.0, 0.0, e))));
  let ang = atan2(P.z, P.y - 100.0);
  var uv = vec2f(P.x * 0.0042, ang * 0.34);
  if (abs(n.x) > 0.7) { uv = P.yz * 0.0042; }
  let a = textureSampleLevel(nz, s, uv, 0.0);
  let b = textureSampleLevel(nz, s, uv * 2.7 + 0.31, 0.0);
  var col = mix(vec3f(0.42, 0.25, 0.12), vec3f(0.68, 0.48, 0.27), smoothstep(0.3, 0.7, a.a));
  col *= 1.0 - (1.0 - smoothstep(0.03, 0.14, b.b)) * 0.55;
  col *= 0.8 + 0.4 * b.r;
  let lit = max(dot(n, vec3f(-0.482, 0.723, -0.494)), 0.0);
  let fill = 0.42 + 0.22 * n.y + 0.3 * max(n.z, 0.0);
  return col * (fill + lit * 1.9);
}

fn underwater(P: vec3f, rd: vec3f, span: f32, sun: vec3f, sunCol: vec3f, time: f32,
              nz: texture_2d<f32>, s: sampler, coast: texture_2d<f32>, sc: sampler, box: vec4f, beyond: vec3f) -> vec3f {
  var col = vec3f(0.0);
  var travelled = span;
  var solid = false;
  var surface = vec3f(0.0);
  var q = P;
  let steps = 40;
  let dt = span / f32(steps);
  let jitter = fract(sin(dot(P.xy, vec2f(12.9898, 78.233))) * 43758.5453);
  for (var i = 0; i < steps; i++) {
    let d = (f32(i) + jitter) * dt;
    q = P + rd * d;
    if (q.y > 1.5) { break; }
    let c = coastAt(coast, sc, box, q.xz);
    // sand bed with ripples, and the island's roots standing on it
    let n1 = textureSampleLevel(nz, s, q.xz * 0.004, 1.0).r;
    let bed = -150.0 + n1 * 44.0;
    let shelf = max(c.x, -c.g * 0.0) ;
    var ground = bed;
    if (c.y < 70.0) {
      let rough = textureSampleLevel(nz, s, q.xz * 0.019, 1.0).r;
      ground = max(bed, mix(-3.0, bed, smoothstep(-4.0, 62.0 + rough * 30.0, c.y)));
    }
    if (q.y < ground) {
      let g1 = textureSampleLevel(nz, s, vec2f(q.x + q.z, q.y * 2.0) * 0.006, 0.0);
      let rocky = smoothstep(bed + 6.0, bed + 22.0, ground);
      let sand = vec3f(0.62, 0.5, 0.3) * (0.8 + 0.4 * g1.a);
      let rock = mix(vec3f(0.2, 0.13, 0.065), vec3f(0.07, 0.1, 0.04), smoothstep(0.45, 0.65, g1.r)) * (0.7 + 0.6 * g1.g);
      let k1 = textureSampleLevel(nz, s, q.xz * 0.012 + vec2f(time * 0.013, 0.0), 0.0).b;
      let caustic = 1.0 - smoothstep(0.0, 0.22, k1);
      let depthLight = exp(q.y / 150.0);
      surface = mix(sand, rock, rocky) * sunCol * (0.2 + 0.28 * depthLight + caustic * 0.3 * depthLight);
      travelled = d;
      solid = true;
      break;
    }
  }
  let depth = clamp(-(P.y + rd.y * travelled * 0.5) / 190.0, 0.0, 1.0);
  let water = mix(vec3f(0.02, 0.33, 0.36), vec3f(0.004, 0.055, 0.13), smoothstep(0.0, 0.85, depth)) * (0.5 + sunCol.g * 0.22);
  let clear = exp(-travelled * vec3f(0.0062, 0.0021, 0.0019));
  var back = surface;
  if (!solid) { back = beyond * vec3f(0.12, 0.55, 0.6); }
  col = back * clear + water * (1.0 - clear.g);
  // shafts of light under the waves
  let shaft = textureSampleLevel(nz, s, vec2f((P.x + P.y * 0.35) * 0.0034 + time * 0.006, 0.43), 0.0).r;
  col += vec3f(0.05, 0.22, 0.2) * smoothstep(0.52, 0.72, shaft) * exp(P.y / 70.0);
  // bright just under the surface
  col += vec3f(0.06, 0.3, 0.27) * exp(P.y / 9.0);
  return col;
}
`, [bottleLib, roomLib, coastLib]);

export class Reveal {
  constructor(renderer, { noise2D, coast }) {
    this.renderer = renderer;
    this.noise2D = noise2D;
    this.coast = coast;
    this.width = 0;
    this.appear = uniform(0);
  }

  /** `u` are the camera uniforms shared with post. */
  setSize(w, h, u) {
    if (w === this.width && h === this.height) return;
    this.width = w;
    this.height = h;
    this.target?.dispose();
    this.target = makeTarget(w, h);
    this.source = null;
    this.u = u;
  }

  render(worldTexture) {
    if (this.source !== worldTexture) {
      this.source = worldTexture;
      const u = this.u;
      const world = texture(worldTexture);
      const nz = texture(this.noise2D);
      const coast = texture(this.coast.texture);
      this.pass = makePass(composite({
        p: screenCoordinate.xy, res: u.res, world, sw: sampler(world),
        cam: u.cam, fwd: u.fwd, right: u.right, up: u.up, tanh: u.tanh,
        clip: U.clip, time: U.time, appear: this.appear, sun: U.sunDir, sunCol: U.sunColor,
        nz, sr: sampler(nz), coast, sc: sampler(coast), box: uniform(this.coast.box),
      }));
    }
    runPass(this.renderer, this.pass, this.target);
    return this.target.texture;
  }
}
