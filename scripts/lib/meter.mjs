/*
 * The two progress bars on the home page.
 *
 * Each bar is split into equal parts, and each part is a short list of lines from
 * data/meter.json. Every line is a step Switch 1 has already passed. A part scores
 * the share of its lines that are done, and a bar is the average of its parts, so
 * Switch 1 scores 100 on both. Nothing here counts games: lines change only when the
 * scene does, and every done line needs a public source.
 */

const DAY = 86400000;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const longDay = (iso) => {
  const [year, month, day] = iso.slice(0, 10).split("-").map(Number);
  return `${day} ${MONTHS[month - 1]} ${year}`;
};

export const partScore = (part, done = new Set()) =>
  (part.lines.filter((line) => line.done || done.has(line.id)).length / part.lines.length) * 100;

export const barScore = (bar, done) => bar.parts.reduce((sum, part) => sum + partScore(part, done), 0) / bar.parts.length;

/** The meter with dates filled in and every score worked out. */
export const readMeter = (meter, firmware, today) => {
  const cutoff = firmware.find((release) => release.version === meter.cutoff);
  if (!cutoff) throw new Error(`meter.json: cutoff firmware ${meter.cutoff} is not in firmware.json`);
  const fill = (text) => text.replaceAll("{cutoffVersion}", meter.cutoff).replaceAll("{cutoff}", longDay(cutoff.releasedOn));
  const span = (Date.parse(today) - Date.parse(meter.launch)) / DAY;
  const covered = (Date.parse(cutoff.releasedOn) - Date.parse(meter.launch)) / DAY;
  const bars = meter.bars.map((bar) => ({
    ...bar,
    score: Math.round(barScore(bar)),
    parts: bar.parts.map((part) => ({
      ...part,
      score: Math.round(partScore(part)),
      lines: part.lines.map((line) => ({ ...line, text: fill(line.text) })),
    })),
  }));
  /* What each future milestone would add, worked out from the same rule. */
  const gain = (ticks) =>
    meter.bars
      .map((bar) => [bar.title, Math.round(barScore(bar, new Set(ticks)) - barScore(bar))])
      .filter(([, points]) => points > 0);
  return {
    bars,
    timeline: {
      launch: longDay(meter.launch),
      cutoff: `${longDay(cutoff.releasedOn)} · ${meter.cutoff}`,
      share: Math.max(0, Math.min(100, (covered / span) * 100)),
    },
    up: meter.up.map((item) => ({ ...item, gain: gain(item.ticks) })),
    down: meter.down,
  };
};
