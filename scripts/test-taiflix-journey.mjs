import test from 'node:test';
import assert from 'node:assert/strict';
import {parseMark, episode, follow, mergeRows, journal, fitHistory} from '../taiflix/journey.js';
import {resumeKey} from '../taiflix/media.js';
const item=(name,key=name)=>({name,key});
const a=item('เมืองแห่งฝัน S01E01.mp4'), b=item('เมืองแห่งฝัน S01E02.webm');
test('timestamps include minutes and hours and reject invalid text',()=>{
  for(const [s,n] of [['0:00',0],['08:39',519],['1:23:45',5025],['77:01',4621],
    ['10:60',-1],['1:90:16',-1],['-1:43',-1],['<i>',-1],['abc',-1]])assert.equal(parseMark(s),n);
});
test('episode and part matching is title and season specific',()=>{
  const miss=item('เมืองแห่งฝัน S02E02'), other=item('อีกเรื่อง S01E02');
  assert.equal(follow(a,[a,other],[b,miss]).item,b);
  assert.equal(follow(a,[a],[miss,other]),null);
  assert.equal(follow(b,[b,a],[]),null);
  assert.equal(follow(b,[b,item('เมืองแห่งฝัน S01E04')],[]),null);
  for(const [first,second,kind] of [
    ['ฟ้า ภาคแรก','ฟ้า ภาคที่สอง','part'],['ฟ้า ตอนที่ ๑','ฟ้า ตอน 2','ep'],['Series.EP.02','Series ep3','ep'],
    ['Heat (2021)','Heat 2 (2024)','part'],['เมฆ ภาค 1','เมฆ ภาคที่ ๒','part'],
    ['River Part 1','River II','part'],['Space.S02E06.720p','Space.S02E07.1080p','ep']
  ])assert.equal(follow(item(first),[],[item(second)])?.kind,kind);
  assert.equal(episode('Film 2026').kind,'single');
  assert.equal(follow(item('Film'),[],[item('Film 2026')]),null);
});
test('queue, explicit override and stop',()=>{
  const third=item('X');
  assert.equal(follow(a,[a,third],[]),null);
  assert.equal(follow(b,[a,b,third],[a,b,third]),null);
  const plain=item('Film');
  assert.equal(follow(plain,[plain,third],[]).item,third);
  assert.equal(follow(a,[a,b],[item(b.name,'second-copy')]),null);
  assert.equal(follow(a,[a,b],[third],'X').item,third);
  assert.equal(follow(a,[a,b],[],'stop'),null);
  assert.equal(follow(a,[a,b],[],'missing'),null);
  assert.equal(follow(a,[a,b],[],a.key),null);
});
const device=()=>{const entries=new Map();return {localStorage:{getItem:k=>entries.get(k)??null,setItem:(k,v)=>entries.set(k,v)}}};
function mock(uid='u'){
  let data={},writes=0;
  return {auth:{getUser:async()=>({data:{user:{id:uid,email_confirmed_at:'x',user_metadata:data}}}),
    updateUser:async patch=>{writes++;Object.assign(data,JSON.parse(JSON.stringify(patch.data)));return {error:null}}},
    read:()=>data,writes:()=>writes};
}
const enabled=()=>true, report=()=>{};
test('signed-in accounts stay isolated, local titles stay off the wire, new devices can resume',async()=>{
  const storage=device(), api=mock(), book=journal('u',enabled,report,storage);
  const file={file:new Blob(['abc']),name:'Private Movie.mp4',size:3};
  file.key=await resumeKey('u',file);
  const stream={drive:true,key:'drive:ABCsecret123',name:'Private stream'};
  const other=journal('v',enabled,report,storage), remote=journal('u',enabled,report,device());
  try {
    await book.refresh(api);await book.register([stream]);
    book.put(file,{status:'seen',time:9,total:18});
    book.put(stream,{status:'seen',time:120,total:420,start:12,end:44,next:book.idOf(file)});
    book.auto=true;
    await book.flush();
    assert.equal(book.recent([])[0].name,'Private Movie');
    assert.equal(book.recent([])[0].reselect,true);
    assert.doesNotMatch(JSON.stringify(api.read()),/Private|Movie|drive|ABCsecret|\.mp4|blob:/i);
    await other.register([stream]);await other.refresh(api);
    assert.deepEqual(other.recent([stream,file]),[]);
    assert.equal(other.auto,false);
    await remote.register([stream]);await remote.refresh(api);
    assert.equal(remote.auto,true);
    assert.equal(remote.get(file).time,9);
    assert.equal(remote.get(stream).end,44);
    assert.equal(remote.recent([stream])[0].name,stream.name);
    assert.equal(remote.recent([]).length,0);
    remote.put(stream,{status:'done',time:0});await remote.flush();await book.refresh(api);
    assert.equal(book.get(stream).status,'done');
    assert.equal(book.recent([stream]).length,1);
    book.put(file,{status:'clear',time:0});assert.deepEqual(book.recent([]),[]);
  }finally{book.close();remote.close();other.close()}
});
test('stale session or offline writes never become another account history',async()=>{
  const api=mock(), bad=mock('other'),storage=device(), messages=[];
  let active=true;
  const book=journal('u',()=>active,x=>messages.push(x),storage);
  const film=item('local','a'.repeat(24));
  try {
    await book.refresh(bad);book.put(film,{status:'seen',time:5,total:15});await book.flush();
    assert.equal(bad.writes(),0);assert.ok(messages.includes('offline'));
    await book.refresh(api);
    const waiting=book.flush();active=false;await waiting;
    assert.equal(api.writes(),0);
  }finally{book.close()}
  const retry=journal('u',enabled,report,storage);
  try{await retry.refresh(api);await retry.flush();assert.equal(api.writes(),1);assert.equal(retry.get(film).time,5)}
  finally{retry.close()}
});
test('invalid data filtered, tombstones win, sync fits alongside other apps',()=>{
  const id='0'.repeat(24), old=[id,10,20,345,'seen'],gone=[id,0,0,346,'clear'];
  const rows=mergeRows([old,gone,[id,900,5,352,'seen'],[id,1,2,353,'x'],['invalid'],null]);
  assert.equal(rows.length,1);assert.equal(rows[0][4],'clear');
  const many=Array.from({length:100},(_,i)=>[i.toString(16).padStart(24,'0'),10,22,345+i,'seen',0,-1,'']);
  assert.equal(fitHistory({},many,[false,0]).rows.length,16);
  assert.equal(fitHistory({films:'x'.repeat(1800)},many,[false,0]),null);
  assert.ok(fitHistory({films:'y'.repeat(1500)},many,[false,0]).rows.length<16);
});
