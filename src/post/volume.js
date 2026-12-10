// Light in the air, marched at half resolution: sun shafts through the cave roof and into the lagoon (cut out
// by the sun's shadow map), and the cloud of mist at the foot of the waterfall with its rainbow.
import { wgslFn } from 'three/tsl';

// returns the added light in rgb and how much of the scene still shows through in a
export const volume = wgslFn(/* wgsl */`
fn volumeLight(p: vec2f, res: vec2f, src: texture_2d<f32>, s: sampler,
  cam: vec3f, fwd: vec3f, right: vec3f, up: vec3f, tanh: vec2f,
  sun: vec3f, sunCol: vec3f, skyAmb: vec3f, time: f32, beams: f32, mist: vec4f,
  nz: texture_2d<f32>, sr: sampler, smap: texture_depth_2d, sh: sampler_comparison, smat: mat4x4f) -> vec4f {

  let uv = p / res;
  let a = textureSampleLevel(src, s, uv, 0.0).a;
  var dist = 3000.0;
  if (a > 1.5) { dist = exp(a - 2.0); }
  let ndc = vec2f(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0);
  let rd = normalize(fwd + right * ndc.x * tanh.x + up * ndc.y * tanh.y);
  let jit = fract(52.9829189 * fract(dot(p, vec2f(0.06711056, 0.00583715))) + time * 7.13);
  var light = vec3f(0.0);
  var through = 1.0;

  if (beams > 0.001) {
    let inv = 1.0 / (rd + vec3f(1e-5));
    let a0 = (vec3f(12.0, -0.5, -88.0) - cam) * inv;
    let a1 = (vec3f(126.0, 64.0, 46.0) - cam) * inv;
    let lo = min(a0, a1);
    let hi = max(a0, a1);
    let t0 = max(max(max(lo.x, lo.y), lo.z), 0.8);
    let t1 = min(min(min(min(hi.x, hi.y), hi.z), dist), t0 + 95.0);
    if (t1 > t0) {
      let n = 44;
      let stride = (t1 - t0) / f32(n);
      var sum = 0.0;
      for (var i = 0; i < n; i++) {
        let q = cam + rd * (t0 + (f32(i) + jit) * stride);
        let room = 1.0 - smoothstep(30.0, 39.0, distance(q.xz, vec2f(48.0, -40.0)));
        let tunnel = 1.0 - smoothstep(9.0, 15.0, min(segment(q.xz, vec2f(104.0, 34.0), vec2f(95.0, 6.0)), segment(q.xz, vec2f(95.0, 6.0), vec2f(66.0, -30.0))));
        let inside = max(room, tunnel);
        if (inside < 0.02) { continue; }
        let sc = smat * vec4f(q, 1.0);
        let pr = sc.xyz / sc.w;
        let lit = textureSampleCompareLevel(smap, sh, vec2f(pr.x * 0.5 + 0.5, 0.5 - pr.y * 0.5), pr.z - 0.0006);
        // separate shafts: a pattern that is constant along each sun ray and drifts slowly across them
        let e1 = normalize(cross(sun, vec3f(0.0, 0.0, 1.0)));
        let across = vec2f(dot(q, e1), dot(q, cross(sun, e1)));
        let shaft = textureSampleLevel(nz, sr, across * 0.043 + vec2f(time * 0.006, -time * 0.009), 0.0).r;
        // below the cave roof the rock does the cutting, so the air there is evenly damp
        let open = smoothstep(8.0, 22.0, q.y);
        var air = mix(0.75, 0.06 + 1.7 * smoothstep(0.52, 0.72, shaft), max(open, room));
        // against the dark of the cave the shafts from the roof holes stand out hard
        // (not at the seaward mouth, where it is all sunlit and would just fog the view)
        air = mix(air, mix(0.12, 3.0, 1.0 - smoothstep(13.0, 24.0, q.z)), (1.0 - room) * (1.0 - open));
        sum += lit * inside * air * stride * (1.0 - smoothstep(34.0, 58.0, q.y));
      }
      let mu = max(dot(rd, sun), 0.0);
      light += sunCol * vec3f(1.0, 0.93, 0.8) * sum * (0.0022 + 0.01 * mu * mu * mu) * beams;
    }
  }

  if (mist.w > 0.001) {
    // the mist itself: thick and boiling low down, a thinner plume climbing the fall
    let radii = vec3f(23.0, 24.0, 14.0);
    let hit = ellipsoid(cam - mist.xyz, rd, radii);
    let t0 = max(hit.x, 0.0);
    let t1 = min(hit.y, dist);
    if (t1 > t0) {
      let n = 28;
      let stride = (t1 - t0) / f32(n);
      var depth = 0.0;
      for (var i = 0; i < n; i++) {
        let q = cam + rd * (t0 + (f32(i) + jit) * stride);
        let e = (q - mist.xyz) / radii;
        let n1 = textureSampleLevel(nz, sr, vec2f(q.x + q.z * 0.6, q.y * 1.1 - time * 4.6) * 0.029, 0.0).r;
        let n2 = textureSampleLevel(nz, sr, vec2f(q.z - q.x * 0.45, q.y - time * 3.1) * 0.081, 0.0).a;
        let dx = (q.x - mist.x) / 7.0;
        let shape = exp(-max(q.y, 0.0) / 4.8) + 0.13 * exp(-dx * dx) * exp(-max(q.y, 0.0) / 24.0);
        depth += max(0.0, 1.0 - dot(e, e)) * shape * smoothstep(0.34, 0.78, n1 * 0.7 + n2 * 0.5) * stride;
      }
      let t = exp(-depth * 0.17 * mist.w);
      let white = vec3f(0.9, 0.95, 0.99) * (sunCol * 0.16 + skyAmb * 0.62);
      light += white * (1.0 - t) * through;
      through *= t;
    }
    // the bow: sunlight turned back through 40 to 42 degrees by drops drifting well beyond the thick of it
    let wide = ellipsoid(cam - mist.xyz, rd, vec3f(40.0, 30.0, 26.0));
    let span = min(wide.y, dist + 3.0) - max(wide.x, 0.0);
    if (span > 0.0) {
      let angle = degrees(acos(clamp(dot(rd, -sun), -1.0, 1.0)));
      // strongest through the thick of the spray, dying out to either side
      let mid = cam + rd * max(dot(mist.xyz - cam, rd), 0.0);
      let close = exp(-dot((mid - mist.xyz) * vec3f(0.045, 0.058, 0.0), (mid - mist.xyz) * vec3f(0.045, 0.058, 0.0)));
      let drops = smoothstep(0.0, 30.0, span) * smoothstep(-0.5, 2.5, cam.y + rd.y * max(wide.x, 0.0) + 2.0) * (0.12 + 0.88 * close);
      let patchy = 0.86 + 0.28 * textureSampleLevel(nz, sr, vec2f(rd.x * 1.6, rd.y * 1.9 - time * 0.09), 0.0).r;
      let x = (angle - 39.4) / 3.8;
      var bow = mix(spectrum(x), vec3f(dot(spectrum(x), vec3f(0.34))), 0.12) * 0.135;
      // a very faint second bow outside, colours the other way round, and a lift inside the first
      bow += spectrum(1.0 - (angle - 50.2) / 4.6) * 0.017;
      bow += vec3f(0.012) * (1.0 - smoothstep(35.0, 40.5, angle));
      light += bow * sunCol * drops * patchy * mist.w;
    }
  }
  return vec4f(light, through);
}
fn segment(p: vec2f, a: vec2f, b: vec2f) -> f32 {
  let e = b - a;
  let w = p - a;
  return length(w - e * clamp(dot(w, e) / dot(e, e), 0.0, 1.0));
}
fn ellipsoid(o: vec3f, rd: vec3f, radii: vec3f) -> vec2f {
  let oc = o / radii;
  let d = rd / radii;
  let a = dot(d, d);
  let b = dot(oc, d);
  let h = b * b - a * (dot(oc, oc) - 1.0);
  if (h <= 0.0) { return vec2f(1.0, -1.0); }
  let q = sqrt(h);
  return vec2f((-b - q) / a, (-b + q) / a);
}
// 0 violet to 1 red, nothing outside
fn spectrum(x: f32) -> vec3f {
  let r = (x - 0.84) / 0.19;
  let g = (x - 0.53) / 0.2;
  let b = (x - 0.23) / 0.19;
  let v = (x - 0.04) / 0.13;
  return vec3f(exp(-r * r) + 0.28 * exp(-v * v), 0.8 * exp(-g * g), 0.95 * exp(-b * b) + 0.45 * exp(-v * v));
}
`);
