import baseline from './baseline';
import type { Experiment } from './types';

/**
 * Register new experiments here. Order = order on the start screen.
 * The first is the default. Stick scheme, layout and rear cue are player
 * options that apply to every experiment, so experiments shouldn't fix them.
 */
export const EXPERIMENTS: Experiment[] = [baseline];

export function findExperiment(id: string | null): Experiment {
  return EXPERIMENTS.find((e) => e.id === id) ?? EXPERIMENTS[0]!;
}
