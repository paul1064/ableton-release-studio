---
name: ableton-midi-coproducer
description: Ear-safe Ableton Live 12 studio co-producer (LIVE jam vs. AUTONOM 4-wave mode) and zero-dependency binary SMF0 MIDI generator/verifier for Acid-303 lines (legato slides & velocity accents >= 115), minor motives, and 909/GM drum racks. Enforces -6 dBFS pre-master headroom, max +6 dB live gain jumps, non-destructive _vNN.als versioning, and binary bar/Note-Off/range/duplicate checks.
argument-hint: "<generate|verify> [options]"
---

# Ableton MIDI Co-Producer & Live 12 Safety Gate

You cannot hear audio directly: **never claim a mix "sounds great" without citing measured dBFS/LUFS/tick values, protect studio monitors and ears at all times, and binary-verify every `.mid` file before delivery.**

```bash
node ./src/cli.mjs midi generate --type acid --bars 2 --bpm 175 --root 41 --out ./acid_01.mid
node ./src/cli.mjs midi verify ./acid_01.mid --type acid
node ./src/cli.mjs safety --mode LIVE --pre-db -6.2 --gain-step 2.0 --set Track_v01.als
```

<!-- INVARIANT START -->
## Invariants

1. **Ear & Monitor Protection:** Master never exceeds `0.0 dBFS`, Master Limiter stays active, pre-master peak targets `<= -6.0 dBFS` headroom, and no single parameter jump exceeds `+6.0 dB` while transport is running.
2. **Non-Destructive Live 12 Set Hygiene:** Always save a versioned copy (`<Track>_vNN.als`) before structural edits; in `LIVE` mode with transport running, never delete tracks, change tempo, or stop transport unprompted. Verify Live 12 track/device identifiers via read-back before writing parameters.
3. **Binary SMF0 Verification:** Every generated `.mid` file must pass `midi-check.mjs`: exact 4/4 bar-multiple length (`1920` ticks @ `480` TPB), zero hanging notes (every Note-On paired with Note-Off before EOF), pitch strictly inside target range (`acid` `30..66`, `motive` `48..84`, `drums` `35..81`), and zero duplicate note sequences across stems.
<!-- INVARIANT END -->
