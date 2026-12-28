"use strict";
const $=id=>document.getElementById(id),A=window.LadderAnalysis,PAGE=100;
let data=null,limit=100,onlyWatch=false,page=1,analysis=new Map(),names=[],tracks=null,byId=new Map(),selected=new Set(),watch=[],watched=new Map(),profileId=null;
try{watch=JSON.parse(localStorage.getItem("ladder.watch.v2")||"null")||JSON.parse(localStorage.getItem("ladder.watch.v1")||"[]").map(name=>({name,rank:null,season:null}));if(!Array.isArray(watch))watch=[]}catch{}
function persist(){try{localStorage.setItem("ladder.watch.v2",JSON.stringify(watch))}catch{}}
function node(tag,text,cls){const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n}
function time(t){return new Intl.DateTimeFormat("zh-TW",{timeZone:"Asia/Taipei",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hour12:false}).format(new Date(t))}
function validate(d){if(d.format!==1||d.region!=="AP"||d.mode!=="standard"||!Array.isArray(d.names)||!Array.isArray(d.snapshots)||!d.snapshots.length||d.names.some(x=>typeof x!=="string"))throw Error("不支援的快照格式");for(const s of d.snapshots){if(!Array.isArray(s.ranks)||s.ranks.length>10000||!Number.isFinite(Date.parse(s.start))||!Number.isFinite(Date.parse(s.end))||s.ranks.some(x=>!Number.isInteger(x)||x<0||x>=d.names.length))throw Error("快照內容無效")}return d}
function install(d,imported=false){data=validate(d);names=d.names;tracks=A.buildTracks(d);byId=new Map(tracks.latest.map(p=>[p.id,p]));page=1;profileId=null;if($("profile").open)$("profile").close();calculate(!imported&&!d.sample)}
function resolve(refresh=false){watched=new Map();watch.forEach((w,i)=>{const p=A.resolveWatch(w,tracks,names,data.season);if(!p||watched.has(p.id))return;watched.set(p.id,i);if(refresh){w.name=names[p.name];w.rank=p.rank;w.season=data.season}});if(refresh)persist()}
function getStatus(id,record=analysis.get(id)){if(!data||!byId.has(id))return "未知";if(!data.sample&&Date.now()-Date.parse(data.snapshots.at(-1).end)>20*60000)return "資料過舊";return A.status(record,data.sample?Date.parse(data.snapshots.at(-1).end):Date.now())}
function calculate(refresh=false){if(!data)return;resolve(refresh);selected=new Set(tracks.latest.slice(0,limit).map(p=>p.id));for(const id of watched.keys())selected.add(id);analysis=A.analyzeTracks(data,tracks,selected);render()}
function toggle(id){const p=byId.get(id);if(!p)return;if(watched.has(id))watch.splice(watched.get(id),1);else watch.push({name:names[p.name],rank:p.rank,season:data.season});persist();calculate()}
function star(id){const on=watched.has(id),b=node("button",on?"★":"☆","star"+(on?" on":""));b.setAttribute("aria-label",on?"移除特記戰力":"加入特記戰力");b.onclick=()=>toggle(id);return b}
function render(){
 if(!data)return;const last=data.snapshots.at(-1);
 $("source").textContent="賽季 "+data.season+" / "+last.ranks.length.toLocaleString()+" 名已載入 / "+data.snapshots.length+" 份快照";
 $("notice").textContent=data.sample?"歷史實測樣本（非即時資料）。只有一份快照時無法辨識活動。":"僅在載入快照後計算；活動次數為近期有變動證據的區間數，不等於實際場數。未偵測不代表離線。";
 $("latest").textContent=time(last.end);$("count").textContent=selected.size.toLocaleString();$("active").textContent=[...selected].filter(id=>getStatus(id)==="活躍中").length;$("watched").textContent=watch.length;
 $("scope").textContent="前 "+limit.toLocaleString()+" 名＋已入榜特記戰力";
 $("watch-only").setAttribute("aria-pressed",String(onlyWatch));const q=$("search").value.trim().toLowerCase();
 const rows=tracks.latest.filter(p=>selected.has(p.id)&&(!onlyWatch||watched.has(p.id))&&(!q||names[p.name].toLowerCase().includes(q)));
 const numPages=Math.max(1,Math.ceil(rows.length/PAGE));page=Math.min(page,numPages);$("rows").replaceChildren();
 for(const {id,rank,name:label} of rows.slice((page-1)*PAGE,page*PAGE)){const tr=node("tr"),name=node("button",names[label],"name");name.setAttribute("aria-haspopup","dialog");name.onclick=()=>showProfile(id);const td=node("td");td.append(name);const st=getStatus(id),stTd=node("td");stTd.append(node("span",st,"status "+(st==="活躍中"?"active":st==="疑似活躍"?"possible":"")));const v=analysis.get(id),evidence=node("td",v?.observations?String(v.count):"—"),starTd=node("td");starTd.append(star(id));tr.append(node("td","#"+rank),td,stTd,evidence,starTd);$("rows").append(tr)}
 if(!rows.length){const tr=node("tr"),td=node("td","沒有符合條件的玩家");td.colSpan=5;tr.append(td);$("rows").append(tr)}
 $("page").textContent=page+" / "+numPages;$("prev").disabled=page<=1;$("next").disabled=page>=numPages;
 $("watch-list").replaceChildren();
 const reverse=new Map([...watched].map(([id,i])=>[i,byId.get(id)]));
 watch.forEach((w,i)=>{const p=reverse.get(i),chip=node("span",undefined,"result");if(p){const name=node("button",names[p.name]+"　#"+p.rank,"name");name.setAttribute("aria-haspopup","dialog");name.onclick=()=>showProfile(p.id);chip.append(name)}else chip.append(node("span",w.name+"　未定位"));const remove=node("button","×","star");remove.setAttribute("aria-label","移除 "+w.name);remove.onclick=()=>{watch.splice(i,1);persist();calculate()};chip.append(remove);$("watch-list").append(chip)});
 if(!watch.length)$("watch-list").textContent="搜尋任意榜內玩家後點星號，即可加入分析。";
 $("search-results").hidden=!q;$("matches").replaceChildren();
 if(q){for(const p of tracks.latest.filter(p=>names[p.name].toLowerCase().includes(q)).slice(0,50)){const row=node("span",undefined,"result");const name=node("button","#"+p.rank+" "+names[p.name],"name");name.setAttribute("aria-haspopup","dialog");name.onclick=()=>showProfile(p.id);row.append(name,star(p.id));$("matches").append(row)}if(!$("matches").children.length)$("matches").textContent="找不到名稱。"}
 if(profileId!==null)showProfile(profileId);
}
function showProfile(id){
 const dialog=$("profile"),p=byId.get(id);if(!p){if(dialog.open)dialog.close();profileId=null;return}
 const opening=!dialog.open;profileId=id;$("profile-title").textContent=names[p.name];
 // Inspect any searched player on demand, without enlarging the live analysis scope.
 const v=analysis.get(id)||A.analyzeTracks(data,tracks,new Set([id])).get(id);
 const box=$("profile-data");box.replaceChildren();
 const summary=node("div",undefined,"profile-grid");
 const metrics=[["目前排名","#"+p.rank],["活動狀態",getStatus(id,v)],["近期活動次數",v?.observations?String(v.count):"—"],["最近偵測",v?.last?time(v.last):"—"]];
 for(const [label,value] of metrics){const item=node("div",undefined,"profile-stat");item.append(node("span",label),node("strong",value));summary.append(item)}
 box.append(summary);
 const actions=node("div",undefined,"profile-actions"),watchButton=node("button",watched.has(id)?"★ 移除特記戰力":"☆ 加入特記戰力","profile-watch");watchButton.onclick=()=>{toggle(id);$("profile-data").querySelector(".profile-watch")?.focus({preventScroll:true})};actions.append(watchButton);box.append(actions);
 const heading=node("h3","排名歷史"),hist=node("div",undefined,"profile-history"),table=node("table"),thead=node("thead"),tr=node("tr");
 for(const label of ["快照時間","排名","顯示名稱"]){const th=node("th",label);th.scope="col";tr.append(th)}thead.append(tr);table.append(thead);const tbody=node("tbody");
 for(const h of (v?.rankHistory||[]).slice().reverse()){const row=node("tr");row.append(node("td",time(h.at)),node("td","#"+h.rank),node("td",names[h.name]));tbody.append(row)}table.append(tbody);hist.append(table);box.append(heading,hist);
 if(opening){dialog.showModal();box.scrollTop=0;$("profile-close").focus({preventScroll:true})}
}
$("profile-close").onclick=()=>$("profile").close();
$("profile").addEventListener("close",()=>{profileId=null});
$("profile").addEventListener("click",event=>{if(event.target===$("profile"))$("profile").close()});
async function load(){try{const response=await fetch("data/latest.json",{cache:"no-store"});if(!response.ok)throw Error("找不到資料");install(await response.json())}catch(e){$("notice").textContent="尚無可載入的快照："+e.message}}
$("watch-add").onclick=()=>{if(!data)return;const name=$("search").value.trim();if(!name||name.length>100)return;const matches=tracks.latest.filter(p=>names[p.name]===name);if(matches.length===1){if(!watched.has(matches[0].id))toggle(matches[0].id);$("search").value="";page=1;render()}else if(matches.length>1){$("notice").textContent="請在搜尋結果中選擇對應排名的星號。"}else{$("notice").textContent="目前找不到這個玩家，請確認名字。"}};$("reload").onclick=load;$("apply").onclick=()=>{limit=Math.max(1,Math.min(10000,Math.trunc(Number($("limit").value)||100)));$("limit").value=limit;page=1;calculate()};$("search").oninput=()=>{page=1;render()};$("watch-only").onclick=()=>{onlyWatch=!onlyWatch;page=1;render()};$("prev").onclick=()=>{page--;render()};$("next").onclick=()=>{page++;render()};$("import").onchange=async e=>{const file=e.target.files[0];if(!file)return;try{install(JSON.parse(await file.text()),true);$("notice").textContent="本機匯入的歷史資料，不代表目前即時狀態。"}catch(err){$("notice").textContent=err.message}};load();
