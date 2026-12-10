// Ground height, distance to shore, seabed and shelter on a 2 m grid, for the water shader.
import * as THREE from 'three/webgpu';

export async function buildCoast(pool, cell = 2) {
  const box = new THREE.Vector4(-640, -380, 1220, 800);
  const nx = Math.round(box.z / cell), nz = Math.round(box.w / cell);
  const { data } = await pool.run({ type: 'coast', x0: box.x, z0: box.y, cell, nx, nz });
  const half = new Uint16Array(data.length);
  for (let i = 0; i < data.length; i++) half[i] = THREE.DataUtils.toHalfFloat(data[i]);
  const texture = new THREE.DataTexture(half, nx, nz, THREE.RGBAFormat, THREE.HalfFloatType);
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  /** Bilinear read back on the CPU, for placing things. */
  const sample = (x, z) => {
    const i = Math.max(0, Math.min(nx - 1, Math.round((x - box.x) / cell - 0.5)));
    const j = Math.max(0, Math.min(nz - 1, Math.round((z - box.y) / cell - 0.5)));
    const o = (j * nx + i) * 4;
    return { height: data[o], shore: data[o + 1] };
  };
  return { texture, box, sample };
}
