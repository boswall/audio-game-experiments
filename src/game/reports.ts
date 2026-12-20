// What the steward says. Pure functions of state → text (unit-testable).

import { DISTRICT_IDS, type DistrictId, type SimConfig } from '../sim/config';
import { foodDays, idleWorkers, people, seasonOf, type SimEvent, type VillageState } from '../sim/village';

export const DISTRICT_NAMES: Record<DistrictId, string> = {
  farm: 'the farm',
  forest: 'the forest',
  market: 'the market',
  mill: 'the mill and smithy',
};

const cap = (s: string) => s[0]!.toUpperCase() + s.slice(1);

export function healthWord(h: number): string {
  if (h > 0.75) return 'thriving';
  if (h > 0.5) return 'doing well';
  if (h > 0.3) return 'struggling';
  return 'failing';
}

function moraleWord(m: number): string {
  if (m > 0.75) return 'high';
  if (m > 0.5) return 'fair';
  if (m > 0.3) return 'low';
  return 'dire';
}

export function districtReport(s: VillageState, cfg: SimConfig, id: DistrictId): string {
  const d = s.districts[id];
  const need = cfg.districts[id].need;
  const hands = d.workers === 1 ? 'one hand' : `${d.workers} hands`;
  let staffing = `${cap(hands)} of ${need} needed.`;
  if (d.workers === 0) staffing = 'Nobody works there, my lord.';
  else if (d.workers > need) staffing = `${cap(hands)} — more than are needed.`;
  return `${cap(DISTRICT_NAMES[id])} is ${healthWord(d.health)}. ${staffing}`;
}

export function summaryReport(s: VillageState, cfg: SimConfig): string {
  const idle = idleWorkers(s);
  const fd = Math.floor(foodDays(s, cfg));
  const food = s.food < 0.5 ? 'The granary is empty.' : `Food for ${fd} ${fd === 1 ? 'day' : 'days'}.`;
  return [
    `Day ${Math.floor(s.day) + 1}, ${seasonOf(s, cfg)}.`,
    `${people(s)} souls, ${idle === 0 ? 'none' : idle} idle.`,
    food,
    `${Math.floor(s.wood)} loads of wood.`,
    `Spirits are ${moraleWord(s.morale)}.`,
  ].join(' ');
}

export function fullReport(s: VillageState, cfg: SimConfig): string {
  return [summaryReport(s, cfg), ...DISTRICT_IDS.map((id) => districtReport(s, cfg, id))].join(' ');
}

/** Proactive announcement for a sim event, or null to stay quiet. */
export function alertText(ev: SimEvent): string | null {
  switch (ev.type) {
    case 'districtFailing':
      return `My lord, ${DISTRICT_NAMES[ev.district]} is failing.`;
    case 'districtThriving':
      return `Good news, my lord. ${cap(DISTRICT_NAMES[ev.district])} is thriving.`;
    case 'districtRecovered':
      return `${cap(DISTRICT_NAMES[ev.district])} is recovering, my lord.`;
    case 'foodLow':
      return 'My lord, the granary runs low.';
    case 'starving':
      return 'My lord, the people are going hungry.';
    case 'freezing':
      return 'My lord, there is no wood for the fires.';
    case 'newSeason':
      return `${cap(ev.season)} is upon us.`;
    case 'arrival':
      return ev.count === 1 ? 'A new family has come to the village.' : 'New families have come to the village.';
    case 'departure':
      return 'My lord, people are leaving the village.';
    default:
      return null;
  }
}
