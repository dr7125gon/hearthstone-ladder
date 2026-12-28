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
const api={uniqRanks,compare,analyze,status};
if(typeof module!=="undefined"&&module.exports)module.exports=api;else root.LadderAnalysis=api;
})(typeof window!=="undefined"?window:globalThis);
