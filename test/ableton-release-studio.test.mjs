import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, it } from "node:test";
import {
  CURATED_PRESETS,
  buildMidiBuffer,
  buildReleaseKit,
  classifyCatalog,
  classifyReleaseFormat,
  cleanTrackTitle,
  createBlindPlaceboSchedule,
  createDemoCatalogAndMasters,
  createPkceAuthRequest,
  createStudioServer,
  evaluateLive12Safety,
  evaluateLoudness,
  exportAlbumReleasePackage,
  fetchAuthenticatedCatalog,
  formatSoundCloudTagList,
  generateAlbumProposals,
  generateOrganicCurve,
  generatePattern,
  generateTrackPlan,
  inspectAudioMaster,
  inspectCoverArt,
  lintSunoPrompt,
  matchTracksToLocalMasters,
  parseHydrationOrExportPayload,
  parseSoundCloudTagList,
  render24BitStereoWav,
  scanLocalMastersDirectory,
  syncAlbumToSoundCloud,
  toCamelotKey,
  validateAlbumReleasePackage,
  validatePreset,
  validateReleaseKit,
  verifyMidiBuffer,
  writeSyntheticPngHeader,
  writeSyntheticWav
} from "../src/index.mjs";
import { APP_URI, TOOLS, handleJsonRpcMessage } from "../src/mcp-server.mjs";
import { generateShowcaseMidiSuite } from "../examples/generate-showcase-midis.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");

const tempDirs = [];
function makeTmpDir(prefix = "ars-test-") {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(d);
  return d;
}

afterEach(() => {
  while (tempDirs.length) {
    fs.rmSync(tempDirs.pop(), { recursive: true, force: true });
  }
});

describe("1. Binary SMF0 MIDI Generator, Verifier, 8-Stem Showcase & Live 12 Safety", () => {
  it("generates bar-accurate Acid, Motive, and Drum SMF0 MIDIs with zero hanging notes", () => {
    for (const [type, root] of [["acid", 41], ["motive", 60], ["drums", 36]]) {
      const buf = generatePattern({ type, bars: 2, bpm: 175, root, seed: 7 });
      const v = verifyMidiBuffer(buf, type);
      assert.deepEqual(v.errors, [], `${type}: ${v.errors.join(", ")}`);
      assert.equal(v.totalTicks, 3840);
      assert.equal(v.bars, 2);
      assert.ok(v.noteCount > 4);
      assert.ok(v.noteSpans.length === v.noteCount);
    }
  });

  it("catches non-bar lengths, hanging notes, and out-of-range pitches", () => {
    const broken = buildMidiBuffer({
      totalTicks: 1500,
      events: [{ tick: 0, type: "on", pitch: 95, vel: 120 }]
    });
    const v = verifyMidiBuffer(broken, "acid");
    assert.ok(v.errors.some((e) => e.includes("multiple")));
    assert.ok(v.errors.some((e) => e.includes("Hanging note")));
    assert.ok(v.errors.some((e) => e.includes("outside")));
  });

  it("exports and binary-verifies all 8 unique 180-BPM showcase MIDI stems", () => {
    const tmp = makeTmpDir("ars-stems-");
    const res = generateShowcaseMidiSuite(tmp);
    assert.equal(res.stemCount, 8);
    assert.equal(res.allValid, true);
  });

  it("enforces Ableton Live 12 ear-safety (-6 dBFS headroom, <= +6 dB gain jump, _vNN.als)", () => {
    const ok = evaluateLive12Safety({
      mode: "LIVE",
      transportPlaying: true,
      preMasterPeakDbfs: -6.2,
      masterPeakDbfs: -1.0,
      gainDeltaDb: 2.5,
      setFileName: "Warehouse_Session_v02.als"
    });
    assert.equal(ok.safe, true);

    const unsafe = evaluateLive12Safety({
      mode: "LIVE",
      transportPlaying: true,
      preMasterPeakDbfs: -1.0,
      masterPeakDbfs: 0.4,
      gainDeltaDb: 8.5,
      setFileName: "Tekno Vorlage.als",
      requestedOp: "delete_track"
    });
    assert.equal(unsafe.safe, false);
    assert.ok(unsafe.issues.length >= 4);
  });
});

describe("2. Parameterized Tekno Blueprint, Organic ppalPos Curves & -9 LUFS Limiter Math", () => {
  it("supports whitelabeled --artist/--brand defaults and opt-in examples/nobis23-preset.json", () => {
    const generic = generateTrackPlan({ bpm: 180, bars: 277, key: "Bm", artist: "TestProducer", brand: "Custom Studio" });
    assert.equal(generic.valid, true);
    assert.equal(generic.artist, "TestProducer");
    assert.equal(generic.brand, "Custom Studio");
    assert.ok(generic.maxSimultaneousTracks <= 5);

    const presetPlan = generateTrackPlan({ preset: path.join(REPO_ROOT, "examples", "nobis23-preset.json") });
    assert.equal(presetPlan.valid, true);
    assert.equal(presetPlan.artist, "NOBIS23");
    assert.equal(presetPlan.showcaseLinks.gumroadStorefront, "https://nobis23.gumroad.com");
  });

  it("builds 13-point organic ppalPos curves with pre-peak breath dip and lints Suno prompts", () => {
    const c = generateOrganicCurve({ startBar: 129, bars: 44, min: 0.1, max: 0.9 });
    assert.equal(c.pointCount, 13);
    assert.ok(c.points[4].value < c.points[3].value, "Breath dip must drop below mid crest");
    assert.ok(c.points[6].value > c.points[3].value, "Breakout must exceed mid crest");

    assert.deepEqual(lintSunoPrompt("hypnotic underground techno, 180 BPM, B minor, acid 303"), []);
    assert.equal(lintSunoPrompt("hard tekno 8-bit rolling 16th bass").length, 3);
  });

  it("computes exact Master Limiter threshold adjustments toward -9.0 LUFS / -1.0 dBFS TP", () => {
    const low = evaluateLoudness({ lufs: -11.0, tp: -1.1, durationSec: 369, currentThresholdDb: -8.0 });
    assert.equal(low.ok, false);
    assert.equal(low.limiterAdjustment.recommendedThresholdDb, -10.0);

    const good = evaluateLoudness({ lufs: -9.1, tp: -1.1, durationSec: 369, currentThresholdDb: -10.0 });
    assert.equal(good.ok, true);
  });
});

describe("3. Frequenz-Labor Evidence A-D, 25% Blind Placebo & 24-Bit/192kHz WAV Synthesizer", () => {
  it("validates curated presets, enforces >35 Hz binaural & transcript guards, and builds 25% blind schedules", () => {
    for (const p of CURATED_PRESETS) {
      assert.deepEqual(validatePreset(p), []);
    }
    const bad = validatePreset({ carrierHz: 220, beatHz: 40, mode: "bin", subliminal: true, subliminalCarrierHz: 17500 });
    assert.equal(bad.length, 4);

    const sched = createBlindPlaceboSchedule({ activePresetId: "gamma40", trials: 8, seed: 9 });
    assert.equal(sched.totalTrials, 8);
    assert.equal(sched.placeboTrials, 2);
    assert.equal(sched.placeboRatio, 0.25);
  });

  it("synthesizes valid 24-bit/192kHz stereo RIFF/WAVE under -3.0 dBFS peak ceiling", () => {
    const res = render24BitStereoWav({
      carrierHz: 220,
      beatHz: 40,
      mode: "iso",
      noise: "pink",
      seconds: 0.5,
      sampleRate: 192000,
      fadeSec: 0.1
    });
    assert.equal(res.buffer.toString("ascii", 0, 4), "RIFF");
    assert.equal(res.buffer.readUInt16LE(22), 2);
    assert.equal(res.buffer.readUInt32LE(24), 192000);
    assert.equal(res.buffer.readUInt16LE(34), 24);
    assert.ok(res.peakDbfs <= -2.9);
  });
});

describe("4. Zero-Hallucination Release-Kit & SoundCloud-to-Spotify/DistroKid Packager", () => {
  it("keeps missing ISRC/UPC strictly null and enforces '## Offen' checklist entries", () => {
    const tmp = makeTmpDir("ars-rk-");
    const brief = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, "examples", "sample-release-brief.json"), "utf8"));
    const { dir, missing } = buildReleaseKit(brief, path.join(tmp, "kit"));
    assert.ok(missing.includes("isrc"));
    assert.ok(missing.includes("upc"));
    assert.deepEqual(validateReleaseKit(dir), []);

    fs.writeFileSync(path.join(dir, "checkliste.md"), "# Empty\n");
    assert.ok(validateReleaseKit(dir).some((e) => e.includes("'isrc' is null")));
  });

  it("validates PKCE, hydration parsing, WAV/3000px RGB matching, Camelot sequencing & HTTP Studio server", async () => {
    const pkce = createPkceAuthRequest({ clientId: "sc_client_test" });
    assert.ok(pkce.authorizeUrl.includes("code_challenge_method=S256"));
    const tags = parseSoundCloudTagList('"hard tekno" tribe #acid');
    assert.equal(formatSoundCloudTagList(tags), '"hard tekno" tribe acid');

    const html = `<html><head><script>window.__sc_hydration = [
      {"hydratable":"user","data":{"id":77,"username":"StudioArtist"}},
      {"hydratable":"sound","data":{"id":501,"user_id":77,"title":"Kali Pulse [FREE DL]","duration":310000,"genre":"Hard Tekno","tag_list":"156bpm"}}
    ];</script></head></html>`;
    const hydrated = parseHydrationOrExportPayload(html);
    assert.equal(hydrated.tracks[0].bpm, 156);

    const mockFetch = async (url) =>
      url.endsWith("/me")
        ? new Response(JSON.stringify({ id: 77, username: "StudioArtist" }), { status: 200 })
        : new Response(JSON.stringify({ collection: [{ id: 801, user_id: 77, title: "Tribe VIP (VIP Mix)", duration: 300000 }], next_href: null }), { status: 200 });
    const authCat = await fetchAuthenticatedCatalog({ accessToken: "tok", fetchImpl: mockFetch });
    assert.equal(authCat.tracks.length, 1);

    const tmp = makeTmpDir("ars-sc-");
    const demo = createDemoCatalogAndMasters(path.join(tmp, "demo"), { artistUsername: "StudioArtist" });
    const catalog = parseHydrationOrExportPayload(JSON.stringify(demo.rawSoundCloudPayload));
    const classified = classifyCatalog(catalog.tracks, { accountUsername: catalog.account.username });
    assert.equal(classified.originals.length, 4);
    assert.equal(classified.excluded.length, 3);
    assert.equal(cleanTrackTitle("StudioArtist - Kali Signal [FREE DL] [155 BPM]", "StudioArtist"), "Kali Signal");

    const smallCover = writeSyntheticPngHeader(path.join(tmp, "small.png"), { width: 1400, height: 1400 });
    assert.equal(inspectCoverArt(smallCover).distributorReady, false);
    const wavPath = writeSyntheticWav(path.join(tmp, "test.wav"), { sampleRate: 48000, bitsPerSample: 24, declaredDurationSec: 300 });
    assert.equal(inspectAudioMaster(wavPath).distributorReady, true);

    const masters = scanLocalMastersDirectory(demo.mastersDir);
    const matched = matchTracksToLocalMasters(classified.originals, masters.audioMasters);
    assert.equal(toCamelotKey("Fm"), "4A");
    assert.equal(classifyReleaseFormat(matched), "ep");

    const proposals = generateAlbumProposals(matched, { artistName: "StudioArtist" });
    const outPkgDir = path.join(tmp, "ep-pkg");
    const exported = exportAlbumReleasePackage(proposals[0], {
      outDir: outPkgDir,
      releaseDate: "2026-12-18",
      coverArt: masters.coverCandidates[0]
    });
    assert.deepEqual(exported.validationErrors, []);
    assert.deepEqual(validateAlbumReleasePackage(outPkgDir), []);
    assert.equal(exported.readyForDistributorUpload, true);

    const drySync = await syncAlbumToSoundCloud({ accessToken: null, albumPlan: proposals[0], dryRun: true });
    assert.equal(drySync.dryRun, true);

    const studio = createStudioServer({ port: 0 });
    const { url } = await studio.listen();
    try {
      const uiRes = await fetch(url + "/");
      assert.equal(uiRes.status, 200);
      const demoRes = await fetch(url + "/api/scan/demo", { method: "POST", body: "{}" });
      const demoJson = await demoRes.json();
      assert.equal(demoJson.ok, true);
      assert.equal(demoJson.pipeline.counts.originals, 4);
    } finally {
      studio.server.close();
    }
  });
});

describe("5. MCP Server, MCP App HTML Resource & Unified CLI --help", () => {
  it("serves deterministically sorted MCP tools and ui://ableton-release-studio/app.html resource", async () => {
    const names = TOOLS.map((t) => t.name);
    assert.deepEqual(names, [...names].sort(), "MCP tools must be sorted alphabetically for prompt-cache hygiene");

    const init = await handleJsonRpcMessage({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-03-26" } });
    assert.ok(init.result.capabilities.resources);
    assert.ok(init.result.capabilities.tools);

    const resList = await handleJsonRpcMessage({ jsonrpc: "2.0", id: 2, method: "resources/list" });
    assert.equal(resList.result.resources[0].uri, APP_URI);
    assert.equal(resList.result.resources[0].mimeType, "text/html;profile=mcp-app");

    const resRead = await handleJsonRpcMessage({ jsonrpc: "2.0", id: 3, method: "resources/read", params: { uri: APP_URI } });
    assert.ok(resRead.result.contents[0].text.includes("MIDI Roll"));
    assert.ok(resRead.result.contents[0].text.includes("-9.0 LUFS"));

    const dash = await handleJsonRpcMessage({ jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "ars_studio_dashboard", arguments: {} } });
    assert.equal(dash.result.isError, false);
    assert.ok(dash.result.structuredContent.midi.noteSpans.length > 0);
    assert.equal(dash.result.structuredContent.loudness.ok, true);
  });

  it("executes CLI --help cleanly with exit code 0", () => {
    const helpOut = execFileSync(process.execPath, [path.join(REPO_ROOT, "src", "cli.mjs"), "--help"], { encoding: "utf8" });
    assert.ok(helpOut.includes("npx skills add paul1064/ableton-release-studio"));
    const scHelp = execFileSync(process.execPath, [path.join(REPO_ROOT, "src", "sc-cli.mjs"), "--help"], { encoding: "utf8" });
    assert.ok(scHelp.includes("sc-album-gen"));
  });

  it("ships complete GitHub Pages SEO interactive calculator in docs/", () => {
    assert.ok(fs.existsSync(path.join(REPO_ROOT, "docs", ".nojekyll")));
    const robots = fs.readFileSync(path.join(REPO_ROOT, "docs", "robots.txt"), "utf8");
    assert.ok(robots.includes("https://paul1064.github.io/ableton-release-studio/sitemap.xml"));
    const sitemap = fs.readFileSync(path.join(REPO_ROOT, "docs", "sitemap.xml"), "utf8");
    assert.ok(sitemap.includes("<loc>https://paul1064.github.io/ableton-release-studio/</loc>"));

    const page = fs.readFileSync(path.join(REPO_ROOT, "docs", "index.html"), "utf8");
    assert.ok(page.includes("<title>Free Ableton 303 MIDI &amp; -9 LUFS Mastering Headroom Calculator | ableton-release-studio</title>"));
    assert.ok(page.includes('rel="canonical" href="https://paul1064.github.io/ableton-release-studio/"'));
    assert.ok(page.includes('"@type": "WebApplication"'));
    assert.ok(page.includes("https://github.com/paul1064/ableton-release-studio"));
    assert.ok(page.includes("npx skills add paul1064/ableton-release-studio"));
    assert.ok(page.includes("https://nobis23.gumroad.com"));

    const readme = fs.readFileSync(path.join(REPO_ROOT, "README.md"), "utf8");
    assert.ok(readme.includes("https://paul1064.github.io/ableton-release-studio/"));
  });
});
