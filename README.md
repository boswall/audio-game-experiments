# Manor (audio prototype)

```sh
npm install
npm run dev          # open http://localhost:5173 in Chrome, put headphones on
```

Pick options on the start screen, then press Enter or any controller button.

| Experiment | Tests |
|---|---|
| `baseline` | Focus and manage workers, plus a steward who reports on request (RB / Y) and calls out changes. |

**Sticks:** One stick (default: the right stick focuses, and RT/LT act on the focused area) or Two sticks
(the left stick selects an area while held, with a "tink" from it; the right stick focuses).
Your head never turns.

**Layouts:** Diagonal (the default) or Front arc. Pick one on the start screen.

**Common controls:** hold D-pad ↑ to fast-forward. D-pad ↓ marks a moment for the playtest log.
Back toggles the blindfold. Start pauses.

**Playtesting:** mark moments as you play, then tell Claude about the session. Logs land in `playtests/`.

See `CLAUDE.md` for the architecture and how to add experiments.

## Licence

Code: MIT (see `LICENSE`). Sounds in `public/sounds/`: CC0, credited in `public/sounds/CREDITS.md`.
