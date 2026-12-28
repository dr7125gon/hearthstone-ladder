// Cloudflare Workers: only call GitHub's Actions API, never Blizzard directly.
// Add GITHUB_TOKEN as an encrypted Worker Secret, not in source code.
const api = "https://api.github.com/repos/dr7125gon/hearthstone-ladder/actions/workflows/capture.yml";
const blocked = new Set(["failure","cancelled","timed_out","action_required","startup_failure"]);
export async function trigger(env, request = fetch, now = Date.now()) {
  if (!env.GITHUB_TOKEN) throw Error("GITHUB_TOKEN secret is not configured");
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
  if (runs.some(r => r.status !== "completed")) return "skip: capture already queued or running";
  if (runs[0] && blocked.has(runs[0].conclusion)) return "paused: latest capture failed, manual recovery required";
  // Allow 5-minute capture starts; avoid dispatching twice in the same short interval.
  const lastStart = Date.parse(runs[0]?.run_started_at || runs[0]?.created_at || "");
  if (Number.isFinite(lastStart) && now - lastStart < 240000) return "skip: recent capture";
  const response = await request(api + "/dispatches", {
    method: "POST", headers: {...headers, "Content-Type":"application/json"},
    body: JSON.stringify({ref:"main",inputs:{automatic:true}})
  });
  if (!response.ok) throw Error("GitHub dispatch failed: HTTP " + response.status);
  return "capture dispatched";
}
export default {
  async scheduled(event, env) {
    console.log(await trigger(env));
  },
  async fetch() {
    return new Response("Scheduler only", {status:404});
  }
};
