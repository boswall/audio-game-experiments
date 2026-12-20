# Manor: dev log & status

_Last updated 2026-12-20._

## The idea

An audio-only village builder. You are the lord, standing still at the centre of a medieval
village. Four districts surround you: the farm, the forest, the market, and the mill & smithy. Your
decisions change the village, and **you learn how it's going by listening**. A thriving farm is
full of cows and hens. A failing one has wind, crows and flies.

## How to run

```sh
npm run dev      # http://localhost:5173 in Chrome, headphones on
npm test         # sim + steward text tests
npm run sim -- --days 20 --strategy fill   # headless economy run
npm run smoke                               # headless browser check of baseline (dev server must be running)
```

Playtest sessions are logged to `playtests/*.jsonl`. Mark moments with D-pad ↓ (kbd M), or press
N to type a note. Ask Claude to read the latest log after a session.

## Where it stands

### Layouts (player option on the start screen)

| Layout | Positions |
|---|---|
| **Diagonal** (default) | Farm NE, market SE, mill SW, forest NW. Nothing is dead ahead or behind. |
| **Front arc** | All four spread across the 180° in front of you. |

There's also an optional **rear cue**, which muffles anything behind your head (the head always
faces north, so with the diagonal layout that means the mill and the market).

### Sound

- **Recordings, not synths** (since 2026-12-20): every world sound and bed is a CC0 Freesound
  recording (`src/engine/samples.ts`, credits in `public/sounds/CREDITS.md`), levelled to match the
  old synths. UI beeps and the tink are still synth. The "Synth sounds" start-screen option plays
  the old placeholders for comparison.
- **Everything comes from a place.** There are no village-wide sounds. Only the steward's TTS voice
  is non-positional.
- **No rain or night insects** at the moment (both were village-wide beds).

### Experiments

| id | Controls | Question |
|---|---|---|
| `baseline` | The player's stick scheme (below), RT adds a worker and LT removes one, RB asks the steward about the focused district (or the village), Y gives a full report and B stops the steward. The steward also announces important changes. Was `steward` until 2026-12-20. | Does a spoken report help, or replace listening? |

**Sticks** (player option, start screen): **One stick** (default) means the right stick fades focus and the
triggers act on the focused district. **Two sticks** means the left stick selects a district only while held
toward it (a "tink" plays from inside it), and the right stick fades focus. The head never turns.

Removed on 2026-12-20: the old `baseline` (listen and turn your head), `focus` and `aim`. Focus vs aim
turned out to be a player preference, so it became the Sticks option.

**Common test aids:** hold D-pad ↑ to fast-forward ×8. D-pad ↓ marks a moment. Back toggles the
blindfold (hides the debug map). Start pauses.

## Playtest findings & decisions (chronological)

1. **Front/back confusion (compass layout).** With areas due north and south, the player kept
   turning their head about 45° to tell them apart (the logs showed the head sitting at 35–43°).
   This is the classic weakness of generic HRTF.
   → Added layouts and the rear cue. **Diagonal and front arc both "work great"**, so the compass
   layout was removed.
2. **Two tabs were open** and both responded to the controller, so two villages played at once.
   → Only the focused tab reacts to the controller. Other game tabs go silent.
3. **The steward said "Sending a worker to the forest" every time.** It was redundant, because the
   footsteps already tell you.
   → Removed. The steward now only speaks when an order fails ("no idle hands").
4. **Steward on A was hard to reach** with a thumb on the right stick. → Moved to RB.
5. **Focus snapped to one district.** The player wanted a fade.
   → It's now continuous. Push amount sets how much everything else is ducked and muffled. Each
   district is boosted by how much the stick points at it (cos of the angle), so pointing between
   two areas half-boosts both.
6. **The synthesised church bell (dawn and dusk) sounded awful.** → Removed. Use a real recording
   if a bell comes back.
7. **D-pad worker management made no sense** with diagonal and arc layouts. → Replaced with the
   stick-and-trigger schemes (`focus`, `aim`). The D-pad now only holds test aids.
8. **The first `aim` was "all wrong"** (right stick aimed, no focus, head turning on). → Rebuilt to
   the spec in the table above. Its trigger mapping was briefly reversed, then swapped so it
   matches `focus` (RT adds).

9. **Sounds from everywhere felt wrong** (2026-12-20): "I only want sounds coming from a location,
   never everywhere." → Removed the village-wide crickets and rain beds. Confirm/error beeps now
   play from the district acted on; the no-target error and the mark sound from 2 m in front.
   Only the steward's TTS voice is still non-positional.
11. **Generated sounds were jarring** (2026-12-20). → Replaced with CC0 recordings. Verdict: "real
    sounds really help". **Rain was "FAR too much"** → removed.

10. **One stick or two is a preference** (2026-12-20). The split (LS selects, RS focuses) was "better
    in some ways", but the player prefers one stick for both. → Made it the start-screen Sticks option
    (one stick is the default). Removed head turning entirely. Removed the `focus`, `aim` and old
    `baseline` experiments; `steward` became `baseline`.

12. **Districts "sound right next to me"; steward wanted over the left shoulder** (2026-12-20).
    → Two start-screen options to A/B: **Far districts** (`?far=1`: 2.5× distance, 3.5 kHz air
    low-pass, ~3× reverb send, +4 dB make-up; `FAR` in `src/sound/soundscape.ts`) and **Steward over
    left shoulder** (`?shoulder=1`: espeak-ng rendered by the dev server at `/__tts`, played through an
    HRTF panner 0.8 m away at 225°; the approach footsteps now end there). `PositionalVoice` in
    `src/engine/voice.ts` falls back to browser TTS if the server can't render.
    Follow-up: the player wants the steward **close, to the south-west**. Now the default (0.6 m at
    225°; `?shoulder=0` for the browser voice). Start screen has **Accent** (8 English espeak-ng
    voices) and **Character** (~100 espeak variants) dropdowns with a ▶ preview (`?voice=`, `?variant=`).
    MBROLA voices aren't installed, so they're not listed. Gotcha: espeak-ng ignores a variant on a
    language code (`en-gb+f3` = plain `en-gb`), so accents are voice *files* (`gmw/en+f3`).
    With the steward option off, a **Browser voice** dropdown lists every speechSynthesis voice
    (`?bvoice=`; Chrome's "Google …" voices are online). They can't be positioned.
13. **Piper for the steward** (2026-12-20): espeak voices all sounded robotic; Chrome's Google voices
    sound good but can't be positioned. → `scripts/piper-setup.sh` installs Piper (neural, offline)
    into `.piper/` (gitignored, ~1.2 GB) with 10 British voices; four have several speakers
    (VCTK: 109, southern_english_female: 28, aru: 12, semaine: 4), offered as "Character". Piper
    voices are listed first and the first one is the default; espeak remains in the same list.
    Setup notes: the 2023 standalone binary can't read today's voice files, and onnxruntime has no
    wheels for Fedora's Python 3.15, so the script uses uv to get Python 3.12. ~0.4 s per line
    (the model loads on every request); fine because lines are cached and the steward's walk-up
    covers it. Voice licences vary (see each model card on Hugging Face); they're not in the repo.
    Verdict: **"alan is perfect"** (en_GB-alan-medium, which is the default, being first in the list).

## Open questions / next ideas

- **Far districts:** not judged yet. Does 2.5× distance with air absorption and reverb sound distant, or
  just dull? Can all four still be told apart and read? Tune `FAR` in `src/sound/soundscape.ts`.
- **Steward position:** is 225° at 0.6 m heard as behind-left, or does it flip to the front? 240° is the
  fallback (`headBearing` in `src/engine/voice.ts`).

- **Focus beam width:** pointing 45° off still gives 71% of the boost. Narrow it with `sharpness`
  in `src/experiments/workers.ts` if it feels too broad.
- **Tink (two-stick scheme):** is it audible and easy to place at district distance? (`tinkGain` in
  `src/experiments/workers.ts`.)
- **Beeps at a district:** confirm/error now play ~28 m away. Are they clear? (`CUE_DISTRICT_GAIN` in
  `src/sound/soundscape.ts`.)
- **Left stick is free in one-stick mode.** It could take on another job later.
- **Weather and night cues:** rain and crickets were removed for being everywhere and too loud. They
  could come back as quieter beds inside a district.
- **Balance:** filling every job makes everything thrive by about day 5. Winter barely bites.
  Tune in `src/sim/config.ts` and check with `npm run sim`.
- **Recordings were chosen without listening,** so expect duds: mark any that sound wrong or out of
  place. Likely candidates: the hawker (a single "hey!") and the market murmur (a modern Roman
  market with vendors calling).
- **Steward voice:** espeak through speech-dispatcher sounds robotic. Piper (offline neural TTS)
  is the upgrade path, behind the `Voice` interface in `src/engine/voice.ts`.
