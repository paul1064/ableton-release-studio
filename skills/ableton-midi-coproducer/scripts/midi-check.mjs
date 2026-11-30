#!/usr/bin/env node
// Binary Standard-MIDI Generator & Verifier (SMF Format 0, 480 TPB) for Acid-303 lines, Motives & GM/909 Drums
// + Ableton Live 12 Ear-Safety & Non-Destructive Set Invariants.
//   node midi-check.mjs generate --type acid|motive|drums --bars 2 --bpm 160 --root 41 --seed 1 --out a.mid
//   node midi-check.mjs verify <a.mid> [b.mid ...] [--type acid|motive|drums]
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const TPB = 480;
export const BAR_TICKS = TPB * 4; // 4/4 bar = 1920 ticks
export const RANGES = { acid: [30, 66], motive: [48, 84], drums: [35, 81] };
const MINOR_OFFSETS = [0, 2, 3, 5, 7, 8, 10, 12];

export const LIVE12_SAFETY_INVARIANTS = {
  maxMasterCeilingDb: 0.0,
  recommendedPreMasterHeadroomDbfs: -6.0,
  maxLiveGainStepDb: 6.0,
  versioningPattern: "<TrackName>_vNN.als",
  protectedLiveTransportOps: ["delete_track", "change_tempo", "stop_transport_unprompted"]
};

/**
 * Audits an Ableton Live 12 session mutation or gain/headroom snapshot against ear/speaker & set safety rules.
 */
export function evaluateLive12Safety({
  mode = "LIVE",
  transportPlaying = true,
  preMasterPeakDbfs = -6.2,
  masterPeakDbfs = -1.0,
  gainDeltaDb = 0,
  masterLimiterActive = true,
  setFileName = "Session_v01.als",
  requestedOp = "adjust_parameter"
} = {}) {
  const issues = [];
  if (Number(masterPeakDbfs) > LIVE12_SAFETY_INVARIANTS.maxMasterCeilingDb) {
    issues.push(`Master peak (${masterPeakDbfs} dBFS) exceeds 0.0 dBFS ceiling`);
  }
  if (Number(preMasterPeakDbfs) > -3.0) {
    issues.push(`Pre-master peak (${preMasterPeakDbfs} dBFS) lacks safe headroom (target <= -6.0 dBFS, hard warn > -3.0 dBFS)`);
  }
  if (!masterLimiterActive) {
    issues.push("Master Limiter must remain enabled during agent-assisted sessions");
  }
  if (transportPlaying && Number(gainDeltaDb) > LIVE12_SAFETY_INVARIANTS.maxLiveGainStepDb) {
    issues.push(`Gain jump (+${gainDeltaDb} dB) exceeds +6.0 dB limit while transport is playing`);
  }
  if (mode === "LIVE" && transportPlaying && LIVE12_SAFETY_INVARIANTS.protectedLiveTransportOps.includes(requestedOp)) {
    issues.push(`Operation '${requestedOp}' is blocked in LIVE mode while transport is running`);
  }
  if (/tekno\s*vorlage/i.test(String(setFileName)) || !/_v\d{2,}[_a-z0-9-]*\.als$/i.test(String(setFileName))) {
    issues.push(`Set '${setFileName}' must be saved as non-destructive versioned copy (<Track>_vNN.als) before structural edits`);
  }
  return {
    safe: issues.length === 0,
    mode,
    issues,
    invariants: LIVE12_SAFETY_INVARIANTS
  };
}

function writeVarLen(val) {
  const bytes = [val & 0x7f];
  let v = val >>> 7;
  while (v > 0) {
    bytes.unshift((v & 0x7f) | 0x80);
    v >>>= 7;
  }
  return Buffer.from(bytes);
}

function readVarLen(buf, offset) {
  let val = 0;
  let i = offset;
  while (i < buf.length) {
    const b = buf[i++];
    val = (val << 7) | (b & 0x7f);
    if ((b & 0x80) === 0) break;
  }
  return [val, i];
}

export function buildMidiBuffer({ events, totalTicks, bpm = 160 }) {
  const sorted = [...events].sort((a, b) => a.tick - b.tick || (a.type === "on" ? -1 : 1));
  const chunks = [];
  const usPerBeat = Math.round(60_000_000 / bpm);
  chunks.push(Buffer.from([0x00, 0xff, 0x51, 0x03, (usPerBeat >> 16) & 0xff, (usPerBeat >> 8) & 0xff, usPerBeat & 0xff]));

  let lastTick = 0;
  for (const ev of sorted) {
    const delta = Math.max(0, ev.tick - lastTick);
    lastTick = ev.tick;
    const status = ev.type === "on" ? 0x90 : 0x80;
    chunks.push(writeVarLen(delta), Buffer.from([status, ev.pitch & 0x7f, ev.vel & 0x7f]));
  }
  const endDelta = Math.max(0, totalTicks - lastTick);
  chunks.push(writeVarLen(endDelta), Buffer.from([0xff, 0x2f, 0x00]));

  const trackData = Buffer.concat(chunks);
  const header = Buffer.alloc(14);
  header.write("MThd", 0);
  header.writeUInt32BE(6, 4);
  header.writeUInt16BE(0, 8);
  header.writeUInt16BE(1, 10);
  header.writeUInt16BE(TPB, 12);

  const trkHead = Buffer.alloc(8);
  trkHead.write("MTrk", 0);
  trkHead.writeUInt32BE(trackData.length, 4);
  return Buffer.concat([header, trkHead, trackData]);
}

export function generatePattern({ type = "acid", bars = 2, bpm = 160, root = 41, seed = 1 } = {}) {
  const totalTicks = bars * BAR_TICKS;
  const stepTicks = TPB / 4; // 16th = 120 ticks
  const steps = bars * 16;
  const events = [];
  let s = seed >>> 0 || 1;
  const rand = () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 0xffffffff;
  };

  for (let i = 0; i < steps; i++) {
    if (rand() < 0.22 && i > 0) continue;
    const start = i * stepTicks;
    let pitch;
    let vel;
    let dur;
    if (type === "drums") {
      pitch = i % 4 === 0 ? 36 : i % 4 === 2 ? 46 : 42;
      vel = i % 4 === 0 ? 122 : 95;
      dur = 60;
    } else {
      const deg = MINOR_OFFSETS[Math.floor(rand() * MINOR_OFFSETS.length)];
      const oct = type === "acid" ? (rand() < 0.35 ? 12 : 0) : 12;
      const [lo, hi] = RANGES[type] ?? RANGES.acid;
      pitch = Math.min(hi, Math.max(lo, root + deg + oct));
      const isAccent = rand() < 0.3;
      const isSlide = type === "acid" && i < steps - 1 && rand() < 0.25;
      vel = isAccent ? 120 : 88;
      dur = isSlide ? stepTicks + 20 : stepTicks - 15;
      if (start + dur > totalTicks) dur = totalTicks - start;
    }
    events.push({ tick: start, type: "on", pitch, vel });
    events.push({ tick: start + dur, type: "off", pitch, vel: 0 });
  }
  return buildMidiBuffer({ events, totalTicks, bpm });
}

/**
 * Parses and binary-verifies an SMF0 buffer, returning note spans for piano-roll UI + strict invariant checks.
 */
export function verifyMidiBuffer(buf, type = "acid") {
  const errors = [];
  if (!Buffer.isBuffer(buf) || buf.length < 22 || buf.toString("ascii", 0, 4) !== "MThd") {
    return { errors: ["Invalid MThd MIDI header"], signature: "", noteSpans: [] };
  }
  const tpb = buf.readUInt16BE(12);
  const trkLen = buf.readUInt32BE(18);
  let pos = 22;
  const endPos = Math.min(buf.length, 22 + trkLen);
  let tick = 0;
  let bpm = 160;
  const active = new Map();
  const openQueue = new Map();
  const notes = [];
  const noteSpans = [];

  while (pos < endPos) {
    const [delta, nextPos] = readVarLen(buf, pos);
    tick += delta;
    pos = nextPos;
    const status = buf[pos++];
    if (status === 0xff) {
      const metaType = buf[pos++];
      const [len, p2] = readVarLen(buf, pos);
      if (metaType === 0x51 && len === 3 && p2 + 3 <= buf.length) {
        const us = (buf[p2] << 16) | (buf[p2 + 1] << 8) | buf[p2 + 2];
        if (us > 0) bpm = Math.round(60_000_000 / us);
      }
      pos = p2 + len;
      if (metaType === 0x2f) break;
    } else if ((status & 0xf0) === 0x90) {
      const pitch = buf[pos++];
      const vel = buf[pos++];
      if (vel > 0) {
        active.set(pitch, (active.get(pitch) ?? 0) + 1);
        if (!openQueue.has(pitch)) openQueue.set(pitch, []);
        openQueue.get(pitch).push({ startTick: tick, pitch, vel });
        notes.push(`${tick}:${pitch}:${vel}`);
      } else {
        active.set(pitch, (active.get(pitch) ?? 1) - 1);
        const q = openQueue.get(pitch);
        if (q?.length) {
          const on = q.shift();
          noteSpans.push({ ...on, endTick: tick, durTicks: tick - on.startTick });
        }
      }
    } else if ((status & 0xf0) === 0x80) {
      const pitch = buf[pos++];
      pos++;
      const c = (active.get(pitch) ?? 0) - 1;
      if (c < 0) errors.push(`Note-Off without Note-On for pitch ${pitch} @ tick ${tick}`);
      active.set(pitch, Math.max(0, c));
      const q = openQueue.get(pitch);
      if (q?.length) {
        const on = q.shift();
        noteSpans.push({ ...on, endTick: tick, durTicks: tick - on.startTick });
      }
    } else {
      errors.push(`Unknown MIDI status byte 0x${status.toString(16)}`);
      break;
    }
  }

  const barTicks = tpb * 4;
  if (tick === 0 || tick % barTicks !== 0) {
    errors.push(`Total length ${tick} ticks is not an exact multiple of a 4/4 bar (${barTicks})`);
  }
  for (const [pitch, count] of active) {
    if (count > 0) errors.push(`Hanging note (missing Note-Off) for pitch ${pitch}`);
  }
  const [lo, hi] = RANGES[type] ?? RANGES.acid;
  for (const n of notes) {
    const pitch = +n.split(":")[1];
    if (pitch < lo || pitch > hi) errors.push(`Note ${pitch} outside ${type} range [${lo}..${hi}]`);
  }
  if (!notes.length) errors.push("MIDI buffer contains zero notes");

  noteSpans.sort((a, b) => a.startTick - b.startTick || a.pitch - b.pitch);
  const enrichedSpans = noteSpans.map((sp, idx) => {
    const next = noteSpans[idx + 1];
    const isSlide = Boolean(next && sp.endTick > next.startTick);
    return {
      ...sp,
      isAccent: sp.vel >= 115,
      isSlide
    };
  });

  return {
    errors,
    tpb,
    bpm,
    bars: barTicks > 0 ? tick / barTicks : 0,
    totalTicks: tick,
    noteCount: notes.length,
    signature: notes.join("|"),
    noteSpans: enrichedSpans
  };
}

export function runMidiCli(argv) {
  const [cmd, ...rest] = argv;
  if (!cmd || cmd === "--help" || cmd === "-h" || cmd === "help") {
    console.log(`Usage:
  midi-check.mjs generate [--type acid|motive|drums] [--bars 2] [--bpm 160] [--root 41] [--seed 1] [--out pattern.mid]
  midi-check.mjs verify <a.mid> [b.mid ...] [--type acid|motive|drums]`);
    return 0;
  }
  const take = (k, d) => {
    const i = rest.indexOf("--" + k);
    return i < 0 ? d : rest.splice(i, 2)[1];
  };
  if (cmd === "generate") {
    const type = take("type", "acid");
    const bars = +take("bars", 2);
    const bpm = +take("bpm", 160);
    const root = +take("root", 41);
    const seed = +take("seed", 1);
    const out = take("out", "pattern.mid");
    const buf = generatePattern({ type, bars, bpm, root, seed });
    fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
    fs.writeFileSync(out, buf);
    const v = verifyMidiBuffer(buf, type);
    console.log(`MIDI generated: ${out} (${v.noteCount} notes, ${v.totalTicks} ticks, errors=${v.errors.length})`);
    return v.errors.length ? 1 : 0;
  }
  if (cmd === "verify" && rest.length) {
    const type = take("type", "acid");
    const sigs = new Map();
    const allErrors = [];
    for (const f of rest) {
      const v = verifyMidiBuffer(fs.readFileSync(f), type);
      for (const e of v.errors) allErrors.push(`${f}: ${e}`);
      if (sigs.has(v.signature)) allErrors.push(`${f}: duplicate note sequence matching ${sigs.get(v.signature)}`);
      else sigs.set(v.signature, f);
    }
    for (const e of allErrors) console.error("ERROR  " + e);
    console.log(`verified=${rest.length}  errors=${allErrors.length}`);
    return allErrors.length ? 1 : 0;
  }
  console.error("Usage: midi-check.mjs <generate|verify> [...]");
  return 2;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  process.exit(runMidiCli(process.argv.slice(2)));
}
