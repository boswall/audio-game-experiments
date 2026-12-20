import { alertText, districtReport, fullReport, summaryReport } from '../game/reports';
import type { Experiment } from './types';
import { WORKER_CONTROLS, manageWorkers, updateSticks } from './workers';

/** Announce these sim events without being asked. Trim this list to test a quieter steward. */
const PROACTIVE = new Set(['districtFailing', 'districtThriving', 'districtRecovered', 'foodLow', 'starving', 'freezing', 'newSeason', 'departure']);

/**
 * The baseline (was the `steward` experiment until 2026-12-20): focus and
 * select with the player's stick scheme, act with the triggers, and a steward
 * who reports on request and announces changes. Head never turns.
 */
export default {
  id: 'baseline',
  title: 'Baseline: listen, focus, act, and ask the steward',
  question:
    'Does a steward who reports in words (on request, and when something changes) help, or does it replace listening to the village?',
  controls: [
    WORKER_CONTROLS,
    'RB (kbd Space): ask the steward about the focused district (or the village)',
    'Y (kbd Y): full report · B (kbd B): "enough" (stop talking)',
  ],
  update(g, input, dt) {
    manageWorkers(g, input, updateSticks(g, input, dt));
    if (input.pressed.has('RB')) {
      const target = g.focusedDistrict();
      const text = target ? districtReport(g.state, g.cfg, target) : summaryReport(g.state, g.cfg);
      g.speak(text, { interrupt: true });
    }
    if (input.pressed.has('Y')) g.speak(fullReport(g.state, g.cfg), { interrupt: true });
    if (input.pressed.has('B')) g.voice.cancel();
  },
  onSimEvent(g, ev) {
    if (!PROACTIVE.has(ev.type)) return;
    const text = alertText(ev);
    if (text) g.speak(text);
  },
  // Successful actions are confirmed by footsteps alone (playtest 2026-12-19); only failures are spoken.
  onAction(g, _action, result) {
    if (!result.ok) g.speak(result.reason, { interrupt: true, approach: false });
  },
} satisfies Experiment;
