import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";

export function writeSyntheticWav(filePath, {
  sampleRate = 48000,
  bitsPerSample = 24,
  channels = 2,
  declaredDurationSec = 312,
  actualSampleFrames = 64
} = {}) {
  const bytesPerSample = bitsPerSample / 8;
  const blockAlign = channels * bytesPerSample;
  const byteRate = sampleRate * blockAlign;
  const declaredDataBytes = Math.round(declaredDurationSec * byteRate);
  const actualPayloadBytes = actualSampleFrames * blockAlign;

  const header = Buffer.alloc(44 + actualPayloadBytes);
  header.write("RIFF", 0, "ascii");
  header.writeUInt32LE(36 + declaredDataBytes, 4);
  header.write("WAVE", 8, "ascii");
  header.write("fmt ", 12, "ascii");
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write("data", 36, "ascii");
  header.writeUInt32LE(declaredDataBytes, 40);

  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, header);
  return filePath;
}

export function writeSyntheticPngHeader(filePath, {
  width = 3000,
  height = 3000,
  colorType = 2
} = {}) {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdrData = Buffer.alloc(13);
  ihdrData.writeUInt32BE(width, 0);
  ihdrData.writeUInt32BE(height, 4);
  ihdrData[8] = 8;
  ihdrData[9] = colorType;
  ihdrData[10] = 0;
  ihdrData[11] = 0;
  ihdrData[12] = 0;

  const makeChunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const typeBuf = Buffer.from(type, "ascii");
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(zlib.crc32(Buffer.concat([typeBuf, data])) >>> 0, 0);
    return Buffer.concat([len, typeBuf, data, crc]);
  };

  const ihdr = makeChunk("IHDR", ihdrData);
  const idat = makeChunk("IDAT", zlib.deflateSync(Buffer.from([0, 12, 18, 28])));
  const iend = makeChunk("IEND", Buffer.alloc(0));

  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, Buffer.concat([sig, ihdr, idat, iend]));
  return filePath;
}

export function createDemoCatalogAndMasters(baseDir = path.join(os.tmpdir(), "ars-album-demo"), { artistUsername = "StudioArtist" } = {}) {
  const mastersDir = path.join(baseDir, "masters");
  fs.mkdirSync(mastersDir, { recursive: true });

  writeSyntheticWav(path.join(mastersDir, "01_Kali_Signal_155bpm_Fm_24bit_Master.wav"), {
    sampleRate: 48000,
    bitsPerSample: 24,
    declaredDurationSec: 324
  });
  writeSyntheticWav(path.join(mastersDir, "02_Subwoofer_Ritual_158bpm_Cm_Master_v2.wav"), {
    sampleRate: 48000,
    bitsPerSample: 24,
    declaredDurationSec: 348
  });
  writeSyntheticWav(path.join(mastersDir, "03_Yuga_Horizon_VIP_160bpm_Gm_Master.wav"), {
    sampleRate: 48000,
    bitsPerSample: 24,
    declaredDurationSec: 336
  });
  writeSyntheticWav(path.join(mastersDir, "04_Warehouse_Resonance_152bpm_Bbm_Master.wav"), {
    sampleRate: 44100,
    bitsPerSample: 24,
    declaredDurationSec: 310
  });
  writeSyntheticPngHeader(path.join(mastersDir, "cover_3000x3000_rgb.png"), {
    width: 3000,
    height: 3000,
    colorType: 2
  });

  const slugUser = artistUsername.toLowerCase().replace(/[^a-z0-9]+/g, "");
  const rawSoundCloudPayload = {
    account: {
      id: "230023",
      username: artistUsername,
      permalink_url: `https://soundcloud.com/${slugUser}`
    },
    tracks: [
      {
        id: 900101,
        user_id: 230023,
        title: `${artistUsername} - Kali Signal [FREE DL] [155 BPM]`,
        genre: "Hard Tekno",
        tag_list: '"hard tekno" tribe acid modular 155bpm',
        duration: 324000,
        bpm: 155,
        key_signature: "Fm",
        permalink_url: `https://soundcloud.com/${slugUser}/kali-signal`
      },
      {
        id: 900102,
        user_id: 230023,
        title: "Subwoofer Ritual (Original Mix)",
        genre: "Tribe Tekno",
        tag_list: 'tekno tribe "sound system" dark',
        duration: 348000,
        bpm: 158,
        key_signature: "Cm",
        permalink_url: `https://soundcloud.com/${slugUser}/subwoofer-ritual`
      },
      {
        id: 900103,
        user_id: 230023,
        title: "Yuga Horizon (VIP Mix)",
        genre: "Hard Tekno",
        tag_list: "hardtek tribe acid warehouse",
        duration: 336000,
        bpm: 160,
        key_signature: "Gm",
        publisher_metadata: { isrc: "DEAA12600023", explicit: false },
        permalink_url: `https://soundcloud.com/${slugUser}/yuga-horizon-vip`
      },
      {
        id: 900104,
        user_id: 230023,
        title: "Warehouse Resonance [OUT NOW]",
        genre: "Acid Tekno",
        tag_list: '"acid tekno" hypnotic analog',
        duration: 310000,
        bpm: 152,
        key_signature: "Bbm",
        permalink_url: `https://soundcloud.com/${slugUser}/warehouse-resonance`
      },
      {
        id: 900105,
        user_id: 230023,
        title: `Classic Artist - Rave Anthem (${artistUsername} Bootleg)`,
        genre: "Tekno",
        tag_list: "bootleg rave",
        duration: 295000,
        permalink_url: `https://soundcloud.com/${slugUser}/bootleg-cut`
      },
      {
        id: 900106,
        user_id: 230023,
        title: "Warehouse Freetekno Live Set 2026",
        genre: "Tekno",
        tag_list: '"dj set" live',
        duration: 3720000,
        permalink_url: `https://soundcloud.com/${slugUser}/live-set-2026`
      },
      {
        id: 900107,
        user_id: 999888,
        type: "track-repost",
        title: "Guest Producer - Acid Line",
        genre: "Acid",
        duration: 315000
      },
      {
        id: 900108,
        user_id: 230023,
        title: "909 Kick Sketch WIP v1",
        genre: "Tekno",
        tag_list: "wip sketch",
        duration: 48000
      }
    ]
  };

  return {
    baseDir,
    mastersDir,
    rawSoundCloudPayload
  };
}
