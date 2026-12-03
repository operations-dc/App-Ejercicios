# Mission soundtrack — local candidate handoff

State: READY_FOR_CONTROLLER_TESTS (implementation/files only; not a test pass or acceptance).

Worktree: `/Volumes/AgentData/Projects/Personal/App-Ejercicios/worktrees/mission-soundtrack-20261203`.

Immutable inputs read: `jobs/mission-soundtrack-20261203/contract.md` and `assets.json` in the parent project. The controller prepared binaries/mount guard. This worker did not run terminal commands, builds, tests, git, installs, external services or publication, and did not modify the approved MP3 files. Editor-reported syntax checks are not runtime evidence. Independent controller execution and Astra review remain required.

## Files

- `src/lib/music.js`: replaces the synthesizer backing with the three full approved local MP3s. Uses the shared context, decoded buffer cache (at most three tracks), full-file looping from offset zero, 350 ms linear source crossfades, quieter phase gains, mobility cap, persistent voice duck, abort/generation invalidation, bounded teardown, interruption/pagehide flush. No new AudioContext, dependency, persistent settings or oscillator fallback. A quiet short synthesized percussion buffer remains solely for the redoble.
- `src/screens/Session.jsx`: music lifecycle only; identifies steps by the existing stable steps array/session identity plus index, reconciles running state, remembers mode for visibility recovery and voice duck while other modes are selected. Clock, plan, navigation, announcements, beep calls, video and completion/persistence logic are unchanged.
- `vite.config.js`: adds MP3 to precache glob; retains the 3 MiB per-file ceiling.
- `README.md`: music behavior and title/author/source/CC0 credits.
- `tests/helpers/audio-mock.mjs`: removable context listeners, buffer duration/decode, and source start offset observation.
- `tests/unit/music.test.mjs`: tests the actual production engine and shuffle bag, including stable step/rest/round choices, backward navigation, phase/duck, bounded fades, cleanup, repeated start/stop, late fetch/decode, interruption/closed contexts, missing/invalid assets and explicit retry.
- `tests/unit/r1-fix.test.mjs`: retains beep assertions and observes the actual short redoble buffer, its bounded sample peaks, interrupted guard and cue cancellation rather than unused snare internals.
- `tests/check-dist.mjs`: requires all three exact MP3 names, approved byte lengths/SHA-256, public/build equality and precache membership.
- `tests/smoke/soundtrack.py`: new passive browser instrumentation and preflight for actual MP3 decode/loop playback/output signal, all three choices, phase/rest carry, backward/forward navigation, pause, modes, audio recovery and exit cleanup; offline asset checks.
- `tests/smoke/smoke.py`: invokes that preflight and verifies all three complete MP3s and actual engine playback after server shutdown/reload. Existing UI/data/video flow is retained.
- `tests/smoke/probes.py`, `probe_logic.py`, `test_probe_logic.py`: observe/classify the new buffer-based redoble as well as legacy triangle snares. R1 thresholds (including 2× digital peak and exactly three valid trials) are unchanged; R2/R3 logic is unchanged.
- `docs/mission-soundtrack-candidate.md`: this handoff.

## Selection policy

Prep consumes the first shuffle-bag choice; every subsequent work index consumes the next. Rest indices inherit their preceding work/prep choice. The three selections in every bag contain every track once; bag boundaries cannot repeat the previous track. Choices are filled in linear plan order and retained only in memory for this session. Thus manual Anterior/Siguiente restores each step's assigned track, repeated exId in a later round is a new choice, and pause/resume, same-step effects and StrictMode replay do not consume choices. Revisiting a step deliberately restores its existing assignment, not a new random selection. Modes off/propia continue to track the current step without loading or producing backing audio.

## Controller execution required

Run the full unit suite, not only music tests:

```sh
npm run test:unit
python3 -B -m unittest discover -s tests/smoke -p 'test_*.py' -v
```

Then build/check/smoke/probe each base separately (the second build replaces dist):

```sh
npm run build
node tests/check-dist.mjs --base /
python3 -B tests/smoke/smoke.py
python3 -B tests/smoke/probes.py all --trials 3

BASE_PATH=/App-Ejercicios/ npm run build
node tests/check-dist.mjs --base /App-Ejercicios/
python3 -B tests/smoke/smoke.py
python3 -B tests/smoke/probes.py all --trials 3
```

Use the existing authorized Chrome/Playwright environment; missing prerequisites are NOT_RUN, never a pass. No dependency installation or publishing is authorized by this handoff.

## Remaining limits

- No build, unit, browser, offline or R1 measurement result has been produced by this worker. No claim of passing QA or independent review.
- MP3 hashes/durations in assertions come from the approved asset manifest, not fresh binary inspection. The controller must execute the checker against the prepared files.
- Gapless-ish looping uses the entire decoded file. MP3 encoder padding, musical seam quality, relative volume and audibility of the quieter redoble need listening validation; no claim of sample-perfect musical seams.
- Chrome analyser measurements cannot validate Safari/iPhone audio interruptions, audioSession coexistence with Spotify/Apple Music, installed-PWA lifecycle, or perceived loudness. Test those on a real device before publication.
- A failed track remains silent with training controls unaffected; it is retried on explicit stop/start or a newly selected step, never by a retry timer. No remote source or synthesized backing fallback is used.
