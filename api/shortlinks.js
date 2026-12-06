import { backendOrigin, publishableKey } from '../assets/taithai-backend.js';
const nativeCode = /^t-[0-9a-f]{14}$/;
const CODE = /^g-([A-Za-z0-9_]{5,30})$/;
const LEGACY_CODE = /^[A-Za-z0-9]{4,32}$/;

export function validDestination(value) {
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password;
  } catch { return false; }
}

export function createHandler(fetchImpl = fetch) {
  return async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const json = (status, data) => {
      res.statusCode = status;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify(data));
    };
    const redirect = destination => {
      res.statusCode = 302;
      res.setHeader('Location', destination);
      res.end();
    };
    async function rpc(method, payload, authorization) {
      const headers = {apikey:publishableKey, 'Content-Type':'application/json'};
      if (typeof authorization === 'string' && authorization.startsWith('Bearer ')) headers.Authorization = authorization;
      const response = await fetchImpl(backendOrigin + '/rest/v1/rpc/' + method, {
        method:'POST', headers, body:JSON.stringify(payload), cache:'no-store', signal:AbortSignal.timeout(10000)
      });
      const data = await response.json();
      if (!response.ok) throw Object.assign(Error('DATABASE_UNAVAILABLE'), {limited:data.message === 'SHORTLINK_LIMIT'});
      return data;
    }
    const code = req.query?.code ?? new URL(req.url, 'https://taithai.app').searchParams.get('code');
    if (req.method === 'GET' || req.method === 'HEAD') {
      if (typeof code !== 'string') return json(400, { error: 'ไม่พบรหัสลิงก์' });
      if (nativeCode.test(code)) {
        try {
          const destination = await rpc('taithai_shortlink_resolve',{short_code:code});
          if (destination === '') return json(410,{error:'เจ้าของปิดลิงก์นี้แล้ว'});
          if (!destination || !validDestination(destination)) return json(404,{error:'ไม่พบลิงก์นี้'});
          return redirect(destination);
        } catch { return json(503,{error:'ยังอ่านปลายทางไม่ได้ กรุณาลองอีกครั้ง'}); }
      }
      const match = code.match(CODE);
      if (match) return redirect(`https://is.gd/${match[1]}`);
      if (LEGACY_CODE.test(code)) return redirect(`/S/?c=${encodeURIComponent(code)}`);
      return json(404, { error: 'รหัสลิงก์ไม่ถูกต้อง' });
    }
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'GET, HEAD, POST');
      return json(405, { error: 'ไม่รองรับคำขอนี้' });
    }
    try {
      let body = req.body;
      if (body === undefined) {
        const chunks = [];
        let length = 0;
        for await (const chunk of req) {
          length += Buffer.byteLength(chunk);
          if (length > 16384) return json(413, { error: 'ลิงก์ยาวเกินไป' });
          chunks.push(Buffer.from(chunk));
        }
        body = Buffer.concat(chunks).toString('utf8');
      }
      if (typeof body === 'string') {
        try { body = JSON.parse(body); }
        catch { return json(400, { error: 'ข้อมูลไม่ถูกต้อง' }); }
      }
      const url = typeof body?.url === 'string' ? body.url.trim() : '';
      if (!url || url.length > 4096 || !validDestination(url)) {
        return json(400, { error: 'กรุณาใส่ลิงก์ http หรือ https ที่ถูกต้อง ความยาวไม่เกิน 4,096 ตัวอักษร' });
      }
      const requestId = body.requestId || crypto.randomUUID();
      if (typeof requestId !== 'string' || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(requestId)) return json(400,{error:'ข้อมูลคำขอไม่ถูกต้อง'});
      const token = await rpc('taithai_shortlink_create', {destination_url:new URL(url).href,request_id:requestId},req.headers?.authorization);
      if (!nativeCode.test(token)) return json(502,{error:'บริการลิงก์ย่อตอบกลับไม่ถูกต้อง'});
      return json(201,{code:token,shortUrl:'https://taith.app/S/'+token+'/'});
    } catch (error) {
      if (error.limited) { res.setHeader('Retry-After','60'); return json(429,{error:'สร้างลิงก์ถี่เกินไป กรุณารอ 1 นาทีแล้วลองใหม่'}); }
      return json(503, { error: 'เชื่อมต่อบริการลิงก์ย่อไม่ได้ กรุณาลองใหม่' });
    }
  };
}

export default createHandler();
