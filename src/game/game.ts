// Ties everything together: sim + soundscape + input + voice + debug + logging.
// Experiments get the Game object and drive it through its public members.

import { angleDiff, bearingToVec, type AudioEngine } from '../engine/audio';
import { DebugView } from '../engine/debug';
import { Input, type InputFrame } from '../engine/input';
import { Playtest } from '../engine/playtest';
import { BrowserVoice, PositionalVoice, type StewardVoice, type Voice } from '../engine/voice';
import type { Experiment } from '../experiments/types';
import { DEFAULT_CONFIG, DISTRICT_IDS, type DistrictId, type SimConfig } from '../sim/config';
import { applyAction, createVillage, step, type Action, type VillageState } from '../sim/village';
import { DEFAULT_DESIGN } from '../sound/design';
import type { StickScheme } from '../experiments/workers';
import { applyLayout, type Layout } from '../sound/layouts';
import { DEFAULT_FOCUS, DEFAULT_REAR_CUE, FAR, NEAR, Soundscape, type FocusOptions } from '../sound/soundscape';
import { DISTRICT_NAMES } from './reports';

const SIM_STEP = 0.1; // game seconds per fixed sim step
const FAST_FORWARD = 8;

// Worker management is per experiment (see experiments/workers.ts), so the
// common controls are only test aids, kept on the D-pad and the menu buttons.
export const COMMON_CONTROLS = [
  'D-pad ↑ hold (kbd F): fast-forward ×8',
  'D-pad ↓ (kbd M): mark this moment in the playtest log · kbd N: mark with a typed note',
  'Back (kbd V): blindfold on/off · Start (kbd P): pause',
];

export function saveKey(expId: string) {
  return `village:${expId}`;
}

export class Game {
  readonly cfg: SimConfig;
  state: VillageState;
  readonly soundscape: Soundscape;
  readonly input = new Input();
  readonly voice: Voice;
  readonly log: Playtest;
  private readonly debug: DebugView;

  /** Head direction, radians clockwise from north. Always 0: the player never turns (2026-12-20). */
  headYaw = 0;
  /** amount = stick push (0..1); closeness = how much the stick points at each district (0..1). */
  focus: { amount: number; closeness: Partial<Record<DistrictId, number>> } = { amount: 0, closeness: {} };
  focusOptions: FocusOptions = { ...DEFAULT_FOCUS };
  /** District the left stick selects (two-stick scheme), for the debug view. */
  aim: DistrictId | null = null;
  paused = false;
  blindfold = false;
  timeScale = 1;
  lastInput: InputFrame | null = null;

  private acc = 0;
  private lastFrame = 0;
  private saveTimer = 0;
  private snapshotTimer = 0;
  private lastSpokeAt = -Infinity;

  constructor(
    readonly exp: Experiment,
    readonly audio: AudioEngine,
    canvas: HTMLCanvasElement,
    readonly opts: { state?: VillageState; seed?: number; layout: Layout; sticks: StickScheme; rearCue: boolean; far: boolean; shoulderSteward: boolean; stewardVoice: StewardVoice; browserVoice: string; smoke?: boolean },
  ) {
    this.cfg = { ...DEFAULT_CONFIG, ...exp.sim, ...(opts.seed !== undefined ? { seed: opts.seed } : {}) };
    this.state = opts.state ?? createVillage(this.cfg);
    this.soundscape = new Soundscape(audio, applyLayout(exp.design ?? DEFAULT_DESIGN, opts.layout), opts.far ? FAR : NEAR);
    if (opts.rearCue) this.soundscape.rearCue = { ...DEFAULT_REAR_CUE };
    this.voice = opts.shoulderSteward ? new PositionalVoice(audio, opts.stewardVoice) : new BrowserVoice(audio, opts.browserVoice);
    this.log = new Playtest(exp.id, opts.smoke ? 'smoke-' : '');
    this.debug = new DebugView(canvas);
  }

  start(): void {
    this.input.poll(); // prime, so the button that started the game isn't seen as a press
    this.exp.init?.(this);
    this.log.event('session', {
      experiment: this.exp.id,
      question: this.exp.question,
      layout: this.opts.layout.id,
      sticks: this.opts.sticks.id,
      rearCue: this.soundscape.rearCue,
      distance: this.soundscape.distance,
      steward: this.opts.shoulderSteward ? { at: 'south-west', ...this.opts.stewardVoice } : { browser: this.opts.browserVoice },
      cfg: this.cfg,
      state: this.state,
    });
    this.lastFrame = performance.now();
    requestAnimationFrame(this.frame);
  }

  private frame = (now: number) => {
    const dt = Math.min(0.1, (now - this.lastFrame) / 1000);
    this.lastFrame = now;
    const input = (this.lastInput = this.input.poll());

    this.handleCommon(input);
    if (!this.paused) {
      this.exp.update(this, input, dt);
      this.audio.setYaw(this.headYaw);
      this.soundscape.setFocus(this.focus.closeness, this.focus.amount, this.focusOptions);
      this.stepSim(dt * this.timeScale);
      this.soundscape.update(this.state, this.cfg, dt);
      this.periodic(dt);
    }
    this.debug.draw(this);
    requestAnimationFrame(this.frame);
  };

  private stepSim(dt: number) {
    this.acc += dt;
    while (this.acc >= SIM_STEP) {
      this.acc -= SIM_STEP;
      for (const ev of step(this.state, this.cfg, SIM_STEP)) {
        this.log.event('sim', { ev, day: +this.state.day.toFixed(3) });
        this.soundscape.onSimEvent(ev, this.state, this.cfg);
        this.exp.onSimEvent?.(this, ev);
      }
    }
  }

  private periodic(dt: number) {
    this.saveTimer += dt;
    this.snapshotTimer += dt;
    if (this.saveTimer > 5) {
      this.saveTimer = 0;
      sessionStorage.setItem(saveKey(this.exp.id), JSON.stringify(this.state));
    }
    if (this.snapshotTimer > 15) {
      this.snapshotTimer = 0;
      this.log.event('snapshot', { state: this.state, headYaw: this.headYaw, focus: this.focus });
    }
  }

  // ------------------------------------------------------------ common controls

  private handleCommon(input: InputFrame) {
    const p = input.pressed;
    if (p.has('Start')) this.setPaused(!this.paused);
    if (p.has('Back')) {
      this.blindfold = !this.blindfold;
      this.log.event('blindfold', { on: this.blindfold });
    }
    if (this.paused) return;
    this.timeScale = input.held.has('Up') ? FAST_FORWARD : 1;
    if (p.has('Down')) this.mark();
    if (p.has('Note')) {
      const note = prompt('Playtest note:');
      this.input.poll(); // swallow keys released while the prompt was open
      if (note !== null) this.mark(note);
    }
  }

  /** The district the focus is mostly on, if focus is strong enough to count. */
  focusedDistrict(min = 0.25): DistrictId | null {
    let best: DistrictId | null = null;
    let bestW = min;
    for (const id of DISTRICT_IDS) {
      const w = this.focus.amount * (this.focus.closeness[id] ?? 0);
      if (w > bestW) {
        best = id;
        bestW = w;
      }
    }
    return best;
  }

  districtNearestBearing(bearing: number): { id: DistrictId; diff: number } {
    let best: { id: DistrictId; diff: number } = { id: DISTRICT_IDS[0], diff: Infinity };
    for (const d of this.soundscape.design.districts) {
      const diff = Math.abs(angleDiff(d.bearing, bearing));
      if (diff < best.diff) best = { id: d.id, diff };
    }
    return best;
  }

  /** An action was attempted with nothing targeted. */
  actWithoutTarget(type: Action['type']) {
    this.log.event('action', { action: { type, district: null }, result: { ok: false, reason: 'no target' } });
    this.soundscape.playCue('uiError', null);
  }

  act(action: Action) {
    const result = applyAction(this.state, action);
    this.log.event('action', { action, result, day: +this.state.day.toFixed(3) });
    if (result.ok) {
      this.walk(action.district, action.type === 'assign' ? 'out' : 'in');
      this.soundscape.playCue('uiOk', action.district);
    } else {
      this.soundscape.playCue('uiError', action.district);
    }
    this.exp.onAction?.(this, action, result);
  }

  /** Footsteps walking from the lord toward a district, or back. */
  walk(district: DistrictId, way: 'out' | 'in') {
    const def = this.soundscape.design.districts.find((d) => d.id === district);
    if (!def) return;
    const steps = 6;
    for (let i = 0; i < steps; i++) {
      const f = way === 'out' ? i / steps : 1 - i / steps;
      const pos = bearingToVec(def.bearing, 2 + f * 12);
      this.soundscape.playAt('footstep', pos, { gain: 1.2 }, undefined, i * 0.38);
    }
  }

  setPaused(paused: boolean) {
    this.paused = paused;
    if (paused) {
      this.voice.cancel();
      void this.audio.ctx.suspend();
    } else {
      void this.audio.ctx.resume();
    }
    this.log.event('pause', { paused });
  }

  mark(note?: string) {
    this.soundscape.playCue('uiNote', null);
    this.log.event('mark', { note: note ?? null, state: this.state, headYaw: this.headYaw, focus: this.focus });
  }

  // ------------------------------------------------------------ steward

  /**
   * The steward speaks. After a silence, the steward first walks up behind
   * you (to the left shoulder with the positional voice) and clears their throat, so the voice has a place in the world.
   */
  speak(text: string, { interrupt = false, approach = true } = {}) {
    const idle = this.audio.now - this.lastSpokeAt > 30;
    this.lastSpokeAt = this.audio.now;
    this.log.event('speak', { text });
    if (!approach || !idle) {
      this.voice.say(text, { interrupt });
      return;
    }
    // Footsteps come up from behind; with the shoulder voice they end behind-left, where the voice will be.
    const at = this.voice instanceof PositionalVoice ? this.voice.headBearing : 180;
    for (let i = 0; i < 4; i++) {
      const b = 180 + (at - 180) * (i / 3) + (i % 2 ? 8 : -8);
      this.soundscape.playRelative('footstep', b, 7 - i * 1.6, { gain: 0.9 }, i * 0.4);
    }
    this.soundscape.playRelative('cough', at === 180 ? 165 : at, at === 180 ? 1.5 : 1, {}, 1.7);
    setTimeout(() => this.voice.say(text, { interrupt }), 2300);
  }

  districtName(id: DistrictId) {
    return DISTRICT_NAMES[id];
  }
}
