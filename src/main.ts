// Entry: start screen → pick experiment + options → (user gesture unlocks audio) → Game.
// URL params: ?exp=<id>  &sticks=one|two  &layout=diagonal|arc  &rear=1  &synth=1  &seed=<n>  &fresh  &autostart

import { AudioEngine } from './engine/audio';
import { loadSamples } from './engine/samples';
import { EXPERIMENTS, findExperiment } from './experiments';
import { findStickScheme, STICK_SCHEMES } from './experiments/workers';
import { Game, saveKey } from './game/game';
import type { VillageState } from './sim/village';
import { findLayout, LAYOUTS } from './sound/layouts';

const params = new URLSearchParams(location.search);
const exp = findExperiment(params.get('exp'));
const seedParam = params.get('seed');
let layout = findLayout(params.get('layout'));
let sticks = findStickScheme(params.get('sticks'));
let rearCue = params.get('rear') === '1';
let synthOnly = params.get('synth') === '1';

if (params.has('fresh')) {
  sessionStorage.removeItem(saveKey(exp.id));
  params.delete('fresh');
}
const saved = sessionStorage.getItem(saveKey(exp.id));
const savedState = saved ? (JSON.parse(saved) as VillageState) : undefined;

/** URL for an experiment, keeping the current options. */
function urlFor(expId: string, extra = ''): string {
  const p = new URLSearchParams({ exp: expId, sticks: sticks.id, layout: layout.id });
  if (rearCue) p.set('rear', '1');
  if (synthOnly) p.set('synth', '1');
  return `?${p}${extra}`;
}

// ---------------------------------------------------------------- start screen

const overlay = document.getElementById('start')!;

function renderStart() {
  history.replaceState(null, '', urlFor(exp.id));
  const list = document.getElementById('experiments')!;
  list.replaceChildren();
  for (const e of EXPERIMENTS) {
    const li = document.createElement('li');
    const a = Object.assign(document.createElement('a'), { href: urlFor(e.id), textContent: e.title });
    if (e.id === exp.id) a.className = 'current';
    li.append(a, Object.assign(document.createElement('div'), { className: 'q', textContent: e.question }));
    list.append(li);
  }
  document.getElementById('resume')!.innerHTML = savedState
    ? `Resuming your village (day ${Math.floor(savedState.day) + 1}). <a href="${urlFor(exp.id, '&fresh')}">Start a new village</a>`
    : 'A new village.';
}

const sticksEl = document.getElementById('sticks')!;
for (const s of STICK_SCHEMES) {
  const label = document.createElement('label');
  const input = Object.assign(document.createElement('input'), { type: 'radio', name: 'sticks', value: s.id, checked: s.id === sticks.id });
  input.addEventListener('change', () => {
    sticks = s;
    renderStart();
  });
  label.append(input, ` ${s.label}`);
  sticksEl.append(label);
}

const layoutsEl = document.getElementById('layouts')!;
for (const l of LAYOUTS) {
  const label = document.createElement('label');
  const input = Object.assign(document.createElement('input'), { type: 'radio', name: 'layout', value: l.id, checked: l.id === layout.id });
  input.addEventListener('change', () => {
    layout = l;
    renderStart();
  });
  label.append(input, ` ${l.label}`);
  layoutsEl.append(label);
}
const rearEl = document.getElementById('rear') as HTMLInputElement;
rearEl.checked = rearCue;
rearEl.addEventListener('change', () => {
  rearCue = rearEl.checked;
  renderStart();
});
const synthEl = document.getElementById('synth') as HTMLInputElement;
synthEl.checked = synthOnly;
synthEl.addEventListener('change', () => {
  synthOnly = synthEl.checked;
  renderStart();
});
renderStart();

let started = false;
async function start() {
  if (started) return;
  started = true;
  overlay.remove();
  const audio = new AudioEngine();
  void audio.ctx.resume();
  if (!synthOnly) await loadSamples(audio.ctx);
  const canvas = document.getElementById('view') as HTMLCanvasElement;
  const game = new Game(exp, audio, canvas, {
    state: savedState,
    seed: seedParam !== null ? Number(seedParam) : undefined,
    layout,
    sticks,
    rearCue,
    smoke: params.has('autostart'),
  });
  game.start();

  // Only one game tab plays at a time: whichever was focused last.
  const tabs = new BroadcastChannel('manor-active-tab');
  const claim = () => {
    audio.setMuted(false);
    tabs.postMessage('active');
  };
  tabs.onmessage = () => audio.setMuted(true);
  addEventListener('focus', claim);
  claim();
  // Browsers may refuse to start audio from a gamepad press; a click/key always works.
  const unlock = () => void audio.ctx.resume();
  addEventListener('pointerdown', unlock);
  addEventListener('keydown', unlock);
  Object.assign(globalThis, { game }); // poke at it from devtools: game.state, game.speak('hi')
}

document.getElementById('go')!.addEventListener('click', () => void start());
addEventListener('keydown', (e) => {
  if (e.code === 'Enter') void start();
});
// Gamepad: any button starts.
(function pollPad() {
  if (started) return;
  const pressed = [...navigator.getGamepads()].some((p) => p?.buttons.some((b) => b.pressed));
  if (pressed) void start();
  else requestAnimationFrame(pollPad);
})();

if (params.has('autostart')) void start();
