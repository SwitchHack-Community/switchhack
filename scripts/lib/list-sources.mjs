import { fetchText, parseHumanDate } from "./refresh-utils.mjs";

const FULL_GAME_URL = "https://www.nintendolife.com/guides/every-nintendo-switch-2-physical-release-with-the-full-game-on-the-cart";
const KEY_CARD_URL = "https://nintendoeverything.com/list-of-all-nintendo-switch-2-games-with-a-game-key-card-release/";
const NL_KEY_CARD_URL = "https://www.nintendolife.com/guides/every-nintendo-switch-2-game-key-card-release";

const decodeEntities = (value) =>
  String(value || "")
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCharCode(parseInt(code, 16)))
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&ndash;/g, "–")
    .replace(/&mdash;/g, "—")
    .replace(/&hellip;/g, "…");

const htmlToText = (html) =>
  decodeEntities(
    String(html || "")
      .replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, "")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/(p|li|h[1-6]|div|tr|td|section|article)>/gi, "\n")
      .replace(/<[^>]+>/g, " ")
  )
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n+/g, "\n")
    .trim();

const cleanTitle = (value) =>
  decodeEntities(value)
    .replace(/\s*\(Switch 2\)\s*$/i, "")
    .replace(/\s+/g, " ")
    .trim();

export const fetchFullGameList = async () => {
  const { text, status, stale } = await fetchText(FULL_GAME_URL, {
    cacheKey: "nintendo-life-full-games",
    ttlMs: 6 * 60 * 60 * 1000,
    timeoutMs: 30000,
  });
  if (status !== 200 || stale) throw new Error(`Nintendo Life returned HTTP ${status}`);

  const plain = htmlToText(text);
  let start = plain.indexOf("We'll keep this list updated");
  if (start < 0) start = plain.indexOf("We’ll keep this list updated");
  if (start < 0) start = plain.indexOf("Absolum - Nintendo Switch 2 Edition");
  if (start < 0) start = plain.indexOf("Confirmed 'Real' Nintendo Switch 2 Physical Games");
  let end = plain.indexOf("'Proper' Switch 2 Physical Games FAQ", start);
  if (end < 0) end = plain.indexOf("Related", start);
  if (start < 0 && (!/<(?:p|li)\b/i.test(text) || /temporarily unavailable|access denied|service unavailable|just a moment/i.test(plain))) {
    throw new Error("Missing key-card list");
  }
  const section = plain.slice(start >= 0 ? start : 0, end > start ? end : undefined);
  const lines = section
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

  const entries = [];
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (!line.endsWith("(Switch 2)")) continue;
    const next = lines[index + 1] || "";
    if (!/^\d/.test(next)) continue;
    const parts = next.split("/").map((part) => part.trim());
    const releasedOn = parseHumanDate(parts[0]);
    if (!releasedOn) continue;
    entries.push({
      title: cleanTitle(line),
      releasedOn,
      publisher: parts[1] || "Unknown",
      developer: parts[2] || "",
      sourceUrl: FULL_GAME_URL,
      sourceName: "Nintendo Life full-game list",
    });
  }
  if (!entries.length) throw new Error("No game list entries parsed");
  return entries;
};

export const fetchKeyCardList = async () => {
  const { text, status, stale } = await fetchText(KEY_CARD_URL, {
    cacheKey: "nintendo-everything-key-cards",
    ttlMs: 6 * 60 * 60 * 1000,
    timeoutMs: 30000,
  });
  if (status !== 200 || stale) throw new Error(`Nintendo Everything returned HTTP ${status}`);

  const plain = htmlToText(text);
  let start = plain.indexOf("Every Nintendo Switch 2 game with a game-key card release");
  if (start < 0) start = plain.indexOf("Every Nintendo Switch 2 game with a game-key card");
  let end = plain.indexOf("Leave a Reply", start);
  if (end < 0) end = plain.indexOf("We'll keep this post updated", start);
  if (end < 0) end = plain.indexOf("We’ll keep this post updated", start);
  if (end < 0) end = plain.indexOf("Related", start);
  if (start < 0 && (!/<(?:p|li)\b/i.test(text) || /temporarily unavailable|access denied|service unavailable|just a moment/i.test(plain))) {
    throw new Error("Missing key-card list");
  }
  const section = plain.slice(start >= 0 ? start : 0, end > start ? end : undefined);
  const lines = section
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

  const entries = [];
  for (const line of lines) {
    if (/^every nintendo switch 2 game/i.test(line)) continue;
    if (/^we['’]?ll keep this post updated/i.test(line)) continue;
    if (/^related$/i.test(line)) continue;
    if (line.length < 2 || line.length > 180) continue;
    const noteMatch = line.match(/\[([^\]]+)\]/);
    const title = cleanTitle(line.replace(/\[[^\]]+\]/g, "").trim());
    if (!title || /^(search|top posts|leave a reply)$/i.test(title)) continue;
    entries.push({
      title,
      notes: noteMatch ? noteMatch[1].trim() : "",
      sourceUrl: KEY_CARD_URL,
      sourceName: "Nintendo Everything key-card list",
    });
  }
  if (!entries.length) throw new Error("No game list entries parsed");
  return entries;
};

export const fetchKeyCardListNL = async () => {
  const { text, status, stale } = await fetchText(NL_KEY_CARD_URL, {
    cacheKey: "nintendolife-key-cards",
    ttlMs: 6 * 60 * 60 * 1000,
    timeoutMs: 30000,
  });
  if (status !== 200 || stale) throw new Error(`Nintendo Life returned HTTP ${status}`);

  const lines = htmlToText(text)
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

  const entries = [];
  for (let index = 0; index < lines.length - 1; index += 1) {
    const line = lines[index];
    if (!line.endsWith("(Switch 2)")) continue;
    const title = cleanTitle(line);
    if (!title || title.length < 2 || title.length > 160) continue;
    const parts = (lines[index + 1] || "").split("/").map((part) => part.trim());
    const releasedOn = parseHumanDate(parts[0]);
    if (!releasedOn) continue;
    entries.push({
      title,
      releasedOn,
      publisher: parts[1] || "Unknown",
      sourceUrl: NL_KEY_CARD_URL,
      sourceName: "Nintendo Life key-card list",
    });
  }
  if (!entries.length) throw new Error("No game list entries parsed");
  return entries;
};

export { FULL_GAME_URL, KEY_CARD_URL, NL_KEY_CARD_URL };
