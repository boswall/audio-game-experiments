// Runs a SoundDesign against the live simulation: keeps beds at the right
// level, fires one-shots at state-driven rates, reacts to sim events, and
// applies "focus" (boost one district, duck + muffle the rest).

import { angleDiff, bearingToVec, type AudioEngine, type Vec2 } from '../engine/audio';
import { makeBed, playSound } from '../engine/samples';
import type { Bed, SoundName, SynthParams } from '../engine/synth';
import type { DistrictId, SimConfig } from '../sim/config';
import { averageHealth, isNight, people, seasonOf, type SimEvent, type VillageState } from '../sim/village';
import type { BedLayer, DistrictSoundDef, EventLayer, Reaction, SoundCtx, SoundDesign } from './types';

export interface FocusOptions {
  /** Gain multiplier on the focused district at full focus. */
  boost: number;
  /** Gain multiplier on everything else at full focus. */
  duck: number;
  /** Low-pass cutoff applied to everything else at full focus (Hz). */
  muffleHz: number;
}

export const DEFAULT_FOCUS: FocusOptions = { boost: 2.2, duck: 0.25, muffleHz: 900 };

/**
 * Exaggerated front/back cue: districts behind the lord's head are muffled
 * and quieter, scaling from none at 90° to full directly behind.
 */
export interface RearCue {
  muffleHz: number;
  gain: number;
}

export const DEFAULT_REAR_CUE: RearCue = { muffleHz: 1800, gain: 0.6 };

/**
 * How far away the districts feel. `scale` multiplies each district's distance;
 * `airHz` low-passes the whole district (air absorption); `reverbSend` sets the
 * reverb level, so the direct-to-reverb ratio falls as the district moves away.
 * Playtest 2026-12-20: at ~28 m the districts "sound right next to me".
 */
export interface DistanceCue {
  scale: number;
  airHz: number;
  reverbSend: number;
  /** Gain on the direct sound, to win back some of the level lost to distance. */
  makeup: number;
}

export const NEAR: DistanceCue = { scale: 1, airHz: 20000, reverbSend: 0.5, makeup: 1 };
export const FAR: DistanceCue = { scale: 2.5, airHz: 3500, reverbSend: 1.4, makeup: 1.6 };

interface BedRuntime {
  layer: BedLayer;
  bed: Bed;
}

export interface DistrictRuntime {
  def: DistrictSoundDef;
  center: Vec2;
  input: GainNode;
  rear: BiquadFilterNode;
  rearGain: GainNode;
  muffle: BiquadFilterNode;
  focusGain: GainNode;
  beds: BedRuntime[];
  /** End times of currently playing one-shots, for the voice limit. */
  voices: number[];
  ctx: SoundCtx | null;
}

export interface RecentSound {
  name: SoundName;
  pos: Vec2;
  at: number;
  district?: DistrictId;
}

const MAX_VOICES_PER_DISTRICT = 5;

/** Earcons at a district are ~28 m away; boost them like the aim tink. */
const CUE_DISTRICT_GAIN = 4;

export class Soundscape {
  readonly districts = new Map<DistrictId, DistrictRuntime>();
  /** Recently fired one-shots — drawn by the debug view. */
  readonly recent: RecentSound[] = [];
  private readonly ambient: GainNode;
  private readonly ambientMuffle: BiquadFilterNode;
  private readonly globalBeds: BedRuntime[] = [];
  private readonly last = new Map<AudioParam, number>();
  /** Set to enable the behind-the-head muffle cue (null = natural HRTF only). */
  rearCue: RearCue | null = null;

  constructor(
    private readonly e: AudioEngine,
    readonly design: SoundDesign,
    readonly distance: DistanceCue = NEAR,
  ) {
    const ctx = e.ctx;
    for (const def of design.districts) {
      const center = bearingToVec(def.bearing, def.distance * distance.scale);
      const input = new GainNode(ctx);
      const rear = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 20000, Q: 0.5 });
      const rearGain = new GainNode(ctx);
      const muffle = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 20000, Q: 0.5 });
      const focusGain = new GainNode(ctx);
      input.connect(rear).connect(rearGain).connect(muffle).connect(focusGain);
      const air = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: distance.airHz, Q: 0.5 });
      focusGain.connect(air).connect(new GainNode(ctx, { gain: distance.makeup })).connect(e.world);
      air.connect(new GainNode(ctx, { gain: distance.reverbSend })).connect(e.reverbIn);
      const beds = def.beds.map((layer) => {
        const off = layer.offset ?? { x: 0, y: 0 };
        const p = e.panner({ x: center.x + off.x, y: center.y + off.y }, input, { ref: 10 });
        return { layer, bed: makeBed(e, p, layer.sound) };
      });
      this.districts.set(def.id, { def, center, input, rear, rearGain, muffle, focusGain, beds, voices: [], ctx: null });
    }
    this.ambientMuffle = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 20000, Q: 0.5 });
    this.ambient = new GainNode(ctx);
    this.ambientMuffle.connect(this.ambient).connect(e.world);
    for (const layer of design.global.beds) {
      this.globalBeds.push({ layer, bed: makeBed(e, this.ambientMuffle, layer.sound) });
    }
  }

  // ------------------------------------------------------------ per frame

  ctxFor(s: VillageState, cfg: SimConfig, id?: DistrictId): SoundCtx {
    const base = {
      night: isNight(s, cfg),
      season: seasonOf(s, cfg),
      raining: s.raining,
      morale: s.morale,
      population: people(s),
    };
    if (!id) return { ...base, health: averageHealth(s), workers: 0, need: 0 };
    const d = s.districts[id];
    return { ...base, health: d.health, workers: d.workers, need: cfg.districts[id].need };
  }

  update(s: VillageState, cfg: SimConfig, dt: number): void {
    const yawDeg = (this.e.yaw * 180) / Math.PI;
    for (const d of this.districts.values()) {
      const behind = this.rearCue ? Math.max(0, (Math.abs(angleDiff(d.def.bearing, yawDeg)) - 90) / 90) : 0;
      const rc = this.rearCue ?? DEFAULT_REAR_CUE;
      this.smooth(d.rear.frequency, 20000 * Math.pow(rc.muffleHz / 20000, behind), 0.05);
      this.smooth(d.rearGain.gain, 1 - (1 - rc.gain) * behind, 0.05);
      const c = (d.ctx = this.ctxFor(s, cfg, d.def.id));
      this.updateBeds(d.beds, c);
      for (const ev of d.def.events) {
        if (this.roll(ev, c, dt)) this.playInDistrict(d, ev.sound, ev.params?.(c));
      }
    }
    const g = this.ctxFor(s, cfg);
    this.updateBeds(this.globalBeds, g);
    for (const ev of this.design.global.events) {
      if (this.roll(ev, g, dt)) {
        const pos = bearingToVec(Math.random() * 360, 8 + Math.random() * 12);
        this.playAt(ev.sound, pos, ev.params?.(g));
      }
    }
    const cutoff = this.e.now - 3;
    while (this.recent.length && this.recent[0]!.at < cutoff) this.recent.shift();
  }

  private updateBeds(beds: BedRuntime[], c: SoundCtx) {
    for (const b of beds) this.smooth(b.bed.level.gain, Math.max(0, Math.min(2, b.layer.gain(c))), 1.0);
  }

  private roll(ev: EventLayer, c: SoundCtx, dt: number): boolean {
    const rate = Math.max(0, ev.perMinute(c));
    return Math.random() < (rate * dt) / 60;
  }

  onSimEvent(ev: SimEvent, s: VillageState, cfg: SimConfig): void {
    const only = 'district' in ev ? ev.district : null;
    for (const d of this.districts.values()) {
      if (only && only !== d.def.id) continue;
      const reactions = d.def.on?.[ev.type]?.(this.ctxFor(s, cfg, d.def.id)) ?? [];
      for (const r of reactions) {
        const { sound, params } = normalise(r);
        this.playInDistrict(d, sound, params, true);
      }
    }
    if (only) return;
    const reactions = this.design.global.on?.[ev.type]?.(this.ctxFor(s, cfg)) ?? [];
    for (const r of reactions) {
      const { sound, params } = normalise(r);
      this.playAt(sound, this.design.global.reactionPos, params);
    }
  }

  // ------------------------------------------------------------ playback

  /** Play a one-shot at a world position. Returns its duration. */
  playAt(name: SoundName, pos: Vec2, params: SynthParams = {}, dest?: AudioNode, delay = 0, district?: DistrictId): number {
    const p = this.e.panner(pos, dest ?? this.e.world);
    if (!dest) p.connect(new GainNode(this.e.ctx, { gain: 0.3 })).connect(this.e.reverbIn);
    const t = this.e.now + 0.02 + delay;
    const dur = playSound(this.e, p, t, name, params);
    setTimeout(() => p.disconnect(), (delay + dur + 1) * 1000);
    setTimeout(() => this.recent.push({ name, pos, at: this.e.now, district }), delay * 1000);
    return dur;
  }

  /** Play relative to where the lord is facing (0 = ahead, 90 = right). */
  playRelative(name: SoundName, headBearing: number, dist: number, params: SynthParams = {}, delay = 0): number {
    const yawDeg = (this.e.yaw * 180) / Math.PI;
    return this.playAt(name, bearingToVec(yawDeg + headBearing, dist), params, undefined, delay);
  }

  /**
   * An earcon from a place: a district's centre, or (no district) just in front
   * of the lord. There are no non-positional sounds (playtest 2026-12-20).
   */
  playCue(name: SoundName, district: DistrictId | null, params: SynthParams = {}): void {
    const d = district ? this.districts.get(district) : undefined;
    // Keep cues as loud as they were at the near distance (inverse rolloff).
    if (d) this.playAt(name, d.center, { gain: CUE_DISTRICT_GAIN * this.distance.scale, ...params });
    else this.playRelative(name, 0, 2, params);
  }

  playInDistrict(d: DistrictRuntime, name: SoundName, params: SynthParams = {}, force = false): void {
    const now = this.e.now;
    d.voices = d.voices.filter((end) => end > now);
    if (!force && d.voices.length >= MAX_VOICES_PER_DISTRICT) return;
    const a = Math.random() * Math.PI * 2;
    const r = Math.sqrt(Math.random()) * d.def.spread;
    const pos = { x: d.center.x + Math.cos(a) * r, y: d.center.y + Math.sin(a) * r };
    const dur = this.playAt(name, pos, params, d.input, 0, d.def.id);
    d.voices.push(now + dur);
  }

  // ------------------------------------------------------------ focus

  /**
   * Continuous focus. `amount` (0..1, stick push) sets how hard everything is
   * ducked and muffled; `closeness` (0..1 per district, stick direction) blends
   * each district from ducked toward boosted.
   */
  setFocus(closeness: Partial<Record<DistrictId, number>>, amount: number, o: FocusOptions = DEFAULT_FOCUS): void {
    const F = Math.max(0, Math.min(1, amount));
    const base = 1 - (1 - o.duck) * F;
    const peak = 1 + (o.boost - 1) * F;
    for (const d of this.districts.values()) {
      const c = Math.max(0, Math.min(1, closeness[d.def.id] ?? 0));
      this.smooth(d.focusGain.gain, base + (peak - base) * c, 0.05);
      this.smooth(d.muffle.frequency, 20000 * Math.pow(o.muffleHz / 20000, F * (1 - c)), 0.05);
    }
    this.smooth(this.ambient.gain, base, 0.05);
    this.smooth(this.ambientMuffle.frequency, 20000 * Math.pow(o.muffleHz / 20000, F), 0.05);
  }

  /** setTargetAtTime, but only when the value actually changes. */
  private smooth(p: AudioParam, v: number, tau: number) {
    const prev = this.last.get(p);
    if (prev !== undefined && Math.abs(prev - v) < 0.005 * Math.max(1, Math.abs(v))) return;
    this.last.set(p, v);
    p.setTargetAtTime(v, this.e.now, tau);
  }
}

function normalise(r: Reaction): { sound: SoundName; params?: SynthParams } {
  return typeof r === 'string' ? { sound: r } : r;
}
