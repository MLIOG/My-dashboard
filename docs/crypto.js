// Encryption. Everything is locked with a random data key; that key is itself locked
// twice, once with the passphrase and once with the recovery code.
const enc = new TextEncoder(), dec = new TextDecoder();
export const MIN_ITER = 600000;
const random = n => crypto.getRandomValues(new Uint8Array(n));
export const toB64 = bytes => { let s = ''; for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192)); return btoa(s); };
export const fromB64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));

async function wrapKey(secret, salt, iter) {
  if (!(iter >= MIN_ITER && iter <= 10_000_000)) throw new Error('This vault has unsafe settings, so it was not opened.');
  const base = await crypto.subtle.importKey('raw', enc.encode(secret), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
async function seal(raw, secret, label) {
  const salt = random(16), iv = random(12);
  const key = await wrapKey(secret, salt, MIN_ITER);
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(label) }, key, raw);
  return { salt: toB64(salt), iv: toB64(iv), ct: toB64(new Uint8Array(ct)), iter: MIN_ITER };
}
async function unseal(box, secret, label) {
  const key = await wrapKey(secret, fromB64(box.salt), box.iter);
  return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(box.iv), additionalData: enc.encode(label) }, key, fromB64(box.ct)));
}
const cleanPass = p => p.normalize('NFKC');
const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 32 characters, no 0/O or 1/I
const makeRecovery = () => [...random(32)].map(b => ALPHA[b % 32]).join('').match(/.{4}/g).join('-');
const cleanCode = c => c.toUpperCase().replace(/[^A-Z2-9]/g, '');

const importData = raw => crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);

export async function createVault(passphrase) {
  const raw = random(32), recovery = makeRecovery();
  const vault = { v: 1, pass: await seal(raw, cleanPass(passphrase), 'pass'), rec: await seal(raw, cleanCode(recovery), 'rec') };
  return { vault, recovery, key: await importData(raw) };
}
export async function openRaw(vault, { passphrase, recovery }) {
  try {
    return passphrase !== undefined ? await unseal(vault.pass, cleanPass(passphrase), 'pass') : await unseal(vault.rec, cleanCode(recovery), 'rec');
  } catch (e) {
    if (e.name !== 'OperationError') throw e;
    throw new Error(passphrase !== undefined ? 'That passphrase is not right.' : 'That recovery code is not right.');
  }
}
export const openVault = async (vault, secret) => importData(await openRaw(vault, secret));
export const withNewPassphrase = async (vault, raw, passphrase) => ({ ...vault, pass: await seal(raw, cleanPass(passphrase), 'pass') });
export async function withNewRecovery(vault, raw) {
  const recovery = makeRecovery();
  return { vault: { ...vault, rec: await seal(raw, cleanCode(recovery), 'rec') }, recovery };
}

// The scope and id are bound in, so a stored item can't be swapped for another one.
export async function encryptItem(key, scope, id, obj) {
  const iv = random(12);
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(`${scope}/${id}`) }, key, enc.encode(JSON.stringify(obj)));
  return { v: 1, iv: toB64(iv), ct: toB64(new Uint8Array(ct)) };
}
export async function decryptItem(key, scope, id, box) {
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(box.iv), additionalData: enc.encode(`${scope}/${id}`) }, key, fromB64(box.ct));
  return JSON.parse(dec.decode(pt));
}
