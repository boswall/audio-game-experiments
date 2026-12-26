# Manor — audio-only village prototype

A test bed for an audio-only game. The player is the lord, standing still at the centre of a
medieval village. Four districts surround them (farm, forest, market, mill & smithy), placed by the chosen layout. The
player's decisions change the village, and **the soundscape tells them how it's going**. The
point of this repo is fast iteration on *mechanics and sonification ideas* through playtests,
not shipping. Prefer small, reversible changes and new experiments over rewriting shared code.

Headphones required (HRTF 3D audio). Xbox 360 wired pad via the Gamepad API; keyboard fallback.

## Commands

- `npm run dev` → http://localhost:5173 (Chrome recommended). `?exp=<id>&sticks=one|two&layout=<id>&rear=1&far=0&shoulder=0&voice=<piper:model|espeak>&variant=<id>&synth=1`, `?seed=<n>`, `?fresh`
- `npm run check`: typecheck. `npm test`: vitest (sim + reports)
- `npm run sim -- --days 20 --strategy fill|farm|idle [--seed n] [--events]`: headless economy run
- `scripts/piper-setup.sh`: installs Piper TTS and British voices into `.piper/` (gitignored) for the steward
- `npm run smoke -- <exp>`: headless Chrome loads the experiment and fails on console errors (needs dev server)

After any change: `npm run check && npm test`. After an audio/game change: also `npm run smoke -- <exp>`.
You cannot hear the result, so say what you changed and what the user should listen for.

## Architecture (data flows one way)

```
input ─► experiment.update ─► Game (headYaw, focus, actions)
                                 │
sim/village.ts (pure) ◄── step ──┤──► SimEvents ─► soundscape reactions, experiment.onSimEvent (steward)
        │ state                  │
        └────────► sound/soundscape.ts runs sound/design.ts rules ─► engine/samples.ts (synth.ts fallback) ─► HRTF panners
```

- `src/sim/`: **pure, deterministic** simulation (no DOM, audio or `Math.random`; use `rand(state)`).
  `config.ts` holds all tunables. Must stay runnable in Node (tests, `scripts/sim.ts`).
- `src/sound/design.ts`: **the sonification**: per-district beds (loops whose gain follows state),
  events (one-shots at `perMinute` rates), and `on` reactions to sim events. This is the file most
  ideas change. Rules are plain functions of `SoundCtx`.
- `src/sound/soundscape.ts`: runs a design. Voice limit per district, focus (boost/duck/muffle).
- `src/engine/samples.ts`: recordings in `public/sounds/` that replace the synth sound of the same name
  (`playSound`, `makeBed`), with per-sound `gain` matched to the synth's loudness. `?synth=1` / the start-screen
  checkbox plays the old synths for A/B. `scripts/sounds/` finds, verifies (CC0) and processes Freesound previews.
- `src/engine/synth.ts`: procedural sounds (`SOUNDS`, `BEDS`): the registry that makes sound names type-checked
  in designs, and the fallback when no recording exists. Add a sound = register a `OneShot` here (a simple
  placeholder is fine), then add its recording to `samples.ts` and `public/sounds/`.
- `src/engine/audio.ts`: context, buses, panners. Coordinates: x east, y north, metres; lord at origin;
  bearings in compass degrees; `headYaw` in radians clockwise from north.
- `src/engine/input.ts`: pad + keyboard → `InputFrame` (sticks y-up, `pressed` = edge this frame).
  Handles both "standard" mapping and the raw Linux xpad layout (Firefox).
- `src/engine/voice.ts`: TTS behind the `Voice` interface: browser speechSynthesis, or `PositionalVoice`
  (Piper or espeak-ng WAV from the dev server's `/__tts` in `vite.config.ts`, through an HRTF panner 0.6 m to the south-west: the default; voice picked on the start screen).
- `src/game/game.ts`: loop, common test aids (pause, blindfold, fast-forward, marks), action results,
  `speak()` (steward walks up behind you before speaking after a silence).
- `src/game/reports.ts`: steward text. Pure functions.
- `src/experiments/`: one file per idea, registered in `index.ts`.
- `src/sound/layouts.ts`: where districts sit (diagonal = default, or front arc). Both are player options.
  Chosen on the start screen and combinable with any experiment, as is the rear cue (`Soundscape.rearCue`:
  muffles districts behind the head; the head always faces north). Controls must target districts by direction (stick bearing vs
  `design.districts[].bearing`), never by fixed button-to-district maps, so every layout works.
- `src/experiments/workers.ts`: shared controls. `updateSticks` runs the player's stick scheme (a start-screen
  option, `?sticks=`): `one` = RS focuses and the triggers act on `g.focusedDistrict()`; `two` = LS selects
  while held (`updateAim`, with a tink) and RS focuses. RT sends and LT recalls. The head never turns
  (`headYaw` stays 0). The D-pad and menu buttons hold only test aids.

## Playtest findings so far

The full write-up, current status and open questions are in `docs/devlog.md`. Keep it updated after each session.


- 2026-12-18: In the compass layout, front/back was confusing. The player kept turning 45° to tell
  N from S, which is classic HRTF front/back confusion. Layouts and the rear cue were added to test fixes.
- 2026-12-19: Footsteps are enough to confirm where a worker went, so the steward no longer says "sending a
  worker to…". Steward ask moved from A to RB (hard to reach A with a thumb on the right stick). Focus
  changed from snapping to one district to a continuous fade by stick direction (cos of the angle × push).
  The synthesised church bell at dawn and dusk sounded awful and was removed. Don't bring back a synth bell;
  if a bell is wanted later, use a real recording.
- 2026-12-19: Diagonal and front arc both worked great and are kept as player options. Compass was removed.
  D-pad worker management made no sense with those layouts, so it was replaced by two stick-based schemes
  to compare: `focus` (act on the focused district) and `aim` (stick aims, triggers act).
- 2026-12-19/20: The first `aim` was "all wrong". It ended up as today's two-stick scheme: LS selects a
  district only while held (`AimControl.sticky` restores the old sticky selection), with a "tink" played
  *inside* that district; RS = focus fade; RT adds, LT removes (it was briefly the other way round).
- 2026-12-20: Every sound must come from a place, never everywhere. Village-wide crickets and rain beds
  were removed, and earcons play from the district acted on (or just in front of the lord) via
  `Soundscape.playCue`. Don't add global beds or non-positional sounds. The steward's browser TTS is the only exception (the shoulder option positions it too).
- 2026-12-20: One stick vs two sticks is a player choice, not an experiment: the start-screen "Sticks" option.
  The player prefers one stick (default). The player never rotates their head: there are no head-turn controls.
  The `baseline`, `focus` and `aim` experiments were removed; the steward experiment is now `baseline` (the only one).
- 2026-12-20 (evening): Districts at ~28 m "sound right next to me": the "Far districts" option (`FAR` in
  `soundscape.ts`) was added to A/B. The steward now speaks from 0.6 m to the south-west, as the
  player asked, voiced by Piper `en_GB-alan-medium` ("alan is perfect"). Keep the steward positioned. espeak and
  browser voices remain only as fallbacks.
- 2026-12-26: Far districts are preferred and are now the default (`?far=0` for near). The steward's position is
  good; keep it as an option. Recordings are fine for now. The steward is liked as the *main* source of
  information, so the soundscape supports the reports rather than having to carry every detail alone.

## Adding an experiment (the main way to try an idea)

1. Copy the nearest file in `src/experiments/`, give it a new `id`, and write the `question` it answers.
2. Override only what differs: `update` (controls), `sim` (tuning), `design` (alternate sonification,
   e.g. `{ ...DEFAULT_DESIGN, districts: [...] }`), `onSimEvent`, `onAction`.
3. Register it in `src/experiments/index.ts`. Reuse `updateSticks` (honours the player's stick scheme) rather than reading sticks directly.
4. Don't change shared defaults (design.ts, config.ts, game.ts) to suit one experiment. That silently
   changes the other experiments the user is comparing it against. Override in the experiment instead.

## Playtest feedback loop

During play, D-pad ↓ / `M` marks a moment and `N` marks it with a typed note. The dev server appends every
session to `playtests/<timestamp>_<exp>.jsonl`: a `session` line (cfg, question, sticks, layout), `action`, `sim`
events, `focus`, `speak`, `mark` (with full state and note), and a `snapshot` every 15 s.
`smoke-*` files come from `npm run smoke`; ignore them. Never delete playtest logs: they're the user's data.
When the user says "that last session felt X", **read the newest file in `playtests/` first**:
the marks show exactly what state the village was in when they noticed something.

## Gotchas

- Audio needs a user gesture; the start screen handles it. A Vite full reload returns to the start
  screen, but the village state is kept in sessionStorage per experiment (`?fresh` discards it).
- Chrome on Linux may show no TTS voices unless launched with `--enable-speech-dispatcher`;
  Firefox works through speech-dispatcher. The debug panel shows voice status.
- Don't call `setTargetAtTime` every frame on the same param. Use `Soundscape.smooth`.
- Sounds are CC0 Freesound recordings (since 2026-12-20). UI earcons, `tink` and `chop` are still synth.
  Record each new file's licence/source in `public/sounds/CREDITS.md`. Freesound rate-limits fast scraping (429); pause between searches.
