"use strict";
// Use the same minimum-movement analysis as the site, but require independent
// strong evidence of a loss; never use a guessed opponent or a weak interval.
const A=require("./docs/analysis.js");
function lossEvent(data,target="Nagitololz"){
 const s=data.snapshots;if(s.length<2)return null;
 const before=s.at(-2),after=s.at(-1);
 const gap=(Date.parse(after.end)-Date.parse(before.end))/60000;
 if(!(gap>0&&gap<=12)||Date.parse(after.start)<Date.parse(before.end))return null;
 const matches=(snap)=>snap.ranks.flatMap((name,i)=>data.names[name]===target?[i]:[]);
 const a=matches(before),b=matches(after);
 if(a.length!==1||b.length!==1)return null;
 const tracks=A.buildTracks({snapshots:[before,after]});
 const id=tracks.rows[1][b[0]];
 if(id!==tracks.rows[0][a[0]]||tracks.transitions[1].renames.has(id))return null;
 const c=A.compare(tracks.rows[0],tracks.rows[1],new Set([id]),true).get(id);
 if(!c||c.score<=0||c.outcome!=="loss")return null;
 return {name:target,from:c.from,to:c.to,at:after.end};
}
module.exports={lossEvent};
if(require.main===module){
 const fs=require("node:fs");
 process.stdout.write(JSON.stringify(lossEvent(JSON.parse(fs.readFileSync(0,"utf8")))));
}
