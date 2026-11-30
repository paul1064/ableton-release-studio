---
name: frequenz-labor-builder
description: Builds, validates, and synthesizes evidence-graded (A-D) psychoacoustic audio presets and phase-accurate 24-bit / 44.1-192 kHz stereo PCM WAV beds (binaural, click-free raised-cosine isochronic, Schumann 7.83 Hz, Phi ratios, 40 Hz gamma, Voss-McCartney pink/brown noise) with mandatory cleartext transcripts and 25% blind placebo trial scheduling.
argument-hint: "<presets|validate|blind-test|render> [options]"
---

# Frequenz-Labor Builder (Evidence Grade A–D & 24-Bit/192kHz WAV)

Separates measured acoustics and peer-reviewed study designs from mathematical/aesthetic traditions without making medical or therapeutic claims.

```bash
node ./src/cli.mjs frequenz presets
node ./src/cli.mjs frequenz blind-test --preset gamma40 --trials 8
node ./src/cli.mjs frequenz render --preset schumann_phi --seconds 5 --rate 192000 --out ./schumann_24bit.wav
```

<!-- INVARIANT START -->
## Invariants

1. **Mandatory Evidence Grade (`A–D`):** Every preset declares `A` (replicated controlled studies, e.g. 40 Hz ASSR), `B` (small-sample controlled studies, e.g. 0.1 Hz breath pacing), `C` (psychoacoustically plausible, mixed clinical results), or `D` (mathematical/aesthetic tradition, e.g. Phi/Solfeggio). Zero medical claims.
2. **Psychoacoustic & Hearing Safety:** Binaural beats above `35 Hz` split into separate tones — enforce `iso` or `both` with click-free raised-cosine envelopes above `35 Hz`; enforce `>= 2 s` fade ramps and `<= -3.0 dBFS` peak ceiling.
3. **100% Transcript Transparency & 25% Blind Placebo:** Spoken/affirmation layers require a visible cleartext `transcript` and block ultrasonic carriers `> 16 kHz`; blind self-tests include a `25%` unmodulated `0 Hz` placebo control schedule.
<!-- INVARIANT END -->
