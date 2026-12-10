// One set of uniforms shared by every material, written once per frame from the film clock.
import * as THREE from 'three/webgpu';
import { uniform } from 'three/tsl';

const v3 = (x, y, z) => uniform(new THREE.Vector3(x, y, z));

export const U = {
  time: uniform(0),
  camPos: v3(0, 10, 0),
  sunDir: v3(-0.78, 0.45, 0.43),
  sunColor: v3(3.4, 3.05, 2.55),
  zenith: v3(0.09, 0.25, 0.6),
  horizon: v3(0.62, 0.76, 0.9),
  glow: v3(0.5, 0.42, 0.3),
  skyAmb: v3(0.32, 0.46, 0.72),
  gndAmb: v3(0.3, 0.25, 0.18),
  golden: uniform(0),
  fog: uniform(0.00025),
  waveAmp: v3(1, 1, 1),
  /** Where the sea ends, as a multiple of the bottle's real size. Large = open ocean; 1 = sealed in the bottle. */
  clip: uniform(60),
  /** 1 = solid sky (inside the world). Falls toward 0 so the room shows through the glass. */
  skyAlpha: uniform(1),
  shadowMat: uniform(new THREE.Matrix4()),
};
