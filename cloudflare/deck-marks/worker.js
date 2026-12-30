// Separate Worker: no GitHub token, no cron, no access to ladder archives.
const ORIGIN="https://dr7125gon.github.io";
const CLASSES=new Set(["deathknight","demonhunter","druid","hunter","mage","paladin","priest","rogue","shaman","warlock","warrior"]);
const CORS={"Access-Control-Allow-Origin":ORIGIN,"Access-Control-Allow-Methods":"GET,POST,OPTIONS","Access-Control-Allow-Headers":"Content-Type","Cache-Control":"no-store","X-Content-Type-Options":"nosniff"};
const json=(value,status=200)=>Response.json(value,{status,headers:CORS});
const seasonValid=n=>Number.isInteger(n)&&n>=1&&n<=10000;
const playerValid=s=>typeof s==="string"&&s.length>0&&s.length<=100&&!/[\x00-\x1f\x7f]/.test(s);
const noteValue=s=>typeof s==="string"?s.normalize("NFKC").trim().replace(/\s+/g," "):null;
const fields="id,player,class,note,action,at";
export async function handle(request,env,now=Date.now()){
  const url=new URL(request.url),origin=request.headers.get("Origin");
  if(origin&&origin!==ORIGIN)return json({error:"來源不允許"},403);
  if(request.method==="OPTIONS")return new Response(null,{status:204,headers:CORS});
  if(url.pathname==="/health"&&request.method==="GET"){
    try{await env.DB.prepare("SELECT id FROM deck_events LIMIT 1").first();return json({ok:true})}catch{return json({error:"資料庫尚未設定"},503)}
  }
  if(!env.DB)return json({error:"資料庫尚未設定"},503);
  try{
    if(request.method==="GET"&&url.pathname==="/api/decks"){
      const season=Number(url.searchParams.get("season"));
      if(!seasonValid(season))return json({error:"賽季不正確"},400);
      const result=await env.DB.prepare(`SELECT ${fields} FROM deck_events e WHERE season=? AND action='mark' AND id=(SELECT MAX(id) FROM deck_events WHERE season=e.season AND player=e.player AND class=e.class AND note_key=e.note_key) ORDER BY id DESC`).bind(season).all();
      return json({marks:result.results});
    }
    if(request.method==="GET"&&url.pathname==="/api/decks/history"){
      const season=Number(url.searchParams.get("season")),player=url.searchParams.get("player"),before=Number(url.searchParams.get("before")||Number.MAX_SAFE_INTEGER);
      if(!seasonValid(season)||!playerValid(player)||!Number.isSafeInteger(before)||before<1)return json({error:"查詢不正確"},400);
      const result=await env.DB.prepare(`SELECT ${fields} FROM deck_events WHERE season=? AND player=? AND id<? ORDER BY id DESC LIMIT 101`).bind(season,player,before).all();
      const events=result.results.slice(0,100);
      return json({events,next:result.results.length>100?events.at(-1).id:null});
    }
    if(request.method==="POST"&&url.pathname==="/api/decks"){
      // An open group tool, not authenticated. Require browser's exact site origin,
      // validate all inputs and bound write volume per player. CORS is not access control.
      if(origin!==ORIGIN)return json({error:"來源不允許"},403);
      if(!request.headers.get("Content-Type")?.includes("application/json"))return json({error:"格式不正確"},415);
      const reader=request.body?.getReader();if(!reader)return json({error:"缺少內容"},400);
      const chunks=[];let size=0;while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>4096){await reader.cancel();return json({error:"內容過長"},413)}chunks.push(value)}
      let body;try{const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length}body=JSON.parse(new TextDecoder().decode(bytes))}catch{return json({error:"格式不正確"},400)}
      if(!body||typeof body!=="object")return json({error:"資料不正確"},400);
      const {season,player,class:cls,action,id}=body,note=noteValue(body.note);
      if(!seasonValid(season)||!playerValid(player)||!CLASSES.has(cls)||note===null||note.length>24||/[\x00-\x1f\x7f]/.test(note)||!["mark","revoke"].includes(action))return json({error:"標記內容不正確"},400);
      const key=note.toLowerCase();
      const rateClause="(SELECT COUNT(*) FROM deck_events WHERE season=? AND player=? AND at>?)<15";
      if(action==="revoke"){
        if(!Number.isSafeInteger(id)||id<1)return json({error:"撤銷資料不正確"},400);
        const result=await env.DB.prepare(`INSERT INTO deck_events(season,player,class,note,note_key,action,at) SELECT season,player,class,note,note_key,'revoke',? FROM deck_events e WHERE id=? AND season=? AND player=? AND class=? AND note_key=? AND action='mark' AND id=(SELECT MAX(id) FROM deck_events WHERE season=e.season AND player=e.player AND class=e.class AND note_key=e.note_key) AND ${rateClause}`).bind(now,id,season,player,cls,key,season,player,now-60000).run();
        if(!result.meta.changes)return json({error:"標記已更新、撤銷或操作過快，請重新整理"},409);
      }else{
        const result=await env.DB.prepare(`INSERT INTO deck_events(season,player,class,note,note_key,action,at) SELECT ?,?,?,?,?, 'mark',? WHERE ${rateClause} AND ((SELECT action FROM deck_events WHERE season=? AND player=? AND class=? AND note_key=? ORDER BY id DESC LIMIT 1)='mark' OR (SELECT COUNT(*) FROM deck_events e WHERE season=? AND player=? AND action='mark' AND id=(SELECT MAX(id) FROM deck_events WHERE season=e.season AND player=e.player AND class=e.class AND note_key=e.note_key))<20)`).bind(season,player,cls,note,key,now,season,player,now-60000,season,player,cls,key,season,player).run();
        if(!result.meta.changes)return json({error:"操作過快或此玩家已有 20 筆標記"},429);
      }
      return json({ok:true});
    }
    return json({error:"找不到功能"},404);
  }catch(e){console.error("Deck marks database request failed",e?.message);return json({error:"標記服務暫時無法使用"},503)}
}
export default {fetch(request,env){return handle(request,env)}};
