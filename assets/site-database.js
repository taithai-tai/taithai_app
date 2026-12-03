import { callBackend } from './taithai-backend.js';
import { auth } from './taithai-auth.js';

async function request(name, params) {
  await auth.authStateReady();
  const user = auth.currentUser;
  const token = user ? await user.getIdToken() : null;
  const result = await callBackend(name,params,token);
  if (auth.currentUser?.uid !== user?.uid) throw Error('ACCOUNT_CHANGED');
  return result;
}
const snap = (id,data) => ({id,data:()=>data,exists:()=>data!==null && data!==undefined});
const ref = (_db,collection,id) => ({collection,id});
const constraint = type => (...value) => ({type,value});
async function read(location) {
  if (location.collection === 'sitePrivateConfig') return snap(location.id,await request('taithai_private_drive',{}));
  if (location.collection === 'siteConfig') return snap(location.id,await request('taithai_app_visibility',{}));
  if (location.collection === 'siteReports') {
    const rows = await request('taithai_reports',{report_id:location.id,mine:false,page_size:1})
      .catch(()=>request('taithai_reports',{report_id:location.id,mine:true,page_size:1}));
    return snap(location.id,rows[0]);
  }
  throw Error('INVALID_COLLECTION');
}
export const siteDatabase = {
  doc:ref, collection:(_db,collection)=>({collection}), getDoc:read,getDocFromServer:read,
  serverTimestamp:()=>null, Timestamp:{fromDate:d=>d.toISOString()},
  where:constraint('where'),orderBy:constraint('order'),limit:constraint('limit'),startAfter:constraint('cursor'),
  query:(location,...constraints)=>({...location,constraints}),
  async getDocs({collection,constraints}) {
    const v=k=>constraints.find(c=>c.type===k)?.value[0];
    const filters=constraints.filter(c=>c.type==='where').map(c=>c.value);
    const cursor=v('cursor'), params={page_size:v('limit'),cursor_time:cursor?.data().createdAt||null,cursor_id:cursor?.id||''};
    const rows=collection==='siteReports'
      ? await request('taithai_reports',{...params,mine:filters.some(f=>f[0]==='ownerUid'),status_filter:filters.find(f=>f[0]==='status')?.[2]||null})
      : await request('taithai_events',{...params,start_time:filters.find(f=>f[1]==='>=')?.[2]||null,end_time:filters.find(f=>f[1]==='<=')?.[2]||null});
    return {docs:rows.map(data=>snap(data.id,data))};
  },
  async setDoc(location,data) {
    if (location.collection !== 'siteReports') throw Error('INVALID_COLLECTION');
    const {app,type,subject,description,steps,expected,contact}=data;
    return request('taithai_submit_report',{report_id:location.id,report:{app,type,subject,description,steps,expected,contact}});
  },
  writeBatch() {
    const events=[];
    return {
      set(location,data) {
        if(location.collection!=='siteEvents') throw Error('INVALID_COLLECTION');
        const {actorUid,actorEmail,actorName,createdAt,...event}=data;
        events.push(event);
      },
      commit:()=>request('taithai_track_events',{events})
    };
  },
  async runTransaction(_db,handler) {
    let action;
    const result=await handler({
      get:read,
      set(location,data) {
        if(location.collection==='siteConfig') action=()=>request('taithai_set_visibility',{modes:data.apps,expected_revision:data.revision-1});
        else if(location.collection!=='siteAdminAudit') throw Error('INVALID_COLLECTION');
        // The database creates the audit in the same transaction as a report update.
      },
      update(location,data) {
        if(location.collection!=='siteReports')throw Error('INVALID_COLLECTION');
        action=()=>request('taithai_update_report',{report_id:location.id,changes:{status:data.status,publicReply:data.publicReply}});
      }
    });
    if(action) await action();
    return result;
  }
};
