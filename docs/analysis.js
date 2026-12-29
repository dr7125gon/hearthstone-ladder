// Browser-side evidence only. Full shared rank order supplies context; selected players get results.
(function(root){
function uniqRanks(values){const cnt=new Map(), ranks=new Map();values.forEach((id,i)=>{cnt.set(id,(cnt.get(id)||0)+1);ranks.set(id,i+1)});for(const [id,c] of cnt)if(c!==1)ranks.delete(id);return ranks}
function lower(a,x){let l=0,r=a.length;while(l<r){const m=(l+r)>>1;if(a[m]<x)l=m+1;else r=m}return l}
function ending(seq){const tails=[],out=[];for(const x of seq){const i=lower(tails,x);tails[i]=x;out.push(i+1)}return [out,tails.length]}
function compare(before,after,selected,includeDirection=false){
 const a=uniqRanks(before),b=uniqRanks(after),ids=[],seq=[];
 for(const id of before)if(a.has(id)&&b.has(id)){ids.push(id);seq.push(b.get(id))}
 const [left,L]=ending(seq),[rev]=ending(seq.slice().reverse().map(x=>-x)),right=rev.reverse();
 // An anchor can belong to some longest increasing subsequence iff
 // left+right-1 equals L. Prefix/suffix extrema let us check all players
 // without scanning every anchor once per player.
 let earlierMax,laterMin,layers;
 if(includeDirection){
  earlierMax=[];laterMin=[];layers=new Map();
  for(let i=0;i<ids.length;i++)if(left[i]+right[i]-1===L)layers.set(left[i],(layers.get(left[i])||0)+1);
  let max=-Infinity,min=Infinity;
  for(let i=0;i<ids.length;i++){earlierMax[i]=max;if(left[i]+right[i]-1===L)max=Math.max(max,seq[i])}
  for(let i=ids.length-1;i>=0;i--){laterMin[i]=min;if(left[i]+right[i]-1===L)min=Math.min(min,seq[i])}
 }
 const result=new Map();for(let i=0;i<ids.length;i++)if(selected.has(ids[i])){
  const c={score:L-left[i]-right[i]+1,from:a.get(ids[i]),to:b.get(ids[i])};
  if(includeDirection){
   c.possible=c.score===0&&(layers.get(left[i])||0)>1;
   if(c.score>0||c.possible){
   const win=earlierMax[i]>seq[i],loss=laterMin[i]<seq[i];
   c.outcome=win&&!loss?"win":loss&&!win?"loss":"unknown";
   if(c.score>0&&c.from===c.to)c.stationaryOutcome=c.outcome;
   }
  }
  result.set(ids[i],c);
 }
 return result;
}
function analyze(data,selected){
 const out=new Map([...selected].map(id=>[id,{count:0,last:null,observations:0,rankHistory:[]}]));
 const snaps=data.snapshots;
 for(let i=0;i<snaps.length;i++){
 const cur=snaps[i],r=uniqRanks(cur.ranks);
 for(const id of selected){const v=out.get(id);if(r.has(id))v.rankHistory.push({at:cur.end,rank:r.get(id)})}
 if(i===0)continue;
 const previous=snaps[i-1];
 // Do not make evidence across long gaps or reversed/overlapping capture windows.
 const gap=(Date.parse(cur.end)-Date.parse(previous.end))/60000;
 if(!(gap>0&&gap<=12)||Date.parse(cur.start)<Date.parse(previous.end))continue;
 const changes=compare(previous.ranks,cur.ranks,selected);
 for(const [id,c] of changes){const v=out.get(id);v.observations++;if(c.score>0){v.count++;v.last=cur.end}}
 }
 return out;
}
const ACTIVE_MINUTES=45,SUSPECT_MINUTES=60,REVISION_MINUTES=30;
function status(record,reference){
 if(!record||!record.observations)return "";
 const age=at=>{const minutes=(reference-Date.parse(at))/60000;return at&&minutes>=0?minutes:Infinity};
 const strong=Math.min(age(record.last),age(record.lastCorroborated)),possible=age(record.lastPossible);
 return strong<=ACTIVE_MINUTES?"活躍中":Math.min(strong,possible)<=SUSPECT_MINUTES?"疑似活躍":"";
}
// Rank proximity is deliberately conservative; no account identifier is exposed by Blizzard.
function nearby(a,b){return Math.abs(a-b)<=Math.min(200,Math.max(20,Math.ceil(Math.min(a,b)*0.1)))}
function positions(values){const m=new Map();values.forEach((id,i)=>{if(!m.has(id))m.set(id,[]);m.get(id).push(i)});return m}
function nearest(xs,x){const i=lower(xs,x),a=xs[i-1],b=xs[i];if(a===undefined)return b;if(b===undefined)return a;return x-a===b-x?undefined:x-a<b-x?a:b}
// One-to-one matching: close same-name occurrences first; then isolated name replacements
// between unchanged neighbours. Never pair a distant occurrence solely by its display name.
function link(before,after,allowAlias=true){
 const forward=new Map(),back=new Map(),aliases=new Set(),a=positions(before),b=positions(after);
 const connect=(i,j,alias=false)=>{forward.set(i,j);back.set(j,i);if(alias)aliases.add(j)};
 for(const [id,xs] of a){const ys=b.get(id);if(!ys)continue;for(const x of xs){const y=nearest(ys,x);if(y!==undefined&&nearest(xs,y)===x&&nearby(x+1,y+1))connect(x,y)}}
 if(allowAlias){
  const candidates=[];
  for(let i=0;i<before.length;i++){
   if(forward.has(i))continue;
   // Two independent neighbour anchors, either side (or both below rank 1).
   const prev=forward.get(i-1),next=forward.get(i+1);
   const j=i===0&&next===1&&forward.get(2)===2?0:prev!==undefined&&next===prev+2?prev+1:undefined;
   if(j===undefined||j>=after.length||back.has(j)||before[i]===after[j]||!nearby(i+1,j+1))continue;
   // Do not steal a plausible unmatched same-name occurrence in either direction.
   if((b.get(before[i])||[]).some(y=>!back.has(y)&&nearby(i+1,y+1))||(a.get(after[j])||[]).some(x=>!forward.has(x)&&nearby(x+1,j+1)))continue;
   candidates.push([i,j]);
  }
  for(const [i,j] of candidates)if(!forward.has(i)&&!back.has(j))connect(i,j,true);
 }
 return {forward,back,aliases};
}
function validInterval(previous,cur,max=12){
 const gap=(Date.parse(cur.end)-Date.parse(previous.end))/60000;
 return gap>0&&gap<=max&&Date.parse(cur.start)>=Date.parse(previous.end);
}
function isPartial(s){return s?.consistency==="prefix_double_checked_not_atomic"&&s.ranks.length<Math.min(s.total,s.limit)}
function buildTracks(data){
 const snaps=data.snapshots,rows=[],transitions=[],histories=new Map();let nextId=0;
 for(let k=0;k<snaps.length;k++){
  const s=snaps[k],prior=snaps[k-1],valid=k>0&&validInterval(prior,s);
  const matching=k?link(prior.ranks,s.ranks,valid):null,tracks=[],renames=new Set();
  // Reconnect lower ranks after a partial snapshot, without making an
  // activity interval spanning the missing observation.
  const recovered=new Map(),used=new Set(matching?[...matching.forward.keys()].map(i=>rows[k-1][i]):[]);
  if(k&&isPartial(prior)){
   let covered=prior.ranks.length;
   for(let h=k-2;h>=0&&covered<s.ranks.length;h--){
    const old=snaps[h];if(old.ranks.length<=covered)continue;
    const bridge=link(old.ranks,s.ranks,false);
    for(const [i,j] of bridge.forward){
     const id=rows[h][i];
     if(i<covered||matching.back.has(j)||recovered.has(j)||used.has(id))continue;
     recovered.set(j,id);used.add(id);
    }
    covered=old.ranks.length;
   }
  }
  for(let j=0;j<s.ranks.length;j++){
   const i=matching?.back.get(j),id=i===undefined?(recovered.get(j)??nextId++):rows[k-1][i];
   tracks.push(id);if(matching?.aliases.has(j))renames.add(id);
   if(!histories.has(id))histories.set(id,[]);
   histories.get(id).push({at:s.end,rank:j+1,name:s.ranks[j]});
  }
  rows.push(tracks);transitions.push({valid,weak:k>0&&validInterval(prior,s,20),renames});
 }
 const latest=rows.at(-1).map((id,i)=>({id,rank:i+1,name:snaps.at(-1).ranks[i],snapshotIndex:snaps.length-1}));
 const display=latest.slice(),seen=new Set(latest.map(p=>p.id));
 if(isPartial(snaps.at(-1))){
  let covered=latest.length;
  for(let h=snaps.length-2;h>=0;h--){
   for(let i=covered;i<rows[h].length;i++){
    const id=rows[h][i];if(seen.has(id))continue;
    seen.add(id);display.push({id,rank:i+1,name:snaps[h].ranks[i],snapshotIndex:h,stale:true});
   }
   covered=Math.max(covered,rows[h].length);
  }
 }
 return {rows,transitions,histories,latest,display};
}
// Rank gap is a relative ordering heuristic, not a probability. A larger
// allowance at lower ranks reflects denser ranks without requiring an MMR model.
function pairDistance(a,b){return Math.abs(a-b)/(40+0.1*Math.min(a,b))}
function pairInterval(compared,renames,recent,at,weak=false){
 const events=new Map(),eligible=[],edges=[],byRank=[];
 const stamp=Date.parse(at);
 for(const [id,c] of compared){
  if(renames.has(id))continue;
  const recentAt=recent.get(id),active=recentAt!==undefined&&Math.abs(stamp-recentAt)<=45*60000;
  const tier=c.score>0?3:c.possible?2:active?1:0;
  if(!tier)continue;
  const v={id,...c,tier,active,weak,pair:null,alternatives:[]};
  eligible.push(v);byRank.push(v);
  if(tier>=2)events.set(id,v);
 }
 byRank.sort((a,b)=>a.from-b.from);
 const ranks=byRank.map(v=>v.from);
 for(const a of eligible){
  if(a.tier!==3||!["win","loss"].includes(a.outcome))continue;
  const center=lower(ranks,a.from);let nearbyEdges=[];
  // Bounded nearby candidates, plus a generous rank-distance cutoff.
  for(let j=Math.max(0,center-60);j<Math.min(byRank.length,center+61);j++){
   const b=byRank[j];if(a.id===b.id)continue;
   if(b.outcome&&b.outcome!=="unknown"&&b.outcome===a.outcome)continue;
   const dist=pairDistance(a.from,b.from);
   if(dist>(b.tier===1?1.6:3))continue;
   const cost=dist+(3-b.tier)*0.8-(b.active?0.18:0)-(a.active?0.18:0)+(b.outcome===undefined||b.outcome==="unknown"?0.20:0);
   nearbyEdges.push({a,b,cost,dist});
  }
  nearbyEdges.sort((x,y)=>x.cost-y.cost||x.dist-y.dist||x.b.from-y.b.from);
  edges.push(...nearbyEdges.slice(0,8));
 }
 // One interval, at most one primary partner per player. Prioritize strongest
 // evidence and proximity, but leave players unpaired if there is no candidate.
 edges.sort((x,y)=>x.cost-y.cost||x.dist-y.dist||x.a.from-y.a.from||x.b.from-y.b.from);
 const seen=new Set();
 for(const e of edges){
  const key=e.a.id<e.b.id?e.a.id+":"+e.b.id:e.b.id+":"+e.a.id;if(seen.has(key))continue;seen.add(key);
  e.a.alternatives.push(e.b);e.b.alternatives.push(e.a);
  if(e.a.pair||e.b.pair)continue;
  const direction=e.a.outcome==="win"?"loss":"win";
  e.a.pair={other:e.b.id,outcome:e.a.outcome};
  e.b.pair={other:e.a.id,outcome:direction};
  events.set(e.a.id,e.a);events.set(e.b.id,e.b);
 }
 // Remove references to partner objects to avoid retaining the full graph.
 for(const e of events.values()){
  e.alternatives=e.alternatives.slice(0,3).map(v=>({id:v.id,from:v.from,to:v.to,tier:v.tier}));
  if(e.pair){const other=compared.get(e.pair.other);e.pair={...e.pair,from:other.from,to:other.to}}
 }
 return events;
}
// A simple adjacent exchange has exactly two one-player explanations.
// Keep raw evidence immutable: subsequent observations may revise the
// explanation, but an inferred assignment never becomes an independent anchor.
function reviseSwaps(observations){
 const edges=[],incident=new Map(),strong=new Map(),evidence=new Map(),decisions=new Map(),window=REVISION_MINUTES*60000;
 const add=(map,key,value)=>{if(!map.has(key))map.set(key,[]);map.get(key).push(value)};
 for(const o of observations){
  const stamp=Date.parse(o.at),byRank=new Map();
  for(const [id,c] of o.compared){
   if(o.renames.has(id))continue;
   if(c.score>0||c.possible)add(evidence,id,stamp);
   if(!o.valid)continue;
   if(c.score>0)add(strong,id,stamp);
   if(c.possible&&c.score===0&&Math.abs(c.from-c.to)===1)byRank.set(c.from,{id,...c});
  }
  if(!o.valid)continue;
  for(const a of byRank.values()){
   if(a.to!==a.from+1)continue;
   const b=byRank.get(a.to);
   if(!b||b.to!==a.from)continue;
   const e={a:a.id,b:b.id,stamp,k:o.k};edges.push(e);add(incident,e.a,e);add(incident,e.b,e);
  }
 }
 for(const e of edges){
  const ids=[e.a,e.b],seen=new Set(ids),links=new Set();
  // A bounded connected component around this exchange; unrelated exchanges
  // are irrelevant. Large/complex components remain ambiguous.
  for(let i=0;i<ids.length&&ids.length<=14;i++){
   for(const f of incident.get(ids[i])||[]){
    if(Math.abs(f.stamp-e.stamp)>window)continue;
    links.add(f);
    for(const id of [f.a,f.b])if(!seen.has(id)){seen.add(id);ids.push(id)}
   }
  }
  if(ids.length>14)continue;
  const index=new Map(ids.map((id,i)=>[id,i])),bit=id=>1<<index.get(id);
  let anchors=0;
  for(const id of ids)if((strong.get(id)||[]).some(t=>Math.abs(t-e.stamp)<=window))anchors|=bit(id);
  // Accelerated confirmation: an independent observed move in the preceding
  // hour can support a fresh exchange with a previously quiet player.
  // Do not count earlier speculative swaps/partner guesses as independent
  // anchors, and do not use an asymmetric shortcut if both show evidence.
  const prior=(map,id)=>(map.get(id)||[]).some(t=>t<e.stamp&&e.stamp-t<=SUSPECT_MINUTES*60000);
  const aStrong=prior(strong,e.a),bStrong=prior(strong,e.b);
  if(aStrong&&bStrong){anchors|=bit(e.a)|bit(e.b)}
  else if(aStrong&&!prior(evidence,e.b))anchors|=bit(e.a);
  else if(bStrong&&!prior(evidence,e.a))anchors|=bit(e.b);
  // Repeated exchanges with the same person alone do not identify who played.
  const masks=[...new Set([...links].map(f=>bit(f.a)|bit(f.b)))];
  if(masks.length===1&&!anchors)continue;
  let best=Infinity,all=0,any=0;
  // Exact minimum additional active players over all feasible explanations.
  // Known direct observations cost zero, not probabilistic weights.
  for(let mask=0;mask<(1<<ids.length);mask++){
   if((mask&anchors)!==anchors)continue;
   let n=0,x=mask&~anchors;while(x){x&=x-1;n++}
   if(n>best||masks.some(m=>!(m&mask)))continue;
   if(n<best){best=n;all=mask;any=mask}else{all&=mask;any|=mask}
  }
  const winner=(all&bit(e.a))&&!(any&bit(e.b))?e.a:(all&bit(e.b))&&!(any&bit(e.a))?e.b:null;
  if(winner===null)continue;
  if(!decisions.has(e.k))decisions.set(e.k,new Map());
  decisions.get(e.k).set(winner,"corroborated");
  decisions.get(e.k).set(winner===e.a?e.b:e.a,"passive");
 }
 return decisions;
}
const modelCache=new WeakMap();
function activityModel(data,tracks){
 if(modelCache.has(tracks))return modelCache.get(tracks);
 const intervals=[],recent=new Map(),observations=[];
 for(let k=1;k<data.snapshots.length;k++){
  const t=tracks.transitions[k];if(!t.weak&&!t.valid)continue;
  const at=data.snapshots[k].end,compared=compare(tracks.rows[k-1],tracks.rows[k],new Set(tracks.rows[k-1]),true);
  observations.push({k,at,compared,renames:t.renames,valid:t.valid});
 }
 const corrections=reviseSwaps(observations);
 for(const o of observations){
  const {k,at,renames,valid}=o,compared=new Map(o.compared),decisions=corrections.get(k)||new Map();
  for(const [id,decision] of decisions){
   const c=compared.get(id);
   if(decision==="passive")compared.set(id,{...c,possible:false,outcome:undefined});
   else compared.set(id,{...c,corroborated:true});
  }
  const events=pairInterval(compared,renames,recent,at,!valid);
  intervals[k]={events,observed:new Set([...compared.keys()].filter(id=>!renames.has(id))),at};
  // Only independent forced moves and remaining rank evidence seed later
  // quiet-pair candidates. Inferred opponent pairings never refresh the seed.
  if(valid)for(const [id,c] of compared)if(!renames.has(id)&&(c.score>0||c.possible))recent.set(id,Date.parse(at));
 }
 modelCache.set(tracks,intervals);return intervals;
}
function analyzeTracks(data,tracks,selected){
 const out=new Map([...selected].map(id=>[id,{count:0,last:null,observations:0,rankHistory:tracks.histories.get(id)||[],events:[],possibleEvents:[],lastPossible:null,lastCorroborated:null,lastObservation:null}]));
 const intervals=activityModel(data,tracks);
 for(const interval of intervals){
  if(!interval)continue;
  for(const [id,v] of out){
   if(!interval.observed.has(id))continue;
   v.observations++;v.lastObservation=interval.at;
   const e=interval.events.get(id);if(!e)continue;
   if(e.score>0&&!e.weak){v.count++;v.last=interval.at;v.events.push(v.last)}
   else{v.lastPossible=interval.at;v.possibleEvents.push(v.lastPossible);if(e.corroborated&&!e.weak)v.lastCorroborated=interval.at}
  }
 }
 return out;
}
function resolveWatch(entry,tracks,names,season){
 if(entry.season!=null&&entry.season!==season)return null;
 const options=[];
 for(const p of tracks.latest){
  const hits=tracks.histories.get(p.id).filter(h=>names[h.name]===entry.name);
  if(!hits.length)continue;
  if(entry.rank==null){if(names[p.name]===entry.name)options.push({p,d:p.rank});continue}
  const d=Math.min(...hits.map(h=>Math.abs(h.rank-entry.rank)));
  if(hits.some(h=>nearby(h.rank,entry.rank))&&nearby(p.rank,entry.rank))options.push({p,d});
 }
 options.sort((a,b)=>a.d-b.d);
 return options.length&&(!options[1]||options[0].d!==options[1].d)?options[0].p:null;
}
// Net observed rank change, not a game/activity inference. Use the nearest earlier
// capture within half a five-minute interval; never substitute a distant snapshot.
function rankChanges(data,tracks,minutes){
 const snaps=data.snapshots,last=snaps.length-1,end=Date.parse(snaps[last].end),target=end-minutes*60000;
 let index=-1,distance=Infinity;
 for(let i=0;i<last;i++){
  const at=Date.parse(snaps[i].end);
  if(!Number.isFinite(at)||at>=end)continue;
  const error=Math.abs(at-target);
  if(error<distance||(error===distance&&at<Date.parse(snaps[index]?.end))){index=i;distance=error}
 }
 if(index<0||distance>150000)return {changes:new Map(),baseline:null};
 const earlier=new Map(tracks.rows[index].map((id,i)=>[id,i+1])),changes=new Map();
 for(const p of tracks.latest)if(earlier.has(p.id))changes.set(p.id,earlier.get(p.id)-p.rank);
 return {changes,baseline:{from:snaps[index].end,to:snaps[last].end,minutes:(end-Date.parse(snaps[index].end))/60000}};
}
// Only observed rank changes; initial rank and rename-only rows are not changes.
function rankChangeHistory(history){
 const changes=[];
 for(let i=1;i<history.length;i++){
  const previous=history[i-1],current=history[i];
  if(previous.rank!==current.rank)changes.push({...current,fromRank:previous.rank});
 }
 return changes;
}
// Fixed recent window, independent of the number of snapshots loaded.
function recentCount(record,reference,minutes=60){
 const since=reference-minutes*60000;
 if(!record?.lastObservation||Date.parse(record.lastObservation)<since)return null;
 return record.events.filter(at=>Date.parse(at)>=since&&Date.parse(at)<=reference).length;
}
function recentPossibleCount(record,reference,minutes=60){
 const since=reference-minutes*60000;return (record?.possibleEvents||[]).filter(at=>Date.parse(at)>=since&&Date.parse(at)<=reference).length;
}
function recentEstimate(record,reference,minutes=60){
 const count=recentCount(record,reference,minutes);return count===null?null:count+recentPossibleCount(record,reference,minutes);
}
function snapshotHistoryRows(snapshots){
 const ordered=[...snapshots].sort((a,b)=>Date.parse(a.end)-Date.parse(b.end));
 return ordered.map((s,i)=>{
  const gap=i?(Date.parse(s.end)-Date.parse(ordered[i-1].end))/60000:null;
  return {at:s.end,count:s.ranks.length,partial:isPartial(s),gap:gap>0?gap:null};
 }).reverse();
}
function taipeiDay(at){
 return new Date(Date.parse(at)+8*3600000).toISOString().slice(0,10);
}
// Walk backward from the exact currently displayed player. Link the full
// ranking at each boundary, including across daily files with different
// name dictionaries. Stop on unresolved identity rather than guessing.
async function monthlyActivity(anchor,rank,days,loadDay,month,onProgress=()=>{},cancelled=()=>false){
 const stats=new Map(),get=day=>{if(!stats.has(day))stats.set(day,{day,count:0,observations:0,unchangedWins:0,unchangedLosses:0,unchangedUnknown:0,possible:0,possibleUnchangedWins:0,possibleUnchangedLosses:0,possibleUnchangedUnknown:0});return stats.get(day)};
 let current=anchor.snapshot,currentNames=anchor.names,j=rank-1,unresolved=false,recent=new Map(),missingObservation=false;
 if(taipeiDay(current.end).startsWith(month))get(taipeiDay(current.end));
 for(const day of days){
  if(cancelled())throw Error("已取消");
  const daily=await loadDay(day);
  for(let k=daily.snapshots.length-1;k>=0;k--){
   if(cancelled())throw Error("已取消");
   const previous=daily.snapshots[k];
   if(Date.parse(previous.end)>=Date.parse(current.end))continue;
   const observedDay=taipeiDay(current.end);
   if(!observedDay.startsWith(month))break;
   if(isPartial(previous)&&j>=previous.ranks.length){missingObservation=true;recent.clear();continue}
   const valid=!missingObservation&&validInterval(previous,current),weak=!missingObservation&&validInterval(previous,current,20);
   missingObservation=false;
   // IDs only agree inside the same name dictionary.
   const before=previous.ranks.map(n=>daily.names[n]),after=current.ranks.map(n=>currentNames[n]);
   const matching=link(before,after,valid),i=matching.back.get(j);
   if(i===undefined){unresolved=true;break}
   const priorRecent=new Map();
   for(const [index,stamp] of recent){const prior=matching.back.get(index);if(prior!==undefined&&Math.abs(Date.parse(current.end)-stamp)<=45*60000)priorRecent.set(prior,stamp)}
   recent=priorRecent;
   if(weak&&!matching.aliases.has(j)){
    const beforeIds=before.map((_,n)=>n),afterIds=after.map((_,n)=>matching.back.get(n)??(-n-1));
    const renamed=new Set([...matching.aliases].map(n=>matching.back.get(n)));
    const compared=compare(beforeIds,afterIds,new Set(beforeIds),true),c=compared.get(i);
    const events=pairInterval(compared,renamed,recent,current.end,!valid),e=events.get(i);
    if(c){
     const row=get(observedDay);row.observations++;
     if(c.score>0&&valid){row.count++;
      if(c.stationaryOutcome==="win")row.unchangedWins++;
      else if(c.stationaryOutcome==="loss")row.unchangedLosses++;
      else if(c.stationaryOutcome==="unknown")row.unchangedUnknown++;
     }else if(e){
      row.possible++;
      if(c.from===c.to){
       const direction=e.pair?.outcome||e.outcome;
       if(direction==="win")row.possibleUnchangedWins++;
       else if(direction==="loss")row.possibleUnchangedLosses++;
       else row.possibleUnchangedUnknown++;
      }
     }
    }
    if(valid)for(const [other,event] of compared)if(!renamed.has(other)&&(event.score>0||event.possible))recent.set(other,Date.parse(current.end));
   }
   current=previous;currentNames=daily.names;j=i;
   if(taipeiDay(current.end).startsWith(month))get(taipeiDay(current.end));
   if(k%12===0)await new Promise(resolve=>setTimeout(resolve,0));
  }
  onProgress(stats);
  if(unresolved||!taipeiDay(current.end).startsWith(month))break;
 }
 const records=[...stats.values()].sort((a,b)=>b.day.localeCompare(a.day));
 return {...summarizeActivity(records),unresolved};
}
function summarizeActivity(records){
 return {records,total:records.reduce((sum,r)=>sum+r.count,0),observations:records.reduce((sum,r)=>sum+r.observations,0),
  unchangedWins:records.reduce((sum,r)=>sum+r.unchangedWins,0),unchangedLosses:records.reduce((sum,r)=>sum+r.unchangedLosses,0),unchangedUnknown:records.reduce((sum,r)=>sum+r.unchangedUnknown,0),possible:records.reduce((sum,r)=>sum+r.possible,0),possibleUnchangedWins:records.reduce((sum,r)=>sum+r.possibleUnchangedWins,0),possibleUnchangedLosses:records.reduce((sum,r)=>sum+r.possibleUnchangedLosses,0),possibleUnchangedUnknown:records.reduce((sum,r)=>sum+r.possibleUnchangedUnknown,0)};
}
// Potential opponents, not observed matches: both are forced movers,
// independently have opposite inferred directions, and share a valid
// snapshot interval. Rank proximity is only a display ordering heuristic.
function inferOpponents(data,tracks,id,maxCandidates=3){
 const result=new Map(),intervals=activityModel(data,tracks);
 for(let k=1;k<intervals.length;k++){
  const interval=intervals[k],e=interval?.events.get(id);if(!e)continue;
  const nameFor=c=>({id:c.id??c.other,name:data.snapshots[k].ranks[c.to-1],from:c.from,to:c.to});
  const primary=e.pair?nameFor(e.pair):null;
  const candidates=e.alternatives.filter(c=>c.id!==primary?.id).map(nameFor);
  if(primary)candidates.unshift(primary);
  result.set(interval.at,{outcome:e.pair?.outcome||e.outcome||"unknown",total:candidates.length,candidates:candidates.slice(0,maxCandidates),primary,possible:e.weak||e.score===0,from:e.from,to:e.to,name:data.snapshots[k].ranks[e.to-1]});
 }
 return result;
}
const api={reviseSwaps,snapshotHistoryRows,recentEstimate,pairDistance,pairInterval,recentPossibleCount,inferOpponents,summarizeActivity,recentCount,taipeiDay,monthlyActivity,rankChangeHistory,uniqRanks,compare,analyze,status,nearby,link,buildTracks,analyzeTracks,resolveWatch,rankChanges};
if(typeof module!=="undefined"&&module.exports)module.exports=api;else root.LadderAnalysis=api;
})(typeof window!=="undefined"?window:globalThis);
