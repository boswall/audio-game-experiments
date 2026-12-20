// Recorded sounds from public/sounds/ (all CC0, sources in public/sounds/CREDITS.md).
// A recording replaces the synth.ts sound of the same name; anything with no
// recording (UI earcons, `tink`, `chop`) or not loaded falls back to the synth.
// `?synth=1` (start-screen checkbox) skips loading, so you can A/B the two.
//
// Files are pre-processed: mono, trimmed, ~-14 dBFS RMS over the loud part
// (beds: -20 dBFS RMS, 24–30 s seamless loops). `gain` was set (2026-12-20) by
// rendering synth and recording offline and matching loudness, so design.ts
// levels still mean what they did. Chopping is capped lower: it is mostly gaps,
// so the measurement under-reads it.

import type { AudioEngine } from './audio';
import { BEDS, SOUNDS, type Bed, type BedName, type SoundName, type SynthParams } from './synth';

interface OneShotSpec {
  /** Number of variants: <name>-1.ogg … <name>-n.ogg. One is picked at random, never twice in a row. */
  n: number;
  gain?: number;
  /** Random playback-rate spread, ± (0.05 = ±5% pitch and speed). */
  vary?: number;
  /** Playback rate drop at mood 0 (miserable sounds lower and slower). */
  moodDrop?: number;
}
/** A sound made by repeating another recording (e.g. drips from single drops). */
interface SequenceSpec {
  of: SoundName;
  count: [number, number];
  gap: [number, number];
  gain?: number;
}
interface BedSpec {
  gain?: number;
}

const ONE_SHOTS: Partial<Record<SoundName, OneShotSpec>> = {
  cow: { n: 4, gain: 1.8, vary: 0.04, moodDrop: 0.15 },
  hen: { n: 3, gain: 0.25, vary: 0.05 },
  rooster: { n: 2, gain: 0.75 },
  crow: { n: 3, gain: 0.8, vary: 0.05 },
  flies: { n: 2, gain: 1.6 },
  creak: { n: 2, gain: 1, vary: 0.08 },
  songbird: { n: 4, gain: 1.2, vary: 0.04 },
  chopping: { n: 2, gain: 1.6 },
  treefall: { n: 2, gain: 0.9 },
  owl: { n: 2, gain: 2 },
  wolf: { n: 1, gain: 1.5, vary: 0.06 },
  coins: { n: 3, gain: 0.85, vary: 0.05 },
  hawker: { n: 1, gain: 1.2, vary: 0.08 },
  dog: { n: 4, gain: 0.45, vary: 0.04 },
  bang: { n: 2, gain: 1.3, vary: 0.05 },
  smithing: { n: 1, gain: 1 },
  anvil: { n: 3, gain: 0.55, vary: 0.03 },
  drip: { n: 2, gain: 0.45, vary: 0.15 },
  footstep: { n: 4, gain: 0.6, vary: 0.06 },
  cough: { n: 1, gain: 0.4, vary: 0.05 },
};

const SEQUENCES: Partial<Record<SoundName, SequenceSpec>> = {
  drips: { of: 'drip', count: [3, 6], gap: [0.35, 1.1], gain: 1.3 },
};

const BED_FILES: Partial<Record<BedName, BedSpec>> = {
  wind: { gain: 1.6 },
  murmur: { gain: 0.7 },
  water: { gain: 1.4 },
  crickets: { gain: 0.5 },
  rain: { gain: 2.4 },
};

const buffers = new Map<string, AudioBuffer[]>();
const lastPick = new Map<string, number>();

/** Fetch and decode every recording. Missing files are skipped (that sound stays synth). */
export async function loadSamples(ctx: BaseAudioContext): Promise<void> {
  const load = async (file: string) => {
    const res = await fetch(`${import.meta.env.BASE_URL}sounds/${file}`);
    if (!res.ok) throw new Error(`${file}: ${res.status}`);
    return ctx.decodeAudioData(await res.arrayBuffer());
  };
  const jobs: Promise<void>[] = [];
  for (const [name, spec] of Object.entries(ONE_SHOTS)) {
    const files = Array.from({ length: spec.n }, (_, i) => `${name}-${i + 1}.ogg`);
    jobs.push(Promise.all(files.map(load)).then((b) => void buffers.set(name, b)));
  }
  for (const name of Object.keys(BED_FILES)) {
    jobs.push(load(`${name}.ogg`).then((b) => void buffers.set(`bed:${name}`, [b])));
  }
  const results = await Promise.allSettled(jobs);
  for (const r of results) if (r.status === 'rejected') console.warn('sample not loaded, using synth:', r.reason);
}

function pick(key: string): AudioBuffer | undefined {
  const list = buffers.get(key);
  if (!list?.length) return undefined;
  let i = Math.floor(Math.random() * list.length);
  if (list.length > 1 && i === lastPick.get(key)) i = (i + 1) % list.length;
  lastPick.set(key, i);
  return list[i];
}

function playBuffer(e: AudioEngine, out: AudioNode, t: number, name: SoundName, p: SynthParams): number | null {
  const spec = ONE_SHOTS[name];
  const buf = spec && pick(name);
  if (!spec || !buf) return null;
  const vary = spec.vary ?? 0;
  const rate = (1 + (Math.random() * 2 - 1) * vary) * (1 - (spec.moodDrop ?? 0) * (1 - (p.mood ?? 1)));
  const src = new AudioBufferSourceNode(e.ctx, { buffer: buf, playbackRate: rate });
  src.connect(new GainNode(e.ctx, { gain: (spec.gain ?? 1) * (p.gain ?? 1) })).connect(out);
  src.start(t);
  return buf.duration / rate;
}

/** Play a one-shot: the recording if there is one, otherwise the synth. Returns its length (s). */
export function playSound(e: AudioEngine, out: AudioNode, t: number, name: SoundName, p: SynthParams = {}): number {
  const seq = SEQUENCES[name];
  if (seq && buffers.has(seq.of)) {
    const n = seq.count[0] + Math.floor(Math.random() * (seq.count[1] - seq.count[0] + 1));
    let tt = t;
    let end = t;
    for (let i = 0; i < n; i++) {
      const gain = (seq.gain ?? 1) * (p.gain ?? 1) * (0.7 + Math.random() * 0.3);
      end = tt + (playBuffer(e, out, tt, seq.of, { ...p, gain }) ?? 0);
      tt += seq.gap[0] + Math.random() * (seq.gap[1] - seq.gap[0]);
    }
    return end - t;
  }
  return playBuffer(e, out, t, name, p) ?? SOUNDS[name](e, out, t, p);
}

/** A continuous bed: the recorded loop if there is one, otherwise the synth. */
export function makeBed(e: AudioEngine, out: AudioNode, name: BedName): Bed {
  const buf = buffers.get(`bed:${name}`)?.[0];
  if (!buf) return BEDS[name](e, out);
  const level = new GainNode(e.ctx, { gain: 0 });
  const src = new AudioBufferSourceNode(e.ctx, { buffer: buf, loop: true });
  // Random start so two districts using the same bed (farm and forest wind) don't phase.
  src.start(e.now, Math.random() * buf.duration);
  src.connect(new GainNode(e.ctx, { gain: BED_FILES[name]?.gain ?? 1 })).connect(level).connect(out);
  return { level, stop: () => src.stop() };
}
