import test from 'node:test';
import { bleach, soulEater, adjacentEpisode, missingEpisodes, isSeries, episodeURL, withSeries, matchesTitle, seasonOf } from '../taiflix/series.js';
import proxy from '../proxy.js';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { backendOrigin } from '../assets/taithai-backend.js';
import { createAppGate, verifyOwnerToken, OWNER_COOKIE } from '../server-lib/site-app-gate.js';
import { taiflixResponse, mediaRange } from '../server-lib/taiflix.js';
import { isAppOwner } from '../assets/site-owner-session.js';
import { safeAppReturnPath } from '../assets/site-app-access.js';
import { resolveApp, getDiscoverableApps, normalizeAppSettings } from '../assets/site-app-catalog.js';
import { filterSearchApps } from '../assets/site-search.js';
import { resumeKey, clock, subtitleText } from '../taiflix/media.js';

const origin = 'https://taithai.app';
// Follow the existing website's owner fixture without adding its address to the player.
const email = readFileSync(new URL('./test-site-app-gate.mjs',import.meta.url),'utf8').match(/const ownerEmail = '([^']+)'/)[1];
const user = { id:'owner-test',email,email_confirmed_at:'2025-01-01T00:00:00Z' };
const now = Math.floor(Date.now()/1000);
const token = (change = {}) => 'fixture.' + Buffer.from(JSON.stringify({
  iss:backendOrigin+'/auth/v1',aud:'authenticated', sub:user.id, email, iat:now-1, exp:now+1800, ...change
})).toString('base64url') + '.test';
const movie = {id:'129bd981-fa27-44ce-bc62-e7f844e3488c', name:'test video.mp4',size:12};
const url = '/api/taiflix/';
const file = url + '?file=' + movie.id;
function request(path, key = token(), headers = {}, method = 'GET') {
  return new Request(origin + path,{method,headers:{cookie:key ? OWNER_COOKIE + '=' + key : '',...headers}});
}
function mock(account=user) {
  const seen = [];
  const fetchImpl = async (address, opts) => {
    const path = new URL(address).pathname;
    seen.push(path);
    if (path === '/auth/v1/user') return Response.json(account);
    if (path === '/rest/v1/rpc/taithai_taiflix_items') return Response.json([{...movie, debug:'secret'}, {...movie,name:'readme.txt'}, {...movie,name:'../bad.mp4'}]);
    if (path === '/storage/v1/object/authenticated/taithai-taiflix/test%20video.mp4') {
      if (opts.redirect !== 'error' || !opts.headers.Authorization || opts.headers.Range !== 'bytes=2-5') throw Error('unexpected request');
      return new Response('abcd',{status:206, headers:{'content-range':'bytes 2-5/12','set-cookie':'private','x-upstream':'private'}});
    }
    throw Error('unknown endpoint');
  };
  const gate = createAppGate({verifyOwner: value=>verifyOwnerToken(value,{fetchImpl,cache:new Map()}),
    loadSettings:async()=>{throw Error('settings should not be needed');}});
  return {seen,gate,call:(req,cloud=true)=>taiflixResponse(req,{fetchImpl,cloud})};
}

test('taiflix is locked, discoverable and searchable only as owner',()=>{
  const app = resolveApp('/taiflix/');
  const settings = normalizeAppSettings(null);
  assert.equal(app.locked,true);
  assert.equal(app.fixedVisibility,'private');
  assert.equal(app.name.th,'taiflix');
  assert.equal(settings.apps.taiflix,undefined);
  assert.equal(safeAppReturnPath('/taiflix/',origin).app.id,'taiflix');
  for (const isOwner of [false,true]) {
    assert.equal(getDiscoverableApps(settings,{isOwner}).includes(app),isOwner);
    for (const text of ['taiflix','ดูหนัง']) assert.equal(filterSearchApps(settings,text,{isOwner}).includes(app),isOwner);
  }
  assert.equal(isAppOwner({email,emailVerified:true}),true);
  assert.equal(isAppOwner({email:'admin@example.test',emailVerified:true,admin:true}),false);
});
test('guests get a sign-in page and cannot read assets or stream endpoints',async()=>{
  const {gate,call,seen}=mock();
  for (const path of ['/taiflix','/taiflix/','/taiflix/index.html']) {
    const {response} = await gate(request(path,''));
    assert.equal(response.status,303);
    assert.equal(new URL(response.headers.get('location'),origin).searchParams.get('next'),path);
  }
  for (const path of ['/taiflix/room.js','/taiflix/series.js','/taiflix/dusk.svg','/taiflix/room.css',url,file]) {
    assert.equal((await gate(request(path,''))).response.status,403);
  }
  for (const path of [url,file]) assert.equal((await call(request(path,''))).status,403);
  assert.deepEqual(seen,[]);
});
test('different, unverified, disabled, anonymous and mismatched accounts cannot get any film', async()=>{
  for(const state of [{email:'admin@example.test',role:'admin'},{email_confirmed_at:null},{is_anonymous:true},{banned_until:'2099-01-01'},{id:'other'}]){
    const {gate,call,seen}=mock({...user,...state});
    assert.equal((await gate(request('/taiflix/'))).response.status,303);
    for(const path of [url,file]) assert.equal((await call(request(path))).status,403);
    assert.ok(seen.every(x=>x==='/auth/v1/user'));
  }
});
test('expired, duplicate and wrong issuer sessions fail before storage', async()=>{
  const {call,seen}=mock();
  for(const change of [{exp:now-60},{email:'member@example.test'},{iss:'other'}]) assert.equal((await call(request(file,token(change)))).status,403);
  assert.equal((await call(request(file,'',{cookie:OWNER_COOKIE+'=a; '+OWNER_COOKIE+'=b'}))).status,403);
  assert.deepEqual(seen,[]);
});
test('owner can open the room without public caching, embedding or online storage',async()=>{
  const {gate,call,seen}=mock();
  const result=await gate(request('/taiflix/'));
  assert.equal(result.response,null);
  assert.match(result.headers['Cache-Control'],/no-store/);
  assert.match(result.headers['Content-Security-Policy'],/frame-ancestors 'none'/);
  assert.equal(result.headers['Content-Security-Policy'].split('; ').find(s=>s.startsWith('frame-src ')),
    'frame-src https://drive.google.com https://xn--72czbs0gd7b9c.com/play.php https://play.mv18k.com/play/ https://www.youtube-nocookie.com/embed/');
  assert.equal((await call(request(url,token(),{},'HEAD'),false)).status,204);
  assert.deepEqual(await (await call(request(url),false)).json(),{active:false,items:[]});
  assert.equal((await call(request(file),false)).status,404);
  assert.ok(seen.every(s=>s==='/auth/v1/user'));
});
test('storage returns only permitted video metadata and the requested bytes',async()=>{
  const {call}=mock();
  assert.deepEqual(await (await call(request(url))).json(),{active:true,items:[movie]});
  const r=await call(request(file,token(),{range:'bytes=2-5'}));
  assert.equal(r.status,206);
  assert.equal(r.headers.get('content-range'),'bytes 2-5/12');
  assert.match(r.headers.get('cache-control'),/no-store/);
  assert.equal(r.headers.get('set-cookie'),null);
  assert.equal(r.headers.get('x-upstream'),null);
  assert.equal(await r.text(),'abcd');
  const h=await call(request(file,token(),{},'HEAD'));
  assert.equal(h.headers.get('content-length'),'12');
  assert.equal(await h.text(),'');
});
test('invalid requests and auth outages return no movie',async()=>{
  const {call}=mock();
  assert.equal((await call(request(url+'?file=name.mp4'))).status,400);
  assert.equal((await call(request(file,token(),{},'POST'))).status,405);
  assert.equal((await call(request(file,token(),{'sec-fetch-site':'cross-site'}))).status,403);
  assert.equal((await call(request(file,token(),{range:'bytes=15-'}))).status,416);
  const response=await taiflixResponse(request(file),{fetchImpl:async()=>{throw Error('offline');}});
  assert.equal(response.status,503);
  assert.equal(await response.text(),'');
});
test('single ranges support seeking, suffix and end-of-file',()=>{
  assert.deepEqual(mediaRange('bytes=3-',20),{start:3,end:19});
  assert.deepEqual(mediaRange('bytes=-2',20),{start:18,end:19});
  assert.deepEqual(mediaRange('bytes=4-30',20),{start:4,end:19});
  assert.equal(mediaRange('bytes=1-3,5-7',20),null);
  assert.equal(mediaRange('bytes=0-',9000000).end,3145727);
});
test('subtitles accept SRT and VTT and discard markup',()=>{
  assert.equal(subtitleText('1\r\n00:00:01,000 --> 00:00:03,500\r\n<b>ทดสอบ</b>'), 'WEBVTT\n\n00:00:01.000 --> 00:00:03.500\nทดสอบ\n');
  assert.match(subtitleText('WEBVTT\n\n00:01.234 --> 00:03.456\nTest'),/Test/);
  assert.throws(()=>subtitleText('no cues'));
});
test('resume positions are keyed per account and file without storing titles',async()=>{
  const a=await resumeKey('a',movie);
  assert.notEqual(a,await resumeKey('b',movie));
  assert.notEqual(a,await resumeKey('a',{...movie,size:76}));
  assert.ok(!a.includes(movie.name));
  assert.equal(clock(3712),'1:01:52');
});

test('reselecting a copied file keeps position across modification dates', async()=>{
  const key=(text, lastModified)=>resumeKey('viewer',{name:'one.webm',size:4,file:new File([text],'one.webm',{lastModified})});
  assert.equal(await key('test',1),await key('test',15));
  assert.notEqual(await key('test',1),await key('diff',1));
});

test('production proxy serves the player API only to the confirmed owner', async t=>{
  const fetchImpl = async endpoint=>{
    assert.equal(new URL(endpoint).pathname,'/auth/v1/user');
    return Response.json(user);
  };
  const realFetch=globalThis.fetch;
  globalThis.fetch=fetchImpl;
  t.after(()=>{globalThis.fetch=realFetch;});
  for(const path of [url, file, '/api/taiflix', '/taiflix/room.js']){
    assert.equal((await proxy(request(path,''))).status,403);
    assert.equal((await proxy(request(path,token({email:'someone@example.invalid'})))).status,403);
  }
  assert.equal((await proxy(request('/taiflix/',''))).status,303);
  const access=await proxy(request(url,token(),{},'HEAD'));
  assert.equal(access.status,204);
  assert.match(access.headers.get('cache-control'),/no-store/);
  const res=await proxy(request(url));
  assert.deepEqual(await res.json(),{active:false,items:[]});
  assert.equal((await proxy(request(file))).status,404);
  assert.equal((await proxy(request(url,token(),{'sec-fetch-site':'cross-site'}))).status,403);
  assert.equal((await proxy(request(url,token(),{},'POST'))).status,405);
  globalThis.fetch=async()=>new Response(null,{status:401});
  assert.equal((await proxy(request(url))).status,403);
  const home=await proxy(request('/', ''));
  assert.equal(home.headers.get('x-middleware-next'),'1');
  const session=await proxy(request('/api/app-access/', ''));
  assert.equal(session.headers.get('x-middleware-next'),'1');
});

test('Ani-One is one searchable series, separate from saved films', () => {
  const movies = [{name:'My film',key:'film'}];
  assert.equal(withSeries(movies, false),movies);
  const rows = withSeries(movies, true);
  assert.deepEqual(withSeries(rows, true),[bleach,soulEater,...movies]);
  assert.equal(movies.length,1);
  for (const q of ['บลีช','เทพมรณะ','bleach','พากย์ไทย','ani-one']) {
    assert.deepEqual(rows.filter(x=>matchesTitle(x,q)),[bleach]);
  }
});

test('229 unique dub episodes open in a fixed privacy-enhanced YouTube frame', () => {
  assert.equal(bleach.videos.length,229);
  assert.equal(new Set(bleach.videos).size,229);
  for(const [i,video] of bleach.videos.entries()) {
    assert.match(video,/^[\w-]{11}$/);
    const url = new URL(episodeURL(i+1));
    assert.equal(url.origin,'https://www.youtube-nocookie.com');
    assert.equal(url.pathname,'/embed/'+video);
    assert.equal(url.searchParams.get('playsinline'),'1');
    assert.equal(url.searchParams.has('autoplay'),false);
    assert.equal(new URL(episodeURL(i+1,true)).searchParams.get('autoplay'),'1');
  }
  for(const [ep,id] of [[1,'z_69_Iz1Bqg'],[26,'2mwozb8u2qY'],[51,'ehD8CfzieRE'],[52,'mBXZ81qQG5w'],[109,'NsMTQfos-tE'],[110,'bcs58WtsQbU'],[167,'P4J25X4GmIU'],[168,'SO_PgEJThZk'],[229,'n-DKCGyhcr0']]) {
    assert.equal(new URL(episodeURL(ep)).pathname,'/embed/'+id);
  }
  for(const invalid of [0,230,-1,1.5,NaN,null,'1','https://example.org/']) {
    assert.equal(episodeURL(invalid),null);
    assert.equal(seasonOf(invalid),undefined);
  }
});

test('Bleach seasons use continuous episode numbers and the original bookmark key', () => {
  assert.equal(bleach.key,'youtube:PLcPoqjZsEFNQ');
  assert.deepEqual(bleach.seasons.map(s => [s.number,s.first,s.last,s.playlist]), [
    [1,1,51,'PLcPoqjZsEFNQ'],
    [2,52,109,'PLCk5c6DlYMm4'],
    [3,110,167,'PLJm2fMKg1xsw'],
    [4,168,229,'PLEHLTz-OdkEo']
  ]);
  for (let n = 1; n <= 229; n++) {
    const s = seasonOf(n);
    assert.equal(s.number, n <= 51 ? 1 : n <= 109 ? 2 : n <= 167 ? 3 : 4);
    assert.equal(s.ids[n - s.first],bleach.videos[n - 1]);
  }
});

test('Soul Eater has one owner-only row alongside Bleach, with its own bookmark key', () => {
  const list = withSeries([], true);
  assert.deepEqual(list, [bleach, soulEater]);
  assert.deepEqual(withSeries(list, true), list);
  assert.deepEqual(withSeries([], false), []);
  assert.equal(soulEater.key, 'youtube:PLjeiPPKrZDXInfpxjVJ0zm95SYRYxPih1');
  assert.notEqual(soulEater.key,bleach.key);
  for (const term of ['soul eater','souleater','ยมทูตแสบ','สายพันธุ์ซ่า','โซลอีทเตอร์','wnd bt ch']) {
    assert.deepEqual(list.filter(x => matchesTitle(x,term)),[soulEater]);
  }
  assert.equal(isSeries({key:soulEater.key}),false);
  assert.equal(episodeURL(1,false,{videos:['HWL-p1TCtuo']}),null);
  assert.equal(missingEpisodes(bleach),'');
  for (const n of [51,109,167]) {
    assert.equal(adjacentEpisode(bleach,n,1),n+1);
    assert.equal(adjacentEpisode(bleach,n+1,-1),n);
  }
});

test('Keep WND BT CH episode numbers and only permit 41 distinct embedded sources', () => {
  const show = soulEater;
  const gaps = [3,6,12,18,22,24,25,26,38,51];
  const expected = Array.from({length:51}, (_,i)=>i+1).filter(n=>!gaps.includes(n));
  assert.equal(show.videos.length,51);
  assert.deepEqual(show.available,expected);
  assert.equal(missingEpisodes(show),'3, 6, 12, 18, 22, 24–26, 38, 51');
  assert.equal(new Set(show.videos.filter(Boolean)).size,41);
  for (const n of expected) {
    const url = new URL(episodeURL(n,true,show));
    assert.equal(url.origin,'https://www.youtube-nocookie.com');
    assert.match(url.pathname,/^\/embed\/[\w-]{11}$/);
    assert.equal(url.searchParams.get('playsinline'),'1');
    assert.equal(url.searchParams.has('list'),false);
    assert.equal(url.pathname,'/embed/'+show.videos[n-1]);
    assert.equal(bleach.videos.includes(show.videos[n-1]),false);
  }
  for (const [n,id] of [[1,'HWL-p1TCtuo'],[4,'Ws5YflYIITU'],[23,'9DL0wzd_GpA'],[27,'hPekFwc2sWE'],[50,'pL2WylGcoXg']]) {
    assert.equal(show.videos[n-1],id);
  }
  for (const n of [...gaps,0,52,NaN,-1,null,'2']) {
    assert.equal(episodeURL(n,true,show),null);
    assert.equal(adjacentEpisode(show,n,1),null);
  }
});

test('Previous and next skip every missing episode in both directions and stop at endpoints', () => {
  const order=soulEater.available;
  for (const [i,n] of order.entries()) {
    assert.equal(adjacentEpisode(soulEater,n,1),order[i+1] ?? null);
    assert.equal(adjacentEpisode(soulEater,n,-1),order[i-1] ?? null);
  }
  assert.equal(adjacentEpisode(soulEater,23,1),27);
  assert.equal(adjacentEpisode(soulEater,50,1),null);
  assert.equal(adjacentEpisode(soulEater,1,-1),null);
});
