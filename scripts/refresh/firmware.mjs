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

  try {
    const { text, status, stale } = await fetchText(NINTENDO_URL, {
      cacheKey: "nintendo-switch2-update",
      ttlMs: 6 * 60 * 60 * 1000,
      timeoutMs: 30000,
    });
    if (status !== 200 || stale) throw new Error(`HTTP ${status}`);
    const stripped = text.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
    const match = stripped.match(/Ver\.\s*(\d{1,2}\.\d{1,2}\.\d{1,2})\s*\(Released\s+([^)]+)\)/i);
    if (match) {
      const date = parseHumanDate(match[2]);
      if (date && date <= todayIso() && Number.isFinite(Date.parse(date)) && new Date(date).toISOString().startsWith(date)) {
        latest = match[1];
        observedOn = date;
      }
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
      if (latest) return [{
        kind: "firmware", refreshFailed: true, title: "Firmware source needs confirmation",
        detail: "Secondary feed suggests " + latest + ". No dated Nintendo match, keeping existing releases.",
        url: YLS8_URL,
      }];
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

  if (releases.some(row => versionWeight(row.version) > versionWeight(latest))) {
    return [{kind:"firmware", refreshFailed:true, title:"Older firmware appeared as latest", detail:latest}];
  }
  if (observedOn < (await readJson("meter")).launch) {
    return [{ kind: "firmware", refreshFailed: true, title: "Firmware date predates console launch", detail: latest }];
  }
  if (releases.some(row => row.version !== latest && row.releasedOn > observedOn)) {
    // A dated official listing can arrive late. Record a new version only as
    // unverified and keep any existing date until the discrepancy is reviewed.
    review.push({
      kind: "firmware", refreshFailed: true, title: "Firmware dates are out of order", detail: latest,
    });
    if (release) return review;
  }
  if (!release) {
    release = {
      version: latest,
      releasedOn: observedOn,
      state: "unverified",
      entry: "unknown",
      homebrew: "unknown",
      persistence: null,
      coldboot: null,
      donorGameRequired: null,
      pcRequired: null,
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

  if (changed) {
    doc.updatedAt = nowIso();
    await writeJsonIfChanged("firmware", doc);
  }

  logStep(`firmware: official latest ${latest} (${observedOn})`);
  return review;
};
