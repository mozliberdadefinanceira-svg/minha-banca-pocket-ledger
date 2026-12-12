/**
 * Firebase Auth-compatible API backed by Lovable Cloud authentication.
 * `uid` is the original Firebase UID for migrated accounts (via legacy_uid_map),
 * otherwise the Lovable Cloud user id.
 */
import { supabase } from "@/integrations/supabase/client";
import type { Session } from "@supabase/supabase-js";
import { withNetworkTimeout } from "../lib/networkTimeout";
import { safeLocalStorage } from "../lib/safeStorage";

export class AuthError extends Error {
  code: string;
  constructor(code: string, message?: string) {
    super(message || code);
    this.code = code;
    this.name = "FirebaseError";
  }
}

export interface User {
  uid: string;
  authId: string;
  email: string | null;
  phoneNumber: string | null;
  displayName: string | null;
  photoURL: string | null;
  isAnonymous: boolean;
  tenantId: string | null;
  emailVerified: boolean;
  providerData: any[];
  metadata: { creationTime?: string; lastSignInTime?: string };
  getIdToken: (force?: boolean) => Promise<string>;
  getIdTokenResult: (force?: boolean) => Promise<{ token: string; claims: Record<string, any> }>;
  reload: () => Promise<void>;
}

type Cb = (u: User | null) => void;

class Auth {
  currentUser: User | null = null;
  private cbs = new Set<Cb>();
  private ready: Promise<void>;
  private resolveReady!: () => void;
  private initialized = false;
  private generation = 0;
  languageCode: string | null = null;
  constructor() {
    this.ready = new Promise((r) => (this.resolveReady = r));
    if (typeof window !== "undefined") {
      withNetworkTimeout(supabase.auth.getSession()).then(({ data }) => this.apply(data.session), () => this.apply(null));
      supabase.auth.onAuthStateChange((event, session) => {
        if (event === "TOKEN_REFRESHED" && this.currentUser?.authId === session?.user.id) return;
        // Do not await another auth operation inside the auth lock callback.
        queueMicrotask(() => { void this.apply(session); });
      });
    }
  }
  private async apply(session: Session | null) {
    const generation = ++this.generation;
    const prev = this.currentUser?.authId ?? null;
    let user: User | null = null;
    try { user = session ? await buildUser(session) : null; } catch { /* retain offline app session, never invent an identity */ }
    if (generation !== this.generation) return;
    this.currentUser = user;
    const changed = prev !== (this.currentUser?.authId ?? null) || !this.initialized;
    this.initialized = true;
    this.resolveReady();
    if (changed) for (const cb of this.cbs) cb(this.currentUser);
  }
  onAuthStateChanged(cb: Cb, _err?: any) {
    this.cbs.add(cb);
    if (this.initialized) queueMicrotask(() => this.cbs.has(cb) && cb(this.currentUser));
    return () => {
      this.cbs.delete(cb);
    };
  }
  onIdTokenChanged(cb: Cb) {
    return this.onAuthStateChanged(cb);
  }
  authStateReady() {
    return this.ready;
  }
  async signOut() {
    await withNetworkTimeout(supabase.auth.signOut({ scope: "local" })).catch(() => {});
    await this.apply(null);
  }
  async _refresh() {
    const { data } = await withNetworkTimeout(supabase.auth.getSession());
    await this.apply(data.session);
  }
  useDeviceLanguage() {}
}

async function buildUser(session: Session): Promise<User> {
  const u = session.user;
  const identityKey = `mb_identity:${u.id}`;
  let uid = safeLocalStorage.getItem(identityKey);
  if (!uid) {
    const { data, error } = await withNetworkTimeout(supabase
      .from("legacy_uid_map")
      .select("legacy_uid")
      .eq("auth_id", u.id)
      .maybeSingle());
    // An unavailable lookup is not evidence that a migrated account is new.
    if (error) throw error;
    uid = data?.legacy_uid || u.id;
    safeLocalStorage.setItem(identityKey, uid);
  }
  const token = async () => {
    const { data } = await withNetworkTimeout(supabase.auth.getSession());
    return data.session?.access_token ?? session.access_token;
  };
  return {
    uid,
    authId: u.id,
    email: u.email ?? null,
    phoneNumber: u.phone || null,
    displayName: (u.user_metadata as any)?.full_name ?? null,
    photoURL: null,
    isAnonymous: false,
    tenantId: null,
    emailVerified: !!u.email_confirmed_at,
    providerData: [{ providerId: "password", email: u.email }],
    metadata: { creationTime: u.created_at, lastSignInTime: u.last_sign_in_at },
    getIdToken: token,
    getIdTokenResult: async () => ({ token: await token(), claims: {} }),
    reload: async () => {},
  };
}

const singleton = new Auth();
export function getAuth(..._a: any[]) {
  return singleton;
}
export type { Auth };

function mapAuthError(err: any): AuthError {
  const msg = String(err?.message || err);
  if (/invalid login credentials/i.test(msg)) return new AuthError("auth/invalid-credential", msg);
  if (/already registered|already exists/i.test(msg))
    return new AuthError("auth/email-already-in-use", msg);
  if (/password/i.test(msg) && /(weak|short|characters)/i.test(msg))
    return new AuthError("auth/weak-password", msg);
  if (/invalid.*email|email.*invalid/i.test(msg)) return new AuthError("auth/invalid-email", msg);
  if (/fetch|network/i.test(msg)) return new AuthError("auth/network-request-failed", msg);
  if (/rate limit/i.test(msg)) return new AuthError("auth/too-many-requests", msg);
  return new AuthError("auth/internal-error", msg);
}

export async function signInWithEmailAndPassword(_a: any, email: string, password: string) {
  const { data, error } = await withNetworkTimeout(supabase.auth.signInWithPassword({
    email: email.trim().toLowerCase(),
    password,
  }));
  if (error || !data.session) throw mapAuthError(error ?? "no session");
  await singleton._refresh();
  const user = singleton.currentUser;
  if (!user) throw new AuthError("auth/network-request-failed", "Não foi possível confirmar a identidade da conta.");
  return { user, providerId: "password", operationType: "signIn" };
}

export async function createUserWithEmailAndPassword(_a: any, email: string, password: string) {
  const { data, error } = await withNetworkTimeout(supabase.auth.signUp({
    email: email.trim().toLowerCase(),
    password,
  }));
  if (error) throw mapAuthError(error);
  if (!data.session) {
    // Account exists already (signUp returns an obfuscated user) or confirmation required
    if (data.user && (data.user.identities?.length ?? 0) === 0)
      throw new AuthError("auth/email-already-in-use");
    throw new AuthError("auth/operation-not-allowed", "Email confirmation required");
  }
  await singleton._refresh();
  const user = singleton.currentUser;
  if (!user) throw new AuthError("auth/network-request-failed", "Não foi possível confirmar a identidade da conta.");
  return { user, providerId: "password", operationType: "signIn" };
}

export async function updatePassword(_user: any, password: string) {
  const { error } = await withNetworkTimeout(supabase.auth.updateUser({ password }));
  if (error) throw mapAuthError(error);
}

export async function signOut(a: any = singleton) {
  await (a ?? singleton).signOut();
}

export function onAuthStateChanged(a: any, cb: Cb, err?: any) {
  return (a ?? singleton).onAuthStateChanged(cb, err);
}

export async function signInAnonymously(_a: any): Promise<any> {
  throw new AuthError("auth/operation-not-allowed", "Anonymous sign-in is disabled");
}

export async function signInWithPhoneNumber(..._a: any[]): Promise<ConfirmationResult> {
  throw new AuthError(
    "auth/operation-not-allowed",
    "SMS sign-in is not available; use phone + PIN",
  );
}

export interface ConfirmationResult {
  verificationId: string;
  confirm: (code: string) => Promise<any>;
}

export class RecaptchaVerifier {
  constructor(..._a: any[]) {}
  render() {
    return Promise.resolve(0);
  }
  clear() {}
  verify() {
    return Promise.resolve("");
  }
}

export async function setPersistence(..._a: any[]) {}
export const browserLocalPersistence = {};
export const indexedDBLocalPersistence = {};
