#!/usr/bin/env node
// Evidence-Graded (A-D) Psychoacoustic Validator, 25% Blind Placebo Scheduler & 24-Bit/192kHz Stereo PCM WAV Synthesizer.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const PHI = (1 + Math.sqrt(5)) / 2;

export const CURATED_PRESETS = [
  {
    id: "gamma40",
    name: "Gamma 40 Focus",
    mode: "iso",
    carrierHz: 220,
    beatHz: 40,
    noise: "pink",
    evidenceGrade: "A",
    rationale: "40 Hz amplitude modulation (ASSR/attention studies); uses click-free raised-cosine isochronic pulses above 35 Hz."
  },
  {
    id: "breath_coherence",
    name: "Breath Coherence 0.1 Hz",
    mode: "iso",
    carrierHz: 174,
    beatHz: 0.1,
    noise: "brown",
    evidenceGrade: "B",
    rationale: "6 breaths/minute (0.1 Hz HRV resonance pacing investigated in controlled small-sample studies)."
  },
  {
    id: "alpha_rest",
    name: "Alpha Rest 10 Hz",
    mode: "bin",
    carrierHz: 200,
    beatHz: 10,
    noise: "pink",
    evidenceGrade: "C",
    rationale: "10 Hz binaural beat (requires stereo headphones; mixed clinical effect sizes)."
  },
  {
    id: "schumann_phi",
    name: "Schumann x Phi (12.67 Hz)",
    mode: "both",
    carrierHz: 220,
    beatHz: +(7.83 * PHI).toFixed(3),
    noise: "pink",
    evidenceGrade: "D",
    rationale: "Mathematical-aesthetic 7.83 Hz x Phi ratio without clinical efficacy claims; designed for blind self-testing."
  },
  {
    id: "control",
    name: "Blind Placebo Control (0 Hz Beat)",
    mode: "bin",
    carrierHz: 220,
    beatHz: 0,
    noise: "pink",
    evidenceGrade: "A",
    rationale: "Unmodulated carrier + noise bed control for 25% blind placebo trials against expectation bias."
  }
];

export function validatePreset(p) {
  const errors = [];
  if (!p || typeof p !== "object") return ["Missing preset object"];
  if (!["A", "B", "C", "D"].includes(p.evidenceGrade)) {
    errors.push("Required field 'evidenceGrade' must be A, B, C, or D");
  }
  const carrier = Number(p.carrierHz ?? 0);
  const beat = Number(p.beatHz ?? -1);
  if (carrier < 50 || carrier > 1200) errors.push(`carrierHz (${carrier}) outside safe range 50-1200 Hz`);
  if (beat < 0 || beat > 120) errors.push(`beatHz (${beat}) outside range 0-120 Hz`);
  if (p.mode === "bin" && beat > 35) {
    errors.push(`Binaural beat (${beat} Hz) > 35 Hz splits into separate tones psychoacoustically — use 'iso' or 'both'`);
  }
  if (p.subliminal) {
    if (!String(p.transcript || "").trim()) {
      errors.push("Spoken/affirmation layer without visible cleartext 'transcript' is blocked");
    }
    if (Number(p.subliminalCarrierHz || 0) > 16000) {
      errors.push("Ultrasonic/high-frequency carrier >16 kHz blocked (tweeter & hearing safety)");
    }
  }
  if (p.fadeSec !== undefined && Number(p.fadeSec) < 2) {
    errors.push("Fade-in/out ramp ('fadeSec') must be at least 2 seconds");
  }
  return errors;
}

/**
 * Generates a deterministic blind-test trial schedule with an exact 25% placebo control rate.
 */
export function createBlindPlaceboSchedule({ activePresetId = "gamma40", trials = 8, seed = 42 } = {}) {
  const n = Math.max(4, Number(trials));
  const controlCount = Math.max(1, Math.round(n * 0.25));
  const activePreset = CURATED_PRESETS.find((p) => p.id === activePresetId) ?? CURATED_PRESETS[0];
  const controlPreset = CURATED_PRESETS.find((p) => p.id === "control");

  const deck = [];
  for (let i = 0; i < n; i++) {
    const isPlacebo = i < controlCount;
    deck.push({
      isPlacebo,
      presetId: isPlacebo ? controlPreset.id : activePreset.id,
      carrierHz: activePreset.carrierHz,
      beatHz: isPlacebo ? 0 : activePreset.beatHz,
      mode: isPlacebo ? "bin" : activePreset.mode,
      noise: activePreset.noise,
      evidenceGrade: activePreset.evidenceGrade
    });
  }

  let s = (Number(seed) >>> 0) || 1;
  const rand = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0xffffffff;
  };
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }

  return {
    totalTrials: n,
    placeboTrials: controlCount,
    placeboRatio: +(controlCount / n).toFixed(3),
    activePresetId: activePreset.id,
    safetyNotice: "Headphones required for binaural modes. Do not use while driving or if prone to photosensitive/auditory seizures.",
    trials: deck.map((item, idx) => ({
      trialNumber: idx + 1,
      blindLabel: `Trial #${idx + 1}`,
      ...item
    }))
  };
}

export function render24BitStereoWav({
  carrierHz = 200,
  beatHz = 7.83,
  mode = "both",
  noise = "pink",
  seconds = 4,
  sampleRate = 48000,
  fadeSec = 2
} = {}) {
  const sr = Number(sampleRate);
  if (![44100, 48000, 96000, 192000].includes(sr)) {
    throw new Error(`Unsupported sampleRate ${sr} (allowed: 44100, 48000, 96000, 192000)`);
  }
  const dur = Math.max(0.5, Number(seconds));
  const frames = Math.floor(sr * dur);
  const channels = 2;
  const bytesPerSample = 3; // 24-bit PCM
  const dataSize = frames * channels * bytesPerSample;
  const buf = Buffer.alloc(44 + dataSize);

  buf.write("RIFF", 0);
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write("WAVE", 8);
  buf.write("fmt ", 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(channels, 22);
  buf.writeUInt32LE(sr, 24);
  buf.writeUInt32LE(sr * channels * bytesPerSample, 28);
  buf.writeUInt16LE(channels * bytesPerSample, 32);
  buf.writeUInt16LE(24, 34);
  buf.write("data", 36);
  buf.writeUInt32LE(dataSize, 40);

  const useBin = (mode === "bin" || mode === "both") && beatHz > 0;
  const useIso = (mode === "iso" || mode === "both") && beatHz > 0;
  const fL = useBin ? carrierHz - beatHz / 2 : carrierHz;
  const fR = useBin ? carrierHz + beatHz / 2 : carrierHz;
  const effFade = Math.min(dur / 2, Math.max(0.05, Number(fadeSec)));
  const ceiling = Math.pow(10, -3 / 20); // -3.0 dBFS

  let seed = 2342369;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return (seed / 0xffffffff) * 2 - 1;
  };
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  let brown = 0;

  let peak = 0;
  let offset = 44;
  for (let i = 0; i < frames; i++) {
    const t = i / sr;
    let env = 1;
    if (t < effFade) env = t / effFade;
    else if (dur - t < effFade) env = Math.max(0, (dur - t) / effFade);

    const isoMod = useIso ? 0.5 - 0.5 * Math.cos(2 * Math.PI * beatHz * t) : 1.0;
    const mixIso = mode === "both" ? 0.35 + 0.65 * isoMod : isoMod;

    let nVal = 0;
    if (noise === "pink") {
      const w = rand();
      b0 = 0.99765 * b0 + w * 0.099046;
      b1 = 0.96300 * b1 + w * 0.2965164;
      b2 = 0.57000 * b2 + w * 1.0526913;
      nVal = (b0 + b1 + b2 + w * 0.1848) * 0.04;
    } else if (noise === "brown") {
      const w = rand();
      brown = (brown + 0.02 * w) / 1.02;
      nVal = brown * 0.18;
    }

    const sL = (Math.sin(2 * Math.PI * fL * t) * 0.55 * mixIso + nVal) * env * ceiling;
    const sR = (Math.sin(2 * Math.PI * fR * t) * 0.55 * mixIso + nVal) * env * ceiling;

    for (const s of [sL, sR]) {
      const clamped = Math.max(-0.999999, Math.min(0.999999, s));
      peak = Math.max(peak, Math.abs(clamped));
      const int24 = Math.round(clamped * 8388607);
      const u24 = int24 < 0 ? int24 + 0x1000000 : int24;
      buf[offset] = u24 & 0xff;
      buf[offset + 1] = (u24 >> 8) & 0xff;
      buf[offset + 2] = (u24 >> 16) & 0xff;
      offset += 3;
    }
  }

  const peakDbfs = peak > 0 ? +(20 * Math.log10(peak)).toFixed(2) : -120;
  return { buffer: buf, sampleRate: sr, channels, bitDepth: 24, frames, peakDbfs };
}

export function runFrequenzCli(argv) {
  const [cmd, ...args] = argv;
  if (!cmd || cmd === "--help" || cmd === "-h" || cmd === "help") {
    console.log(`Usage:
  frequenz-gen.mjs presets
  frequenz-gen.mjs validate <preset.json>
  frequenz-gen.mjs blind-test [--preset gamma40] [--trials 8] [--seed 42]
  frequenz-gen.mjs render [--preset <id> | --carrier 200 --beat 7.83 --mode both] [--noise off|pink|brown] [--seconds 5] [--rate 48000|96000|192000] --out <file.wav>`);
    return 0;
  }

  const opt = (flag, def) => {
    const idx = args.indexOf(flag);
    return idx >= 0 && args[idx + 1] !== undefined ? args[idx + 1] : def;
  };

  if (cmd === "presets") {
    console.log(JSON.stringify(CURATED_PRESETS, null, 2));
    return 0;
  }
  if (cmd === "blind-test") {
    const schedule = createBlindPlaceboSchedule({
      activePresetId: opt("--preset", "gamma40"),
      trials: opt("--trials", 8),
      seed: opt("--seed", 42)
    });
    console.log(JSON.stringify(schedule, null, 2));
    return 0;
  }
  if (cmd === "validate") {
    const target = args.find((a) => !a.startsWith("--"));
    if (!target || !fs.existsSync(target)) {
      console.error("Usage: frequenz-gen.mjs validate <preset.json>");
      return 2;
    }
    const errs = validatePreset(JSON.parse(fs.readFileSync(target, "utf8")));
    for (const e of errs) console.error("PRESET-ERROR: " + e);
    if (!errs.length) console.log("validate ok: preset satisfies evidence & safety rules");
    return errs.length ? 1 : 0;
  }
  if (cmd === "render") {
    const out = opt("--out", "");
    if (!out) {
      console.error("Usage: frequenz-gen.mjs render [--preset <id>] [--seconds 5] [--rate 48000] --out <file.wav>");
      return 2;
    }
    const presetId = opt("--preset", "");
    const base = CURATED_PRESETS.find((p) => p.id === presetId) || {};
    const res = render24BitStereoWav({
      carrierHz: Number(opt("--carrier", base.carrierHz ?? 200)),
      beatHz: Number(opt("--beat", base.beatHz ?? 7.83)),
      mode: opt("--mode", base.mode ?? "both"),
      noise: opt("--noise", base.noise ?? "pink"),
      seconds: Number(opt("--seconds", 5)),
      sampleRate: Number(opt("--rate", 48000))
    });
    fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
    fs.writeFileSync(out, res.buffer);
    console.log(
      JSON.stringify(
        {
          out: path.resolve(out),
          bytes: res.buffer.length,
          sampleRate: res.sampleRate,
          bitDepth: res.bitDepth,
          peakDbfs: res.peakDbfs
        },
        null,
        2
      )
    );
    return 0;
  }
  console.error("Usage: frequenz-gen.mjs <presets|validate|blind-test|render> [...]");
  return 2;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  process.exit(runFrequenzCli(process.argv.slice(2)));
}
