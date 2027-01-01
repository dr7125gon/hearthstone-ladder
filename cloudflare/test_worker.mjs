import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
const src=await readFile(new URL("./worker.js",import.meta.url),"utf8");
const {trigger,triggerAll}=await import("data:text/javascript;base64,"+Buffer.from(src).toString("base64"));
const env={GITHUB_TOKEN:"test-only"}, now=Date.parse("2026-12-28T12:00:00Z");
async function run(runs,status=204){
 const calls=[];const req=async(url,opt)=>{calls.push({url,opt});return url.includes("/runs?")?new Response(JSON.stringify({workflow_runs:runs})):new Response(null,{status});};
 const result=await trigger(env,req,now);return {result,calls};
}
let x=await run([{status:"completed",conclusion:"success",run_started_at:"2026-12-28T11:55:00Z"}]);
assert.equal(x.result,"capture dispatched");assert.equal(x.calls.length,2);assert.deepEqual(JSON.parse(x.calls[1].opt.body),{ref:"main",inputs:{automatic:true}});
for(const status of ["queued","in_progress","pending"]){x=await run([{status}]);assert.equal(x.calls.length,1);assert.match(x.result,/skip/)}
for(const conclusion of ["failure","cancelled","timed_out","action_required","startup_failure"]){
 x=await run([{status:"completed",conclusion,run_started_at:"2026-12-28T11:55:00Z"}]);
 assert.equal(x.result,"capture dispatched");assert.equal(x.calls.length,2);
 x=await run([{status:"completed",conclusion,run_started_at:"2026-12-28T11:58:00Z"}]);
 assert.match(x.result,/recent/);assert.equal(x.calls.length,1);
}
x=await run([{status:"completed",conclusion:"success",run_started_at:"2026-12-28T11:58:00Z"}]);assert.match(x.result,/recent/);assert.equal(x.calls.length,1);
await assert.rejects(()=>trigger({},()=>{throw Error("unexpected call")},now),/secret/);
await assert.rejects(()=>run([],403),/403/);
console.log("Cloudflare dispatch, deduplication, failed-run recovery, and missing token tests passed");

const calls=[];
const both=await triggerAll(env,async(url,opt)=>{
 calls.push(url);
 if(url.includes("capture.yml/runs")) return new Response(null,{status:503});
 if(url.includes("/runs?")) return new Response(JSON.stringify({workflow_runs:[]}));
 assert.deepEqual(JSON.parse(opt.body),{ref:"main",inputs:{automatic:true}});
 return new Response(null,{status:204});
},now);
assert.match(both["capture.yml"],/503/);
assert.equal(both["capture-regions.yml"],"capture dispatched");
assert(calls.some(url=>url.includes("capture-regions.yml/dispatches")));
x=await run([{status:"queued",created_at:"2026-12-28T11:40:00Z"}]);
assert.equal(x.result,"capture dispatched");
console.log("Independent AP/EU-US dispatch and stale-run recovery passed");
