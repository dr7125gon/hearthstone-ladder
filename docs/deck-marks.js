"use strict";
(()=>{
const classes={
 deathknight:["死亡騎士","❄","#9bb9ca"],demonhunter:["惡魔獵人","◈","#a9cf75"],druid:["德魯伊","葉","#d6a469"],hunter:["獵人","弓","#94cf7e"],mage:["法師","✦","#91cfff"],paladin:["聖騎士","☀","#f3cf81"],priest:["牧師","✚","#e7e8ef"],rogue:["盜賊","刃","#d7d2a5"],shaman:["薩滿","ϟ","#8eaefb"],warlock:["術士","◉","#c5a1ef"],warrior:["戰士","盾","#e6a28b"]
};
const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n};
const config=String(window.LADDER_DECK_API||"").replace(/\/$/,"");
const enabled=/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(config);
let season=null,marks=new Map(),loaded=false,loading=false,failed=false,context=null,history=[],next=null,busy=false,generation=0,requestSeq=0;
const $=id=>document.getElementById(id);
function age(at,now=Date.now()){const n=Math.max(0,Math.floor((now-at)/60000));if(n===0)return "剛剛";if(n<60)return n+" 分鐘前";if(n<1440)return Math.floor(n/60)+" 小時"+(n%60?" "+n%60+" 分":"")+"前";return Math.floor(n/1440)+" 天前"}
function caption(row){return (row.note||"")+classes[row.class][0]}
function badge(row,withAge=true){const chip=el("span",undefined,"deck-chip");chip.style.setProperty("--deck-color",classes[row.class][2]);const icon=el("span",classes[row.class][1],"deck-icon");icon.setAttribute("aria-hidden","true");chip.append(icon,el("span",caption(row),"deck-label"));if(withAge){const t=el("span",age(row.at),"deck-age");t.dataset.deckAt=String(row.at);t.title=new Date(row.at).toLocaleString("zh-TW",{timeZone:"Asia/Taipei"});chip.append(t)}return chip}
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
 finally{busy=false;if(g===generation){$("deck-submit").disabled=false;drawActive()}}
}
function open(player){if(!enabled||season===null||busy)return;context={season,player};generation++;history=[];next=null;$("deck-submit").disabled=false;$("deck-title").textContent=player+" · 職業標記";$("deck-note").value="";$("deck-class").value="";$("deck-history").replaceChildren();$("deck-more").hidden=true;status("");drawActive();$("deck-dialog").showModal();refresh(true);loadHistory()}
function init(){
 for(const [id,[name,icon]] of Object.entries(classes)){const option=el("option",icon+" "+name);option.value=id;$("deck-class").append(option)}
 $("deck-form").addEventListener("submit",e=>{e.preventDefault();write("mark",$("deck-class").value,$("deck-note").value)});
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
