// The one take. Keys are [time, position xyz, look-at xyz, roll degrees, vertical fov], splined so the drone
// never stops; at the end a single exponential pull-back leaves the bottle and settles on the windowsill.
import * as THREE from 'three/webgpu';
import { spline, smoothstep, smoother, clamp, lerp, noise2 } from '../core/math.js';
import { SEA_SHIFT, PULL_START, PULL_END, SETTLE } from './script.js';

export { PULL_START, PULL_END };

export const KEYS = [
  // low over the shallows, between the rocks, through the arch
  [0.0, 326, 4.6, 292, 244, 15, 152, 0, 66],
  [2.8, 268, 3.8, 197, 190, 12, 96, -7, 68],
  [4.6, 231, 4.4, 152, 178, 9, 104, 9, 70],
  [6.4, 197, 5.8, 114, 146, 10, 88, 0, 72],
  // the bay opens on the waterfall, and its rainbow
  [8.6, 172, 7.5, 95, 147, 17, 36, -12, 70],
  [11.0, 156, 7.0, 80, 148, 26, 31, -4, 68],
  [13.6, 136, 8.0, 66, 151, 21, 31, 6, 66],
  [15.8, 139, 22, 55, 150, 30, 30, 3, 68],
  [17.8, 143, 9.0, 43, 121, 5, 35, -19, 72],
  // along the foot of the cliff and into the cave
  [20.0, 121, 5.0, 41, 101, 5, 24, 8, 72],
  [22.0, 108, 4.8, 40, 100, 5, 14, 0, 68],
  [23.7, 101.2, 4.6, 24, 95.5, 5, 2, -6, 72],
  [25.7, 95, 5.0, 6, 83, 5.6, -15, 7, 74],
  [27.4, 85, 5.2, -12, 66, 6, -31, -5, 72],
  // out into the lagoon: across it, round it, and up
  [29.2, 71, 5.8, -26, 42, 9, -46, 0, 76],
  [31.4, 57, 8.5, -30, 36, 3, -56, -13, 72],
  [33.6, 39, 9.0, -39, 55, 4, -62, -16, 68],
  [35.8, 37, 12, -52, 67, 14, -36, -9, 68],
  [38.0, 56, 22, -48, 35, 34, -24, -14, 72],
  [39.8, 50, 42, -34, 22, 52, 0, -9, 74],
  [41.3, 40, 60, -17, 4, 52, 40, -3, 70],
  // over the rim to the lighthouse
  [43.0, 24, 66, 24, -18, 52, 100, 5, 68],
  [45.2, 7, 60, 82, -24, 50, 111, 14, 70],
  [47.6, -30, 56, 141, -120, 20, 20, 12, 68],
  // the cove, over the roofs, down along the quay
  [50.4, -96, 47, -4, -192, 20, -86, -9, 66],
  [52.8, -149, 37, -63, -214, 24, -94, -8, 66],
  [54.8, -177, 18, -41, -240, 7, -50, 6, 68],
  [56.8, -205, 8.0, -23, -262, 5.5, -40, 3, 70],
  [58.4, -238, 6.8, -17, -296, 4.5, -2, -6, 68],
  // out past the breakwater into the sun
  ...[
    [25.2, -282, 11.5, 30, -356, 4, 70, 10, 66],
    [27.6, -340, 8, 76, -434, 2, 108, 7, 66],
    [29.8, -396, 3.4, 101, -492, 2.6, 126, 0, 70],
    [32.6, -452, 3.2, 117, -550, 3.3, 140, -6, 72],
    [34.4, -486, 3.8, 125, -584, 4.8, 150, 10, 72],
    [35.9, -516, 4.3, 133, -614, 5.6, 158, 31, 72],
    [37.6, -550, 4.9, 142, -648, 6.0, 167, 4, 68],
    [40.0, -602, 6.5, 156, -698, 9.0, 180, 0, 64],
    [42.0, -648, 22, 172, -742, 20, 196, 0, 62],
  ].map(([t, ...rest]) => [t + SEA_SHIFT, ...rest]),
];

const tmp = new THREE.Vector3();

function flight(t) {
  const k = spline(KEYS, t, 8);
  return {
    pos: new THREE.Vector3(k[0], k[1], k[2]),
    look: new THREE.Vector3(k[3], k[4], k[5]),
    roll: k[6],
    fov: k[7],
  };
}

const FINAL = { target: new THREE.Vector3(112, 48, 0), dist: 2090, yaw: 0.11, pitch: 0.205, fov: 33 };

// the small restlessness of a real drone
function restless(p, t) {
  p.pos.x += (noise2(t * 1.7, 3.1) - 0.5) * 0.45;
  p.pos.y += (noise2(t * 2.1, 9.4) - 0.5) * 0.35;
  p.pos.z += (noise2(t * 1.5, 17.8) - 0.5) * 0.45;
  p.roll += (noise2(t * 1.1, 31.0) - 0.5) * 2.6;
  return p;
}

// how long the drone's own momentum takes to hand over to the pull-back
const HANDOVER = 2.4;

/** Camera pose at film time t. `aspect` widens the end framing on tall screens. */
export function cameraAt(t, aspect = 16 / 9) {
  if (t < PULL_START) return fit(restless(flight(t), t), aspect);
  const x = clamp((t - PULL_START) / (PULL_END - PULL_START));
  const out = pullFrom(flight(PULL_START), x, Math.max(0, t - SETTLE), aspect);
  const w = smoothstep(0, 1, (t - PULL_START) / HANDOVER);
  if (w < 1) {
    // still flying forward as the move takes hold, so there is never a moment where the camera hangs
    const f = fit(restless(flight(t), t), aspect);
    out.pos.lerpVectors(f.pos, out.pos, w);
    out.pos.y += 11 * Math.sin(Math.PI * w) ** 2;
    out.look.lerpVectors(f.look, out.look, w);
    out.roll = lerp(f.roll, out.roll, w);
    out.fov = lerp(f.fov, out.fov, w);
  }
  return out;
}

/** The pull-back out of the bottle from pose `a`: x 0..1 along the move, `drift` seconds since it arrived. */
export function pullFrom(a, x, drift = 0, aspect = 16 / 9) {
  const u = smoother(x);
  const off = tmp.copy(a.pos).sub(a.look);
  const d0 = off.length();
  const yaw0 = Math.atan2(off.x, off.z);
  const pitch0 = Math.asin(off.y / d0);

  // on tall screens step back a little and open the lens until the whole bottle fits
  const narrow = aspect < 1.6;
  const final = FINAL.dist * (narrow ? Math.min(1.5, (1.6 / aspect) ** 0.4) : 1);
  const finalFov = narrow ? Math.max(FINAL.fov, (Math.atan(1120 / final / aspect) * 360) / Math.PI) : FINAL.fov;
  // distance grows exponentially so the speed feels constant to the eye
  // once there, a slow push back in toward the bottle and a slight swing round it, so the room never freezes
  const push = (narrow ? 0.03 : 0.115) * (1 - Math.exp(-(drift * drift) / 11));
  const dist = d0 * Math.pow(final / d0, smoothstep(0, 1, Math.pow(x, 0.9))) * (1 - push);
  const yawU = smoother(clamp(x * 1.12));
  let dyaw = FINAL.yaw - yaw0;
  dyaw = Math.atan2(Math.sin(dyaw), Math.cos(dyaw));
  const yaw = yaw0 + dyaw * yawU - drift * 0.011;
  // rise high over the coast mid-way, then settle toward the level of the sill
  const pitch = lerp(pitch0, FINAL.pitch, u) + Math.sin(Math.PI * clamp(x * 1.05)) * 0.34;
  const look = a.look.clone().lerp(FINAL.target, smoother(clamp(x * 1.55)));
  const pos = new THREE.Vector3(
    Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch),
  ).multiplyScalar(dist).add(look);
  // never dip through the sea while the move gets going
  pos.y = Math.max(pos.y, 6.5 + x * 30);
  return { pos, look, roll: 0, fov: lerp(a.fov, finalFov, smoother(clamp(x * 1.2))) };
}

export function fit(p, aspect) {
  if (aspect < 1.2) {
    const h = Math.tan((p.fov * Math.PI) / 360) * 1.25;
    p.fov = Math.min(100, (Math.atan(h / Math.max(aspect, 0.45)) * 360) / Math.PI);
  }
  return p;
}

export function placeCamera(camera, pose) {
  camera.position.copy(pose.pos);
  camera.up.set(0, 1, 0);
  camera.lookAt(pose.look);
  camera.rotateZ((pose.roll * Math.PI) / 180);
  camera.fov = pose.fov;
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
}
