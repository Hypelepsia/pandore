// Face ID lock for the wallet: a passkey kept by iOS on this device (WebAuthn).
// Unlocking asks Face ID (or the phone code). It locks again after 1 min away.
import { store } from './core.js';

const rnd = n => crypto.getRandomValues(new Uint8Array(n));
const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
let open = false, hiddenAt = 0;

export const lockOn = () => !!store.get('lockId', null);
export const isOpen = () => !lockOn() || open;
export const lockNow = () => { open = false; };
export async function lockAvailable() {
  try { return !!window.PublicKeyCredential && await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable(); } catch (e) { return false; }
}
export async function enableLock() {
  const c = await navigator.credentials.create({ publicKey: {
    challenge: rnd(32), rp: { name: 'Pandore' },
    user: { id: rnd(16), name: 'Portefeuille Pandore', displayName: 'Portefeuille Pandore' },
    pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
    authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'preferred' }, timeout: 60000
  } });
  store.set('lockId', b64(c.rawId)); open = true;
}
export async function unlock() {
  await navigator.credentials.get({ publicKey: {
    challenge: rnd(32), allowCredentials: [{ type: 'public-key', id: unb64(store.get('lockId')), transports: ['internal', 'hybrid'] }],
    userVerification: 'required', timeout: 60000
  } });
  open = true;
}
export const disableLock = () => { store.set('lockId', null); open = false; };

document.addEventListener('visibilitychange', () => {
  if (document.hidden) hiddenAt = Date.now();
  else if (hiddenAt && Date.now() - hiddenAt > 60000) { open = false; dispatchEvent(new Event('pandore:locked')); }
});
