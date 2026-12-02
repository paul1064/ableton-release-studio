---
name: tekno-werkbank
description: "Parameterized Hybrid & Acid Tekno arrangement, automation, and mastering blueprint for Ableton Live 12 and Producer Pal (ppalPos): 3+1 Yuga section rule, <=5 simultaneous active tracks with breathing handoffs, Bass Variant A (80 Hz sidechain HPF), 13-point organic EQ Eight/Pigments automation curves, Suno techno-vs-tekno prompt guard, and -9.0 LUFS / -1.0 dBFS True Peak limiter math."
argument-hint: "<plan|curve|check-prompt|check-lufs> [--artist <name>] [--brand <label>] [--preset <json>]"
---

# Hybrid Tekno Werkbank (Arrangement, Organic Curves & -9 LUFS Gate)

Deterministic arrangement and automation engine parameterized via `--artist`, `--brand`, and `--preset` (see `examples/nobis23-preset.json` for a 180 BPM showcase).

```bash
node ./src/cli.mjs blueprint plan --bpm 180 --bars 277 --key Bm --artist "Studio Artist"
node ./src/cli.mjs blueprint plan --preset ./examples/nobis23-preset.json
node ./src/cli.mjs blueprint curve --start-bar 129 --bars 44 --min 0.08 --max 0.88
node ./src/cli.mjs blueprint check-prompt "hypnotic underground techno, 180 BPM, B minor, acid 303"
node ./src/cli.mjs blueprint check-lufs --lufs -9.1 --tp -1.1 --duration-sec 369 --threshold -8
```

<!-- INVARIANT START -->
## Invariants

1. **Radical Minimalism & Phrase Handoff:** Never exceed **5 simultaneously active tracks** in any section; separate high-energy drops with 8–16 bars of stripped breathing space rather than stacking loops endlessly.
2. **Bass Variant A & Prompt Hygiene:** Single offbeat/x.25 bass note per beat with 80 Hz sidechain HPF (`Ratio 4:1`, `Auto Release On`) — never psytrance triple-16th bass; write `techno` (never `tekno`) in Suno prompts to avoid Afrobeats misrouting.
3. **Club Master Corridor:** Integrated loudness `-10.0 to -8.0 LUFS` (center `-9.0 LUFS`), True Peak `<= -1.0 dBFS`, runtime `3–10 min` including a 4-bar reverb/delay tail.
<!-- INVARIANT END -->
