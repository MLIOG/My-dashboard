// "Stay signed in": keeps this device's unlocked key in the browser for up to 30 days.
// The browser holds the key so that it can be used here but not read out or copied.
const DAYS = 30;
let db;
function open() {
  return db ??= new Promise((resolve, reject) => {
    const r = indexedDB.open('dashboard-device', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('keys');
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => { db = null; reject(new Error('This browser is blocking storage, so it can’t stay signed in.')); };
  });
}
async function run(mode, fn) {
  const t = (await open()).transaction('keys', mode), q = fn(t.objectStore('keys'));
  return new Promise((resolve, reject) => { t.oncomplete = () => resolve(q.result); t.onabort = t.onerror = () => reject(t.error || new Error('This browser is blocking storage.')); });
}
// Tied to the passphrase in use, so changing it signs other devices out the next time they open.
const mark = vault => vault.pass.salt + vault.pass.ct;
export const remember = (uid, vault, key) => run('readwrite', s => s.put({ key, mark: mark(vault), until: Date.now() + DAYS * 864e5 }, uid));
export const forget = uid => run('readwrite', s => s.delete(uid)).catch(() => {});
export async function recall(uid, vault) {
  try {
    const x = await run('readonly', s => s.get(uid));
    if (!x) return null;
    if (x.mark !== mark(vault) || Date.now() > x.until) { await forget(uid); return null; }
    await remember(uid, vault, x.key); // counts from the last visit
    return x.key;
  } catch { return null; }
}
