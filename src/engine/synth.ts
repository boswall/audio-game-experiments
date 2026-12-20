// Procedural placeholder sounds. Most are now overridden by recordings in
// samples.ts (same name); these remain as the fallback and for `?synth=1`.
// UI earcons, `tink` and `chop` are still synth only.
//
// OneShot: schedule a sound into `out` starting at time `t`; return its length (s).
// Bed:     a continuous loop whose `level` gain the soundscape automates.

import type { AudioEngine } from './audio';

export interface SynthParams {
  /** Linear volume multiplier, default 1. */
  gain?: number;
  /** 0 = miserable, 1 = happy. Sounds that care use it to change character. */
  mood?: number;
  /** Repeat count for sounds that take one. */
  count?: number;
}
export type OneShot = (e: AudioEngine, out: AudioNode, t: number, p: SynthParams) => number;

export interface Bed {
  level: GainNode;
  stop(): void;
}
export type BedFactory = (e: AudioEngine, out: AudioNode) => Bed;

// ---------------------------------------------------------------- helpers

const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const rint = (a: number, b: number) => Math.floor(rnd(a, b + 1));

const gain = (ctx: BaseAudioContext, v = 0) => new GainNode(ctx, { gain: v });
const filter = (ctx: BaseAudioContext, type: BiquadFilterType, frequency: number, Q = 1) =>
  new BiquadFilterNode(ctx, { type, frequency, Q });

function osc(ctx: BaseAudioContext, type: OscillatorType, frequency: number, t: number, dur: number) {
  const o = new OscillatorNode(ctx, { type, frequency });
  o.start(t);
  o.stop(t + dur + 0.05);
  return o;
}

function noise(e: AudioEngine, t: number, dur: number) {
  const s = new AudioBufferSourceNode(e.ctx, { buffer: e.noise, loop: true });
  s.start(t, Math.random() * 3);
  s.stop(t + dur + 0.05);
  return s;
}

/** Percussive envelope: instant attack, exponential decay. */
function perc(p: AudioParam, t: number, peak: number, decay: number) {
  p.setValueAtTime(0.0001, t);
  p.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + 0.005);
  p.exponentialRampToValueAtTime(0.0001, t + decay);
}

/** Linear attack / hold / release envelope. */
function swell(p: AudioParam, t: number, peak: number, attack: number, hold: number, release: number) {
  p.setValueAtTime(0, t);
  p.linearRampToValueAtTime(peak, t + attack);
  p.setValueAtTime(peak, t + attack + Math.max(0, hold));
  p.linearRampToValueAtTime(0, t + attack + Math.max(0, hold) + release);
}

// ---------------------------------------------------------------- farm

const cow: OneShot = (e, out, t, p) => {
  const ctx = e.ctx;
  const mood = p.mood ?? 1;
  const v = p.gain ?? 1;
  const dur = rnd(1.0, 1.6) + (1 - mood) * 0.8;
  const f0 = rnd(95, 135) * (0.8 + 0.2 * mood);
  const o = osc(ctx, 'sawtooth', f0, t, dur);
  o.frequency.setValueAtTime(f0 * 0.92, t);
  o.frequency.linearRampToValueAtTime(f0 * (1 + 0.15 * mood), t + dur * 0.3);
  o.frequency.linearRampToValueAtTime(f0 * 0.8, t + dur);
  const vib = osc(ctx, 'sine', 5.5, t, dur);
  vib.connect(gain(ctx, f0 * 0.015)).connect(o.frequency);
  const lp = filter(ctx, 'lowpass', 250, 5);
  lp.frequency.setValueAtTime(220, t);
  lp.frequency.linearRampToValueAtTime(700 + 300 * mood, t + dur * 0.35);
  lp.frequency.linearRampToValueAtTime(260, t + dur);
  const g = gain(ctx);
  swell(g.gain, t, 0.7 * v, 0.15, dur - 0.45, 0.3);
  o.connect(lp).connect(g).connect(out);
  return dur;
};

const hen: OneShot = (e, out, t, p) => {
  const ctx = e.ctx;
  const n = rint(3, 6);
  const bp = filter(ctx, 'bandpass', 1400, 2);
  bp.connect(gain(ctx, 0.6 * (p.gain ?? 1))).connect(out);
  let tt = t;
  for (let i = 0; i < n; i++) {
    const f = rnd(650, 950);
    const d = rnd(0.05, 0.09);
    const o = osc(ctx, 'sawtooth', f, tt, d);
    o.frequency.exponentialRampToValueAtTime(f * 0.7, tt + d);
    const eg = gain(ctx);
    perc(eg.gain, tt, 1, d);
    o.connect(eg).connect(bp);
    tt += d + rnd(0.08, 0.2) * (i === n - 2 ? 2.5 : 1);
  }
  return tt - t;
};

const rooster: OneShot = (e, out, t, p) => {
  const ctx = e.ctx;
  const o = osc(ctx, 'sawtooth', 520, t, 1.4);
  let tt = t;
  for (const [f, d] of [
    [520, 0.12],
    [780, 0.14],
    [700, 0.16],
    [600, 0.7],
  ] as const) {
    o.frequency.linearRampToValueAtTime(f, tt + 0.03);
    tt += d;
  }
  o.frequency.linearRampToValueAtTime(450, tt);
  const g = gain(ctx);
  swell(g.gain, t, 0.6 * (p.gain ?? 1), 0.03, tt - t - 0.25, 0.22);
  o.connect(filter(ctx, 'bandpass', 1500, 1.5)).connect(g).connect(out);
  return tt - t;
};

const crow: OneShot = (e, out, t, p) => {
  const ctx = e.ctx;
  const n = rint(2, 4);
  const bp = filter(ctx, 'bandpass', 1100, 3);
  bp.connect(gain(ctx, 0.9 * (p.gain ?? 1))).connect(out);
  let tt = t;
  for (let i = 0; i < n; i++) {
    const d = rnd(0.22, 0.32);
    const f = rnd(380, 460);
    const o = osc(ctx, 'sawtooth', f, tt, d);
    o.frequency.linearRampToValueAtTime(f * 0.75, tt + d);
    const ng = gain(ctx, 0.3);
    noise(e, tt, d).connect(ng);
    const eg = gain(ctx);
    swell(eg.gain, tt, 1, 0.02, d * 0.5, d * 0.45);
    o.connect(eg);
    ng.connect(eg);
    eg.connect(bp);
    tt += d + rnd(0.25, 0.45);
  }
  return tt - t;
};

const flies: OneShot = (e, out, t, p) => {
  const ctx = e.ctx;
  const dur = rnd(2, 4);
  const f = rnd(190, 230);
  const o1 = osc(ctx, 'sawtooth', f, t, dur);
  const o2 = osc(ctx, 'sawtooth', f * 1.03, t, dur);
  const lg = gain(ctx, f * 0.08);
  osc(ctx, 'sine', rnd(3, 7), t, dur).connect(lg);
  lg.connect(o1.frequency);
  lg.connect(o2.frequency);
  const bp = filter(ctx, 'bandpass', 600, 0.8);
  const g = gain(ctx);
  swell(g.gain, t, 0.5 * (p.gain ?? 1), dur * 0.4, dur * 0.2, dur * 0.4);
  o1.connect(bp);
  o2.connect(bp);
  bp.connect(g).connect(out);
  return dur;
};

/** Creaking gate / timber / water-wheel. */
const creak: OneShot = (e, out, t, p) => {
  const ctx = e.ctx;
  const dur = rnd(0.6, 1.4);
  const o = osc(ctx, 'sawtooth', rnd(10, 18), t, dur);
  o.frequency.linearRampToValueAtTime(rnd(25, 40), t + dur);
  const g = gain(ctx);
  swell(g.gain, t, 3 * (p.gain ?? 1), 0.1, dur - 0.3, 0.2);
  o.connect(filter(ctx, 'bandpass', rnd(700, 1100), 12)).connect(g).connect(out);
  return dur;
};

// ---------------------------------------------------------------- forest

const songbird: OneShot = (e, out, t, p) => {
  const ctx = e.ctx;
  const n = rint(4, 10);
  const base = rnd(2500, 4500);
  const up = Math.random() > 0.5;
  const g = gain(ctx, 0.3 * (p.gain ?? 1));
  g.connect(out);
  let tt = t;
  for (let i = 0; i < n; i++) {
    const d = rnd(0.04, 0.11);
    const f = base * rnd(0.85, 1.2);
    const o = osc(ctx, 'sine', f, tt, d);
    o.frequency.exponentialRampToValueAtTime(f * (up ? 1.4 : 0.7), tt + d);
    const eg = gain(ctx);
    swell(eg.gain, tt, 1, 0.01, d * 0.5, d * 0.4);
    o.connect(eg).connect(g);
    tt += d + rnd(0.03, 0.12);
  }
  return tt - t;
};

const chop: OneShot = (e, out, t, p) => {
  const ctx = e.ctx;
  const v = p.gain ?? 1;
  const th = osc(ctx, 'sine', 150, t, 0.2);
  th.frequency.exponentialRampToValueAtTime(60, t + 0.1);
  const tg = gain(ctx);
  perc(tg.gain, t, 0.9 * v, 0.18);
  th.connect(tg).connect(out);
  const ng = gain(ctx);
  perc(ng.gain, t, 0.8 * v, 0.07);
  noise(e, t, 0.1).connect(filter(ctx, 'bandpass', 1800, 1.2)).connect(ng).connect(out);
  const wg = gain(ctx);
  perc(wg.gain, t, 0.3 * v, 0.25);
  osc(ctx, 'triangle', rnd(280, 360), t, 0.3).connect(wg).connect(out);
  return 0.3;
};

const chopping: OneShot = (e, out, t, p) => {
  const n = rint(3, 6);
  const gap = rnd(0.8, 1.1);
  for (let i = 0; i < n; i++) chop(e, out, t + i * gap + rnd(-0.05, 0.05), p);
  return n * gap;
};

const treefall: OneShot = (e, out, t, p) => {
  const ctx = e.ctx;
  const v = p.gain ?? 1;
  creak(e, out, t, { gain: 1.2 * v });
  creak(e, out, t + 0.7, { gain: 1.4 * v });
  const tc = t + 1.6;
  const lp = filter(ctx, 'lowpass', 2000, 0.7);
  lp.frequency.setValueAtTime(2000, tc);
  lp.frequency.exponentialRampToValueAtTime(200, tc + 2);
  const ng = gain(ctx);
  perc(ng.gain, tc, 0.9 * v, 2.2);
  noise(e, tc, 2.5).connect(lp).connect(ng).connect(out);
  const th = osc(ctx, 'sine', 60, tc, 0.6);
  th.frequency.exponentialRampToValueAtTime(30, tc + 0.5);
  const tg = gain(ctx);
  perc(tg.gain, tc + 0.05, 1 * v, 0.6);
  th.connect(tg).connect(out);
  return 4.2;
};

const owl: OneShot = (e, out, t, p) => {
  const ctx = e.ctx;
  const f = rnd(340, 400);
  const g = gain(ctx, 0.6 * (p.gain ?? 1));
  g.connect(out);
  for (const [o0, d] of [
    [0, 0.25],
    [0.45, 0.15],
    [0.7, 0.5],
  ] as const) {
    const tt = t + o0;
    const o = osc(ctx, 'sine', f, tt, d);
    o.frequency.linearRampToValueAtTime(f * 0.92, tt + d);
    const eg = gain(ctx);
    swell(eg.gain, tt, 1, d * 0.3, d * 0.3, d * 0.4);
    o.connect(eg).connect(g);
  }
  return 1.3;
};

const wolf: OneShot = (e, out, t, p) => {
  const ctx = e.ctx;
  const dur = rnd(2.5, 3.5);
  const f = rnd(330, 400);
  const o = osc(ctx, 'triangle', f, t, dur);
  o.frequency.setValueAtTime(f, t);
  o.frequency.linearRampToValueAtTime(f * 1.9, t + 0.8);
  o.frequency.linearRampToValueAtTime(f * 1.6, t + dur * 0.8);
  o.frequency.linearRampToValueAtTime(f * 1.2, t + dur);
  const vg = gain(ctx, 0);
  vg.gain.setValueAtTime(0, t);
  vg.gain.linearRampToValueAtTime(f * 0.03, t + dur);
  osc(ctx, 'sine', 5, t, dur).connect(vg).connect(o.frequency);
  const g = gain(ctx);
  swell(g.gain, t, 0.5 * (p.gain ?? 1), 0.6, dur - 1.4, 0.8);
  o.connect(filter(ctx, 'lowpass', 1800, 0.7)).connect(g).connect(out);
  return dur;
};

// ---------------------------------------------------------------- market

const coins: OneShot = (e, out, t, p) => {
  const ctx = e.ctx;
  const v = p.gain ?? 1;
  const n = rint(2, 5);
  let tt = t;
  for (let i = 0; i < n; i++) {
    const f = rnd(2200, 3200);
    for (const [r, a, d] of [
      [1, 1, 0.18],
      [2.76, 0.5, 0.1],
      [5.4, 0.25, 0.06],
    ] as const) {
      const g = gain(ctx);
      perc(g.gain, tt, 0.3 * v * a, d);
      osc(ctx, 'sine', f * r, tt, d).connect(g).connect(out);
    }
    tt += rnd(0.06, 0.15);
  }
  return tt - t + 0.2;
};

/** A vendor calling out — two or three vowel-ish syllables. */
const hawker: OneShot = (e, out, t, p) => {
  const ctx = e.ctx;
  const f = rnd(160, 230);
  const syll = rint(2, 3);
  const f1 = filter(ctx, 'bandpass', rnd(550, 800), 4);
  const f2 = filter(ctx, 'bandpass', rnd(1050, 1300), 5);
  const g = gain(ctx, 1.4 * (p.gain ?? 1));
  f1.connect(g);
  f2.connect(g);
  g.connect(out);
  let tt = t;
  for (let i = 0; i < syll; i++) {
    const last = i === syll - 1;
    const d = last ? rnd(0.5, 0.8) : rnd(0.15, 0.25);
    const o = osc(ctx, 'sawtooth', f, tt, d);
    o.frequency.setValueAtTime(f * (last ? 1.25 : 1), tt);
    o.frequency.linearRampToValueAtTime(f * (last ? 0.9 : 1.05), tt + d);
    const eg = gain(ctx);
    swell(eg.gain, tt, 1, 0.03, d * 0.6, d * 0.35);
    o.connect(eg);
    eg.connect(f1);
    eg.connect(f2);
    tt += d + 0.06;
  }
  return tt - t;
};

const dog: OneShot = (e, out, t, p) => {
  const ctx = e.ctx;
  const n = rint(1, 3);
  const bp = filter(ctx, 'bandpass', 900, 1.5);
  bp.connect(gain(ctx, 0.9 * (p.gain ?? 1))).connect(out);
  let tt = t;
  for (let i = 0; i < n; i++) {
    const d = rnd(0.1, 0.15);
    const o = osc(ctx, 'sawtooth', 280, tt, d);
    o.frequency.exponentialRampToValueAtTime(180, tt + d);
    const ng = gain(ctx, 0.3);
    noise(e, tt, d).connect(ng);
    const eg = gain(ctx);
    perc(eg.gain, tt, 1, d);
    o.connect(eg);
    ng.connect(eg);
    eg.connect(bp);
    tt += d + rnd(0.2, 0.35);
  }
  return tt - t;
};

/** A loose shutter banging in the wind. */
const bang: OneShot = (e, out, t, p) => {
  const ctx = e.ctx;
  const v = p.gain ?? 1;
  for (const [o0, a] of [
    [0, 1],
    [0.12, 0.35],
  ] as const) {
    const tt = t + o0;
    const ng = gain(ctx);
    perc(ng.gain, tt, 0.7 * v * a, 0.15);
    noise(e, tt, 0.2).connect(filter(ctx, 'lowpass', 1500)).connect(ng).connect(out);
    const th = osc(ctx, 'sine', 100, tt, 0.2);
    th.frequency.exponentialRampToValueAtTime(50, tt + 0.15);
    const tg = gain(ctx);
    perc(tg.gain, tt, 0.6 * v * a, 0.2);
    th.connect(tg).connect(out);
  }
  return 0.4;
};

// ---------------------------------------------------------------- mill & smithy

const anvil: OneShot = (e, out, t, p) => {
  const ctx = e.ctx;
  const v = p.gain ?? 1;
  const f = rnd(600, 700);
  for (const [r, a, d] of [
    [1, 1, 0.9],
    [2.42, 0.6, 0.6],
    [3.9, 0.4, 0.4],
    [5.3, 0.25, 0.25],
  ] as const) {
    const g = gain(ctx);
    perc(g.gain, t, 0.3 * v * a, d);
    osc(ctx, 'sine', f * r, t, d).connect(g).connect(out);
  }
  const ng = gain(ctx);
  perc(ng.gain, t, 0.4 * v, 0.02);
  noise(e, t, 0.03).connect(filter(ctx, 'highpass', 3000)).connect(ng).connect(out);
  return 1;
};

const smithing: OneShot = (e, out, t, p) => {
  const n = rint(3, 6);
  for (let i = 0; i < n; i++) anvil(e, out, t + i * 0.45, { ...p, gain: (p.gain ?? 1) * (i === n - 1 ? 1.3 : 1) });
  return n * 0.45 + 0.8;
};

const drip: OneShot = (e, out, t, p) => {
  const ctx = e.ctx;
  const f = rnd(900, 1400);
  const o = osc(ctx, 'sine', f, t, 0.08);
  o.frequency.exponentialRampToValueAtTime(f * 1.8, t + 0.04);
  const g = gain(ctx);
  perc(g.gain, t, 0.35 * (p.gain ?? 1), 0.08);
  o.connect(g).connect(out);
  return 0.1;
};

const drips: OneShot = (e, out, t, p) => {
  const n = rint(3, 6);
  let tt = t;
  for (let i = 0; i < n; i++) {
    drip(e, out, tt, p);
    tt += rnd(0.3, 1.2);
  }
  return tt - t;
};

// ---------------------------------------------------------------- village & people

const footstep: OneShot = (e, out, t, p) => {
  const ctx = e.ctx;
  const v = p.gain ?? 1;
  const ng = gain(ctx);
  perc(ng.gain, t, 0.6 * v, 0.07);
  noise(e, t, 0.1).connect(filter(ctx, 'lowpass', rnd(400, 600))).connect(ng).connect(out);
  const th = osc(ctx, 'sine', 90, t, 0.1);
  th.frequency.exponentialRampToValueAtTime(50, t + 0.08);
  const tg = gain(ctx);
  perc(tg.gain, t, 0.4 * v, 0.08);
  th.connect(tg).connect(out);
  return 0.1;
};

const cough: OneShot = (e, out, t, p) => {
  const ctx = e.ctx;
  const v = p.gain ?? 1;
  for (const o0 of [0, 0.28]) {
    const tt = t + o0;
    const ng = gain(ctx);
    swell(ng.gain, tt, 0.8 * v, 0.01, 0.05, 0.1);
    noise(e, tt, 0.2).connect(filter(ctx, 'bandpass', 450, 1)).connect(ng).connect(out);
  }
  return 0.5;
};

// ---------------------------------------------------------------- UI earcons (non-diegetic)

const uiOk: OneShot = (e, out, t, p) => {
  [660, 990].forEach((f, i) => {
    const g = gain(e.ctx);
    perc(g.gain, t + i * 0.08, 0.3 * (p.gain ?? 1), 0.15);
    osc(e.ctx, 'sine', f, t + i * 0.08, 0.15).connect(g).connect(out);
  });
  return 0.25;
};

const uiError: OneShot = (e, out, t, p) => {
  const g = gain(e.ctx);
  perc(g.gain, t, 0.3 * (p.gain ?? 1), 0.25);
  osc(e.ctx, 'square', 140, t, 0.25).connect(filter(e.ctx, 'lowpass', 800)).connect(g).connect(out);
  return 0.25;
};

/** Small bright metallic "tink": a selection marker placed in the world. */
const tink: OneShot = (e, out, t, p) => {
  const v = p.gain ?? 1;
  for (const [f, a, d] of [
    [2400, 1, 0.3],
    [6300, 0.35, 0.12],
  ] as const) {
    const g = gain(e.ctx);
    perc(g.gain, t, 0.5 * v * a, d);
    osc(e.ctx, 'sine', f, t, d).connect(g).connect(out);
  }
  return 0.3;
};

const uiTick: OneShot = (e, out, t, p) => {
  const g = gain(e.ctx);
  perc(g.gain, t, 0.25 * (p.gain ?? 1), 0.04);
  osc(e.ctx, 'sine', 1500, t, 0.04).connect(g).connect(out);
  return 0.05;
};

const uiNote: OneShot = (e, out, t, p) => {
  [880, 1100, 1320].forEach((f, i) => {
    const g = gain(e.ctx);
    perc(g.gain, t + i * 0.07, 0.25 * (p.gain ?? 1), 0.1);
    osc(e.ctx, 'sine', f, t + i * 0.07, 0.1).connect(g).connect(out);
  });
  return 0.3;
};

// ---------------------------------------------------------------- beds

function loopNoise(e: AudioEngine) {
  const s = new AudioBufferSourceNode(e.ctx, { buffer: e.noise, loop: true });
  s.start(e.ctx.currentTime, Math.random() * 3);
  return s;
}

function lfo(ctx: BaseAudioContext, frequency: number, depth: number, target: AudioParam, type: OscillatorType = 'sine') {
  const o = new OscillatorNode(ctx, { type, frequency });
  o.connect(gain(ctx, depth)).connect(target);
  o.start();
  return o;
}

function bed(level: GainNode, nodes: AudioScheduledSourceNode[]): Bed {
  return { level, stop: () => nodes.forEach((n) => n.stop()) };
}

const wind: BedFactory = (e, out) => {
  const ctx = e.ctx;
  const level = gain(ctx);
  const src = loopNoise(e);
  const bp = filter(ctx, 'bandpass', 450, 0.9);
  const amp = gain(ctx, 0.6);
  const l1 = lfo(ctx, rnd(0.06, 0.1), 250, bp.frequency);
  const l2 = lfo(ctx, rnd(0.1, 0.16), 0.35, amp.gain);
  src.connect(bp).connect(amp).connect(level).connect(out);
  return bed(level, [src, l1, l2]);
};

/** Crowd murmur: band-passed noise with syllable-rate amplitude wobble. */
const murmur: BedFactory = (e, out) => {
  const ctx = e.ctx;
  const level = gain(ctx);
  const nodes: AudioScheduledSourceNode[] = [];
  for (const [f, r] of [
    [350, 3.1],
    [700, 4.3],
    [1300, 5.7],
  ] as const) {
    const s = loopNoise(e);
    const amp = gain(ctx, 0.4);
    nodes.push(s, lfo(ctx, r, 0.3, amp.gain), lfo(ctx, r * 0.37, 0.2, amp.gain));
    s.connect(filter(ctx, 'bandpass', f, 2.5)).connect(amp).connect(level);
  }
  level.connect(out);
  return bed(level, nodes);
};

const water: BedFactory = (e, out) => {
  const ctx = e.ctx;
  const level = gain(ctx);
  const s = loopNoise(e);
  const amp = gain(ctx, 0.7);
  const l = lfo(ctx, 0.25, 0.2, amp.gain);
  s.connect(filter(ctx, 'lowpass', 700)).connect(amp);
  const s2 = loopNoise(e);
  s2.connect(filter(ctx, 'bandpass', 2500, 0.5)).connect(gain(ctx, 0.15)).connect(amp);
  amp.connect(level).connect(out);
  return bed(level, [s, s2, l]);
};

const crickets: BedFactory = (e, out) => {
  const ctx = e.ctx;
  const level = gain(ctx);
  const carrier = new OscillatorNode(ctx, { frequency: 4300 });
  carrier.start();
  const a1 = gain(ctx, 0.5);
  const a2 = gain(ctx, 0.5);
  const m1 = lfo(ctx, 28, 0.5, a1.gain, 'square');
  const m2 = lfo(ctx, 1.3, 0.5, a2.gain, 'square');
  carrier.connect(a1).connect(a2).connect(gain(ctx, 0.15)).connect(level).connect(out);
  return bed(level, [carrier, m1, m2]);
};

const rain: BedFactory = (e, out) => {
  const ctx = e.ctx;
  const level = gain(ctx);
  const s = loopNoise(e);
  s.connect(filter(ctx, 'highpass', 800)).connect(filter(ctx, 'lowpass', 7000)).connect(gain(ctx, 0.5)).connect(level);
  level.connect(out);
  return bed(level, [s]);
};

// ---------------------------------------------------------------- registry

export const SOUNDS = {
  cow,
  hen,
  rooster,
  crow,
  flies,
  creak,
  songbird,
  chop,
  chopping,
  treefall,
  owl,
  wolf,
  coins,
  hawker,
  dog,
  bang,
  anvil,
  smithing,
  drip,
  drips,
  footstep,
  cough,
  uiOk,
  uiError,
  uiTick,
  tink,
  uiNote,
} satisfies Record<string, OneShot>;
export type SoundName = keyof typeof SOUNDS;

export const BEDS = { wind, murmur, water, crickets, rain } satisfies Record<string, BedFactory>;
export type BedName = keyof typeof BEDS;
