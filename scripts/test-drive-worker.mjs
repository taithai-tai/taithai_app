import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../cloudflare-worker/src/index.js';
test('uploader owns deletion and listing continues after the first page', async()=>{
  const objects=new Map();
  const env={FILES:{
    async list({cursor}){return cursor ? {objects:[...objects.values()],truncated:false} : {objects:[],truncated:true,cursor:'page2'};},
    async createMultipartUpload(key,options){objects.set(key,{key,...options,uploaded:new Date(),size:9});return {uploadId:'fixture'};},
    async head(key){return objects.get(key);},async delete(key){objects.delete(key);}
  }};
  const call=(path,method='GET',value)=>worker.fetch(new Request('https://example.test'+path,{method,body:value&&JSON.stringify(value)}),env);
  const {key,deleteToken}=await (await call('/files/init','POST',{name:'fixture.txt',size:9})).json();
  assert.equal((await (await call('/files')).json()).cursor,'page2');
  const page=await (await call('/files?cursor=page2')).json();
  assert.equal(page.files[0].name,'fixture.txt');assert.ok(!JSON.stringify(page).includes(deleteToken));
  assert.equal((await call('/files/'+key,'DELETE',{})).status,403);assert.equal(objects.size,1);
  assert.equal((await call('/files/'+key,'DELETE',{deleteToken})).status,200);assert.equal(objects.size,0);
});
