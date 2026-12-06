// Public, read-only checks. No mail, uploads or user accounts are created.
import assert from 'node:assert/strict';
import {backendOrigin,publishableKey} from '../assets/taithai-backend.js';

const origin=process.env.TAITHAI_CHECK_ORIGIN || 'https://taithai.app';
const read=async(url,options={})=>{
  const res=await fetch(new URL(url,origin),{...options,signal:AbortSignal.timeout(20000)});
  assert.ok(res.ok,new URL(res.url).pathname+' returned '+res.status);return res;
};
const checks={
  async profile(){
    for(const host of [origin,'https://taith.app']) {
      const html=await (await read(new URL('/linktree/t.taithai/',host))).text();
      assert.match(html,/class="profile-name"/);assert.match(html,/rel="ugc noopener noreferrer"/);assert.match(html,/rel="canonical"/);
    }
  },
  async movie(){
    const html=await (await read('/Movie-Memory/game/')).text();
    assert.match(html,/id="startGameBtn"/);
    await Promise.all(['/movie-memory-assets/game.css','/movie-memory-assets/game.js','/movie-memory-assets/app-icons/icon-192.png'].map(path=>read(path,{method:'HEAD'})));
  },
  async transcript(){
    await Promise.all(['/assets/pdfjs/pdf.min.mjs','/assets/pdfjs/pdf.worker.min.mjs'].map(path=>read(path,{method:'HEAD'})));
  },
  async account(){
    const channels=await (await read(backendOrigin+'/rest/v1/rpc/taithai_auth_channels',{method:'POST',headers:{apikey:publishableKey,'Content-Type':'application/json'},body:'{}'})).json();
    assert.ok(channels.email,'Email code requests disabled');
  },
  async drive(){
    const data=await (await read('https://taithai-public-drive.taithai5002.workers.dev/health')).json();
    assert.ok(data.ready);
  }
};
let failures=0;
for(const [key,fn] of Object.entries(checks)) {
  try { await fn();console.log('PASS '+key); }
  catch(error){failures++;console.error('FAIL '+key+' '+error.message);}
}
process.exitCode=failures?1:0;
