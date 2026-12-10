// Everything inside the bottle. Every moving thing is a function of film time, so any frame can be drawn alone.
import * as THREE from 'three/webgpu';
import { config } from '../config.js';
import { U } from '../core/uniforms.js';
import { makeNoise2D, makeNoise3D, makeFoamTexture } from '../core/noise.js';
import { SunShadow } from '../core/shadow.js';
import { track, smoothstep, rng } from '../core/math.js';
import { seaClock, SEA_SHIFT } from '../film/script.js';
import { Mesher, builtMaterial } from './mesher.js';
import { buildLighthouse, LIGHTHOUSE } from './lighthouse.js';
import { buildVillage } from './village.js';
import { buildLagoon } from './lagoon.js';
import { buildBoats } from './boats.js';
import { buildVegetation } from './vegetation.js';
import { buildForest } from './forest.js';
import { buildSpray } from '../fx/spray.js';
import { buildFalls } from '../fx/falls.js';
import { buildGulls } from '../fx/gulls.js';
import { buildAir } from '../fx/air.js';
import { Sky } from '../sky/sky.js';
import { OceanSim } from '../ocean/sim.js';
import { OceanSurface } from '../ocean/surface.js';
import { buildCoast } from './coast.js';
import { buildTerrain } from './terrain.js';
import { Pool } from './workers.js';

export class World {
  constructor(renderer) {
    this.renderer = renderer;
    this.scene = new THREE.Scene();
  }

  async build(progress = () => {}) {
    const r = this.renderer;
    progress(0.04, 'mixing the air');
    this.noise3D = makeNoise3D(64);
    this.noise2D = makeNoise2D(r, config.tier === 'low' ? 512 : 1024);
    this.froth = makeFoamTexture(r, config.tier === 'low' ? 512 : 1024);
    progress(0.12, 'drawing clouds');
    this.sky = new Sky(r, this.noise3D);
    await this.sky.bake((f) => progress(0.12 + f * 0.18, 'drawing clouds'));
    progress(0.3, 'filling the sea');
    this.sim = new OceanSim(r, config.fftSize);
    this.shadow = new SunShadow(r, config.shadowSize);
    progress(0.34, 'surveying the coast');
    const pool = new Pool();
    const coastJob = buildCoast(pool);
    const deps = { noise2D: this.noise2D, noise3D: this.noise3D, shadow: this.shadow, sky: this.sky };
    const terrainJob = buildTerrain(pool, deps, (f) => progress(0.34 + f * 0.5, 'raising the cliffs'));
    [this.coast, this.terrain] = await Promise.all([coastJob, terrainJob]);
    pool.close();
    this.scene.add(this.terrain.group);
    this.terrain.group.updateMatrixWorld(true);
    for (const m of this.terrain.group.children) this.shadow.add(m);

    progress(0.86, 'building the village');
    const material = builtMaterial(deps);
    const mesher = new Mesher();
    const rand = rng(2024);
    buildLighthouse(mesher, rand);
    const village = buildVillage(mesher, rand);
    buildLagoon(mesher, this.terrain.geometries);
    const built = new THREE.Mesh(mesher.build(), material);
    this.scene.add(built);
    built.updateMatrixWorld(true);
    this.shadow.add(built);

    this.boats = buildBoats(material);
    this.boats.update(0);
    this.boats.meshes.forEach((m, i) => {
      this.scene.add(m);
      if (i < this.boats.meshes.length - 3) this.shadow.add(m);
    });

    progress(0.93, 'planting pines');
    const taken = (x, z) => village.blocked(x, z) || Math.hypot(x - LIGHTHOUSE.x, z - LIGHTHOUSE.z + 6) < 14;
    this.forest = buildForest(this.shadow, taken, this.terrain.geometries);
    for (const m of this.forest.meshes) {
      this.scene.add(m);
      m.updateMatrixWorld(true);
    }
    this.shadow.add(this.forest.caster);
    const plants = buildVegetation(this.shadow, taken, this.terrain.geometries);
    for (const m of plants.all) {
      this.scene.add(m);
      m.updateMatrixWorld(true);
    }
    for (const m of plants.casters) this.shadow.add(m);
    progress(0.96, 'waking the gulls');
    this.gulls = buildGulls();
    this.air = buildAir();
    this.scene.add(this.gulls.mesh, this.air.mesh, buildFalls(this.noise2D), buildSpray(this.noise2D));
    this.ocean = new OceanSurface({
      sim: this.sim, coast: this.coast, sky: this.sky, noise2D: this.noise2D, shadow: this.shadow, froth: this.froth,
    });
    this.scene.add(this.sky.mesh, this.ocean.mesh);
    progress(1, 'ready');
  }

  /** `free` is for flying by hand: an even sea, no staged wave, the harbour boat going round again. */
  update(t, camera, prevCamera, free = false) {
    // calm and clear in the turquoise shallows, a longer heavier swell out in the evening
    const r2 = seaClock(t);
    const sea = t > 59;
    const big = sea ? track([[24, 0.62], [26, 0.9], [30, 1.35], [40, 1.35], [45, 0.8]], r2) : track([[0, 0.74], [9, 0.62], [59, 0.62]], t);
    const mid = sea ? track([[24, 0.75], [30, 1.1], [40, 1.1], [45, 0.9]], r2) : track([[0, 0.85], [9, 0.75], [59, 0.75]], t);
    if (free) U.waveAmp.value.set(0.74, 0.85, 1);
    else U.waveAmp.value.set(big, mid, 1);

    const o = this.ocean;
    const rise = free ? 0 : smoothstep(30.5, 33.5, r2) * (1 - smoothstep(36.6, 38.8, r2));
    const meet = 35.75 + SEA_SHIFT;
    o.heroDir.value.set(0.969, -0.247);
    o.hero.value.set(-515 + 0.969 * 8.5 * (t - meet) - 2.0, 133 - 0.247 * 8.5 * (t - meet), 2.5 * rise, 5.5);

    // flying by hand, the two boats under way go round and round their stretches
    this.boats.update(t, free ? 52 + (t % 26) : t, free ? 63 + (t % 22) : t);
    o.wake.value.copy(this.boats.wake);
    this.gulls.update(t, free ? 63 + (t % 22) : t);
    this.air.update(t, prevCamera, free);
    this.forest.update(camera);

    this.sim.update(t);
    // pulling back, the light swings from evening to morning. At that speed a coarser step cannot be seen, and
    // redrawing the whole island's shadows every other frame costs the frame rate. (The film recording can afford it,
    // and nobody flying by hand moves 4 m in a frame.)
    const rushing = config.tier !== 'film' && camera.position.distanceTo(prevCamera.position) > 4;
    this.shadow.update(U.sunDir.value, rushing ? 0.024 : 0.0045);
    this.sky.update(camera);
    this.ocean.update(camera);
  }
}
