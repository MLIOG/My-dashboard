// Keeps the encrypted data in this browser only. Used until Firebase is set up.
let db;
function open() {
  return db ??= new Promise((resolve, reject) => {
    const r = indexedDB.open('dashboard', 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('items'); r.result.createObjectStore('meta'); };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => { db = null; reject(new Error('This browser is blocking storage. Turn off private browsing and reload.')); };
  });
}
async function run(storeName, mode, fn) {
  const t = (await open()).transaction(storeName, mode), req = fn(t.objectStore(storeName));
  return new Promise((resolve, reject) => {
    t.oncomplete = () => resolve(req?.result);
    t.onabort = t.onerror = () => reject(t.error || new Error('Could not save in this browser.'));
  });
}
const channel = new BroadcastChannel('dashboard-items');

export function localStore() {
  return {
    mode: 'local',
    onAuth(cb) { cb({ uid: 'local', verified: true }); },
    getVault: () => run('meta', 'readonly', s => s.get('vault')),
    createVault: v => run('meta', 'readwrite', s => s.add(v, 'vault')),
    updateVault: v => run('meta', 'readwrite', s => s.put(v, 'vault')),
    async subscribe(cb, onError) {
      const heard = e => cb([e.data]);
      channel.addEventListener('message', heard);
      try {
        const [keys, values] = [await run('items', 'readonly', s => s.getAllKeys()), await run('items', 'readonly', s => s.getAll())];
        cb(keys.map((id, i) => ({ id, box: values[i] })), true);
      } catch (e) { onError(e); }
      return () => channel.removeEventListener('message', heard);
    },
    async put(id, box) { await run('items', 'readwrite', s => s.put(box, id)); channel.postMessage({ id, box }); },
    async del(id) { await run('items', 'readwrite', s => s.delete(id)); channel.postMessage({ id, box: null }); },
    async deleteAccount() { await run('items', 'readwrite', s => s.clear()); await run('meta', 'readwrite', s => s.delete('vault')); },
    async clear() { await run('items', 'readwrite', s => s.clear()); }
  };
}
