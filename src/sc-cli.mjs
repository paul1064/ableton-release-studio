#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  fetchAuthenticatedCatalog,
  loadLocalSession,
  parseHydrationOrExportPayload,
  syncAlbumToSoundCloud
} from "./soundcloud-client.mjs";
import { classifyCatalog } from "./original-detector.mjs";
import { matchTracksToLocalMasters, scanLocalMastersDirectory } from "./local-matcher.mjs";
import {
  exportAlbumReleasePackage,
  generateAlbumProposals,
  validateAlbumReleasePackage
} from "./album-seo-engine.mjs";
import { createDemoCatalogAndMasters } from "./demo-fixture.mjs";
import { createStudioServer } from "./server.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_ROOT = path.resolve(__dirname, "..");
const SESSION_PATH = path.join(APP_ROOT, ".soundcloud-auth.local.json");

function getArg(args, flag, fallback = null) {
  const idx = args.indexOf(flag);
  return idx >= 0 && args[idx + 1] !== undefined ? args[idx + 1] : fallback;
}

export async function runScAlbumCli(argv) {
  const [cmd = "help", ...args] = argv;

  if (cmd === "--help" || cmd === "-h" || cmd === "help") {
    console.log(`sc-album-gen — SoundCloud Album Generator & Spotify/DistroKid Release Packager
Commands:
  sc-album-gen serve [--port 4323]             Start local Producer Web Studio (OAuth 2.1 PKCE callback)
  sc-album-gen demo [--out ./release-packages] Run end-to-end demo (scan, original filter, 24-bit WAV + 3000px RGB match, export)
  sc-album-gen build --masters <dir> [--token <tok> | --profile-url <url> | --import <json>] [--artist <name>] [--release-date YYYY-MM-DD]
  sc-album-gen validate <package-dir>          Validate an exported release package against all distributor invariants`);
    return 0;
  }

  if (cmd === "serve" || cmd === "studio") {
    const port = Number(getArg(args, "--port", "4323"));
    const studio = createStudioServer({ port });
    const { url } = await studio.listen();
    console.log(`Ableton Release Studio running at: ${url}`);
    console.log(`OAuth 2.1 PKCE Callback URL: ${url}/oauth/callback`);
    return 0;
  }

  if (cmd === "demo") {
    const outBase = getArg(args, "--out", path.join(APP_ROOT, "release-packages"));
    const artist = getArg(args, "--artist", "StudioArtist");
    const demo = createDemoCatalogAndMasters(undefined, { artistUsername: artist });
    const catalog = parseHydrationOrExportPayload(JSON.stringify(demo.rawSoundCloudPayload));
    const classified = classifyCatalog(catalog.tracks, { accountUsername: catalog.account.username });
    const masters = scanLocalMastersDirectory(demo.mastersDir);
    const matchedOriginals = matchTracksToLocalMasters(classified.originals, masters.audioMasters);
    const proposals = generateAlbumProposals(matchedOriginals, { artistName: catalog.account.username });
    const exported = exportAlbumReleasePackage(proposals[0], {
      outDir: path.join(outBase, proposals[0].slug),
      releaseDate: "2026-12-18",
      coverArt: masters.coverCandidates[0]
    });

    console.log(JSON.stringify({
      account: catalog.account.username,
      scannedTracks: catalog.tracks.length,
      originalsDetected: classified.originals.length,
      reviewNeeded: classified.review.length,
      excludedNonOriginals: classified.excluded.map((t) => ({
        title: t.title,
        reason: t.classification.reasons[0]
      })),
      generatedRelease: {
        title: proposals[0].title,
        type: proposals[0].releaseType,
        tracks: proposals[0].tracks.map((t) => `${t.trackNumber}. ${t.cleanTitle} (${t.bpm} BPM, ${t.camelotKey})`),
        packageDir: exported.dir,
        validationErrors: exported.validationErrors.length,
        readyForDistributorUpload: exported.readyForDistributorUpload
      }
    }, null, 2));
    return exported.validationErrors.length ? 1 : 0;
  }

  if (cmd === "build") {
    const token = getArg(args, "--token") || loadLocalSession(SESSION_PATH)?.accessToken || process.env.SOUNDCLOUD_ACCESS_TOKEN;
    const importPath = getArg(args, "--import");
    const profileUrl = getArg(args, "--profile-url");
    const mastersDir = getArg(args, "--masters");
    const outDir = getArg(args, "--out", path.join(APP_ROOT, "release-packages"));
    const releaseDate = getArg(args, "--release-date");
    const label = getArg(args, "--label");
    const liveSync = args.includes("--sync-soundcloud-live");

    let catalog;
    if (importPath) {
      catalog = parseHydrationOrExportPayload(fs.readFileSync(path.resolve(importPath), "utf8"));
    } else if (profileUrl) {
      const res = await fetch(profileUrl, { headers: { "user-agent": "Mozilla/5.0 (AbletonReleaseStudio/1.0)" } });
      if (!res.ok) throw new Error(`Profile fetch failed: HTTP ${res.status}`);
      catalog = parseHydrationOrExportPayload(await res.text());
    } else if (token) {
      catalog = await fetchAuthenticatedCatalog({ accessToken: token });
    } else {
      throw new Error("Provide --token, --profile-url, or --import <file.json> (or run 'demo' / 'serve').");
    }

    const classified = classifyCatalog(catalog.tracks, { accountUsername: catalog.account.username });
    const masters = mastersDir ? scanLocalMastersDirectory(mastersDir) : null;
    const matchedOriginals = masters
      ? matchTracksToLocalMasters(classified.originals, masters.audioMasters)
      : classified.originals;

    const proposals = generateAlbumProposals(matchedOriginals, {
      artistName: getArg(args, "--artist", catalog.account.username)
    });

    if (!proposals.length) {
      console.error("No original tracks detected.");
      return 1;
    }

    const outputs = [];
    for (const plan of proposals) {
      const exp = exportAlbumReleasePackage(plan, {
        outDir: path.join(path.resolve(outDir), plan.slug),
        releaseDate,
        label,
        coverArt: masters?.coverCandidates[0] ?? null
      });
      const scSync = await syncAlbumToSoundCloud({
        accessToken: token,
        albumPlan: plan,
        dryRun: !liveSync
      });
      outputs.push({
        title: plan.title,
        releaseType: plan.releaseType,
        trackCount: plan.trackCount,
        dir: exp.dir,
        validationErrors: exp.validationErrors,
        soundcloudSyncedLive: scSync.executed
      });
    }

    console.log(JSON.stringify({ ok: true, releases: outputs }, null, 2));
    return 0;
  }

  if (cmd === "validate" && args[0]) {
    const errors = validateAlbumReleasePackage(args[0]);
    if (errors.length) {
      for (const e of errors) console.error(`ERROR: ${e}`);
      return 1;
    }
    console.log("OK: Release package satisfies all distributor & zero-hallucination invariants (0 errors).");
    return 0;
  }

  console.error("Unknown command. Run 'sc-album-gen --help'.");
  return 2;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  runScAlbumCli(process.argv.slice(2)).then((code) => {
    if (code !== 0) process.exit(code);
  }).catch((err) => {
    console.error("ERROR:", err.message);
    process.exit(1);
  });
}
