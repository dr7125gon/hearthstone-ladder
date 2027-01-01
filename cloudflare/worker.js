// Cloudflare Workers: only call GitHub's Actions API, never Blizzard directly.
// Add GITHUB_TOKEN as an encrypted Worker Secret, not in source code.
const base = "https://api.github.com/repos/dr7125gon/hearthstone-ladder/actions/workflows/";
export async function trigger(env, request = fetch, now = Date.now(), workflow = "capture.yml") {
  if (!env.GITHUB_TOKEN) throw Error("GITHUB_TOKEN secret is not configured");
  if (!["capture.yml", "capture-regions.yml"].includes(workflow)) throw Error("Unknown workflow");
  const api = base + workflow;
  const headers = {
    "Authorization": "Bearer " + env.GITHUB_TOKEN,
    "Accept": "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "hearthstone-ladder-scheduler"
  };
  const recent = await request(api + "/runs?per_page=10", {headers});
  if (!recent.ok) throw Error("GitHub run lookup failed: HTTP " + recent.status);
  const {workflow_runs: runs} = await recent.json();
  if (!Array.isArray(runs)) throw Error("GitHub returned invalid run history");
  // A stale queued/running record cannot permanently block new attempts.
  // GitHub workflow/job concurrency remains the final overlap guard.
  const started = r => Date.parse(r?.run_started_at || r?.created_at || "");
  if (runs.some(r => r.status !== "completed" && (!Number.isFinite(started(r)) || now - started(r) < 900000))) {
    return "skip: capture already queued or running";
  }
  const lastStart = started(runs[0]);
  if (Number.isFinite(lastStart) && now - lastStart < 240000) return "skip: recent capture";
  const response = await request(api + "/dispatches", {
    method: "POST", headers: {...headers, "Content-Type":"application/json"},
    body: JSON.stringify({ref:"main",inputs:{automatic:true}})
  });
  if (!response.ok) throw Error("GitHub dispatch failed: HTTP " + response.status);
  return "capture dispatched";
}
export async function triggerAll(env, request = fetch, now = Date.now()) {
  const workflows = ["capture.yml", "capture-regions.yml"];
  const results = await Promise.allSettled(workflows.map(w => trigger(env, request, now, w)));
  return Object.fromEntries(results.map((r, i) => [workflows[i],
    r.status === "fulfilled" ? r.value : "error: " + r.reason.message]));
}
export default {
  async scheduled(event, env) {
    const results = await triggerAll(env);
    console.log(JSON.stringify(results));
    if (Object.values(results).some(r => r.startsWith("error:"))) throw Error("One or more ladder dispatches failed");
  },
  async fetch() {
    return new Response("Scheduler only", {status:404});
  }
};
