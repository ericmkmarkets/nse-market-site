// Locks a backup so that only the owner's key opens it: AES-256-GCM for the text, RSA-OAEP 4096 for that key.
// The server holds the public half, which can only lock. tools/backup-key.html makes the pair and opens the copies.
const RSA = { name: 'RSA-OAEP', hash: 'SHA-256' };
const b64 = (buf) => { const a = new Uint8Array(buf); let s = ''; for (let i = 0; i < a.length; i += 32768) s += String.fromCharCode(...a.subarray(i, i + 32768)); return btoa(s); };
const bytes = (s) => Uint8Array.from(atob(String(s).replace(/\s+/g, '')), (c) => c.charCodeAt(0));

export async function makeKeys() {
  const k = await crypto.subtle.generateKey({ ...RSA, modulusLength: 4096, publicExponent: new Uint8Array([1, 0, 1]) }, true, ['encrypt', 'decrypt']);
  return { publicKey: b64(await crypto.subtle.exportKey('spki', k.publicKey)), privateKey: b64(await crypto.subtle.exportKey('pkcs8', k.privateKey)) };
}
/** A short name for a public key, to compare by eye. */
export async function keyName(publicKey) {
  const h = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes(publicKey)))].slice(0, 8).map((x) => x.toString(16).padStart(2, '0')).join('').toUpperCase();
  return h.match(/.{4}/g).join(' ');
}
export async function lock(text, publicKey) {
  let pub; try { pub = await crypto.subtle.importKey('spki', bytes(publicKey), RSA, false, ['encrypt']); } catch { throw new Error('the lock in the settings is not a valid key'); }
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt']); const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(text));
  const wrapped = await crypto.subtle.encrypt(RSA, pub, await crypto.subtle.exportKey('raw', key));
  return JSON.stringify({ about: 'Market Pulse backup, locked. Open it with backup-key.html and your key file.', lockedFor: await keyName(publicKey), key: b64(wrapped), iv: b64(iv), data: b64(data) });
}
export async function unlock(file, privateKey) {
  try {
    const f = JSON.parse(file); const priv = await crypto.subtle.importKey('pkcs8', bytes(privateKey), RSA, false, ['decrypt']);
    const key = await crypto.subtle.importKey('raw', await crypto.subtle.decrypt(RSA, priv, bytes(f.key)), 'AES-GCM', false, ['decrypt']);
    return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes(f.iv) }, key, bytes(f.data)));
  } catch { throw new Error('This key does not open this file.'); }
}
