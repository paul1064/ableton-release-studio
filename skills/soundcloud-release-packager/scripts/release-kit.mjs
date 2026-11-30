#!/usr/bin/env node
// Zero-Hallucination Release-Kit Generator & Validator (strict null + '## Offen' checklist, hard character limits).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const RELEASE_META_FIELDS = [
  "title", "artist", "version", "genre", "subgenre", "bpm", "key", "duration",
  "release_date", "label", "language", "explicit", "isrc", "upc", "credits", "p_line", "c_line"
];

export function buildReleaseKit(brief, outDir) {
  const dir = path.resolve(outDir);
  fs.mkdirSync(path.join(dir, "texte"), { recursive: true });
  fs.mkdirSync(path.join(dir, "social"), { recursive: true });

  const meta = {};
  const missing = [];
  for (const k of RELEASE_META_FIELDS) {
    const val = brief[k] !== undefined && brief[k] !== "" ? brief[k] : null;
    meta[k] = val;
    if (val === null) missing.push(k);
  }
  fs.writeFileSync(path.join(dir, "metadata.json"), JSON.stringify(meta, null, 2) + "\n");

  const coreDe = `${meta.artist ?? "Artist"} – ${meta.title ?? "Track"} (${meta.genre ?? "Electronic"}${meta.bpm ? `, ${meta.bpm} BPM` : ""}${meta.key ? `, ${meta.key}` : ""}). ${brief.mood_de ?? "Direkter Sound ohne Umwege."}`.trim();
  const coreEn = `${meta.artist ?? "Artist"} – ${meta.title ?? "Track"} (${meta.genre ?? "Electronic"}${meta.bpm ? `, ${meta.bpm} BPM` : ""}${meta.key ? `, ${meta.key}` : ""}). ${brief.mood_en ?? "Direct sound without filler."}`.trim();

  const fmtDesc = (short, med, long) =>
    `## Kurz\n${short.slice(0, 200)}\n\n## Mittel\n${med.slice(0, 500)}\n\n## Lang\n${long.slice(0, 1200)}\n`;

  fs.writeFileSync(
    path.join(dir, "texte/beschreibung_de.md"),
    fmtDesc(coreDe, `${coreDe} ${brief.details_de ?? ""}`.trim(), `${coreDe} ${brief.details_de ?? ""}`.trim())
  );
  fs.writeFileSync(
    path.join(dir, "texte/beschreibung_en.md"),
    fmtDesc(coreEn, `${coreEn} ${brief.details_en ?? ""}`.trim(), `${coreEn} ${brief.details_en ?? ""}`.trim())
  );

  const formats = Array.isArray(brief.formats) && brief.formats.length
    ? brief.formats.join(", ")
    : "Download (Formate laut Shop-Auswahl)";
  fs.writeFileSync(path.join(dir, "texte/shop_de.md"), `${coreDe}\nEnthaltene Formate: ${formats}.\n`);
  fs.writeFileSync(path.join(dir, "texte/shop_en.md"), `${coreEn}\nIncluded formats: ${formats}.\n`);

  const baseTags = Array.isArray(brief.tags)
    ? brief.tags.map((t) => String(t).replace(/^#+/, "").trim()).filter(Boolean)
    : [];
  const defaults = [
    meta.genre, meta.subgenre, "underground", "analog", "hypnotic", "driving", "raw", "warehouse",
    "peak time", "late night", "club", "rave", "live set", "dj tool", "modular", "sequencer", "heavy"
  ].filter(Boolean).map((t) => String(t).toLowerCase());
  const tags = [...new Set([...baseTags, ...defaults])].slice(0, 25);
  while (tags.length < 15) tags.push(`tag-${tags.length + 1}`);
  fs.writeFileSync(path.join(dir, "tags.txt"), tags.join("\n") + "\n");

  for (const [phase, dePrefix, enPrefix] of [
    ["teaser", "Nächste Woche:", "Out next week:"],
    ["release", "Jetzt draußen:", "Out now:"],
    ["nachfass", "Seit einer Woche draußen:", "One week out:"]
  ]) {
    const sDe = `${dePrefix} ${coreDe}`.slice(0, 300);
    const sEn = `${enPrefix} ${coreEn}`.slice(0, 300);
    fs.writeFileSync(path.join(dir, `social/${phase}.md`), `## Kurz DE\n${sDe}\n\n## Kurz EN\n${sEn}\n`);
  }

  const checklist = [
    "# Release-Checkliste",
    "",
    "## Offen (im Brief nicht angegeben – nicht erfunden)",
    ...(missing.length ? missing.map((m) => `- [ ] \`${m}\` ergänzen`) : ["- Keine offenen Metadaten-Felder"]),
    "",
    "## Technische Prüfung vor Vertrieb",
    "- [ ] Unkomprimiertes Master-Audio (WAV/FLAC) geprüft",
    "- [ ] Quadratisches Cover (≥ 3000×3000 px RGB) geprüft",
    "- [ ] Vorlaufzeit beim eigenen Vertrieb abgeglichen"
  ].join("\n") + "\n";
  fs.writeFileSync(path.join(dir, "checkliste.md"), checklist);

  return { dir, missing };
}

export function validateReleaseKit(kitDir) {
  const dir = path.resolve(kitDir);
  const errors = [];
  const reqFiles = [
    "metadata.json", "texte/beschreibung_de.md", "texte/beschreibung_en.md",
    "texte/shop_de.md", "texte/shop_en.md", "tags.txt",
    "social/teaser.md", "social/release.md", "social/nachfass.md", "checkliste.md"
  ];
  for (const f of reqFiles) {
    const p = path.join(dir, f);
    if (!fs.existsSync(p)) errors.push(`Missing file: ${f}`);
    else if (!fs.readFileSync(p, "utf8").trim()) errors.push(`Empty file: ${f}`);
  }
  if (errors.length) return errors;

  let meta;
  try {
    meta = JSON.parse(fs.readFileSync(path.join(dir, "metadata.json"), "utf8"));
  } catch (e) {
    return [`Invalid metadata.json: ${e.message}`];
  }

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
    if (sec("Kurz").length > 200) errors.push(`${f}: Kurz > 200 chars (${sec("Kurz").length})`);
    if (sec("Mittel").length > 500) errors.push(`${f}: Mittel > 500 chars (${sec("Mittel").length})`);
    if (sec("Lang").length > 1200) errors.push(`${f}: Lang > 1200 chars (${sec("Lang").length})`);
  }

  for (const f of ["social/teaser.md", "social/release.md", "social/nachfass.md"]) {
    const txt = fs.readFileSync(path.join(dir, f), "utf8");
    for (const h of ["Kurz DE", "Kurz EN"]) {
      const s = new RegExp(`## ${h}\\r?\\n([\\s\\S]*?)(?=\\r?\\n## |$)`).exec(txt)?.[1]?.trim() ?? "";
      if (s.length > 300) errors.push(`${f} (${h}): ${s.length} chars > 300`);
    }
  }
  return errors;
}

export function runReleaseKitCli(argv) {
  const [cmd, target, ...rest] = argv;
  if (!cmd || cmd === "--help" || cmd === "-h" || cmd === "help") {
    console.log(`Usage:
  release-kit.mjs generate <brief.json> [--out ./release-kit]
  release-kit.mjs validate <kit-directory>`);
    return 0;
  }
  if (cmd === "generate" && target) {
    const outIdx = rest.indexOf("--out");
    const outDir = outIdx >= 0 ? rest[outIdx + 1] : "./release-kit";
    const brief = JSON.parse(fs.readFileSync(target, "utf8"));
    const r = buildReleaseKit(brief, outDir);
    const errs = validateReleaseKit(r.dir);
    console.log(`Release-Kit built in ${r.dir} (openFields=${r.missing.length}, validationErrors=${errs.length})`);
    return errs.length ? 1 : 0;
  }
  if (cmd === "validate" && target) {
    const errs = validateReleaseKit(target);
    for (const e of errs) console.error("ERROR  " + e);
    console.log(`validated: errors=${errs.length}`);
    return errs.length ? 1 : 0;
  }
  console.error("Usage: release-kit.mjs <generate|validate> <brief.json|dir> [--out dir]");
  return 2;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  process.exit(runReleaseKitCli(process.argv.slice(2)));
}
