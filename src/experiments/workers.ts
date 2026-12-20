// Listening and worker management, shared by every experiment.
//
// The head never turns (playtest 2026-12-20): it always faces north, and the
// layout decides where districts sit. Sticks pick districts by direction (so
// every layout works) and the triggers act on the picked district.
//
// Stick scheme is a player option (start screen / ?sticks=), like the layout:
//   one: right stick fades focus; triggers act on the focused district.
//   two: left stick selects (only while held, with a tink); right stick fades focus.

import { angleDiff } from '../engine/audio';
import type { Button, InputFrame, Stick } from '../engine/input';
import type { Game } from '../game/game';
import type { DistrictId } from '../sim/config';

// ---------------------------------------------------------------- stick schemes

export type StickSchemeId = 'one' | 'two';

export interface StickScheme {
  id: StickSchemeId;
  label: string;
  /** Lines for the on-screen help. */
  controls: string[];
}

/** First entry is the default (the player preferred one stick, 2026-12-20). */
export const STICK_SCHEMES: StickScheme[] = [
  {
    id: 'one',
    label: 'One stick: the right stick focuses, and the triggers act on what you focus',
    controls: ['Right stick (kbd IJKL): fade focus toward a district; the triggers act on the focused district'],
  },
  {
    id: 'two',
    label: 'Two sticks: the left stick selects (while held), the right stick focuses',
    controls: [
      'Left stick (kbd WASD): hold toward a district to select it (a tink sounds from it); the triggers act on it',
      'Right stick (kbd IJKL): fade focus toward a district',
    ],
  },
];

export function findStickScheme(id: string | null): StickScheme {
  return STICK_SCHEMES.find((s) => s.id === id) ?? STICK_SCHEMES[0]!;
}

/** Run the player's stick scheme for this frame and return the district the triggers act on. */
export function updateSticks(g: Game, input: InputFrame, dt: number): DistrictId | null {
  g.headYaw = 0;
  updateFocus(g, input.right, dt);
  return g.opts.sticks.id === 'two' ? updateAim(g, input.left) : g.focusedDistrict();
}

// ---------------------------------------------------------------- focus

export interface FocusControl {
  /**
   * Narrows the fade. Closeness = cos(angle between stick and district) ^ sharpness.
   * 1 = pure "how much the stick points that way" (45° off → 71%, 90° off → 0).
   * Higher values make the beam narrower.
   */
  sharpness: number;
  /** Seconds to settle when the stick moves. */
  smoothing: number;
}

export const DEFAULT_FOCUS_CONTROL: FocusControl = { sharpness: 1, smoothing: 0.1 };

let lastFocusLogged: string | null = null;

/**
 * A stick fades focus continuously. Push amount sets how strongly the rest of
 * the village is ducked and muffled. Each district is boosted by how much the
 * stick points toward it, so between two districts both are half boosted.
 * Stick up = north (the head never turns).
 */
export function updateFocus(g: Game, stick: Stick, dt: number, o: FocusControl = DEFAULT_FOCUS_CONTROL) {
  const { x, y } = stick;
  const mag = Math.min(1, Math.hypot(x, y));
  const k = 1 - Math.exp(-dt / o.smoothing);
  g.focus.amount += (mag - g.focus.amount) * k;
  // When the stick is released, keep the direction so the focus fades out in place.
  if (mag > 0) {
    const stickBearing = (g.headYaw * 180) / Math.PI + (Math.atan2(x, y) * 180) / Math.PI;
    for (const d of g.soundscape.design.districts) {
      const diff = (angleDiff(d.bearing, stickBearing) * Math.PI) / 180;
      const target = Math.pow(Math.max(0, Math.cos(diff)), o.sharpness);
      const cur = g.focus.closeness[d.id] ?? 0;
      g.focus.closeness[d.id] = cur + (target - cur) * k;
    }
  }
  const strongest = g.focusedDistrict();
  if (strongest !== lastFocusLogged) {
    lastFocusLogged = strongest;
    g.log.event('focus', { district: strongest });
  }
}

// ---------------------------------------------------------------- selection (two-stick)

export interface AimControl {
  /** Stick push needed before it counts as selecting. */
  threshold: number;
  /** Max degrees between the stick and a district for it to be selected. */
  maxAngle: number;
  /** Volume of the "tink" played in the selected district. */
  tinkGain: number;
  /** Keep the selection after the stick is released. Off since 2026-12-20: select only while pointing. */
  sticky: boolean;
}

export const DEFAULT_AIM: AimControl = { threshold: 0.5, maxAngle: 60, tinkGain: 4, sticky: false };

let stickWasOut = false;

/**
 * Select a district by pointing a stick at it. The selection lasts only while
 * the stick is pushed (unless `sticky`): hold the stick toward a district and
 * pull a trigger. Each time a district is selected (new target, or the stick is
 * pushed out again) a "tink" sounds from inside that district.
 */
export function updateAim(g: Game, stick: Stick, o: AimControl = DEFAULT_AIM): DistrictId | null {
  const out = Math.hypot(stick.x, stick.y) >= o.threshold;
  if (out) {
    const bearing = (g.headYaw * 180) / Math.PI + (Math.atan2(stick.x, stick.y) * 180) / Math.PI;
    const near = g.districtNearestBearing(bearing);
    if (near.diff <= o.maxAngle && (near.id !== g.aim || !stickWasOut)) {
      g.aim = near.id;
      g.log.event('aim', { district: near.id });
      const d = g.soundscape.districts.get(near.id);
      if (d) g.soundscape.playAt('tink', d.center, { gain: o.tinkGain });
    } else if (near.diff > o.maxAngle && !o.sticky) {
      g.aim = null;
    }
  } else if (!o.sticky && g.aim !== null) {
    g.aim = null;
    g.log.event('aim', { district: null });
  }
  stickWasOut = out;
  return g.aim;
}

// ---------------------------------------------------------------- triggers

export interface TriggerMap {
  assign: Button;
  recall: Button;
}

/** RT sends a worker, LT calls one back. */
export const SEND_ON_RT: TriggerMap = { assign: 'RT', recall: 'LT' };

/** Act on `target` if a trigger was pulled this frame. */
export function manageWorkers(g: Game, input: InputFrame, target: DistrictId | null, map: TriggerMap = SEND_ON_RT) {
  for (const type of ['assign', 'recall'] as const) {
    if (!input.pressed.has(map[type])) continue;
    if (target) g.act({ type, district: target });
    else g.actWithoutTarget(type);
  }
}

export function triggerControls(map: TriggerMap, suffix = '') {
  const kbd = (b: Button) => (b === 'RT' ? 'E' : b === 'LT' ? 'Q' : b);
  return `${map.assign} (kbd ${kbd(map.assign)}): send a worker · ${map.recall} (kbd ${kbd(map.recall)}): call one back${suffix}`;
}

export const WORKER_CONTROLS = triggerControls(SEND_ON_RT);
