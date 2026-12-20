import type { Vec2 } from '../engine/audio';
import type { BedName, SoundName, SynthParams } from '../engine/synth';
import type { DistrictId, Season } from '../sim/config';
import type { SimEvent } from '../sim/village';

/** Everything a sound rule can look at. Built fresh each frame per district. */
export interface SoundCtx {
  /** 0..1 district health (for the global layer: average of all districts). */
  health: number;
  workers: number;
  need: number;
  night: boolean;
  season: Season;
  raining: boolean;
  morale: number;
  population: number;
}

/** A continuous loop whose volume follows the state. */
export interface BedLayer {
  sound: BedName;
  gain: (c: SoundCtx) => number;
  /** Metres from the district centre (x east, y north). */
  offset?: Vec2;
}

/** A one-shot that fires randomly (Poisson) at a state-dependent rate. */
export interface EventLayer {
  sound: SoundName;
  perMinute: (c: SoundCtx) => number;
  params?: (c: SoundCtx) => SynthParams;
}

export type Reaction = SoundName | { sound: SoundName; params?: SynthParams };
/** One-shots fired in response to simulation events. */
export type Reactions = Partial<Record<SimEvent['type'], (c: SoundCtx) => Reaction[]>>;

export interface DistrictSoundDef {
  id: DistrictId;
  label: string;
  /** Compass bearing from the lord, degrees (0 = north). */
  bearing: number;
  /** Metres from the lord. */
  distance: number;
  /** One-shots are scattered within this radius of the centre. */
  spread: number;
  beds: BedLayer[];
  events: EventLayer[];
  on?: Reactions;
}

export interface GlobalSoundDef {
  /** Non-positional ambience (rain, crickets). */
  beds: BedLayer[];
  /** Fired at a random point 8–20 m around the lord. */
  events: EventLayer[];
  /** Where global reactions sound from. */
  reactionPos: Vec2;
  on?: Reactions;
}

export interface SoundDesign {
  districts: DistrictSoundDef[];
  global: GlobalSoundDef;
}
