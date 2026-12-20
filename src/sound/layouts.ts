// Where the districts sit around the lord. Orthogonal to experiments:
// pick with ?layout=<id> (start screen has a selector).
//
// Why this exists: with generic HRTF, a sound dead ahead and one dead behind
// reach both ears almost identically ("front/back confusion"). Playtest 1:
// the player kept turning 45° to tell the farm (N) from the mill (S).
// The compass layout (N/E/S/W) was dropped after playtests; diagonal and arc both
// worked well and are kept as player options. The first entry is the default.

import type { DistrictId } from '../sim/config';
import type { SoundDesign } from './types';

export interface Layout {
  id: string;
  label: string;
  bearings: Record<DistrictId, number>;
}

export const LAYOUTS: Layout[] = [
  {
    id: 'diagonal',
    label: 'Diagonal: everything rotated 45°, so nothing is dead ahead or behind',
    bearings: { farm: 45, market: 135, mill: 225, forest: 315 },
  },
  {
    id: 'arc',
    label: 'Front arc: all four spread across the 180° in front of you',
    bearings: { forest: 292.5, farm: 337.5, market: 22.5, mill: 67.5 },
  },
];

export function findLayout(id: string | null): Layout {
  return LAYOUTS.find((l) => l.id === id) ?? LAYOUTS[0]!;
}

export function applyLayout(design: SoundDesign, layout: Layout): SoundDesign {
  return {
    ...design,
    districts: design.districts.map((d) => ({ ...d, bearing: layout.bearings[d.id] })),
  };
}
