---
name: soundcloud-release-packager
description: Scans SoundCloud catalogs (OAuth 2.1 PKCE or keyless __sc_hydration), filters original tracks from DJ sets/bootlegs/reposts, binary-matches local 24-bit WAV/FLAC masters and 3000x3000px RGB covers, sequences albums/EPs by Camelot key and BPM, and exports zero-hallucination DistroKid, Spotify Editorial (<=500 chars), and DE/EN Release-Kits.
argument-hint: "<demo|build|validate|serve|release-kit> [options]"
---

# SoundCloud-to-Spotify/DistroKid Release Packager & Zero-Hallucination Release-Kit

Never fabricates missing release facts (`isrc`, `upc`, `label`, `credits` stay `null` in `metadata.json` and are tracked under `## Offen` in `checkliste.md`).

```bash
node ./src/sc-cli.mjs demo --out ./release-packages
node ./src/sc-cli.mjs build --masters ./masters --profile-url https://soundcloud.com/your-artist
node ./src/cli.mjs release-kit generate ./examples/sample-release-brief.json --out ./release-packages/sample-kit
node ./src/cli.mjs release-kit validate ./release-packages/sample-kit
```

<!-- INVARIANT START -->
## Invariants

1. **Zero Metadata Hallucination:** Unspecified fields (`isrc`, `upc`, `label`, `credits`, `p_line`, `c_line`) are strictly set to `null` in `metadata.json` and listed under `## Offen` in `checkliste.md`.
2. **Hard Script-Counted Copy & Tag Limits:** Bilingual DE/EN descriptions strictly enforce `<= 200` (Kurz), `<= 500` (Mittel & Spotify Editorial Pitch), and `<= 1200` (Lang) chars; `tags.txt` contains `15–25` hashtag-free lines; social posts stay `<= 300` chars.
3. **Binary Lossless & Cover Verification:** Audio masters are verified via RIFF/WAVE and FLAC headers (`>= 44.1 kHz`, `>= 16-bit` lossless) with SHA-256 manifest hashes; cover art requires `1:1` square `>= 3000x3000 px` RGB. SoundCloud API sync defaults to `dryRun: true`.
<!-- INVARIANT END -->
