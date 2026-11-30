import fs from "node:fs";
import path from "node:path";
import { formatDuration } from "./original-detector.mjs";
import { sha256File } from "./local-matcher.mjs";
import { formatSoundCloudTagList, syncAlbumToSoundCloud } from "./soundcloud-client.mjs";
import { RELEASE_META_FIELDS } from "./release-kit.mjs";

const KEY_TO_CAMELOT = {
  abm: "1A", "g#m": "1A", b: "1B",
  ebm: "2A", "d#m": "2A", "f#": "2B", gb: "2B",
  bbm: "3A", "a#m": "3A", db: "3B", "c#": "3B",
  fm: "4A", ab: "4B", "g#": "4B",
  cm: "5A", eb: "5B", "d#": "5B",
  gm: "6A", bb: "6B", "a#": "6B",
  dm: "7A", f: "7B",
  am: "8A", c: "8B",
  em: "9A", g: "9B",
  bm: "10A", d: "10B",
  "f#m": "11A", gbm: "11A", a: "11B",
  "c#m": "12A", dbm: "12A", e: "12B"
};

export function toCamelotKey(rawKey) {
  if (!rawKey) return null;
  const s = String(rawKey).trim();
  const direct = /^(1[0-2]|[1-9])([AB])$/i.exec(s);
  if (direct) return `${direct[1]}${direct[2].toUpperCase()}`;
  const norm = s.toLowerCase().replace(/\s*(minor|min)\b/, "m").replace(/\s*(major|maj)\b/, "").trim();
  return KEY_TO_CAMELOT[norm] ?? null;
}

export function inferGenreFamily(track) {
  const hay = `${track.genre ?? ""} ${(track.tags ?? []).join(" ")} ${track.title ?? ""}`.toLowerCase();
  if (/\b(tekno|tribe|hardtek|mental\s*core|acid\s*tekno|freetekno)\b/.test(hay)) {
    return { family: "Hard Tekno / Tribe", genre: "Electronic", subgenre: "Hard Tekno" };
  }
  if (/\b(hard\s*techno|industrial\s*techno|schranz|rave\s*techno)\b/.test(hay)) {
    return { family: "Hard & Industrial Techno", genre: "Techno", subgenre: "Hard Techno" };
  }
  if (/\b(psytrance|psy|goa|hitech|forest\s*psy|darkpsy)\b/.test(hay)) {
    return { family: "Psytrance", genre: "Trance", subgenre: "Psytrance" };
  }
  if (/\b(techno|acid|hypnotic|minimal|dub\s*techno|detroit)\b/.test(hay)) {
    return { family: "Hypnotic & Acid Techno", genre: "Techno", subgenre: "Acid Techno" };
  }
  if (/\b(ambient|drone|downtempo|binaural|meditation|soundscape|idm)\b/.test(hay)) {
    return { family: "Ambient & Experimental", genre: "Electronic", subgenre: "Ambient" };
  }
  if (/\b(drum\s*(?:and|&|n)\s*bass|dnb|jungle|neurofunk|breakcore)\b/.test(hay)) {
    return { family: "Drum & Bass / Breaks", genre: "Drum & Bass", subgenre: "Neurofunk" };
  }
  if (/\b(house|tech\s*house|deep\s*house|electro)\b/.test(hay)) {
    return { family: "House & Electro", genre: "House", subgenre: "Electro" };
  }
  if (/\b(hip\s*hop|rap|trap|phonk|beats|lofi)\b/.test(hay)) {
    return { family: "Beats & Hip-Hop", genre: "Hip-Hop/Rap", subgenre: "Instrumental Beats" };
  }
  const fallbackGenre = track.genre ? String(track.genre).trim() : "Electronic";
  return { family: fallbackGenre, genre: fallbackGenre, subgenre: null };
}

export function classifyReleaseFormat(tracks) {
  const count = tracks.length;
  const totalSec = tracks.reduce((sum, t) => sum + (Number(t.durationSec) || 0), 0);
  if (count >= 7 || totalSec >= 30 * 60) return "album";
  if (count >= 3) return "ep";
  return "single";
}

export function sequenceAlbumTracks(tracks) {
  if (tracks.length <= 2) return [...tracks];

  const enriched = tracks.map((t) => {
    const camelot = toCamelotKey(t.key);
    const camNum = camelot ? Number.parseInt(camelot, 10) : 8;
    return { track: t, bpm: Number(t.bpm) || 140, camelot, camNum };
  });

  enriched.sort((a, b) => a.bpm - b.bpm || a.camNum - b.camNum || a.track.title.localeCompare(b.track.title));

  if (enriched.length >= 5) {
    const closer = enriched.splice(1, 1)[0];
    enriched.push(closer);
  }

  return enriched.map((e, idx) => ({
    ...e.track,
    trackNumber: idx + 1,
    camelotKey: e.camelot
  }));
}

export function buildSeoTags({ genre, subgenre, tracks = [], customTags = [] }) {
  const collected = [];
  const pushClean = (val) => {
    if (!val) return;
    const cleaned = String(val)
      .replace(/#/g, "")
      .replace(/\s{2,}/g, " ")
      .trim()
      .toLowerCase();
    if (cleaned && cleaned.length >= 2 && cleaned.length <= 32 && !collected.includes(cleaned)) {
      collected.push(cleaned);
    }
  };

  pushClean(genre);
  pushClean(subgenre);
  for (const t of customTags) pushClean(t);
  for (const tr of tracks) {
    pushClean(tr.genre);
    for (const tag of tr.tags ?? []) pushClean(tag);
  }

  const bpms = tracks.map((t) => Number(t.bpm)).filter((n) => n > 0);
  if (bpms.length) {
    const avg = Math.round(bpms.reduce((a, b) => a + b, 0) / bpms.length);
    pushClean(`${avg} bpm`);
  }

  const fallbackPool = [
    "electronic music", "underground", "club music", "rave", "hypnotic",
    "driving", "analog", "warehouse", "peak time", "late night",
    "dj tool", "sound system", "synthesizer", "sequencer", "heavy bass",
    "dark", "energetic", "independent artist", "original mix"
  ];
  for (const fb of fallbackPool) {
    if (collected.length >= 25) break;
    pushClean(fb);
  }

  return collected.slice(0, 25);
}

function buildSpotifyPitch({ artistName, title, genre, subgenre, bpmSpan, trackCount, leadTrack }) {
  const style = subgenre ? `${subgenre} / ${genre}` : genre;
  return (
    `${artistName} delivers "${title}", a ${trackCount}-track ${style} release${bpmSpan ? ` (${bpmSpan})` : ""} led by focus track "${leadTrack}". ` +
    `Built from hardware-driven rhythms, tight low-end mastering, and hypnotic arrangement transitions tailored for late-night club & workout/electronic editorial playlists. ` +
    `100% self-produced original material with cleared masters.`
  ).slice(0, 495);
}

function slugify(str) {
  return (
    String(str ?? "release")
      .toLowerCase()
      .replace(/ä/g, "ae")
      .replace(/ö/g, "oe")
      .replace(/ü/g, "ue")
      .replace(/ß/g, "ss")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "release"
  );
}

export function generateAlbumProposals(tracks, options = {}) {
  const {
    artistName = tracks[0]?.artist ?? "Artist",
    maxTracksPerAlbum = 12,
    mode = "by_genre"
  } = options;

  if (!tracks.length) return [];

  const groups = new Map();
  for (const track of tracks) {
    const fam = inferGenreFamily(track);
    const key = mode === "single_compilation" ? "Complete Originals" : fam.family;
    if (!groups.has(key)) {
      groups.set(key, { ...fam, tracks: [] });
    }
    groups.get(key).tracks.push(track);
  }

  const proposals = [];
  let idx = 1;

  for (const [groupName, group] of groups.entries()) {
    for (let offset = 0; offset < group.tracks.length; offset += maxTracksPerAlbum) {
      const slice = group.tracks.slice(offset, offset + maxTracksPerAlbum);
      const sequenced = sequenceAlbumTracks(slice);
      const releaseType = classifyReleaseFormat(sequenced);
      const totalSec = sequenced.reduce((sum, t) => sum + (Number(t.durationSec) || 0), 0);
      const bpms = sequenced.map((t) => Number(t.bpm)).filter((n) => n > 0);
      const avgBpm = bpms.length ? Math.round(bpms.reduce((a, b) => a + b, 0) / bpms.length) : null;
      const minBpm = bpms.length ? Math.min(...bpms) : null;
      const maxBpm = bpms.length ? Math.max(...bpms) : null;

      const suffixLabel = releaseType === "album" ? "LP" : releaseType === "ep" ? "EP" : "Single";
      const volSuffix = group.tracks.length > maxTracksPerAlbum ? ` Vol. ${Math.floor(offset / maxTracksPerAlbum) + 1}` : "";
      const suggestedTitle =
        sequenced.length === 1
          ? sequenced[0].classification?.cleanTitle ?? sequenced[0].title
          : `${sequenced[0].classification?.cleanTitle ?? groupName} ${suffixLabel}${volSuffix}`;

      const tags = buildSeoTags({
        genre: group.genre,
        subgenre: group.subgenre,
        tracks: sequenced
      });

      const bpmSpan =
        minBpm && maxBpm
          ? minBpm === maxBpm
            ? `${minBpm} BPM`
            : `${minBpm}-${maxBpm} BPM`
          : null;

      const tracklistLines = sequenced.map(
        (t) =>
          `${String(t.trackNumber).padStart(2, "0")}. ${t.classification?.cleanTitle ?? t.title}${t.bpm ? ` (${t.bpm} BPM${t.camelotKey ? `, ${t.camelotKey}` : ""})` : ""}`
      );

      const shortDe = `${artistName} – ${suggestedTitle} (${group.subgenre ?? group.genre}${bpmSpan ? `, ${bpmSpan}` : ""}). ${sequenced.length} eigene Originale.`.slice(0, 200);
      const shortEn = `${artistName} – ${suggestedTitle} (${group.subgenre ?? group.genre}${bpmSpan ? `, ${bpmSpan}` : ""}). ${sequenced.length} original tracks.`.slice(0, 200);

      const medDe = `${shortDe} Gebündelt aus dem eigenen Katalog mit harmonischer Dramaturgie (${formatDuration(totalSec)} Gesamtlänge).`.slice(0, 500);
      const medEn = `${shortEn} Sequenced for cohesive club and streaming flow (${formatDuration(totalSec)} runtime).`.slice(0, 500);

      const longDe = `${medDe}\nTracklist:\n${tracklistLines.join(" | ")}`.slice(0, 1200);
      const longEn = `${medEn}\nTracklist:\n${tracklistLines.join(" | ")}`.slice(0, 1200);

      const enrichedTracks = sequenced.map((t) => {
        const cleanTitle = t.classification?.cleanTitle ?? t.title;
        const trackTags = buildSeoTags({
          genre: t.genre ?? group.genre,
          subgenre: group.subgenre,
          tracks: [t],
          customTags: tags.slice(0, 8)
        });
        const seoDescription = `${artistName} – ${cleanTitle}${t.bpm ? ` | ${t.bpm} BPM` : ""}${t.camelotKey ? ` | Key ${t.camelotKey}` : ""}. Part of "${suggestedTitle}" (${group.subgenre ?? group.genre}).`.slice(0, 400);
        return {
          ...t,
          cleanTitle,
          seoTags: trackTags,
          seoTagListFormatted: formatSoundCloudTagList(trackTags),
          seoDescription
        };
      });

      const matchedMastersCount = enrichedTracks.filter((t) => t.masterMatch?.master?.distributorReady).length;

      proposals.push({
        id: `album-${idx++}`,
        slug: slugify(suggestedTitle),
        title: suggestedTitle,
        artist: artistName,
        releaseType,
        genreFamily: groupName,
        genre: group.genre,
        subgenre: group.subgenre,
        avgBpm,
        bpmSpan,
        primaryKey: enrichedTracks[0]?.camelotKey ?? enrichedTracks[0]?.key ?? null,
        totalDurationSec: Math.round(totalSec * 10) / 10,
        totalDurationFormatted: formatDuration(totalSec),
        trackCount: enrichedTracks.length,
        matchedLosslessCount: matchedMastersCount,
        tags,
        soundcloudTagList: formatSoundCloudTagList(tags),
        shortDescriptionDe: shortDe,
        shortDescriptionEn: shortEn,
        mediumDescriptionDe: medDe,
        mediumDescriptionEn: medEn,
        longDescriptionDe: longDe,
        longDescriptionEn: longEn,
        soundcloudSetDescription: `${medDe}\n\nTracklist:\n${tracklistLines.join("\n")}`.slice(0, 3800),
        spotifyEditorialPitch: buildSpotifyPitch({
          artistName,
          title: suggestedTitle,
          genre: group.genre,
          subgenre: group.subgenre,
          bpmSpan,
          trackCount: enrichedTracks.length,
          leadTrack: enrichedTracks[0]?.cleanTitle ?? suggestedTitle
        }),
        tracks: enrichedTracks
      });
    }
  }

  return proposals;
}

function csvEscape(val) {
  const s = String(val ?? "");
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function exportAlbumReleasePackage(albumPlan, options = {}) {
  const {
    outDir,
    releaseDate = null,
    label = null,
    language = "zxx",
    explicit = null,
    upc = null,
    credits = null,
    pLine = null,
    cLine = null,
    coverArt = null
  } = options;

  const dir = path.resolve(outDir ?? path.join(process.cwd(), "release-packages", albumPlan.slug));
  fs.mkdirSync(path.join(dir, "texte"), { recursive: true });
  fs.mkdirSync(path.join(dir, "social"), { recursive: true });
  fs.mkdirSync(path.join(dir, "distributor"), { recursive: true });

  const topLevelIsrc = albumPlan.tracks.length === 1 ? albumPlan.tracks[0].isrc ?? null : null;

  const rawMeta = {
    title: albumPlan.title || null,
    artist: albumPlan.artist || null,
    version: albumPlan.releaseType ? albumPlan.releaseType.toUpperCase() : null,
    genre: albumPlan.genre || null,
    subgenre: albumPlan.subgenre || null,
    bpm: albumPlan.avgBpm || null,
    key: albumPlan.primaryKey || null,
    duration: albumPlan.totalDurationFormatted || null,
    release_date: releaseDate || null,
    label: label || null,
    language: language || null,
    explicit: typeof explicit === "boolean" ? explicit : null,
    isrc: topLevelIsrc,
    upc: upc || null,
    credits: credits || null,
    p_line: pLine || null,
    c_line: cLine || null
  };

  const meta = {};
  const missing = [];
  for (const k of RELEASE_META_FIELDS) {
    const val = rawMeta[k] !== undefined && rawMeta[k] !== "" ? rawMeta[k] : null;
    meta[k] = val;
    if (val === null) missing.push(k);
  }
  fs.writeFileSync(path.join(dir, "metadata.json"), JSON.stringify(meta, null, 2) + "\n");

  const fmtDesc = (short, med, long) =>
    `## Kurz\n${short.slice(0, 200)}\n\n## Mittel\n${med.slice(0, 500)}\n\n## Lang\n${long.slice(0, 1200)}\n`;

  fs.writeFileSync(
    path.join(dir, "texte/beschreibung_de.md"),
    fmtDesc(albumPlan.shortDescriptionDe, albumPlan.mediumDescriptionDe, albumPlan.longDescriptionDe)
  );
  fs.writeFileSync(
    path.join(dir, "texte/beschreibung_en.md"),
    fmtDesc(albumPlan.shortDescriptionEn, albumPlan.mediumDescriptionEn, albumPlan.longDescriptionEn)
  );

  fs.writeFileSync(
    path.join(dir, "texte/shop_de.md"),
    `${albumPlan.shortDescriptionDe}\nEnthaltene Formate: WAV (Lossless Master), FLAC, MP3 320 kbps.\n`
  );
  fs.writeFileSync(
    path.join(dir, "texte/shop_en.md"),
    `${albumPlan.shortDescriptionEn}\nIncluded formats: WAV (Lossless Master), FLAC, MP3 320 kbps.\n`
  );

  const validTags = albumPlan.tags.slice(0, 25);
  fs.writeFileSync(path.join(dir, "tags.txt"), validTags.join("\n") + "\n");

  for (const [phase, dePrefix, enPrefix] of [
    ["teaser", "Bald draußen:", "Coming soon:"],
    ["release", "Jetzt überall im Stream:", "Out now on all platforms:"],
    ["nachfass", "Danke für den Support:", "One week in rotation:"]
  ]) {
    const sDe = `${dePrefix} ${albumPlan.shortDescriptionDe}`.slice(0, 300);
    const sEn = `${enPrefix} ${albumPlan.shortDescriptionEn}`.slice(0, 300);
    fs.writeFileSync(path.join(dir, `social/${phase}.md`), `## Kurz DE\n${sDe}\n\n## Kurz EN\n${sEn}\n`);
  }

  const tracksWithoutWav = albumPlan.tracks.filter((t) => !t.masterMatch?.master?.distributorReady);
  const tracksWithoutIsrc = albumPlan.tracks.filter((t) => !t.isrc);
  const coverReady = Boolean(coverArt?.distributorReady);

  const checklistLines = [
    `# Release-Checkliste – ${albumPlan.title}`,
    "",
    "## Offen (im Brief nicht angegeben – nicht erfunden)",
    ...(missing.length ? missing.map((m) => `- [ ] \`${m}\` ergänzen (oder vom Distributor vergeben lassen)`) : ["- Keine offenen Top-Level-Metadaten"]),
    "",
    "## Technische Prüfung vor Spotify / Distributor-Upload",
    `- [${tracksWithoutWav.length === 0 ? "x" : " "}] Unkomprimierte Master-WAV/FLAC für alle ${albumPlan.trackCount} Tracks zugeordnet (${albumPlan.trackCount - tracksWithoutWav.length}/${albumPlan.trackCount} bereit)`,
    ...tracksWithoutWav.map((t) => `  - [ ] Master-WAV ergänzen für Track ${t.trackNumber}: **${t.cleanTitle}**`),
    `- [${coverReady ? "x" : " "}] Quadratisches Cover ≥ 3000×3000 px RGB geprüft${coverArt ? ` (${coverArt.width ?? "?"}×${coverArt.height ?? "?"} ${coverArt.colorMode})` : " (kein Cover übergeben)"}`,
    "- [ ] Legal Songwriter/Composer Name im Distributor eintragen",
    `- [ ] Sample-/Vocal-Clearance für alle ${albumPlan.trackCount} Tracks bestätigt`,
    "- [ ] Release-Datum mind. 10–14 Tage in der Zukunft ansetzen für Spotify for Artists Editorial Pitching (Frist ≥ 7 Tage vor Release)",
    ...(tracksWithoutIsrc.length
      ? [`- [ ] Für ${tracksWithoutIsrc.length} Track(s) ohne ISRC im Distributor Auto-Assign aktivieren`]
      : ["- [x] Bestehende ISRCs für alle Tracks vorhanden"])
  ];
  fs.writeFileSync(path.join(dir, "checkliste.md"), checklistLines.join("\n") + "\n");

  const pitchMd = [
    "# Spotify for Artists – Editorial Pitch Vorlage",
    "",
    `- **Release:** ${albumPlan.artist} – ${albumPlan.title} (${albumPlan.releaseType.toUpperCase()})`,
    `- **Focus Track:** Track 01 – ${albumPlan.tracks[0]?.cleanTitle ?? ""}`,
    `- **Primary Genre:** ${albumPlan.genre}${albumPlan.subgenre ? ` -> ${albumPlan.subgenre}` : ""}`,
    `- **BPM Span:** ${albumPlan.bpmSpan ?? "n/a"}`,
    "- **Deadline:** Submit in Spotify for Artists at least 7 days before release date!",
    "",
    `## Copy-Paste Pitch (${albumPlan.spotifyEditorialPitch.length}/500 chars)`,
    "",
    albumPlan.spotifyEditorialPitch,
    ""
  ].join("\n");
  fs.writeFileSync(path.join(dir, "distributor/spotify-editorial-pitch.md"), pitchMd);

  const scArtistsMd = [
    "# SoundCloud for Artists – Distribution Copy-Paste Sheet",
    "",
    `- **Release Title:** ${albumPlan.title}`,
    `- **Release Type:** ${albumPlan.releaseType.toUpperCase()} (${albumPlan.trackCount} Tracks, ${albumPlan.totalDurationFormatted})`,
    `- **Primary Artist:** ${albumPlan.artist}`,
    `- **Primary Genre:** ${albumPlan.genre}`,
    `- **Subgenre:** ${albumPlan.subgenre ?? "(select)"}`,
    `- **Label Name:** ${meta.label ?? "(self-released)"}`,
    `- **UPC / EAN:** ${meta.upc ?? "(leave blank -> auto-assigned)"}`,
    `- **Cover Artwork:** ${coverArt ? `${coverArt.filePath} (${coverArt.width}x${coverArt.height} ${coverArt.colorMode})` : "Upload 3000x3000 px RGB PNG/JPG"}`,
    `- **SoundCloud Set Tags:** \`${albumPlan.soundcloudTagList}\``,
    "",
    "## Tracklist & Master Mapping",
    "",
    ...albumPlan.tracks.map((t) => {
      const m = t.masterMatch?.master;
      const spec = m ? `${m.format} ${m.bitsPerSample ?? "?"}-Bit / ${m.sampleRate ?? "?"} Hz (${m.distributorReady ? "OK" : m.issues.join("; ")})` : "OPEN — assign local WAV";
      return [
        `### Track ${String(t.trackNumber).padStart(2, "0")}: ${t.cleanTitle}`,
        `- **SoundCloud Source:** ${t.permalinkUrl ?? `ID ${t.id}`}`,
        `- **Local Master:** \`${m?.filePath ?? "OPEN"}\` — ${spec}`,
        `- **ISRC:** \`${t.isrc ?? "AUTO-GENERATE"}\``,
        `- **BPM / Key:** ${t.bpm ?? "-"} BPM / ${t.camelotKey ?? t.key ?? "-"}`,
        `- **Explicit:** ${t.explicit === null ? "Check (No if instrumental)" : t.explicit ? "Yes" : "No"}`,
        `- **SoundCloud Tags:** \`${t.seoTagListFormatted}\``,
        `- **Track Description:** ${t.seoDescription}`,
        ""
      ].join("\n");
    })
  ].join("\n");
  fs.writeFileSync(path.join(dir, "distributor/soundcloud-for-artists-sheet.md"), scArtistsMd);

  const distrokidMd = [
    "# DistroKid – 1-Click Upload Sheet",
    "",
    `- **Number of songs:** ${albumPlan.trackCount}`,
    `- **Artist/band name:** ${albumPlan.artist}`,
    `- **Album title:** ${albumPlan.title}`,
    `- **Primary genre:** ${albumPlan.genre}`,
    `- **Secondary genre:** ${albumPlan.subgenre ?? "Electronic"}`,
    `- **Album cover:** ${coverArt?.filePath ?? "Select 3000x3000 px JPG/PNG"}`,
    `- **Language:** ${meta.language === "zxx" ? "Instrumental (No lyrics)" : meta.language}`,
    "",
    "## Songs (upload in exact sequence)",
    "",
    ...albumPlan.tracks.map((t) => {
      const m = t.masterMatch?.master;
      return [
        `${t.trackNumber}. **${t.cleanTitle}**`,
        `   - Audio file: \`${m?.filePath ?? "OPEN (WAV required)"}\``,
        "   - Songwriter (Legal Name): `[First Last]` (100% Music)",
        `   - Explicit lyrics: ${t.explicit ? "Yes" : "No"}`,
        `   - Instrumental: ${meta.language === "zxx" ? "Yes" : "Check"}`,
        `   - Existing ISRC? ${t.isrc ? `Yes -> \`${t.isrc}\`` : "No (auto-assign)"}`
      ].join("\n");
    }),
    ""
  ].join("\n");
  fs.writeFileSync(path.join(dir, "distributor/distrokid-upload-sheet.md"), distrokidMd);

  const csvHeader = "track_number,clean_title,original_sc_title,sc_id,duration_sec,bpm,key,isrc,master_path,master_format,sample_rate,bit_depth,distributor_ready,master_sha256";
  const csvRows = albumPlan.tracks.map((t) => {
    const m = t.masterMatch?.master;
    const sha = m?.filePath && fs.existsSync(m.filePath) ? sha256File(m.filePath) : "";
    return [
      t.trackNumber,
      csvEscape(t.cleanTitle),
      csvEscape(t.title),
      csvEscape(t.id),
      t.durationSec ?? "",
      t.bpm ?? "",
      csvEscape(t.camelotKey ?? t.key ?? ""),
      csvEscape(t.isrc ?? ""),
      csvEscape(m?.filePath ?? ""),
      csvEscape(m?.format ?? ""),
      m?.sampleRate ?? "",
      m?.bitsPerSample ?? "",
      m?.distributorReady ? "true" : "false",
      sha
    ].join(",");
  });
  fs.writeFileSync(path.join(dir, "distributor/tracks-manifest.csv"), [csvHeader, ...csvRows].join("\n") + "\n");

  const scDryRunPreview = {
    playlistPayload: {
      title: albumPlan.title,
      playlist_type: albumPlan.releaseType === "album" ? "album" : "ep",
      genre: albumPlan.genre,
      tag_list: albumPlan.soundcloudTagList,
      description: albumPlan.soundcloudSetDescription
    }
  };

  fs.writeFileSync(
    path.join(dir, "distributor/album-bundle.json"),
    JSON.stringify(
      {
        albumPlan,
        coverArt,
        missingMetadataFields: missing,
        soundcloudApiPreview: scDryRunPreview
      },
      null,
      2
    ) + "\n"
  );

  const validationErrors = validateAlbumReleasePackage(dir);

  return {
    dir,
    missing,
    validationErrors,
    readyForDistributorUpload:
      validationErrors.length === 0 && tracksWithoutWav.length === 0 && coverReady
  };
}

export function validateAlbumReleasePackage(kitDir) {
  const dir = path.resolve(kitDir);
  const errors = [];
  const reqFiles = [
    "metadata.json",
    "texte/beschreibung_de.md",
    "texte/beschreibung_en.md",
    "texte/shop_de.md",
    "texte/shop_en.md",
    "tags.txt",
    "social/teaser.md",
    "social/release.md",
    "social/nachfass.md",
    "checkliste.md",
    "distributor/spotify-editorial-pitch.md",
    "distributor/soundcloud-for-artists-sheet.md",
    "distributor/distrokid-upload-sheet.md",
    "distributor/tracks-manifest.csv",
    "distributor/album-bundle.json"
  ];

  for (const f of reqFiles) {
    const p = path.join(dir, f);
    if (!fs.existsSync(p)) errors.push(`Missing file: ${f}`);
    else if (!fs.readFileSync(p, "utf8").trim()) errors.push(`Empty file: ${f}`);
  }
  if (errors.length) return errors;

  const meta = JSON.parse(fs.readFileSync(path.join(dir, "metadata.json"), "utf8"));
  const checklist = fs.readFileSync(path.join(dir, "checkliste.md"), "utf8");
  for (const k of RELEASE_META_FIELDS) {
    if (!(k in meta)) errors.push(`metadata.json: missing field '${k}'`);
    else if (meta[k] === null && !checklist.includes(`\`${k}\``)) {
      errors.push(`metadata.json: '${k}' is null, but missing under '## Offen' in checkliste.md`);
    }
  }

  const tags = fs.readFileSync(path.join(dir, "tags.txt"), "utf8").split(/\r?\n/).filter(Boolean);
  if (tags.length < 15 || tags.length > 25) errors.push(`tags.txt: ${tags.length} tags (allowed: 15-25)`);
  if (tags.some((t) => t.includes("#"))) errors.push("tags.txt: '#' hashtag symbol is forbidden");

  for (const f of ["texte/beschreibung_de.md", "texte/beschreibung_en.md"]) {
    const txt = fs.readFileSync(path.join(dir, f), "utf8");
    const sec = (h) => new RegExp(`## ${h}\\r?\\n([\\s\\S]*?)(?=\\r?\\n## |$)`).exec(txt)?.[1]?.trim() ?? "";
    if (sec("Kurz").length > 200) errors.push(`${f}: Kurz > 200 chars`);
    if (sec("Mittel").length > 500) errors.push(`${f}: Mittel > 500 chars`);
    if (sec("Lang").length > 1200) errors.push(`${f}: Lang > 1200 chars`);
  }

  for (const f of ["social/teaser.md", "social/release.md", "social/nachfass.md"]) {
    const txt = fs.readFileSync(path.join(dir, f), "utf8");
    for (const h of ["Kurz DE", "Kurz EN"]) {
      const s = new RegExp(`## ${h}\\r?\\n([\\s\\S]*?)(?=\\r?\\n## |$)`).exec(txt)?.[1]?.trim() ?? "";
      if (s.length > 300) errors.push(`${f} (${h}): > 300 chars`);
    }
  }

  return errors;
}

export { syncAlbumToSoundCloud };
