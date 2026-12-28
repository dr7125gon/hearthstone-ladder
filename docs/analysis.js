// Browser-side evidence only. Full shared rank order supplies context; selected players get results.
(function(root){
function uniqRanks(values){const cnt=new Map(), ranks=new Map();values.forEach((id,i)=>{cnt.set(id,(cnt.get(id)||0)+1);ranks.set(id,i+1)});for(const [id,c] of cnt)if(c!==1)ranks.delete(id);return ranks}
function lower(a,x){let l=0,r=a.length;while(l<r){const m=(l+r)>>1;if(a[m]<x)l=m+1;else r=m}return l}
function ending(seq){const tails=[],out=[];for(const x of seq){const i=lower(tails,x);tails[i]=x;out.push(i+1)}return [out,tails.length]}
function compare(before,after,selected){
 const a=uniqRanks(before),b=uniqRanks(after),ids=[],seq=[];
 for(const id of before)if(a.has(id)&&b.has(id)){ids.push(id);seq.push(b.get(id))}
 const [left,L]=ending(seq),[rev]=ending(seq.slice().reverse().map(x=>-x)),right=rev.reverse();
 const result=new Map();for(let i=0;i<ids.length;i++)if(selected.has(ids[i]))result.set(ids[i],{score:L-left[i]-right[i]+1,from:a.get(ids[i]),to:b.get(ids[i])});return result;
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
function status(record,reference){if(!record||!record.observations)return "未知";if(!record.last)return "未偵測";const minutes=(reference-Date.parse(record.last))/60000;return minutes<=10?"活躍中":minutes<=30?"疑似活躍":"未偵測"}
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
function validInterval(previous,cur){
 const gap=(Date.parse(cur.end)-Date.parse(previous.end))/60000;
 return gap>0&&gap<=12&&Date.parse(cur.start)>=Date.parse(previous.end);
}
function buildTracks(data){
 const snaps=data.snapshots,rows=[],transitions=[],histories=new Map();let nextId=0;
 for(let k=0;k<snaps.length;k++){
  const s=snaps[k],prior=snaps[k-1],valid=k>0&&validInterval(prior,s);
  const matching=k?link(prior.ranks,s.ranks,valid):null,tracks=[],renames=new Set();
  for(let j=0;j<s.ranks.length;j++){
   const i=matching?.back.get(j),id=i===undefined?nextId++:rows[k-1][i];
   tracks.push(id);if(matching?.aliases.has(j))renames.add(id);
   if(!histories.has(id))histories.set(id,[]);
   histories.get(id).push({at:s.end,rank:j+1,name:s.ranks[j]});
  }
  rows.push(tracks);transitions.push({valid,renames});
 }
 return {rows,transitions,histories,latest:rows.at(-1).map((id,i)=>({id,rank:i+1,name:snaps.at(-1).ranks[i]}))};
}
function analyzeTracks(data,tracks,selected){
 const out=new Map([...selected].map(id=>[id,{count:0,last:null,observations:0,rankHistory:tracks.histories.get(id)||[]}]));
 for(let k=1;k<data.snapshots.length;k++){
  const t=tracks.transitions[k];if(!t.valid)continue;
  for(const [id,c] of compare(tracks.rows[k-1],tracks.rows[k],selected)){
   if(t.renames.has(id))continue; // suspected rename itself is never an activity observation
   const v=out.get(id);v.observations++;if(c.score>0){v.count++;v.last=data.snapshots[k].end}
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
const api={uniqRanks,compare,analyze,status,nearby,link,buildTracks,analyzeTracks,resolveWatch};
if(typeof module!=="undefined"&&module.exports)module.exports=api;else root.LadderAnalysis=api;
})(typeof window!=="undefined"?window:globalThis);
