// Fullscreen passes written in WGSL. Everything GPU-side that is not a mesh goes through here.
import * as THREE from 'three/webgpu';

/** A fullscreen pass whose fragment colour is `node`. */
export function makePass(node) {
  const material = new THREE.NodeMaterial();
  material.fragmentNode = node;
  material.depthTest = false;
  material.depthWrite = false;
  material.blending = THREE.NoBlending;
  return new THREE.QuadMesh(material);
}

export function runPass(renderer, quad, target) {
  renderer.setRenderTarget(target);
  quad.render(renderer);
}

export function makeTarget(w, h, o = {}) {
  const filter = o.filter ?? THREE.LinearFilter;
  const rt = new THREE.RenderTarget(w, h, {
    type: o.type ?? THREE.HalfFloatType,
    depthBuffer: false,
    generateMipmaps: !!o.mips,
    minFilter: o.mips ? THREE.LinearMipmapLinearFilter : filter,
    magFilter: filter,
    wrapS: o.wrapS ?? o.wrap ?? THREE.ClampToEdgeWrapping,
    wrapT: o.wrapT ?? o.wrap ?? THREE.ClampToEdgeWrapping,
  });
  rt.texture.anisotropy = o.aniso ?? 1;
  return rt;
}
