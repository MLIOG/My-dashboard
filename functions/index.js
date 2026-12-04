// Sends the reminders the dashboard planned. Runs once a minute inside Firebase.
// It never sees tasks or notes: the dashboard only leaves a small reminder (when, and the text to show),
// and this sends it to the devices where notifications were turned on, then deletes it.
//
// Hard limits keep the cost near zero even if something goes wrong:
// one copy at a time, a short time limit, and at most PER_RUN reminders and PER_USER devices per minute.
const { onSchedule } = require('firebase-functions/v2/scheduler');
const { initializeApp } = require('firebase-admin/app');
const { getFirestore, Timestamp } = require('firebase-admin/firestore');
const { getMessaging } = require('firebase-admin/messaging');

const PER_RUN = 40, PER_USER = 8, TOO_OLD = 3 * 3600e3;
const GONE = new Set(['messaging/registration-token-not-registered', 'messaging/invalid-registration-token', 'messaging/invalid-argument']);
const clip = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');

async function run(db, fcm, now = Date.now()) {
  const due = await db.collectionGroup('reminders').where('at', '<=', Timestamp.fromMillis(now)).orderBy('at').limit(PER_RUN).get();
  const byUser = new Map();
  for (const d of due.docs) { const uid = d.ref.parent.parent?.id; if (uid) (byUser.get(uid) || byUser.set(uid, []).get(uid)).push(d); }
  let sent = 0, dropped = 0;
  for (const [uid, list] of byUser) {
    const devices = (await db.collection('users').doc(uid).collection('push').limit(PER_USER).get()).docs.filter(d => typeof d.get('token') === 'string');
    for (const r of list) {
      const at = r.get('at')?.toMillis?.() || 0;
      if (devices.length && now - at < TOO_OLD) { // a reminder that is hours late is dropped, never sent
        const data = { title: clip(r.get('title'), 100) || 'Dashboard', body: clip(r.get('body'), 300), tag: clip(r.get('tag'), 100) || r.id };
        const res = await fcm.sendEach(devices.map(d => ({ token: d.get('token'), data, webpush: { headers: { Urgency: 'high', TTL: '1800' } } })));
        res.responses.forEach((x, i) => { if (x.success) sent++; else if (GONE.has(x.error?.code)) devices[i].ref.delete().catch(() => {}); });
      } else dropped++;
      await r.ref.delete();
    }
  }
  return { due: due.size, sent, dropped };
}

exports.sendReminders = onSchedule({ schedule: 'every 1 minutes', region: 'europe-west1', timeZone: 'Etc/UTC', memory: '256MiB', cpu: 'gcf_gen1', timeoutSeconds: 50, maxInstances: 1, concurrency: 1, retryCount: 0 }, async () => {
  if (!exports.app) exports.app = initializeApp();
  const r = await run(getFirestore(), getMessaging());
  if (r.due) console.log(`reminders: ${r.due} due, ${r.sent} sent, ${r.dropped} dropped`);
});
exports.run = run; // for the tests
