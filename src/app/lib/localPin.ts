import { sanitizePin } from "./pinUtils";

export interface LocalPinVerifier {
  version: 1;
  algorithm: "PBKDF2-SHA256";
  iterations: number;
  salt: string;
  hash: string;
}
const ITERATIONS = 210000;
const hex = (bytes: Uint8Array) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
async function derive(pin: string, salt: Uint8Array, iterations: number) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(pin), "PBKDF2", false, ["deriveBits"]);
  return hex(new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: new Uint8Array(salt), iterations }, key, 256)));
}
export async function createLocalPinVerifier(input: unknown): Promise<LocalPinVerifier> {
  const pin = sanitizePin(input);
  if (!/^\d{4}$/.test(pin)) throw new Error("PIN inválido");
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return { version: 1, algorithm: "PBKDF2-SHA256", iterations: ITERATIONS, salt: hex(salt), hash: await derive(pin, salt, ITERATIONS) };
}
export function legacyLocalPin(user: any): unknown {
  return user?.pin ?? user?.pinCode ?? user?.passcode ?? user?.senha ?? user?.password ?? user?.profile?.pin;
}
export async function verifyLocalPin(input: unknown, user: any): Promise<boolean> {
  const pin = sanitizePin(input);
  if (!/^\d{4}$/.test(pin)) return false;
  const verifier = user?.localPinVerifier;
  if (!verifier) return /^\d{4}$/.test(sanitizePin(legacyLocalPin(user))) && pin === sanitizePin(legacyLocalPin(user));
  if (verifier.version !== 1 || verifier.algorithm !== "PBKDF2-SHA256" || verifier.iterations !== ITERATIONS || !/^[a-f0-9]{32}$/.test(verifier.salt) || !/^[a-f0-9]{64}$/.test(verifier.hash)) return false;
  const salt = new Uint8Array(verifier.salt.match(/../g).map((part: string) => parseInt(part, 16)));
  const actual = await derive(pin, salt, verifier.iterations);
  let difference = 0;
  for (let i = 0; i < actual.length; i++) difference |= actual.charCodeAt(i) ^ verifier.hash.charCodeAt(i);
  return difference === 0;
}
export function withoutPlaintextPin<T>(user: T): T {
  if (!user || typeof user !== "object") return user;
  const clean: any = { ...user };
  for (const key of ["pin", "pinCode", "passcode", "senha", "password"]) delete clean[key];
  if (clean.profile) clean.profile = withoutPlaintextPin(clean.profile);
  return clean;
}
export async function protectLocalUser<T>(user: T, existing?: any): Promise<T> {
  const clean: any = withoutPlaintextPin(user);
  if (!clean.localPinVerifier && existing?.localPinVerifier) clean.localPinVerifier = existing.localPinVerifier;
  else if (!clean.localPinVerifier && /^\d{4}$/.test(sanitizePin(legacyLocalPin(user)))) {
    clean.localPinVerifier = await createLocalPinVerifier(legacyLocalPin(user));
  }
  return clean;
}

let enteredPin: string | undefined;
export function rememberEnteredPin(pin: string) { enteredPin = /^\d{4}$/.test(pin) ? pin : undefined; }
export function currentEnteredPin() { return enteredPin; }
export function forgetEnteredPin() { enteredPin = undefined; }