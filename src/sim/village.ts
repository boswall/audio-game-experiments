// The village simulation. Pure TypeScript: no DOM, no audio, no Math.random.
// Deterministic for a given seed + sequence of actions, so it runs headless
// (scripts/sim.ts, vitest) exactly as it runs in the browser.

import { DISTRICT_IDS, SEASONS, type DistrictId, type Season, type SimConfig } from './config';

export type Band = 'failing' | 'ok' | 'thriving';

export interface DistrictState {
  workers: number;
  /** 0..1 — how well the district is doing. Drives most of the soundscape. */
  health: number;
  band: Band;
}

export interface VillageState {
  version: 1;
  rng: number;
  /** Days since the start, fractional. */
  day: number;
  /** Fractional; floor() is the number of people. */
  population: number;
  food: number;
  wood: number;
  coin: number;
  /** 0..1 */
  morale: number;
  raining: boolean;
  alerts: { foodLow: boolean; starving: boolean; freezing: boolean };
  districts: Record<DistrictId, DistrictState>;
}

export type SimEvent =
  | { type: 'dawn' }
  | { type: 'dusk' }
  | { type: 'newSeason'; season: Season }
  | { type: 'districtThriving'; district: DistrictId }
  | { type: 'districtFailing'; district: DistrictId }
  | { type: 'districtRecovered'; district: DistrictId }
  | { type: 'rainStarts' }
  | { type: 'rainStops' }
  | { type: 'foodLow' }
  | { type: 'starving' }
  | { type: 'freezing' }
  | { type: 'arrival'; count: number }
  | { type: 'departure'; count: number };

export type Action = { type: 'assign'; district: DistrictId } | { type: 'recall'; district: DistrictId };
export type ActionResult = { ok: true } | { ok: false; reason: string };

// ---------------------------------------------------------------- helpers

/** mulberry32 — advances state.rng and returns 0..1 */
export function rand(s: { rng: number }): number {
  let t = (s.rng = (s.rng + 0x6d2b79f5) | 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

export const seasonIndex = (s: VillageState, cfg: SimConfig) => Math.floor(s.day / cfg.daysPerSeason) % 4;
export const seasonOf = (s: VillageState, cfg: SimConfig): Season => SEASONS[seasonIndex(s, cfg)]!;
export const dayFraction = (s: VillageState) => s.day - Math.floor(s.day);
export const isNight = (s: VillageState, cfg: SimConfig) => {
  const f = dayFraction(s);
  return f < cfg.dawn || f >= cfg.dusk;
};
export const people = (s: VillageState) => Math.floor(s.population);
export const employed = (s: VillageState) => DISTRICT_IDS.reduce((n, id) => n + s.districts[id].workers, 0);
export const idleWorkers = (s: VillageState) => Math.max(0, people(s) - employed(s));
export const foodDays = (s: VillageState, cfg: SimConfig) =>
  s.food / Math.max(0.0001, people(s) * cfg.foodPerPersonPerDay);
export const averageHealth = (s: VillageState) =>
  DISTRICT_IDS.reduce((n, id) => n + s.districts[id].health, 0) / DISTRICT_IDS.length;

// ---------------------------------------------------------------- state

export function createVillage(cfg: SimConfig): VillageState {
  const districts = {} as Record<DistrictId, DistrictState>;
  for (const id of DISTRICT_IDS) {
    const d = cfg.districts[id];
    const health = clamp01(d.startWorkers / d.need) * 0.8;
    districts[id] = { workers: d.startWorkers, health, band: bandFor(health, 'ok') };
  }
  return {
    version: 1,
    rng: cfg.seed | 0,
    // Start mid-morning so the player hears the village awake.
    day: cfg.dawn + 0.05,
    population: cfg.startPopulation,
    food: cfg.startFood,
    wood: cfg.startWood,
    coin: cfg.startCoin,
    morale: 0.6,
    raining: false,
    alerts: { foodLow: false, starving: false, freezing: false },
    districts,
  };
}

function bandFor(h: number, prev: Band): Band {
  // Hysteresis so a district hovering on a threshold doesn't spam events.
  if (prev === 'failing') return h > 0.38 ? (h > 0.75 ? 'thriving' : 'ok') : 'failing';
  if (prev === 'thriving') return h < 0.68 ? (h < 0.3 ? 'failing' : 'ok') : 'thriving';
  return h < 0.3 ? 'failing' : h > 0.75 ? 'thriving' : 'ok';
}

export function applyAction(s: VillageState, action: Action): ActionResult {
  const d = s.districts[action.district];
  if (action.type === 'assign') {
    if (idleWorkers(s) < 1) return { ok: false, reason: 'There are no idle hands to send.' };
    d.workers++;
    return { ok: true };
  }
  if (d.workers < 1) return { ok: false, reason: 'Nobody works there.' };
  d.workers--;
  return { ok: true };
}

// ---------------------------------------------------------------- step

/** Advance the simulation by dtSec (game seconds). Mutates s; returns what happened. */
export function step(s: VillageState, cfg: SimConfig, dtSec: number): SimEvent[] {
  const ev: SimEvent[] = [];
  const dt = dtSec / cfg.secondsPerDay;
  const prev = s.day;
  s.day += dt;
  const crossed = (frac: number) => Math.floor(prev - frac) < Math.floor(s.day - frac);

  if (crossed(cfg.dawn)) {
    ev.push({ type: 'dawn' });
    const rain = rand(s) < cfg.rainChancePerDay;
    if (rain !== s.raining) {
      s.raining = rain;
      ev.push({ type: rain ? 'rainStarts' : 'rainStops' });
    }
  }
  if (crossed(cfg.dusk)) ev.push({ type: 'dusk' });
  if (Math.floor(prev / cfg.daysPerSeason) !== Math.floor(s.day / cfg.daysPerSeason)) {
    ev.push({ type: 'newSeason', season: seasonOf(s, cfg) });
  }

  const si = seasonIndex(s, cfg);
  const D = s.districts;

  // District health drifts toward a target set by staffing and morale.
  for (const id of DISTRICT_IDS) {
    const d = D[id];
    const target = clamp01(d.workers / cfg.districts[id].need) * (0.5 + 0.5 * s.morale);
    d.health += (target - d.health) * Math.min(1, cfg.healthChangePerDay * dt);
    const band = bandFor(d.health, d.band);
    if (band !== d.band) {
      if (band === 'failing') ev.push({ type: 'districtFailing', district: id });
      else if (band === 'thriving') ev.push({ type: 'districtThriving', district: id });
      else if (d.band === 'failing') ev.push({ type: 'districtRecovered', district: id });
      d.band = band;
    }
  }

  // Production. The mill & smithy make tools that boost the other districts.
  const out = (id: DistrictId) => {
    const c = cfg.districts[id];
    return D[id].workers * D[id].health * c.output * c.seasonal[si]!;
  };
  const tools = 1 + 0.15 * D.mill.health * (D.mill.workers > 0 ? 1 : 0);
  s.food += (out('farm') * tools + out('mill')) * dt;
  s.wood += out('forest') * tools * dt;
  s.coin += out('market') * dt;

  // Consumption.
  const n = people(s);
  s.food -= n * cfg.foodPerPersonPerDay * dt;
  s.wood -= n * cfg.woodPerPersonPerDay[si]! * dt;
  const starving = s.food <= 0;
  const freezing = s.wood <= 0;
  s.food = Math.max(0, s.food);
  s.wood = Math.max(0, s.wood);
  const fd = foodDays(s, cfg);

  // Alerts fire on the rising edge only.
  const alert = (key: keyof VillageState['alerts'], on: boolean, e: SimEvent) => {
    if (on && !s.alerts[key]) ev.push(e);
    s.alerts[key] = on;
  };
  alert('foodLow', fd < 2 && !starving, { type: 'foodLow' });
  alert('starving', starving, { type: 'starving' });
  alert('freezing', freezing, { type: 'freezing' });

  // Morale.
  const moraleTarget =
    0.3 + 0.3 * (starving ? 0 : Math.min(1, fd / 5)) + 0.15 * (freezing ? 0 : 1) + 0.25 * averageHealth(s);
  s.morale += (moraleTarget - s.morale) * Math.min(1, cfg.moraleChangePerDay * dt);

  // Population.
  const before = people(s);
  if (starving) s.population -= 0.5 * dt;
  else if (s.morale > 0.75 && fd > 5) s.population += 0.3 * dt;
  s.population = Math.max(0, s.population);
  const after = people(s);
  if (after > before) ev.push({ type: 'arrival', count: after - before });
  if (after < before) {
    ev.push({ type: 'departure', count: before - after });
    // People who leave stop working; take from the most-staffed district.
    while (employed(s) > after) {
      const id = [...DISTRICT_IDS].sort((a, b) => D[b].workers - D[a].workers)[0]!;
      D[id].workers--;
    }
  }

  return ev;
}
