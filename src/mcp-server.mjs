#!/usr/bin/env node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";
import { evaluateLive12Safety, generatePattern, verifyMidiBuffer } from "./midi-check.mjs";
import { evaluateLoudness, generateOrganicCurve, generateTrackPlan, lintSunoPrompt } from "./tekno-blueprint.mjs";
import { CURATED_PRESETS, createBlindPlaceboSchedule, render24BitStereoWav, validatePreset } from "./frequenz-gen.mjs";
import { buildReleaseKit, validateReleaseKit } from "./release-kit.mjs";
import { createDemoCatalogAndMasters } from "./demo-fixture.mjs";
import { parseHydrationOrExportPayload } from "./soundcloud-client.mjs";
import { classifyCatalog } from "./original-detector.mjs";
import { matchTracksToLocalMasters, scanLocalMastersDirectory } from "./local-matcher.mjs";
import { generateAlbumProposals } from "./album-seo-engine.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROTOCOL_DEFAULT = "2025-03-26";
export const APP_URI = "ui://ableton-release-studio/app.html";

const UI_INLINE_META = {
  ui: { resourceUri: APP_URI }
};

const UI_PANE_META = {
  "com.google.antigravity/ui": {
    entrypoints: [
      { title: "Ableton Release Studio", type: "aux_pane" },
      { title: "Ableton Release Studio", type: "global" }
    ]
  },
  ui: { resourceUri: APP_URI }
};

export const RESOURCES = [
  {
    _meta: { ui: { prefersBorder: false } },
    description: "Interactive MIDI Piano Roll, 13-point ppalPos Organic Automation Curve & Ear-Safe -6 dBFS / -9 LUFS Studio Meter.",
    mimeType: "text/html;profile=mcp-app",
    name: "Ableton Release Studio UI",
    uri: APP_URI
  }
];

// Deterministically sorted tool definitions (Cache Hygiene Rule #3)
export const TOOLS = [
  {
    _meta: UI_INLINE_META,
    description: "Scans a SoundCloud hydration/JSON payload (or runs built-in 24-bit WAV + 3000px RGB demo when omitted), filters original tracks, matches lossless masters, and builds Camelot-sequenced Spotify/DistroKid album proposals.",
    inputSchema: {
      additionalProperties: false,
      properties: {
        artist: { description: "Optional artist name override.", type: "string" },
        masters_dir: { description: "Optional local directory containing WAV/FLAC masters and 3000px RGB cover.", type: "string" },
        payload: { description: "Optional SoundCloud JSON export or __sc_hydration HTML string. Omit to run synthetic demo.", type: "string" }
      },
      type: "object"
    },
    name: "ars_album_audit"
  },
  {
    _meta: UI_INLINE_META,
    description: "Validates Evidence Grade A-D psychoacoustic presets, generates a 25% blind placebo trial schedule, or synthesizes a 24-bit stereo Hi-Res WAV (44.1-192 kHz, <= -3 dBFS headroom).",
    inputSchema: {
      additionalProperties: false,
      properties: {
        beat_hz: { description: "Modulation/beat frequency in Hz (0-120; binaural requires <= 35 Hz).", type: "number" },
        blind_trials: { description: "If set (>=4), generates a 25% blind placebo control schedule.", type: "number" },
        carrier_hz: { description: "Carrier frequency in Hz (50-1200).", type: "number" },
        evidence_grade: { description: "Mandatory evidence grade A, B, C, or D.", enum: ["A", "B", "C", "D"], type: "string" },
        mode: { description: "Synthesis mode: bin, iso, or both.", enum: ["bin", "both", "iso"], type: "string" },
        noise: { description: "Noise bed: off, pink, or brown.", enum: ["brown", "off", "pink"], type: "string" },
        out_wav: { description: "Optional output path to write 24-bit stereo WAV file.", type: "string" },
        preset_id: { description: "Optional curated preset id (gamma40, breath_coherence, alpha_rest, schumann_phi, control).", type: "string" },
        sample_rate: { description: "Sample rate: 44100, 48000, 96000, or 192000.", enum: [44100, 48000, 96000, 192000], type: "number" },
        seconds: { description: "Render duration in seconds (default 2).", type: "number" }
      },
      type: "object"
    },
    name: "ars_frequenz_lab"
  },
  {
    _meta: UI_INLINE_META,
    description: "Audits Ableton Live 12 ear/speaker safety (-6 dBFS pre-master headroom, max +6 dB gain jump while playing, non-destructive _vNN.als versioning) and calculates exact Master Limiter threshold for -9.0 LUFS / -1.0 dBFS True Peak.",
    inputSchema: {
      additionalProperties: false,
      properties: {
        current_threshold_db: { description: "Current Ableton Limiter threshold in dB (default -8.0).", type: "number" },
        duration_sec: { description: "Track duration in seconds (target 180-600s).", type: "number" },
        gain_delta_db: { description: "Proposed gain jump in dB while transport is running (max +6.0 dB).", type: "number" },
        lufs: { description: "Measured integrated loudness in LUFS (target [-10, -8], center -9.0).", type: "number" },
        mode: { description: "Session mode: LIVE or AUTONOM.", enum: ["AUTONOM", "LIVE"], type: "string" },
        pre_master_peak_dbfs: { description: "Measured pre-master peak in dBFS (recommended <= -6.0 dBFS).", type: "number" },
        set_file_name: { description: "Current Ableton set filename (must match <Track>_vNN.als).", type: "string" },
        true_peak_dbfs: { description: "Measured True Peak in dBFS (limit <= -1.0 dBFS).", type: "number" }
      },
      type: "object"
    },
    name: "ars_loudness_safety_gate"
  },
  {
    _meta: UI_INLINE_META,
    description: "Generates and binary-verifies an SMF0 480-TPB MIDI clip (acid with 20-tick legato slides & >=115 velocity accents, motive, or 909/GM drums) and renders it in the MCP App Piano Roll.",
    inputSchema: {
      additionalProperties: false,
      properties: {
        bars: { description: "Number of 4/4 bars (default 2).", type: "number" },
        bpm: { description: "Tempo in BPM (default 175).", type: "number" },
        out_file: { description: "Optional path to write the verified .mid binary file.", type: "string" },
        root: { description: "Root MIDI note (default 41 = F1 for acid, 60 = C3 for motive).", type: "number" },
        seed: { description: "Deterministic PRNG seed (default 7).", type: "number" },
        type: { description: "Pattern family: acid [30..66], motive [48..84], or drums [35..81].", enum: ["acid", "drums", "motive"], type: "string" }
      },
      type: "object"
    },
    name: "ars_midi_generate"
  },
  {
    description: "Generates and validates a strict zero-hallucination DE/EN Release-Kit (missing ISRC/UPC/Label set to null and listed under '## Offen' in checkliste.md; hard character limits).",
    inputSchema: {
      additionalProperties: false,
      properties: {
        artist: { description: "Primary artist name.", type: "string" },
        bpm: { description: "Track BPM.", type: "number" },
        genre: { description: "Primary genre.", type: "string" },
        isrc: { description: "Existing ISRC or omit to keep null + Offen.", type: "string" },
        key: { description: "Musical key.", type: "string" },
        mood_de: { description: "Short German mood line.", type: "string" },
        mood_en: { description: "Short English mood line.", type: "string" },
        out_dir: { description: "Target directory for the generated release kit.", type: "string" },
        title: { description: "Track or release title.", type: "string" },
        upc: { description: "Existing UPC or omit to keep null + Offen.", type: "string" }
      },
      required: ["artist", "title"],
      type: "object"
    },
    name: "ars_release_kit"
  },
  {
    _meta: UI_PANE_META,
    description: "Opens the interactive Ableton Release Studio dashboard (MIDI Piano Roll + 13-point ppalPos Organic Curve + -6 dBFS / -9 LUFS Loudness & Live 12 Safety Meter). All arguments optional.",
    inputSchema: {
      additionalProperties: false,
      properties: {
        artist: { description: "Optional artist label (default 'Studio Artist').", type: "string" },
        bpm: { description: "Optional BPM (default 180).", type: "number" },
        lufs: { description: "Optional measured LUFS (default -9.1).", type: "number" },
        midi_type: { description: "Optional MIDI pattern preview: acid, motive, or drums.", enum: ["acid", "drums", "motive"], type: "string" }
      },
      type: "object"
    },
    name: "ars_studio_dashboard"
  },
  {
    _meta: UI_INLINE_META,
    description: "Generates a parameterized (--artist/--brand) 3+1 Yuga arrangement plan (<=5 simultaneous tracks), 13-point Producer-Pal (ppalPos) organic automation curve, and optional Suno prompt lint.",
    inputSchema: {
      additionalProperties: false,
      properties: {
        artist: { description: "Artist name (default 'Studio Artist').", type: "string" },
        bars: { description: "Arrangement length in bars (default 277).", type: "number" },
        bpm: { description: "Tempo in BPM (140-210, default 180).", type: "number" },
        brand: { description: "Studio/template brand label.", type: "string" },
        curve_bars: { description: "Automation curve length in bars (default 44).", type: "number" },
        curve_start_bar: { description: "Automation curve start bar (default 129).", type: "number" },
        key: { description: "Musical key (default 'Bm').", type: "string" },
        preset_path: { description: "Optional JSON preset path (e.g. examples/nobis23-preset.json).", type: "string" },
        suno_prompt: { description: "Optional Suno prompt string to lint for 'tekno'->Afrobeats & triple-bass traps.", type: "string" }
      },
      type: "object"
    },
    name: "ars_tekno_blueprint"
  }
];

function buildDefaultSnapshot(args = {}) {
  const type = args.midi_type || "acid";
  const bpm = Number(args.bpm || 180);
  const root = type === "motive" ? 60 : type === "drums" ? 36 : 41;
  const buf = generatePattern({ type, bars: 2, bpm, root, seed: 7 });
  const midi = verifyMidiBuffer(buf, type);
  const plan = generateTrackPlan({
    bpm,
    bars: 277,
    key: "Bm",
    artist: args.artist || "Studio Artist",
    brand: "Ableton Release Studio"
  });
  const curve = generateOrganicCurve({ startBar: 129, bars: 44, min: 0.08, max: 0.88 });
  const loudness = evaluateLoudness({
    lufs: Number(args.lufs ?? -9.1),
    tp: -1.1,
    durationSec: 369,
    currentThresholdDb: -8.0
  });
  const safety = evaluateLive12Safety({
    mode: "LIVE",
    transportPlaying: true,
    preMasterPeakDbfs: -6.2,
    masterPeakDbfs: -1.1,
    gainDeltaDb: 1.5,
    setFileName: "Warehouse_Session_v01.als"
  });

  return {
    view: "dashboard",
    midi: {
      type,
      bpm,
      bars: midi.bars,
      totalTicks: midi.totalTicks,
      noteCount: midi.noteCount,
      errors: midi.errors,
      noteSpans: midi.noteSpans
    },
    plan,
    curve,
    loudness,
    safety
  };
}

export async function handleJsonRpcMessage(msg) {
  if (!msg || msg.jsonrpc !== "2.0") {
    return {
      error: { code: -32600, message: "Invalid JSON-RPC 2.0 message" },
      id: msg?.id ?? null,
      jsonrpc: "2.0"
    };
  }

  if (msg.id === undefined) {
    return null;
  }

  try {
    if (msg.method === "initialize") {
      const requestedVersion = msg.params?.protocolVersion;
      const supported = ["2024-11-05", "2025-03-26", "2025-06-18"];
      const negotiated = supported.includes(requestedVersion) ? requestedVersion : PROTOCOL_DEFAULT;
      return {
        id: msg.id,
        jsonrpc: "2.0",
        result: {
          capabilities: {
            resources: {},
            tools: {}
          },
          protocolVersion: negotiated,
          serverInfo: {
            name: "ableton-release-studio",
            version: "1.0.0"
          }
        }
      };
    }

    if (msg.method === "ping") {
      return { id: msg.id, jsonrpc: "2.0", result: {} };
    }

    if (msg.method === "resources/list") {
      return {
        id: msg.id,
        jsonrpc: "2.0",
        result: { resources: RESOURCES }
      };
    }

    if (msg.method === "resources/read") {
      const uri = msg.params?.uri;
      if (uri !== APP_URI) {
        return {
          error: { code: -32602, message: `Unknown resource URI: ${uri}` },
          id: msg.id,
          jsonrpc: "2.0"
        };
      }
      const html = fs.readFileSync(path.join(__dirname, "mcp-app.html"), "utf8");
      return {
        id: msg.id,
        jsonrpc: "2.0",
        result: {
          contents: [
            {
              _meta: { ui: { prefersBorder: false } },
              mimeType: "text/html;profile=mcp-app",
              text: html,
              uri: APP_URI
            }
          ]
        }
      };
    }

    if (msg.method === "tools/list") {
      return {
        id: msg.id,
        jsonrpc: "2.0",
        result: { tools: TOOLS }
      };
    }

    if (msg.method === "tools/call") {
      const toolName = msg.params?.name;
      const args = msg.params?.arguments || {};
      let structured;

      if (toolName === "ars_studio_dashboard") {
        structured = buildDefaultSnapshot(args);
      } else if (toolName === "ars_midi_generate") {
        const type = args.type || "acid";
        const bars = Number(args.bars || 2);
        const bpm = Number(args.bpm || 175);
        const root = Number(args.root ?? (type === "motive" ? 60 : type === "drums" ? 36 : 41));
        const seed = Number(args.seed ?? 7);
        const buf = generatePattern({ type, bars, bpm, root, seed });
        if (args.out_file) {
          const outPath = path.resolve(args.out_file);
          fs.mkdirSync(path.dirname(outPath), { recursive: true });
          fs.writeFileSync(outPath, buf);
        }
        const verified = verifyMidiBuffer(buf, type);
        const base = buildDefaultSnapshot({ bpm, midi_type: type });
        structured = {
          ...base,
          view: "midi",
          midi: {
            type,
            bpm,
            bars: verified.bars,
            totalTicks: verified.totalTicks,
            noteCount: verified.noteCount,
            errors: verified.errors,
            outFile: args.out_file ? path.resolve(args.out_file) : null,
            noteSpans: verified.noteSpans
          }
        };
      } else if (toolName === "ars_loudness_safety_gate") {
        const loudness = evaluateLoudness({
          lufs: args.lufs ?? -9.1,
          tp: args.true_peak_dbfs ?? -1.1,
          durationSec: args.duration_sec ?? 369,
          currentThresholdDb: args.current_threshold_db ?? -8.0
        });
        const safety = evaluateLive12Safety({
          mode: args.mode || "LIVE",
          preMasterPeakDbfs: args.pre_master_peak_dbfs ?? -6.2,
          masterPeakDbfs: args.true_peak_dbfs ?? -1.1,
          gainDeltaDb: args.gain_delta_db ?? 0,
          setFileName: args.set_file_name || "Track_v01.als"
        });
        const base = buildDefaultSnapshot();
        structured = { ...base, view: "loudness", loudness, safety };
      } else if (toolName === "ars_tekno_blueprint") {
        const plan = generateTrackPlan({
          bpm: args.bpm ?? 180,
          bars: args.bars ?? 277,
          key: args.key || "Bm",
          artist: args.artist || "Studio Artist",
          brand: args.brand || "Hybrid Tekno Werkbank",
          preset: args.preset_path || null
        });
        const curve = generateOrganicCurve({
          startBar: args.curve_start_bar ?? 129,
          bars: args.curve_bars ?? 44
        });
        const promptIssues = args.suno_prompt ? lintSunoPrompt(args.suno_prompt) : [];
        const base = buildDefaultSnapshot({ bpm: plan.bpm, artist: plan.artist });
        structured = { ...base, view: "blueprint", plan, curve, promptIssues };
      } else if (toolName === "ars_frequenz_lab") {
        const basePreset = CURATED_PRESETS.find((p) => p.id === (args.preset_id || "gamma40")) || CURATED_PRESETS[0];
        const candidate = {
          carrierHz: args.carrier_hz ?? basePreset.carrierHz,
          beatHz: args.beat_hz ?? basePreset.beatHz,
          mode: args.mode ?? basePreset.mode,
          noise: args.noise ?? basePreset.noise,
          evidenceGrade: args.evidence_grade ?? basePreset.evidenceGrade
        };
        const validationErrors = validatePreset(candidate);
        const blindSchedule = args.blind_trials
          ? createBlindPlaceboSchedule({ activePresetId: basePreset.id, trials: args.blind_trials })
          : null;
        let wavSummary = null;
        if (validationErrors.length === 0) {
          const rendered = render24BitStereoWav({
            carrierHz: candidate.carrierHz,
            beatHz: candidate.beatHz,
            mode: candidate.mode,
            noise: candidate.noise,
            seconds: Math.min(10, Number(args.seconds || 1)),
            sampleRate: Number(args.sample_rate || 48000),
            fadeSec: 0.25
          });
          if (args.out_wav) {
            const outWav = path.resolve(args.out_wav);
            fs.mkdirSync(path.dirname(outWav), { recursive: true });
            fs.writeFileSync(outWav, rendered.buffer);
          }
          wavSummary = {
            sampleRate: rendered.sampleRate,
            bitDepth: rendered.bitDepth,
            channels: rendered.channels,
            peakDbfs: rendered.peakDbfs,
            bytes: rendered.buffer.length,
            outWav: args.out_wav ? path.resolve(args.out_wav) : null
          };
        }
        const snap = buildDefaultSnapshot();
        structured = { ...snap, view: "frequenz", candidate, validationErrors, blindSchedule, wavSummary };
      } else if (toolName === "ars_release_kit") {
        const outDir = args.out_dir
          ? path.resolve(args.out_dir)
          : fs.mkdtempSync(path.join(os.tmpdir(), "ars-rk-"));
        const built = buildReleaseKit(args, outDir);
        const errors = validateReleaseKit(built.dir);
        structured = {
          dir: built.dir,
          openFieldsInChecklist: built.missing,
          validationErrors: errors,
          ready: errors.length === 0
        };
      } else if (toolName === "ars_album_audit") {
        let catalog;
        let mastersScan = null;
        let tmpCleanup = null;
        if (args.payload) {
          catalog = parseHydrationOrExportPayload(args.payload);
          if (args.masters_dir) mastersScan = scanLocalMastersDirectory(args.masters_dir);
        } else {
          tmpCleanup = fs.mkdtempSync(path.join(os.tmpdir(), "ars-mcp-demo-"));
          const demo = createDemoCatalogAndMasters(tmpCleanup, { artistUsername: args.artist || "StudioArtist" });
          catalog = parseHydrationOrExportPayload(JSON.stringify(demo.rawSoundCloudPayload));
          mastersScan = scanLocalMastersDirectory(demo.mastersDir);
        }
        const classified = classifyCatalog(catalog.tracks, { accountUsername: catalog.account.username });
        const matched = mastersScan
          ? matchTracksToLocalMasters(classified.originals, mastersScan.audioMasters)
          : classified.originals;
        const proposals = generateAlbumProposals(matched, { artistName: args.artist || catalog.account.username });
        if (tmpCleanup) fs.rmSync(tmpCleanup, { recursive: true, force: true });
        const snap = buildDefaultSnapshot({ artist: args.artist || catalog.account.username });
        structured = {
          ...snap,
          view: "album",
          albumSummary: {
            account: catalog.account.username,
            totalScanned: catalog.tracks.length,
            originals: classified.originals.length,
            excluded: classified.excluded.length,
            proposals: proposals.map((p) => ({
              title: p.title,
              releaseType: p.releaseType,
              trackCount: p.trackCount,
              bpmSpan: p.bpmSpan,
              matchedLosslessCount: p.matchedLosslessCount,
              spotifyEditorialPitch: p.spotifyEditorialPitch
            }))
          }
        };
      } else {
        return {
          error: { code: -32601, message: `Unknown tool: ${toolName}` },
          id: msg.id,
          jsonrpc: "2.0"
        };
      }

      return {
        id: msg.id,
        jsonrpc: "2.0",
        result: {
          content: [{ text: JSON.stringify(structured, null, 2), type: "text" }],
          isError: false,
          structuredContent: structured
        }
      };
    }

    return {
      error: { code: -32601, message: `Method not found: ${msg.method}` },
      id: msg.id,
      jsonrpc: "2.0"
    };
  } catch (err) {
    return {
      id: msg.id,
      jsonrpc: "2.0",
      result: {
        content: [{ text: JSON.stringify({ error: err.message }, null, 2), type: "text" }],
        isError: true
      }
    };
  }
}

export function startMcpStdioServer() {
  const rl = readline.createInterface({ input: process.stdin, terminal: false });
  let queue = Promise.resolve();
  rl.on("line", (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    queue = queue.then(async () => {
      try {
        const parsed = JSON.parse(trimmed);
        const response = await handleJsonRpcMessage(parsed);
        if (response) process.stdout.write(`${JSON.stringify(response)}\n`);
      } catch (err) {
        process.stdout.write(
          `${JSON.stringify({
            error: { code: -32700, message: `Parse error: ${err.message}` },
            id: null,
            jsonrpc: "2.0"
          })}\n`
        );
      }
    });
  });
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  startMcpStdioServer();
}
