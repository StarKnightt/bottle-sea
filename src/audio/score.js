// What is heard and when: the film's soundtrack, laid out against the same clock and camera as the picture,
// and the same ears for free flight.
import * as THREE from 'three/webgpu';
import { Soundscape } from './soundscape.js';
import { cameraAt } from '../film/camera.js';
import { FILM_LENGTH, SEA_SHIFT, PULL_START, seaClock } from '../film/script.js';
import { ROCKS } from '../fx/spray.js';
import { PASSES } from '../fx/gulls.js';
import { fallsPath } from '../fx/falls.js';
import { FALLS, LAGOON, caveness } from '../world/places.js';
import { clamp, smoothstep, noise2, rng } from '../core/math.js';

const CHURCH = new THREE.Vector3(-204, 30, -96);
const HARBOUR = [-215, -45];
const WAVE = 35.75 + SEA_SHIFT;
// seconds after the film starts at which we pass out through the glass, and the clock starts to be heard
const GLASS = PULL_START + 2.6;

/** What surrounds a listener at `pos` moving at `speed` m/s. */
export function listen(pos, speed, t) {
  const falls = Math.hypot(pos.x - FALLS.x, pos.y - 12, pos.z - fallsPath().at(FALLS.lipY));
  const under = caveness(pos);
  const lagoon = (1 - smoothstep(30, 42, Math.hypot(pos.x - LAGOON.x, pos.z - LAGOON.z))) * smoothstep(55, 35, pos.y);
  const harbour = 1 - smoothstep(80, 150, Math.hypot(pos.x - HARBOUR[0], pos.z - HARBOUR[1]));
  const low = clamp(1 - (pos.y - 2) / 80);
  return {
    speed: clamp(speed / 42),
    gust: noise2(t * 0.85, 4.2),
    sea: (0.3 + 0.7 * low) * (1 - 0.72 * lagoon) * (1 - 0.55 * harbour) * (1 - 0.7 * under),
    falls: Math.pow(clamp(1 - (falls - 10) / 135), 2.1) * (1 - 0.8 * under),
    cave: Math.max(under, lagoon * 0.4),
    outside: 1,
    room: 0,
  };
}

const right = new THREE.Vector3(), to = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);

/** Loudness (by distance) and left-right position of a sound at (x, y, z) heard from a camera pose. */
export function hear(pose, x, y, z, reach) {
  right.subVectors(pose.look, pose.pos).cross(up).normalize();
  to.set(x, y, z).sub(pose.pos);
  const d = to.length();
  return { near: Math.pow(clamp(1 - d / reach), 2), pan: d > 0.1 ? right.dot(to) / d : 0 };
}

function schedule(s) {
  const rand = rng(4711);
  const at = (t) => cameraAt(t);

  // the continuous bed, steered ten times a second
  for (let t = 0; t < FILM_LENGTH; t += 0.1) {
    const speed = at(t + 0.15).pos.distanceTo(at(Math.max(0, t - 0.15)).pos) / 0.3;
    const st = listen(at(t).pos, t < PULL_START ? speed : 0, t);
    const r = seaClock(t);
    st.outside = 1 - smoothstep(40.4, 43.9, r);
    st.room = smoothstep(42.2, 44.6, r);
    // the wave we fly through swallows everything for a moment
    const dunk = Math.exp(-(((t - WAVE) / 0.22) ** 2));
    st.sea = st.sea * (1 + dunk * 1.2);
    s.set(st, t);
  }

  // every wave that bursts on a rock, as loud as it is near
  for (const [x, z, , power, period, first] of ROCKS) {
    for (let t = first % period; t < PULL_START + 2; t += period) {
      const h = hear(at(t), x, 3, z, 150);
      s.crash(t + 0.12, h.near * power * 0.75, h.pan);
    }
  }
  // wash slapping the foot of the cliff as we run along it
  for (let t = 0.7; t < 22; t += 1.1 + rand() * 1.5) s.crash(t, 0.07 + rand() * 0.09, rand() * 1.6 - 0.8);

  // gulls: the ones that cross the lens cry as they come
  for (const [t, side] of PASSES) {
    if (t < PULL_START + 1.2 && rand() < 0.72) s.gull(Math.max(0.05, t - 0.35), 0.055 + rand() * 0.05, clamp(side / 6, -0.8, 0.8), 0.9 + rand() * 0.25);
  }
  // and more calling further off
  for (let t = 0.2; t < PULL_START - 1; t += 0.9 + rand() * 2.1) {
    if (t > 22.5 && t < 28.5) continue;
    s.gull(t, 0.012 + rand() * 0.022, rand() * 1.8 - 0.9, 0.82 + rand() * 0.45);
  }

  // things rushing past: [time, loudness, pan, length, brightness]
  for (const [t, loud, pan, len, bright] of [
    [1.7, 0.16, 0.7, 0.8, 1100], [3.9, 0.22, -0.6, 0.9, 1500], [6.7, 0.34, 0, 1.5, 900], [14.9, 0.14, 0.4, 1.1, 1300],
    [16.6, 0.3, 0.7, 1.4, 2600], [22.6, 0.3, 0, 1.6, 600], [28.5, 0.16, 0, 1.4, 900], [41.0, 0.24, -0.3, 1.2, 1200],
    [46.4, 0.22, 0.5, 0.9, 1600], [52.6, 0.18, 0.6, 1.0, 1100], [59.3, 0.16, -0.5, 0.9, 1000], [WAVE - 0.55, 0.55, 0, 1.3, 2400],
  ]) s.whoosh(t, loud, pan, len, bright);

  for (const [t, loud] of [[4.25, 0.12], [17.25, 0.16], [WAVE + 0.05, 0.24]]) s.spatter(t, loud);
  s.crash(WAVE - 0.1, 0.8, -0.2);
  s.crash(WAVE + 0.25, 0.4, 0.4);

  // under the rock
  for (let t = 23.3; t < 29.5; t += 0.22 + rand() * 0.55) s.drip(t, 0.03 + rand() * 0.06, rand() * 1.6 - 0.8);
  for (let t = 30.2; t < 37; t += 0.9 + rand() * 1.6) s.drip(t, 0.012 + rand() * 0.025, rand() * 1.6 - 0.8);
  for (const t of [23.9, 25.7, 27.2, 31.5, 34.4]) s.crash(t, 0.09, rand() - 0.5);

  // the village
  for (const t of [50.7, 52.5, 54.3]) {
    const h = hear(at(t), CHURCH.x, CHURCH.y, CHURCH.z, 260);
    s.bell(t, 0.012 + h.near * 0.06, h.pan * 0.7);
  }
  s.engine(56.3, 4.2, 0.2, -0.35);
  // gulls going up off the water, and the boat coming home through them
  for (const [t, loud, pan] of [[71.2, 0.07, -0.3], [71.45, 0.09, 0.4], [71.9, 0.06, -0.6], [72.3, 0.08, 0.2], [73.1, 0.04, 0.6]]) s.gull(t, loud, pan, 0.9 + rand() * 0.3);
  s.engine(71.1, 3.4, 0.24, 0.45);
  s.whoosh(72.6, 0.22, 0.55, 1.1, 800);

  // out through the glass, into the room
  s.ting(GLASS, 0.035);
  for (let t = GLASS + 1.2, i = 0; t < FILM_LENGTH - 0.2; t += 1, i++) {
    s.tick(t, i % 2 === 1, 0.09 + 0.15 * smoothstep(GLASS + 1, GLASS + 5, t));
  }

  s.master.gain.setValueAtTime(0, 0);
  s.master.gain.linearRampToValueAtTime(0.9, 0.35);
  s.master.gain.setValueAtTime(0.9, FILM_LENGTH - 0.7);
  s.master.gain.linearRampToValueAtTime(0, FILM_LENGTH);
}

let track = null;

/** The whole soundtrack as one buffer. The same call serves the page and the recorder. */
export function renderSoundtrack(sampleRate = 44100) {
  track ??= (async () => {
    const ctx = new OfflineAudioContext(2, Math.ceil(FILM_LENGTH * sampleRate), sampleRate);
    schedule(new Soundscape(ctx));
    const buf = await ctx.startRendering();
    let peak = 0;
    for (let c = 0; c < 2; c++) for (const v of buf.getChannelData(c)) peak = Math.max(peak, Math.abs(v));
    const k = 0.89 / Math.max(peak, 0.2);
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c);
      for (let i = 0; i < d.length; i++) d[i] *= k;
    }
    console.log(`[audio] soundtrack ${buf.duration.toFixed(1)} s, peak before level ${peak.toFixed(2)}`);
    return buf;
  })();
  return track;
}

/** 16-bit WAV bytes of an AudioBuffer, for the recorder. */
export function toWav(buf) {
  const n = buf.length, ch = buf.numberOfChannels;
  const out = new DataView(new ArrayBuffer(44 + n * ch * 2));
  const text = (o, s) => [...s].forEach((c, i) => out.setUint8(o + i, c.charCodeAt(0)));
  text(0, 'RIFF');
  out.setUint32(4, 36 + n * ch * 2, true);
  text(8, 'WAVEfmt ');
  out.setUint32(16, 16, true);
  out.setUint16(20, 1, true);
  out.setUint16(22, ch, true);
  out.setUint32(24, buf.sampleRate, true);
  out.setUint32(28, buf.sampleRate * ch * 2, true);
  out.setUint16(32, ch * 2, true);
  out.setUint16(34, 16, true);
  text(36, 'data');
  out.setUint32(40, n * ch * 2, true);
  const data = Array.from({ length: ch }, (_, c) => buf.getChannelData(c));
  let o = 44;
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < ch; c++, o += 2) out.setInt16(o, clamp(data[c][i], -1, 1) * 32767, true);
  }
  return new Uint8Array(out.buffer);
}

/** Free flight: call `update` every frame with the pose you are flying. */
export function liveEars(ctx, output) {
  const s = new Soundscape(ctx, output);
  const last = new THREE.Vector3();
  let primed = false, nextSet = 0, nextGull = 0, nextCrash = 0, nextDrip = 0, nextTick = 0, tock = false, speed = 0;
  return {
    sound: s,
    /** `out` is 0 in flight, 1 pulled back to the windowsill. */
    update(pose, dt, out) {
      const now = ctx.currentTime;
      if (primed && dt > 0) speed += (Math.min(60, pose.pos.distanceTo(last) / dt) - speed) * Math.min(1, dt * 4);
      last.copy(pose.pos);
      primed = true;
      const st = listen(pose.pos, out > 0.2 ? 0 : speed + 6, now);
      st.outside = 1 - smoothstep(0.15, 0.75, out);
      st.room = smoothstep(0.5, 0.9, out);
      if (now >= nextSet) {
        s.set(st, now, 0.2);
        nextSet = now + 0.08;
      }
      if (out < 0.4) {
        if (now >= nextGull) {
          if (st.cave < 0.5) s.gull(now + 0.05, 0.015 + Math.random() * 0.04, Math.random() * 1.8 - 0.9, 0.85 + Math.random() * 0.35);
          nextGull = now + 1.2 + Math.random() * 3.5;
        }
        if (now >= nextCrash) {
          let best = null;
          for (const [x, z, , power] of ROCKS) {
            const h = hear(pose, x, 3, z, 130);
            if (!best || h.near * power > best.loud) best = { loud: h.near * power, pan: h.pan };
          }
          s.crash(now + 0.05, 0.03 * st.sea + best.loud * 0.6, best.pan);
          nextCrash = now + 1.6 + Math.random() * 2.2;
        }
        if (st.cave > 0.6 && now >= nextDrip) {
          s.drip(now + 0.05, 0.03 + Math.random() * 0.05, Math.random() * 1.6 - 0.8);
          nextDrip = now + 0.25 + Math.random() * 0.6;
        }
      } else if (out > 0.7 && now >= nextTick) {
        s.tick(now + 0.05, tock, 0.12);
        tock = !tock;
        nextTick = now + 1;
      }
    },
  };
}
