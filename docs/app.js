"use strict";
const $=id=>document.getElementById(id),A=window.LadderAnalysis,PAGE=100;
let data=null,limit=100,onlyWatch=false,page=1,analysis=new Map(),names=[],ranks=new Map(),duplicates=new Set(),selected=new Set(),watch=new Set(),profileId=null;
try{watch=new Set(JSON.parse(localStorage.getItem("ladder.watch.v1")||"[]"))}catch{}
function persist(){try{localStorage.setItem("ladder.watch.v1",JSON.stringify([...watch]))}catch{}}
function node(tag,text,cls){const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n}
function time(t){return new Intl.DateTimeFormat("zh-TW",{timeZone:"Asia/Taipei",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hour12:false}).format(new Date(t))}
function validate(d){if(d.format!==1||d.region!=="AP"||d.mode!=="standard"||!Array.isArray(d.names)||!Array.isArray(d.snapshots)||!d.snapshots.length||d.names.some(x=>typeof x!=="string"))throw Error("不支援的快照格式");for(const s of d.snapshots){if(!Array.isArray(s.ranks)||s.ranks.length>10000||!Number.isFinite(Date.parse(s.start))||!Number.isFinite(Date.parse(s.end))||s.ranks.some(x=>!Number.isInteger(x)||x<0||x>=d.names.length))throw Error("快照內容無效")}return d}
function install(d){data=validate(d);names=d.names;const latest=d.snapshots.at(-1);ranks=A.uniqRanks(latest.ranks);duplicates=new Set();const seen=new Set();for(const id of latest.ranks){if(seen.has(id))duplicates.add(id);seen.add(id)}page=1;profileId=null;$("profile").hidden=true;calculate()}
function getStatus(id){if(!data||duplicates.has(id)||!ranks.has(id))return "未知";if(!data.sample&&Date.now()-Date.parse(data.snapshots.at(-1).end)>20*60000)return "資料過舊";return A.status(analysis.get(id),data.sample?Date.parse(data.snapshots.at(-1).end):Date.now())}
function calculate(){if(!data)return;const latest=data.snapshots.at(-1);selected=new Set(latest.ranks.slice(0,limit));for(const name of watch){const id=names.indexOf(name);if(id>=0&&ranks.has(id))selected.add(id)}analysis=A.analyze(data,selected);render()}
function toggle(id){const name=names[id];if(watch.has(name))watch.delete(name);else watch.add(name);persist();calculate()}
function star(id){const on=watch.has(names[id]),b=node("button",on?"★":"☆","star"+(on?" on":""));b.setAttribute("aria-label",on?"移除特記戰力":"加入特記戰力");b.disabled=duplicates.has(id);b.onclick=()=>toggle(id);return b}
function render(){
 if(!data)return;const last=data.snapshots.at(-1);
 $("source").textContent="賽季 "+data.season+" / "+last.ranks.length.toLocaleString()+" 名已載入 / "+data.snapshots.length+" 份快照";
 $("notice").textContent=data.sample?"歷史實測樣本（非即時資料）。只有一份快照時無法辨識活動。":"僅在載入快照後計算；活動次數為近期有變動證據的區間數，不等於實際場數。未偵測不代表離線。";
 $("latest").textContent=time(last.end);$("count").textContent=selected.size.toLocaleString();$("active").textContent=[...selected].filter(id=>getStatus(id)==="活躍中").length;$("watched").textContent=watch.size;
 $("scope").textContent="前 "+limit.toLocaleString()+" 名＋已入榜特記戰力";
 $("watch-only").setAttribute("aria-pressed",String(onlyWatch));const q=$("search").value.trim().toLowerCase();
 let rows=last.ranks.map((id,i)=>({id,rank:i+1})).filter(p=>selected.has(p.id)&&(!onlyWatch||watch.has(names[p.id]))&&(!q||names[p.id].toLowerCase().includes(q)));
 const numPages=Math.max(1,Math.ceil(rows.length/PAGE));page=Math.min(page,numPages);$("rows").replaceChildren();
 for(const {id,rank} of rows.slice((page-1)*PAGE,page*PAGE)){const tr=node("tr"),name=node("button",names[id],"name");name.onclick=()=>showProfile(id);const td=node("td");td.append(name);const st=getStatus(id);const stTd=node("td");stTd.append(node("span",st,"status "+(st==="活躍中"?"active":st==="疑似活躍"?"possible":"")));const evidence=node("td",duplicates.has(id)?"同名不明":String(analysis.get(id)?.count??"—"));const starTd=node("td");starTd.append(star(id));tr.append(node("td","#"+rank),td,stTd,evidence,starTd);$("rows").append(tr)}
 if(!rows.length){const tr=node("tr"),td=node("td","沒有符合條件的玩家");td.colSpan=5;tr.append(td);$("rows").append(tr)}
 $("page").textContent=page+" / "+numPages;$("prev").disabled=page<=1;$("next").disabled=page>=numPages;
 $("watch-list").replaceChildren();
 for(const name of watch){const id=names.indexOf(name),rank=ranks.get(id),chip=node("span",undefined,"result");chip.append(node("span",name+(rank?"　#"+rank:"　未入榜／不明")));const remove=node("button","×","star");remove.setAttribute("aria-label","移除 "+name);remove.onclick=()=>{watch.delete(name);persist();calculate()};chip.append(remove);$("watch-list").append(chip)}
 if(!watch.size)$("watch-list").textContent="可搜尋任意榜內玩家後點星號，或輸入完整名稱後按「加入指定名稱」。";
 $("search-results").hidden=!q;$("matches").replaceChildren();
 if(q){for(const [id,rank] of [...ranks].filter(([id])=>names[id].toLowerCase().includes(q)).slice(0,50)){const row=node("span",undefined,"result");row.append(node("span","#"+rank+" "+names[id]),star(id));$("matches").append(row)}if(!$("matches").children.length)$("matches").textContent="找不到名稱或名稱重複。"}
 if(profileId!==null)showProfile(profileId);
}
function showProfile(id){if(!selected.has(id)||duplicates.has(id))return;profileId=id;$("profile").hidden=false;$("profile-title").textContent=names[id];const v=analysis.get(id),box=$("profile-data");box.replaceChildren();const summary=node("div",undefined,"profile-grid");summary.append(node("span","目前 #"+(ranks.get(id)||"—")),node("span",getStatus(id)),node("span","近期活動證據區間 "+(v?.count??0)),node("span","最近偵測 "+(v?.last?time(v.last):"未知")));box.append(summary);const hist=node("div",undefined,"history");for(const h of (v?.rankHistory||[]).slice().reverse())hist.append(node("div",time(h.at)+"　#"+h.rank));box.append(hist)}
async function load(){try{const response=await fetch("data/latest.json",{cache:"no-store"});if(!response.ok)throw Error("找不到資料");install(await response.json())}catch(e){$("notice").textContent="尚無可載入的快照："+e.message}}
$("watch-add").onclick=()=>{const name=$("search").value.trim();if(!name||name.length>100)return;watch.add(name);persist();$("search").value="";page=1;calculate()};$("reload").onclick=load;$("apply").onclick=()=>{limit=Math.max(1,Math.min(10000,Math.trunc(Number($("limit").value)||100)));$("limit").value=limit;page=1;calculate()};$("search").oninput=()=>{page=1;render()};$("watch-only").onclick=()=>{onlyWatch=!onlyWatch;page=1;render()};$("prev").onclick=()=>{page--;render()};$("next").onclick=()=>{page++;render()};$("import").onchange=async e=>{const file=e.target.files[0];if(!file)return;try{install(JSON.parse(await file.text()));$("notice").textContent="本機匯入的歷史資料，不代表目前即時狀態。"}catch(err){$("notice").textContent=err.message}};load();
