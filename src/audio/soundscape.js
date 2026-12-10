// Every sound in the piece, synthesised: wind on the drone, surf, the waterfall, the cave's echo and drips,
// gulls, a church bell, and the quiet room with its clock. One instrument, played two ways: scheduled ahead
// for the film (rendered offline), or steered live in free flight.
import { rng } from '../core/math.js';

export class Soundscape {
  constructor(ctx, output = ctx.destination) {
    this.ctx = ctx;
    this.rand = rng(909);

    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -12;
    limiter.knee.value = 10;
    limiter.ratio.value = 6;
    limiter.attack.value = 0.004;
    limiter.release.value = 0.25;
    this.master = this.gain(0.9);
    // nothing below what a speaker can play, which would only eat the headroom
    const floor = ctx.createBiquadFilter();
    floor.type = 'highpass';
    floor.frequency.value = 45;
    this.master.connect(floor);
    floor.connect(limiter);
    limiter.connect(output);

    // everything outside the bottle's glass goes through `air`, which closes up as we leave
    this.air = ctx.createBiquadFilter();
    this.air.type = 'lowpass';
    this.air.frequency.value = 18000;
    this.outside = this.gain(1);
    this.air.connect(this.outside);
    this.outside.connect(this.master);

    const reverb = ctx.createConvolver();
    reverb.buffer = this.impulse(2.9, 2.4);
    this.echo = this.gain(0);
    this.echo.connect(reverb);
    const wet = this.gain(0.9);
    reverb.connect(wet);
    wet.connect(this.air);

    this.white = this.noise('white');
    this.pink = this.noise('pink');
    this.brown = this.noise('brown');

    // wind: a body, a whistle that rises with speed, and the thump of it on the microphone
    this.wind = this.layer(this.pink, [['bandpass', 420, 0.55]]);
    this.whistle = this.layer(this.pink, [['bandpass', 1500, 2.2]]);
    this.buffet = this.layer(this.brown, [['lowpass', 110, 0.7]]);
    // sea: the constant wash and the hiss of foam
    this.swell = this.layer(this.brown, [['lowpass', 520, 0.6]], true);
    this.hiss = this.layer(this.white, [['highpass', 2600, 0.5], ['lowpass', 7500, 0.5]], true);
    // waterfall: broad roar with a deep floor
    this.roar = this.layer(this.white, [['lowpass', 2900, 0.4], ['highpass', 160, 0.4]], true);
    this.thunder = this.layer(this.brown, [['lowpass', 190, 0.8]], true);
    // the room: nearly nothing
    this.room = this.layer(this.pink, [['lowpass', 260, 0.5]], false, this.master);
  }

  gain(v) {
    const g = this.ctx.createGain();
    g.gain.value = v;
    return g;
  }

  noise(kind) {
    const { sampleRate } = this.ctx;
    const buf = this.ctx.createBuffer(2, sampleRate * 7, sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c);
      let b0 = 0, b1 = 0, b2 = 0, last = 0;
      for (let i = 0; i < d.length; i++) {
        const w = this.rand() * 2 - 1;
        if (kind === 'white') d[i] = w * 0.5;
        else if (kind === 'pink') {
          b0 = 0.99765 * b0 + w * 0.099046;
          b1 = 0.963 * b1 + w * 0.2965164;
          b2 = 0.57 * b2 + w * 1.0526913;
          d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.16;
        } else {
          last = (last + 0.02 * w) / 1.02;
          d[i] = last * 3.2;
        }
      }
      // cross-fade the ends so the loop has no click
      const n = sampleRate >> 2;
      for (let i = 0; i < n; i++) {
        const f = i / n;
        d[i] = d[i] * f + d[d.length - n + i] * (1 - f);
      }
    }
    return buf;
  }

  impulse(seconds, decay) {
    const { sampleRate } = this.ctx;
    const buf = this.ctx.createBuffer(2, Math.floor(sampleRate * seconds), sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c);
      let low = 0;
      for (let i = 0; i < d.length; i++) {
        low += ((this.rand() * 2 - 1) - low) * 0.45;
        d[i] = low * Math.pow(1 - i / d.length, decay) * 0.55;
      }
    }
    return buf;
  }

  /** A looping noise source through some filters, silent until told otherwise. */
  layer(buffer, filters, echoes = false, to = this.air) {
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    src.loopStart = 0.25;
    src.loopEnd = buffer.duration;
    let node = src;
    const made = filters.map(([type, freq, q]) => {
      const f = this.ctx.createBiquadFilter();
      f.type = type;
      f.frequency.value = freq;
      f.Q.value = q;
      node.connect(f);
      node = f;
      return f;
    });
    const level = this.gain(0);
    node.connect(level);
    level.connect(to);
    if (echoes) level.connect(this.echo);
    src.start(0, this.rand() * 5);
    return { level: level.gain, filter: made[0].frequency };
  }

  /**
   * Move the continuous layers toward a state, starting at time `at`.
   * s = { speed 0..1, sea 0..1, falls 0..1, cave 0..1, outside 0..1, room 0..1, gust 0..1 }
   */
  set(s, at, glide = 0.12) {
    const to = (param, v) => param.setTargetAtTime(v, at, glide);
    const open = 1 - s.cave * 0.82;
    to(this.wind.level, (0.07 + s.speed * 0.3) * (0.75 + s.gust * 0.5) * open);
    to(this.wind.filter, 260 + s.speed * 520 + s.gust * 140);
    to(this.whistle.level, s.speed * s.speed * 0.11 * (0.5 + s.gust) * open);
    to(this.whistle.filter, 950 + s.speed * 1200 + s.gust * 300);
    to(this.buffet.level, s.speed * 0.2 * s.gust * open);
    to(this.swell.level, s.sea * (0.15 + 0.08 * s.gust));
    to(this.hiss.level, s.sea * s.sea * 0.05 * (0.6 + s.gust * 0.8));
    to(this.roar.level, s.falls * 0.5);
    to(this.thunder.level, s.falls * 0.42);
    to(this.echo.gain, s.cave * 0.95);
    to(this.air.frequency, 220 + 17800 * Math.pow(s.outside, 3));
    to(this.outside.gain, Math.pow(s.outside, 1.3));
    to(this.room.level, s.room * 0.022);
  }

  /** Route a one-shot to the mix with a pan position. */
  place(node, pan, to = this.air, echo = 1) {
    const p = this.ctx.createStereoPanner();
    p.pan.value = Math.max(-1, Math.min(1, pan));
    node.connect(p);
    p.connect(to);
    if (echo > 0 && to === this.air) {
      const e = this.gain(echo);
      p.connect(e);
      e.connect(this.echo);
    }
  }

  burst(at, duration, buffer, offset) {
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.start(at, offset ?? this.rand() * (buffer.duration - duration - 0.1), duration);
    return src;
  }

  filter(type, freq, q = 0.7) {
    const f = this.ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    return f;
  }

  /** A wave hitting rock: a thud, then spray raining back down. */
  crash(at, loud, pan) {
    if (loud < 0.012) return;
    for (const [buffer, type, from, to, attack, length, level] of [
      [this.brown, 'lowpass', 700, 120, 0.09, 1.5, 1.0],
      [this.white, 'lowpass', 7000, 700, 0.28, 2.6, 0.42],
    ]) {
      const f = this.filter(type, from);
      f.frequency.setValueAtTime(from, at);
      f.frequency.exponentialRampToValueAtTime(to, at + length);
      const g = this.gain(0);
      g.gain.setValueAtTime(0, at);
      g.gain.linearRampToValueAtTime(loud * level, at + attack);
      g.gain.setTargetAtTime(0, at + attack, length * 0.28);
      this.burst(at, length + 0.5, buffer).connect(f).connect(g);
      this.place(g, pan);
    }
  }

  /** A herring gull: a few falling "kyow"s. */
  gull(at, loud, pan, pitch = 1) {
    if (loud < 0.008) return;
    const ctx = this.ctx;
    const notes = 2 + Math.floor(this.rand() * 4);
    let t = at;
    for (let i = 0; i < notes; i++) {
      const long = i === 0 ? 0.34 : 0.17 + this.rand() * 0.1;
      const top = (1250 + this.rand() * 260) * pitch * (1 - i * 0.025);
      const o = ctx.createOscillator(), o2 = ctx.createOscillator();
      o.type = 'sawtooth';
      o2.type = 'triangle';
      for (const [osc, k] of [[o, 1], [o2, 2.01]]) {
        osc.frequency.setValueAtTime(top * 0.66 * k, t);
        osc.frequency.exponentialRampToValueAtTime(top * k, t + long * 0.22);
        osc.frequency.exponentialRampToValueAtTime(top * 0.6 * k, t + long);
      }
      const rasp = ctx.createOscillator(), depth = this.gain(48 * pitch);
      rasp.frequency.value = 38 + this.rand() * 24;
      rasp.connect(depth);
      depth.connect(o.frequency);
      const body = this.filter('bandpass', 2100 * pitch, 2.4);
      const g = this.gain(0);
      const peak = loud * (i === 0 ? 1 : 0.75 - i * 0.06);
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(peak, t + 0.035);
      g.gain.linearRampToValueAtTime(peak * 0.6, t + long * 0.7);
      g.gain.linearRampToValueAtTime(0, t + long);
      const half = this.gain(0.45);
      o.connect(body);
      o2.connect(half).connect(body);
      body.connect(g);
      this.place(g, pan);
      for (const n of [o, o2, rasp]) {
        n.start(t);
        n.stop(t + long + 0.02);
      }
      t += long + 0.05 + this.rand() * 0.09;
    }
  }

  /** Something passing close: air rushing, or a sheet of water over the lens. */
  whoosh(at, loud, pan, length = 0.9, bright = 1400) {
    const f = this.filter('bandpass', 300, 0.9);
    f.frequency.setValueAtTime(260, at);
    f.frequency.exponentialRampToValueAtTime(bright, at + length * 0.5);
    f.frequency.exponentialRampToValueAtTime(220, at + length);
    const g = this.gain(0);
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(loud, at + length * 0.5);
    g.gain.linearRampToValueAtTime(0, at + length);
    this.burst(at, length + 0.05, this.pink).connect(f).connect(g);
    this.place(g, pan, this.air, 0.5);
  }

  /** Drops spattering on the housing. */
  spatter(at, loud) {
    for (let i = 0; i < 46; i++) {
      const t = at + Math.pow(this.rand(), 2) * 0.7;
      const g = this.gain(0);
      g.gain.setValueAtTime(loud * (0.2 + this.rand() * 0.8), t);
      g.gain.exponentialRampToValueAtTime(0.0004, t + 0.02 + this.rand() * 0.03);
      const f = this.filter('bandpass', 1800 + this.rand() * 5000, 3);
      this.burst(t, 0.07, this.white).connect(f).connect(g);
      this.place(g, this.rand() * 1.6 - 0.8, this.air, 0.2);
    }
  }

  /** One drop falling into still water under a rock roof. */
  drip(at, loud, pan) {
    const o = this.ctx.createOscillator();
    const f = 700 + this.rand() * 900;
    o.frequency.setValueAtTime(f, at);
    o.frequency.exponentialRampToValueAtTime(f * 2.3, at + 0.055);
    const g = this.gain(0);
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(loud, at + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0003, at + 0.11);
    o.connect(g);
    this.place(g, pan, this.air, 2.6);
    o.start(at);
    o.stop(at + 0.14);
  }

  /** The village church, a little way off. */
  bell(at, loud, pan) {
    for (const [ratio, level, decay] of [[0.5, 0.5, 2.8], [1, 1, 2.1], [1.19, 0.55, 1.5], [1.5, 0.3, 1.1], [2.0, 0.45, 0.9], [2.66, 0.16, 0.55], [3.01, 0.1, 0.4]]) {
      const o = this.ctx.createOscillator();
      o.frequency.value = 494 * ratio * (1 + (this.rand() - 0.5) * 0.004);
      const g = this.gain(0);
      g.gain.setValueAtTime(0, at);
      g.gain.linearRampToValueAtTime(loud * level, at + 0.006);
      g.gain.setTargetAtTime(0, at + 0.006, decay * 0.45);
      o.connect(g);
      this.place(g, pan, this.air, 0.35);
      o.start(at);
      o.stop(at + decay * 2.4);
    }
  }

  /** A small boat's diesel, thudding past. */
  engine(at, length, loud, pan) {
    for (let t = 0; t < length; t += 0.095) {
      const swell = Math.sin((t / length) * Math.PI);
      const g = this.gain(0);
      g.gain.setValueAtTime(loud * swell * (0.8 + this.rand() * 0.4), at + t);
      g.gain.exponentialRampToValueAtTime(0.0003, at + t + 0.07);
      this.burst(at + t, 0.08, this.brown).connect(this.filter('lowpass', 210, 1.4)).connect(g);
      this.place(g, pan, this.air, 0);
    }
  }

  /** The glass of the bottle, as we pass out through it. */
  ting(at, loud) {
    for (const [f, level, decay] of [[1870, 1, 1.3], [4410, 0.4, 0.7], [6920, 0.16, 0.35]]) {
      const o = this.ctx.createOscillator();
      o.frequency.value = f;
      const g = this.gain(0);
      g.gain.setValueAtTime(0, at);
      g.gain.linearRampToValueAtTime(loud * level, at + 0.008);
      g.gain.setTargetAtTime(0, at + 0.01, decay * 0.4);
      o.connect(g);
      g.connect(this.master);
      o.start(at);
      o.stop(at + decay * 2.5);
    }
  }

  /** A wall clock: the tick, and the slightly lower tock. */
  tick(at, tock, loud) {
    const g = this.gain(0);
    g.gain.setValueAtTime(loud, at);
    g.gain.exponentialRampToValueAtTime(0.0003, at + 0.028);
    this.burst(at, 0.04, this.white).connect(this.filter('bandpass', tock ? 2150 : 2900, 7)).connect(g);
    this.place(g, 0.45, this.master, 0);
    // the wooden case answering
    const o = this.ctx.createOscillator();
    o.frequency.value = tock ? 410 : 520;
    const k = this.gain(0);
    k.gain.setValueAtTime(loud * 0.09, at);
    k.gain.exponentialRampToValueAtTime(0.0002, at + 0.09);
    o.connect(k);
    this.place(k, 0.45, this.master, 0);
    o.start(at);
    o.stop(at + 0.12);
  }
}
