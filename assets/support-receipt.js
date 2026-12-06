import { callBackend } from './taithai-backend.js';
const get = id => document.getElementById(id);
const th = window.TaithaiPreferences?.get().language !== 'en';
const say = (thai, english) => th ? thai : english;
document.documentElement.lang = th ? 'th' : 'en';
get('title').textContent = document.title = say('ติดตามเรื่องของคุณ', 'Track your report');
get('support').textContent = say('ฝ่ายช่วยเหลือ', 'Support');
get('retry').textContent = say('ตรวจอีกครั้ง', 'Check again');
const statuses = {
  open:say('รับเรื่องแล้ว','Received'), in_progress:say('กำลังตรวจสอบ','In progress'),
  resolved:say('แก้ไขแล้ว','Resolved'), closed:say('ปิดเรื่องแล้ว','Closed')
};
let epoch = 0;
async function refresh() {
  const current = ++epoch;
  const key = location.hash.slice(1);
  get('reply').textContent = ''; get('updated').textContent = '';
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(key)) {
    get('receiptStatus').textContent = say('เปิดลิงก์ติดตามส่วนตัวที่ได้หลังส่งเรื่อง','Open the private tracking link from your receipt.');
    get('retry').disabled = true;
    return;
  }
  get('retry').disabled = true;
  get('receiptStatus').textContent = say('กำลังตรวจสถานะ…','Checking status…');
  try {
    const data = await callBackend('taithai_guest_receipt',{receipt_key:key});
    if (current !== epoch) return;
    get('receiptStatus').textContent = statuses[data?.status] || say('ไม่พบใบรับเรื่องสำหรับลิงก์นี้','No receipt found for this link.');
    if (!data) return;
    get('reply').textContent = data.reply || '';
    get('updated').textContent = say('อัปเดตล่าสุด ','Last updated ') + new Date(data.updatedAt).toLocaleString(th ? 'th-TH' : 'en-GB');
  } catch {
    if (current === epoch) get('receiptStatus').textContent = say('ตรวจสถานะไม่ได้ กรุณาลองอีกครั้ง','Could not check the status. Try again.');
  } finally { if (current === epoch) get('retry').disabled = false; }
}
get('retry').addEventListener('click',refresh);
window.addEventListener('hashchange',refresh);
refresh();
