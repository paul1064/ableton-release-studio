import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  createPkceAuthRequest,
  exchangeAuthorizationCode,
  fetchAuthenticatedCatalog,
  loadLocalSession,
  parseHydrationOrExportPayload,
  saveLocalSession,
  syncAlbumToSoundCloud
} from "./soundcloud-client.mjs";
import { classifyCatalog } from "./original-detector.mjs";
import { matchTracksToLocalMasters, scanLocalMastersDirectory } from "./local-matcher.mjs";
import { exportAlbumReleasePackage, generateAlbumProposals } from "./album-seo-engine.mjs";
import { createDemoCatalogAndMasters } from "./demo-fixture.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_ROOT = path.resolve(__dirname, "..");
const SESSION_PATH = path.join(APP_ROOT, ".soundcloud-auth.local.json");

export function createStudioServer({
  port = 4323,
  host = "127.0.0.1",
  fetchImpl = globalThis.fetch
} = {}) {
  const state = {
    pendingPkce: null,
    account: null,
    rawTracks: [],
    manualTrackOverrides: new Map(),
    mastersScan: null,
    selectedCoverPath: null,
    albumProposals: []
  };

  function recomputePipeline(options = {}) {
    const classified = classifyCatalog(state.rawTracks, {
      accountUsername: state.account?.username ?? null
    });

    const allEvaluated = classified.all.map((t) => {
      const override = state.manualTrackOverrides.get(String(t.id));
      if (!override) return t;
      const include = override === "include";
      return {
        ...t,
        classification: {
          ...t.classification,
          status: include ? "original_ready" : "excluded_non_original",
          eligibleForSpotify: include,
          reasons: [
            ...(include ? ["Manually approved by producer as original"] : ["Manually excluded by producer"]),
            ...t.classification.reasons
          ]
        }
      };
    });

    const withMasters = state.mastersScan
      ? matchTracksToLocalMasters(allEvaluated, state.mastersScan.audioMasters)
      : allEvaluated.map((t) => ({ ...t, masterMatch: null }));

    const originals = withMasters.filter((t) => t.classification.status === "original_ready");
    const review = withMasters.filter((t) => t.classification.status === "needs_review");
    const excluded = withMasters.filter((t) => t.classification.status === "excluded_non_original");

    state.albumProposals = generateAlbumProposals(originals, {
      artistName: options.artistName || state.account?.username || "Artist",
      mode: options.mode || "by_genre"
    });

    const activeCover =
      state.mastersScan?.coverCandidates.find((c) => c.filePath === state.selectedCoverPath) ??
      state.mastersScan?.coverCandidates[0] ??
      null;

    return {
      account: state.account,
      counts: {
        total: withMasters.length,
        originals: originals.length,
        review: review.length,
        excluded: excluded.length
      },
      tracks: {
        originals,
        review,
        excluded
      },
      mastersScan: state.mastersScan,
      activeCover,
      albumProposals: state.albumProposals
    };
  }

  async function readJsonBody(req) {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const raw = Buffer.concat(chunks).toString("utf8");
    return raw ? JSON.parse(raw) : {};
  }

  function sendJson(res, status, payload) {
    res.writeHead(status, {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store"
    });
    res.end(JSON.stringify(payload));
  }

  const server = http.createServer(async (req, res) => {
    try {
      const reqUrl = new URL(req.url ?? "/", `http://${host}:${port}`);

      if (req.method === "GET" && reqUrl.pathname === "/") {
        const html = fs.readFileSync(path.join(__dirname, "ui.html"), "utf8");
        res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
        res.end(html);
        return;
      }

      if (req.method === "GET" && reqUrl.pathname === "/api/state") {
        const saved = loadLocalSession(SESSION_PATH);
        sendJson(res, 200, {
          hasSavedToken: Boolean(saved?.accessToken || process.env.SOUNDCLOUD_ACCESS_TOKEN),
          pipeline: recomputePipeline()
        });
        return;
      }

      if (req.method === "POST" && reqUrl.pathname === "/api/auth/pkce-start") {
        const body = await readJsonBody(req);
        const clientId = body.clientId || process.env.SOUNDCLOUD_CLIENT_ID;
        const clientSecret = body.clientSecret || process.env.SOUNDCLOUD_CLIENT_SECRET;
        const redirectUri = `http://${host}:${port}/oauth/callback`;
        const pkce = createPkceAuthRequest({ clientId, redirectUri });
        state.pendingPkce = { ...pkce, clientId, clientSecret };
        sendJson(res, 200, { authorizeUrl: pkce.authorizeUrl, redirectUri });
        return;
      }

      if (req.method === "GET" && reqUrl.pathname === "/oauth/callback") {
        const code = reqUrl.searchParams.get("code");
        const incomingState = reqUrl.searchParams.get("state");
        if (!state.pendingPkce || incomingState !== state.pendingPkce.state) {
          res.writeHead(400, { "content-type": "text/html; charset=utf-8" });
          res.end("<h2>Invalid or expired OAuth state. Return to Studio.</h2>");
          return;
        }
        const tokenData = await exchangeAuthorizationCode({
          clientId: state.pendingPkce.clientId,
          clientSecret: state.pendingPkce.clientSecret,
          redirectUri: state.pendingPkce.redirectUri,
          code,
          codeVerifier: state.pendingPkce.codeVerifier,
          fetchImpl
        });
        const accessToken = tokenData.access_token;
        saveLocalSession(SESSION_PATH, {
          accessToken,
          refreshToken: tokenData.refresh_token ?? null,
          savedAt: new Date().toISOString()
        });
        const catalog = await fetchAuthenticatedCatalog({ accessToken, fetchImpl });
        state.account = catalog.account;
        state.rawTracks = catalog.tracks;
        state.pendingPkce = null;
        res.writeHead(302, { location: "/?connected=1" });
        res.end();
        return;
      }

      if (req.method === "POST" && reqUrl.pathname === "/api/scan/token") {
        const body = await readJsonBody(req);
        const saved = loadLocalSession(SESSION_PATH);
        const accessToken = body.accessToken || saved?.accessToken || process.env.SOUNDCLOUD_ACCESS_TOKEN;
        const catalog = await fetchAuthenticatedCatalog({ accessToken, fetchImpl });
        if (body.saveSession && body.accessToken) {
          saveLocalSession(SESSION_PATH, { accessToken: body.accessToken, savedAt: new Date().toISOString() });
        }
        state.account = catalog.account;
        state.rawTracks = catalog.tracks;
        state.manualTrackOverrides.clear();
        sendJson(res, 200, { ok: true, pipeline: recomputePipeline() });
        return;
      }

      if (req.method === "POST" && reqUrl.pathname === "/api/scan/import") {
        const body = await readJsonBody(req);
        let rawPayload = body.payload ?? "";
        if (body.profileUrl) {
          const urlStr = String(body.profileUrl).trim();
          const resp = await fetchImpl(urlStr, {
            headers: { "user-agent": "Mozilla/5.0 (AbletonReleaseStudio/1.0)" }
          });
          if (!resp.ok) {
            throw new Error(`Profile URL fetch failed (HTTP ${resp.status})`);
          }
          rawPayload = await resp.text();
        }
        const catalog = parseHydrationOrExportPayload(rawPayload);
        state.account = catalog.account;
        state.rawTracks = catalog.tracks;
        state.manualTrackOverrides.clear();
        sendJson(res, 200, { ok: true, pipeline: recomputePipeline() });
        return;
      }

      if (req.method === "POST" && reqUrl.pathname === "/api/scan/demo") {
        const demo = createDemoCatalogAndMasters();
        const catalog = parseHydrationOrExportPayload(JSON.stringify(demo.rawSoundCloudPayload));
        state.account = catalog.account;
        state.rawTracks = catalog.tracks;
        state.manualTrackOverrides.clear();
        state.mastersScan = scanLocalMastersDirectory(demo.mastersDir);
        state.selectedCoverPath = state.mastersScan.coverCandidates[0]?.filePath ?? null;
        sendJson(res, 200, {
          ok: true,
          demoMastersDir: demo.mastersDir,
          pipeline: recomputePipeline()
        });
        return;
      }

      if (req.method === "POST" && reqUrl.pathname === "/api/masters/scan") {
        const body = await readJsonBody(req);
        state.mastersScan = scanLocalMastersDirectory(body.directory);
        state.selectedCoverPath = state.mastersScan.coverCandidates[0]?.filePath ?? null;
        sendJson(res, 200, { ok: true, pipeline: recomputePipeline() });
        return;
      }

      if (req.method === "POST" && reqUrl.pathname === "/api/tracks/override") {
        const body = await readJsonBody(req);
        const trackId = String(body.trackId);
        if (body.mode === "reset") state.manualTrackOverrides.delete(trackId);
        else state.manualTrackOverrides.set(trackId, body.mode === "include" ? "include" : "exclude");
        sendJson(res, 200, { ok: true, pipeline: recomputePipeline({ mode: body.clusterMode }) });
        return;
      }

      if (req.method === "POST" && reqUrl.pathname === "/api/release/export") {
        const body = await readJsonBody(req);
        const pipeline = recomputePipeline({
          artistName: body.artist,
          mode: body.clusterMode
        });
        const plan =
          pipeline.albumProposals.find((p) => p.id === body.albumId) ??
          pipeline.albumProposals[0];
        if (!plan) {
          throw new Error("No album proposal with original tracks available.");
        }
        if (body.title && String(body.title).trim()) {
          plan.title = String(body.title).trim();
          plan.slug = plan.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || plan.slug;
        }
        if (body.artist && String(body.artist).trim()) {
          plan.artist = String(body.artist).trim();
        }

        const outBase = body.outDir
          ? path.resolve(body.outDir)
          : path.join(APP_ROOT, "release-packages", plan.slug);

        const exported = exportAlbumReleasePackage(plan, {
          outDir: outBase,
          releaseDate: body.releaseDate || null,
          label: body.label || null,
          language: body.language || "zxx",
          explicit: typeof body.explicit === "boolean" ? body.explicit : false,
          upc: body.upc || null,
          credits: body.credits || null,
          pLine: body.pLine || null,
          cLine: body.cLine || null,
          coverArt: pipeline.activeCover
        });

        sendJson(res, 200, { ok: true, exported, albumPlan: plan });
        return;
      }

      if (req.method === "POST" && reqUrl.pathname === "/api/soundcloud/sync") {
        const body = await readJsonBody(req);
        const pipeline = recomputePipeline();
        const plan =
          pipeline.albumProposals.find((p) => p.id === body.albumId) ??
          pipeline.albumProposals[0];
        if (!plan) throw new Error("No album proposal available.");

        const saved = loadLocalSession(SESSION_PATH);
        const accessToken = body.accessToken || saved?.accessToken || process.env.SOUNDCLOUD_ACCESS_TOKEN || null;
        const syncResult = await syncAlbumToSoundCloud({
          accessToken,
          albumPlan: plan,
          sharing: body.sharing || "private",
          dryRun: body.dryRun !== false,
          fetchImpl
        });
        sendJson(res, 200, { ok: true, syncResult });
        return;
      }

      sendJson(res, 404, { error: "Endpoint not found" });
    } catch (err) {
      sendJson(res, 400, { ok: false, error: err instanceof Error ? err.message : String(err) });
    }
  });

  return {
    server,
    state,
    recomputePipeline,
    listen: () =>
      new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(port, host, () => {
          const addr = server.address();
          const actualPort = typeof addr === "object" && addr ? addr.port : port;
          resolve({ url: `http://${host}:${actualPort}`, port: actualPort });
        });
      })
  };
}
