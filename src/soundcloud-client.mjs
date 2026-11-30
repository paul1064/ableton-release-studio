import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const SC_AUTH_BASE = "https://secure.soundcloud.com";
const SC_API_BASE = "https://api.soundcloud.com";

export function createPkceAuthRequest({
  clientId,
  redirectUri = "http://127.0.0.1:4323/oauth/callback",
  state = crypto.randomBytes(16).toString("hex"),
  codeVerifier = crypto.randomBytes(32).toString("base64url")
}) {
  if (!clientId || !String(clientId).trim()) {
    throw new Error("SoundCloud clientId is required for OAuth 2.1 PKCE login.");
  }
  const codeChallenge = crypto
    .createHash("sha256")
    .update(codeVerifier)
    .digest("base64url");

  const url = new URL("/authorize", SC_AUTH_BASE);
  url.searchParams.set("client_id", String(clientId).trim());
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("code_challenge", codeChallenge);
  url.searchParams.set("code_challenge_method", "S256");
  url.searchParams.set("state", state);

  return {
    authorizeUrl: url.toString(),
    codeChallenge,
    codeVerifier,
    redirectUri,
    state
  };
}

export async function exchangeAuthorizationCode({
  clientId,
  clientSecret,
  redirectUri,
  code,
  codeVerifier,
  fetchImpl = globalThis.fetch
}) {
  if (!clientId || !clientSecret || !code || !codeVerifier) {
    throw new Error("clientId, clientSecret, code, and codeVerifier are required.");
  }
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    client_id: String(clientId).trim(),
    client_secret: String(clientSecret).trim(),
    redirect_uri: redirectUri,
    code_verifier: codeVerifier,
    code: String(code).trim()
  });

  const res = await fetchImpl(`${SC_AUTH_BASE}/oauth/token`, {
    method: "POST",
    headers: {
      accept: "application/json; charset=utf-8",
      "content-type": "application/x-www-form-urlencoded"
    },
    body: body.toString()
  });

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`SoundCloud token exchange failed (HTTP ${res.status}): ${text.slice(0, 240)}`);
  }
  return await res.json();
}

export function parseSoundCloudTagList(tagList) {
  if (!tagList) return [];
  if (Array.isArray(tagList)) {
    return tagList.map((t) => String(t).replace(/^#+/, "").trim()).filter(Boolean);
  }
  const tags = [];
  const regex = /"([^"]+)"|(\S+)/g;
  let match;
  while ((match = regex.exec(String(tagList))) !== null) {
    const cleaned = (match[1] ?? match[2] ?? "").replace(/^#+/, "").trim();
    if (cleaned) tags.push(cleaned);
  }
  return tags;
}

export function formatSoundCloudTagList(tags) {
  return (tags ?? [])
    .map((t) => String(t).replace(/^#+/, "").replace(/"/g, "").trim())
    .filter(Boolean)
    .map((t) => (/\s/.test(t) ? `"${t}"` : t))
    .join(" ");
}

function slugId(input) {
  return (
    String(input)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "track"
  );
}

export function extractBpmFromText(text) {
  const m = /\b([7-9]\d|1\d{2}|2[0-2]\d)(?:\.\d)?\s*bpm\b/i.exec(String(text ?? ""));
  return m ? Number(m[1]) : null;
}

export function extractKeyFromText(text) {
  const str = String(text ?? "");
  const camelot = /\b(1[0-2]|[1-9])([AB])\b/.exec(str);
  if (camelot) return `${camelot[1]}${camelot[2]}`;
  const std = /\b([A-G](?:#|b)?)\s*(m|min|minor|maj|major)\b/i.exec(str);
  if (std) {
    const root = std[1][0].toUpperCase() + (std[1][1] ?? "");
    const qual = /^m(?!aj)/i.test(std[2]) ? "m" : "";
    return `${root}${qual}`;
  }
  return null;
}

export function normalizeSoundCloudTrack(raw, accountUserId = null) {
  const userObj = raw.user ?? {};
  const trackOwnerId = userObj.id ?? raw.user_id ?? null;
  const isRepost =
    Boolean(raw.type && String(raw.type).includes("repost")) ||
    (accountUserId !== null &&
      trackOwnerId !== null &&
      String(trackOwnerId) !== String(accountUserId));

  const metadataArtist =
    raw.publisher_metadata?.artist ||
    userObj.username ||
    raw.artist ||
    null;

  const isrc =
    raw.publisher_metadata?.isrc ||
    raw.isrc ||
    null;

  const durationMs = Number(raw.duration ?? raw.full_duration ?? (raw.durationSec ? raw.durationSec * 1000 : 0)) || 0;
  const bpm = Number(raw.bpm) > 0
    ? Math.round(Number(raw.bpm) * 10) / 10
    : extractBpmFromText(`${raw.title ?? ""} ${raw.description ?? ""} ${raw.tag_list ?? ""}`);
  const musicalKey = raw.key_signature
    ? String(raw.key_signature).trim()
    : extractKeyFromText(`${raw.title ?? ""} ${raw.tag_list ?? ""}`);

  return {
    id: String(raw.id ?? raw.urn ?? slugId(raw.title ?? "untitled")),
    urn: raw.urn ?? (raw.id ? `soundcloud:tracks:${raw.id}` : null),
    title: String(raw.title ?? "Untitled").trim(),
    artist: metadataArtist ? String(metadataArtist).trim() : null,
    permalinkUrl: raw.permalink_url ?? raw.url ?? null,
    createdAt: raw.created_at ?? raw.release_date ?? null,
    durationMs,
    durationSec: Math.round(durationMs / 100) / 10,
    genre: raw.genre ? String(raw.genre).trim() : null,
    tags: parseSoundCloudTagList(raw.tag_list ?? raw.tags ?? []),
    description: raw.description ? String(raw.description).trim() : "",
    bpm: bpm || null,
    key: musicalKey || null,
    isrc: isrc ? String(isrc).trim().toUpperCase() : null,
    sharing: raw.sharing ?? "public",
    downloadable: Boolean(raw.downloadable),
    downloadUrl: raw.download_url ?? null,
    artworkUrl: raw.artwork_url
      ? String(raw.artwork_url).replace("-large.", "-t500x500.")
      : null,
    playbackCount: Number(raw.playback_count ?? 0) || 0,
    likesCount: Number(raw.likes_count ?? raw.favoritings_count ?? 0) || 0,
    license: raw.license ?? null,
    explicit:
      typeof raw.publisher_metadata?.explicit === "boolean"
        ? raw.publisher_metadata.explicit
        : null,
    pLine: raw.publisher_metadata?.p_line ?? null,
    cLine: raw.publisher_metadata?.c_line ?? null,
    releaseTitle: raw.publisher_metadata?.release_title ?? null,
    isRepost
  };
}

export async function fetchAuthenticatedCatalog({
  accessToken,
  maxPages = 10,
  fetchImpl = globalThis.fetch
}) {
  if (!accessToken || !String(accessToken).trim()) {
    throw new Error("Missing SoundCloud accessToken.");
  }
  const headers = {
    accept: "application/json; charset=utf-8",
    authorization: `OAuth ${String(accessToken).replace(/^(Bearer|OAuth)\s+/i, "").trim()}`
  };

  const meRes = await fetchImpl(`${SC_API_BASE}/me`, { headers });
  if (!meRes.ok) {
    const body = await meRes.text().catch(() => "");
    throw new Error(`SoundCloud /me failed (HTTP ${meRes.status}): ${body.slice(0, 200)}`);
  }
  const me = await meRes.json();

  const tracks = [];
  let nextHref = `${SC_API_BASE}/me/tracks?limit=200&linked_partitioning=true&access=playable,preview,blocked`;
  let pages = 0;

  while (nextHref && pages < maxPages) {
    pages += 1;
    const trRes = await fetchImpl(nextHref, { headers });
    if (!trRes.ok) {
      const body = await trRes.text().catch(() => "");
      throw new Error(`SoundCloud /me/tracks failed (HTTP ${trRes.status}): ${body.slice(0, 200)}`);
    }
    const payload = await trRes.json();
    const collection = Array.isArray(payload) ? payload : payload.collection ?? [];
    for (const raw of collection) {
      tracks.push(normalizeSoundCloudTrack(raw, me.id));
    }
    nextHref = Array.isArray(payload) ? null : payload.next_href ?? null;
  }

  return {
    account: {
      id: String(me.id),
      username: me.username ?? null,
      permalinkUrl: me.permalink_url ?? null,
      followersCount: Number(me.followers_count ?? 0) || 0,
      trackCount: Number(me.track_count ?? tracks.length) || tracks.length,
      plan: me.plan ?? null
    },
    tracks
  };
}

export function parseHydrationOrExportPayload(input) {
  const trimmed = String(input ?? "").trim();
  if (!trimmed) {
    throw new Error("Empty SoundCloud payload.");
  }

  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    const parsed = JSON.parse(trimmed);
    const rawTracks = Array.isArray(parsed)
      ? parsed
      : Array.isArray(parsed.tracks)
        ? parsed.tracks
        : Array.isArray(parsed.collection)
          ? parsed.collection
          : [];
    const account = parsed.account ?? parsed.user ?? {
      id: rawTracks[0]?.user?.id ?? "local-import",
      username: rawTracks[0]?.user?.username ?? rawTracks[0]?.artist ?? "Producer"
    };
    return {
      account: {
        id: String(account.id ?? "local-import"),
        username: account.username ?? "Producer",
        permalinkUrl: account.permalink_url ?? account.permalinkUrl ?? null
      },
      tracks: rawTracks.map((t) => normalizeSoundCloudTrack(t, account.id ?? null))
    };
  }

  const hydrationMatch = /window\.__sc_hydration\s*=\s*(\[[\s\S]*?\]);\s*<\/script>/.exec(trimmed);
  if (!hydrationMatch) {
    throw new Error("No JSON array or SoundCloud __sc_hydration block found.");
  }
  const hydration = JSON.parse(hydrationMatch[1]);
  let user = null;
  const rawTracks = [];

  for (const entry of hydration) {
    if (entry.hydratable === "user" && entry.data) {
      user = entry.data;
    } else if (entry.hydratable === "sound" && entry.data) {
      rawTracks.push(entry.data);
    } else if (Array.isArray(entry.data?.collection)) {
      for (const item of entry.data.collection) {
        if (item?.kind === "track" || item?.title) rawTracks.push(item);
      }
    }
  }

  return {
    account: {
      id: String(user?.id ?? "public-profile"),
      username: user?.username ?? "Producer",
      permalinkUrl: user?.permalink_url ?? null
    },
    tracks: rawTracks.map((t) => normalizeSoundCloudTrack(t, user?.id ?? null))
  };
}

export async function syncAlbumToSoundCloud({
  accessToken,
  albumPlan,
  sharing = "private",
  dryRun = true,
  fetchImpl = globalThis.fetch
}) {
  const trackUpdates = albumPlan.tracks.map((track) => ({
    method: "PUT",
    endpoint: `${SC_API_BASE}/tracks/${track.id}`,
    body: {
      track: {
        title: track.cleanTitle ?? track.title,
        genre: track.genre ?? albumPlan.genre,
        tag_list: formatSoundCloudTagList(track.seoTags ?? albumPlan.tags),
        description: track.seoDescription ?? albumPlan.shortDescriptionDe
      }
    }
  }));

  const playlistCreate = {
    method: "POST",
    endpoint: `${SC_API_BASE}/playlists`,
    body: {
      playlist: {
        title: albumPlan.title,
        sharing,
        playlist_type: albumPlan.releaseType === "album" ? "album" : "ep",
        genre: albumPlan.genre,
        tag_list: formatSoundCloudTagList(albumPlan.tags),
        description: albumPlan.soundcloudSetDescription,
        tracks: albumPlan.tracks
          .filter((t) => /^\d+$/.test(String(t.id)))
          .map((t) => ({ id: Number(t.id) }))
      }
    }
  };

  if (dryRun) {
    return {
      dryRun: true,
      executed: false,
      trackUpdates,
      playlistCreate
    };
  }

  if (!accessToken) {
    throw new Error("A valid OAuth accessToken is required for live SoundCloud sync.");
  }

  const headers = {
    accept: "application/json; charset=utf-8",
    "content-type": "application/json",
    authorization: `OAuth ${String(accessToken).replace(/^(Bearer|OAuth)\s+/i, "").trim()}`
  };

  const results = [];
  for (const upd of trackUpdates) {
    if (!/\/tracks\/\d+$/.test(upd.endpoint)) continue;
    const res = await fetchImpl(upd.endpoint, {
      method: "PUT",
      headers,
      body: JSON.stringify(upd.body)
    });
    results.push({ endpoint: upd.endpoint, status: res.status, ok: res.ok });
  }

  const plRes = await fetchImpl(playlistCreate.endpoint, {
    method: "POST",
    headers,
    body: JSON.stringify(playlistCreate.body)
  });
  const createdPlaylist = plRes.ok ? await plRes.json() : null;

  return {
    dryRun: false,
    executed: true,
    trackUpdateResults: results,
    playlistStatus: plRes.status,
    playlistUrl: createdPlaylist?.permalink_url ?? null
  };
}

export function saveLocalSession(sessionFile, data) {
  const resolved = path.resolve(sessionFile);
  fs.writeFileSync(resolved, JSON.stringify(data, null, 2) + "\n", { mode: 0o600 });
  return resolved;
}

export function loadLocalSession(sessionFile) {
  const resolved = path.resolve(sessionFile);
  if (!fs.existsSync(resolved)) return null;
  try {
    return JSON.parse(fs.readFileSync(resolved, "utf8"));
  } catch {
    return null;
  }
}
