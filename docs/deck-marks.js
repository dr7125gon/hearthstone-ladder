"use strict";
(()=>{
const classes={
 deathknight:["死亡騎士","❄","#9bb9ca"],demonhunter:["惡魔獵人","◈","#a9cf75"],druid:["德魯伊","葉","#d6a469"],hunter:["獵人","弓","#94cf7e"],mage:["法師","✦","#91cfff"],paladin:["聖騎士","☀","#f3cf81"],priest:["牧師","✚","#e7e8ef"],rogue:["盜賊","刃","#d7d2a5"],shaman:["薩滿","ϟ","#8eaefb"],warlock:["術士","◉","#c5a1ef"],warrior:["戰士","盾","#e6a28b"]
};
// Official Blizzard deckbuilder portraits; display only the round class emblem via CSS clipping.
const portraitHashes={
  "deathknight": "877876336b73f9f34a4fb35929614b77c8743310aed55a6981db2e02f0b4c48a595a5428f00036d1972cf955c70e8709b196a82fe8d3391e4fc99046f215db4f",
  "demonhunter": "0c117e1eb40c92f3156352ef3b07de82321bb8dc4ea6629445beef3722aa4c623257a803b71f511bdf8e3734586abf4f68eb5975708b4d2e76f27cbed8b38f72",
  "druid": "617a7e9ddd3ccb801cc5de8e8896ac2243d16dfe0063ee735e86b093bd8cec4d123bd5945b0bfe3150c968904b3dd2b3e8ec9337dce59e937dabbaa6692e716c",
  "hunter": "704bdf9b2198c0ab867edd71df4cd5221c14d40199bac0ce43fdc90be9e0ed25178cecb2fbd795ff42478251db97903e63e365a6d446f3a9f12aea9093a6c575",
  "mage": "d1cbb187de507978f25cf95e54e357660819979baa01de215c0c1aa30964c2befa740cdff4ea812b29d81b1b5d89d8697c8e9ee3f47596671ba3f3e3e0f9e5dd",
  "paladin": "f9de941bd0f39e204d4defeea0a0c1e626adfc3b4156324837adaa665d51cc45f1c97316aa654c165288d5facb624b341de9ca05e1ec5dd5b2cb17fa4de6cbee",
  "priest": "c7046e19996b87e2c6b6700b63565ee07c921ccce37fbe8b2e3b3913a95f04353e80a4118e9893dee29682e319b5ee893e07700476d7be5e16ed465dd8bca58d",
  "rogue": "3f3a2a2dea07c21da713c9ff70dbba65df408fc7cd8bae41892000be39710a1d16770c5b3aa4b44521f83191ac5ca3308c1ba312ffc568b1c7a7e7e8ad47a9c7",
  "shaman": "2b270028958eeb0dacc67ce4b4b8de9750391edb3fbe7fc33a11fb0c8a3cd70c0a0dcffc5b946f51cc63c1ba262efaa041893a01225591c75178579d13be16fb",
  "warlock": "3db872b8621aac7750ee4f6b9a27509e5548a52d7b87f7c477515ad615863e7977a44179367378b93fa907983ae053184eeeda019f3a658adb0f5428c545a611",
  "warrior": "e7f6b014158051c3b6f03af80448f5a312351594e0084d78c95f780eadbd897a9f7c7d828e278ea4bedaefe0addf1f99da43c2be4a63b4d659fd86427f61391f"
};
const portraitBase="https://d2q63o9r0h0ohi.cloudfront.net/images/deckbuilder/class_big_";
const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n};
const config=String(window.LADDER_DECK_API||"").replace(/\/$/,"");
const enabled=/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(config);
let season=null,marks=new Map(),loaded=false,loading=false,failed=false,context=null,history=[],next=null,busy=false,generation=0,requestSeq=0;
const $=id=>document.getElementById(id);
function age(at,now=Date.now()){const n=Math.max(0,Math.floor((now-at)/60000));if(n===0)return "剛剛";if(n<60)return n+" 分鐘前";if(n<1440)return Math.floor(n/60)+" 小時"+(n%60?" "+n%60+" 分":"")+"前";return Math.floor(n/1440)+" 天前"}
function caption(row){return (row.note||"")+classes[row.class][0]}
function emblem(cls){const name=classes[cls][0],wrap=el("span",undefined,"deck-emblem");wrap.title=name;const img=el("img");img.alt=name;img.decoding="async";img.draggable=false;img.referrerPolicy="no-referrer";img.onerror=()=>{wrap.replaceChildren(el("span",name,"deck-emblem-text"));wrap.classList.add("fallback")};img.src=portraitBase+cls+"-"+portraitHashes[cls]+".png";wrap.append(img);return wrap}
function badge(row,withAge=true){const chip=el("span",undefined,"deck-chip");chip.title=caption(row);chip.style.setProperty("--deck-color",classes[row.class][2]);if(row.note)chip.append(el("span",row.note,"deck-label"));chip.append(emblem(row.class));if(withAge){const t=el("span",age(row.at),"deck-age");t.dataset.deckAt=String(row.at);t.title=new Date(row.at).toLocaleString("zh-TW",{timeZone:"Asia/Taipei"});chip.append(t)}return chip}
async function api(path,opts={}){
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),9000);
 try{const r=await fetch(config+path,{cache:"no-store",signal:controller.signal,...opts});const v=await r.json();if(!r.ok)throw Error(v.error||"標記服務暫時無法使用");return v}finally{clearTimeout(timer)}
}
function key(player){return "/api/decks/history?season="+context.season+"&player="+encodeURIComponent(player)}
function valid(row){return Number.isSafeInteger(row?.id)&&typeof row.player==="string"&&Object.hasOwn(classes,row.class)&&typeof row.note==="string"&&Number.isFinite(row.at)&&["mark","revoke"].includes(row.action)}
function refreshCells(){for(const cell of document.querySelectorAll("[data-deck-player]"))fill(cell,cell.dataset.deckPlayer,cell.dataset.deckAmbiguous==="true")}
function fill(cell,player,ambiguous){
 cell.replaceChildren();
 if(season===null)return;
 if(ambiguous){cell.append(el("span","同名暫停標記","deck-muted"));return}
 for(const row of marks.get(player)||[]){cell.append(badge(row))}
 const b=el("button",(marks.get(player)||[]).length?"＋":"＋ 標記","deck-add");b.type="button";b.title="管理 "+player+" 的職業標記";b.setAttribute("aria-label",b.title);b.disabled=!enabled;b.onclick=()=>open(player);
 cell.append(b);if(failed)cell.append(el("span","未同步","deck-muted"));
 if(!enabled)b.title="共享標記服務尚未啟用";
}
function cell(player,ambiguous=false){const c=el("td",undefined,"deck-cell");c.dataset.deckPlayer=player;c.dataset.deckAmbiguous=String(ambiguous);fill(c,player,ambiguous);return c}
async function refresh(force=false){
 if(!enabled||season===null||(!force&&loading))return;
 const seq=++requestSeq,current=season;loading=true;
 try{const r=await api("/api/decks?season="+season);if(seq!==requestSeq||season!==current)return;const grouped=new Map();for(const row of r.marks||[]){if(!valid(row)||row.action!=="mark")continue;if(!grouped.has(row.player))grouped.set(row.player,[]);grouped.get(row.player).push(row)}marks=grouped;loaded=true;failed=false}
 catch{if(seq===requestSeq)failed=true}
 finally{if(seq===requestSeq){loading=false;refreshCells();if(context&&!busy)drawActive()}}
}
function setSeason(value){if(value===season)return;season=value;requestSeq++;marks=new Map();loaded=false;loading=false;failed=false;if(context)$("deck-dialog").close();if(season!==null)refresh()}
function status(s){$("deck-status").textContent=s}
function drawActive(){
 if(!context)return;const target=$("deck-active");target.replaceChildren();
 const rows=marks.get(context.player)||[];
 if(!rows.length)target.append(el("p",loaded?"尚無標記":"載入標記中…","deck-muted"));
 if(failed)target.append(el("p","無法同步最新標記","deck-muted"));
 for(const row of rows){const line=el("div",undefined,"deck-action-row"),renew=el("button","更新時間","deck-small"),remove=el("button","撤銷","deck-small deck-revoke");renew.type=remove.type="button";renew.disabled=remove.disabled=busy;renew.onclick=()=>write("mark",row.class,row.note);remove.onclick=()=>write("revoke",row.class,row.note,row.id);line.append(badge(row),renew,remove);target.append(line)}
}
function drawHistory(){const target=$("deck-history");target.replaceChildren();if(!history.length)target.append(el("p","尚無紀錄","deck-muted"));for(const row of history){const line=el("div",undefined,"deck-event");line.append(el("span",row.action==="revoke"?"撤銷":"標記",row.action==="revoke"?"deck-revoke-text":"deck-muted"),badge(row,false),el("time",new Date(row.at).toLocaleString("zh-TW",{timeZone:"Asia/Taipei",hour12:false}),"deck-muted"));target.append(line)}$("deck-more").hidden=!next}
async function loadHistory(more=false){
 if(!context)return;const g=generation,player=context.player;
 try{const r=await api(key(player)+(more&&next?"&before="+next:""));if(g!==generation)return;history=(more?history:[]).concat((r.events||[]).filter(valid));next=r.next;drawHistory()}
 catch(e){if(g===generation)status(e.message)}
}
async function write(action,cls,note,id){
 if(!context||busy||!classes[cls])return;
 const g=generation;busy=true;$("deck-submit").disabled=true;drawActive();status("儲存中…");
 try{await api("/api/decks",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({...context,class:cls,note,action,id})});await refresh(true);if(g!==generation)return;await loadHistory();if(g===generation)status(action==="revoke"?"已撤銷，紀錄已保留":"已更新標記")}
 catch(e){if(g===generation){status(e.message);await refresh(true)}}
 finally{busy=false;if(g===generation){$("deck-submit").disabled=!$("deck-class").value;drawActive()}}
}
function open(player){if(!enabled||season===null||busy)return;context={season,player};generation++;history=[];next=null;$("deck-submit").disabled=false;$("deck-title").textContent=player+" · 職業標記";$("deck-note").value="";chooseClass("");$("deck-history").replaceChildren();$("deck-more").hidden=true;status("");drawActive();$("deck-dialog").showModal();refresh(true);loadHistory()}
function chooseClass(cls){$("deck-class").value=cls;for(const b of $("deck-class-options").querySelectorAll("button"))b.setAttribute("aria-pressed",String(b.dataset.deckClass===cls));$("deck-submit").disabled=busy||!cls}
function init(){
 for(const [id,[name]] of Object.entries(classes)){const button=el("button",undefined,"deck-class-button");button.type="button";button.dataset.deckClass=id;button.title=name;button.setAttribute("aria-label",name);button.setAttribute("aria-pressed","false");button.append(emblem(id));button.onclick=()=>chooseClass(id);$("deck-class-options").append(button)}
 $("deck-form").addEventListener("submit",e=>{e.preventDefault();if(!$("deck-class").value){status("請選擇職業");return}write("mark",$("deck-class").value,$("deck-note").value)});
 $("deck-close").onclick=()=>$("deck-dialog").close();
 $("deck-more").onclick=()=>loadHistory(true);
 $("deck-dialog").addEventListener("close",()=>{generation++;context=null});
 $("deck-dialog").addEventListener("click",e=>{if(e.target===$("deck-dialog"))$("deck-dialog").close()});
 document.addEventListener("visibilitychange",()=>{if(!document.hidden)refresh()});
 setInterval(()=>{if(document.hidden)return;for(const el of document.querySelectorAll("[data-deck-at]"))el.textContent=age(Number(el.dataset.deckAt));refresh()},60000);
}
window.LadderDecks={setSeason,cell,refresh,age,caption};
init();
})();
