// Headless simulation runner — balance the economy without listening to it.
//   npm run sim -- --days 20 --strategy fill --seed 3
// Prints one row per day plus the events that happened.

import { parseArgs } from 'node:util';
import { DEFAULT_CONFIG, DISTRICT_IDS, type DistrictId } from '../src/sim/config';
import { applyAction, createVillage, foodDays, idleWorkers, people, seasonOf, step, type VillageState } from '../src/sim/village';

const { values } = parseArgs({
  options: {
    days: { type: 'string', default: '16' },
    strategy: { type: 'string', default: 'fill' },
    seed: { type: 'string', default: '1' },
    events: { type: 'boolean', default: false },
  },
});

const cfg = { ...DEFAULT_CONFIG, seed: Number(values.seed) };

/** A strategy is a "player" that acts once per in-game hour. */
const strategies: Record<string, (s: VillageState) => void> = {
  idle: () => {},
  /** Send idle people wherever the shortfall is largest. */
  fill: (s) => {
    while (idleWorkers(s) > 0) {
      const id = DISTRICT_IDS.reduce<DistrictId>(
        (best, d) => (cfg.districts[d].need - s.districts[d].workers > cfg.districts[best].need - s.districts[best].workers ? d : best),
        'farm',
      );
      applyAction(s, { type: 'assign', district: id });
    }
  },
  /** Everyone farms. */
  farm: (s) => {
    while (idleWorkers(s) > 0) applyAction(s, { type: 'assign', district: 'farm' });
  },
};

const strategy = strategies[values.strategy!];
if (!strategy) {
  console.error(`Unknown strategy. Options: ${Object.keys(strategies).join(', ')}`);
  process.exit(1);
}

const s = createVillage(cfg);
const days = Number(values.days);
const dt = 0.1;
const stepsPerHour = Math.round(cfg.secondsPerDay / 24 / dt);
const counts: Record<string, number> = {};

console.log('day  season  ppl idle   food (days)   wood  coin  morale | ' + DISTRICT_IDS.map((d) => d.padEnd(9)).join(''));
for (let day = 0; day < days; day++) {
  for (let h = 0; h < 24; h++) {
    strategy(s);
    for (let i = 0; i < stepsPerHour; i++) {
      for (const ev of step(s, cfg, dt)) {
        counts[ev.type] = (counts[ev.type] ?? 0) + 1;
        if (values.events && ev.type !== 'dawn' && ev.type !== 'dusk') console.log(`      ${s.day.toFixed(2)}  ${JSON.stringify(ev)}`);
      }
    }
  }
  const dist = DISTRICT_IDS.map((d) => `${s.districts[d].workers}w ${String(Math.round(s.districts[d].health * 100)).padStart(3)}%`.padEnd(9)).join('');
  console.log(
    `${String(day + 1).padStart(3)}  ${seasonOf(s, cfg).padEnd(7)} ${String(people(s)).padStart(3)} ${String(idleWorkers(s)).padStart(4)} ` +
      `${s.food.toFixed(1).padStart(6)} (${foodDays(s, cfg).toFixed(1).padStart(4)}) ${s.wood.toFixed(1).padStart(6)} ${s.coin.toFixed(1).padStart(5)}  ` +
      `${Math.round(s.morale * 100).toString().padStart(4)}%  | ${dist}`,
  );
}
console.log('\nevent counts:', counts);
