const ownerEmail = 'taithai5002@gmail.com';
const people = ['nay', 'taithai', 'phone'];
const memberNames = { nay: 'เน', taithai: 'ไทยไทย', phone: 'โฟน' };
const roles = ['nay', 'phone'];
const emptyMembers = { nay: null, phone: null };
const monthPattern = /^\d{4}-(0[1-9]|1[0-2])$/;
const idPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const staleMessage = 'รายการนี้มีการเปลี่ยนแปลงแล้ว กรุณาเปิดข้อมูลล่าสุดและลองอีกครั้ง';
const activeMessage = 'มีไลฟ์ที่กำลังจับเวลาอยู่แล้ว กรุณาหยุดไลฟ์นั้นก่อน';
const running = (session) => Boolean(session && session.endedAt === null && !session.voided);
const millis = (value) => value == null ? null : Math.trunc(value.toMillis());
const snapshotData = (snapshot) => snapshot.exists() ? snapshot.data() : null;

class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function response(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'private, no-store' },
  });
}

function choosePeople(list) {
  if (!Array.isArray(list) || !list.length || new Set(list).size !== list.length ||
      list.some((value) => !people.includes(value))) {
    throw new RequestError(400, 'เลือกคนไลฟ์อย่างน้อยหนึ่งคนจากทีมมีมนต์');
  }
  return people.filter((person) => list.includes(person));
}

function getReason(value) {
  const reason = typeof value === 'string' ? value.trim() : '';
  if (!reason || reason.length > 500) throw new RequestError(400, 'ระบุเหตุผลภายใน 500 ตัวอักษร');
  return reason;
}

function checkRevision(value, minimum = 0) {
  if (!Number.isSafeInteger(value) || value < minimum) throw new RequestError(400, 'ข้อมูลอ้างอิงไม่ถูกต้อง');
  return value;
}

function getMonth(value) {
  if (typeof value !== 'string' || !monthPattern.test(value)) throw new RequestError(400, 'กรุณาเลือกเดือนที่ต้องการ');
  return value;
}

function moneyInt(value, max, name) {
  const integer = Math.round(value * 100);
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > max ||
      Math.abs(value - integer / 100) > 1e-10) {
    throw new RequestError(400, 'กรอก' + name + 'ระหว่าง 0–' + max.toLocaleString('th-TH') + ' ทศนิยมไม่เกิน 2 ตำแหน่ง');
  }
  return integer;
}

function getEmail(value) {
  if (value == null || value === '') return null;
  const email = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (email.length > 254 || !emailPattern.test(email) || email === ownerEmail) {
    throw new RequestError(400, 'กรอกอีเมล Google ของสมาชิกให้ถูกต้อง');
  }
  return email;
}

function payrollView(value) {
  if (!value) return null;
  return { base: value.baseSatang / 100, work: value.workBasis / 100, spirit: value.spiritBasis / 100, revision: value.revision };
}

function sessionView(id, value) {
  if (!value) return null;
  return {
    id,
    startedAt: millis(value.startedAt),
    endedAt: millis(value.endedAt),
    participants: value.participants,
    revision: value.revision,
    voided: value.voided,
  };
}

function attendanceEventView(id, value) {
  return {
    id, sessionId: value.sessionId, type: value.type, actor: memberNames[value.memberId], reason: value.reason,
    at: millis(value.at),
    before: sessionView(value.sessionId, value.before), after: sessionView(value.sessionId, value.after),
  };
}

function teamMembers(value) {
  return { ...emptyMembers, ...value?.members };
}

function settingsEventView(id, value) {
  const view = value.type === 'team' ? teamMembers : payrollView;
  return {
    id, type: value.type, actor: memberNames.taithai, memberId: value.memberId, reason: value.reason,
    at: millis(value.at), before: view(value.before), after: view(value.after),
  };
}

const newest = (a, b) => b.at - a.at || a.id.localeCompare(b.id);

export function createMeemonRequest({ db, sdk, getUser }) {
  const { collection, doc, getDocFromServer, getDocsFromServer, limit, orderBy, documentId,
    query, runTransaction, serverTimestamp, startAfter, Timestamp, where } = sdk;
  const ref = (name, id) => doc(db, name, id);
  const clockRef = ref('meemonClock', 'current');
  const teamRef = ref('meemonTeam', 'config');
  let cache = null;
  let identity = null;

  async function getIdentity() {
    const user = await getUser();
    if (!user) throw new RequestError(401, 'เข้าสู่ระบบด้วย Google เพื่อใช้งานมีมนต์');
    if (!user.emailVerified) throw new RequestError(403, 'ต้องใช้บัญชี Google ที่ยืนยันอีเมลแล้ว');
    if (identity?.uid === user.uid) return identity;
    cache = null;

    const token = await user.getIdTokenResult();
    if (token.signInProvider !== 'google.com') throw new RequestError(403, 'เข้าสู่ระบบด้วยบัญชี Google เพื่อใช้งานมีมนต์');
    const isOwner = user.email === ownerEmail;
    if (isOwner) {
      identity = { uid: user.uid, isOwner: true, memberId: 'taithai' };
      return identity;
    }

    const result = await Promise.allSettled(roles.map((role) => getDocFromServer(ref('meemonMembership', role))));
    const index = result.findIndex((item) => item.status === 'fulfilled');
    if (index === -1) {
      const problem = result.find((item) => item.reason?.code !== 'permission-denied');
      if (problem) throw problem.reason;
      throw new RequestError(403, 'บัญชีนี้ยังไม่มีสิทธิ์เข้าใช้งานทีมมีมนต์');
    }
    identity = { uid: user.uid, isOwner: false, memberId: roles[index] };
    return identity;
  }

  function requireOwner(user) {
    if (!user.isOwner) throw new RequestError(403, 'เฉพาะบัญชีผู้ดูแลที่มีสิทธิ์ใช้งานส่วนนี้');
  }

  async function allDocuments(name, constraints = []) {
    const rows = [];
    let last = null;
    for (;;) {
      const cursor = last ? [startAfter(last)] : [];
      const page = await getDocsFromServer(query(collection(db, name), ...constraints,
        orderBy(documentId()), ...cursor, limit(250)));
      rows.push(...page.docs);
      if (page.size < 250) return rows;
      last = page.docs.at(-1);
    }
  }

  async function getAttendance(user) {
    requireOwner(user);
    const clock = snapshotData(await getDocFromServer(clockRef));
    const revision = clock?.revision ?? 0;
    if (!cache || cache.revision !== revision) {
      const [sessions, events] = await Promise.all([
        allDocuments('meemonSessions'), allDocuments('meemonAttendanceAudit'),
      ]);
      cache = {
        revision,
        sessions: sessions.map((item) => sessionView(item.id, item.data()))
          .sort((a, b) => b.startedAt - a.startedAt || a.id.localeCompare(b.id)),
        events: events.map((item) => attendanceEventView(item.id, item.data())).sort(newest),
      };
    }

    return {
      serverNow: Date.now(), actor: memberNames[user.memberId], memberId: user.memberId, isOwner: user.isOwner,
      sessions: cache.sessions, events: cache.events,
    };
  }

  async function transact(write, conflict) {
    try {
      return await runTransaction(db, write);
    } catch (error) {
      if (error?.code !== 'permission-denied') throw error;
      // Rules can reject a stale precondition before Firestore retries.
      let message;
      try { message = await conflict(); } catch { throw error; }
      if (message) throw new RequestError(409, message);
      throw error;
    }
  }

  async function saveAttendance(user, action, id, body) {
    requireOwner(user);
    const sessionId = action === 'start' ? crypto.randomUUID() : id;
    const eventId = crypto.randomUUID();
    if (!idPattern.test(sessionId) || (!body || typeof body !== 'object' || Array.isArray(body))) {
      throw new RequestError(400, 'ข้อมูลอ้างอิงรายการไลฟ์ไม่ถูกต้อง');
    }
    const sessionRef = ref('meemonSessions', sessionId);
    const eventRef = ref('meemonAttendanceAudit', eventId);

    await transact(async (transaction) => {
      const clock = snapshotData(await transaction.get(clockRef));
      const before = action === 'start' ? null : snapshotData(await transaction.get(sessionRef));
      const previousActive = clock?.activeId ?? null;
      let after;
      let type = action;
      let reason = null;
      const at = serverTimestamp();

      if (action === 'start') {
        if (previousActive) throw new RequestError(409, activeMessage);
        after = { startedAt: at, endedAt: null, participants: choosePeople(body.participants), revision: 1, voided: false, eventId };
      } else {
        if (!before) throw new RequestError(404, 'ไม่พบรายการไลฟ์นี้');
        if (checkRevision(body.revision, 1) !== before.revision) throw new RequestError(409, staleMessage);
        after = { ...before, revision: before.revision + 1, eventId };
        if (action === 'stop') {
          if (!running(before) || previousActive !== sessionId) throw new RequestError(409, 'ไลฟ์นี้หยุดจับเวลาไปแล้ว');
          after.endedAt = at;
        } else {
          const { startedAt, endedAt, voided = before.voided } = body;
          if (!Number.isSafeInteger(startedAt) || startedAt < 0 ||
              (endedAt !== null && (!Number.isSafeInteger(endedAt) || endedAt < startedAt)) ||
              typeof voided !== 'boolean') {
            throw new RequestError(400, 'เวลาเริ่มหรือเวลาหยุดไลฟ์ไม่ถูกต้อง');
          }
          const localNow = Date.now();
          if (startedAt > localNow || endedAt > localNow) throw new RequestError(400, 'เวลาไลฟ์ต้องไม่อยู่ในอนาคต');
          after.startedAt = Timestamp.fromMillis(startedAt);
          after.endedAt = endedAt === null ? null : Timestamp.fromMillis(endedAt);
          after.participants = choosePeople(body.participants);
          after.voided = voided;
          reason = getReason(body.reason);
          type = !before.voided && voided ? 'void' : 'edit';
          if (running(after) && previousActive && previousActive !== sessionId) throw new RequestError(409, activeMessage);
        }
      }

      const activeId = running(after) ? sessionId : previousActive === sessionId ? null : previousActive;
      transaction.set(clockRef, { activeId, revision: (clock?.revision ?? 0) + 1, eventId });
      transaction.set(sessionRef, after);
      transaction.set(eventRef, {
        sessionId, type, at, actorUid: user.uid, memberId: user.memberId, reason, before, after,
      });
    }, async () => {
      const clock = snapshotData(await getDocFromServer(clockRef));
      if ((action === 'start' || action === 'edit' && body.endedAt === null && !body.voided) &&
          clock?.activeId && clock.activeId !== sessionId) return activeMessage;
      if (action === 'start') return null;
      const latest = snapshotData(await getDocFromServer(sessionRef));
      return latest && latest.revision !== body.revision ? staleMessage : null;
    });

    cache = null;
    const latest = await getDocFromServer(sessionRef).then(snapshotData).catch(() => null);
    return { session: sessionView(sessionId, latest), serverNow: Date.now() };
  }

  async function getTeam(user) {
    requireOwner(user);
    const [snapshot, audits] = await Promise.all([
      getDocFromServer(teamRef), allDocuments('meemonSettingsAudit', [where('type', '==', 'team')]),
    ]);
    const record = snapshotData(snapshot);
    return { members: teamMembers(record), revision: record?.revision ?? 0,
      audits: audits.map((item) => settingsEventView(item.id, item.data())).sort(newest) };
  }

  async function saveTeam(user, body) {
    requireOwner(user);
    if (!body?.members || !Object.hasOwn(body.members, 'nay') || !Object.hasOwn(body.members, 'phone')) {
      throw new RequestError(400, 'ข้อมูลอ้างอิงบัญชีทีมไม่ถูกต้อง');
    }
    const members = { nay: getEmail(body.members.nay), phone: getEmail(body.members.phone) };
    if (members.nay && members.nay === members.phone) throw new RequestError(400, 'เนและโฟนต้องใช้คนละบัญชี');
    const revision = checkRevision(body.revision);
    const reason = getReason(body.reason);
    const eventId = crypto.randomUUID();

    return transact(async (transaction) => {
      const before = snapshotData(await transaction.get(teamRef));
      if ((before?.revision ?? 0) !== revision) throw new RequestError(409, staleMessage);
      const after = { members, revision: revision + 1, eventId };
      transaction.set(teamRef, after);
      transaction.set(ref('meemonSettingsAudit', eventId), {
        type: 'team', month: null, memberId: null, actorUid: user.uid, at: serverTimestamp(), reason, before, after,
      });
      return { members, revision: after.revision };
    }, async () => ((snapshotData(await getDocFromServer(teamRef))?.revision ?? 0) !== revision ? staleMessage : null));
  }

  async function getPayroll(user, month) {
    const visible = user.isOwner ? people : [user.memberId];
    const [entries, audits] = await Promise.all([
      Promise.all(visible.map(async (person) => {
        const snapshot = await getDocFromServer(ref('meemonPayroll', month + '_' + person));
        return [person, payrollView(snapshotData(snapshot))];
      })),
      user.isOwner ? allDocuments('meemonSettingsAudit', [where('month', '==', month)]) : [],
    ]);
    return { records: Object.fromEntries(entries), audits: audits.map((item) => settingsEventView(item.id, item.data())).sort(newest) };
  }

  async function savePayroll(user, body) {
    requireOwner(user);
    if (!body || !people.includes(body.person)) throw new RequestError(400, 'ข้อมูลอ้างอิงเงินเดือนไม่ถูกต้อง');
    const month = getMonth(body.month);
    const memberId = body.person;
    const revision = checkRevision(body.revision);
    const baseSatang = moneyInt(body.base, 100_000_000, 'ฐานเงินเดือน');
    const workBasis = moneyInt(body.work, 15, 'โบนัสผลงาน');
    const spiritBasis = moneyInt(body.spirit, 15, 'โบนัสจิตพิสัย');
    const reason = getReason(body.reason);
    const eventId = crypto.randomUUID();
    const recordRef = ref('meemonPayroll', month + '_' + memberId);

    return transact(async (transaction) => {
      const before = snapshotData(await transaction.get(recordRef));
      if ((before?.revision ?? 0) !== revision) throw new RequestError(409, staleMessage);
      const after = { month, memberId, baseSatang, workBasis, spiritBasis, revision: revision + 1, eventId };
      transaction.set(recordRef, after);
      transaction.set(ref('meemonSettingsAudit', eventId), {
        type: 'payroll', month, memberId, actorUid: user.uid, at: serverTimestamp(), reason, before, after,
      });
      return { record: payrollView(after) };
    }, async () => ((snapshotData(await getDocFromServer(recordRef))?.revision ?? 0) !== revision ? staleMessage : null));
  }

  return async (path, { method = 'GET', body: rawBody } = {}) => {
    try {
      const url = new URL(path, 'https://taithai.app');
      const route = url.pathname;
      let body;
      try { body = rawBody === undefined ? undefined : JSON.parse(rawBody); }
      catch { throw new RequestError(400, 'อ่านข้อมูลที่ส่งมาไม่ได้'); }
      const user = await getIdentity();
      if (route === '/api/live' && method === 'GET') return response(await getAttendance(user));
      if (route === '/api/live/start' && method === 'POST') return response(await saveAttendance(user, 'start', null, body), 201);
      if (route === '/api/live/stop' && method === 'POST') return response(await saveAttendance(user, 'stop', body?.id, body));
      if (route === '/api/live/team' && method === 'GET') return response(await getTeam(user));
      if (route === '/api/live/team' && method === 'PATCH') return response(await saveTeam(user, body));
      if (route === '/api/live/settings' && method === 'GET') return response(await getPayroll(user, getMonth(url.searchParams.get('month'))));
      if (route === '/api/live/settings' && method === 'PATCH') return response(await savePayroll(user, body));
      if (route.startsWith('/api/live/') && method === 'PATCH' && idPattern.test(route.slice(10))) {
        return response(await saveAttendance(user, 'edit', route.slice(10), body));
      }
      throw new RequestError(404, 'ไม่พบหน้าที่ร้องขอ');
    } catch (error) {
      if (error instanceof RequestError) return response({ message: error.message }, error.status);
      if (error?.code === 'permission-denied') {
        identity = null;
        cache = null;
        return response({ message: 'บัญชีนี้หรือการแก้ไขนี้ยังไม่มีสิทธิ์ดำเนินการ' }, 403);
      }
      if (error?.code === 'aborted') return response({ message: staleMessage }, 409);
      console.error('Meemon storage request failed', error?.code || error?.name);
      return response({ message: 'เชื่อมต่อข้อมูลไม่สำเร็จ กรุณาลองใหม่อีกครั้ง' }, 503);
    }
  };
}
