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
      // the room only has to be worked out where it shows through
      let open = present * (1.0 - cover);
      if (open > 0.002) { col = mix(w.rgb, roomColor(P, rd, nz, sr, time, 0.0), open); }
      // light caught in the curved wall, and the dim reflection of the room's window
      let F = 0.03 + 0.97 * pow(1.0 - c, 5.0);
      let mirrored = max(F * present * 0.65 - 0.018, 0.0);
      if (mirrored > 0.0) { col = mix(col, roomColor(P, reflect(rd, -n), nz, sr, time, 0.0) * 0.8, mirrored); }
      let rim = pow(1.0 - c, 3.0);
      col = mix(col, col * vec3f(0.74, 0.93, 0.88), rim * present);
      col += vec3f(0.8, 0.95, 0.95) * min(streaks(P, n, rd, k), 0.3) * present * 0.3;
    } else if (cover < 1.0) {
      col = mix(roomColor(cam, rd, nz, sr, time, 0.0), w.rgb, mix(1.0, cover, appear));
    }
    return vec4f(col, w.a);
  }

  // outside: march to the glass (and to the cork)
  let mid = vec3f(-110.0, 100.0, 0.0);
  let reach = boxSpan(cam, rd, mid + (vec3f(-790.0, -250.0, -350.0) - mid) * k, mid + (vec3f(940.0, 450.0, 350.0) - mid) * k);
  var t = max(reach.x, 0.0);
  var hit = false;
  var nearest = 1e9;
  if (reach.y > t) {
    for (var i = 0; i < 90; i++) {
      let d = glassAt(cam + rd * t, k);
      nearest = min(nearest, d / max(t, 1.0));
      if (d < 0.35 + t * 0.00012) { hit = true; break; }
      t += d;
      if (t > reach.y) { break; }
    }
  }
  let corkReach = boxSpan(cam, rd, vec3f(860.0, 0.0, -100.0), vec3f(1010.0, 200.0, 100.0));
  var tc = max(corkReach.x, 0.0);
  var corkHit = false;
  if (k < 1.6 && corkReach.y > tc) {
    for (var i = 0; i < 40; i++) {
      let d = corkSDF(cam + rd * tc);
      if (d < 0.5) { corkHit = true; break; }
      tc += d;
      if (tc > corkReach.y) { break; }
    }
  }

  if (corkHit && (!hit || tc < t)) {
    return vec4f(corkColor(cam + rd * tc, nz, sr) + dust(cam, rd, tc, time) * 0.8, w.a);
  }
  if (!hit) {
    let room = roomColor(cam, rd, nz, sr, time, 1.0);
    // a bright hairline where the ray only just grazes the glass keeps the silhouette crisp
    let edge = (1.0 - smoothstep(0.0, 0.0017, nearest));
    col = mix(room, room * vec3f(0.46, 0.68, 0.6), edge * 0.8);
    return vec4f(col + dust(cam, rd, 1e9, time), w.a);
  }

  let P = cam + rd * t;
  // the same point on the bottle at its true size, for everything that is painted or moulded on it
  let L = mid + (P - mid) / k;
  let n = glassNormal(P, k);
  let c = clamp(dot(-rd, n), 0.0, 1.0);
  // far side of the bottle
  var t2 = t + 14.0;
  for (var i = 0; i < 48; i++) {
    let d = -glassAt(cam + rd * t2, k);
    if (d < 0.8) { break; }
    t2 += max(d, 3.0);
  }
  let P2 = cam + rd * t2;
  let n2 = glassNormal(P2, k);
  let c2 = clamp(dot(rd, n2), 0.0, 1.0);
  let L2 = mid + (P2 - mid) / k;

  let thick = 1.0 - smoothstep(-735.0, -655.0, L.x);
  let ang = atan2(L.z, L.y - 100.0);
  let radius = clamp(length(vec2f(L.y - 100.0, L.z)), 60.0, 330.0);
  // how far the ray travels inside the wall itself, going in and coming out
  let near = wallPath(radius, c);
  let back = wallPath(clamp(length(vec2f(L2.y - 100.0, L2.z)), 60.0, 330.0), c2);
  let ripple = textureSampleLevel(nz, sr, vec2f(ang * 0.9, L.x * 0.004), 1.0);
  // glass bends what is behind it, most at the edges and in the thick base
  var bend = vec2f(dot(n, right), -dot(n, up)) * pow(1.0 - c, 2.2) * 0.045;
  bend += (ripple.ra - 0.5) * (0.0025 + thick * 0.03);

  let through = normalize(rd - n * (pow(1.0 - c, 2.0) * 0.2 + near.y * 0.3) + n2 * pow(1.0 - c2, 2.0) * 0.16
              + vec3f(ripple.ra - 0.5, 0.0) * (0.0022 + thick * 0.14 + near.y * 0.1));
  let corkInside = corkHit && tc < t2;
  var behind: vec3f;
  if (P.y < 1.0) {
    // looking in below the waterline: the sea seen from the side
    behind = underwater(P, rd, t2 - t, sun, sunCol, time, nz, sr, coast, sc, box, P2, through);
  } else {
    let ws = textureSampleLevel(world, sw, uv + bend, 0.0);
    var cv = 1.0;
    if (ws.a <= 1.0) {
      // the sky inside is thin: the room shows through it, more toward the edges
      cv = clamp(ws.a, 0.0, 1.0) * mix(1.0, 0.35, pow(1.0 - c, 1.2));
    }
    behind = ws.rgb;
    if (cv < 0.995) { behind = mix(roomColor(P2, through, nz, sr, time, 0.5), ws.rgb, cv); }
  }
  if (corkInside) { behind = corkColor(cam + rd * tc, nz, sr) * 0.9; }

  // bottle glass is faintly green: barely there face on, deep where you look along the wall or through the base
  behind *= exp(-vec3f(0.0064, 0.0015, 0.0033) * (near.x + back.x + thick * 150.0));
  behind += vec3f(0.007, 0.03, 0.023) * smoothstep(40.0, 170.0, near.x);

  // both faces of the wall reflect
  let F1 = 0.042 + 0.958 * pow(1.0 - c, 5.0);
  let F = 2.0 * F1 / (1.0 + F1);
  let rr = reflect(rd, n);
  let refl = roomColor(P, rr, nz, sr, time, 0.0);
  col = mix(behind, refl, clamp(F, 0.0, 0.93));
  // and the inside of the far wall, dimmer
  col += roomBehind(reflect(rd, -n2)) * (0.03 + 0.5 * pow(1.0 - c2, 4.0)) * 0.26;
  // the room's window lying across the shoulder in crisp panes, doubled by the thickness of the glass
  let w1 = behindWindow(rr);
  let w2 = behindWindow(normalize(rr + vec3f(0.035, -0.05, 0.0)));
  col += (w1.rgb * w1.a * 0.12 + w2.rgb * w2.a * 0.045) * smoothstep(1.0, 2.2, 1.0 / max(k - 0.2, 0.35));
  col += vec3f(1.0, 1.02, 1.05) * streaks(P, n, rd, k) * 1.15;
  // the inner face of the wall shows as a second line just inside the silhouette
  let gone = radius * sqrt(max(1.0 - c * c, 0.0)) - (radius - GLASS_WALL);
  col *= 1.0 - 0.34 * exp(-pow2(gone / 2.6));
  col += vec3f(0.42, 0.6, 0.55) * exp(-pow2((gone + 5.0) / 1.7)) * (0.35 + 0.65 * smoothstep(-0.3, 0.8, n.y));
  col *= mix(vec3f(1.0), vec3f(0.66, 0.82, 0.77), smoothstep(0.62, 0.93, 1.0 - c));
  // one thin bright line at the very edge
  col += vec3f(0.75, 0.95, 0.9) * smoothstep(0.935, 0.99, 1.0 - c) * 0.65;
  // thick base: a green lens
  col = mix(col, col * vec3f(0.74, 0.97, 0.87) + vec3f(0.02, 0.075, 0.055) * (0.5 + ripple.r), thick * 0.65);

  // it has been handled: a few smears that only show against the light, motes of dust on top, the mould seam
  let smear = textureSampleLevel(nz, sr, vec2f(ang * 0.31, L.x * 0.00115), 0.0).r;
  let print = smoothstep(0.58, 0.72, smear) * smoothstep(0.3, 0.62, textureSampleLevel(nz, sr, vec2f(ang * 2.3 + smear * 3.0, L.x * 0.012), 0.0).g);
  let sheen = max(dot(rr, vec3f(-0.52, 0.56, 0.645)), 0.0);
  col += vec3f(0.12, 0.125, 0.12) * print * (0.18 + sheen * sheen);
  let speck = vec2f(L.x / 7.0, ang * radius / 7.0);
  let fleck = fract(sin(dot(floor(speck), vec2f(127.1, 311.7))) * 43758.5453);
  col += vec3f(0.55, 0.52, 0.45) * step(0.987, fleck) * (1.0 - smoothstep(0.14, 0.34, length(fract(speck) - 0.5))) * smoothstep(0.45, 0.95, n.y);
  col += vec3f(0.11, 0.15, 0.14) * exp(-pow2((ang - 1.2) * radius / 1.5)) * (1.0 - smoothstep(500.0, 560.0, L.x)) * smoothstep(-640.0, -560.0, L.x);

  // the waterline pressed against the glass: a bright meniscus with its shadow under it
  let wl = P.y - sin(P.x * 0.045 + time * 1.4) * 1.1 - sin(P.x * 0.017 - time) * 0.9;
  col *= 1.0 - 0.22 * exp(-pow2((wl + 7.5) / 3.6));
  col += vec3f(0.75, 0.95, 0.95) * exp(-wl * wl / 7.0) * 0.72;
  // embossed rings at the base and shoulder, lit on one flank and dark on the other
  for (var i = 0; i < 3; i++) {
    var at = -662.0;
    if (i == 1) { at = 868.0; }
    if (i == 2) { at = 884.0; }
    col += vec3f(0.22, 0.3, 0.28) * exp(-pow2((L.x - at + 3.0) / 2.6)) * (0.35 + 1.0 - c);
    col *= 1.0 - 0.24 * exp(-pow2((L.x - at - 3.5) / 2.8));
  }
  // old twine wound round the neck
  let band = smoothstep(822.0, 824.5, L.x) * (1.0 - smoothstep(859.0, 861.5, L.x));
  if (band > 0.0) {
    let turn = fract((L.x + ang * 1.6) / 6.4);
    let hairs = textureSampleLevel(nz, sr, vec2f(ang * 5.0 + L.x * 0.02, L.x * 0.055), 0.0).a;
    let twist = 0.7 + 0.3 * sin(ang * 64.0 + L.x * 2.2);
    let round = 0.28 + 0.82 * sqrt(max(sin(turn * 3.14159), 0.0));
    let lit = 0.3 + 1.6 * max(dot(n, vec3f(-0.482, 0.723, -0.494)), 0.0) + 0.75 * max(dot(n, vec3f(-0.52, 0.56, 0.645)), 0.0) + 0.2 * max(n.y, 0.0);
    let twine = mix(vec3f(0.33, 0.22, 0.1), vec3f(0.5, 0.37, 0.19), hairs) * lit * twist * round;
    col = mix(col, twine, band * (0.9 + 0.1 * step(0.35, hairs)));
  }
  col += dust(cam, rd, t, time) * 0.8;
  return vec4f(col, w.a);
}

const GLASS_WALL: f32 = 15.0;

// where a ray enters and leaves a box (leaves before it enters if it misses)
fn boxSpan(ro: vec3f, rd: vec3f, lo: vec3f, hi: vec3f) -> vec2f {
  let a = (lo - ro) / rd;
  let b = (hi - ro) / rd;
  let near = min(a, b);
  let far = max(a, b);
  return vec2f(max(near.x, max(near.y, near.z)), min(far.x, min(far.y, far.z)));
}

// length of a ray's path through one side of a tube's wall, and 1 if it never gets through to the hollow
fn wallPath(radius: f32, cosine: f32) -> vec2f {
  let off = radius * sqrt(max(1.0 - cosine * cosine, 0.0));
  let inner = radius - GLASS_WALL;
  let outer = sqrt(max(radius * radius - off * off, 0.0));
  if (off < inner) { return vec2f(outer - sqrt(inner * inner - off * off), 0.0); }
  return vec2f(2.0 * outer, 1.0);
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
  var n = normalize(vec3f(
    corkSDF(P + vec3f(e, 0.0, 0.0)) - corkSDF(P - vec3f(e, 0.0, 0.0)),
    corkSDF(P + vec3f(0.0, e, 0.0)) - corkSDF(P - vec3f(0.0, e, 0.0)),
    corkSDF(P + vec3f(0.0, 0.0, e)) - corkSDF(P - vec3f(0.0, 0.0, e))));
  let ang = atan2(P.z, P.y - 100.0);
  let end = abs(n.x) > 0.7;
  var uv = vec2f(P.x * 0.0046, ang * 0.37);
  if (end) { uv = P.yz * 0.0046; }
  let soft = textureSampleLevel(nz, s, uv * 0.45 + 0.17, 0.0);
  let grain = textureSampleLevel(nz, s, uv * 1.6, 0.0);
  // dark pores drawn out round the cork, the way the bark grew
  let slit = textureSampleLevel(nz, s, uv * vec2f(2.1, 0.55) + 0.31, 0.0).b;
  let pit = textureSampleLevel(nz, s, uv * 2.9 + 0.63, 0.0).b;
  var col = mix(vec3f(0.5, 0.31, 0.145), vec3f(0.74, 0.54, 0.3), smoothstep(0.34, 0.66, soft.r));
  col *= 0.84 + 0.32 * grain.a;
  col = mix(col, vec3f(0.17, 0.085, 0.035), (1.0 - smoothstep(0.05, 0.19, slit)) * 0.85);
  col = mix(col, vec3f(0.22, 0.12, 0.05), (1.0 - smoothstep(0.04, 0.15, pit)) * 0.6);
  col = mix(col, vec3f(0.86, 0.69, 0.45), smoothstep(0.7, 0.82, grain.r) * 0.45);
  if (end) { col *= 0.9 + 0.12 * sin(length(P.yz - vec2f(100.0, 14.0)) * 0.33 + grain.r * 5.0); }
  // grimy where fingers have pushed it in
  col *= 1.0 - 0.22 * smoothstep(965.0, 998.0, P.x) * smoothstep(0.4, 0.7, soft.a);
  n = normalize(n + (vec3f(grain.r, grain.a, soft.g) - 0.5) * 0.5);
  let lit = max(dot(n, vec3f(-0.482, 0.723, -0.494)), 0.0);
  let key = max(dot(n, vec3f(-0.52, 0.56, 0.645)), 0.0);
  let fill = 0.3 + 0.2 * n.y + 0.14 * max(n.z, 0.0);
  return col * (vec3f(fill) + vec3f(2.0, 1.75, 1.35) * lit + vec3f(0.62, 0.65, 0.68) * key);
}

// height of the ground under the water at (x, z)
fn seaBed(xz: vec2f, nz: texture_2d<f32>, s: sampler, coast: texture_2d<f32>, sc: sampler, box: vec4f) -> vec2f {
  let warp = textureSampleLevel(nz, s, xz * 0.0043 + vec2f(0.13, 0.52), 2.0).ra - 0.5;
  let at = xz + warp * 64.0;
  // blurred, so a thin sea stack does not carry on down to the bed as a stick
  let c = (coastAt(coast, sc, box, at + vec2f(27.0, 9.0)) + coastAt(coast, sc, box, at - vec2f(27.0, 9.0))
         + coastAt(coast, sc, box, at + vec2f(-9.0, 27.0)) + coastAt(coast, sc, box, at - vec2f(-9.0, 27.0))) * 0.25;
  let sand = -156.0 + textureSampleLevel(nz, s, xz * 0.0032, 2.0).r * 40.0;
  var ground = sand;
  if (c.y < 140.0) {
    // the island going down in two broad shelves
    let rough = textureSampleLevel(nz, s, xz * 0.0085, 3.0).r;
    let upper = 1.0 - smoothstep(-4.0, 22.0 + rough * 40.0, c.y);
    let lower = 1.0 - smoothstep(30.0, 66.0 + rough * 70.0, c.y);
    ground = mix(sand, -4.0, upper * 0.58 + lower * 0.42);
  }
  return vec2f(ground, ground - sand);
}

fn underwater(P: vec3f, rd: vec3f, span: f32, sun: vec3f, sunCol: vec3f, time: f32,
              nz: texture_2d<f32>, s: sampler, coast: texture_2d<f32>, sc: sampler, box: vec4f, far: vec3f, onward: vec3f) -> vec3f {
  var travelled = span;
  var solid = false;
  let dt = span / 22.0;
  var prev = 0.0;
  for (var i = 1; i <= 22; i++) {
    let d = f32(i) * dt;
    let q = P + rd * d;
    if (q.y > 1.5) { break; }
    // nothing on the bed reaches this high
    if (q.y > -4.0) { prev = d; continue; }
    if (q.y < seaBed(q.xz, nz, s, coast, sc, box).x) {
      var lo = prev;
      var hi = d;
      for (var k = 0; k < 5; k++) {
        let m = (lo + hi) * 0.5;
        let r = P + rd * m;
        if (r.y < seaBed(r.xz, nz, s, coast, sc, box).x) { hi = m; } else { lo = m; }
      }
      travelled = hi;
      solid = true;
      break;
    }
    prev = d;
  }
  var back = vec3f(0.0);
  if (!solid) {
    back = roomColor(far, onward, nz, s, time, 0.0) * vec3f(0.12, 0.55, 0.6);
  } else {
    let q = P + rd * travelled;
    let g = seaBed(q.xz, nz, s, coast, sc, box);
    let gx = seaBed(q.xz + vec2f(13.0, 0.0), nz, s, coast, sc, box).x - g.x;
    let gz = seaBed(q.xz + vec2f(0.0, 13.0), nz, s, coast, sc, box).x - g.x;
    let n = normalize(vec3f(-gx, 13.0, -gz));
    let grain = textureSampleLevel(nz, s, vec2f(q.x + q.z * 0.6, q.y * 1.7) * 0.0047, 1.6);
    let rocky = smoothstep(3.0, 34.0, g.y + (grain.a - 0.5) * 14.0);
    let sand = vec3f(0.7, 0.58, 0.37) * (0.9 + 0.2 * grain.a);
    // rock in tilted beds, weed over the shelves that catch the light
    let along = q.x + q.z * 0.6;
    let bed = textureSampleLevel(nz, s, vec2f(along * 0.0011, (q.y + along * 0.07) * 0.0125), 1.0).r;
    var rock = mix(vec3f(0.48, 0.33, 0.17), vec3f(0.19, 0.135, 0.08), smoothstep(0.42, 0.58, bed));
    let weed = textureSampleLevel(nz, s, vec2f(along * 0.0036, q.y * 0.0072) + vec2f(0.6, 0.1), 1.5).r;
    rock = mix(rock, vec3f(0.09, 0.15, 0.05), smoothstep(0.5, 0.64, weed) * smoothstep(0.2, 0.75, n.y));
    rock *= 0.5 + 0.5 * smoothstep(2.0, 40.0, g.y);
    // the surface focuses sunlight into a moving net on whatever faces up
    let down = q.xz + q.y * vec2f(0.8, 0.55);
    let a = textureSampleLevel(nz, s, down * 0.0105 + vec2f(time * 0.011, 0.0), 0.5).b;
    let b = textureSampleLevel(nz, s, down * 0.0082 - vec2f(0.0, time * 0.009) + 0.37, 0.5).b;
    let net = pow(1.0 - min(abs(a - b) * 2.6, 1.0), 6.0) * pow(max(n.y, 0.0), 3.0);
    let deep = exp(q.y / 150.0);
    let facing = mix(0.45 + 0.55 * max(n.y, 0.0), 1.0, 1.0 - rocky);
    back = mix(sand, rock, rocky) * sunCol * (0.14 + 0.2 * deep + 0.22 * max(dot(n, sun), 0.0) + net * 0.34 * deep) * facing * 1.12;
  }
  let depth = clamp(-(P.y + rd.y * travelled * 0.5) / 190.0, 0.0, 1.0);
  let water = mix(vec3f(0.018, 0.32, 0.35), vec3f(0.003, 0.058, 0.135), smoothstep(0.0, 0.85, depth)) * (0.5 + sunCol.g * 0.22);
  let clear = exp(-travelled * vec3f(0.0078, 0.0029, 0.0027));
  var col = back * clear + water * (1.0 - clear.g);
  // shafts of light slanting down from the waves
  let x = P.x + P.y * 0.42;
  let s1 = textureSampleLevel(nz, s, vec2f(x * 0.0041 + time * 0.007, 0.43), 0.0).r;
  let s2 = textureSampleLevel(nz, s, vec2f(x * 0.011 - time * 0.005, 0.81), 0.0).r;
  col += vec3f(0.045, 0.2, 0.18) * smoothstep(0.46, 0.76, s1 * 0.65 + s2 * 0.35) * exp(P.y / 80.0);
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
