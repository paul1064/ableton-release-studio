#!/usr/bin/env node
// Generates and binary-verifies 8 unique 180-BPM Acid/Tribe/Motive/909/Bridge showcase MIDI stems.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { BAR_TICKS, TPB, buildMidiBuffer, verifyMidiBuffer } from "../src/midi-check.mjs";

function addNote(events, bar, beat, durBeats, pitch, vel) {
  const start = Math.round(((bar - 1) * 4 + (beat - 1)) * TPB);
  const dur = Math.max(30, Math.round(durBeats * TPB));
  events.push({ tick: start, type: "on", pitch, vel });
  events.push({ tick: start + dur, type: "off", pitch, vel: 0 });
}

function addNoteTicks(events, startTick, durTicks, pitch, vel) {
  events.push({ tick: startTick, type: "on", pitch, vel });
  events.push({ tick: startTick + durTicks, type: "off", pitch, vel: 0 });
}

export function generateShowcaseMidiSuite(outDir = fs.mkdtempSync(path.join(os.tmpdir(), "ars-showcase-midi-"))) {
  fs.mkdirSync(outDir, { recursive: true });
  const bpm = 180;
  const specs = [];

  // 1. 01_tribe_bass_303.mid (acid [30..66], 8 bars, legato slides + accents >= 115)
  {
    const events = [];
    const sections = [
      [1, 2, 40, 42, 43, 47, 52],
      [3, 4, 47, 49, 50, 54, 59],
      [5, 6, 43, 45, 47, 50, 55],
      [7, 8, 42, 43, 47, 48, 54]
    ];
    for (const [b1, b2, r, s2, s3, s5, oct] of sections) {
      for (const b of [b1, b2]) {
        const base = (b - 1) * BAR_TICKS;
        addNoteTicks(events, base + 240, 220, r, 102);
        addNoteTicks(events, base + 360, 140, r, 118);
        addNoteTicks(events, base + 480, 105, s2, 92);
        addNoteTicks(events, base + 720, 220, s3, 104);
        addNoteTicks(events, base + 960, 140, s5, 120);
        addNoteTicks(events, base + 1200, 220, r, 104);
        if (b === b2) {
          addNoteTicks(events, base + 1560, 140, r, 96);
          addNoteTicks(events, base + 1680, 220, oct, 122);
        } else {
          addNoteTicks(events, base + 1560, 140, s2, 94);
          addNoteTicks(events, base + 1680, 220, r, 106);
        }
      }
    }
    specs.push(["01_tribe_bass_303.mid", "acid", buildMidiBuffer({ events, totalTicks: 8 * BAR_TICKS, bpm })]);
  }

  // 2. 02_hook_drop_motive.mid (motive [48..84], 8 bars)
  {
    const events = [];
    for (const offset of [0, 4]) {
      addNote(events, 1 + offset, 1, 0.25, 52, 114);
      addNote(events, 1 + offset, 1.75, 0.25, 52, 114);
      addNote(events, 1 + offset, 2.5, 0.25, 55, 114);
      addNote(events, 1 + offset, 3.5, 0.25, 59, 114);
      addNote(events, 1 + offset, 4.25, 0.25, 54, 114);
      addNote(events, 2 + offset, 1, 0.5, 64, 118);
      addNote(events, 2 + offset, 2.5, 0.25, 67, 110);
      addNote(events, 2 + offset, 3.5, 0.25, 59, 110);
      addNote(events, 2 + offset, 4.25, 0.25, 60, 110);
      addNote(events, 3 + offset, 1, 0.25, 52, 114);
      addNote(events, 3 + offset, 1.75, 0.25, 52, 114);
      addNote(events, 3 + offset, 2.5, 0.25, 55, 114);
      addNote(events, 3 + offset, 3.5, 0.25, 60, 114);
      addNote(events, 3 + offset, 4.25, 0.25, 59, 114);
      addNote(events, 4 + offset, 1, 0.5, 54, 120);
      addNote(events, 4 + offset, 2.5, 0.5, 60, 120);
      addNote(events, 4 + offset, 3.5, 0.5, 66, 120);
      if (offset === 0) addNote(events, 4 + offset, 4.5, 0.5, 66, 120);
    }
    specs.push(["02_hook_drop_motive.mid", "motive", buildMidiBuffer({ events, totalTicks: 8 * BAR_TICKS, bpm })]);
  }

  // 3. 03_triplet_break_arp.mid (motive [48..84], 8 bars)
  {
    const events = [];
    const seq = [64, 67, 71, 66, 72, 71];
    const tripTicks = TPB / 3;
    for (let i = 0; i < 90; i++) {
      const start = i * tripTicks;
      addNoteTicks(events, start, tripTicks - 10, seq[i % seq.length], i >= 84 ? 116 : 98);
    }
    specs.push(["03_triplet_break_arp.mid", "motive", buildMidiBuffer({ events, totalTicks: 8 * BAR_TICKS, bpm })]);
  }

  // 4. 04_909_top_drop.mid (drums [35..81], 16 bars)
  {
    const events = [];
    for (let b = 1; b <= 16; b++) {
      if (b === 8 || b === 16) {
        addNote(events, b, 3, 0.25, 47, 114);
        addNote(events, b, 3.5, 0.25, 45, 114);
        addNote(events, b, 4, 0.25, 44, 114);
        addNote(events, b, 4.25, 0.2, 38, 114);
        addNote(events, b, 4.5, 0.2, 38, 114);
        addNote(events, b, 4.75, 0.2, 38, 114);
        continue;
      }
      for (let step = 0; step < 16; step++) {
        addNote(events, b, 1 + step * 0.25, 0.2, 42, [92, 52, 74, 52][step % 4]);
      }
      for (let q = 1; q <= 4; q++) {
        addNote(events, b, q, 0.4, 50, 88);
        addNote(events, b, q + 0.5, 0.4, 46, 108);
      }
      addNote(events, b, 2, 0.4, 39, 112);
      addNote(events, b, 4, 0.4, 39, 112);
      addNote(events, b, 2, 0.4, 38, 100);
      addNote(events, b, 4, 0.4, 38, 100);
    }
    addNote(events, 1, 1, 0.5, 48, 110);
    addNote(events, 9, 1, 0.5, 48, 110);
    specs.push(["04_909_top_drop.mid", "drums", buildMidiBuffer({ events, totalTicks: 16 * BAR_TICKS, bpm })]);
  }

  // 5. 05_bridge_bass_runup.mid (acid [30..66], 8 bars)
  {
    const ev = [];
    for (const [b, p, v] of [[1, 47, 72], [2, 47, 78], [3, 43, 82], [4, 43, 88], [5, 40, 92], [6, 40, 96], [7, 42, 102]]) {
      for (const bt of [1.5, 2.5, 3.5]) addNote(ev, b, bt, 0.45, p, v);
      if (b % 2 === 0) {
        addNote(ev, b, 4.25, 0.22, p, v - 6);
        addNote(ev, b, 4.5, 0.45, p + 12, Math.min(118, v + 12));
      } else {
        addNote(ev, b, 4.5, 0.45, p, v + 4);
      }
    }
    addNote(ev, 8, 1.5, 0.52, 42, 108);
    addNote(ev, 8, 2.0, 0.45, 54, 116);
    addNote(ev, 8, 2.5, 0.45, 42, 112);
    specs.push(["05_bridge_bass_runup.mid", "acid", buildMidiBuffer({ events: ev, totalTicks: 8 * BAR_TICKS, bpm })]);
  }

  // 6. 06_bridge_polyrhythm_lead.mid (motive [48..84], 16 bars)
  {
    const ev = [];
    const grid3g4 = [[0, 1.0], [0, 2.5], [0, 4.0], [1, 1.5], [1, 3.0], [1, 4.5], [2, 2.0], [2, 3.5]];
    grid3g4.forEach(([bo, bt], idx) => addNote(ev, 1 + bo, bt, 0.25, idx % 2 === 0 ? 54 : 60, 96 - idx * 2));
    addNote(ev, 4, 1.0, 0.5, 59, 92);
    addNote(ev, 4, 3.5, 0.5, 66, 88);
    const mutPitches = [54, 59, 55, 54, 52, 55, 59, 54];
    grid3g4.forEach(([bo, bt], idx) => addNote(ev, 5 + bo, bt, 0.25, mutPitches[idx], 94 + idx * 2));
    addNote(ev, 8, 1.0, 0.75, 52, 98);
    for (const base of [9, 11]) {
      addNote(ev, base, 1.0, 0.25, 52, 100);
      addNote(ev, base, 2.5, 0.25, 55, 102);
      addNote(ev, base, 3.5, 0.25, 59, 106);
      addNote(ev, base + 1, 2.5, 0.25, 60, 104);
      addNote(ev, base + 1, 3.5, 0.25, 64, 110);
      addNote(ev, base + 1, 4.25, 0.25, 66, 112);
    }
    for (let b = 13; b <= 15; b++) {
      const v = 102 + (b - 13) * 6;
      addNote(ev, b, 1.0, 0.25, 52, v);
      addNote(ev, b, 2.5, 0.25, 59, v + 2);
      addNote(ev, b, 4.0, 0.25, 64, v + 6);
    }
    addNote(ev, 16, 1.0, 0.5, 64, 116);
    addNote(ev, 16, 2.0, 0.5, 66, 120);
    specs.push(["06_bridge_polyrhythm_lead.mid", "motive", buildMidiBuffer({ events: ev, totalTicks: 16 * BAR_TICKS, bpm })]);
  }

  // 7. 07_bridge_pad_breath.mid (acid [30..66], 16 bars)
  {
    const ev = [];
    addNote(ev, 1, 1.0, 12.0, 59, 88);
    addNote(ev, 5, 1.0, 12.0, 66, 90);
    addNote(ev, 9, 1.0, 12.0, 64, 92);
    addNote(ev, 13, 1.0, 14.0, 66, 96);
    specs.push(["07_bridge_pad_breath.mid", "acid", buildMidiBuffer({ events: ev, totalTicks: 16 * BAR_TICKS, bpm })]);
  }

  // 8. 08_bridge_909_tribal_roll.mid (drums [35..81], 16 bars)
  {
    const ev = [];
    for (let b = 3; b <= 8; b++) {
      addNote(ev, b, 2.5, 0.25, 37, 52 + b * 2);
      addNote(ev, b, 4.25, 0.25, 37, 48 + b * 2);
      if (b >= 5) {
        addNote(ev, b, 1.75, 0.25, 44, 58 + b * 2);
        addNote(ev, b, 3.5, 0.25, 45, 56 + b * 2);
      }
    }
    for (let b = 9; b <= 15; b++) {
      const baseVel = 36 + (b - 9) * 5;
      for (let s = 0; s < 16; s++) {
        addNote(ev, b, 1 + s * 0.25, 0.2, 42, Math.min(82, baseVel + (s % 4 === 0 ? 12 : 0)));
      }
      addNote(ev, b, 2.5, 0.25, 37, 68);
    }
    for (let s = 0; s < 8; s++) addNote(ev, 16, 1 + s * 0.25, 0.2, 38, 72 + s * 6);
    addNote(ev, 16, 3.0, 0.25, 39, 112);
    addNote(ev, 16, 4.5, 0.25, 37, 104);
    specs.push(["08_bridge_909_tribal_roll.mid", "drums", buildMidiBuffer({ events: ev, totalTicks: 16 * BAR_TICKS, bpm })]);
  }

  const sigs = new Map();
  const results = [];
  for (const [fileName, type, buf] of specs) {
    const fullPath = path.join(outDir, fileName);
    fs.writeFileSync(fullPath, buf);
    const v = verifyMidiBuffer(buf, type);
    const duplicateOf = sigs.get(v.signature) || null;
    sigs.set(v.signature, fileName);
    results.push({
      fileName,
      type,
      bars: v.bars,
      noteCount: v.noteCount,
      errors: duplicateOf ? [...v.errors, `Duplicate of ${duplicateOf}`] : v.errors
    });
  }

  return {
    outDir,
    stemCount: results.length,
    allValid: results.every((r) => r.errors.length === 0),
    stems: results
  };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  const outIdx = process.argv.indexOf("--out");
  const outDir = outIdx >= 0 && process.argv[outIdx + 1]
    ? path.resolve(process.argv[outIdx + 1])
    : path.join(os.tmpdir(), "ars-showcase-midi");
  const summary = generateShowcaseMidiSuite(outDir);
  console.log(JSON.stringify(summary, null, 2));
  process.exit(summary.allValid ? 0 : 1);
}
