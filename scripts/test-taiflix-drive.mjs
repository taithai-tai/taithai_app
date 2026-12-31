import test from 'node:test';
import assert from 'node:assert/strict';
import {matchCopy,sameRuntime,posterURL,posterCode,playerURL,playerCode,driveId,incomingFilm,driveLink,newFilm,newWebFilm,driveShelf} from '../taiflix/drive.js';
const sample='video-test_0123456';
const address='https://drive.google.com/file/d/'+sample+'/view';
const film=newFilm(address,'Demo (2026)');
test('Only Google Drive video IDs, no redirect parameters, credentials or external embeds',()=>{
  assert.equal(driveId(address+'?usp=drivesdk'),sample);
  assert.equal(driveId('https://drive.google.com/open?id='+sample),sample);
  for(const url of [address.replace('https:','http:'),address.replace('.com/','.com.example/'),address.replace('file/d','drive/folders'),address.replace('drive.google','user@drive.google'),'javascript:alert(1)',address.replace(sample,'abc')]) assert.equal(driveId(url),null);
  assert.equal(driveLink(film,true),address.replace('view','preview'));
  assert.throws(()=>driveLink({...film,id:'x/y'}));
  assert.equal(newFilm(address,'\n'),null);
  assert.equal(incomingFilm('#drive=abc&title=Demo'),null);
  const deep=incomingFilm('#drive='+sample+'&title=Example%20film&seconds=75&bytes=2101');
  assert.deepEqual([deep.name,deep.seconds,deep.size],['Example film',75,2101]);
});
function fake(){
  const metadata={display_name:'kept'};
  let state={id:'tester',email_confirmed_at:'verified',user_metadata:metadata},writes=0;
  return {get writes(){return writes},state,auth:{
    async getUser(){return {data:{user:state}}},
    async updateUser({data}){writes++;Object.assign(metadata,data);return {data:{user:state}}}
  }};
}
test('Private library reads back on a new client and leaves other settings untouched',async()=>{
  const client=fake(),f=()=>driveShelf(client,'tester',()=>true);
  const first=await f();
  await first.change(film);await first.change(film);
  assert.equal(client.writes,1);
  const second=await f();assert.deepEqual(second.rows(),[film]);
  assert.equal(client.state.user_metadata.display_name,'kept');
  await second.change(film,true);assert.deepEqual((await f()).rows(),[]);
  await assert.rejects(first.change(film),/RELOAD/);
});
test('No write on owner change, unverified email, malformed stored content or missing confirmation',async()=>{
  const client=fake();let owner=true;
  const shelf=await driveShelf(client,'tester',()=>owner);
  owner=false;await assert.rejects(shelf.change(film),/ACCOUNT_CHANGED/);
  await assert.rejects(driveShelf(client,'other',()=>true),/ACCOUNT_CHANGED/);
  client.state.email_confirmed_at=null;
  await assert.rejects(driveShelf(client,'tester',()=>true),/ACCOUNT_CHANGED/);
  client.state.email_confirmed_at='verified';client.state.user_metadata.taiflix_drive_v1='unexpected';
  await assert.rejects(driveShelf(client,'tester',()=>true),/INVALID_LIBRARY/);
  assert.equal(client.writes,0);
});
test('Do not accept a save if it cannot be verified',async()=>{
  const client=fake();client.auth.updateUser=async()=>({});
  const shelf=await driveShelf(client,'tester',()=>true);
  await assert.rejects(shelf.change(film),/RELOAD/);
  assert.equal(shelf.rows().length,0);
});
test('Poster choices are limited to the two image paths and round-trip without exposing a Drive URL',async()=>{
  const url='https://d5d5yejrba9lo.cloudfront.net/keyart-jpeg/movies/media/browser/film_sample.jpeg';
  assert.equal(posterURL(posterCode(url)),url);
  assert.equal(posterURL(posterCode('https://image.tmdb.org/t/p/original/ABC1234testing.jpg')),'https://image.tmdb.org/t/p/w500/ABC1234testing.jpg');
  for (const u of [url+'?next=evil',url+'#x',url.replace('net/','net.example/'),url.replace('https:','javascript:'),url.replace('/film','/../film'),url.replace('jpeg','html'),address]) assert.equal(posterCode(u),'');
  const client=fake(),lib=await driveShelf(client,'tester',()=>true);
  await lib.change(film);
  await lib.change({...film,poster:posterCode(url)});
  const fresh=await driveShelf(client,'tester',()=>true);
  assert.equal(fresh.rows().length,1);
  assert.equal(posterURL(fresh.rows()[0].poster),url);
  assert.equal(fresh.rows()[0].id,film.id);
  await fresh.change({...film,poster:''});
  assert.deepEqual(fresh.rows(),[film]);
});
test('A session copy needs an unambiguous match, same byte length and compatible runtime',()=>{
  const source={...film,size:4721,seconds:154};
  const file={name:'DEMO (2026).mp4',size:4721};
  assert.equal(matchCopy(file,[source]),source);
  assert.equal(matchCopy(file,[{...source,drive:false}]),null);
  assert.equal(matchCopy(file,[source,{...source,id:'other00000000'}]),null);
  assert.equal(matchCopy({...file,size:4722},[source]),null);
  assert.equal(matchCopy({...file,name:'trailer.mp4'},[source]),null);
  assert.equal(matchCopy({...file,size:0},[film]),null);
  assert.equal(sameRuntime(source,154.87),true);
  for(const seconds of [NaN,0,Infinity,102,350]) assert.equal(sameRuntime(source,seconds),false);
});

const demoCode = 'M' + '0'.repeat(5);
const otherCode = 'M' + '9'.repeat(5);
const playerPrefix = 'https://xn--72czbs0gd7b9c.com/play.php?vid=';
test('Only exact player links round-trip, with no URL normalization or hash import',()=>{
  const url = playerPrefix + demoCode;
  assert.equal(playerURL(demoCode),url);
  assert.equal(playerCode(url),demoCode);
  assert.equal(playerCode('https://ดูหนังสด.com/play.php?vid=' + otherCode),otherCode);
  for (const value of [null,undefined,0,[],[demoCode],'',demoCode.slice(1),demoCode.slice(0,-1),
      demoCode+'1',demoCode+'\n',demoCode.toLowerCase(),'M'+'๐'.repeat(5),url]) {
    assert.equal(playerURL(value),'');
    assert.equal(playerCode(playerPrefix + (typeof value==='string' ? value : '')),'');
  }
  for (const value of [null,[url],demoCode,' '+url,url+' ',url+'\n',url+'#',url+'&vid='+otherCode,
      url+'&next=evil',url.replace('https:', 'http:'),url.replace('//','//user@'),url.replace('.com/', '.com:443/'),
      url.replace('.com/', '.com.example/'),url.replace('/play','/x/../play'),url.replace('?vid=', '?%76id='),
      url.replace('=M','=%4d'),url.replace('/play','/PLAY'),address,'javascript:alert(1)']) {
    assert.equal(playerCode(value),'');
  }
  assert.equal(incomingFilm('#drive='+sample+'&player='+demoCode).player,undefined);
});

test('An override changes only the owner preference, keeping order, posters and other entries intact',async()=>{
  const client=fake(), open=()=>driveShelf(client,'tester',()=>true);
  const metadata=client.state.user_metadata;
  const covered={...film,poster:'t:ABCD1234testing.jpg',seconds:450,size:234567};
  const another={...film,id:'sample-second-0123',name:'Other'};
  const lib=await open();
  await lib.change(covered);
  await lib.change(another);
  const original=metadata.taiflix_drive_v1;
  assert.deepEqual(original,[[another.id,another.name,0,0],[covered.id,covered.name,450,234567,covered.poster]]);
  await lib.change({...another,player:otherCode});
  await lib.change({...covered,player:demoCode});
  assert.equal(metadata.taiflix_drive_v1,original);
  assert.equal(metadata.display_name,'kept');
  assert.deepEqual(metadata.taiflix_player_v1,{[sample]:demoCode,[another.id]:otherCode});
  const fresh=await open();
  assert.deepEqual(fresh.rows(),[{...another,player:otherCode},{...covered,player:demoCode}]);
  assert.equal(driveLink(fresh.rows()[1]),address);
  const writes=client.writes;
  await fresh.change({...covered,player:demoCode});
  assert.equal(client.writes,writes);
  await fresh.change({...covered,player:''});
  assert.equal(metadata.taiflix_drive_v1,original);
  assert.deepEqual((await open()).rows(),[{...another,player:otherCode},covered]);
  await fresh.change({...another,poster:covered.poster});
  assert.equal(fresh.rows()[0].player,otherCode);
  await fresh.change(another,true);
  assert.deepEqual(metadata.taiflix_player_v1,{});
  await fresh.change(another);
  assert.deepEqual((await open()).rows(),[another,covered]);
});

test('Invalid or orphaned player data never creates entries or redirects Drive playback',async()=>{
  const client=fake(), metadata=client.state.user_metadata;
  const open=()=>driveShelf(client,'tester',()=>true);
  metadata.taiflix_drive_v1=[[film.id,film.name,0,0]];
  const orphan='unlisted-fake-id';
  for(const map of [null,[],{[sample]:playerPrefix+demoCode},{[sample]:[demoCode]},
      Object.create({[sample]:demoCode}),{[orphan]:demoCode},
      {[sample]:demoCode,...Array(8).fill(demoCode)}]) {
    metadata.taiflix_player_v1=map;
    assert.deepEqual((await open()).rows(),[film]);
  }
  metadata.taiflix_player_v1={[orphan]:demoCode};
  const lib=await open();
  for(const player of [null,undefined,0,[demoCode],demoCode+' ',playerPrefix+demoCode,'malformed']){
    await assert.rejects(lib.change({...film,player}),/INVALID_PLAYER/);
  }
  assert.equal(client.writes,0);
  await lib.change({...film,id:orphan});
  assert.equal((await open()).rows()[0].player,undefined);
});

test('Player conflicts and unverified updates do not replace the last confirmed choice',async()=>{
  const client=fake(),open=()=>driveShelf(client,'tester',()=>true);
  const lib=await open();
  await lib.change(film);
  const stale=await open();
  await lib.change({...film,player:demoCode});
  const writes=client.writes;
  await assert.rejects(stale.change({...film,player:otherCode}),/RELOAD/);
  assert.equal(client.writes,writes);
  assert.equal(stale.rows()[0].player,demoCode);
  client.auth.updateUser=async()=>({error:new Error('offline')});
  await assert.rejects(lib.change({...film,player:''}),/SAVE_FAILED/);
  assert.equal(lib.rows()[0].player,demoCode);
  client.auth.updateUser=async()=>({});
  await assert.rejects(lib.change({...film,player:otherCode}),/RELOAD/);
  assert.equal(lib.rows()[0].player,demoCode);
  assert.equal((await open()).rows()[0].player,demoCode);
});

const webPrefix = 'https://play.mv18k.com/play/';
const exampleToken = 'a0B-_'.repeat(3)+'z';
const webUrl = webPrefix + exampleToken, webCode = 'v:' + exampleToken;
test('Web links allow one optional display title and always regenerate a bare canonical player URL',()=>{
  assert.equal(playerURL(webCode),webUrl);
  for (const suffix of ['', '?title=Demo+Film+2026', '?title=ชื่อเรื่อง (2026)',
      '?title='+encodeURIComponent('ชื่อตัวอย่างภาษาไทย '.repeat(15)+'(2026)')]) {
    const code=playerCode(webUrl+suffix);
    assert.equal(code,webCode);
    assert.equal(playerURL(code),webUrl);
  }
  for (const code of [exampleToken,webCode+'z',webCode.slice(0,-1),webCode+'\n',webCode.replace('a','/'),
      webCode.replace('z','%'),webCode.toUpperCase(),[webCode]]) assert.equal(playerURL(code),'');
  for (const link of [webUrl.replace('https:','http:'),webUrl.replace('play.mv','user@play.mv'),
      webUrl.replace('.com/','.com.example/'),webUrl.replace('.com/','.com:443/'),
      webUrl.replace('/play/','/other/../play/'),webUrl.replace('/play/','/%70lay/'),
      webUrl.replace('/a','/%61'),webUrl.replace('/play/','//play/'),webUrl.slice(0,-1),' '+webUrl]){
    assert.equal(playerCode(link),'');
  }
  for (const suffix of ['/','z','\n','?','?title=','?title=+','?TITLE=Demo','?title=Demo&title=Other',
      '?title=Demo&url=evil','?title=Demo%26url%3Devil','?next=Film','?title=Demo#x','#',
      '?title=%ED%A0%80','?title=%ZZ','?title=%00','?title=\rFilm','?title=%E2%80%AE',
      '?title=%3Cscript%3E','?title=%250A','?title=https%3A%2F%2Fexample.org','?title=javascript:alert(1)',
      '?title=Test%5Cother','?title='+'x'.repeat(4100)]){
    assert.equal(playerCode(webUrl+suffix),'');
  }
});
test('Web-only items have immutable playback identities and are never Drive links or local matches',()=>{
  const web=newWebFilm(webUrl+'?title=ignored','  Demo (2026)  ',150);
  assert.deepEqual(web,{drive:true,linkOnly:true,player:webCode,id:'web:'+webCode,name:'Demo (2026)',seconds:150,size:0});
  assert.equal(newWebFilm(playerPrefix+demoCode,'Demo').seconds,0);
  assert.equal(newWebFilm(address,'Demo'),null);
  for (const name of [null,{},'','  ','x'.repeat(101),'test\tname','\nDemo','A\u202eB']){
    assert.equal(newWebFilm(webUrl,name),null);
  }
  for (const seconds of [null,'2',-1,NaN,2.5,86401,Infinity]){
    assert.equal(newWebFilm(webUrl,'Demo',seconds),null);
  }
  assert.throws(()=>driveLink(web,true),/INVALID_FILE/);
  assert.throws(()=>driveLink({...web,id:sample}),/INVALID_FILE/);
  assert.equal(matchCopy({name:web.name+'.mp4',size:300},[{...web,size:300}]),null);
});
test('Adding, editing and deleting web entries only changes the web shelf, newest first',async()=>{
  const client=fake(), open=()=>driveShelf(client,'tester',()=>true);
  const metadata=client.state.user_metadata;
  const lib=await open(), covered={...film,poster:'t:ABCD1234testing.jpg',player:demoCode};
  await lib.change(covered);
  const oldRows=metadata.taiflix_drive_v1,oldPlayers=metadata.taiflix_player_v1;
  const web=newWebFilm(webUrl+'?title=ignored','Demo one',550);
  const other=newWebFilm(playerPrefix+otherCode,'Demo two');
  await lib.change(web);
  await lib.change(other);
  const writes=client.writes;
  await lib.change(web);
  assert.equal(client.writes,writes);
  const withPoster={...web,poster:covered.poster};
  await lib.change(withPoster);
  assert.deepEqual(metadata.taiflix_web_v1,[[otherCode,other.name,0],[webCode,web.name,550,covered.poster]]);
  assert.deepEqual((await open()).rows(),[other,withPoster,covered]);
  await lib.change({...withPoster,poster:''});
  assert.deepEqual((await open()).rows(),[other,web,covered]);
  for(const player of ['',otherCode,'bad']) await assert.rejects(lib.change({...web,player}),/INVALID_PLAYER/);
  await lib.change(other,true);
  assert.deepEqual((await open()).rows(),[web,covered]);
  assert.equal(oldRows,metadata.taiflix_drive_v1);
  assert.equal(oldPlayers,metadata.taiflix_player_v1);
  assert.equal(metadata.display_name,'kept');
  const webRows=metadata.taiflix_web_v1;
  await lib.change({...covered,player:webCode});
  assert.equal(metadata.taiflix_web_v1,webRows);
  assert.deepEqual((await open()).rows(),[web,{...covered,player:webCode}]);
  await lib.change(covered,true);
  assert.deepEqual((await open()).rows(),[web]);
  await lib.change(web,true);
  assert.deepEqual((await open()).rows(),[]);
});
test('Web shelf rejects stale saves, unverified writes, excess data and malformed records',async()=>{
  const client=fake(),open=()=>driveShelf(client,'tester',()=>true);
  const web=newWebFilm(webUrl,'Demo');
  const stale=await open(), lib=await open();
  await lib.change(web);
  await assert.rejects(stale.change(film),/RELOAD/);
  assert.deepEqual(stale.rows(),[web]);
  const large='ย'.repeat(100);
  await lib.change(newWebFilm(playerPrefix+demoCode,large));
  await lib.change(newWebFilm(playerPrefix+otherCode,large));
  await assert.rejects(lib.change({...web,name:large}),/FULL/);
  assert.equal(client.writes,3);
  client.auth.updateUser=async()=>({});
  await assert.rejects(lib.change(web,true),/RELOAD/);
  assert.equal(lib.rows().at(-1).id,web.id);
  const example=[webCode,web.name,0];
  for (const bad of [[example,example],[['invalid','Title',0]],[[webCode,'',0]],[example.concat('not-an-image')],
      [[webCode,'Title',-1]],{},[...Array(9).fill(example)]]) {
    client.state.user_metadata.taiflix_web_v1=bad;
    await assert.rejects(open(),/INVALID_LIBRARY/);
  }
});
