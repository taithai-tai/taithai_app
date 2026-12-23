# หน้ากากเมล

`name.อะไรก็ได้@taithai.app` ส่งต่อไป Gmail ที่ผูกกับ `name` หน้าเว็บอยู่ที่ `/mailmask/`

สถานะ: ผ่านการทดสอบในเครื่องเท่านั้น ยังไม่เคยใช้กับ Hostinger, Supabase หรือ Gmail จริง

## ทำงานอย่างไร

1. Catch-all ของ Hostinger ส่งเมลที่ไม่ตรงกับกล่องใดไปที่กล่องกลาง
2. Webhook ของกล่องกลางเรียก `/api/mailmask/?action=deliver`
3. เซิร์ฟเวอร์อ่านเมลที่ยังไม่อ่าน หา `name` ถามปลายทางจาก Supabase แล้วส่งผ่าน SMTP ของกล่องกลาง
4. เมลที่ส่งแล้วย้ายไปถังขยะ เมลที่ไม่ใช่หน้ากากอยู่ใน Inbox และถูกทำเครื่องหมายว่าอ่านแล้ว

ผู้ส่งที่แสดงคือกล่องกลาง ส่วน `Reply-To` คือผู้ส่งเดิม SPF, DKIM และ DMARC จึงตรวจกับ `taithai.app`

## เปิดใช้ครั้งแรก

ทำตามลำดับ ค่าลับให้เจ้าของใส่เองใน Vercel ห้ามใส่ใน repo

1. **Hostinger:** สร้างกล่อง `mask-relay@taithai.app` แยกจากกล่องที่ใช้อยู่ ตรวจว่าไม่มี catch-all เดิม
2. **Hostinger:** ที่ Agentic Mail → API access สร้าง token ที่เข้าถึงเฉพาะกล่องกลาง
3. **Supabase:** รัน `scripts/supabase/015-mailmask.sql` แล้วรัน `check-mailmask.sql` ซึ่งย้อนข้อมูลทดสอบกลับเอง
4. สร้างกุญแจด้วย `openssl rand -hex 32` เก็บค่าไว้ใส่ Vercel แล้วบันทึกเฉพาะแฮชใน Supabase:
   `update taithai_private.mailmask_settings set relay_key_hash='<ผลจาก printf %s "กุญแจ" | shasum -a 256>';`
5. **Vercel:** ใส่ตัวแปรใน Production

   | ตัวแปร | ค่า |
   |---|---|
   | `MAILMASK_RELAY_ADDRESS` | `mask-relay@taithai.app` |
   | `MAILMASK_RELAY_PASSWORD` | รหัสผ่านกล่องกลาง |
   | `MAILMASK_API_TOKEN` | token จากข้อ 2 |
   | `MAILMASK_RELAY_KEY` | กุญแจจากข้อ 4 |
   | `MAILMASK_WEBHOOK_SECRET` | ใส่หลังข้อ 7 แล้ว deploy อีกครั้ง ระหว่างนี้ใส่ค่าสุ่มไว้ก่อน |

6. Deploy เว็บ
7. **Hostinger:** สร้าง webhook ของกล่องกลางไปที่ `https://taithai.app/api/mailmask/?action=deliver` (ต้องมี `/` ก่อน `?`) แล้วใส่ secret ที่ได้ใน Vercel
8. **Hostinger:** สร้าง catch-all ไปที่กล่องกลาง

## ทดสอบกับเมลจริงก่อนเปิดให้คนอื่น

- [ ] ส่งถึง `name.test@taithai.app` แบบ To, Cc และ Bcc ถ้า Bcc ไม่มา แปลว่า Hostinger ไม่ได้ระบุผู้รับเดิมในหัวเมล
- [ ] ใน Gmail เปิด Show original แล้ว SPF, DKIM และ DMARC ขึ้น PASS
- [ ] ไฟล์แนบ ภาษาไทย และการตอบกลับถูกต้อง
- [ ] เมลปกติไม่ขึ้นคำเตือน “ยืนยันผู้ส่งไม่ได้”
- [ ] เมลเข้า `official@taithai.app` และรหัสเข้าสู่ระบบยังปกติ
- [ ] ปิดหน้ากากแล้วเมลไม่ถูกส่งต่อ

## เปิดให้ทุกบัญชี

1. ปรับ `total_daily` ใน `mailmask_settings` ให้ต่ำกว่าขีดจำกัดส่งต่อวันของกล่องกลาง ค่าเริ่มต้นคือ 80 และ `mask_daily` คือ 50
2. ตั้ง `is_open=true`
3. ใน `assets/site-app-catalog.js` เปลี่ยน `mailmask` เป็น `fixedVisibility: 'public'` และเอา `locked` ออก แล้วเอา `Disallow` กับ `noindex` ออก
4. เพิ่มเรื่องการส่งต่อเมลในหน้านโยบายความเป็นส่วนตัว

ปิดฉุกเฉิน: หยุด webhook ใน Hostinger เมลจะค้างแบบยังไม่อ่าน และส่งต่อเมื่อเปิด webhook แล้วมีเมลใหม่เข้ามา

## ข้อจำกัด

- รองรับปลายทาง Gmail เท่านั้น เพื่อไม่ให้เกิดลูปการส่งต่อ
- เมื่อตอบกลับ ผู้รับจะเห็น Gmail จริง
- ลบแล้วชื่อยังสงวนไว้ให้เจ้าของเดิม บัญชีหนึ่งจองได้รวมไม่เกิน 3 ชื่อ และใช้ได้ทีละชื่อ
- เมลที่ส่งไม่สำเร็จจะลองใหม่เมื่อมีเมลฉบับถัดไปเข้ามา ไม่มีตัวตั้งเวลาแยก
