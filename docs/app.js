"use strict";
const $=id=>document.getElementById(id),A=window.LadderAnalysis,R=window.LadderRefresh,PAGE=100;
let data=null,limit=100,onlyWatch=false,activityFilter='all',activeFilterSignature='',page=1,analysis=new Map(),names=[],tracks=null,byId=new Map(),selected=new Set(),topScope=new Set(),rankMinutes=15,rankDelta={changes:new Map(),baseline:null},watch=[],watched=new Map(),profileId=null;
let historyState=null,historyRequest=0;
let refreshTimer=null,refreshGeneration=0,refreshing=false,pendingData=null,autoOnline=true;
let archiveEnabled=false,profileStats=new Map(),opponentCache=new Map(),archiveGeneration=0,profileRecord=null;
try{watch=JSON.parse(localStorage.getItem("ladder.watch.v2")||"null")||JSON.parse(localStorage.getItem("ladder.watch.v1")||"[]").map(name=>({name,rank:null,season:null}));if(!Array.isArray(watch))watch=[]}catch{}
function persist(){try{localStorage.setItem("ladder.watch.v2",JSON.stringify(watch))}catch{}}
function node(tag,text,cls){const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n}
function time(t){return new Intl.DateTimeFormat("zh-TW",{timeZone:"Asia/Taipei",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hour12:false}).format(new Date(t))}
function snapshotTime(t){return new Intl.DateTimeFormat("zh-TW",{timeZone:"Asia/Taipei",hour:"2-digit",minute:"2-digit",second:"2-digit",hour12:false}).format(new Date(t))}
function validate(d){if(d.format!==1||d.region!=="AP"||d.mode!=="standard"||!Array.isArray(d.names)||!Array.isArray(d.snapshots)||!d.snapshots.length||d.names.some(x=>typeof x!=="string"))throw Error("不支援的快照格式");for(const s of d.snapshots){if(!Array.isArray(s.ranks)||s.ranks.length>10000||!Number.isFinite(Date.parse(s.start))||!Number.isFinite(Date.parse(s.end))||s.ranks.some(x=>!Number.isInteger(x)||x<0||x>=d.names.length))throw Error("快照內容無效");s.ranks=s.ranks.slice(0,2000);if(Number.isFinite(s.limit))s.limit=Math.min(s.limit,2000)}return d}
function install(d,imported=false,preserveView=false){data=validate(d);historyRequest++;historyState=null;if($("snapshot-dialog").open)$("snapshot-dialog").close();$("snapshot-open").disabled=false;archiveEnabled=!imported&&!d.sample;profileStats=new Map();opponentCache=new Map();archiveGeneration++;names=d.names;window.LadderDecks?.setSeason(archiveEnabled?d.season:null);tracks=A.buildTracks(d);byId=new Map(tracks.display.map(p=>[p.id,p]));rankDelta=A.rankChanges(d,tracks,rankMinutes);if(!preserveView)page=1;profileId=null;if($("profile").open)$("profile").close();calculate(!imported&&!d.sample)}
function resolve(refresh=false){watched=new Map();watch.forEach((w,i)=>{const p=A.resolveWatch(w,{...tracks,latest:tracks.display},names,data.season);if(!p||watched.has(p.id))return;watched.set(p.id,i);if(refresh&&!p.stale){w.name=names[p.name];w.rank=p.rank;w.season=data.season}});if(refresh)persist()}
function setNotice(message){$("notice").textContent=message;$("notice").hidden=!message}
function staleNotice(){if(!data||data.sample)return "";const age=Math.floor((Date.now()-Date.parse(data.snapshots.at(-1).end))/60000);return age>=20?"資料延遲 "+age+" 分鐘":""}
function referenceTime(){return data.sample?Date.parse(data.snapshots.at(-1).end):Date.now()}
function recentLabel(v){const n=A.recentEstimate(v,referenceTime());return n===null?"—":n+" 場"}
function getStatus(id,record=analysis.get(id)){if(!data||!byId.has(id))return "";if(byId.get(id).stale)return "資料缺失";const status=A.status(record,referenceTime());return ["活躍中","疑似活躍"].includes(status)?status:""}
function markStatus(element,id){element.dataset.activityId=String(id);return element}
function markRecent(element,id){element.dataset.recentId=String(id);return element}
function matchesActivity(id){if(activityFilter==="all")return true;const status=getStatus(id);return status==="活躍中"||(activityFilter==="inclusive"&&status==="疑似活躍")}
function filteredRows(){const q=$("search").value.trim().toLowerCase();return tracks.display.filter(p=>(!onlyWatch||watched.has(p.id))&&matchesActivity(p.id)&&(!q||names[p.name].toLowerCase().includes(q)))}
function updateActivityClock(){
 if(!data||data.sample)return;
 if(activityFilter!=="all"&&filteredRows().map(p=>p.id).join(",")!==activeFilterSignature){render();return}
 const record=(id,el)=>el.dataset.profileStatus==="true"||el.dataset.profileRecent==="true"?profileRecord:analysis.get(id);
 for(const el of document.querySelectorAll("[data-activity-id]")){
  const id=Number(el.dataset.activityId),status=getStatus(id,record(id,el));el.textContent=status;
  if(el.classList.contains("status")){el.classList.toggle("active",status==="活躍中");el.classList.toggle("possible",status==="疑似活躍")}
  if(el.classList.contains("watch-status"))el.hidden=!status;
  if(el.dataset.profileStatus==="true")el.parentElement.hidden=!status;
 }
 for(const el of document.querySelectorAll("[data-recent-id]")){
  const id=Number(el.dataset.recentId);el.textContent=byId.get(id)?.stale?"—":recentLabel(record(id,el));
 }
 $("active").textContent=[...topScope].filter(id=>getStatus(id)==="活躍中").length;
}
function calculate(refresh=false){if(!data)return;resolve(refresh);topScope=new Set(tracks.latest.slice(0,limit).map(p=>p.id));selected=new Set(topScope);for(const id of watched.keys())selected.add(id);analysis=A.analyzeTracks(data,tracks,selected);render()}
function toggle(id){const p=byId.get(id);if(!p)return;if(watched.has(id))watch.splice(watched.get(id),1);else watch.push({name:names[p.name],rank:p.rank,season:data.season});persist();calculate()}
function star(id){const on=watched.has(id),b=node("button",on?"★":"☆","star"+(on?" on":""));b.setAttribute("aria-label",on?"移除特記戰力":"加入特記戰力");b.onclick=()=>toggle(id);return b}
function deltaLabel(id){if(!rankDelta.changes.has(id))return "—";const d=rankDelta.changes.get(id);return d>0?"▲ "+d:d<0?"▼ "+Math.abs(d):"0"}
function deltaClass(id){const d=rankDelta.changes.get(id);return "rank-delta"+(d>0?" up":d<0?" down":"")}
function changePage(n,scroll=false){if(!data)return;page=Math.max(1,Math.trunc(n)||1);render();if(scroll)$("ladder-panel").scrollIntoView({block:"start",behavior:"auto"})}
function render(){
 if(!data)return;const last=data.snapshots.at(-1);
 $("source").textContent="賽季 "+data.season+" / "+last.ranks.length.toLocaleString()+" 名";
 setNotice(staleNotice()||(last.consistency==="prefix_double_checked_not_atomic"&&last.ranks.length<Math.min(last.total,last.limit)?"本次僅更新前 "+last.ranks.length+" 名":data.sample?"歷史樣本":""));
 $("latest").textContent=time(last.end);$("count").textContent=topScope.size.toLocaleString();$("active").textContent=[...topScope].filter(id=>getStatus(id)==="活躍中").length;$("watched").textContent=watch.length;
 $("scope").textContent="即時分析前 "+topScope.size.toLocaleString()+" 名";
 $("rank-change-heading").textContent="近 "+rankMinutes+" 分鐘";const base=rankDelta.baseline;
 $("rank-baseline").textContent=base?"":"缺少比較快照";
 $("watch-only").setAttribute("aria-pressed",String(onlyWatch));$("active-only").setAttribute("aria-pressed",String(activityFilter==="active"));$("active-inclusive").setAttribute("aria-pressed",String(activityFilter==="inclusive"));const q=$("search").value.trim().toLowerCase();
 // Select the highest-ranked matching name across the entire displayed ladder, not the current page/filter.
 const highestName=new Map();for(const p of tracks.display){const n=names[p.name],prior=highestName.get(n);if(!prior||p.rank<prior.rank||(p.rank===prior.rank&&prior.stale&&!p.stale))highestName.set(n,p)}
 const rows=filteredRows();activeFilterSignature=activityFilter!=="all"?rows.map(p=>p.id).join(","):"";
 const numPages=Math.max(1,Math.ceil(rows.length/PAGE));page=Math.min(page,numPages);$("rows").replaceChildren();
 for(const {id,rank,name:label,stale,snapshotIndex} of rows.slice((page-1)*PAGE,page*PAGE)){const tr=node("tr"),name=node("button",names[label],"name");name.setAttribute("aria-haspopup","dialog");name.onclick=()=>showProfile(id);const td=node("td");td.append(name);if(stale)td.append(node("div","舊資料 "+time(data.snapshots[snapshotIndex].end),"opponent-extra"));const st=stale?"資料缺失":selected.has(id)?getStatus(id):"",stTd=node("td");stTd.append(markStatus(node("span",st,"status "+(st==="活躍中"?"active":st==="疑似活躍"?"possible":"")),id));const v=analysis.get(id),evidence=markRecent(node("td",stale?"—":recentLabel(v)),id),starTd=node("td");starTd.append(star(id));const delta=node("td",deltaLabel(id),deltaClass(id));if(!rankDelta.changes.has(id))delta.title="無法確認此時間區間的排名";tr.append(node("td","#"+rank),td,delta,stTd,evidence,window.LadderDecks?.cell(names[label],highestName.get(names[label])?.id!==id||!archiveEnabled)||node("td"),starTd);$("rows").append(tr)}
 if(!rows.length){const tr=node("tr"),td=node("td",activityFilter!=="all"?"目前沒有符合條件的活躍玩家":"沒有符合條件的玩家");td.colSpan=7;tr.append(td);$("rows").append(tr)}
 $("page").textContent=page+" / "+numPages;$("page-top").textContent="/ "+numPages;$("page-jump").value=page;$("page-jump").max=numPages;
 for(const key of ["prev","prev-top"])$(key).disabled=page<=1;
 for(const key of ["next","next-top"])$(key).disabled=page>=numPages;
 $("watch-list").replaceChildren();
 const reverse=new Map([...watched].map(([id,i])=>[i,byId.get(id)]));
 watch.forEach((w,i)=>{const p=reverse.get(i),chip=node("span",undefined,"result");if(p){const name=node("button",names[p.name]+"　#"+p.rank,"name");name.setAttribute("aria-haspopup","dialog");name.onclick=()=>showProfile(p.id);chip.append(name);const status=getStatus(p.id),badge=markStatus(node("span",status,"watch-status"),p.id);badge.hidden=!status;chip.append(badge)}else chip.append(node("span",w.name+"　暫無排名"));const remove=node("button","×","star");remove.setAttribute("aria-label","移除 "+w.name);remove.onclick=()=>{watch.splice(i,1);persist();calculate()};chip.append(remove);$("watch-list").append(chip)});
 if(!watch.length)$("watch-list").textContent="點擊 ☆ 加入特記戰力";
 $("search-results").hidden=!q;$("matches").replaceChildren();
 if(q){for(const p of tracks.display.filter(p=>names[p.name].toLowerCase().includes(q)).slice(0,50)){const row=node("span",undefined,"result");const name=node("button","#"+p.rank+" "+names[p.name],"name");name.setAttribute("aria-haspopup","dialog");name.onclick=()=>showProfile(p.id);row.append(name,star(p.id));$("matches").append(row)}if(!$("matches").children.length)$("matches").textContent="找不到名稱。"}
 if(profileId!==null)showProfile(profileId);
}
async function archiveJSON(path,compressed=false){
 const response=await fetch(path,{cache:compressed?"default":"no-store"});
 if(!response.ok)throw Error("無法載入歷史快照");
 if(!compressed)return response.json();
 if(typeof DecompressionStream==="undefined")throw Error("瀏覽器不支援歷史資料解壓縮");
 const raw=await response.arrayBuffer(),bytes=new Uint8Array(raw);
 return bytes[0]===31&&bytes[1]===139?new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream("gzip"))).json():JSON.parse(new TextDecoder().decode(raw));
}
function renderSnapshotRows(snapshots,summary=""){
 const rows=A.snapshotHistoryRows(snapshots);
 $("snapshot-summary").textContent=rows.length+" 份快照"+(summary?" · "+summary:"");
 $("snapshot-rows").replaceChildren();
 if(!rows.length){const tr=node("tr"),td=node("td","無快照");td.colSpan=4;tr.append(td);$("snapshot-rows").append(tr);return}
 for(const r of rows){
  const tr=node("tr"),gap=node("td",r.gap===null?"—":r.gap.toFixed(1)+" 分鐘",r.gap>7.5?"snapshot-gap":"");
  tr.append(node("td",snapshotTime(r.at)),gap,node("td",r.count.toLocaleString()+" 名"),node("td",r.partial?"部分":"完整",r.partial?"snapshot-gap":"snapshot-ok"));
  $("snapshot-rows").append(tr);
 }
}
async function selectSnapshotDay(day){
 const state=historyState,request=++historyRequest;if(!state)return;
 const active=()=>historyState===state&&request===historyRequest&&$("snapshot-dialog").open;
 $("snapshot-summary").textContent="載入中…";$("snapshot-rows").replaceChildren();
 try{
  let snapshots;
  if(state.cache.has(day))snapshots=state.cache.get(day);
  else if(state.files.has(day)){
   const d=validate(await archiveJSON("data/history/"+state.files.get(day),true));
   if(d.season!==data.season)throw Error("賽季不符");
   const merged=new Map(d.snapshots.map(s=>[s.start,s]));
   for(const s of state.recent.get(day)||[])merged.set(s.start,s);
   snapshots=[...merged.values()];state.cache.set(day,snapshots);
  }else snapshots=state.recent.get(day)||[];
  if(active())renderSnapshotRows(snapshots,state.files.has(day)?"":"近期資料");
 }catch(e){if(active())renderSnapshotRows(state.recent.get(day)||[],"歷史紀錄暫無法載入")}
}
async function openSnapshots(){
 if(!data)return;
 const dialog=$("snapshot-dialog"),source=data;
 const state={cache:new Map(),files:new Map(),recent:new Map()};historyState=state;
 for(const s of source.snapshots){const day=A.taipeiDay(s.start);if(!state.recent.has(day))state.recent.set(day,[]);state.recent.get(day).push(s)}
 const active=()=>historyState===state&&dialog.open;
 const populate=()=>{
  const days=[...new Set([...state.files.keys(),...state.recent.keys()])].sort().reverse();
  const select=$("snapshot-date"),prior=select.value;select.replaceChildren();
  for(const day of days){const option=node("option",day);option.value=day;select.append(option)}
  select.value=days.includes(prior)?prior:days[0]||"";select.disabled=!days.length;
  if(select.value)selectSnapshotDay(select.value);
 };
 dialog.showModal();$("snapshot-close").focus({preventScroll:true});$("snapshot-rows").replaceChildren();$("snapshot-summary").textContent="載入中…";
 $("snapshot-date").replaceChildren();$("snapshot-date").disabled=true;
 if(archiveEnabled){
  try{
   const manifest=await archiveJSON("data/history/index.json");
   if(manifest.format!==1||manifest.season!==source.season||!Array.isArray(manifest.days))throw Error("歷史資料版本不符");
   for(const {day,file} of manifest.days)if(/^\d{4}-\d{2}-\d{2}$/.test(day)&&typeof file==="string"&&file.startsWith(day+"-")&&/^[0-9-]+[a-f0-9]{16}\.json\.gz$/.test(file))state.files.set(day,file);
  }catch{/* The recent snapshots remain available. */}
 }
 if(active())populate();
}
$("snapshot-open").onclick=openSnapshots;
$("snapshot-close").onclick=()=>$("snapshot-dialog").close();
$("snapshot-date").onchange=()=>selectSnapshotDay($("snapshot-date").value);
$("snapshot-dialog").addEventListener("click",e=>{if(e.target===$("snapshot-dialog"))$("snapshot-dialog").close()});
$("snapshot-dialog").addEventListener("close",()=>{historyRequest++;historyState=null});
function renderMonthStats(id){
 if(profileId!==id)return;
 const box=$("profile-monthly");if(!box)return;
 const state=profileStats.get(id);box.replaceChildren(node("h3","推估對局紀錄"));
 if(!state){const b=node("button","載入本月場次","profile-watch");b.onclick=()=>startMonthStats(id);box.append(b);return}
 if(state.status==="loading"){box.append(node("p",state.progress||"正在讀取歷史快照…","profile-rank-baseline"));if(!state.result)return}
 if(state.status==="error"){box.append(node("p",state.message));const b=node("button","重新載入","profile-watch");b.onclick=()=>startMonthStats(id);box.append(b);return}
 const {result,today,month,partial,days}=state;
 const todayRecord=result.records.find(r=>r.day===today),grid=node("div",undefined,"profile-grid");
 for(const [label,value,possible] of [["今日推估場次",todayRecord?.observations?String(todayRecord.count)+" 場":"—",todayRecord?.possible],[month+" 累計推估"+(state.status==="loading"?"（計算中）":""),result.observations?String(result.total)+" 場":"—",result.possible]]){
  const item=node("div",undefined,"profile-stat");item.append(node("span",label),node("strong",value));if(value!=="—"&&possible)item.append(node("p","另 "+possible+" 場可能","profile-rank-baseline"));grid.append(item)
 }
 const stationary=node("div",undefined,"profile-stat");
 stationary.style.gridColumn="1 / -1";
 const {unchangedWins:w,unchangedLosses:l,unchangedUnknown:u}=result;
 stationary.append(node("span","本月原地對局（推估）"),node("strong",result.observations?(w+l+u)+" 場　"+w+"－"+l:"—"));
 if(result.observations)stationary.append(node("p","勝－負"+(u?"；勝負不明 "+u+" 場":""),"profile-rank-baseline"));
 const pw=result.possibleUnchangedWins,pl=result.possibleUnchangedLosses,pu=result.possibleUnchangedUnknown;
 if(result.observations&&pw+pl+pu)stationary.append(node("p","另 "+(pw+pl+pu)+" 場可能　"+pw+"－"+pl+(pu?"（"+pu+" 場勝負不明）":""),"profile-rank-baseline"));
 grid.append(stationary);
 box.append(grid);
 const note=partial?"歷史資料不完整":result.unresolved?"部分較早紀錄無法辨識":"";
 if(note)box.append(node("p",note,"profile-rank-baseline"));
 const hist=node("div",undefined,"profile-history"),table=node("table"),head=node("thead"),tr=node("tr");
 for(const label of ["日期","明確推估","可能場次"]){const th=node("th",label);th.scope="col";tr.append(th)}head.append(tr);table.append(head);const body=node("tbody"),records=new Map(result.records.map(r=>[r.day,r]));
 for(const day of [...new Set([...days,...records.keys(),today])].filter(d=>d.startsWith(month)).sort().reverse()){
  const r=records.get(day),row=node("tr");row.append(node("td",day.slice(5).replace("-","/")),node("td",r?.observations?String(r.count)+" 場":"—"),node("td",r?.observations?String(r.possible)+" 場":"—"));body.append(row)
 }
 table.append(body);hist.append(table);box.append(hist);
}
async function startMonthStats(id){
 const p=byId.get(id),source=data,generation=archiveGeneration;if(!p)return;
 const state={status:"loading",progress:"正在讀取歷史快照…"};profileStats.set(id,state);renderMonthStats(id);
 const active=()=>generation===archiveGeneration&&profileStats.get(id)===state;
 try{
  const anchor={snapshot:source.snapshots[p.snapshotIndex],names:source.names},today=A.taipeiDay(archiveEnabled?new Date().toISOString():anchor.snapshot.end),month=today.slice(0,7);
  let days,loadDay,partial=!archiveEnabled;
  if(archiveEnabled){
   try{
    const manifest=await archiveJSON("data/history/index.json");
    if(manifest.format!==1||manifest.season!==source.season||!Array.isArray(manifest.days))throw Error("歷史資料版本不相符");
    const files=new Map(manifest.days.filter(d=>/^\d{4}-\d{2}-\d{2}$/.test(d.day)&&typeof d.file==="string"&&d.file.startsWith(d.day+"-")&&/^[0-9-]+[a-f0-9]{16}\.json\.gz$/.test(d.file)&&d.day<=today).map(d=>[d.day,d.file]));
    days=[...files.keys()].sort().reverse();
    // Include the preceding day across midnight, but no unrelated old months.
    const previous=new Date(Date.parse(month+"-01T00:00:00Z")-86400000).toISOString().slice(0,10);
    days=days.filter(d=>d>=previous);
    loadDay=async day=>{const d=validate(await archiveJSON("data/history/"+files.get(day),true));if(d.season!==source.season)throw Error("賽季不相符");return d};
   }catch{partial=true}
  }
  if(partial){days=[...new Set(source.snapshots.map(s=>A.taipeiDay(s.end)))].sort().reverse();loadDay=async day=>({...source,snapshots:source.snapshots.filter(s=>A.taipeiDay(s.end)===day)})}
  let done=0;
  const result=await A.monthlyActivity(anchor,p.rank,days,loadDay,month,stats=>{
   const records=[...stats.values()];Object.assign(state,{today,month,partial,days,result:A.summarizeActivity(records)});
   state.progress="已分析 "+(++done)+" / "+days.length+" 日…";if(active())renderMonthStats(id)
  },()=>!active());
  if(active()){Object.assign(state,{status:"done",result,today,month,partial,days});renderMonthStats(id)}
 }catch(e){if(active()){Object.assign(state,{status:"error",message:"歷史資料讀取失敗："+e.message});renderMonthStats(id)}}
}
function showProfile(id){
 const dialog=$("profile"),p=byId.get(id);if(!p){if(dialog.open)dialog.close();profileId=null;return}
 const opening=!dialog.open;if(profileId!==id&&profileStats.get(profileId)?.status==="loading")profileStats.delete(profileId);profileId=id;$("profile-title").textContent=names[p.name];
 // Inspect any searched player on demand, without enlarging the live analysis scope.
 const v=analysis.get(id)||A.analyzeTracks(data,tracks,new Set([id])).get(id);profileRecord=v;
 const box=$("profile-data");box.replaceChildren();
 const summary=node("div",undefined,"profile-grid");
 const metrics=[[p.stale?"上次觀測排名":"目前排名","#"+p.rank],["活動狀態",getStatus(id,v)],["近 60 分鐘活動",p.stale?"—":recentLabel(v)],["最近活動",(v?.last||v?.lastPossible)?time([v.last,v.lastPossible].filter(Boolean).sort().at(-1)):"—"],["近 "+rankMinutes+" 分鐘排名變化",deltaLabel(id)]];
 for(const [label,value] of metrics){
  if(!value&&label!=="活動狀態")continue;
  const item=node("div",undefined,"profile-stat"),strong=node("strong",value);
  if(label==="活動狀態"){markStatus(strong,id);strong.dataset.profileStatus="true";item.hidden=!value}
  if(label==="近 60 分鐘活動"){markRecent(strong,id);strong.dataset.profileRecent="true"}
  item.append(node("span",label),strong);summary.append(item)
 }
 box.append(summary);if(p.stale)box.append(node("p","上次更新 "+time(data.snapshots[p.snapshotIndex].end),"profile-rank-baseline"));const stale=staleNotice();if(stale)box.append(node("p",stale,"profile-rank-baseline"));
 const actions=node("div",undefined,"profile-actions"),watchButton=node("button",watched.has(id)?"★ 移除特記戰力":"☆ 加入特記戰力","profile-watch");watchButton.onclick=()=>{toggle(id);$("profile-data").querySelector(".profile-watch")?.focus({preventScroll:true})};actions.append(watchButton);box.append(actions);
 const statsSection=node("section",undefined,"profile-monthly");statsSection.id="profile-monthly";box.append(statsSection);renderMonthStats(id);if(!profileStats.has(id))startMonthStats(id);
 const heading=node("h3","排名／推估對局紀錄"),hist=node("div",undefined,"profile-history profile-movements"),table=node("table"),thead=node("thead"),tr=node("tr");
 for(const label of ["變動時間","排名變化","顯示名稱","可能對手"]){const th=node("th",label);th.scope="col";tr.append(th)}thead.append(tr);table.append(thead);const tbody=node("tbody");
 const changes=A.rankChangeHistory(v?.rankHistory||[]);
 if(!opponentCache.has(id))opponentCache.set(id,A.inferOpponents(data,tracks,id));
 const opponents=opponentCache.get(id);
 for(const [at,match] of opponents)if(match.from===match.to)changes.push({at,fromRank:match.from,rank:match.to,name:match.name});
 changes.sort((a,b)=>Date.parse(b.at)-Date.parse(a.at));
 for(const h of changes){
  const row=node("tr"),cell=node("td"),match=opponents.get(h.at);
  if(!match){cell.textContent="—"}
  else{
   const direction=node("span",(match.possible?"可能":"推估")+(match.outcome==="win"?"勝":match.outcome==="loss"?"負":"活動（勝負不明）"),"opponent-direction "+(match.outcome==="win"?"up":match.outcome==="loss"?"down":""));cell.append(direction);
   for(const c of match.candidates)cell.append(node("div",(match.primary?.id===c.id?"優先：":"候選：")+names[c.name]+"（#"+c.from+"）","opponent-candidate"));
   
  }
  row.append(node("td",time(h.at)),node("td","#"+h.fromRank+" → #"+h.rank),node("td",names[h.name]),cell);tbody.append(row)
 }
 if(!changes.length){const row=node("tr"),empty=node("td","無排名變動");empty.colSpan=4;row.append(empty);tbody.append(row)}
 table.append(tbody);hist.append(table);box.append(heading,hist);
 if(opening){dialog.showModal();box.scrollTop=0;$("profile-close").focus({preventScroll:true})}
}
$("profile-close").onclick=()=>$("profile").close();
$("profile").addEventListener("close",()=>{if(profileStats.get(profileId)?.status==="loading")profileStats.delete(profileId);profileId=null;profileRecord=null});
$("profile").addEventListener("click",event=>{if(event.target===$("profile"))$("profile").close()});
function displayedOrPending(){return pendingData||data}
function modalOpen(){return $("profile").open||$("snapshot-dialog").open||$("deck-dialog").open}
function clearRefreshTimer(){if(refreshTimer!==null){clearTimeout(refreshTimer);refreshTimer=null}}
function autoAllowed(){return autoOnline&&!document.hidden&&(!data||archiveEnabled)}
function scheduleRefresh(){
 clearRefreshTimer();
 if(!autoAllowed()||refreshing)return;
 const wait=R.nextDelay(R.stamp(displayedOrPending()),Date.now());
 refreshTimer=setTimeout(()=>{refreshTimer=null;checkRefresh()},wait);
}
async function fetchJSONFresh(url){
 const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),12000);
 try{
  const response=await fetch(url,{cache:"no-store",signal:controller.signal});
  if(!response.ok)throw Error("無法載入資料 ("+response.status+")");
  return await response.json();
 }finally{clearTimeout(timeout)}
}
function acceptOnline(d,force=false){
 d=validate(d);
 const next=R.stamp(d),prior=R.stamp(displayedOrPending());
 if(!next)throw Error("無效快照時間");
 if(!force&&R.compare(next,prior)<=0)return false;
 autoOnline=true;
 // Keep an open modal on the exact snapshot the user is inspecting.
 // Apply only the newest pending capture once both modals have closed.
 if(modalOpen()&&data){pendingData=d;return true}
 pendingData=null;install(d,false,!!data);return true;
}
function applyPending(){
 if(!pendingData||modalOpen())return;
 const next=pendingData;pendingData=null;acceptOnline(next,!archiveEnabled);
 scheduleRefresh();
}
async function checkRefresh(){
 clearRefreshTimer();
 if(!autoAllowed()||refreshing)return;
 const generation=refreshGeneration;refreshing=true;
 const active=()=>generation===refreshGeneration&&autoOnline;
 try{
  if(!data){
   const d=await fetchJSONFresh("data/latest.json?check="+Date.now());
   if(active())acceptOnline(d,true);
  }else{
   const metadata=await fetchJSONFresh("data/latest-meta.json?check="+Date.now());
   if(!active()||document.hidden)return;
   const next=metadata.format===1?R.stamp(metadata,true):null,prior=R.stamp(displayedOrPending());
   if(!next)throw Error("無效快照版本");
   if(R.compare(next,prior)>0){
    const d=await fetchJSONFresh("data/latest.json?version="+encodeURIComponent(metadata.end));
    if(!active())return;
    // Pages/CDN can temporarily return files from different deployments.
    // Never regress or reinstall stale data; retry the version check later.
    if(R.compare(R.stamp(d),next)>=0)acceptOnline(d);
   }
  }
 }catch{/* Keep the last good capture on transient network or deployment failure. */}
 finally{if(generation===refreshGeneration){refreshing=false;scheduleRefresh()}}
}
async function load(){
 const generation=++refreshGeneration;clearRefreshTimer();refreshing=true;autoOnline=true;
 try{
  const d=await fetchJSONFresh("data/latest.json?check="+Date.now());
  if(generation!==refreshGeneration)return;
  acceptOnline(d,!data||!archiveEnabled);
 }catch(e){if(generation===refreshGeneration)setNotice("無法載入快照："+e.message)}
 finally{if(generation===refreshGeneration){refreshing=false;scheduleRefresh()}}
}
$("profile").addEventListener("close",applyPending);
$("snapshot-dialog").addEventListener("close",applyPending);
$("deck-dialog").addEventListener("close",applyPending);
document.addEventListener("visibilitychange",()=>{
 if(document.hidden)clearRefreshTimer();
 else if(autoAllowed())checkRefresh();
});
$("watch-add").onclick=()=>{if(!data)return;const name=$("search").value.trim();if(!name||name.length>100)return;const matches=tracks.display.filter(p=>names[p.name]===name);if(matches.length===1){if(!watched.has(matches[0].id))toggle(matches[0].id);$("search").value="";page=1;render()}else if(matches.length>1){setNotice("請選擇對應玩家的星號。")}else{setNotice("找不到玩家")}};$("reload").onclick=load;$("apply").onclick=()=>{limit=Math.max(1,Math.min(2000,Math.trunc(Number($("limit").value)||100)));$("limit").value=limit;page=1;calculate()};$("search").oninput=()=>{page=1;render()};$("watch-only").onclick=()=>{onlyWatch=!onlyWatch;page=1;render()};$("active-only").onclick=()=>{activityFilter=activityFilter==="active"?"all":"active";page=1;render()};$("active-inclusive").onclick=()=>{activityFilter=activityFilter==="inclusive"?"all":"inclusive";page=1;render()};$("prev").onclick=()=>changePage(page-1,true);$("next").onclick=()=>changePage(page+1,true);$("prev-top").onclick=()=>changePage(page-1);$("next-top").onclick=()=>changePage(page+1);$("page-jump").onchange=()=>changePage(Number($("page-jump").value));$("import").onchange=async e=>{const file=e.target.files[0];if(!file)return;try{const imported=validate(JSON.parse(await file.text()));refreshGeneration++;clearRefreshTimer();refreshing=false;autoOnline=false;pendingData=null;install(imported,true);setNotice("本機匯入的歷史資料")}catch(err){setNotice(err.message)}};for(let m=5;m<=120;m+=5){const option=node("option",m+" 分鐘");option.value=m;$("rank-minutes").append(option)}
$("rank-minutes").value=rankMinutes;$("rank-minutes").onchange=()=>{rankMinutes=Number($("rank-minutes").value);if(data){rankDelta=A.rankChanges(data,tracks,rankMinutes);render()}};
load();
// Expire activity automatically even when the browser remains on the page.
setInterval(updateActivityClock,30000);
