// WGSL shared by every surface: the sky as a function of direction, distance haze, sun shadow.
import { wgslFn } from 'three/tsl';

export const skyLib = wgslFn(/* wgsl */`
fn skyAnchor() -> f32 { return 0.0; }

// Clear air: deep overhead, pale at the horizon, a wide warm bloom around the sun.
fn atmos(d: vec3f, sun: vec3f, zen: vec3f, hor: vec3f, glow: vec3f) -> vec3f {
  let h = clamp(d.y, 0.0, 1.0);
  let t = pow(1.0 - h, 4.2);
  var col = mix(zen, hor, t);
  let mu = max(dot(d, sun), 0.0);
  let side = max(dot(normalize(d.xz + vec2f(1e-5, 0.0)), normalize(sun.xz + vec2f(1e-5, 0.0))), 0.0);
  col = mix(col, col * vec3f(0.84, 0.91, 1.04), (1.0 - side) * 0.6);
  col += glow * (pow(mu, 6.0) * 0.14 + pow(mu, 48.0) * 0.4 + pow(mu, 600.0) * 1.7);
  col += glow * pow(side, 5.0) * t * t * 0.3;
  return col;
}

fn domeUV(d: vec3f) -> vec2f {
  let az = atan2(d.x, -d.z) / 6.28318530718 + 0.5;
  let el = asin(clamp(d.y, 0.0, 1.0));
  return vec2f(az, sqrt(el / 1.57079632679));
}

// Haze: the further and the lower, the more the surface takes the colour of the horizon behind it.
fn aerial(col: vec3f, cam: vec3f, wp: vec3f, sun: vec3f, zen: vec3f, hor: vec3f, glow: vec3f, fog: f32) -> vec3f {
  let v = wp - cam;
  let dist = length(v);
  let d = v / max(dist, 1e-3);
  let H = 120.0;
  let h0 = max(cam.y, 0.0);
  let h1 = max(wp.y, 0.0);
  var avg = exp(-h0 / H);
  if (abs(h1 - h0) > 0.5) { avg = H * (exp(-h0 / H) - exp(-h1 / H)) / (h1 - h0); }
  let f = 1.0 - exp(-dist * fog * avg);
  let hd = normalize(vec3f(d.x, max(d.y, 0.0) * 0.4 + 0.03, d.z));
  let haze = atmos(hd, sun, zen, hor, glow * 0.75);
  return mix(col, haze, f);
}
`);

export const skyWithClouds = wgslFn(/* wgsl */`
fn skyWithClouds(d: vec3f, sun: vec3f, zen: vec3f, hor: vec3f, glow: vec3f, golden: f32,
                 cA: texture_2d<f32>, cB: texture_2d<f32>, s: sampler, lod: f32) -> vec4f {
  var col = atmos(d, sun, zen, hor, glow);
  let uv = domeUV(d);
  let a = textureSampleLevel(cA, s, uv, lod);
  let b = textureSampleLevel(cB, s, uv, lod);
  let c = mix(a, b, golden);
  col = col * (1.0 - c.a) + c.rgb;
  return vec4f(col, c.a);
}
`, [skyLib]);

export const shadowLib = wgslFn(/* wgsl */`
fn shadowAnchor() -> f32 { return 0.0; }

fn sunShadow(wp: vec3f, m: mat4x4f, map: texture_depth_2d, s: sampler_comparison, radius: f32) -> f32 {
  let sc = m * vec4f(wp, 1.0);
  let p = sc.xyz / sc.w;
  let uv = vec2f(p.x * 0.5 + 0.5, 0.5 - p.y * 0.5);
  if (uv.x <= 0.001 || uv.x >= 0.999 || uv.y <= 0.001 || uv.y >= 0.999 || p.z >= 1.0) { return 1.0; }
  let texel = radius / vec2f(textureDimensions(map));
  var off = array<vec2f, 8>(
    vec2f(-0.326, -0.406), vec2f(-0.840, -0.074), vec2f(-0.696, 0.457), vec2f(-0.203, 0.621),
    vec2f(0.962, -0.195), vec2f(0.473, -0.480), vec2f(0.519, 0.767), vec2f(0.185, -0.893));
  var sum = 0.0;
  for (var i = 0; i < 8; i++) {
    sum += textureSampleCompareLevel(map, s, uv + off[i] * texel, p.z - 0.0007);
  }
  return sum / 8.0;
}
`);
