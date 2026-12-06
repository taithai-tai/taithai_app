import { callBackend } from '../assets/taithai-backend.js';

const routes = new Map([
  ['GET /api/live','live'], ['POST /api/live/start','start'], ['POST /api/live/stop','stop'],
  ['GET /api/live/team','team'], ['PATCH /api/live/team','saveTeam'],
  ['GET /api/live/settings','payroll'], ['PATCH /api/live/settings','savePayroll']
]);
const errors = {
  MEEMON_CHANGED: [409,'มีการแก้ไขจากอีกเครื่องแล้ว กรุณาโหลดข้อมูลล่าสุด'],
  MEEMON_ACTIVE: [409,'มีไลฟ์ที่กำลังจับเวลาอยู่แล้ว'],
  INVALID_MEEMON: [400,'กรุณาตรวจเวลา ผู้ร่วมไลฟ์ และข้อมูลที่กรอกอีกครั้ง'],
  MEEMON_NOT_FOUND: [404,'ไม่พบรายการไลฟ์นี้'],
  OWNER_REQUIRED: [403,'เฉพาะผู้ดูแลที่ยืนยันบัญชีแล้ว']
};
export async function meemonRequest(user, path, { method = 'GET', body } = {}) {
  const url = new URL(path,'https://taithai.app');
  const sessionId = method === 'PATCH' && url.pathname.match(/^\/api\/live\/([a-f0-9-]{36})$/i)?.[1];
  const action = sessionId ? 'edit' : routes.get(method + ' ' + url.pathname);
  if (!action) return Response.json({message:'ไม่พบคำสั่งนี้'},{status:404});
  try {
    const payload = body ? JSON.parse(body) : {};
    if (sessionId) payload.id = sessionId;
    if (action === 'payroll') payload.month = url.searchParams.get('month');
    const result = await callBackend('taithai_meemon',{action,payload},await user.getIdToken());
    return Response.json(result,{status:action === 'start' ? 201 : 200});
  } catch (error) {
    const [status,message] = errors[error.code] || [503,'ยังยืนยันผลจากฐานข้อมูลไม่ได้ กรุณาโหลดข้อมูลล่าสุด'];
    return Response.json({message},{status});
  }
}
