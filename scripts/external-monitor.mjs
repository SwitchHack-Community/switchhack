#!/usr/bin/env node
/**
 * External freshness check. Run from a local cron/launchd job, a Cloudflare
 * Worker, or any scheduler outside GitHub Actions.
 *
 *   node scripts/external-monitor.mjs
 *   node scripts/external-monitor.mjs --revision
 *   STATUS_WEBHOOK_URL=https://discord.com/api/webhooks/... node scripts/external-monitor.mjs
 */
import { pathToFileURL } from "node:url";

export const checkStatus = async ({
  statusUrl = process.env.STATUS_URL || "https://switchhack.com/api/status.json",
  expectedRevision = null,
  maxAgeHours = Number(process.env.MAX_AGE_HOURS || 3),
  now = Date.now(),
} = {}) => {
  const response = await fetch(`${statusUrl}?check=${now}`, {
    signal: AbortSignal.timeout(10000),
    redirect: "error",
    cache: "no-store",
  });
  if (!response.ok) throw new Error(`Public status HTTP ${response.status}`);
  const status = await response.json();
  if (expectedRevision && status.revision && expectedRevision !== status.revision) {
    return { alert: true, reason: `Published revision ${status.revision} != expected ${expectedRevision}`, status };
  }
  const stamp = Date.parse(status.refreshedAt);
  if (!Number.isFinite(stamp)) return { alert: true, reason: "Public refresh timestamp is missing or invalid", status };
  const ageHours = (now - stamp) / 3600000;
  if (ageHours > maxAgeHours) {
    return { alert: true, reason: `Public refresh is ${ageHours.toFixed(1)}h old (limit ${maxAgeHours}h)`, status };
  }
  return { alert: false, reason: `ok (${ageHours.toFixed(1)}h)`, status };
};

const notify = async (text) => {
  const webhook = process.env.STATUS_WEBHOOK_URL || process.env.DISCORD_WEBHOOK_URL;
  if (!webhook) {
    console.error(text);
    return;
  }
  const response = await fetch(webhook, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ content: text }),
  });
  if (!response.ok) console.error(`Webhook HTTP ${response.status}: ${text}`);
};

const main = async () => {
  const expectedRevision = process.argv.includes("--revision") ? process.env.GITHUB_SHA : process.env.EXPECTED_REVISION || null;
  let result;
  try {
    result = await checkStatus({ expectedRevision });
  } catch (error) {
    result = { alert: true, reason: `Public status check failed: ${error?.message || String(error)}` };
  }
  if (!result.alert) {
    console.log(`status: ${result.reason}`);
    return;
  }
  await notify(`SwitchHack status alert: ${result.reason} (https://switchhack.com/)`);
  process.exitCode = 1;
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
