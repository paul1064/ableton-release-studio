#!/usr/bin/env node
// Deterministic Arrangement, 13-Point Organic Automation Curve, Suno Prompt Guard & -9 LUFS Limiter Calculator.
// Whitelabeled/parameterized via --artist, --brand, and --preset (e.g., examples/nobis23-preset.json).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export function loadBlueprintPreset(presetPath) {
  if (!presetPath) return {};
  const resolved = path.resolve(presetPath);
  return JSON.parse(fs.readFileSync(resolved, "utf8"));
}

export function generateTrackPlan({
  bpm = 180,
  bars = 277,
  key = "Bm",
  artist = "Studio Artist",
  brand = "Hybrid Tekno Werkbank",
  preset = null
} = {}) {
  const cfg = typeof preset === "string" ? loadBlueprintPreset(preset) : (preset || {});
  const tempo = Number(cfg.bpm ?? bpm);
  const totalBars = Number(cfg.bars ?? bars);
  const musicalKey = String(cfg.key ?? key);
  const resolvedArtist = String(cfg.artist ?? artist);
  const resolvedBrand = String(cfg.brand ?? brand);
  const renderBars = totalBars + 4; // +4 bars reverb/delay tail
  const durationMin = +((renderBars * 4) / tempo).toFixed(2);
  const errors = [];

  if (tempo < 140 || tempo > 210) errors.push(`BPM ${tempo} outside target range 140-210`);
  if (durationMin < 3 || durationMin > 10) {
    errors.push(`Duration ${durationMin} min (${renderBars} bars incl. tail) outside 3-10 min corridor`);
  }

  // 3+1 Yuga section architecture enforcing <= 5 simultaneous active tracks & phrase handoff breathing space
  const bIntro = 32;
  const bMain1 = 64;
  const bGap = 16;
  const bLeadSolo = 48;
  const bBuild = 32;
  const bPlateau = Math.max(32, totalBars - (bIntro + bMain1 + bGap + bLeadSolo + bBuild + 29));
  const bOutro = totalBars - (bIntro + bMain1 + bGap + bLeadSolo + bBuild + bPlateau);

  let cursor = 1;
  const sec = (name, len, tracks, note) => {
    const from = cursor;
    const to = cursor + len - 1;
    cursor += len;
    return { name, bars: `${from}-${to}`, lengthBars: len, activeTracks: tracks, activeCount: tracks.length, note };
  };

  const sections = [
    sec("Intro (Kickless)", bIntro, ["Motive", "Choir Texture", "Hats"], "Soft minor motive + low-pass darken before drop"),
    sec("Main 1 (Drive + Acid)", bMain1, ["Kick", "Bass", "Hats", "Acid", "Anchor Stab"], "3+1 Kick, Bass Variant A (x.25), Stab on 2 & 4"),
    sec("Breathing Space / Breakdown", bGap, ["Motive", "FM Texture"], "Kick & Acid muted — bare minor motive creates pull"),
    sec("Lead Ride (Track Handoff)", bLeadSolo, ["Kick", "Bass", "Hats", "Lead"], "Exponential run-up -> pre-peak dip -> 4-Q-A breakout"),
    sec("Build + Kick Gap", bBuild, ["Hard Motive", "Anchor Stab", "Hats"], "Final 8 bars kick muted, Stab +1 octave"),
    sec("Plateau / Finale (+1 Octave & Roar)", bPlateau, ["Kick", "Bass", "Sub Layer", "Hard Motive", "Acid"], "Low-mid roar (60-400 Hz) on beat 4 every 2nd bar"),
    sec("Outro (Deconstruct)", Math.max(8, bOutro), ["Kick", "Bass", "Hats"], "Strip elements progressively + 4-bar tail")
  ];

  const maxSimultaneous = Math.max(...sections.map((s) => s.activeCount));
  if (maxSimultaneous > 5) errors.push(`Maximum 5 simultaneous tracks allowed (found: ${maxSimultaneous})`);

  return {
    valid: errors.length === 0,
    errors,
    artist: resolvedArtist,
    brand: resolvedBrand,
    bpm: tempo,
    key: musicalKey,
    arrangementBars: totalBars,
    renderBarsWithTail: renderBars,
    durationMin,
    maxSimultaneousTracks: maxSimultaneous,
    kick16BarPattern: {
      bars1to3: "1, 2, 3, 4",
      bar4: "1, 2, 3, 4.125, 4.625",
      bars5to7: "1, 2, 3, 4",
      bar8: "silent (full-bar 3+1 expectation break)",
      bars9to11: "1, 2, 3, 4",
      bar12: "1, 2, 3, 4.125, 4.625, 4.75",
      bars13to15: "1, 2, 3, 4",
      bar16: "1, 1.75, 2.5 (rest silent, no snare roll cliché)"
    },
    bassVariantA: "Single note per beat at x.25 (~0.62 beats), Sidechain Kick Post-FX with 80 Hz HPF, Ratio 4:1, Auto Release On",
    reverseKickCues: [bIntro, bIntro + bMain1 + bGap, bIntro + bMain1 + bGap + bLeadSolo + bBuild],
    sections,
    ...(cfg.showcaseLinks ? { showcaseLinks: cfg.showcaseLinks } : {})
  };
}

export function generateOrganicCurve({ startBar = 129, bars = 44, min = 0.08, max = 0.88 } = {}) {
  const b0 = Number(startBar);
  const len = Math.max(8, Number(bars));
  const lo = Number(min);
  const hi = Number(max);
  const span = hi - lo;
  const round3 = (n) => Math.round(n * 1000) / 1000;

  const anchors = [
    [0.0, 0.0, "Start (Rest Floor)"],
    [0.12, 0.06, "Exponential Run-Up 1"],
    [0.24, 0.21, "Exponential Run-Up 2"],
    [0.32, 0.52, "Mid Crest"],
    [0.39, 0.28, "Pre-Peak Breath Dip"],
    [0.45, 0.44, "Re-Ascent"],
    [0.52, 0.96, "Main Breakout (4 Q A / Macro Peak)"],
    [0.60, 1.0, "Apex Crown"],
    [0.66, 0.78, "Stepped Plateau 1"],
    [0.78, 0.76, "Plateau Hold"],
    [0.84, 0.91, "Secondary Organic Surge"],
    [0.91, 0.84, "Settle"],
    [1.0, 0.82, "Phrase Boundary Handoff"]
  ];

  const points = anchors.map(([frac, norm, phase]) => {
    if (frac >= 1.0) {
      return {
        bar: b0 + len - 1,
        beat: 4.9,
        ppalPos: `${len}|4.9`,
        value: round3(lo + span * norm),
        phase
      };
    }
    const exactBeat = frac * len * 4;
    const barOffset = Math.floor(exactBeat / 4);
    const beatInBar = +(1 + (exactBeat % 4)).toFixed(2);
    return {
      bar: b0 + barOffset,
      beat: beatInBar,
      ppalPos: `${barOffset + 1}|${beatInBar}`,
      value: round3(lo + span * norm),
      phase
    };
  });

  return {
    startBar: b0,
    endBar: b0 + len,
    pointCount: points.length,
    ppalEnvelope: points.map((p) => `${p.ppalPos} ${p.value}`).join(" / "),
    points
  };
}

export function lintSunoPrompt(promptText) {
  const issues = [];
  const t = String(promptText ?? "");
  if (/\btekno\b/i.test(t)) {
    issues.push("Found 'tekno' in prompt -> always write 'techno' in Suno prompts to prevent Afrobeats misrouting");
  }
  if (/\b(chiptune|8-bit|8bit|afrobeat)\b/i.test(t)) {
    issues.push("Unwanted style contamination detected (chiptune/8-bit/afrobeats)");
  }
  if (/\b(psytrance|rolling 16th bass|triple bass)\b/i.test(t)) {
    issues.push("Psytrance triple-16th bass pattern detected (violates Bass Variant A)");
  }
  return issues;
}

export function evaluateLoudness({ lufs = -9.0, tp = -1.1, durationSec = 369, currentThresholdDb = -8.0 } = {}) {
  const iLufs = Number(lufs);
  const truePeak = Number(tp);
  const durMin = +(Number(durationSec) / 60).toFixed(2);
  const curThr = Number(currentThresholdDb);
  const issues = [];

  if (iLufs < -10 || iLufs > -8) issues.push(`Integrated LUFS ${iLufs} outside target corridor [-10, -8] LUFS`);
  if (truePeak > -1.0) issues.push(`True Peak ${truePeak} dBFS exceeds -1.0 dBFS ceiling`);
  if (durMin < 3 || durMin > 10) issues.push(`Duration ${durMin} min outside 3-10 min corridor`);

  const deltaLuToTarget = +(-9.0 - iLufs).toFixed(1);
  const recommendedThresholdDb = +(curThr - deltaLuToTarget).toFixed(1);

  return {
    ok: issues.length === 0,
    issues,
    measured: { lufs: iLufs, truePeakDbfs: truePeak, durationMin: durMin },
    limiterAdjustment: {
      currentThresholdDb: curThr,
      recommendedThresholdDb,
      ceilingOutputDb: -1.0
    }
  };
}

export function runBlueprintCli(argv) {
  const [cmd, ...args] = argv;
  if (!cmd || cmd === "--help" || cmd === "-h" || cmd === "help") {
    console.log(`Usage:
  tekno-blueprint.mjs plan [--bpm 180] [--bars 277] [--key Bm] [--artist "Studio Artist"] [--brand "Hybrid Tekno Werkbank"] [--preset examples/nobis23-preset.json]
  tekno-blueprint.mjs curve [--start-bar 129] [--bars 44] [--min 0.08] [--max 0.88]
  tekno-blueprint.mjs check-prompt "<prompt text>"
  tekno-blueprint.mjs check-lufs --lufs -9.1 --tp -1.1 --duration-sec 369 [--threshold -8]`);
    return 0;
  }

  const opt = (flag, def) => {
    const idx = args.indexOf(flag);
    return idx >= 0 && args[idx + 1] !== undefined ? args[idx + 1] : def;
  };

  if (cmd === "plan") {
    const res = generateTrackPlan({
      bpm: opt("--bpm", 180),
      bars: opt("--bars", 277),
      key: opt("--key", "Bm"),
      artist: opt("--artist", "Studio Artist"),
      brand: opt("--brand", "Hybrid Tekno Werkbank"),
      preset: opt("--preset", null)
    });
    console.log(JSON.stringify(res, null, 2));
    return res.valid ? 0 : 1;
  }
  if (cmd === "curve") {
    const res = generateOrganicCurve({
      startBar: opt("--start-bar", 129),
      bars: opt("--bars", 44),
      min: opt("--min", 0.08),
      max: opt("--max", 0.88)
    });
    console.log(JSON.stringify(res, null, 2));
    return 0;
  }
  if (cmd === "check-prompt") {
    const text = args.join(" ");
    if (!text) {
      console.error('Usage: tekno-blueprint.mjs check-prompt "<prompt>"');
      return 2;
    }
    const issues = lintSunoPrompt(text);
    for (const i of issues) console.error("PROMPT-ERROR: " + i);
    if (!issues.length) console.log("check-prompt ok: Suno prompt rules satisfied");
    return issues.length ? 1 : 0;
  }
  if (cmd === "check-lufs") {
    const res = evaluateLoudness({
      lufs: opt("--lufs", -9),
      tp: opt("--tp", -1.1),
      durationSec: opt("--duration-sec", 369),
      currentThresholdDb: opt("--threshold", -8)
    });
    console.log(JSON.stringify(res, null, 2));
    return res.ok ? 0 : 1;
  }
  console.error("Usage: tekno-blueprint.mjs <plan|curve|check-prompt|check-lufs> [...]");
  return 2;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  process.exit(runBlueprintCli(process.argv.slice(2)));
}
