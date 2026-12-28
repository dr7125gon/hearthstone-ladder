"use strict";
const A=require("../docs/analysis.js"), assert=require("node:assert/strict");
function exhaustive(before,after,id){
 const p=new Map(after.map((x,i)=>[x,i]));let best=0,forced=0;
 for(let m=0;m<(1<<before.length);m++){
  let last=-1,n=0,contains=false,ok=true;
  for(let i=0;i<before.length;i++)if(m&(1<<i)){
   if(p.get(before[i])<=last){ok=false;break}last=p.get(before[i]);n++;if(before[i]===id)contains=true;
  }
  if(ok){best=Math.max(best,n);if(contains)forced=Math.max(forced,n)}
 }
 return best-forced;
}
const before=[0,1,2,3,4,5];
function permutations(a){if(a.length===0)return [[]];return a.flatMap((x,i)=>permutations(a.filter((_,j)=>j!==i)).map(r=>[x,...r]))}
for(const p of permutations(before)){const r=A.compare(before,p,new Set(before));for(const id of before)assert.equal(r.get(id).score,exhaustive(before,p,id))}
assert.equal(A.compare([1,1,2],[1,2,1],new Set([1,2])).has(1),false);
const data={snapshots:[
 {start:"2026-12-28T00:00:00Z",end:"2026-12-28T00:01:00Z",ranks:[0,1,2,3]},
 {start:"2026-12-28T00:05:00Z",end:"2026-12-28T00:06:00Z",ranks:[3,0,1,2]},
 {start:"2026-12-28T01:00:00Z",end:"2026-12-28T01:01:00Z",ranks:[0,1,2,3]}
]};
const r=A.analyze(data,new Set([3]));
assert.equal(r.get(3).count,1);
assert.equal(r.get(3).observations,1);
assert.equal(A.status(r.get(3),Date.parse("2026-12-28T00:11:00Z")),"活躍中");
assert.equal(A.status(r.get(3),Date.parse("2026-12-28T00:21:00Z")),"疑似活躍");
assert.equal(A.status(r.get(3),Date.parse("2026-12-28T00:41:00Z")),"未偵測");
console.log("720 permutations + ambiguous identity, time gaps and status tests passed");
