import type { InputFrame } from '../engine/input';
import type { Game } from '../game/game';
import type { SimConfig } from '../sim/config';
import type { Action, ActionResult, SimEvent } from '../sim/village';
import type { SoundDesign } from '../sound/types';

/**
 * An experiment is one testable idea: a control scheme and/or a sound design
 * and/or sim tuning. Select with ?exp=<id>. Everything not overridden comes
 * from the shared defaults, so an experiment can be tiny.
 */
export interface Experiment {
  id: string;
  title: string;
  /** The question this playtest is meant to answer. Shown on screen and logged. */
  question: string;
  /** Extra control lines for the on-screen help (common controls are listed automatically). */
  controls: string[];
  /** Sim overrides (shallow merge onto DEFAULT_CONFIG). */
  sim?: Partial<SimConfig>;
  /** Replace the sound design entirely (e.g. to compare two sonifications). */
  design?: SoundDesign;
  init?(g: Game): void;
  /** Called every frame before the sim steps. Handle the experiment's own controls here. */
  update(g: Game, input: InputFrame, dt: number): void;
  onSimEvent?(g: Game, ev: SimEvent): void;
  /** After a D-pad assign/recall. */
  onAction?(g: Game, action: Action, result: ActionResult): void;
}
