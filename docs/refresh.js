// Smart refresh timing; pure functions shared with the regression tests.
(function(root){
 "use strict";
 const MINUTE=60000;
 function stamp(data,meta=false){
  if(!data||!Number.isSafeInteger(data.season)||data.season<=0)return null;
  const s=meta?data:data.snapshots?.at(-1);
  if(!s)return null;
  const start=Date.parse(s.start),end=Date.parse(s.end);
  if(!Number.isFinite(start)||!Number.isFinite(end)||end<start)return null;
  return {season:data.season,start,end};
 }
 function compare(a,b){
  if(!a)return b?-1:0;if(!b)return 1;
  return Math.sign(a.season-b.season||a.end-b.end||a.start-b.start);
 }
 // A capture normally completes about every five minutes. Start checking
 // one minute before the next expected completion, not immediately.
 function due(s){return s?s.end+4*MINUTE:0}
 function nextDelay(s,now){
  if(!s)return MINUTE;
  const remaining=due(s)-now;
  if(remaining>0)return Math.max(1000,remaining);
  const late=-remaining;
  return late<2*MINUTE?15000:late<10*MINUTE?MINUTE:2*MINUTE;
 }
 const api={stamp,compare,due,nextDelay};
 if(typeof module!=="undefined"&&module.exports)module.exports=api;else root.LadderRefresh=api;
})(typeof window!=="undefined"?window:globalThis);
