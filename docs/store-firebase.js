// Login (Firebase Authentication) and online storage (Cloud Firestore). Only encrypted text is stored.
import { initializeApp } from 'https://www.gstatic.com/firebasejs/12.12.0/firebase-app.js';
import * as A from 'https://www.gstatic.com/firebasejs/12.12.0/firebase-auth.js';
import * as F from 'https://www.gstatic.com/firebasejs/12.12.0/firebase-firestore.js';

const MESSAGES = {
  'auth/invalid-credential': 'That email or password is not right.', 'auth/wrong-password': 'That email or password is not right.',
  'auth/user-not-found': 'That email or password is not right.', 'auth/invalid-email': 'That email address is not valid.',
  'auth/email-already-in-use': 'This email already has an account. Sign in instead. If you used Google, sign in with Google and add a password in Settings.',
  'auth/weak-password': 'Choose a stronger password.', 'auth/password-does-not-meet-requirements': 'Choose a stronger password.',
  'auth/too-many-requests': 'Too many attempts. Wait a few minutes, then try again.',
  'auth/network-request-failed': 'No connection. Check the internet, then try again.',
  'auth/popup-blocked': 'The browser blocked the Google window. Allow pop-ups for this page, then try again.',
  'auth/popup-closed-by-user': 'The Google window was closed before finishing.', 'auth/cancelled-popup-request': 'The Google window was closed before finishing.',
  'auth/unauthorized-domain': 'This web address is not allowed yet. Add it under Authentication, Settings, Authorized domains in Firebase.',
  'auth/operation-not-allowed': 'This sign-in method is turned off in Firebase.',
  'auth/admin-restricted-operation': 'New accounts are turned off.', 'auth/account-exists-with-different-credential': 'This email uses another sign-in method. Use that one.',
  'auth/credential-already-in-use': 'That login already belongs to another account.', 'auth/requires-recent-login': 'Sign out, sign in again, then retry.',
  'permission-denied': 'Firebase refused access. Check that the security rules are published and your email is verified.',
  'unavailable': 'No connection. Check the internet, then try again.', 'resource-exhausted': 'Today’s free Firebase limit is used up. It resets tomorrow.'
};
const wrap = fn => async (...a) => {
  try { return await fn(...a); } catch (e) { throw MESSAGES[e.code] ? Object.assign(new Error(MESSAGES[e.code]), { code: e.code }) : e; }
};

export function firebaseStore(config) {
  const app = initializeApp({ ...config, messagingSenderId: config.messagingSenderId || String(config.appId || '').split(':')[1] }); // the sender id is the project number, part of the app id
  const auth = A.getAuth(app);
  const db = F.initializeFirestore(app, { localCache: F.persistentLocalCache({ tabManager: F.persistentMultipleTabManager() }) });
  const me = () => { if (!auth.currentUser) throw new Error('You are signed out.'); return auth.currentUser.uid; };
  const items = () => F.collection(db, 'users', me(), 'items');
  const vaultRef = () => F.doc(db, 'users', me(), 'vault', 'main');
  const plain = name => F.collection(db, 'users', me(), name); // notifications only: 'push' and 'reminders'
  const messaging = async () => { const M = await import('https://www.gstatic.com/firebasejs/12.12.0/firebase-messaging.js'); if (!(await M.isSupported())) throw new Error('This browser can’t show notifications from the dashboard.'); return [M, M.getMessaging(app)]; };
  const wipePlain = async () => { for (const n of ['reminders', 'push']) { const docs = (await F.getDocsFromServer(plain(n))).docs; for (let i = 0; i < docs.length; i += 400) { const b = F.writeBatch(db); docs.slice(i, i + 400).forEach(d => b.delete(d.ref)); await b.commit(); } } };
  const pack = u => u && { uid: u.uid, email: u.email, verified: u.emailVerified, providers: u.providerData.map(p => p.providerId) };
  const stay = keep => A.setPersistence(auth, keep ? A.browserLocalPersistence : A.browserSessionPersistence);
  const google = () => { const p = new A.GoogleAuthProvider(); p.setCustomParameters({ prompt: 'select_account' }); return p; };

  return {
    mode: 'firebase',
    onAuth: cb => A.onAuthStateChanged(auth, u => cb(pack(u))),
    signInGoogle: wrap(async keep => { await stay(keep); await A.signInWithPopup(auth, google()); }),
    signInEmail: wrap(async (email, pw, keep) => { await stay(keep); await A.signInWithEmailAndPassword(auth, email, pw); }),
    signUp: wrap(async (email, pw, keep) => { await stay(keep); const c = await A.createUserWithEmailAndPassword(auth, email, pw); await A.sendEmailVerification(c.user); }),
    resetPassword: wrap(async email => { try { await A.sendPasswordResetEmail(auth, email); } catch (e) { if (e.code !== 'auth/user-not-found') throw e; } }),
    sendVerify: wrap(() => A.sendEmailVerification(auth.currentUser)),
    reloadUser: wrap(async () => { await auth.currentUser.reload(); await auth.currentUser.getIdToken(true); return pack(auth.currentUser); }),
    linkGoogle: wrap(async () => { await A.linkWithPopup(auth.currentUser, google()); return pack(auth.currentUser); }),
    addPassword: wrap(async pw => { const u = auth.currentUser; await A.linkWithCredential(u, A.EmailAuthProvider.credential(u.email, pw)); return pack(u); }),
    stay: wrap(on => stay(on)),
    // Firebase only deletes a login that was confirmed a moment ago.
    confirmIdentity: wrap(async pw => {
      const u = auth.currentUser, ways = u.providerData.map(p => p.providerId);
      if (pw && ways.includes('password')) await A.reauthenticateWithCredential(u, A.EmailAuthProvider.credential(u.email, pw));
      else if (ways.includes('google.com')) await A.reauthenticateWithPopup(u, google());
      else throw new Error('Enter your password.');
    }),
    deleteAccount: wrap(async () => {
      await wipePlain();
      const docs = (await F.getDocsFromServer(items())).docs;
      for (let i = 0; i < docs.length; i += 400) { const b = F.writeBatch(db); docs.slice(i, i + 400).forEach(d => b.delete(d.ref)); await b.commit(); }
      try { await F.deleteDoc(vaultRef()); } catch (e) { throw e.code === 'permission-denied' ? new Error('Your data was deleted, but the passphrase record was not. Publish the new database rules in Firebase (Firestore Database, Rules), then try again.') : e; }
      await A.deleteUser(auth.currentUser);
      await F.terminate(db).catch(() => {}); await F.clearIndexedDbPersistence(db).catch(() => {}); // the encrypted copy on this device
    }),
    clearLocal: async () => { await F.terminate(db).catch(() => {}); await F.clearIndexedDbPersistence(db).catch(() => {}); },
    signOut: () => A.signOut(auth),

    getVault: wrap(async () => {
      const s = await F.getDoc(vaultRef());
      if (!s.exists() && s.metadata.fromCache) throw new Error('No connection. Go online to open your account on this device the first time.');
      return s.exists() ? JSON.parse(s.data().data) : undefined;
    }),
    // A transaction needs a connection and can't overwrite an existing vault.
    createVault: wrap(v => F.runTransaction(db, async t => {
      if ((await t.get(vaultRef())).exists()) throw new Error('This account already has a passphrase. Reload the page.');
      t.set(vaultRef(), { data: JSON.stringify(v), at: F.serverTimestamp() });
    })),
    updateVault: wrap(v => F.runTransaction(db, async t => { await t.get(vaultRef()); t.set(vaultRef(), { data: JSON.stringify(v), at: F.serverTimestamp() }); })),

    async subscribe(cb, onError) {
      let first = true;
      return F.onSnapshot(items(), snap => {
        cb(snap.docChanges().map(c => ({ id: c.doc.id, box: c.type === 'removed' ? null : c.doc.data() })), first);
        first = false;
      }, e => onError(new Error(MESSAGES[e.code] || e.message)));
    },
    put: wrap((id, box) => F.setDoc(F.doc(items(), id), { ...box, at: F.serverTimestamp() })),
    del: wrap(id => F.deleteDoc(F.doc(items(), id))),
    /* ----- notifications ----- */
    pushToken: wrap(async reg => { const [M, m] = await messaging(); return M.getToken(m, { serviceWorkerRegistration: reg }); }),
    dropPushToken: wrap(async () => { const [M, m] = await messaging(); await M.deleteToken(m).catch(() => {}); }),
    setPushDevice: wrap((device, token, name) => F.setDoc(F.doc(plain('push'), device), { token, name, at: F.serverTimestamp() })),
    delPushDevice: wrap(device => F.deleteDoc(F.doc(plain('push'), device))),
    listPushDevices: wrap(async () => (await F.getDocsFromServer(plain('push'))).docs.map(d => ({ id: d.id, name: d.get('name') || 'A device' }))),
    listReminders: wrap(async () => (await F.getDocsFromServer(plain('reminders'))).docs.map(d => ({ id: d.id, at: d.get('at')?.toMillis?.() || 0, title: d.get('title'), body: d.get('body'), tag: d.get('tag') || '' }))),
    setReminder: wrap((id, r) => F.setDoc(F.doc(plain('reminders'), id), { at: F.Timestamp.fromMillis(r.at), title: r.title, body: r.body, tag: r.tag || '' })),
    delReminder: wrap(id => F.deleteDoc(F.doc(plain('reminders'), id))),
    wipeNotifications: wrap(wipePlain),
    clear: wrap(async () => {
      const docs = (await F.getDocsFromServer(items())).docs;
      for (let i = 0; i < docs.length; i += 400) {
        const b = F.writeBatch(db); docs.slice(i, i + 400).forEach(d => b.delete(d.ref)); await b.commit();
      }
    })
  };
}
