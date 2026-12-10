// One sun shadow map fitted to the whole island. Re-drawn only when the sun has moved enough to see.
import * as THREE from 'three/webgpu';
import { vec4 } from 'three/tsl';
import { U } from './uniforms.js';

const BOUNDS = new THREE.Box3(new THREE.Vector3(-490, -4, -280), new THREE.Vector3(480, 105, 300));

export class SunShadow {
  constructor(renderer, size) {
    this.renderer = renderer;
    this.rt = new THREE.RenderTarget(size, size, { type: THREE.UnsignedByteType });
    const depth = new THREE.DepthTexture(size, size);
    depth.type = THREE.FloatType;
    depth.compareFunction = THREE.LessEqualCompare;
    depth.minFilter = depth.magFilter = THREE.LinearFilter;
    this.rt.depthTexture = depth;
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 4000);
    this.camera.coordinateSystem = THREE.WebGPUCoordinateSystem;
    this.scene = new THREE.Scene();
    this.last = new THREE.Vector3();
    this.dirty = true;
  }

  get map() { return this.rt.depthTexture; }

  /** Make a mesh (plain, instanced or moving) cast. `positionNode` repeats any vertex animation it has. */
  add(source, positionNode = null) {
    const m = new THREE.NodeMaterial();
    if (positionNode) m.positionNode = positionNode;
    m.fragmentNode = vec4(0);
    m.side = THREE.DoubleSide;
    m.colorWrite = false;
    let caster;
    if (source.isInstancedMesh) {
      caster = new THREE.InstancedMesh(source.geometry, m, source.count);
      caster.instanceMatrix = source.instanceMatrix;
    } else {
      caster = new THREE.Mesh(source.geometry, m);
    }
    caster.frustumCulled = false;
    caster.matrixAutoUpdate = false;
    caster.matrixWorldAutoUpdate = false;
    // follow the original, so boats and other movers cast from where they are now
    caster.matrixWorld = source.matrixWorld;
    this.scene.add(caster);
    this.dirty = true;
    return caster;
  }

  /** `step` is how far the sun may move, in radians, before it is worth drawing again. */
  update(sunDir, step = 0.0045) {
    if (!this.dirty && this.last.angleTo(sunDir) < step) return;
    this.dirty = false;
    this.last.copy(sunDir);
    const cam = this.camera;
    const center = BOUNDS.getCenter(new THREE.Vector3());
    cam.position.copy(center).addScaledVector(sunDir, 1600);
    cam.lookAt(center);
    cam.updateMatrixWorld(true);
    const inv = cam.matrixWorld.clone().invert();
    const box = new THREE.Box3();
    for (let i = 0; i < 8; i++) {
      box.expandByPoint(new THREE.Vector3(
        i & 1 ? BOUNDS.max.x : BOUNDS.min.x, i & 2 ? BOUNDS.max.y : BOUNDS.min.y, i & 4 ? BOUNDS.max.z : BOUNDS.min.z,
      ).applyMatrix4(inv));
    }
    cam.left = box.min.x; cam.right = box.max.x; cam.bottom = box.min.y; cam.top = box.max.y;
    cam.near = Math.max(1, -box.max.z - 20); cam.far = -box.min.z + 20;
    cam.updateProjectionMatrix();
    U.shadowMat.value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    const r = this.renderer;
    r.setRenderTarget(this.rt);
    r.render(this.scene, cam);
    r.setRenderTarget(null);
  }
}
