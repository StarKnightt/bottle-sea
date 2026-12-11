// The island mesh (built by the workers) and the loose boulders at its foot.
import * as THREE from 'three/webgpu';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { config } from '../config.js';
import { noise3, rng } from '../core/math.js';
import { rockMaterial } from './rock.js';
import { boulderSites } from './island.js';

const DOMAIN = { x0: -490, x1: 480, y0: -5, y1: 108, z0: -285, z1: 285 };

export async function buildTerrain(pool, deps, progress = () => {}) {
  const material = rockMaterial(deps);
  const group = new THREE.Group();
  const geometries = [];
  const n = 32;
  const h = config.voxel;
  const size = n * h;
  const jobs = [];
  for (let x = DOMAIN.x0; x < DOMAIN.x1; x += size) {
    for (let y = DOMAIN.y0; y < DOMAIN.y1; y += size) {
      for (let z = DOMAIN.z0; z < DOMAIN.z1; z += size) jobs.push({ type: 'mesh', x, y, z, n, h });
    }
  }
  let done = 0, triangles = 0;
  const meshes = await Promise.all(jobs.map(async (job) => {
    const { mesh } = await pool.run(job);
    progress(++done / jobs.length);
    return mesh;
  }));
  // Assembled in job order, not the order the workers happened to finish. Plants are scattered by walking this
  // list, so any other order moves every bush on each load.
  for (const mesh of meshes) {
    if (!mesh) continue;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(mesh.position, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(mesh.normal, 3));
    g.setAttribute('ao', new THREE.BufferAttribute(mesh.ao, 1));
    g.setAttribute('sky', new THREE.BufferAttribute(mesh.sky, 1));
    g.setIndex(new THREE.BufferAttribute(mesh.index, 1));
    g.computeBoundingSphere();
    triangles += mesh.index.length / 3;
    const m = new THREE.Mesh(g, material);
    m.matrixAutoUpdate = false;
    group.add(m);
    geometries.push(g);
  }

  const boulders = makeBoulders(material);
  for (const b of boulders) group.add(b);
  console.log(`[terrain] ${geometries.length} chunks, ${(triangles / 1e6).toFixed(2)} M triangles`);
  return { group, geometries, boulders };
}

function rockGeometry(seed, detail) {
  const base = new THREE.IcosahedronGeometry(1, detail);
  base.deleteAttribute('normal');
  base.deleteAttribute('uv');
  const g = mergeVertices(base);
  const p = g.attributes.position;
  const v = new THREE.Vector3();
  const r = rng(seed);
  const cuts = Array.from({ length: 7 }, () => ({
    n: new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5).normalize(), d: 0.62 + r() * 0.3,
  }));
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize();
    let len = 1.05 + (noise3(v.x * 1.7 + seed, v.y * 1.7, v.z * 1.7) - 0.5) * 0.7
      + (noise3(v.x * 3.6, v.y * 3.6 + seed, v.z * 3.6, 0.55) - 0.5) * 0.42
      + (noise3(v.x * 8.5 + seed, v.y * 8.5, v.z * 8.5, 0.3) - 0.5) * 0.17;
    // flat broken faces
    for (const c of cuts) {
      const k = v.dot(c.n);
      if (k > 0) len = Math.min(len, c.d / k);
    }
    v.multiplyScalar(len);
    p.setXYZ(i, v.x, v.y * 0.74, v.z);
  }
  g.computeVertexNormals();
  g.setAttribute('ao', new THREE.BufferAttribute(new Float32Array(p.count).fill(0.82), 1));
  g.setAttribute('sky', new THREE.BufferAttribute(new Float32Array(p.count).fill(1), 1));
  return g;
}

function makeBoulders(material) {
  const sites = boulderSites(config.tier === 'low' ? 260 : 560);
  const detail = config.tier === 'low' ? 5 : 9;
  const variants = [rockGeometry(3, detail), rockGeometry(11, detail), rockGeometry(29, detail - 2)];
  const dummy = new THREE.Object3D();
  return variants.map((geo, k) => {
    const mine = sites.filter((_, i) => i % variants.length === k);
    const mesh = new THREE.InstancedMesh(geo, material, mine.length);
    mine.forEach(([x, y, z, s, a, b], i) => {
      dummy.position.set(x, y, z);
      dummy.rotation.set(Math.sin(b) * 0.4, a, Math.cos(b) * 0.35);
      dummy.scale.set(s, s * (0.7 + (b / 6.283) * 0.6), s * (0.8 + (a / 6.283) * 0.4));
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    });
    mesh.frustumCulled = false;
    return mesh;
  });
}
