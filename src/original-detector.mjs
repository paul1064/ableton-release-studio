const OWN_VERSION_PATTERNS = [
  /\boriginal\s+mix\b/i,
  /\bextended\s+mix\b/i,
  /\bclub\s+mix\b/i,
  /\bdub\s+mix\b/i,
  /\bradio\s+edit\b/i,
  /\bvip(?:\s+mix|\s+edit)?\b/i,
  /\bremaster(?:ed)?\b/i,
  /\blive\s+jam\b/i,
  /\bhardware\s+jam\b/i
];

const THIRD_PARTY_DERIVATIVE_REGEX =
  /\b(bootleg|mashup|rework|flip|cover|tribute|unofficial|acapella|karaoke)\b/i;

const REMIX_EDIT_REGEX = /\b(remix|rmx|edit)\b/i;

const DJ_MIX_REGEX =
  /\b(dj\s*set|dj\s*mix|live\s*set|podcast|radio\s*show|guest\s*mix|b2b|promomix|promo\s*mix|mixtape)\b/i;

const WIP_SKETCH_REGEX =
  /\b(wip|sketch|preview|snippet|teaser|demo\s*v?\d*|test\s*render|unmastered|loop\s*idea)\b/i;

const SAMPLE_WARNING_REGEX =
  /\b(vocal\s*sample|sample\s*from|sampled|stems\s*from|ost\s*sample)\b/i;

function stripOwnVersionPhrases(text) {
  let out = String(text ?? "");
  for (const rx of OWN_VERSION_PATTERNS) {
    out = out.replace(new RegExp(rx.source, "gi"), " ");
  }
  return out;
}

export function cleanTrackTitle(rawTitle, accountUsername = null) {
  let t = String(rawTitle ?? "").trim();
  if (accountUsername) {
    const escaped = String(accountUsername).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    t = t.replace(new RegExp(`^${escaped}\\s*[-–—]\\s*`, "i"), "");
  }
  t = t.replace(
    /\s*[\[(]\s*(?:free\s*dl|free\s*download|out\s*now|premiere|soundcloud\s*exclusive|buy\s*link|master\s*v?\d+)\s*[\])]/gi,
    ""
  );
  t = t.replace(/\s*[\[(]\s*\d{2,3}(?:\.\d)?\s*bpm\s*[\])]/gi, "");
  return t.replace(/\s{2,}/g, " ").trim() || String(rawTitle ?? "Untitled").trim();
}

export function formatDuration(seconds) {
  const total = Math.max(0, Math.round(Number(seconds) || 0));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function classifyOriginalTrack(track, options = {}) {
  const {
    accountUsername = null,
    minOriginalSec = 75,
    maxTrackSec = 12 * 60
  } = options;

  const reasons = [];
  const warnings = [];
  let score = 90;

  const title = String(track.title ?? "").trim();
  const description = String(track.description ?? "").trim();
  const tagText = (track.tags ?? []).join(" ");
  const combinedText = `${title} ${tagText} ${description}`;
  const strippedTitleAndTags = stripOwnVersionPhrases(`${title} ${tagText}`);
  const durationSec = Number(track.durationSec ?? (track.durationMs ? track.durationMs / 1000 : 0));

  if (track.isRepost) {
    return {
      status: "excluded_non_original",
      eligibleForSpotify: false,
      confidence: 99,
      score: 0,
      cleanTitle: cleanTrackTitle(title, accountUsername),
      reasons: ["Repost from another account"],
      warnings
    };
  }

  if (durationSec > maxTrackSec || DJ_MIX_REGEX.test(`${title} ${tagText}`)) {
    reasons.push(
      durationSec > maxTrackSec
        ? `Duration (${formatDuration(durationSec)}) exceeds single-track threshold (${formatDuration(maxTrackSec)}) -> DJ Set / Live Mix`
        : "Tagged as DJ Set / Mix / Podcast"
    );
    return {
      status: "excluded_non_original",
      eligibleForSpotify: false,
      confidence: 95,
      score: 5,
      cleanTitle: cleanTrackTitle(title, accountUsername),
      reasons,
      warnings
    };
  }

  const derivativeMatch = THIRD_PARTY_DERIVATIVE_REGEX.exec(combinedText);
  if (derivativeMatch) {
    reasons.push(`Third-party derivative indicator detected ("${derivativeMatch[1]}") — ineligible without license`);
    return {
      status: "excluded_non_original",
      eligibleForSpotify: false,
      confidence: 92,
      score: 10,
      cleanTitle: cleanTrackTitle(title, accountUsername),
      reasons,
      warnings
    };
  }

  const remixMatch = REMIX_EDIT_REGEX.exec(strippedTitleAndTags);
  if (remixMatch) {
    const isOwnArtistHeader =
      accountUsername &&
      title.toLowerCase().startsWith(String(accountUsername).toLowerCase() + " -");
    if (!isOwnArtistHeader) {
      reasons.push(`Remix/Edit detected ("${remixMatch[1]}") — only cleared originals allowed for Spotify release`);
      return {
        status: "excluded_non_original",
        eligibleForSpotify: false,
        confidence: 88,
        score: 18,
        cleanTitle: cleanTrackTitle(title, accountUsername),
        reasons,
        warnings
      };
    }
    warnings.push("Own remix/edit detected in title — verify master rights");
    score -= 15;
  }

  if (durationSec > 0 && durationSec < minOriginalSec) {
    warnings.push(`Short duration (${formatDuration(durationSec)} < ${minOriginalSec}s) — possible intro/sketch`);
    score -= 30;
  }
  const wipMatch = WIP_SKETCH_REGEX.exec(`${title} ${tagText}`);
  if (wipMatch) {
    warnings.push(`Draft/WIP marker detected ("${wipMatch[1]}")`);
    score -= 30;
  }

  if (SAMPLE_WARNING_REGEX.test(combinedText)) {
    warnings.push("Sample mention found in metadata — confirm sample clearance before upload");
    score -= 20;
  }

  if (track.isrc) {
    reasons.push(`Existing ISRC (${track.isrc})`);
    score = Math.min(100, score + 8);
  }
  if (OWN_VERSION_PATTERNS.some((rx) => rx.test(title))) {
    reasons.push("Own mix suffix (Original/VIP/Club/Extended) detected");
    score = Math.min(100, score + 5);
  }
  if (durationSec >= minOriginalSec && durationSec <= maxTrackSec) {
    reasons.push(`Standard track runtime (${formatDuration(durationSec)})`);
  }

  const finalScore = Math.max(0, Math.min(100, score));
  const status = finalScore >= 70 ? "original_ready" : "needs_review";

  return {
    status,
    eligibleForSpotify: status === "original_ready",
    confidence: finalScore,
    score: finalScore,
    cleanTitle: cleanTrackTitle(title, accountUsername),
    reasons,
    warnings
  };
}

export function classifyCatalog(tracks, options = {}) {
  const evaluated = tracks.map((track) => ({
    ...track,
    classification: classifyOriginalTrack(track, options)
  }));

  return {
    all: evaluated,
    originals: evaluated.filter((t) => t.classification.status === "original_ready"),
    review: evaluated.filter((t) => t.classification.status === "needs_review"),
    excluded: evaluated.filter((t) => t.classification.status === "excluded_non_original")
  };
}
