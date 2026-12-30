"use strict";
const vm=require("node:vm"),fs=require("node:fs"),assert=require("node:assert/strict");
class El {
 constructor(){this.children=[];this.dataset={};this._text="";this.value="";this.open=false;this.events={};this.hidden=false;this.classList={contains:()=>false,toggle(){}}}
 set textContent(t){this._text=String(t);this.children=[]}get textContent(){return this._text+this.children.map(x=>x.textContent).join("")}
 append(...kids){this.children.push(...kids);for(const el of kids)el.parentElement=this}
 replaceChildren(...kids){this._text="";this.children=kids}
 setAttribute(){}focus(){}scrollIntoView(){}addEventListener(e,f){(this.events[e]??=[]).push(f)}
 showModal(){this.open=true}close(){this.open=false;for(const f of this.events.close||[])f()}
}
const elements=new Map(),get=id=>{if(!elements.has(id))elements.set(id,new El());return elements.get(id)};
const doc={hidden:false,getElementById:get,createElement:()=>new El(),querySelectorAll:()=>[],addEventListener(){}};
const names=Array.from({length:150},(_,i)=>"P"+i),ranks=names.map((_,i)=>i),base=Date.parse("2026-12-30T10:00:00Z");
ranks[149]=0; // Same display name at #1 and #150, on different pages.
const snapshot=i=>({start:new Date(base+i*300000-45000).toISOString(),end:new Date(base+i*300000).toISOString(),ranks,total:150,limit:2000});
const fixture=i=>({format:1,region:"AP",mode:"standard",season:158,sample:false,names,snapshots:Array.from({length:i+1},(_,j)=>snapshot(j))});
let current=fixture(0),metaCurrent=current,requests=[],timers=new Map(),seq=0;
const environment=vm.createContext({console,document:doc,localStorage:{getItem:()=>null,setItem(){}},window:{LadderAnalysis:require("../docs/analysis"),LadderRefresh:require("../docs/refresh"),LadderDecks:{setSeason(){},cell(name,disabled){const e=new El();e.dataset.player=name;e.dataset.disabled=String(disabled);return e}}},fetch:async url=>{
 requests.push(url);const s=metaCurrent.snapshots.at(-1);
 return Response.json(url.includes("latest-meta")?{format:1,season:metaCurrent.season,start:s.start,end:s.end}:current);
},Date,Intl,Response,AbortController,encodeURIComponent,setTimeout:(fn,delay)=>{timers.set(++seq,{fn,delay});return seq},clearTimeout:i=>timers.delete(i),setInterval:()=>0});
vm.runInContext(fs.readFileSync(require("node:path").join(__dirname,"../docs/app.js"),"utf8"),environment);
const run=code=>vm.runInContext(code,environment);
(async()=>{
 await new Promise(r=>setImmediate(r));assert.equal(run("data.snapshots.length"),1);
 assert.equal(get("rows").children[0].children[5].dataset.player,"P0");
 assert.equal(get("rows").children[0].children[5].dataset.disabled,"false");
 run("page=2;render()");assert.equal(run("page"),2);
 assert.equal(get("rows").children.at(-1).children[5].dataset.player,"P0");
 assert.equal(get("rows").children.at(-1).children[5].dataset.disabled,"true");
 get("search").value="P0";run("page=1;render()");
 assert.equal(get("rows").children.length,2);
 assert.deepEqual(get("rows").children.map(r=>r.children[5].dataset.disabled),["false","true"]);
 get("search").value="";run("page=2;render()");
 await run("checkRefresh()");assert.equal(requests.filter(x=>x.includes("latest.json")).length,1);
 current=fixture(1);metaCurrent=current;await run("checkRefresh()");
 assert.equal(run("data.snapshots.length"),2);assert.equal(run("page"),2);
 // Keep the open modal stable and defer replacing the live track IDs.
 get("profile").open=true;current=fixture(2);metaCurrent=current;await run("checkRefresh()");
 assert.equal(run("data.snapshots.length"),2);assert.equal(run("pendingData.snapshots.length"),3);assert(get("profile").open);
 get("profile").close();assert.equal(run("data.snapshots.length"),3);assert.equal(run("page"),2);
 // A stale full file after a newer metadata publication must not overwrite.
 metaCurrent=fixture(4);current=fixture(2);await run("checkRefresh()");
 assert.equal(run("data.snapshots.length"),3);
 const before=requests.length;doc.hidden=true;await run("checkRefresh()");assert.equal(requests.length,before);
 doc.hidden=false;run("autoOnline=false");await run("checkRefresh()");assert.equal(requests.length,before);
 console.log("Highest rank duplicate marks across pages and filters; smart refresh UI: unchanged metadata, page retention, modal deferral, stale deployment, background and local import pause passed");
})().catch(e=>{console.error(e);process.exitCode=1});
