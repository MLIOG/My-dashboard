// Checks the sender against a fake database and fake messaging. Nothing real is touched.
const assert = require('assert');
const { Timestamp } = require('firebase-admin/firestore');
const { run } = require('./index.js');

function fakeDb(users) { // users: { uid: { reminders: {id: data}, push: {id: data} } }
  const deleted = [], queries = [];
  const ref = (uid, col, id) => ({ id, parent: { id: col, parent: { id: uid } }, delete: async () => { deleted.push(`${uid}/${col}/${id}`); delete users[uid][col][id]; } });
  const docOf = (uid, col, id) => ({ id, ref: ref(uid, col, id), get: k => users[uid][col][id][k] });
  return {
    deleted, queries,
    collectionGroup: name => {
      let max, lim = 1e9;
      const q = { where: (f, op, v) => { assert.strictEqual(f, 'at'); assert.strictEqual(op, '<='); max = v.toMillis(); return q; }, orderBy: () => q, limit: n => { lim = n; return q; },
        get: async () => { queries.push(name); const docs = Object.entries(users).flatMap(([uid, u]) => Object.keys(u[name] || {}).map(id => docOf(uid, name, id))).filter(d => d.get('at').toMillis() <= max).sort((a, b) => a.get('at').toMillis() - b.get('at').toMillis()).slice(0, lim); return { docs, size: docs.length }; } };
      return q;
    },
    collection: () => ({ doc: uid => ({ collection: col => ({ limit: n => ({ get: async () => ({ docs: Object.keys(users[uid]?.[col] || {}).slice(0, n).map(id => docOf(uid, col, id)) }) }) }) }) })
  };
}
function fakeFcm(bad = new Set()) {
  const sent = [];
  return { sent, sendEach: async msgs => ({ responses: msgs.map(m => { if (bad.has(m.token)) return { success: false, error: { code: 'messaging/registration-token-not-registered' } }; sent.push(m); return { success: true }; }) }) };
}
const T = ms => Timestamp.fromMillis(ms), NOW = Date.UTC(2026, 11, 4, 9, 0);

(async () => {
  // 1. Due reminders go to every device of their own user, then are deleted. Future ones wait.
  let users = { alice: { reminders: { r1: { at: T(NOW - 30e3), title: 'Task starting', body: 'A task starts at 09:00.', tag: 't1' }, r2: { at: T(NOW + 60e3), title: 'Later', body: 'x' } }, push: { phone: { token: 'tokA1' }, pc: { token: 'tokA2' } } },
    bob: { reminders: { r3: { at: T(NOW - 1000), title: 'Bob', body: 'b' } }, push: { p: { token: 'tokB' } } } };
  let db = fakeDb(users), fcm = fakeFcm(), r = await run(db, fcm, NOW);
  assert.deepStrictEqual(r, { due: 2, sent: 3, dropped: 0 });
  assert.deepStrictEqual(fcm.sent.map(m => m.token).sort(), ['tokA1', 'tokA2', 'tokB']);
  assert.ok(fcm.sent.every(m => m.webpush.headers.Urgency === 'high' && typeof m.data.title === 'string' && !m.notification), 'data-only messages');
  assert.strictEqual(fcm.sent.find(m => m.token === 'tokB').data.title, 'Bob', 'each user gets only their own');
  assert.deepStrictEqual(Object.keys(users.alice.reminders), ['r2'], 'sent ones deleted, future kept');
  // 2. Running again sends nothing twice.
  r = await run(db, fcm, NOW); assert.deepStrictEqual(r, { due: 0, sent: 0, dropped: 0 }); assert.strictEqual(fcm.sent.length, 3);
  // 3. A reminder hours late, or for a user with no devices, is deleted without sending.
  users = { a: { reminders: { old: { at: T(NOW - 4 * 3600e3), title: 'old', body: '' } }, push: { d: { token: 't' } } }, b: { reminders: { x: { at: T(NOW), title: 'x', body: '' } }, push: {} } };
  db = fakeDb(users); fcm = fakeFcm(); r = await run(db, fcm, NOW);
  assert.deepStrictEqual(r, { due: 2, sent: 0, dropped: 2 }); assert.strictEqual(fcm.sent.length, 0); assert.strictEqual(db.deleted.length, 2);
  // 4. A device whose browser dropped notifications is forgotten; the others still get it.
  users = { a: { reminders: { x: { at: T(NOW), title: 'x', body: '' } }, push: { gone: { token: 'dead' }, ok: { token: 'live' } } } };
  db = fakeDb(users); fcm = fakeFcm(new Set(['dead'])); r = await run(db, fcm, NOW);
  assert.strictEqual(r.sent, 1); assert.ok(db.deleted.includes('a/push/gone')); assert.ok(!db.deleted.includes('a/push/ok'));
  // 5. Limits: never more than 40 reminders a minute, never more than 8 devices a user, long text cut.
  users = { a: { reminders: {}, push: {} } };
  for (let i = 0; i < 100; i++) users.a.reminders['r' + i] = { at: T(NOW - i * 1000), title: 'T'.repeat(500), body: 'B'.repeat(5000) };
  for (let i = 0; i < 20; i++) users.a.push['d' + i] = { token: 'tok' + i };
  db = fakeDb(users); fcm = fakeFcm(); r = await run(db, fcm, NOW);
  assert.strictEqual(r.due, 40); assert.strictEqual(fcm.sent.length, 40 * 8); assert.strictEqual(Object.keys(users.a.reminders).length, 60);
  assert.ok(fcm.sent.every(m => m.data.title.length === 100 && m.data.body.length === 300));
  // 6. Missing or odd fields never crash it.
  users = { a: { reminders: { x: { at: T(NOW), title: 42 } }, push: { d: { token: 'tok' }, bad: { token: null } } } };
  db = fakeDb(users); fcm = fakeFcm(); r = await run(db, fcm, NOW);
  assert.strictEqual(r.sent, 1); assert.strictEqual(fcm.sent[0].data.title, 'Dashboard'); assert.strictEqual(fcm.sent[0].data.body, '');
  console.log('All reminder sender tests passed.');
})().catch(e => { console.error(e); process.exit(1); });
