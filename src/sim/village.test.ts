import { describe, expect, it } from 'vitest';
import { alertText, districtReport, summaryReport } from '../game/reports';
import { DEFAULT_CONFIG, type SimConfig } from './config';
import { applyAction, createVillage, employed, idleWorkers, people, step, type SimEvent, type VillageState } from './village';

function run(s: VillageState, cfg: SimConfig, days: number): SimEvent[] {
  const events: SimEvent[] = [];
  const steps = Math.round((days * cfg.secondsPerDay) / 0.1);
  for (let i = 0; i < steps; i++) events.push(...step(s, cfg, 0.1));
  return events;
}

describe('village sim', () => {
  it('is deterministic for a seed', () => {
    const a = createVillage(DEFAULT_CONFIG);
    const b = createVillage(DEFAULT_CONFIG);
    run(a, DEFAULT_CONFIG, 10);
    run(b, DEFAULT_CONFIG, 10);
    expect(a).toEqual(b);
  });

  it('cannot assign more workers than idle people', () => {
    const s = createVillage(DEFAULT_CONFIG);
    const idle = idleWorkers(s);
    for (let i = 0; i < idle; i++) expect(applyAction(s, { type: 'assign', district: 'farm' }).ok).toBe(true);
    expect(applyAction(s, { type: 'assign', district: 'farm' }).ok).toBe(false);
    expect(employed(s)).toBe(people(s));
  });

  it('cannot recall from an empty district', () => {
    const s = createVillage(DEFAULT_CONFIG);
    s.districts.mill.workers = 0;
    expect(applyAction(s, { type: 'recall', district: 'mill' }).ok).toBe(false);
  });

  it('a fully staffed district becomes thriving; an empty one fails', () => {
    const cfg = DEFAULT_CONFIG;
    const s = createVillage(cfg);
    s.districts.farm.workers = 4;
    s.districts.forest = { workers: 0, health: 0.8, band: 'thriving' };
    const events = run(s, cfg, 3);
    expect(s.districts.farm.health).toBeGreaterThan(0.6);
    expect(s.districts.forest.band).toBe('failing');
    expect(events).toContainEqual({ type: 'districtFailing', district: 'forest' });
  });

  it('starvation drives people away', () => {
    const cfg = { ...DEFAULT_CONFIG, startFood: 0 };
    const s = createVillage(cfg);
    for (const d of Object.values(s.districts)) d.workers = 0;
    const events = run(s, cfg, 6);
    expect(events.some((e) => e.type === 'starving')).toBe(true);
    expect(people(s)).toBeLessThan(cfg.startPopulation);
  });

  it('emits dawn and dusk once per day', () => {
    const s = createVillage(DEFAULT_CONFIG);
    const events = run(s, DEFAULT_CONFIG, 3);
    expect(events.filter((e) => e.type === 'dawn')).toHaveLength(3);
    expect(events.filter((e) => e.type === 'dusk')).toHaveLength(3);
  });
});

describe('steward reports', () => {
  it('describes a district and the village', () => {
    const s = createVillage(DEFAULT_CONFIG);
    expect(districtReport(s, DEFAULT_CONFIG, 'mill')).toMatch(/Nobody works there/);
    expect(summaryReport(s, DEFAULT_CONFIG)).toMatch(/^Day 1, spring\. 12 souls/);
    expect(alertText({ type: 'districtFailing', district: 'farm' })).toBe('My lord, the farm is failing.');
    expect(alertText({ type: 'dawn' })).toBeNull();
  });
});
