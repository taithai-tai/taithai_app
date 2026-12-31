import test from 'node:test';
import assert from 'node:assert/strict';
import {matchCopy,sameRuntime,posterURL,posterCode,driveId,incomingFilm,driveLink,newFilm,driveShelf} from '../taiflix/drive.js';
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
