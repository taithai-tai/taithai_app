// Viewing data never grants access. Resolve an item against the signed-in
// account's current library or the files it actually selected, not its history.
const field = 'taiflix_watch_v1';
const validID = s => typeof s === 'string' && /^[0-9a-f]{24}$/.test(s);
const number = n => Number.isSafeInteger(n) && n >= 0 && n < 864000;
const name = s => typeof s === 'string' ? s.slice(0,140) : '';
export function parseMark(text) {
  const s = String(text).trim();
  if (!/^(?:\d{1,2}:)?\d{1,3}:[0-5]\d$/.test(s)) return -1;
  const a=s.split(':').map(Number);
  if (a.length===3 && a[1]>59) return -1;
  return a.reduce((total,n)=>total*60+n,0);
}

export function episode(text) {
  const raw = text.normalize('NFKC').toLowerCase()
    .replace(/[๐-๙]/g,c=>String(c.charCodeAt(0)-3664))
    .replace(/\.(mp4|m4v|webm|mov)$/i,'').replace(/\s*[\[(](19|20)\d\d[\])]\s*$/,'')
    .replace(/(ภาค|ตอน)(?:ที่)?\s*(แรก|หนึ่ง|สอง|สาม|สี่|ห้า|หก|เจ็ด|แปด|เก้า|สิบ)(?=\s|$)/g,
      (_,prefix,n)=>prefix+(n==='แรก'?1:['','หนึ่ง','สอง','สาม','สี่','ห้า','หก','เจ็ด','แปด','เก้า','สิบ'].indexOf(n)))
    .replace(/[._\-–—]+/g,' ').replace(/\s+/g,' ').trim();
  const hit = /^(.+?)\s*(?:s(?:eason)?\s*(\d{1,2})\s*)?(episode|ep|ตอน(?:ที่)?|ภาค(?:ที่)?|part|chapter|e)\s*(\d{1,4})(?:\s|:|$)/u.exec(raw);
  if (hit && (hit[2] || hit[3]!=='e' || /\s$/.test(hit[1]))) {
    const series=hit[1].trim();
    if (series) return {series, season:+hit[2]||1, kind:/^(part|ภาค|chapter)/u.test(hit[3])?'part':'ep', n:+hit[4]};
  }
  const suffix=/^(.+?)\s+(\d{1,2}|i{1,3}|iv|vi{0,3}|ix|x)$/.exec(raw);
  if(suffix) return {series:suffix[1],season:1,kind:'part',n:+suffix[2]||['','i','ii','iii','iv','v','vi','vii','viii','ix','x'].indexOf(suffix[2])};
  return {series:raw,season:1,kind:'single',n:1};
}
export function follow(item,queue,library,forced='',id=x=>x.key) {
  if (!item || forced==='stop') return null;
  const items=[...new Map([...queue,...library].map(x=>[x.key,x])).values()].filter(x=>x.key!==item.key && !(item.copyOf && item.copyOf===x.id));
  if (forced) {
    const exact=items.find(x=>id(x)===forced);
    return exact?{item:exact,kind:episode(exact.name).kind==='part'?'part':'ep'}:null;
  }
  const a=episode(item.name);
  const hits=items.filter(x=>{
    const b=episode(x.name);
    return b.series && a.series===b.series && (a.kind==='single'?b.kind==='part':a.kind===b.kind)
      && a.season===b.season && b.n===a.n+1;
  });
  if(hits.length===1) return {item:hits[0],kind:episode(hits[0].name).kind};
  // For a series, stop on a gap, the final episode or an ambiguous match.
  if(a.kind!=='single'||hits.length>1)return null;
  const i=queue.findIndex(x=>x.key===item.key);
  if(i<0 || !queue[i+1]) return null;
  const b=episode(queue[i+1].name);
  // Do not automatically jump backwards or over missing episodes.
  if(a.series===b.series && (a.kind!=='single'||b.kind!=='single')) return null;
  return {item:queue[i+1],kind:'queue'};
}

// Compact wire format. No titles, film URLs, provider codes or files.
export function mergeRows(...groups) {
  const byId=new Map();
  for (const group of groups) {
    if(!Array.isArray(group)) continue;
    for (const r of group.slice(0,150)) {
      if(!Array.isArray(r)) continue;
      const [id,time,total,stamp,status,start=0,end=-1,next='']=r;
      if(!validID(id)||!number(time)||!number(total)||(total && time>total)||
        !Number.isSafeInteger(stamp)||stamp<=0||stamp>Date.now()+86400000||
        !['seen','open','done','clear'].includes(status)||!number(start)||(end!==-1&&!number(end))||
        (end!==-1 && end && end<=start)||(next!=='' && next!=='stop'&&!validID(next))||next===id)continue;
      if((byId.get(id)?.[3]||0)<=stamp)byId.set(id,[id,time,total,stamp,status,start,end,next]);
    }
  }
  return [...byId.values()].sort((a,b)=>b[3]-a[3]).slice(0,100);
}

// The gateway keeps the session in a cookie, and account metadata contributes
// to its size. Leave room for sign-in claims and the existing movie library.
export function fitHistory(metadata,rows,auto) {
  const data={...metadata};
  delete data[field];
  const result={rows:rows.slice(0,16),auto};
  const bytes=()=>new TextEncoder().encode(JSON.stringify({...data,[field]:result})).length;
  while(result.rows.length && bytes()>1800)result.rows.pop();
  if(bytes()>1800 || (rows.length && !result.rows.length))return null;
  return result;
}

export function journal(uid, active, report, store=globalThis, now=Date.now) {
  const bucket='taithai.taiflix.watch.2.'+uid;
  const ids=new Map();
  let rows=[],names={},client=null,timer,busy=false,dirty=false,closed=false;
  let preference=[false,0], memoryOnly=false;
  const current=()=>!closed&&active(uid);
  const idOf=item=>item?.drive?ids.get(item.key):item?.key?.slice(-24);
  function merge(data) {
    rows=mergeRows(data?.rows,rows);
    if(Array.isArray(data?.auto)&&typeof data.auto[0]==='boolean'&&
      Number.isSafeInteger(data.auto[1])&&data.auto[1]>preference[1]&&data.auto[1]<=now()+86400000)
      preference=[data.auto[0],data.auto[1]];
  }
  try {
    const saved=JSON.parse(store.localStorage.getItem(bucket));
    merge(saved);dirty=!!saved?.dirty;
    for(const [id,v] of Object.entries(saved?.names||{})) if(validID(id)&&name(v))names[id]=name(v);
  }catch{ /* A disabled store leaves the in-memory journal usable. */ }
  function keep() {
    if(!current())return;
    try {
      const latest=JSON.parse(store.localStorage.getItem(bucket));
      merge(latest);
      const next={};
      for(const [id,,,,status] of rows) {
        const label=names[id]||name(latest?.names?.[id]);
        if(label&&status!=='clear')next[id]=label;
      }
      names=next;
      store.localStorage.setItem(bucket,JSON.stringify({rows,names,auto:preference,dirty}));
    } catch {memoryOnly=true;report('memory');}
  }
  function schedule(ms=15000) {
    if(!timer&&client&&current()&&dirty) timer=setTimeout(()=>{timer=null;void flush()},ms);
  }
  async function read() {
    if(!client||!current())throw Error('inactive');
    const {data,error}=await client.auth.getUser();
    if(!current()||error||data?.user?.id!==uid||!data.user.email_confirmed_at)throw Error('inactive');
    return data.user.user_metadata||{};
  }
  async function refresh(connection) {
    if(!current()||busy)return;
    client=connection;
    try {
      const remote=await read();
      if(!current())return;
      merge(remote[field]);keep();schedule(2000);
    }catch{if(current())report('offline')}
  }
  async function flush() {
    if(busy||!current()||!client||!dirty)return;
    busy=true;
    try{
      const metadata=await read();
      if(!current())return;
      const remote=metadata[field];
      merge(remote);
      const payload=fitHistory(metadata,rows,preference);
      if(!payload){report('full');keep();schedule(90000);return}
      dirty=false;
      if(JSON.stringify(remote)!==JSON.stringify(payload)){
        const {error}=await client.auth.updateUser({data:{[field]:payload}});
        if(error)throw Error('sync');
        if(!current())return;
        const verified=(await read())[field];
        if(JSON.stringify(mergeRows(verified?.rows))!==JSON.stringify(payload.rows) ||
          JSON.stringify(verified?.auto)!==JSON.stringify(payload.auto)) throw Error('retry');
      }
      if(current()){report(memoryOnly?'memory':payload.rows.length<Math.min(rows.length,16)?'limited':'ok');keep()}
    }catch{
      dirty=true;
      if(current()){keep();report('offline');schedule(90000)}
    }finally{busy=false;schedule()}
  }
  function get(item){
    const id=idOf(item);
    const row=rows.find(r=>r[0]===id);
    if(!row)return {};
    const [,time,total,stamp,status,start,end,next]=row;
    return {id,time,total,stamp,status,start,end,next};
  }
  function put(item,patch,urgent=false){
    const id=idOf(item);
    if(!current()||!validID(id))return;
    const old=get(item);
    const {time=0,total=0,status='clear',start=0,end=-1,next=''}={...old,...patch};
    if(old.time===time && old.total===total && old.status===status && old.start===start && old.end===end && old.next===next)return;
    if(item.file)names[id]=name(item.name.replace(/\.(mp4|m4v|webm|mov)$/i,'').replace(/[_.]+/g,' '));
    rows=mergeRows(rows,[[id,time,total,Math.max(now(),(rows[0]?.[3]||0)+1),status,start,end,next]]);
    dirty=true;keep();
    if(urgent)void flush();else schedule(30000);
  }
  return {get,put,refresh,flush,idOf,
    async register(items){
      await Promise.all(items.filter(x=>x.drive&&!ids.has(x.key)).map(async x=>{
        const bytes=new TextEncoder().encode(JSON.stringify([uid,x.key]));
        const digest=await crypto.subtle.digest('SHA-256',bytes);
        if(current())ids.set(x.key,Array.from(new Uint8Array(digest,0,12),v=>v.toString(16).padStart(2,'0')).join(''));
      }));
    },
    get auto(){return preference[0]},
    set auto(v){if(!current())return;preference=[!!v,now()];dirty=true;keep();clearTimeout(timer);timer=null;schedule(1000)},
    recent(items){
      const pool=new Map(items.map(x=>[idOf(x),x]));
      return rows.filter(r=>r[4]==='seen'||r[4]==='open').map(([id])=>
        pool.get(id)||(names[id]?{name:names[id],key:'reselect:'+id,reselect:true}:null)).filter(Boolean);
    },
    close(){closed=true;clearTimeout(timer);rows=[];names={};ids.clear();client=null}
  };
}
