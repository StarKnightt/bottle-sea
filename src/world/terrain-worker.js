// Off the main thread: surface-nets meshing of the island, and the seabed / shoreline map for the water.
import { column, islandSDF, villageWeight } from './island.js';
import { clamp, smoothstep, lerp, fbm2 } from '../core/math.js';
import { LAGOON, caveLine } from './places.js';

// nine directions across the upper sky
const SKY = [[0, 1, 0]];
for (let i = 0; i < 4; i++) {
  const a = (i / 4) * Math.PI * 2, b = a + Math.PI / 4;
  SKY.push([Math.cos(a) * 0.5, 0.866, Math.sin(a) * 0.5], [Math.cos(b) * 0.82, 0.574, Math.sin(b) * 0.82]);
}

/** How much of the sky a spot can see: 1 out in the open, 0 deep in the cave. */
function skyVisibility(x, y, z, nx, ny, nz) {
  if (x < 5 || x > 135 || z < -95 || z > 62) return 1;
  const ox = x + nx * 2.5, oy = y + ny * 2.5, oz = z + nz * 2.5;
  let open = 0;
  for (const [dx, dy, dz] of SKY) {
    let clear = 1;
    for (const d of [2, 5, 9, 15, 23, 33, 46]) {
      const px = ox + dx * d, pz = oz + dz * d;
      if (islandSDF(px, oy + dy * d, pz, column(px, pz)) < 0) {
        clear = 0;
        break;
      }
    }
    open += clear;
  }
  return smoothstep(0, 0.5, open / SKY.length);
}

function meshChunk(ox, oy, oz, n, h) {
  const N = n + 2; // sample nodes -1..n
  const radius = n * h * 0.87;
  const cx = ox + (n * h) / 2, cy = oy + (n * h) / 2, cz = oz + (n * h) / 2;
  if (Math.abs(islandSDF(cx, cy, cz, column(cx, cz))) > radius + 16) return null;

  const values = new Float32Array(N * N * N);
  let neg = 0;
  for (let k = 0; k < N; k++) {
    const z = oz + (k - 1) * h;
    for (let i = 0; i < N; i++) {
      const x = ox + (i - 1) * h;
      const c = column(x, z);
      for (let j = 0; j < N; j++) {
        const v = islandSDF(x, oy + (j - 1) * h, z, c);
        values[(k * N + j) * N + i] = v;
        if (v < 0) neg++;
      }
    }
  }
  if (neg === 0 || neg === values.length) return null;

  const M = N - 1;
  const cellVertex = new Int32Array(M * M * M).fill(-1);
  const pos = [], nrm = [];
  const corner = new Float32Array(8);
  const EDGES = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  for (let k = 0; k < M; k++) {
    for (let j = 0; j < M; j++) {
      for (let i = 0; i < M; i++) {
        let mask = 0;
        for (let c = 0; c < 8; c++) {
          const v = values[((k + (c >> 2)) * N + j + ((c >> 1) & 1)) * N + i + (c & 1)];
          corner[c] = v;
          if (v < 0) mask |= 1 << c;
        }
        if (mask === 0 || mask === 255) continue;
        let sx = 0, sy = 0, sz = 0, count = 0;
        for (const [a, b] of EDGES) {
          if (((mask >> a) & 1) === ((mask >> b) & 1)) continue;
          const t = corner[a] / (corner[a] - corner[b]);
          sx += (a & 1) + ((b & 1) - (a & 1)) * t;
          sy += ((a >> 1) & 1) + (((b >> 1) & 1) - ((a >> 1) & 1)) * t;
          sz += (a >> 2) + ((b >> 2) - (a >> 2)) * t;
          count++;
        }
        sx /= count; sy /= count; sz /= count;
        cellVertex[(k * M + j) * M + i] = pos.length / 3;
        pos.push(ox + (i - 1 + sx) * h, oy + (j - 1 + sy) * h, oz + (k - 1 + sz) * h);
        const gx = (corner[1] - corner[0]) * (1 - sy) * (1 - sz) + (corner[3] - corner[2]) * sy * (1 - sz)
          + (corner[5] - corner[4]) * (1 - sy) * sz + (corner[7] - corner[6]) * sy * sz;
        const gy = (corner[2] - corner[0]) * (1 - sx) * (1 - sz) + (corner[3] - corner[1]) * sx * (1 - sz)
          + (corner[6] - corner[4]) * (1 - sx) * sz + (corner[7] - corner[5]) * sx * sz;
        const gz = (corner[4] - corner[0]) * (1 - sx) * (1 - sy) + (corner[5] - corner[1]) * sx * (1 - sy)
          + (corner[6] - corner[2]) * (1 - sx) * sy + (corner[7] - corner[3]) * sx * sy;
        const l = Math.hypot(gx, gy, gz) || 1;
        nrm.push(gx / l, gy / l, gz / l);
      }
    }
  }

  const index = [];
  const stride = [1, N, N * N];
  const cstride = [1, M, M * M];
  for (let k = 1; k <= n; k++) {
    for (let j = 1; j <= n; j++) {
      for (let i = 1; i <= n; i++) {
        const node = (k * N + j) * N + i;
        const v0 = values[node];
        const cell = (k * M + j) * M + i;
        for (let a = 0; a < 3; a++) {
          const v1 = values[node + stride[a]];
          if ((v0 < 0) === (v1 < 0)) continue;
          const u = cstride[(a + 1) % 3], w = cstride[(a + 2) % 3];
          const A = cellVertex[cell - u - w], B = cellVertex[cell - w], C = cellVertex[cell], D = cellVertex[cell - u];
          if (A < 0 || B < 0 || C < 0 || D < 0) continue;
          if (v0 < 0) index.push(A, B, C, A, C, D);
          else index.push(A, C, B, A, D, C);
        }
      }
    }
  }
  if (!index.length) return null;

  // ambient occlusion: how much open air is there along the normal
  const count = pos.length / 3;
  const ao = new Float32Array(count);
  const sky = new Float32Array(count);
  for (let v = 0; v < count; v++) {
    const x = pos[v * 3], y = pos[v * 3 + 1], z = pos[v * 3 + 2];
    const nx = nrm[v * 3], ny = nrm[v * 3 + 1], nz = nrm[v * 3 + 2];
    let open = 0;
    for (const [d, w] of [[1.6, 0.4], [4.5, 0.35], [12, 0.25]]) {
      const px = x + nx * d, py = y + ny * d + d * 0.25, pz = z + nz * d;
      open += w * clamp(islandSDF(px, py, pz, column(px, pz)) / (d * 0.85));
    }
    ao[v] = clamp(0.12 + open * 1.05);
    sky[v] = skyVisibility(x, y, z, nx, ny, nz);
  }
  return {
    position: new Float32Array(pos),
    normal: new Float32Array(nrm),
    ao,
    sky,
    index: new Uint32Array(index),
  };
}

// 1D squared distance transform (Felzenszwalb)
function edt1d(f, n, d, v, z) {
  let k = 0;
  v[0] = 0; z[0] = -1e20; z[1] = 1e20;
  for (let q = 1; q < n; q++) {
    let s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    while (s <= z[k]) {
      k--;
      s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    }
    k++;
    v[k] = q; z[k] = s; z[k + 1] = 1e20;
  }
  k = 0;
  for (let q = 0; q < n; q++) {
    while (z[k + 1] < q) k++;
    d[q] = (q - v[k]) * (q - v[k]) + f[v[k]];
  }
}

function distanceTo(mask, nx, nz, target) {
  const out = new Float32Array(nx * nz);
  for (let i = 0; i < nx * nz; i++) out[i] = mask[i] === target ? 0 : 1e12;
  const size = Math.max(nx, nz);
  const f = new Float64Array(size), d = new Float64Array(size), v = new Int32Array(size), z = new Float64Array(size + 1);
  for (let x = 0; x < nx; x++) {
    for (let y = 0; y < nz; y++) f[y] = out[y * nx + x];
    edt1d(f, nz, d, v, z);
    for (let y = 0; y < nz; y++) out[y * nx + x] = d[y];
  }
  for (let y = 0; y < nz; y++) {
    for (let x = 0; x < nx; x++) f[x] = out[y * nx + x];
    edt1d(f, nx, d, v, z);
    for (let x = 0; x < nx; x++) out[y * nx + x] = Math.sqrt(d[x]);
  }
  return out;
}

function coastMap({ x0, z0, cell, nx, nz }) {
  const land = new Uint8Array(nx * nz);
  const height = new Float32Array(nx * nz);
  for (let j = 0; j < nz; j++) {
    const z = z0 + (j + 0.5) * cell;
    for (let i = 0; i < nx; i++) {
      const x = x0 + (i + 0.5) * cell;
      const c = column(x, z);
      if (c.d > 40 && !(x > 80 && x < 470 && z < 280) && !(x < -380 && z > 40 && z < 120)) continue;
      if (islandSDF(x, 0.4, z, c) < 0) {
        land[j * nx + i] = 1;
        let top = 0.6;
        for (let y = 2; y < 100; y += 3) if (islandSDF(x, y, z, c) < 0) top = y + 1.5;
        height[j * nx + i] = top;
      }
    }
  }
  const toLand = distanceTo(land, nx, nz, 1);
  const toSea = distanceTo(land, nx, nz, 0);
  const data = new Float32Array(nx * nz * 4);
  for (let j = 0; j < nz; j++) {
    const z = z0 + (j + 0.5) * cell;
    for (let i = 0; i < nx; i++) {
      const x = x0 + (i + 0.5) * cell;
      const k = j * nx + i;
      const isLand = land[k] === 1;
      const shore = isLand ? -(toSea[k] - 0.5) * cell : (toLand[k] - 0.5) * cell;
      // sandy shallows where the drone comes in, and inside the cove
      const bank = Math.max(
        1 - smoothstep(60, 190, Math.hypot((x - 275) * 0.9, z - 170)),
        1 - smoothstep(60, 160, Math.hypot(x + 215, (z - 0) * 1.25)),
        0.75 * (1 - smoothstep(50, 150, Math.hypot(x - 60, z - 160))),
      );
      const away = Math.max(0, shore);
      let depth = 1.2 + away * 0.2 + smoothstep(45, 170, away) * 16;
      const shallow = 2.1 + away * 0.016 + (fbm2(x * 0.03, z * 0.03, 3) - 0.5) * 3.4;
      depth = lerp(depth, Math.min(depth, Math.max(0.8, shallow)), bank);
      depth = Math.min(38, depth + (fbm2(x * 0.012 + 40, z * 0.012, 4) - 0.5) * 5 * smoothstep(4, 40, away));
      let rocky = clamp((1 - smoothstep(2, 26, away)) * 0.75 * (1 - villageWeight(x, z)) + (fbm2(x * 0.026, z * 0.026 + 90, 3) - 0.56) * 2.4);
      // calm water behind the breakwater
      let shelter = 1 - 0.82 * (1 - smoothstep(55, 105, Math.hypot(x + 232, (z + 12) * 1.5)));
      // still, shallow and sandy in the lagoon and along the cave
      const lag = 1 - smoothstep(34, 52, Math.hypot(x - LAGOON.x, z - LAGOON.z));
      const tunnel = z < 46 && x > 40 && x < 130 ? 1 - smoothstep(11, 19, caveLine(x, z)[0]) : 0;
      if (lag > 0 || tunnel > 0) {
        const shelf = 1.4 + smoothstep(2, 22, away) * 2.6 + (fbm2(x * 0.09, z * 0.09, 3) - 0.5) * 2.6;
        depth = lerp(depth, Math.max(0.7, shelf), Math.max(lag, tunnel));
        rocky = lerp(rocky, clamp((fbm2(x * 0.075, z * 0.075 + 7, 3) - 0.55) * 4), Math.max(lag, tunnel));
        shelter = Math.min(shelter, 1 - 0.86 * lag, 1 - 0.7 * tunnel);
      }
      data[k * 4] = isLand ? height[k] : -Math.max(0.6, depth);
      data[k * 4 + 1] = shore;
      data[k * 4 + 2] = rocky;
      data[k * 4 + 3] = shelter;
    }
  }
  return data;
}

self.onmessage = (e) => {
  const job = e.data;
  if (job.type === 'coast') {
    const data = coastMap(job);
    self.postMessage({ id: job.id, data }, [data.buffer]);
    return;
  }
  const mesh = meshChunk(job.x, job.y, job.z, job.n, job.h);
  if (!mesh) {
    self.postMessage({ id: job.id, mesh: null });
    return;
  }
  self.postMessage({ id: job.id, mesh }, [mesh.position.buffer, mesh.normal.buffer, mesh.ao.buffer, mesh.sky.buffer, mesh.index.buffer]);
};
