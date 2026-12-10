// Follows every gull through the whole film, 240 times a second, and fails if one ever covers more of the
// frame than it is allowed to, or appears or vanishes while it can be seen. Needs no browser or GPU.
//   pnpm gulls            check
//   pnpm gulls --list     also print when each gull is in the picture
globalThis.self = globalThis;
const THREE = await import('three/webgpu');
const { cameraAt, placeCamera } = await import('../src/film/camera.js');
const { FILM_LENGTH } = await import('../src/film/script.js');
const { PASSES, WIDEST, buildGulls, widthInFrame } = await import('../src/fx/gulls.js');

const RATE = 240;
const NOTICED = 0.006; // 12 px of a 1920 wide frame
const gulls = buildGulls();
const at = gulls.mesh.geometry.getAttribute('aAt');
const camera = new THREE.PerspectiveCamera();
const p = new THREE.Vector3();
const birds = Array.from({ length: at.count }, () => ({ widest: 0, when: 0, metres: 0, shown: false, width: 0, spans: [] }));
const pops = [];

for (let k = 0; k <= FILM_LENGTH * RATE; k++) {
  const t = k / RATE;
  placeCamera(camera, cameraAt(t));
  gulls.update(t);
  const view = { matrix: camera.matrixWorldInverse, fy: 1 / Math.tan((camera.fov * Math.PI) / 360) };
  birds.forEach((b, i) => {
    p.set(at.getX(i), at.getY(i), at.getZ(i));
    const shown = p.y > -400;
    const width = shown ? widthInFrame(p, view) : 0;
    if (k && shown !== b.shown && Math.max(width, b.width) > NOTICED) pops.push({ i, t, width: Math.max(width, b.width) });
    if (width > b.widest) Object.assign(b, { widest: width, when: t, metres: p.distanceTo(camera.position) });
    if (width > NOTICED) {
      const span = b.spans.at(-1);
      if (span && t - span[1] < 0.1) {
        span[1] = t;
        if (width > span[2]) { span[2] = width; span[3] = t; }
      } else b.spans.push([t, t, width, t]);
    }
    b.shown = shown;
    b.width = width;
  });
}

const name = (i) => (i < PASSES.length ? `pass at ${PASSES[i][0].toFixed(2)} s` : `bird ${i}`);
const pct = (w) => `${(w * 100).toFixed(1)}%`;
const order = birds.map((b, i) => ({ ...b, i })).sort((a, b) => b.widest - a.widest);
console.log(`${birds.length} gulls, ${order.filter((b) => b.spans.length).length} of them seen in the film`);
console.log('widest five:');
for (const b of order.slice(0, 5)) console.log(`  ${name(b.i).padEnd(18)} ${pct(b.widest)} of the frame at ${b.when.toFixed(2)} s, ${b.metres.toFixed(0)} m away`);
if (process.argv.includes('--list')) {
  const spans = birds.flatMap((b, i) => b.spans.map(([from, to, w, peak]) => ({ i, from, to, w, peak })));
  console.log(JSON.stringify(spans.sort((a, b) => a.from - b.from).map((s) => [s.i, +s.from.toFixed(2), +s.to.toFixed(2), +(s.w * 100).toFixed(1), +s.peak.toFixed(2)])));
}
const over = order.filter((b) => b.widest > WIDEST);
for (const b of over) console.error(`TOO CLOSE: ${name(b.i)} covers ${pct(b.widest)} at ${b.when.toFixed(2)} s`);
for (const q of pops) console.error(`POPS: ${name(q.i)} appears or vanishes in view at ${q.t.toFixed(2)} s (${pct(q.width)})`);
console.log(over.length || pops.length ? 'FAILED' : `passed: no gull ever covers more than ${pct(WIDEST)} of the frame`);
process.exit(over.length || pops.length ? 1 : 0);
