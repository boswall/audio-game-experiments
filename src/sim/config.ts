// All tunable numbers for the village simulation live here.
// Experiments can override the top-level values (see Experiment.sim).

export const DISTRICT_IDS = ['farm', 'forest', 'market', 'mill'] as const;
export type DistrictId = (typeof DISTRICT_IDS)[number];

export const SEASONS = ['spring', 'summer', 'autumn', 'winter'] as const;
export type Season = (typeof SEASONS)[number];

/** Per-season multipliers, in SEASONS order. */
export type Seasonal = [number, number, number, number];

export interface DistrictConfig {
  /** Workers needed for full health. */
  need: number;
  startWorkers: number;
  /** Output per worker per day at full health. */
  output: number;
  seasonal: Seasonal;
}

export interface SimConfig {
  seed: number;
  /** Real seconds per in-game day (at normal speed). */
  secondsPerDay: number;
  daysPerSeason: number;
  /** Fraction of the day (0..1) when dawn and dusk happen. */
  dawn: number;
  dusk: number;
  startPopulation: number;
  startFood: number;
  startWood: number;
  startCoin: number;
  foodPerPersonPerDay: number;
  woodPerPersonPerDay: Seasonal;
  /** How quickly district health moves toward its target (fraction per day). */
  healthChangePerDay: number;
  moraleChangePerDay: number;
  rainChancePerDay: number;
  districts: Record<DistrictId, DistrictConfig>;
}

export const DEFAULT_CONFIG: SimConfig = {
  seed: 1,
  secondsPerDay: 90,
  daysPerSeason: 4,
  dawn: 0.2,
  dusk: 0.85,
  startPopulation: 12,
  startFood: 20,
  startWood: 10,
  startCoin: 5,
  foodPerPersonPerDay: 0.3,
  woodPerPersonPerDay: [0.05, 0.02, 0.08, 0.25],
  healthChangePerDay: 0.6,
  moraleChangePerDay: 0.3,
  rainChancePerDay: 0.3,
  districts: {
    farm: { need: 4, startWorkers: 2, output: 1.2, seasonal: [1, 1.3, 1.1, 0.2] },
    forest: { need: 3, startWorkers: 1, output: 1.0, seasonal: [1, 1, 1, 0.7] },
    market: { need: 2, startWorkers: 1, output: 0.8, seasonal: [1, 1.1, 1.2, 0.6] },
    mill: { need: 2, startWorkers: 0, output: 0.5, seasonal: [1, 1, 1.3, 0.5] },
  },
};
