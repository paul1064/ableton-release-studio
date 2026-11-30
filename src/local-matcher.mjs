import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { extractBpmFromText, extractKeyFromText } from "./soundcloud-client.mjs";

const AUDIO_EXTENSIONS = new Set([".wav", ".flac", ".aiff", ".aif", ".mp3", ".m4a", ".ogg"]);
const IMAGE_EXTENSIONS = new Set([".png", ".jpg", ".jpeg"]);

function readHeaderSlice(filePath, maxBytes = 65536) {
  const stat = fs.statSync(filePath);
  const len = Math.min(stat.size, maxBytes);
  const buf = Buffer.alloc(len);
  const fd = fs.openSync(filePath, "r");
  try {
    fs.readSync(fd, buf, 0, len, 0);
  } finally {
    fs.closeSync(fd);
  }
  return { buf, fileSize: stat.size };
}

export function parseWavHeader(buf, fileSize = buf.length) {
  if (buf.length < 44) return null;
  const riff = buf.toString("ascii", 0, 4);
  const wave = buf.toString("ascii", 8, 12);
  if ((riff !== "RIFF" && riff !== "RF64") || wave !== "WAVE") return null;

  let offset = 12;
  let fmt = null;
  let dataBytes = null;

  while (offset + 8 <= buf.length) {
    const chunkId = buf.toString("ascii", offset, offset + 4);
    const chunkSize = buf.readUInt32LE(offset + 4);

    if (chunkId === "fmt " && offset + 24 <= buf.length) {
      let audioFormat = buf.readUInt16LE(offset + 8);
      const channels = buf.readUInt16LE(offset + 10);
      const sampleRate = buf.readUInt32LE(offset + 12);
      const byteRate = buf.readUInt32LE(offset + 16);
      const bitsPerSample = buf.readUInt16LE(offset + 22);
      if (audioFormat === 0xfffe && chunkSize >= 40 && offset + 34 <= buf.length) {
        audioFormat = buf.readUInt16LE(offset + 32);
      }
      fmt = {
        format: "WAV",
        encoding: audioFormat === 1 ? "PCM" : audioFormat === 3 ? "IEEE_FLOAT" : `FMT_${audioFormat}`,
        channels,
        sampleRate,
        byteRate,
        bitsPerSample
      };
    } else if (chunkId === "data") {
      dataBytes = chunkSize === 0xffffffff ? Math.max(0, fileSize - (offset + 8)) : chunkSize;
      break;
    }

    const padded = chunkSize + (chunkSize % 2);
    if (padded < 0 || offset + 8 + padded <= offset) break;
    offset += 8 + padded;
  }

  if (!fmt) return null;
  const effectiveDataBytes = dataBytes !== null ? dataBytes : Math.max(0, fileSize - 44);
  const durationSec = fmt.byteRate > 0 ? Math.round((effectiveDataBytes / fmt.byteRate) * 10) / 10 : 0;

  return {
    ...fmt,
    durationSec,
    lossless: true
  };
}

export function parseFlacHeader(buf) {
  if (buf.length < 42 || buf.toString("ascii", 0, 4) !== "fLaC") return null;
  const blockType = buf[4] & 0x7f;
  if (blockType !== 0) return null;

  const sampleRate = (buf[18] << 12) | (buf[19] << 4) | (buf[20] >> 4);
  const channels = ((buf[20] >> 1) & 0x07) + 1;
  const bitsPerSample = (((buf[20] & 0x01) << 4) | (buf[21] >> 4)) + 1;
  const totalSamples = (buf[21] & 0x0f) * 2 ** 32 + buf.readUInt32BE(22);
  const durationSec = sampleRate > 0 ? Math.round((totalSamples / sampleRate) * 10) / 10 : 0;

  return {
    format: "FLAC",
    encoding: "FLAC",
    channels,
    sampleRate,
    bitsPerSample,
    durationSec,
    lossless: true
  };
}

export function inspectAudioMaster(filePath) {
  const resolved = path.resolve(filePath);
  const ext = path.extname(resolved).toLowerCase();
  const { buf, fileSize } = readHeaderSlice(resolved);
  const baseName = path.basename(resolved, ext);

  let info = null;
  if (ext === ".wav") info = parseWavHeader(buf, fileSize);
  else if (ext === ".flac") info = parseFlacHeader(buf);
  else if (ext === ".aiff" || ext === ".aif") {
    info = {
      format: "AIFF",
      encoding: "PCM",
      channels: 2,
      sampleRate: null,
      bitsPerSample: null,
      durationSec: null,
      lossless: true
    };
  } else {
    info = {
      format: ext.replace(".", "").toUpperCase() || "UNKNOWN",
      encoding: "LOSSY",
      channels: null,
      sampleRate: null,
      bitsPerSample: null,
      durationSec: null,
      lossless: false
    };
  }

  const issues = [];
  const warnings = [];

  if (!info) {
    issues.push("Corrupted or unrecognized audio header");
  } else {
    if (!info.lossless) {
      issues.push(`${info.format} is lossy — Spotify/distributors require lossless WAV or FLAC`);
    }
    if (info.channels !== null && info.channels !== 2) {
      warnings.push(`Channel count is ${info.channels} (2-channel stereo recommended)`);
    }
    if (info.sampleRate !== null && info.sampleRate < 44100) {
      issues.push(`Sample rate too low (${info.sampleRate} Hz < 44100 Hz)`);
    }
    if (info.bitsPerSample !== null && info.bitsPerSample < 16) {
      issues.push(`Bit depth too low (${info.bitsPerSample} bit < 16 bit)`);
    }
    if (info.encoding === "IEEE_FLOAT" || info.bitsPerSample === 32) {
      warnings.push("32-bit float WAV detected — dithered 24-bit or 16-bit PCM recommended for distributors");
    }
  }

  return {
    filePath: resolved,
    fileName: path.basename(resolved),
    stem: baseName,
    fileSize,
    bpmHint: extractBpmFromText(baseName),
    keyHint: extractKeyFromText(baseName),
    ...(info ?? {
      format: ext.replace(".", "").toUpperCase(),
      encoding: "INVALID",
      channels: null,
      sampleRate: null,
      bitsPerSample: null,
      durationSec: null,
      lossless: false
    }),
    distributorReady: issues.length === 0,
    issues,
    warnings
  };
}

export function inspectCoverArt(filePath) {
  const resolved = path.resolve(filePath);
  const ext = path.extname(resolved).toLowerCase();
  const { buf, fileSize } = readHeaderSlice(resolved, 65536);

  let width = null;
  let height = null;
  let colorMode = "UNKNOWN";
  let format = ext.replace(".", "").toUpperCase();

  if (
    buf.length >= 26 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47
  ) {
    format = "PNG";
    width = buf.readUInt32BE(16);
    height = buf.readUInt32BE(20);
    const colorType = buf[25];
    colorMode = colorType === 2 ? "RGB" : colorType === 6 ? "RGBA" : colorType === 3 ? "INDEXED" : "GRAYSCALE";
  } else if (buf.length >= 4 && buf[0] === 0xff && buf[1] === 0xd8) {
    format = "JPEG";
    let pos = 2;
    while (pos + 9 < buf.length) {
      if (buf[pos] !== 0xff) {
        pos += 1;
        continue;
      }
      while (pos < buf.length && buf[pos] === 0xff) pos += 1;
      if (pos >= buf.length) break;
      const marker = buf[pos];
      pos += 1;
      if (marker === 0xd8 || marker === 0xd9 || (marker >= 0xd0 && marker <= 0xd7)) continue;
      if (pos + 2 > buf.length) break;
      const segLen = buf.readUInt16BE(pos);
      if ((marker === 0xc0 || marker === 0xc1 || marker === 0xc2) && pos + 8 <= buf.length) {
        height = buf.readUInt16BE(pos + 3);
        width = buf.readUInt16BE(pos + 5);
        const comps = buf[pos + 7];
        colorMode = comps === 3 ? "RGB" : comps === 4 ? "CMYK" : "GRAYSCALE";
        break;
      }
      if (segLen < 2) break;
      pos += segLen;
    }
  }

  const issues = [];
  const warnings = [];

  if (!width || !height) {
    issues.push("Could not read image dimensions (PNG/JPEG supported)");
  } else {
    if (width !== height) {
      issues.push(`Artwork is not square (${width}x${height} px — 1:1 required)`);
    }
    if (width < 3000 || height < 3000) {
      issues.push(`Resolution below distributor spec (${width}x${height} px — >= 3000x3000 px required)`);
    }
    if (width > 6000 || height > 6000) {
      warnings.push(`Very large dimensions (${width}x${height} px — some distributors cap at 6000x6000 px)`);
    }
  }

  if (colorMode === "CMYK") {
    issues.push("CMYK color space detected — Spotify/DistroKid require RGB");
  } else if (colorMode === "RGBA") {
    warnings.push("RGBA alpha channel detected — flatten to 24-bit RGB before upload");
  }

  return {
    filePath: resolved,
    fileName: path.basename(resolved),
    fileSize,
    format,
    width,
    height,
    colorMode,
    distributorReady: issues.length === 0,
    issues,
    warnings
  };
}

export function scanLocalMastersDirectory(dirPath, maxDepth = 4) {
  const resolved = path.resolve(dirPath);
  if (!fs.existsSync(resolved)) {
    throw new Error(`Masters directory does not exist: ${resolved}`);
  }

  const audioMasters = [];
  const coverCandidates = [];

  function walk(current, depth) {
    if (depth > maxDepth) return;
    const entries = fs.readdirSync(current, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.name.startsWith(".") || entry.name === "node_modules") continue;
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        walk(full, depth + 1);
      } else if (entry.isFile()) {
        const ext = path.extname(entry.name).toLowerCase();
        if (AUDIO_EXTENSIONS.has(ext)) {
          audioMasters.push(inspectAudioMaster(full));
        } else if (IMAGE_EXTENSIONS.has(ext)) {
          coverCandidates.push(inspectCoverArt(full));
        }
      }
    }
  }

  walk(resolved, 0);

  coverCandidates.sort((a, b) => {
    if (a.distributorReady !== b.distributorReady) return a.distributorReady ? -1 : 1;
    return (b.width ?? 0) - (a.width ?? 0);
  });

  return {
    directory: resolved,
    audioMasters,
    coverCandidates
  };
}

export function normalizeMatchTokens(input) {
  return String(input ?? "")
    .toLowerCase()
    .replace(/[_.\-–—()[\]]+/g, " ")
    .replace(/\b(master|mastered|final|v\d+|mixdown|render|premaster|24bit|16bit|44k|48k|96k|192k|\d{2,3}bpm)\b/g, " ")
    .replace(/^\s*\d{1,2}\s+/, "")
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);
}

function computeSimilarity(track, master) {
  const trackTokens = normalizeMatchTokens(track.classification?.cleanTitle ?? track.title);
  const masterTokens = normalizeMatchTokens(master.stem);
  if (!trackTokens.length || !masterTokens.length) return 0;

  const masterSet = new Set(masterTokens);
  let shared = 0;
  for (const t of trackTokens) {
    if (masterSet.has(t)) shared += 1;
    else if (masterTokens.some((m) => m.includes(t) || t.includes(m))) shared += 0.65;
  }

  const jaccard = shared / Math.max(trackTokens.length, masterTokens.length);
  let score = jaccard * 80;

  if (track.durationSec && master.durationSec) {
    const diff = Math.abs(track.durationSec - master.durationSec);
    if (diff <= 3) score += 20;
    else if (diff <= 8) score += 8;
    else if (diff > 25) score -= 25;
  }

  if (master.distributorReady) score += 5;
  else if (master.lossless) score += 2;

  return Math.max(0, Math.min(100, Math.round(score)));
}

export function matchTracksToLocalMasters(tracks, audioMasters, minScore = 45) {
  const pairs = [];
  for (const track of tracks) {
    for (const master of audioMasters) {
      const score = computeSimilarity(track, master);
      if (score >= minScore) {
        pairs.push({ trackId: track.id, masterPath: master.filePath, score, master });
      }
    }
  }
  pairs.sort((a, b) => b.score - a.score);

  const assignedTracks = new Map();
  const usedMasters = new Set();
  for (const pair of pairs) {
    if (assignedTracks.has(pair.trackId) || usedMasters.has(pair.masterPath)) continue;
    assignedTracks.set(pair.trackId, {
      matchScore: pair.score,
      master: pair.master
    });
    usedMasters.add(pair.masterPath);
  }

  return tracks.map((track) => {
    const hit = assignedTracks.get(track.id) ?? null;
    return {
      ...track,
      bpm: track.bpm ?? hit?.master.bpmHint ?? null,
      key: track.key ?? hit?.master.keyHint ?? null,
      masterMatch: hit
    };
  });
}

export function sha256File(filePath) {
  const hash = crypto.createHash("sha256");
  const buf = fs.readFileSync(filePath);
  hash.update(buf);
  return hash.digest("hex");
}
