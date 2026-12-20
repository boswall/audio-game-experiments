// Web Audio plumbing: context, buses, HRTF panners, listener orientation.
//
// World coordinates (used everywhere in the game): x = east, y = north, metres.
// The listener (the lord) always stands at the origin. Bearings are compass
// degrees: 0 = north, 90 = east. Yaw is radians, clockwise, 0 = facing north.
//
//   sound → PannerNode(HRTF) → bus → world → duck → master → compressor → out
//                                       ↘ reverb ↗
// `ui` bypasses `duck`; currently unused, since every sound is positional (playtest 2026-12-20).

export interface Vec2 {
  x: number;
  y: number;
}

export function bearingToVec(bearingDeg: number, dist: number): Vec2 {
  const r = (bearingDeg * Math.PI) / 180;
  return { x: Math.sin(r) * dist, y: Math.cos(r) * dist };
}

/** Signed difference a-b in degrees, in -180..180. */
export function angleDiff(a: number, b: number): number {
  return ((((a - b) % 360) + 540) % 360) - 180;
}

function makeNoise(ctx: BaseAudioContext, seconds: number): AudioBuffer {
  const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * seconds), ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return buf;
}

/** Cheap synthetic outdoor reverb: decaying stereo noise. */
function makeImpulse(ctx: BaseAudioContext, seconds: number, decay: number): AudioBuffer {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
  }
  return buf;
}

export class AudioEngine {
  readonly ctx: AudioContext;
  /** Entry point for all in-world sound. */
  readonly world: GainNode;
  /** Send for reverb. */
  readonly reverbIn: GainNode;
  /** Non-diegetic earcons (not ducked). */
  readonly ui: GainNode;
  /** 4s of white noise, shared by all noise-based synths. */
  readonly noise: AudioBuffer;
  private readonly duckNode: GainNode;
  private readonly master: GainNode;
  yaw = 0;

  constructor() {
    const ctx = (this.ctx = new AudioContext({ latencyHint: 'interactive' }));
    this.master = new GainNode(ctx, { gain: 0.9 });
    const comp = new DynamicsCompressorNode(ctx, { threshold: -14, ratio: 4, attack: 0.01, release: 0.25 });
    this.master.connect(comp).connect(ctx.destination);

    this.duckNode = new GainNode(ctx, { gain: 1 });
    this.duckNode.connect(this.master);
    this.world = new GainNode(ctx, { gain: 1 });
    this.world.connect(this.duckNode);
    this.ui = new GainNode(ctx, { gain: 0.5 });
    this.ui.connect(this.master);

    this.reverbIn = new GainNode(ctx, { gain: 1 });
    const conv = new ConvolverNode(ctx, { buffer: makeImpulse(ctx, 2.8, 3) });
    const wet = new GainNode(ctx, { gain: 0.3 });
    this.reverbIn.connect(conv).connect(wet).connect(this.duckNode);

    this.noise = makeNoise(ctx, 4);
    this.setYaw(0);
  }

  get now(): number {
    return this.ctx.currentTime;
  }

  /** Point the lord's head. 0 = north, clockwise radians. */
  setYaw(yaw: number): void {
    this.yaw = yaw;
    const l = this.ctx.listener;
    const fx = Math.sin(yaw);
    const fz = -Math.cos(yaw);
    if (l.forwardX) {
      const t = this.ctx.currentTime;
      l.forwardX.setTargetAtTime(fx, t, 0.02);
      l.forwardY.setTargetAtTime(0, t, 0.02);
      l.forwardZ.setTargetAtTime(fz, t, 0.02);
      l.upX.value = 0;
      l.upY.value = 1;
      l.upZ.value = 0;
    } else {
      l.setOrientation(fx, 0, fz, 0, 1, 0);
    }
  }

  /** A 3D-positioned input. Connect a sound to the returned node. */
  panner(pos: Vec2, dest: AudioNode, opts: { ref?: number; rolloff?: number } = {}): PannerNode {
    const p = new PannerNode(this.ctx, {
      panningModel: 'HRTF',
      distanceModel: 'inverse',
      refDistance: opts.ref ?? 6,
      rolloffFactor: opts.rolloff ?? 1,
      maxDistance: 10000,
      positionX: pos.x,
      positionY: 0,
      positionZ: -pos.y,
    });
    p.connect(dest);
    return p;
  }

  /** Silence everything (another game tab is active). */
  setMuted(muted: boolean): void {
    this.master.gain.setTargetAtTime(muted ? 0 : 0.9, this.ctx.currentTime, 0.05);
  }

  /** Lower the world (not UI) while the steward speaks. 1 = normal. */
  setDuck(level: number): void {
    this.duckNode.gain.setTargetAtTime(level, this.ctx.currentTime, 0.15);
  }
}
