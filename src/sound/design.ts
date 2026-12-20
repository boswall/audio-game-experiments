// THE SOUND DESIGN: how village state becomes sound.
// This is the file you'll tweak most. Every rule is a small function of
// SoundCtx (health, workers, night, season, ...). Rates are per minute.
//
// Principle: a failing district should not just go quiet — silence is
// ambiguous (is it dead or just far away?). Failure gets its own sounds:
// wind, crows, flies, banging shutters, dripping, wolves.

import type { SoundDesign } from './types';

const day = (night: boolean, v: number) => (night ? 0 : v);

export const DEFAULT_DESIGN: SoundDesign = {
  districts: [
    {
      id: 'farm',
      label: 'Farm',
      bearing: 0,
      distance: 30,
      spread: 10,
      beds: [{ sound: 'wind', gain: (c) => 0.1 + 0.6 * (1 - c.health) + (c.season === 'winter' ? 0.2 : 0) }],
      events: [
        {
          sound: 'cow',
          perMinute: (c) => (c.health < 0.3 ? 0 : (c.night ? 1 : 5 + 8 * c.health) * (c.season === 'winter' ? 0.4 : 1)),
          params: (c) => ({ mood: c.health }),
        },
        { sound: 'hen', perMinute: (c) => (c.night || c.health < 0.4 ? 0 : 10 * c.health) },
        { sound: 'crow', perMinute: (c) => (c.health < 0.5 ? 2 + 20 * (0.5 - c.health) : 0.3) },
        { sound: 'flies', perMinute: (c) => (c.health < 0.3 && c.season !== 'winter' ? 3 : 0) },
        { sound: 'creak', perMinute: (c) => (c.health < 0.4 ? 3 * (1 - c.health) : 0.3) },
      ],
      on: {
        dawn: (c) => (c.health > 0.35 ? ['rooster'] : []),
        districtThriving: () => [{ sound: 'cow', params: { mood: 1, gain: 1.3 } }],
        districtFailing: () => ['crow'],
      },
    },
    {
      id: 'forest',
      label: 'Forest',
      bearing: 270,
      distance: 30,
      spread: 14,
      beds: [{ sound: 'wind', gain: (c) => 0.05 + 0.25 * (1 - c.health) }],
      events: [
        { sound: 'chopping', perMinute: (c) => day(c.night, c.workers * 2 * c.health) },
        { sound: 'treefall', perMinute: (c) => day(c.night, c.workers > 0 ? 0.3 * c.health : 0) },
        { sound: 'songbird', perMinute: (c) => day(c.night, (3 + 12 * c.health) * (c.season === 'winter' ? 0.2 : 1)) },
        { sound: 'owl', perMinute: (c) => (c.night ? 2 + 4 * (1 - c.health) : c.health < 0.3 ? 1 : 0) },
        { sound: 'wolf', perMinute: (c) => (c.health < 0.3 ? (c.night ? 3 : 1) : c.night ? 0.2 : 0) },
      ],
      on: { districtFailing: () => ['wolf'] },
    },
    {
      id: 'market',
      label: 'Market',
      bearing: 90,
      distance: 26,
      spread: 8,
      beds: [{ sound: 'murmur', gain: (c) => (c.night ? 0.03 : 0.05 + 0.7 * c.health * Math.min(1, c.workers / c.need)) }],
      events: [
        { sound: 'coins', perMinute: (c) => day(c.night, 8 * c.health) },
        { sound: 'hawker', perMinute: (c) => day(c.night, c.health > 0.3 ? 6 * c.health : 0) },
        { sound: 'dog', perMinute: (c) => (c.health < 0.4 ? 3 : 0.5) },
        { sound: 'bang', perMinute: (c) => (c.health < 0.35 ? 4 * (1 - c.health) : 0) },
      ],
      on: { districtThriving: () => ['coins', 'hawker'] },
    },
    {
      id: 'mill',
      label: 'Mill & Smithy',
      bearing: 180,
      distance: 28,
      spread: 8,
      beds: [{ sound: 'water', gain: (c) => 0.25 + 0.2 * c.health, offset: { x: 6, y: -4 } }],
      events: [
        { sound: 'smithing', perMinute: (c) => day(c.night, c.workers > 0 ? 4 * c.health : 0) },
        { sound: 'creak', perMinute: (c) => (c.workers > 0 ? 4 * c.health : 0), params: () => ({ gain: 0.6 }) },
        { sound: 'drips', perMinute: (c) => (c.health < 0.4 ? 4 : 0) },
      ],
    },
  ],
  global: {
    // No global beds: every sound must come from a place, never from everywhere
    // (playtest 2026-12-20). The village-wide crickets and rain beds were removed.
    // Night insects or rain could come back as beds inside a district.
    beds: [],
    events: [],
    reactionPos: { x: 5, y: 8 },
    // No dawn/dusk bell: the synthesised one sounded awful (playtest 2026-12-19).
  },
};
