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
assert.equal(A.status(r.get(3),Date.parse("2026-12-28T00:21:00Z")),"活躍中");
assert.equal(A.status(r.get(3),Date.parse("2026-12-28T00:36:00Z")),"活躍中");
assert.equal(A.status(r.get(3),Date.parse("2026-12-28T00:36:01Z")),"活躍中");
assert.equal(A.status(r.get(3),Date.parse("2026-12-28T00:41:00Z")),"活躍中");
assert.equal(A.status(r.get(3),Date.parse("2026-12-28T00:51:00Z")),"活躍中");
assert.equal(A.status(r.get(3),Date.parse("2026-12-28T00:51:01Z")),"疑似活躍");
assert.equal(A.status(r.get(3),Date.parse("2026-12-28T01:06:00Z")),"疑似活躍");
assert.equal(A.status(r.get(3),Date.parse("2026-12-28T01:06:01Z")),"");
assert.equal(A.status(r.get(3),Date.parse("2026-12-28T01:36:00Z")),"");
assert.equal(A.status(r.get(3),Date.parse("2026-12-28T01:36:01Z")),"");
console.log("720 permutations + ambiguous identity, time gaps and status tests passed");

// High-ranked player changes name to one already in use at a distant rank.
const stable=Array.from({length:1200},(_,i)=>i);
const renamed=stable.slice();renamed[4]=1000;
const m=A.link(stable,renamed);
assert.equal(m.forward.get(4),4);assert.equal(m.forward.get(1000),1000);
assert.equal(m.aliases.has(4),true);
const snap=(ranks,i)=>({start:new Date(Date.UTC(2026,11,28,0,i*5)).toISOString(),end:new Date(Date.UTC(2026,11,28,0,i*5+1)).toISOString(),ranks});
let fixture={snapshots:[snap(stable,0),snap(renamed,1),snap(stable,2)]};
let t=A.buildTracks(fixture);
assert.equal(t.rows[0][4],t.rows[1][4]);assert.equal(t.rows[1][4],t.rows[2][4]);assert.notEqual(t.rows[2][4],t.rows[2][1000]);
let observations=A.analyzeTracks(fixture,t,new Set([t.rows[2][4],t.rows[2][1000]]));
assert.deepEqual(observations.get(t.rows[2][4]).rankHistory.map(h=>h.rank),[5,5,5]);
assert.equal(observations.get(t.rows[2][4]).count,0);
assert.equal(observations.get(t.rows[2][4]).observations,0);
assert.equal(observations.get(t.rows[2][1000]).observations,2);
const labels=stable.map(i=>"P"+i);
fixture={snapshots:[snap(stable,0),snap(renamed,1)]};t=A.buildTracks(fixture);
assert.equal(A.resolveWatch({name:"P4",rank:5,season:158},t,labels,158).rank,5);
assert.equal(A.resolveWatch({name:"P1000",rank:1001,season:158},t,labels,158).rank,1001);
assert.equal(A.resolveWatch({name:"P1000",rank:5,season:158},t,labels,158).rank,5);
// Another high-ranked player with an identical name can be selected independently.
const duplicates=stable.slice();duplicates[4]=duplicates[7];
t=A.buildTracks({snapshots:[snap(duplicates,0),snap(duplicates,1)]});
assert.notEqual(t.rows[1][4],t.rows[1][7]);
assert.equal(A.resolveWatch({name:"P7",rank:5,season:158},t,labels,158).rank,5);
assert.equal(A.resolveWatch({name:"P7",rank:8,season:158},t,labels,158).rank,8);
// A distant identical name replacing a disappeared player must not inherit its identity.
const missing=stable.slice();missing[4]=1200;missing[1000]=4;
const lost=A.link(stable,missing,false);
assert.equal(lost.forward.has(4),false);
assert.equal(A.link(stable,renamed,false).forward.has(4),false);
// Rank one alias can use two stable lower neighbors.
const first=stable.slice();first[0]=1000;
assert.equal(A.link(stable,first).forward.get(0),0);
assert.equal(A.link(stable,first).aliases.has(0),true);
// No evidence on an alias interval; retain ordinary activity detection.
const moved=stable.slice();moved.splice(4,1);moved.splice(0,0,4);
fixture={snapshots:[snap(stable,0),snap(moved,1)]};t=A.buildTracks(fixture);
observations=A.analyzeTracks(fixture,t,new Set([t.rows[1][0]]));
assert.equal(observations.get(t.rows[1][0]).count,1);
// Unresolved ties remain unlinked rather than guessing.
assert.equal(A.link([1,9,1],[8,1,8],false).back.has(1),false);
console.log("Rank-local identity, old ID/revert, independent watches, missing identities and activity tests passed");
// Rank-change window compares actual endpoint ranks, with no invented missing snapshots.
const rankFixture={snapshots:[
 snap([0,1,2,3],0),
 snap([0,1,2,3],1),
 snap([0,2,1,4],3)
]};
let rt=A.buildTracks(rankFixture),rd=A.rankChanges(rankFixture,rt,20);
assert.equal(rd.baseline,null);
rd=A.rankChanges(rankFixture,rt,10);
assert.equal(rd.baseline.minutes,10);
assert.equal(rd.changes.get(rt.latest[1].id),1);
assert.equal(rd.changes.get(rt.latest[2].id),-1);
assert.equal(rd.changes.get(rt.latest[0].id),0);
assert.equal(rd.changes.has(rt.latest[3].id),false);
assert.equal(A.rankChanges(rankFixture,rt,5).baseline,null);
const jitter={snapshots:[snap([0,1,2],0),snap([1,0,2],1)]};
jitter.snapshots[1].end="2026-12-28T00:07:00Z";
rd=A.rankChanges(jitter,A.buildTracks(jitter),5);
assert.equal(rd.baseline.minutes,6);
assert.equal(A.rankChanges(jitter,A.buildTracks(jitter),10).baseline,null);
console.log("Net rank changes, missing endpoints, newly entered player, and actual interval tests passed");

// Personal history displays only observed rank changes; no initial snapshot,
// no repeated identical rank and no rank-stationary rename.
const history=[
 {at:"00:00",rank:10,name:1},
 {at:"00:05",rank:10,name:2},
 {at:"00:10",rank:8,name:2},
 {at:"00:15",rank:8,name:2},
 {at:"00:25",rank:9,name:2}
];
assert.deepEqual(A.rankChangeHistory(history),[
 {at:"00:10",rank:8,name:2,fromRank:10},
 {at:"00:25",rank:9,name:2,fromRank:8}
]);
assert.deepEqual(A.rankChangeHistory(history.slice(0,2)),[]);
assert.deepEqual(A.rankChangeHistory([]),[]);
console.log("Personal rank movement history tests passed");

// Daily files use independent name dictionaries. Midnight belongs to Taipei.
async function testMonthly(){
 const s=(end,ranks)=>({end,start:new Date(Date.parse(end)-60000).toISOString(),ranks});
 const earlier={names:["P","A","B","C"],snapshots:[
  s("2026-12-28T15:49:00Z",[1,2,0,3]),
  s("2026-12-28T15:54:00Z",[0,1,2,3]),
  s("2026-12-28T15:59:00Z",[0,1,2,3])
 ]};
 const later={names:["A","P","C","B"],snapshots:[
  s("2026-12-28T16:04:00Z",[0,3,1,2]),
  s("2026-12-28T16:09:00Z",[1,0,3,2])
 ]};
 const anchor={snapshot:later.snapshots.at(-1),names:later.names};
 const result=await A.monthlyActivity(anchor,1,["2026-12-29","2026-12-28"],async day=>day.endsWith("29")?later:earlier,"2026-12");
 assert.deepEqual(result.records,[{day:"2026-12-29",count:2,observations:2,unchangedWins:0,unchangedLosses:0,unchangedUnknown:0,possible:0,possibleUnchangedWins:0,possibleUnchangedLosses:0,possibleUnchangedUnknown:0},{day:"2026-12-28",count:1,observations:2,unchangedWins:0,unchangedLosses:0,unchangedUnknown:0,possible:0,possibleUnchangedWins:0,possibleUnchangedLosses:0,possibleUnchangedUnknown:0}]);
 assert.equal(result.total,3);assert.equal(result.unresolved,false);
 const t=A.buildTracks(later),r=A.analyzeTracks(later,t,new Set([t.latest[0].id])).get(t.latest[0].id);
 assert.equal(A.recentCount(r,Date.parse("2026-12-28T16:30:00Z")),1);
 assert.equal(A.recentCount(r,Date.parse("2026-12-28T17:09:00Z")),1);
 assert.equal(A.recentCount(r,Date.parse("2026-12-28T17:09:01Z")),null);
 // An interval outside 12 minutes does not imply a game.
 const gap={names:earlier.names,snapshots:[s("2026-12-28T15:00:00Z",[1,2,0,3])]};
 const g=await A.monthlyActivity(anchor,1,["x"],async()=>gap,"2026-12");
 assert.equal(g.total,0);assert.equal(g.observations,0);
 console.log("Monthly activity, independent dictionaries, midnight, gaps and recent window passed");
}
testMonthly().catch(e=>{console.error(e);process.exitCode=1});

// Enumerate every minimum-movement explanation and check the directional
// label for each rank-stationary forced mover (no arbitrary tie-breaking).
function bruteStationary(before,after,id){
 if(before.indexOf(id)!==after.indexOf(id))return undefined;
 const pos=new Map(after.map((x,i)=>[x,i]));
 let best=-1,solutions=[];
 for(let mask=0;mask<(1<<before.length);mask++){
  const subseq=before.filter((_,i)=>mask&(1<<i));
  if(subseq.some((x,i)=>i&&pos.get(x)<=pos.get(subseq[i-1])))continue;
  if(subseq.length>best){best=subseq.length;solutions=[]}
  if(subseq.length===best)solutions.push(subseq);
 }
 if(solutions.some(s=>s.includes(id)))return undefined;
 let win=false,loss=false;
 for(const seq of solutions)for(const x of seq){
  if(before.indexOf(x)<before.indexOf(id)&&pos.get(x)>pos.get(id))win=true;
  if(before.indexOf(x)>before.indexOf(id)&&pos.get(x)<pos.get(id))loss=true;
 }
 return win&&!loss?"win":loss&&!win?"loss":"unknown";
}
for(const p of permutations(before)){
 const r=A.compare(before,p,new Set(before),true);
 for(const id of before)assert.equal(r.get(id).stationaryOutcome,bruteStationary(before,p,id));
}
assert.equal(A.compare([0,1,2],[0,1,2],new Set([0]),true).get(0).stationaryOutcome,undefined);
async function testUnchanged(){
 const names=before.map(String), first={start:"2026-12-29T00:00:00Z",end:"2026-12-29T00:01:00Z",ranks:before};
 for(const [outcome,after] of [
  ["win",[0,5,4,3,1,2]],["loss",[0,4,5,3,2,1]],["unknown",[0,4,5,3,1,2]],["none",before]
 ]){
  const current={start:"2026-12-29T00:05:00Z",end:"2026-12-29T00:06:00Z",ranks:after};
  const result=await A.monthlyActivity({snapshot:current,names},4,["2026-12-29"],async()=>({names,snapshots:[first,current]}),"2026-12");
  assert.equal(result.total,outcome==="none"?0:1);
  assert.equal(result.unchangedWins,outcome==="win"?1:0);
  assert.equal(result.unchangedLosses,outcome==="loss"?1:0);
  assert.equal(result.unchangedUnknown,outcome==="unknown"?1:0);
 }
 console.log("Rank-stationary outcomes verified against all minimum explanations");
}
testUnchanged().catch(e=>{console.error(e);process.exitCode=1});

// Inferred opposing players share an interval, not necessarily a match.
const opponentsFixture={snapshots:[snap([0,1,2,3,4,5],0),snap([2,0,1,4,5,3],1)]};
let ot=A.buildTracks(opponentsFixture);
const when=opponentsFixture.snapshots[1].end;
const possible=A.inferOpponents(opponentsFixture,ot,ot.rows[1][0]).get(when);
assert.equal(possible.outcome,"win");
assert.equal(possible.total,1);
assert.deepEqual(possible.candidates.map(c=>[c.name,c.from,c.to]),[[3,4,6]]);
assert.equal(A.inferOpponents(opponentsFixture,ot,ot.rows[1][5]).get(when).candidates[0].name,2);
assert.equal(A.inferOpponents(opponentsFixture,ot,ot.rows[1][1]).size,0); // passive drop
const withGap={snapshots:[snap([0,1,2,3,4,5],0),snap([2,0,1,4,5,3],5)]};
ot=A.buildTracks(withGap);
assert.equal(A.inferOpponents(withGap,ot,ot.rows[1][0]).size,0);
const ambiguous={snapshots:[snap([0,1,2],0),snap([1,0,2],1)]};
ot=A.buildTracks(ambiguous);
assert.equal(A.inferOpponents(ambiguous,ot,ot.rows[1][0]).get(ambiguous.snapshots[1].end).possible,true);
const oneMover={snapshots:[snap([0,1,2,3],0),snap([3,0,1,2],1)]};
ot=A.buildTracks(oneMover);
assert.equal(A.inferOpponents(oneMover,ot,ot.rows[1][0]).get(oneMover.snapshots[1].end).total,0);
console.log("Potential opponent pair, passive rank changes, invalid gaps and ambiguous moves passed");

// A supported nearby partner beats a distant one, and each player can be
// assigned at most one primary match in an interval.
const at="2026-12-29T01:00:00Z";
const pairData=new Map([
 [1,{from:15,to:14,score:1,outcome:"win"}],
 [2,{from:47,to:49,score:1,outcome:"loss"}],
 [3,{from:250,to:253,score:1,outcome:"loss"}],
 [4,{from:18,to:18,score:0,possible:false}],
]);
let paired=A.pairInterval(pairData,new Set(),new Map([[4,Date.parse(at)-300000]]),at);
assert.equal(paired.get(1).pair.other,2);
assert.equal(paired.get(2).pair.other,1);
assert.equal(paired.get(3).pair,null);
assert.equal(paired.has(4),false);
assert.equal(A.pairDistance(15,47)<A.pairDistance(15,250),true);
// Recent independently observed activity can support an otherwise invisible
// partner, but the inferred partner does not turn into a forced move.
const hiddenData=new Map([[1,{from:15,to:16,score:1,outcome:"loss"}],[4,{from:18,to:18,score:0,possible:false}]]);
paired=A.pairInterval(hiddenData,new Set(),new Map([[4,Date.parse(at)-300000]]),at);
assert.equal(paired.get(1).pair.other,4);
assert.equal(paired.get(4).pair.outcome,"win");
assert.equal(paired.get(4).score,0);
assert.equal(A.pairInterval(hiddenData,new Set(),new Map(),at).has(4),false);
assert.equal(A.pairInterval(hiddenData,new Set([4]),new Map([[4,Date.parse(at)-300000]]),at).has(4),false);
// Adjacent switches contribute possible activity, never a clear game.
ot=A.buildTracks(ambiguous);
let ar=A.analyzeTracks(ambiguous,ot,new Set([ot.rows[1][0]])).get(ot.rows[1][0]);
assert.equal(ar.count,0);assert.equal(ar.possibleEvents.length,1);assert.equal(A.status(ar,Date.parse(ambiguous.snapshots[1].end)),"疑似活躍");
// Moderate capture gaps may produce possible, not clear, counts.
const weakFixture={snapshots:[snap([0,1,2,3,4,5],0),snap([2,0,1,4,5,3],3)]};
ot=A.buildTracks(weakFixture);
ar=A.analyzeTracks(weakFixture,ot,new Set([ot.rows[1][0]])).get(ot.rows[1][0]);
assert.equal(ar.count,0);assert.equal(ar.possibleEvents.length,1);
assert.equal(A.inferOpponents(weakFixture,ot,ot.rows[1][0]).get(weakFixture.snapshots[1].end).possible,true);
console.log("Rank weighting, one-to-one assignment, quiet partners and weak gaps passed");

// Partial rescue preserves high observations, never treats stale tail as a new observation.
const prefix=snap([2,0,1],1);
Object.assign(prefix,{consistency:"prefix_double_checked_not_atomic",total:6,limit:6});
const partialFixture={snapshots:[snap([0,1,2,3,4,5],0),prefix]};
let pt=A.buildTracks(partialFixture);
assert.equal(pt.latest.length,3);
assert.equal(pt.display.length,6);
assert.equal(pt.display[3].stale,true);
assert.equal(A.analyzeTracks(partialFixture,pt,new Set([pt.display[3].id])).get(pt.display[3].id).observations,0);
const resumed={snapshots:[...partialFixture.snapshots,snap([2,0,1,3,4,5],2)]};
pt=A.buildTracks(resumed);
assert.equal(pt.rows[0][3],pt.rows[2][3]);
assert.equal(A.analyzeTracks(resumed,pt,new Set([pt.rows[2][3]])).get(pt.rows[2][3]).observations,0);
A.monthlyActivity({snapshot:resumed.snapshots[2],names:["A","B","C","D","E","F"]},4,["2026-12-28"],async()=>({...resumed,names:["A","B","C","D","E","F"]}),"2026-12").then(result=>{
 assert.equal(result.observations,0);assert.equal(result.unresolved,false);
 console.log("Partial rescue, stale display and missing lower observations passed");
}).catch(e=>{console.error(e);process.exitCode=1});

// Recent estimate combines confirmed and possible intervals, within exactly 60 minutes.
const recentFixture={lastObservation:"2026-12-29T01:00:00Z",events:["2026-12-29T00:00:00Z","2026-12-29T00:01:00Z","2026-12-29T00:30:00Z"],possibleEvents:["2026-12-29T00:20:00Z","2026-12-28T23:59:59Z","2026-12-29T01:00:01Z"]};
assert.equal(A.recentEstimate(recentFixture,Date.parse("2026-12-29T01:00:00Z")),4);
assert.equal(A.recentEstimate(recentFixture,Date.parse("2026-12-29T02:00:01Z")),null);
assert.equal(A.recentEstimate(null,Date.parse("2026-12-29T01:00:00Z")),null);

// History uses actual completed timestamps and identifies partial rescue.
const historySample=[{start:"2026-12-29T13:00:00Z",end:"2026-12-29T13:01:00Z",total:2000,limit:2000,ranks:Array(2000).fill(0)},
 {start:"2026-12-29T13:10:00Z",end:"2026-12-29T13:11:30Z",total:2000,limit:2000,ranks:Array(600).fill(0),consistency:"prefix_double_checked_not_atomic"}];
assert.deepEqual(A.snapshotHistoryRows(historySample),[
 {at:historySample[1].end,count:600,partial:true,gap:10.5},
 {at:historySample[0].end,count:2000,partial:false,gap:null}]);


// Later independent swaps can revise old suspicions without upgrading game counts
// to certainty. A was #5, #4, #3; the two bystanders become blank again.
const activityState=(orders)=>{const d={snapshots:orders.map((r,i)=>snap(r,i))},t=A.buildTracks(d);
 const records=A.analyzeTracks(d,t,new Set(t.latest.map(p=>p.id)));
 return Object.fromEntries(t.latest.map(p=>[p.name,{record:records.get(p.id),status:A.status(records.get(p.id),Date.parse(d.snapshots.at(-1).end))}]));
};
let revised=activityState([[0,1,2,3,4],[0,1,2,4,3]]);
assert.equal(revised[4].status,"疑似活躍");assert.equal(revised[3].status,"疑似活躍");
revised=activityState([[0,1,2,3,4],[0,1,2,4,3],[0,1,4,2,3]]);
assert.equal(revised[4].status,"活躍中");assert.equal(revised[4].record.count,0);assert.equal(revised[4].record.possibleEvents.length,2);
assert.equal(revised[2].status,"");assert.equal(revised[3].status,"");
assert.equal(A.status(revised[4].record,Date.parse(snap([],2).end)+45*60000+1),"疑似活躍");
assert.equal(A.status(revised[4].record,Date.parse(snap([],2).end)+60*60000+1),"");
assert.equal(A.status(revised[4].record,Date.parse(snap([],2).end)+60*60000),"疑似活躍");
// Same two players swapping repeatedly remains ambiguous.
revised=activityState([[0,1,2],[1,0,2],[0,1,2]]);
assert.equal(revised[0].status,"疑似活躍");assert.equal(revised[1].status,"疑似活躍");
// A later forced move can revise an earlier two-player swap.
revised=activityState([[0,1,2,3,4],[0,1,2,4,3],[4,0,1,2,3]]);
assert.equal(revised[4].status,"活躍中");assert.equal(revised[3].status,"");
assert.equal(revised[4].record.possibleEvents.length,1);
// A symmetric triangle has multiple equally minimal vertex covers: no invented certainty.
revised=activityState([[0,1,2],[1,0,2],[1,2,0],[2,1,0]]);
assert.equal(revised[0].status,"疑似活躍");assert.equal(revised[1].status,"疑似活躍");assert.equal(revised[2].status,"疑似活躍");
// A weak or distant interval cannot corroborate an earlier exchange.
const far={snapshots:[snap([0,1,2,3,4],0),snap([0,1,2,4,3],1),snap([0,1,4,2,3],5)]};
const ft=A.buildTracks(far),fr=A.analyzeTracks(far,ft,new Set([ft.rows[2][2]])).get(ft.rows[2][2]);
assert.equal(fr.lastCorroborated,null);assert.equal(A.status(fr,Date.parse(far.snapshots[2].end)),"疑似活躍");
console.log("Retrospective swap revision, ambiguous ties, independent anchors, and 45/60-minute expiry passed");

// A promoted hypothesis can itself be revoked by subsequent independent
// evidence for the two other players. Do not use earlier promotions as anchors.
const exchange=(k,a,b)=>({k,at:snap([],k).end,valid:true,renames:new Set(),compared:new Map([[a,{from:4,to:3,score:0,possible:true}],[b,{from:3,to:4,score:0,possible:true}]])});
const forced=(k,id)=>({k,at:snap([],k).end,valid:true,renames:new Set(),compared:new Map([[id,{from:5,to:2,score:1,possible:false}]])});
const raw=[exchange(1,1,2),exchange(2,1,3)];
assert.equal(A.reviseSwaps(raw).get(1).get(1),"corroborated");
const contradicted=A.reviseSwaps([...raw,forced(3,2),forced(4,3)]);
assert.equal(contradicted.get(1).get(1),"passive");
assert.equal(contradicted.get(2).get(1),"passive");

// A raw independent move 50 minutes ago permits immediate renewed active
// status upon the first new exchange against a player with no evidence.
const quick=[forced(1,1),exchange(11,1,2)];
assert.equal(A.reviseSwaps(quick).get(11).get(1),"corroborated");
assert.equal(A.reviseSwaps(quick).get(11).get(2),"passive");
assert.equal(A.reviseSwaps([forced(1,1),exchange(14,1,2)]).get(14),undefined);
// A later independently observed move by the other player cancels the shortcut.
assert.equal(A.reviseSwaps([...quick,forced(12,2)]).get(11),undefined);
// Both players have prior evidence: don't guess which one played.
assert.equal(A.reviseSwaps([forced(1,1),forced(2,2),exchange(11,1,2)]).get(11),undefined);
assert.equal(A.reviseSwaps([forced(1,1),exchange(2,2,3),exchange(11,1,2)]).get(11),undefined);
// Corroborated swaps cannot serve as new independent anchors after the
// initial raw observation ages out.
assert.equal(A.reviseSwaps([...quick,exchange(24,1,3)]).get(24),undefined);
console.log("Fast activation with a prior independent move, reversal, competing evidence, and no cascading anchors passed");
