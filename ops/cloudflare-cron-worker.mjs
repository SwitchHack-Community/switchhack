/**
 * Optional Cloudflare Worker Cron Trigger.
 *
 * Deploy as a Scheduled Worker with:
 *   GITHUB_REPO=SwitchHack-Community/switchhack
 *   GITHUB_TOKEN=<fine-grained PAT with actions:write>
 *   DISCORD_WEBHOOK_URL=<status alert webhook>
 * Cron: every 15 minutes (or 30 minutes).
 *
 * The Worker adds the independent trigger GitHub's own schedule cannot provide:
 * it dispatches refresh.yml only when no refresh is queued/running and checks
 * the public status JSON for staleness. It never touches repository contents.
 */
const json = (body, headers = {}) => ({ status: 200, headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });

async function postWebhook(env, text) {
  if (!env.DISCORD_WEBHOOK_URL) return;
  await fetch(env.DISCORD_WEBHOOK_URL, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ content: text }),
  });
}

async function checkStatus(env) {
  try {
    const response = await fetch(`https://switchhack.com/api/status.json?check=${Date.now()}`, { cf: { cacheTtl: 0 } });
    if (!response.ok) throw new Error(`status HTTP ${response.status}`);
    const status = await response.json();
    const ageHours = (Date.now() - Date.parse(status.refreshedAt)) / 3600000;
    const maxAge = Number(env.ALERT_AFTER_HOURS || 3);
    if (!Number.isFinite(ageHours) || ageHours > maxAge) {
      await postWebhook(env, `SwitchHack refresh is ${Number.isFinite(ageHours) ? ageHours.toFixed(1) : "invalid"}h old (limit ${maxAge}h).`);
      return false;
    }
    return true;
  } catch (error) {
    await postWebhook(env, `SwitchHack status check failed: ${error.message}`);
    return false;
  }
}

async function maybeDispatch(env) {
  if (!env.GITHUB_TOKEN) return;
  const repo = env.GITHUB_REPO || "SwitchHack-Community/switchhack";
  const headers = {
    authorization: `Bearer ${env.GITHUB_TOKEN}`,
    accept: "application/vnd.github+json",
    "x-github-api-version": "2022-11-28",
    "user-agent": "SwitchHack-Cron/1.0",
  };
  const runs = await fetch(`https://api.github.com/repos/${repo}/actions/workflows/refresh.yml/runs?per_page=5`, { headers }).then((r) => r.json());
  const active = (runs.workflow_runs || []).some((run) => ["queued", "in_progress", "waiting", "requested", "pending"].includes(run.status));
  if (active) return;
  const latest = (runs.workflow_runs || [])[0];
  const ageMinutes = latest ? (Date.now() - Date.parse(latest.created_at)) / 60000 : Infinity;
  if (ageMinutes < Number(env.DISPATCH_AFTER_MINUTES || 25)) return;
  const response = await fetch(`https://api.github.com/repos/${repo}/actions/workflows/refresh.yml/dispatches`, {
    method: "POST",
    headers,
    body: JSON.stringify({ ref: "main", inputs: { automatic: "true" } }),
  });
  if (!response.ok && response.status !== 204) {
    await postWebhook(env, `Failed to dispatch SwitchHack refresh: HTTP ${response.status}`);
  }
}

export default {
  async scheduled(event, env, ctx) {
    ctx.waitUntil(Promise.all([maybeDispatch(env), checkStatus(env)]));
  },
  async fetch(request, env) {
    const ok = await checkStatus(env);
    return json({ ok });
  },
};
