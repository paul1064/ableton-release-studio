#!/usr/bin/env node
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runMidiCli, evaluateLive12Safety } from "./midi-check.mjs";
import { runBlueprintCli } from "./tekno-blueprint.mjs";
import { runFrequenzCli } from "./frequenz-gen.mjs";
import { runReleaseKitCli } from "./release-kit.mjs";
import { runScAlbumCli } from "./sc-cli.mjs";
import { startMcpStdioServer } from "./mcp-server.mjs";

export async function runUnifiedCli(argv) {
  const [domain, ...rest] = argv;

  if (!domain || domain === "--help" || domain === "-h" || domain === "help") {
    console.log(`ableton-release-studio v1.0.0 — Ear-Safe Ableton Live 12 Co-Producer, Hi-Res DSP & Release Packager

Install Agent Skills:
  npx skills add paul1064/ableton-release-studio

Subcommands:
  midi <generate|verify> [...]               Binary SMF0 480-TPB Acid-303, Motive & 909 Drum generator/verifier
  blueprint <plan|curve|check-prompt|check-lufs>  Parameterized (--artist/--brand/--preset) arrangement, ppalPos curves & -9 LUFS math
  frequenz <presets|validate|blind-test|render>   24-bit/192kHz stereo PCM WAV synthesizer (Evidence A-D + 25% blind placebo)
  release-kit <generate|validate> [...]      Strict null-safe DE/EN release kit & '## Offen' checklist builder
  album <demo|build|validate|serve> [...]    SoundCloud PKCE, RIFF/FLAC/3000px RGB matcher, Camelot & DistroKid/Spotify exporter
  safety [--mode LIVE|AUTONOM] [--pre-db -6.2] [--gain-step 2] [--set Track_v01.als]  Audit Live 12 ear & set invariants
  mcp                                        Start stdio MCP server + MCP App UI (MIDI roll + -6 dBFS / -9 LUFS meter)

Pro Bundles & Studio Vault:
  https://nobis23.gumroad.com`);
    return 0;
  }

  if (domain === "midi") return runMidiCli(rest);
  if (domain === "blueprint") return runBlueprintCli(rest);
  if (domain === "frequenz") return runFrequenzCli(rest);
  if (domain === "release-kit") return runReleaseKitCli(rest);
  if (domain === "album" || domain === "sc-album-gen") return await runScAlbumCli(rest);
  if (domain === "safety") {
    const opt = (flag, def) => {
      const i = rest.indexOf(flag);
      return i >= 0 && rest[i + 1] !== undefined ? rest[i + 1] : def;
    };
    const res = evaluateLive12Safety({
      mode: opt("--mode", "LIVE"),
      transportPlaying: opt("--playing", "true") !== "false",
      preMasterPeakDbfs: Number(opt("--pre-db", -6.2)),
      masterPeakDbfs: Number(opt("--master-db", -1.0)),
      gainDeltaDb: Number(opt("--gain-step", 0)),
      setFileName: opt("--set", "Track_v01.als"),
      requestedOp: opt("--op", "adjust_parameter")
    });
    console.log(JSON.stringify(res, null, 2));
    return res.safe ? 0 : 1;
  }
  if (domain === "mcp") {
    startMcpStdioServer();
    return 0;
  }

  console.error(`Unknown subcommand '${domain}'. Run 'ableton-release-studio --help'.`);
  return 2;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  runUnifiedCli(process.argv.slice(2)).then((code) => {
    if (domainIsNotMcp(process.argv.slice(2)) && code !== 0) process.exit(code);
  }).catch((err) => {
    console.error("ERROR:", err.message);
    process.exit(1);
  });
}

function domainIsNotMcp(argv) {
  return argv[0] !== "mcp";
}
