import {
  addEvidence,
  fetchText,
  logStep,
  nowIso,
  parseHumanDate,
  readJson,
  todayIso,
  writeJsonIfChanged,
} from "../lib/refresh-utils.mjs";

const NINTENDO_URL = "https://en-americas-support.nintendo.com/app/answers/detail/a_id/68473";
const YLS8_URL = "https://yls8.mtheall.com/ninupdates/reports.php";

const versionWeight = (version) =>
  String(version)
    .split(".")
    .reduce((sum, part, index) => sum + Number(part || 0) * Math.pow(100, 3 - index), 0);

const latestFromYls8 = (text) => {
  const matches = [...text.matchAll(/\b(\d{1,2}\.\d{1,2}\.\d{1,2})\b/g)].map((match) => match[1]);
  if (!matches.length) return null;
  return matches.sort((a, b) => versionWeight(a) - versionWeight(b)).at(-1);
};

export const runFirmware = async () => {
  const doc = await readJson("firmware");
  const releases = doc.releases || [];
  const review = [];
  let latest = null;
  let observedOn = todayIso();
  let officialText = "";

  try {
    const { text, status } = await fetchText(NINTENDO_URL, {
      cacheKey: "nintendo-switch2-update",
      ttlMs: 6 * 60 * 60 * 1000,
      timeoutMs: 30000,
    });
    if (status >= 400) throw new Error(`HTTP ${status}`);
    officialText = text;
    const stripped = text.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
    const match = stripped.match(/Ver\.\s*(\d{1,2}\.\d{1,2}\.\d{1,2})\s*\(Released\s+([^)]+)\)/i);
    if (match) {
      latest = match[1];
      observedOn = parseHumanDate(match[2]) || todayIso();
    }
  } catch (error) {
    logStep(`firmware: Nintendo page failed (${error.message}); falling back to yls8`);
  }

  if (!latest) {
    try {
      const { text } = await fetchText(YLS8_URL, {
        cacheKey: "yls8-reports",
        ttlMs: 6 * 60 * 60 * 1000,
        timeoutMs: 30000,
      });
      latest = latestFromYls8(text.replace(/<[^>]+>/g, " "));
      if (latest) observedOn = todayIso();
    } catch (error) {
      logStep(`firmware: yls8 failed (${error.message})`);
    }
  }

  if (!latest) {
    review.push({
      kind: "source", refreshFailed: true,
      title: "Firmware source unavailable",
      detail: "Neither the Nintendo update page nor yls8 could be parsed.",
      url: NINTENDO_URL,
    });
    return review;
  }

  const officialEvidence = {
    id: "nintendo-update",
    tier: 0,
    name: "Nintendo Switch 2 system update",
    url: NINTENDO_URL,
    kind: "official",
    observedOn,
  };

  let release = releases.find((item) => item.version === latest);
  let changed = false;

  if (!release) {
    release = {
      version: latest,
      releasedOn: observedOn,
      state: "unverified",
      entry: "unknown",
      homebrew: "unknown",
      persistence: false,
      coldboot: false,
      donorGameRequired: true,
      pcRequired: true,
      works: "Not verified yet. Check the scene sources before updating or attempting a hack.",
      needs: "A scene report and a public source before this firmware gets a verdict.",
      breaksOnUpdate: "Unknown until the scene tests the new firmware.",
      risk: "Unknown. Treat a new firmware as closing the current path until proven otherwise.",
      summary: `Firmware ${latest} is official. The hack verdict is not verified yet.`,
      evidence: [officialEvidence],
    };
    releases.push(release);
    changed = true;
    review.push({
      kind: "firmware",
      title: `Firmware ${latest} is official`,
      detail: `Nintendo lists ${latest} released ${observedOn}. Add the row and confirm the hack verdict before marking anything safe.`,
      url: NINTENDO_URL,
    });
  } else {
    if (release.releasedOn !== observedOn) {
      release.releasedOn = observedOn;
      changed = true;
    }
    const next = addEvidence(release.evidence, officialEvidence);
    if (JSON.stringify(next) !== JSON.stringify(release.evidence)) {
      release.evidence = next;
      changed = true;
    }
  }

  const latestKnown = releases
    .map((item) => item.version)
    .sort((a, b) => versionWeight(a) - versionWeight(b))
    .at(-1);

  if (latestKnown && versionWeight(latestKnown) > versionWeight(latest)) {
    review.push({
      kind: "firmware",
      title: `Firmware list has a newer row than the official page`,
      detail: `The data file has ${latestKnown}; the official page reports ${latest}. Confirm the newer row is still valid.`,
      url: NINTENDO_URL,
    });
  }

  if (changed) {
    doc.updatedAt = nowIso();
    await writeJsonIfChanged("firmware", doc);
  }

  logStep(`firmware: official latest ${latest} (${observedOn})`);
  return review;
};
