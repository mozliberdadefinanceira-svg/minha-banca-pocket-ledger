import { temporaryAccess } from "./lib/manualPayment";
import { generateShopBasedPartnerCode, getGuaranteedPartnerCode } from "./services/partnerService";
import { normalizeShopNameForCode } from "./lib/stringUtils";
import { initializeApp } from "@/app/shims/app";
import {
  getAuth,
  signInWithPhoneNumber,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  updatePassword,
  signInAnonymously,
  RecaptchaVerifier,
  signOut,
  type ConfirmationResult,
} from "@/app/shims/auth";
import {
  getFirestore,
  doc,
  getDoc,
  getDocFromCache,
  setDoc as firebaseSetDoc,
  deleteDoc as firebaseDeleteDoc,
  updateDoc as firebaseUpdateDoc,
  addDoc as firebaseAddDoc,
  collection,
  getDocs,
  getDocsFromCache,
  writeBatch as firebaseWriteBatch,
  getDocFromServer,
  onSnapshot,
  query,
  where,
  limit,
  enableNetwork,
  setLogLevel,
} from "@/app/shims/firestore";
import { getStorage } from "@/app/shims/storage";
import { firebaseConfig } from "./config/firebase";
import {
  db as dexieDb,
  setLiveSyncingFromCloud,
  clearAllData,
  getPendingDeletions,
  clearPendingDeletion,
  recalculateFinancialMetrics,
  invalidateLiveQueryCache,
} from "./db/db";
import { mergePaymentHistories } from "./services/paymentMerge";
import { roundAmount } from "./services/localeService";
import { triggerProcessing } from "./lib/processing";
import { safeLocalStorage } from "./lib/safeStorage";
import { detectDeviceOrigin } from "./lib/deviceUtils";
import {
  sanitizePin,
  comparePins,
  logPinEvent,
  getPhoneVariations,
  canonicalizePhone,
} from "./lib/pinUtils";
import { calculatePlanExpiryDate } from "./services/subscriptionService";
import { getAppVersionInfo } from "./config/version";
import {
  logFirestoreSnapshot,
  logFirestoreResponse,
  logCloudPull,
} from "./services/syncLogService";
import {
  logSyncInstrumentation,
  updateSyncState,
  recordListenerUpdate,
} from "./services/syncState";

export let isCloudWriteSuspended = false;
let isCloudQuotaExceeded = false;

export function isOfflineError(error: unknown): boolean {
  if (!error) return false;
  if (typeof navigator !== "undefined" && !navigator.onLine) return true;
  const errMsg = error instanceof Error ? error.message : String(error);
  const errCode =
    error && typeof error === "object" && "code" in error ? String((error as any).code) : "";
  const lowerMsg = errMsg.toLowerCase();
  const lowerCode = errCode.toLowerCase();

  return (
    lowerCode === "unavailable" ||
    lowerCode.includes("unavailable") ||
    lowerCode === "failed-precondition" ||
    lowerMsg.includes("offline") ||
    lowerMsg.includes("unavailable") ||
    lowerMsg.includes("network") ||
    lowerMsg.includes("client is offline") ||
    lowerMsg.includes("failed to get document because the client is offline") ||
    lowerMsg.includes("the client is offline") ||
    lowerMsg.includes("transport errored") ||
    lowerMsg.includes("could not reach cloud firestore")
  );
}

export function isQuotaError(error: unknown): boolean {
  if (!error) return false;
  const errMsg = error instanceof Error ? error.message : String(error);
  const errCode =
    error && typeof error === "object" && "code" in error ? String((error as any).code) : "";
  const lowerMsg = errMsg.toLowerCase();
  const lowerCode = errCode.toLowerCase();

  // NEVER treat Firebase Auth errors as Firestore database quota errors!
  if (lowerCode.startsWith("auth/") || lowerMsg.includes("auth/")) {
    return false;
  }

  return (
    lowerCode === "resource-exhausted" ||
    lowerCode.includes("resource-exhausted") ||
    lowerMsg.includes("resource-exhausted") ||
    lowerMsg.includes("resource has been exhausted")
  );
}

// Silence Firestore internal verbose logging
try {
  setLogLevel("silent");
} catch (e) {}

// Global interceptor for console error to log offline/quota messages safely without breaking Firestore writes
if (typeof window !== "undefined") {
  const originalConsoleError = console.error;
  console.error = function (...args: any[]) {
    const fullMsg = args.map((arg) => (arg instanceof Error ? arg.message : String(arg))).join(" ");
    // Only mark Firestore DB quota if message explicitly specifies Firestore database engine quota
    if (
      (fullMsg.includes("firestore.googleapis.com") ||
        fullMsg.includes("FirebaseError: [firestore")) &&
      (fullMsg.includes("code=resource-exhausted") || fullMsg.includes("Quota limit exceeded"))
    ) {
      markCloudQuotaExceeded();
      return;
    }
    if (
      fullMsg.includes("Failed to get document because the client is offline") ||
      fullMsg.includes("client is offline") ||
      (fullMsg.includes("IncrementalPull") && fullMsg.includes("offline"))
    ) {
      console.info("[Offline Mode] Network request deferred or offline:", fullMsg);
      return;
    }
    originalConsoleError.apply(console, args);
  };
}

// Reset any stale quota suppression state from previous sessions
try {
  if (typeof window !== "undefined" && window.sessionStorage) {
    window.sessionStorage.removeItem("minha_banca_cloud_quota_exceeded");
    window.sessionStorage.removeItem("minha_banca_cloud_quota_ts");
    window.sessionStorage.removeItem("minha_banca_cloud_write_suspended");
  }
} catch (e) {}

let quotaExceededAt = 0;

export function resetQuotaSuppression() {
  isCloudQuotaExceeded = false;
  isCloudWriteSuspended = false;
  quotaExceededAt = 0;
  console.log("[Firebase] Reset cloud write suspension state. Firestore writes active.");
}

export function markCloudQuotaExceeded() {
  // Only suspend writes if explicit Firestore quota error occurred
  isCloudQuotaExceeded = true;
  isCloudWriteSuspended = true;
  quotaExceededAt = Date.now();
  console.warn("[Firebase] Firestore database resource quota reached. Writes queuing in outbox.");
}

export function isCloudQuotaCurrentlyExceeded(): boolean {
  if (isCloudQuotaExceeded || isCloudWriteSuspended) {
    // Auto-recover after 45 seconds so transient errors don't permanently freeze sync
    if (quotaExceededAt > 0 && Date.now() - quotaExceededAt > 45000) {
      resetQuotaSuppression();
      return false;
    }
    return true;
  }
  return false;
}

export function suspendCloudWrites() {
  markCloudQuotaExceeded();
}

export function cleanUndefined(obj: any): any {
  if (!obj || typeof obj !== "object") return obj;
  if (obj instanceof Date) {
    return isNaN(obj.getTime()) ? null : obj.toISOString();
  }
  if (Array.isArray(obj)) {
    return obj.map(cleanUndefined);
  }
  const cleaned: any = {};
  for (const key of Object.keys(obj)) {
    if (obj[key] !== undefined) {
      cleaned[key] = cleanUndefined(obj[key]);
    }
  }
  return cleaned;
}

export function parseRecordId(idVal: any, isStringId: boolean = false): number | string {
  if (isStringId) return String(idVal || "");
  const num = Number(idVal);
  if (!isNaN(num) && num > 0) return num;
  const str = String(idVal || "");
  if (!str) return Date.now();
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = (hash << 5) - hash + str.charCodeAt(i);
    hash |= 0;
  }
  return Math.abs(hash) || Date.now();
}

// Wrapper for setDoc
export async function setDoc(reference: any, data: any, options?: any) {
  if (isCloudWriteSuspended) {
    console.log("[SafeFirestore] setDoc write bypassed (Cloud Write Suspended Mode active)");
    throw new Error("CloudWriteSuspended");
  }
  if (!auth.currentUser) {
    try {
      await ensureFirebaseAuth();
    } catch (e) {
      console.warn("[SafeFirestore] Pre-write ensureFirebaseAuth non-fatal:", e);
    }
  }
  try {
    const cleanedData = cleanUndefined(data);
    if (options) {
      return await firebaseSetDoc(reference, cleanedData, options);
    } else {
      return await firebaseSetDoc(reference, cleanedData);
    }
  } catch (error) {
    const errMsg = error instanceof Error ? error.message : String(error);
    if (
      errMsg.toLowerCase().includes("permissions") ||
      errMsg.toLowerCase().includes("permission-denied")
    ) {
      try {
        const reauthed = await ensureFirebaseAuth();
        if (reauthed) {
          const cleanedData = cleanUndefined(data);
          if (options) {
            return await firebaseSetDoc(reference, cleanedData, options);
          } else {
            return await firebaseSetDoc(reference, cleanedData);
          }
        }
      } catch (retryErr) {
        // Fall through to error handler
      }
    }
    handleFirestoreError(error, OperationType.WRITE, reference?.path || null);
    throw error;
  }
}

// Wrapper for updateDoc
export async function updateDoc(reference: any, data: any) {
  if (isCloudWriteSuspended) {
    console.log("[SafeFirestore] updateDoc write bypassed (Cloud Write Suspended Mode active)");
    throw new Error("CloudWriteSuspended");
  }
  if (!auth.currentUser) {
    try {
      await ensureFirebaseAuth();
    } catch (e) {
      console.warn("[SafeFirestore] Pre-write ensureFirebaseAuth non-fatal:", e);
    }
  }
  try {
    const cleanedData = cleanUndefined(data);
    return await firebaseUpdateDoc(reference, cleanedData);
  } catch (error) {
    const errMsg = error instanceof Error ? error.message : String(error);
    if (
      errMsg.toLowerCase().includes("permissions") ||
      errMsg.toLowerCase().includes("permission-denied")
    ) {
      try {
        const reauthed = await ensureFirebaseAuth();
        if (reauthed) {
          const cleanedData = cleanUndefined(data);
          return await firebaseUpdateDoc(reference, cleanedData);
        }
      } catch (retryErr) {
        // Fall through to error handler
      }
    }
    handleFirestoreError(error, OperationType.WRITE, reference?.path || null);
    throw error;
  }
}

// Wrapper for addDoc
export async function addDoc(reference: any, data: any) {
  if (isCloudWriteSuspended) {
    console.log("[SafeFirestore] addDoc write bypassed (Cloud Write Suspended Mode active)");
    throw new Error("CloudWriteSuspended");
  }
  if (!auth.currentUser) {
    try {
      await ensureFirebaseAuth();
    } catch (e) {
      console.warn("[SafeFirestore] Pre-write ensureFirebaseAuth non-fatal:", e);
    }
  }
  try {
    const cleanedData = cleanUndefined(data);
    return await firebaseAddDoc(reference, cleanedData);
  } catch (error) {
    const errMsg = error instanceof Error ? error.message : String(error);
    if (
      errMsg.toLowerCase().includes("permissions") ||
      errMsg.toLowerCase().includes("permission-denied")
    ) {
      try {
        const reauthed = await ensureFirebaseAuth();
        if (reauthed) {
          const cleanedData = cleanUndefined(data);
          return await firebaseAddDoc(reference, cleanedData);
        }
      } catch (retryErr) {
        // Fall through to error handler
      }
    }
    handleFirestoreError(error, OperationType.WRITE, reference?.path || null);
    throw error;
  }
}

// Wrapper for deleteDoc
export async function deleteDoc(reference: any) {
  if (isCloudWriteSuspended) {
    console.log("[SafeFirestore] deleteDoc write bypassed (Cloud Write Suspended Mode active)");
    throw new Error("CloudWriteSuspended");
  }
  if (!auth.currentUser) {
    try {
      await ensureFirebaseAuth();
    } catch (e) {
      console.warn("[SafeFirestore] Pre-write ensureFirebaseAuth non-fatal:", e);
    }
  }
  try {
    return await firebaseDeleteDoc(reference);
  } catch (error) {
    const errMsg = error instanceof Error ? error.message : String(error);
    if (
      errMsg.toLowerCase().includes("permissions") ||
      errMsg.toLowerCase().includes("permission-denied")
    ) {
      try {
        const reauthed = await ensureFirebaseAuth();
        if (reauthed) {
          return await firebaseDeleteDoc(reference);
        }
      } catch (retryErr) {
        // Fall through to error handler
      }
    }
    handleFirestoreError(error, OperationType.WRITE, reference?.path || null);
    throw error;
  }
}

// Wrapper for writeBatch
export function writeBatch(firestore?: any) {
  const targetFirestore = firestore || db;
  const originalBatch = firebaseWriteBatch(targetFirestore);
  return {
    set: (docRef: any, data: any, options?: any) => {
      if (isCloudWriteSuspended) return;
      if (options) {
        originalBatch.set(docRef, data, options);
      } else {
        originalBatch.set(docRef, data);
      }
    },
    update: (docRef: any, data: any) => {
      if (isCloudWriteSuspended) return;
      originalBatch.update(docRef, data);
    },
    delete: (docRef: any) => {
      if (isCloudWriteSuspended) return;
      originalBatch.delete(docRef);
    },
    commit: async () => {
      if (isCloudWriteSuspended) {
        console.log(
          "[SafeFirestore] writeBatch.commit write bypassed (Cloud Write Suspended Mode active)",
        );
        throw new Error("CloudWriteSuspended");
      }
      try {
        return await originalBatch.commit();
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, "batch_commit");
        throw error;
      }
    },
  };
}

// Initialize Firebase App
const ADMIN_UIDS = ["AeFhlkWG5MgTinLV9MsDNyVjqER2"];
const ADMIN_EMAILS = ["mtchiwass@gmail.com", "oliviaarlindo105@gmail.com"];
const ADMIN_PHONES = ["+258840000000", "+5511999999999", "+258840773823"];

export const isAdmin = (phoneOrUser: any) => {
  if (!phoneOrUser) return false;
  if (typeof phoneOrUser === "string") {
    const val = phoneOrUser.trim();
    if (ADMIN_UIDS.includes(val)) return true;
    if (ADMIN_EMAILS.includes(val.toLowerCase())) return true;
    const canonical = canonicalizePhone(val);
    const rawClean = val.replace(/\D/g, "");
    return (
      ADMIN_PHONES.includes(canonical) ||
      ADMIN_PHONES.includes(val) ||
      ADMIN_PHONES.some((p) => p.replace(/\D/g, "") === rawClean)
    );
  }
  if (typeof phoneOrUser === "object") {
    const user = phoneOrUser;
    const uid = user.firebaseUid || user.uid || user.id || "";
    if (ADMIN_UIDS.includes(String(uid))) return true;

    const email = (user.email || user.profile?.email || "").toLowerCase();
    if (ADMIN_EMAILS.includes(email)) return true;
    if (user.isAdmin === true || user.role === "admin" || user.isSuperAdmin === true) return true;

    const phone = user.phone || user.phoneNumber || user.profile?.phone || "";
    if (!phone || typeof phone !== "string") return false;
    const canonical = canonicalizePhone(phone);
    const rawClean = phone.replace(/\D/g, "");
    return (
      ADMIN_PHONES.includes(canonical) ||
      ADMIN_PHONES.includes(phone) ||
      ADMIN_PHONES.some((p) => p.replace(/\D/g, "") === rawClean)
    );
  }
  return false;
};

const app = initializeApp(firebaseConfig);

// Initialize Services
export const db = (() => {
  try {
    return getFirestore(app, firebaseConfig.firestoreDatabaseId);
  } catch (e) {
    console.warn("Named Firestore database ID failed, falling back to default database:", e);
    return getFirestore(app);
  }
})(); /* CRITICAL: The app will break without this line */
try {
  enableNetwork(db).catch(() => {});
} catch (e) {}
export { dexieDb };
export const auth = getAuth(app);
export const storage = getStorage(app);

export function parseExpiresAtToDate(rawExpiry: any): Date | null {
  if (!rawExpiry) return null;
  try {
    if (rawExpiry instanceof Date) {
      return rawExpiry;
    }
    if (typeof rawExpiry.toDate === "function") {
      return rawExpiry.toDate();
    }
    if (rawExpiry.seconds !== undefined) {
      return new Date(rawExpiry.seconds * 1000);
    }
    const parsed = new Date(rawExpiry);
    if (parsed instanceof Date && !isNaN(parsed.getTime())) {
      return parsed;
    }
  } catch (e) {
    console.warn("parseExpiresAtToDate failed:", e);
  }
  return null;
}
export function resolveStrongerSubscription(userA: any, userB: any) {
  // RULE: Admin accounts are IMMUTABLY ACTIVE and can NEVER be resolved as cancelled
  if (isAdmin(userA) || isAdmin(userB)) {
    return {
      plan: "bianual",
      status: "active",
      expiresAt: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString(),
    };
  }

  const planA = userA?.subscriptionPlan || "none";
  const statusA = String(userA?.subscriptionStatus || "expired")
    .trim()
    .toLowerCase();
  const expiresAtA = userA?.subscriptionExpiresAt || "";

  const planB = userB?.subscriptionPlan || "none";
  const statusB = String(userB?.subscriptionStatus || "expired")
    .trim()
    .toLowerCase();
  const expiresAtB = userB?.subscriptionExpiresAt || "";

  // Check if either customer is explicitly cancelled or rejected by admin
  const isCancelledA =
    statusA === "cancelled" ||
    statusA === "canceled" ||
    statusA === "rejected" ||
    statusA === "rejeitado" ||
    Boolean(userA?.isCancelled) === true ||
    (statusA === "cancelled" && Boolean(userA?.lastCancellationReason));

  const isCancelledB =
    statusB === "cancelled" ||
    statusB === "canceled" ||
    statusB === "rejected" ||
    statusB === "rejeitado" ||
    Boolean(userB?.isCancelled) === true ||
    (statusB === "cancelled" && Boolean(userB?.lastCancellationReason));

  if (isCancelledA || isCancelledB) {
    const cancelledUser = isCancelledB ? userB : userA;
    return {
      plan: "none",
      status: "cancelled",
      expiresAt: new Date(Date.now() - 1000).toISOString(),
      lastCancellationReason:
        cancelledUser.lastCancellationReason || "Cancelamento administrativo da assinatura.",
      lastCancelledAt: cancelledUser.lastCancelledAt || new Date().toISOString(),
      lastCancelledByAdmin: cancelledUser.lastCancelledByAdmin || "Administrador",
    };
  }

  const isActiveA = isUserSubscriptionActive(userA);
  const isActiveB = isUserSubscriptionActive(userB);

  const dateA = parseExpiresAtToDate(expiresAtA);
  const dateB = parseExpiresAtToDate(expiresAtB);
  void dateA;
  void dateB;

  // Cloud authoritative resolution: If userB is the cloud state and is expired or inactive,
  // local cache (userA) must NEVER override or resurrect an expired/inactive cloud status!
  if (userB && userB.subscriptionStatus && !isActiveB && isActiveA) {
    const bUpdated = Number(userB.updatedAt) || 0;
    const aUpdated = Number(userA?.updatedAt) || 0;
    if (
      bUpdated >= aUpdated ||
      userB.subscriptionStatus === "expired" ||
      userB.subscriptionStatus === "unsubscribed"
    ) {
      return { plan: planB, status: statusB, expiresAt: expiresAtB };
    }
  }

  // 1. If only one has an active and valid subscription, prefer the verified active state
  if (isActiveB) {
    return { plan: planB, status: statusB, expiresAt: expiresAtB };
  }
  if (isActiveA) {
    return { plan: planA, status: statusA, expiresAt: expiresAtA };
  }

  // 2. If neither is active, return expired/inactive state
  return {
    plan: planB && planB !== "none" ? planB : planA && planA !== "none" ? planA : "none",
    status: "expired",
    expiresAt: expiresAtB || expiresAtA || "",
  };
}

export function isUserSubscriptionActive(user: any): boolean {
  if (!user) return false;
  if (temporaryAccess(user)) return true;

  // 1. Admin check: Admins are always active
  if (isAdmin(user)) {
    return true;
  }

  // RULE 0: If status is explicitly cancelled or revoked/rejected, the plan is NOT active regardless of date
  const status = String(user.subscriptionStatus || "")
    .trim()
    .toLowerCase();
  const planStr = String(user.subscriptionPlan || "")
    .trim()
    .toLowerCase();
  if (
    status === "cancelled" ||
    status === "canceled" ||
    status === "rejected" ||
    status === "rejeitado" ||
    Boolean(user.isCancelled) === true ||
    planStr === "none"
  ) {
    return false;
  }

  // 1. Admin check: Admins always active
  const ADMIN_PHONES = ["+258840000000", "+5511999999999", "+258840773823"];
  if (
    (user.phone && ADMIN_PHONES.includes(user.phone)) ||
    user.role === "admin" ||
    user.isAdmin === true
  ) {
    return true;
  }

  const nowTime = Date.now();

  // 2. Official Expiration Date check (Absolute Source of Truth)
  const expiresDate = parseExpiresAtToDate(user.subscriptionExpiresAt);
  if (expiresDate && !isNaN(expiresDate.getTime())) {
    return expiresDate.getTime() > nowTime;
  }

  // 3. Fallback: If no direct expiration date, but explicitly active status with startedAt
  const isStatusActive = ["active", "trial", "approved", "paid"].includes(status);

  if (isStatusActive && user.subscriptionStartedAt) {
    const started = parseExpiresAtToDate(user.subscriptionStartedAt);
    if (started && !isNaN(started.getTime())) {
      const calculatedExpiry = calculatePlanExpiryDate(
        user.subscriptionPlan || "trimestral",
        started,
      );
      return calculatedExpiry.getTime() > nowTime;
    }
  }

  return false;
}

// Test connection on boot as mandated
async function testConnection() {
  if (isCloudWriteSuspended || isCloudQuotaCurrentlyExceeded()) return;
  try {
    // Perform a non-blocking check. Since Minha Banca is 100% offline-first,
    // a delayed or missing connection on boot is an expected natural state.
    const testTimer = new Promise<void>((resolve) => setTimeout(resolve, 3000));
    await Promise.race([getDocFromServer(doc(db, "test", "connection")), testTimer]);
    console.log("Firebase connection test completed.");
  } catch (error) {
    if (isQuotaError(error)) {
      markCloudQuotaExceeded();
    }
    // Gracefully handle connection timeouts or offline status.
    // We log this as an information/warning log rather than a fatal console.error
    // to preserve a clean error console for our robust offline-first architecture.
    console.info("Firebase connection status: Operating in offline-first mode.");
  }
}
testConnection();

// Mandatory Firestore JSON error handling
export enum OperationType {
  CREATE = "create",
  UPDATE = "update",
  DELETE = "delete",
  LIST = "list",
  GET = "get",
  WRITE = "write",
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

let lastQuotaAlertTime = 0;

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
) {
  const errMsg = error instanceof Error ? error.message : String(error);
  const isOffline =
    errMsg.toLowerCase().includes("offline") ||
    errMsg.toLowerCase().includes("unavailable") ||
    errMsg.toLowerCase().includes("network") ||
    errMsg.toLowerCase().includes("failed to get document because the client is offline");

  if (isOffline) {
    console.info("[Offline Mode] Firestore operation skipped due to offline status:", path);
    return;
  }

  const isQuota = isQuotaError(error);

  if (isQuota) {
    markCloudQuotaExceeded();
    const now = Date.now();
    if (now - lastQuotaAlertTime > 60000) {
      lastQuotaAlertTime = now;
      triggerProcessing(
        "Aviso: Limite de sincronização do servidor atingido. O app continuará a funcionar offline em segurança com dados locais!",
        8000,
        "warning",
      );
    }
    console.warn(
      "[Quota Exceeded] Firestore operation rate-limited or quota exceeded. Safe offline mode active.",
    );
    return;
  }

  const errInfo: FirestoreErrorInfo = {
    error: errMsg,
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error("Firestore Error: ", JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

let authInitialized = false;
let authInitPromise: Promise<void> | null = null;

/**
 * Wait for Firebase Auth to finish its initial state restoration.
 */
export function waitForAuthInit(timeoutMs = 6000): Promise<void> {
  if (authInitialized) return Promise.resolve();
  if (authInitPromise) return authInitPromise;

  authInitPromise = new Promise<void>((resolve) => {
    let timer: any = setTimeout(() => {
      authInitialized = true;
      resolve();
    }, timeoutMs);

    const unsubscribe = auth.onAuthStateChanged(() => {
      if (timer) clearTimeout(timer);
      authInitialized = true;
      resolve();
      unsubscribe();
    });
  });
  return authInitPromise;
}

/**
 * Ensures that the user is authenticated with Firebase Auth.
 * If local Dexie data exists, it logs in with Email/Password seamlessly.
 * Otherwise, it uses Anonymous Auth for guest browsing.
 */
let ensureAuthInFlight: Promise<string | null> | null = null;

export async function ensureFirebaseAuth(userInfo?: any): Promise<string | null> {
  // Wait for Firebase Auth to finish its initial state restoration
  await waitForAuthInit();

  if (auth.currentUser) {
    return auth.currentUser.uid;
  }

  // Many background tasks call this at once; never fire parallel sign-ins.
  if (ensureAuthInFlight) return ensureAuthInFlight;
  ensureAuthInFlight = silentReauth(userInfo).finally(() => {
    ensureAuthInFlight = null;
  });
  return ensureAuthInFlight;
}

async function silentReauth(userInfo?: any): Promise<string | null> {
  const isForceLoggedOut = safeLocalStorage.getItem("force_logged_out") === "true";
  if (isForceLoggedOut || isManualLoginInProgress()) {
    return (auth.currentUser as any)?.uid || null;
  }

  // Only ever re-authenticate the account of the ACTIVE session. Never pick
  // "the first user found on this device": after an account switch that would
  // silently sign the previous account back in.
  let phone = userInfo?.phone;
  let pin = userInfo?.pin;
  let uid = userInfo?.uid || userInfo?.id;

  if (!phone) {
    const savedUserStr = safeLocalStorage.getItem("minha_banca_user");
    if (savedUserStr) {
      try {
        const parsed = JSON.parse(savedUserStr);
        if (parsed && !String(parsed.firebaseUid || "").startsWith("demo-uid-")) {
          phone = parsed.phone;
          pin = pin || parsed.pin;
          uid = uid || parsed.firebaseUid || parsed.uid || parsed.id;
        }
      } catch (e) {}
    }
  }

  if (!phone) return null;

  if (!pin) {
    try {
      for (const pVar of getPhoneVariations(phone)) {
        const localUser = await dexieDb.users.where("phone").equals(pVar).first();
        if (localUser?.pin) {
          pin = localUser.pin;
          break;
        }
      }
    } catch (e) {
      console.warn("Could not read Dexie during auth check:", e);
    }
  }

  if (!pin) return null;

  const canonicalPhone = canonicalizePhone(phone);
  const email = `${canonicalPhone}@minhabanca.app`;
  const password = `${pin}mbmb`;

  // 1. Try direct signInWithEmailAndPassword
  try {
    const cred = await signInWithEmailAndPassword(auth, email, password);
    return cred.user.uid;
  } catch (e) {
    console.warn("[ensureFirebaseAuth] Direct sign-in failed, calling /api/ensure-auth-session...", e);
  }

  // 2. Call /api/ensure-auth-session to create/update the auth user on server
  try {
    const sRes = await fetch("/api/ensure-auth-session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ phone, pin, uid }),
    });
    if (sRes.ok) {
      const sData = await sRes.json();
      if (sData.success && sData.email && sData.password) {
        const cred = await signInWithEmailAndPassword(auth, sData.email, sData.password);
        return cred.user.uid;
      }
    }
  } catch (serverErr) {
    console.warn("[ensureFirebaseAuth] /api/ensure-auth-session failed:", serverErr);
  }

  return (auth.currentUser as any)?.uid || null;
}

let manualLoginDepth = 0;
/** Blocks background silent re-auth while the user is typing a new phone + PIN. */
export function beginManualLogin() {
  manualLoginDepth++;
}
export function endManualLogin() {
  manualLoginDepth = Math.max(0, manualLoginDepth - 1);
}
function isManualLoginInProgress() {
  return manualLoginDepth > 0;
}

let recaptchaVerifierInstance: RecaptchaVerifier | null = null;

/**
 * Initializes and configures the RecaptchaVerifier for Phone Authentication.
 */
export function setupRecaptcha(containerId: string): RecaptchaVerifier {
  if (recaptchaVerifierInstance) {
    try {
      recaptchaVerifierInstance.clear();
    } catch (e) {
      console.warn("Error clearing previous recaptcha verifier:", e);
    }
  }

  recaptchaVerifierInstance = new RecaptchaVerifier(auth, containerId, {
    size: "invisible",
    callback: () => {
      console.log("reCAPTCHA solved.");
    },
    "expired-callback": () => {
      console.warn("reCAPTCHA expired.");
    },
  });

  return recaptchaVerifierInstance;
}

/**
 * Sends a real SMS verification code using Firebase Phone Auth.
 */
export async function sendSMSVerification(
  phone: string,
  containerId: string,
): Promise<ConfirmationResult> {
  const verifier = setupRecaptcha(containerId);
  try {
    const confirmationResult = await signInWithPhoneNumber(auth, phone, verifier);
    return confirmationResult;
  } catch (error) {
    console.error("Error in sendSMSVerification:", error);
    throw error;
  }
}

/**
 * Helper to fetch a single Firestore document with a timeout and cache fallback to prevent network stalls.
 */
export async function getDocWithTimeout(docRef: any, timeoutMs = 5000): Promise<any> {
  let timer: any = null;
  const timeoutPromise = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), timeoutMs);
  });

  try {
    const snap = await Promise.race([getDoc(docRef), timeoutPromise]);
    if (timer) clearTimeout(timer);
    if (snap) return snap;

    // Timeout reached, try local cache fallback
    try {
      return await getDocFromCache(docRef);
    } catch {
      return { exists: () => false, data: () => null };
    }
  } catch (err) {
    if (timer) clearTimeout(timer);
    try {
      return await getDocFromCache(docRef);
    } catch {
      return { exists: () => false, data: () => null };
    }
  }
}

/**
 * Helper to write a Firestore document with a timeout to prevent network stalls.
 * If the server ACK takes longer than timeoutMs, local persistence holds the mutation queue,
 * and the promise resolves so the UI is never blocked.
 */
export async function setDocWithTimeout(
  docRef: any,
  data: any,
  options?: any,
  timeoutMs = 12000,
): Promise<void> {
  let timer: any = null;
  const timeoutPromise = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => resolve(true), timeoutMs);
  });

  try {
    const setPromise = options ? setDoc(docRef, data, options) : setDoc(docRef, data);
    const timedOut = await Promise.race([setPromise.then(() => false), timeoutPromise]);
    if (timer) clearTimeout(timer);
    if (timedOut) {
      console.warn(
        `[FIRESTORE_WRITE_TIMEOUT] setDoc took >${timeoutMs}ms for path: ${docRef.path}. Continuing via local cache mutation queue.`,
      );
    }
  } catch (err) {
    if (timer) clearTimeout(timer);
    console.warn(`[FIRESTORE_WRITE_ERROR] setDoc failed for path: ${docRef.path}:`, err);
  }
}

/**
 * Helper to fetch Firestore query docs with a timeout and cache fallback to prevent network stalls.
 */
export async function getDocsWithTimeout(q: any, timeoutMs = 5000): Promise<any> {
  let timer: any = null;
  const timeoutPromise = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), timeoutMs);
  });

  try {
    const snap = await Promise.race([getDocs(q), timeoutPromise]);
    if (timer) clearTimeout(timer);
    if (snap) return snap;

    try {
      return await getDocsFromCache(q);
    } catch {
      return { empty: true, docs: [] };
    }
  } catch (err) {
    if (timer) clearTimeout(timer);
    try {
      return await getDocsFromCache(q);
    } catch {
      return { empty: true, docs: [] };
    }
  }
}

/**
 * Verifies if an account exists locally in Dexie or in remote Firestore.
 * Now uses phone_mappings to ensure absolute phone number uniqueness.
 */
export async function checkAccountExists(
  phone: string,
): Promise<{ exists: boolean; local: boolean; firestore: boolean }> {
  if (!phone) {
    return { exists: false, local: false, firestore: false };
  }
  try {
    const phoneVars = getPhoneVariations(phone);

    // 1. Check local Dexie first (checking all phone variations)
    let localUser = null;
    for (const pVar of phoneVars) {
      localUser = await dexieDb.users.where("phone").equals(pVar).first();
      if (localUser) break;
    }

    const canonicalPhone = canonicalizePhone(phone);
    if (isAdmin(canonicalPhone)) {
      return {
        exists: true,
        local: !!localUser,
        firestore: true,
      };
    }

    // 2. Check Firestore
    if (!auth.currentUser) {
      try {
        await ensureFirebaseAuth();
      } catch (authErr) {
        console.warn("Silent auth failed during account check:", authErr);
      }
    }

    let firestoreUserExists = false;

    try {
      // Check phone_mappings for all phone variations concurrently with timeout
      const mappingSnaps = await Promise.all(
        phoneVars.map(async (pVar) => {
          try {
            const phoneMappingRef = doc(db, "phone_mappings", pVar);
            const mappingSnap = await getDocWithTimeout(phoneMappingRef, 3000);
            if (mappingSnap && mappingSnap.exists()) return { pVar, snap: mappingSnap };
          } catch {}
          return null;
        }),
      );
      const matchedMappingVar = mappingSnaps.find(Boolean);

      if (matchedMappingVar) {
        // Mapping exists, but we verify profile if possible
        const linkedUid = matchedMappingVar.snap.data()?.uid;
        if (linkedUid) {
          try {
            const userDocRef = doc(db, "users", linkedUid);
            const userSnap = await getDocWithTimeout(userDocRef, 4000);
            if (userSnap && userSnap.exists()) {
              firestoreUserExists = true;
              logPinEvent("checkAccountExists found account in phone_mappings with valid profile", {
                searchedPhone: phone,
                matchedPhoneVar: matchedMappingVar.pVar,
              });
            } else {
              // Even if user doc doesn't exist, mapping exists and is valid
              firestoreUserExists = true;
            }
          } catch (e) {
            // Reading /users/{linkedUid} when unauthenticated throws PERMISSION_DENIED.
            // Since phone_mappings/{pVar} exists and has a linkedUid, the account DOES exist in Firestore!
            firestoreUserExists = true;
            logPinEvent(
              "checkAccountExists mapping exists (unauthenticated profile check bypassed)",
              { searchedPhone: phone, linkedUid },
            );
          }
        } else {
          firestoreUserExists = true; // Fallback if no uid in mapping
        }
      }

      if (!firestoreUserExists) {
        // If not found in mappings, also check legacy users/ collection for all phone variations concurrently
        const legacySnaps = await Promise.all(
          phoneVars.map(async (pVar) => {
            try {
              // Check if doc ID is the phone number
              const userDocRef = doc(db, "users", pVar);
              const userSnap = await getDocWithTimeout(userDocRef, 3000);
              if (userSnap && userSnap.exists()) return pVar;

              // Also query by phone field
              const q = query(collection(db, "users"), where("phone", "==", pVar), limit(1));
              const qSnap = await getDocsWithTimeout(q, 3000);
              if (qSnap && !qSnap.empty) return pVar;
            } catch {}
            return null;
          }),
        );
        const matchedLegacyVar = legacySnaps.find(Boolean);
        if (matchedLegacyVar) {
          firestoreUserExists = true;
          logPinEvent("checkAccountExists found account in legacy users collection", {
            searchedPhone: phone,
            matchedPhoneVar: matchedLegacyVar,
          });
        }
      }
    } catch (err) {
      console.warn("Firestore discovery failed (likely permission or network):", err);
    }

    return {
      exists: !!localUser || firestoreUserExists,
      local: !!localUser,
      firestore: firestoreUserExists,
    };
  } catch (err) {
    console.error("Critical error in checkAccountExists:", err);
    return { exists: false, local: false, firestore: false };
  }
}

/**
 * Automatically migrates, links, and synchronizes accounts verified via phone authentication.
 * Uses UID-based paths for absolute data isolation as requested.
 */
export async function completePhoneAuthLoginOrMigration(
  phone: string,
  firebaseUid: string,
  _allowRestoration: boolean = false,
  pin?: string,
  preferredUid?: string,
): Promise<{ success: boolean; user: any; error?: string }> {
  try {
    triggerProcessing("Sincronizando conta e dados...", 2500);

    // Wait for auth state to update if not already matching
    if (!auth.currentUser || auth.currentUser.uid !== firebaseUid) {
      await new Promise((resolve) => {
        const unsub = auth.onAuthStateChanged((user) => {
          if (user && user.uid === firebaseUid) {
            unsub();
            resolve(user);
          }
        });
        // Safety timeout
        setTimeout(resolve, 1500);
      });
    }

    // 0. Authoritative Server-side check via Admin SDK first to guarantee existing accounts are never marked as new
    let serverAuthoritativeUser: any = null;
    let serverResolvedUid = preferredUid || firebaseUid;
    try {
      const sRes = await fetch("/api/get-user-profile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone, uid: firebaseUid, pin }),
      });
      if (sRes.ok) {
        const sData: any = await sRes.json();
        if (sData?.success && sData?.user) {
          serverAuthoritativeUser = sData.user;
          if (sData.uid) {
            serverResolvedUid = sData.uid;
          }
        }
      }
    } catch (srvCheckErr) {
      console.warn("Initial server authoritative profile check non-fatal:", srvCheckErr);
    }

    const phonesMatch = (p1?: string, p2?: string): boolean => {
      if (!p1 || !p2) return false;
      const d1 = String(p1).replace(/\D/g, "");
      const d2 = String(p2).replace(/\D/g, "");
      if (!d1 || !d2) return false;
      if (d1 === d2) return true;
      if (d1.length >= 9 && d2.length >= 9) return d1.slice(-9) === d2.slice(-9);
      return d1.endsWith(d2) || d2.endsWith(d1);
    };

    if (
      serverAuthoritativeUser &&
      (serverAuthoritativeUser.phone || serverAuthoritativeUser.fullName)
    ) {
      if (!serverAuthoritativeUser.phone || phonesMatch(phone, serverAuthoritativeUser.phone)) {
        const targetUid = serverResolvedUid || serverAuthoritativeUser.firebaseUid || firebaseUid;
        const resolvedProfile = {
          ...serverAuthoritativeUser,
          phone: canonicalizePhone(phone),
          firebaseUid: targetUid,
          isNew: false,
        };
        invalidateCanonicalUidCache();

        // Ensure local Dexie has this user
        try {
          const existingLocal = await dexieDb.users.where("firebaseUid").equals(targetUid).first();
          if (!existingLocal) {
            await dexieDb.users.add(resolvedProfile);
          } else {
            await dexieDb.users.update(existingLocal.id!, resolvedProfile);
          }
        } catch (e) {}

        safeLocalStorage.setItem("minha_banca_user", JSON.stringify(resolvedProfile));

        // Pull data from cloud if needed
        pullDataFromCloud(targetUid).catch(() => {});

        return { success: true, user: resolvedProfile };
      } else {
        console.warn(
          `[LoginMigration] Discarding foreign server profile for phone ${serverAuthoritativeUser.phone} (requested: ${phone})`,
        );
        serverAuthoritativeUser = null;
      }
    }

    // 1. Link Phone to UID or fetch existing link
    const canonicalPhone = canonicalizePhone(phone);
    const phoneVars = getPhoneVariations(canonicalPhone);
    const mappingRef = doc(db, "phone_mappings", canonicalPhone);
    let mappingSnap: any = null;
    let matchedPhoneVar = canonicalPhone;

    // Read phone mappings concurrently across all variations
    const mappingResults = await Promise.all(
      phoneVars.map(async (pVar) => {
        try {
          const mRef = doc(db, "phone_mappings", pVar);
          const snap = await getDocWithTimeout(mRef, 3000);
          if (snap && snap.exists()) return { pVar, snap };
        } catch (err) {
          console.warn("Failed to read phone mapping for variation:", pVar, err);
        }
        return null;
      }),
    );
    const foundMapping = mappingResults.find(Boolean);
    if (foundMapping) {
      mappingSnap = foundMapping.snap;
      matchedPhoneVar = foundMapping.pVar;
    }

    let targetUid = preferredUid || firebaseUid;
    let isMigrationNeeded = false;

    if (mappingSnap && mappingSnap.exists()) {
      const mapData = mappingSnap.data();
      const linkedUid = mapData.uid;
      const mapPhone = mapData.phone;
      if (
        linkedUid &&
        !linkedUid.startsWith("+") &&
        isNaN(Number(linkedUid)) &&
        !linkedUid.startsWith("demo-uid-")
      ) {
        if (!mapPhone || phonesMatch(phone, mapPhone)) {
          targetUid = linkedUid;
          console.log(
            `[Identity] Phone ${canonicalPhone} has immutable canonical UID: ${targetUid}`,
          );
        }
      }
    }

    // IMMUTABILITY & CONVERGENCE RULE:
    // Ensure all variations point to targetUid (the canonical UID for this account)
    Promise.all(
      phoneVars.map((pVar) =>
        setDoc(
          doc(db, "phone_mappings", pVar),
          {
            uid: targetUid,
            phone: canonicalPhone,
            pin: pin || "",
            canonical: true,
            updatedAt: Date.now(),
          },
          { merge: true },
        ).catch((e) => console.warn("Could not set phone mapping for variation:", pVar, e)),
      ),
    ).catch(() => {});

    // 2. Check UID-based profile in Firestore across candidate UIDs strictly matching this user
    let userDocSnap: any = null;
    const curEmail = auth.currentUser?.email || "";
    const curPhone =
      auth.currentUser?.phoneNumber ||
      (curEmail.includes("@minhabanca.app") ? curEmail.split("@")[0] : "");
    const isCurAuthMatching = !curPhone || phonesMatch(phone, curPhone);
    const candidateUids = Array.from(
      new Set(
        [
          preferredUid,
          targetUid,
          firebaseUid,
          isCurAuthMatching ? auth.currentUser?.uid : null,
        ].filter(Boolean),
      ),
    );
    for (const cUid of candidateUids) {
      try {
        const userDocRef = doc(db, "users", cUid as string);
        const snap = await getDocWithTimeout(userDocRef, 3000);
        if (snap && snap.exists()) {
          const sData = snap.data();
          const sPhone = sData?.phone || sData?.profile?.phone;
          if (!sPhone || phonesMatch(phone, sPhone)) {
            userDocSnap = snap;
            targetUid = cUid as string;
            break;
          } else {
            console.warn(
              `[LoginMigration] Discarding foreign doc at UID ${cUid} with phone ${sPhone} for login phone ${phone}`,
            );
          }
        }
      } catch (err) {
        console.error(`Failed to fetch user profile at ${cUid}:`, err);
      }
    }

    let userData: any = null;

    // Use findAndMergeAuthoritativeUserProfile to assemble candidate user data across cloud and local storage
    const { findAndMergeAuthoritativeUserProfile } = await import("./services/profileService");
    const authoritativeProfile = await findAndMergeAuthoritativeUserProfile(targetUid, phone, pin);

    if (authoritativeProfile && (authoritativeProfile.phone || authoritativeProfile.fullName)) {
      if (authoritativeProfile.phone && !phonesMatch(phone, authoritativeProfile.phone)) {
        console.error(
          `[LoginMigration] Authoritative profile phone mismatch: ${authoritativeProfile.phone} vs login ${phone}`,
        );
        return {
          success: false,
          user: null,
          error:
            "Inconsistência de dados: a conta não corresponde ao número de telefone autenticado.",
        };
      }
      if (
        authoritativeProfile.firebaseUid &&
        !authoritativeProfile.firebaseUid.startsWith("+") &&
        !authoritativeProfile.firebaseUid.startsWith("demo-uid-")
      ) {
        targetUid = authoritativeProfile.firebaseUid;
      }
      const resolvedProfile = {
        ...authoritativeProfile,
        phone: canonicalPhone,
        firebaseUid: targetUid,
      };
      invalidateCanonicalUidCache();

      // On new devices where local database is empty, await cloud pull so the dashboard immediately contains products & sales
      const localProdsCount = await dexieDb.products.count().catch(() => 0);
      if (localProdsCount === 0) {
        try {
          await Promise.race([
            pullDataFromCloud(targetUid, true),
            new Promise((res) => setTimeout(res, 8000)),
          ]);
        } catch (pullErr) {
          console.warn("Initial cloud pull during login had non-fatal error:", pullErr);
        }
      } else {
        pullDataFromCloud(targetUid).catch((err) => {
          console.warn("Background pull from cloud during login encountered non-fatal issue:", err);
        });
      }

      return { success: true, user: resolvedProfile };
    }

    if (userDocSnap && userDocSnap.exists()) {
      userData = userDocSnap.data();
    } else if (auth.currentUser) {
      // MIGRATION: Check if legacy phone-based profile exists across phone variations concurrently
      const legacyResults = await Promise.all(
        phoneVars.map(async (pVar) => {
          try {
            const legacyDocRef = doc(db, "users", pVar);
            const snap = await getDocWithTimeout(legacyDocRef, 3000);
            if (snap && snap.exists()) return { pVar, snap };
          } catch (err) {
            console.warn("Failed to check legacy profile variation:", pVar, err);
          }
          return null;
        }),
      );
      const foundLegacy = legacyResults.find(Boolean);

      if (foundLegacy) {
        console.log("Legacy phone-based profile found. Preparing for migration...");
        const legacyData = foundLegacy.snap.data();
        matchedPhoneVar = foundLegacy.pVar;
        userData = { ...legacyData, firebaseUid: firebaseUid };
        targetUid = matchedPhoneVar;
        isMigrationNeeded = true;
      } else {
        // Fallback 2: Query by phone field for all variations concurrently
        const queryResults = await Promise.all(
          phoneVars.map(async (pVar) => {
            try {
              const q = query(collection(db, "users"), where("phone", "==", pVar), limit(1));
              const qSnap = await getDocsWithTimeout(q, 3000);
              if (qSnap && !qSnap.empty) return qSnap;
            } catch (err) {
              console.warn("Fallback query failed for variation:", pVar, err);
            }
            return null;
          }),
        );
        const foundQSnap = queryResults.find(Boolean);
        if (foundQSnap) {
          console.log("Unmapped UID-based profile found via query. Fixing mapping...");
          userData = foundQSnap.docs[0].data();
          targetUid = foundQSnap.docs[0].id;
          isMigrationNeeded = targetUid !== firebaseUid;

          setDoc(mappingRef, { uid: targetUid }).catch((e) =>
            console.warn("Could not fix mapping during recovery:", e),
          );
        }
      }
    }

    // Server-side Admin DB authoritative fallback if client queries missed
    if (!userData) {
      try {
        const profileRes = await fetch("/api/get-user-profile", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ phone, uid: targetUid || firebaseUid, pin }),
        });
        if (profileRes.ok) {
          const profileData: any = await profileRes.json();
          if (profileData?.success && profileData?.user) {
            userData = profileData.user;
            if (profileData.uid) {
              targetUid = profileData.uid;
            }
            console.log(
              "[completePhoneAuthLoginOrMigration] Profile resolved via server Admin DB fallback:",
              targetUid,
            );
          }
        }
      } catch (srvErr) {
        console.warn("Backend get-user-profile fallback error:", srvErr);
      }
    }

    // 3. Check local Dexie user (across all phone variations and UIDs)
    let localUser: any = null;
    for (const pVar of phoneVars) {
      localUser = await dexieDb.users.where("phone").equals(pVar).first();
      if (localUser) break;
    }
    if (!localUser && targetUid) {
      localUser = await dexieDb.users.where("firebaseUid").equals(targetUid).first();
    }

    if (userData) {
      if (pin) {
        const pinCheck = comparePins(pin, userData.pin, "Complete Phone Auth Migration");
        if (!pinCheck.match && pinCheck.cleanStored !== "") {
          logPinEvent("Updating Outdated Firestore PIN during Auth Sync", {
            phone,
            targetUid,
            cleanInput: pinCheck.cleanInput,
            cleanStored: pinCheck.cleanStored,
          });
          try {
            const userDocRef = doc(db, "users", targetUid);
            await setDoc(userDocRef, { pin: pinCheck.cleanInput }, { merge: true });
            userData.pin = pinCheck.cleanInput;
          } catch (pinSyncErr) {
            console.warn("Could not update Firestore PIN during migration:", pinSyncErr);
          }
        }
      }

      // Build guaranteed user profile object
      const userProfile: any = {
        paymentStatus: userData.paymentStatus,
        temporaryPlan: userData.temporaryPlan,
        temporaryAccessStartedAt: userData.temporaryAccessStartedAt,
        temporaryAccessExpiresAt: userData.temporaryAccessExpiresAt,
        pendingReceiptId: userData.pendingReceiptId,
        subscriptionStartedAt: userData.subscriptionStartedAt,
        subscriptionActivatedAt: userData.subscriptionActivatedAt,
        lastCancellationReason: userData.lastCancellationReason,
        lastCancelledAt: userData.lastCancelledAt,
        isCancelled: userData.isCancelled,
        fullName: userData.fullName || localUser?.fullName || "",
        shopName: userData.shopName || localUser?.shopName || "",
        phone: userData.phone || phone,
        pin: userData.pin || pin || localUser?.pin || "",
        country: (userData.phone || phone)?.startsWith("+55")
          ? "BR"
          : userData.country || localUser?.country || "MZ",
        firebaseUid: targetUid,
        avatarId: Number(userData.avatarId) || Number(localUser?.avatarId) || 1,
        avatarPhoto: userData.avatarPhoto || localUser?.avatarPhoto || "",
        onboardingAnswers: userData.onboardingAnswers || localUser?.onboardingAnswers || {},
        createdAt: userData.createdAt
          ? parseDateSafe(userData.createdAt)
          : localUser?.createdAt || new Date(),
        blocked: userData.blocked || localUser?.blocked || false,
        blockedReason: userData.blockedReason || localUser?.blockedReason || "",
        blockedAt: userData.blockedAt || localUser?.blockedAt || "",
        subscriptionPlan: userData.subscriptionPlan || localUser?.subscriptionPlan || null,
        subscriptionStatus: userData.subscriptionStatus || localUser?.subscriptionStatus || null,
        subscriptionExpiresAt:
          userData.subscriptionExpiresAt || localUser?.subscriptionExpiresAt || null,
        usedTestCode:
          userData.usedTestCode !== undefined
            ? userData.usedTestCode
            : localUser?.usedTestCode || false,
        ownerName: userData.ownerName || localUser?.ownerName || "",
        bancaPhone: userData.bancaPhone || localUser?.bancaPhone || "",
        bancaAddress: userData.bancaAddress || localUser?.bancaAddress || "",
        bancaTaxId: userData.bancaTaxId || localUser?.bancaTaxId || "",
        receiptMessage: userData.receiptMessage || localUser?.receiptMessage || "",
        partnerCode: userData.partnerCode || localUser?.partnerCode || "",
        partnerCodeAliases: userData.partnerCodeAliases || localUser?.partnerCodeAliases || [],
        primaryColor: userData.primaryColor || localUser?.primaryColor || "cinza",
        theme: userData.theme || localUser?.theme || "light",
        preferencesUpdatedAt:
          Number(userData.preferencesUpdatedAt) || Number(localUser?.preferencesUpdatedAt) || 0,
        lilasBalance: Number(
          userData.lilasBalance !== undefined
            ? userData.lilasBalance
            : localUser?.lilasBalance || 0,
        ),
        lilasTotalEarned: Number(
          userData.lilasTotalEarned !== undefined
            ? userData.lilasTotalEarned
            : localUser?.lilasTotalEarned || 0,
        ),
        lilasTotalSpent: Number(
          userData.lilasTotalSpent !== undefined
            ? userData.lilasTotalSpent
            : localUser?.lilasTotalSpent || 0,
        ),
        lilasCountry:
          userData.lilasCountry ||
          localUser?.lilasCountry ||
          ((userData.phone || phone)?.startsWith("+55") ? "BR" : "MZ"),
        lilasUpdatedAt: Number(userData.lilasUpdatedAt) || Number(localUser?.lilasUpdatedAt) || 0,
        updatedAt: Number(userData.updatedAt) || Number(localUser?.updatedAt) || Date.now(),
      };

      // Guarantee every user account has a permanent valid partner code, regardless of subscription plan
      if (!userProfile.partnerCode || !userProfile.partnerCode.startsWith("MB-")) {
        const guaranteed = getGuaranteedPartnerCode({
          phone: userProfile.phone || phone,
          shopName: userProfile.shopName,
          fullName: userProfile.fullName,
          partnerCode: userProfile.partnerCode,
        });
        userProfile.partnerCode = guaranteed;

        // Persist partnerCode to Firestore user document asynchronously
        setDoc(doc(db, "users", targetUid), { partnerCode: guaranteed }, { merge: true }).catch(
          () => {},
        );
        setDoc(
          doc(db, "partner_codes", guaranteed),
          {
            uid: targetUid,
            partnerCode: guaranteed,
            phone: userProfile.phone || phone,
            fullName: userProfile.fullName || "",
            shopName: userProfile.shopName || "",
            createdAt: new Date().toISOString(),
          },
          { merge: true },
        ).catch(() => {});

        // Register in server registry
        try {
          fetch("/api/register-partner-code", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              partnerCode: guaranteed,
              uid: targetUid,
              phone: userProfile.phone || phone,
              fullName: userProfile.fullName || "",
              shopName: userProfile.shopName || "",
            }),
          }).catch(() => {});
        } catch (_) {}
      }

      // Save user profile immediately to Dexie & safeLocalStorage for instant login completion
      const existingLocal = await dexieDb.users.where("phone").equals(phone).first();
      if (existingLocal) {
        await dexieDb.users.update(existingLocal.id!, userProfile);
        userProfile.id = existingLocal.id;
      } else {
        const newId = await dexieDb.users.add(userProfile);
        userProfile.id = newId;
      }

      safeLocalStorage.setItem("minha_banca_user", JSON.stringify(userProfile));
      invalidateCanonicalUidCache();

      // On new devices where local database is empty, await cloud pull so the dashboard immediately contains products & sales
      const localProdsCount = await dexieDb.products.count().catch(() => 0);
      if (localProdsCount === 0) {
        try {
          await Promise.race([
            pullDataFromCloud(targetUid, true),
            new Promise((res) => setTimeout(res, 8000)),
          ]);
        } catch (pullErr) {
          console.warn("Initial cloud pull during login had non-fatal error:", pullErr);
        }
      } else {
        pullDataFromCloud(targetUid).catch((err) => {
          console.warn("Background pull from cloud during login encountered non-fatal issue:", err);
        });
      }

      // If legacy migration was needed (from old unmapped/phone-doc format)
      if (isMigrationNeeded && targetUid !== firebaseUid) {
        console.log("Migrating legacy data to canonical UID...", targetUid);
        try {
          await setDoc(
            mappingRef,
            { uid: targetUid, phone, pin: pin || userProfile.pin },
            { merge: true },
          );
        } catch (e) {
          console.warn("Could not update phone mapping:", e);
        }
      }

      return { success: true, user: userProfile };
    } else if (localUser) {
      // Exist only locally - Create Firestore profile document at UID-path
      userData = {
        fullName: localUser.fullName,
        shopName: localUser.shopName,
        phone: localUser.phone,
        pin: localUser.pin,
        country: localUser.phone?.startsWith("+55") ? "BR" : localUser.country || "MZ",
        avatarId: localUser.avatarId || 1,
        avatarPhoto: localUser.avatarPhoto || "",
        onboardingAnswers: localUser.onboardingAnswers || {},
        createdAt: localUser.createdAt
          ? localUser.createdAt.toISOString()
          : new Date().toISOString(),
        firebaseUid,
      };

      try {
        const userDocRefForWrite = doc(db, "users", firebaseUid);
        await setDoc(userDocRefForWrite, userData);
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `users/${firebaseUid}`);
      }

      // Upload local subcollections to Firestore UID-path
      await syncDataToCloud(firebaseUid);
    } else {
      const canonicalPhone = canonicalizePhone(phone);
      if (isAdmin(canonicalPhone)) {
        console.log(
          "[completePhoneAuthLoginOrMigration] Master admin account recognized, establishing admin session...",
        );
        const adminProfile: any = {
          fullName: "Administrador Minha Banca",
          shopName: "Minha Banca",
          phone: canonicalPhone,
          pin: pin || "0000",
          country: canonicalPhone.startsWith("+55") ? "BR" : "MZ",
          firebaseUid: targetUid || firebaseUid,
          avatarId: 1,
          avatarPhoto: "",
          onboardingAnswers: {},
          createdAt: new Date(),
          blocked: false,
          role: "admin",
          isAdmin: true,
          subscriptionPlan: "pro",
          subscriptionStatus: "active",
          subscriptionExpiresAt: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000),
          usedTestCode: false,
          ownerName: "Administrador",
          updatedAt: Date.now(),
        };
        const newId = await dexieDb.users.add(adminProfile);
        adminProfile.id = newId;
        safeLocalStorage.setItem("minha_banca_user", JSON.stringify(adminProfile));
        invalidateCanonicalUidCache();
        return { success: true, user: adminProfile };
      }

      if (isCloudQuotaCurrentlyExceeded()) {
        return {
          success: false,
          user: null,
          error:
            "Limite temporário de operações no servidor (cota diária do Firebase atingida). Os dados existentes continuam seguros. Por favor, tente novamente mais tarde.",
        };
      }

      // Completely new user - initialize basic profile
      // CRITICAL: Clear all residual data from previous users on this device for absolute isolation
      console.log("Clearing residual local data for brand new user...");
      await clearAllData();

      return { success: true, user: { phone, firebaseUid, isNew: true } };
    }

    // Get final user from Dexie
    const finalLocalUser = await dexieDb.users.where("phone").equals(phone).first();
    return { success: true, user: finalLocalUser };
  } catch (error) {
    console.error("Error in completePhoneAuthLoginOrMigration:", error);
    return {
      success: false,
      user: null,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

/**
 * Registers a new account directly in the cloud.
 * Throws an error if there is no internet connection or if the creation fails.
 */
export async function registerAccountInCloud(
  phone: string,
  fullName: string,
  shopName: string,
  pin: string,
  onboardingAnswers: any,
  country?: string,
  avatarPhoto?: string,
  referredByPartnerCode?: string,
  referredByPartnerUid?: string,
  primaryColor: "cinza" | "roxo" | "rosa" = "cinza",
  theme: "light" | "dark" | "system" = "light",
): Promise<{ success: boolean; user: any; error?: string }> {
  console.log(`[CREATE_ACCOUNT] START: phone=${phone}, shopName=${shopName}, fullName=${fullName}`);
  try {
    triggerProcessing("Criando conta na nuvem...", 4000);

    // 1. Clear local data to ensure a completely clean slate
    console.log("[CREATE_ACCOUNT] 1. Clearing local Dexie data...");
    await clearAllData();
    console.log("[CREATE_ACCOUNT] 1. Local data cleared.");

    // 2. Auth creation / sign in with 8s timeout protection
    console.log("[CREATE_ACCOUNT] 2. AUTH_START for email:", `${phone}@minhabanca.app`);
    let firebaseUid: string = "";
    const email = `${phone}@minhabanca.app`;
    const password = `${pin}mbmb`;

    try {
      const authTimeout = new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error("Auth network timeout")), 8000),
      );
      const cred = await Promise.race([
        createUserWithEmailAndPassword(auth, email, password),
        authTimeout,
      ]);
      firebaseUid = cred.user.uid;
      safeLocalStorage.removeItem("force_logged_out");
      console.log(`[CREATE_ACCOUNT] 2. AUTH_SUCCESS: created new account with UID=${firebaseUid}`);
    } catch (e: any) {
      if (e.code === "auth/email-already-in-use") {
        console.log("[CREATE_ACCOUNT] 2. Email already in use. Attempting sign in...");
        try {
          const authTimeout = new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error("Auth signin network timeout")), 8000),
          );
          const cred = await Promise.race([
            signInWithEmailAndPassword(auth, email, password),
            authTimeout,
          ]);
          firebaseUid = cred.user.uid;
          safeLocalStorage.removeItem("force_logged_out");
          console.log(
            `[CREATE_ACCOUNT] 2. AUTH_SUCCESS: logged in existing Auth account with UID=${firebaseUid}`,
          );
        } catch (signInErr: any) {
          console.error("[CREATE_ACCOUNT] 2. Sign in failed for existing account:", signInErr);
          const check = await checkAccountExists(phone);
          if (check.firestore) {
            return {
              success: false,
              user: null,
              error:
                'Este número de telefone já possui uma conta registada no sistema. Se for a sua conta, utilize a aba "Entrar" ou recupere o seu PIN.',
            };
          }
          console.warn(
            "[CREATE_ACCOUNT] Orphaned Auth credential detected without Firestore profile. Proceeding with active session.",
          );
          firebaseUid = auth.currentUser?.uid || `user-${phone.replace(/\+/g, "")}`;
        }
      } else if (auth.currentUser) {
        firebaseUid = auth.currentUser.uid;
        console.log(
          `[CREATE_ACCOUNT] 2. AUTH_FALLBACK: using current active user UID=${firebaseUid}`,
        );
      } else {
        console.error("[CREATE_ACCOUNT] 2. AUTH_ERROR:", e);
        // Fallback UID based on phone so account creation can complete cleanly
        firebaseUid = `user-${phone.replace(/\+/g, "")}`;
        console.log(
          `[CREATE_ACCOUNT] 2. AUTH_OFFLINE_FALLBACK: using generated UID=${firebaseUid}`,
        );
      }
    }

    console.log(
      `[CREATE_ACCOUNT] 3. UID_RECEIVED: ${firebaseUid}. Checking phone mapping uniqueness...`,
    );

    // 3. Double check availability of the phone mapping (must be unique)
    const mappingRef = doc(db, "phone_mappings", phone);
    let mappingSnap;
    try {
      mappingSnap = await getDocWithTimeout(mappingRef, 3000);
    } catch (e) {
      return {
        success: false,
        user: null,
        error:
          "Conexão lenta. Não foi possível verificar a disponibilidade do número. Tente novamente.",
      };
    }

    if (mappingSnap && mappingSnap.exists()) {
      const existingData = mappingSnap.data();
      if (existingData && existingData.uid && existingData.uid !== firebaseUid) {
        console.warn(
          `[CREATE_ACCOUNT] 3. MAPPING_EXISTS: phone ${phone} already mapped to UID ${existingData.uid}`,
        );
        // Verify if it's a ghost mapping (user profile is missing)
        let isGhost = false;
        try {
          const uSnap = await getDocWithTimeout(doc(db, "users", existingData.uid), 3000);
          if (!uSnap || !uSnap.exists()) {
            isGhost = true;
            console.log(`[CREATE_ACCOUNT] 3. GHOST MAPPING DETECTED for ${phone}. Overwriting it.`);
          }
        } catch (e) {
          return {
            success: false,
            user: null,
            error: "Conexão instável. Não foi possível validar o estado da conta. Tente novamente.",
          };
        }

        if (!isGhost) {
          return {
            success: false,
            user: null,
            error: "Este número de telefone já possui uma conta registada no sistema.",
          };
        }
      }
    }
    console.log("[CREATE_ACCOUNT] 3. Phone mapping check passed.");

    // Check pre-activations
    let subscriptionPlan = "none";
    let subscriptionStatus = "unsubscribed";
    let subscriptionExpiresAt = "";
    let subscriptionStartedAt = "";

    try {
      console.log("[CREATE_ACCOUNT] 4. Checking pre-activations...");
      const preActivationRef = doc(db, "pre_activations", phone);
      const preActivationSnap = await getDocWithTimeout(preActivationRef, 3000);
      if (preActivationSnap && preActivationSnap.exists()) {
        const preData = preActivationSnap.data();
        if (preData && !preData.activated) {
          const planId = preData.planId || "trimestral";
          const cleanPlanId = planId.toLowerCase().replace("plano_", "");

          const now = new Date();
          const expiryDate = calculatePlanExpiryDate(cleanPlanId, now);
          const expiresAt = expiryDate.toISOString();

          subscriptionPlan = planId;
          subscriptionStatus = cleanPlanId === "teste" ? "trial" : "active";
          subscriptionExpiresAt = expiresAt;
          subscriptionStartedAt = now.toISOString();

          await setDocWithTimeout(
            preActivationRef,
            {
              ...preData,
              activated: true,
              activatedAt: now.toISOString(),
              activatedUid: firebaseUid,
            },
            undefined,
            3000,
          );
          console.log("[CREATE_ACCOUNT] 4. Pre-activation applied successfully.");
        }
      }
    } catch (preErr) {
      console.error("[CREATE_ACCOUNT] 4. Error checking pre-activation:", preErr);
    }

    // 4. Generate permanent partnerCode for this user account based on shopName
    console.log("[CREATE_ACCOUNT] 5. Generating partner code...");
    let partnerCode = "";
    try {
      partnerCode = await generateShopBasedPartnerCode(
        shopName || fullName || "BANCA",
        firebaseUid,
      );
      console.log(`[CREATE_ACCOUNT] 5. Partner code generated: ${partnerCode}`);
    } catch (e) {
      console.error("[CREATE_ACCOUNT] 5. Failed to generate shop-based code:", e);
      const shopClean = normalizeShopNameForCode(shopName || fullName || "BANCA");
      partnerCode = `MB-${shopClean || "BANCA"}`;
    }

    // Ensure profile photo string isn't corrupting document size
    let safeAvatarPhoto = avatarPhoto || "";
    if (safeAvatarPhoto.length > 500000) {
      console.warn("[CREATE_ACCOUNT] Avatar photo is very large (>500KB), truncating for safety.");
      safeAvatarPhoto = "";
    }

    const cleanPin = sanitizePin(pin);
    logPinEvent("Registering Cloud Account with sanitized credential metadata", { phone });

    const userData: any = {
      fullName,
      shopName,
      phone,
      pin: cleanPin,
      onboardingAnswers: onboardingAnswers || {},
      country: country || "MZ",
      createdAt: new Date().toISOString(),
      avatarId: 1,
      avatarPhoto: safeAvatarPhoto,
      firebaseUid,
      subscriptionPlan,
      subscriptionStatus,
      subscriptionExpiresAt,
      subscriptionStartedAt,
      usedTestCode: false,
      partnerCode,
      partnerCodeAliases: Array.from(
        new Set([
          partnerCode,
          partnerCode.replace(/^MB-/, ""),
          (phone || "").replace(/[^0-9]/g, "").slice(-6)
            ? `MB-${(phone || "").replace(/[^0-9]/g, "").slice(-6)}`
            : "",
          (phone || "").replace(/[^0-9]/g, "").slice(-9)
            ? `MB-${(phone || "").replace(/[^0-9]/g, "").slice(-9)}`
            : "",
          (phone || "").replace(/[^0-9]/g, "").slice(-9) || "",
        ]),
      ).filter(Boolean),
      referredByPartnerCode: referredByPartnerCode || "",
      referredByPartnerUid: referredByPartnerUid || "",
      primaryColor: primaryColor || "cinza",
      theme: theme || "light",
      preferencesUpdatedAt: Date.now(),
      lilasBalance: 0,
      lilasTotalEarned: 0,
      lilasTotalSpent: 0,
      lilasCountry: country || "MZ",
      lilasUpdatedAt: Date.now(),
      updatedAt: Date.now(),
    };

    // Write user profile first with setDocWithTimeout
    console.log("[CREATE_ACCOUNT] 6. PROFILE_START: Writing users/" + firebaseUid);
    const userDocRefForWrite = doc(db, "users", firebaseUid);
    await setDocWithTimeout(userDocRefForWrite, userData, undefined, 4000);
    console.log("[CREATE_ACCOUNT] 6. PROFILE_SUCCESS");

    // Save partner code mapping in partner_codes collection for primary code and all aliases
    console.log("[CREATE_ACCOUNT] 7. Writing partner_codes/" + partnerCode);
    const partnerPayload = {
      uid: firebaseUid,
      partnerCode,
      phone,
      fullName,
      shopName,
      createdAt: new Date().toISOString(),
    };
    await setDocWithTimeout(
      doc(db, "partner_codes", partnerCode),
      partnerPayload,
      { merge: true },
      3000,
    );

    // Concurrently write alias mappings in partner_codes so friends can use aliases or digits
    const aliasesToWrite = (userData.partnerCodeAliases || []).filter(
      (a: string) => a !== partnerCode,
    );
    Promise.all(
      aliasesToWrite.map((alias: string) =>
        setDocWithTimeout(
          doc(db, "partner_codes", alias),
          partnerPayload,
          { merge: true },
          3000,
        ).catch(() => {}),
      ),
    ).catch(() => {});

    // Also register partner code with backend server registry for instant cross-device access
    try {
      fetch("/api/register-partner-code", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          partnerCode,
          uid: firebaseUid,
          phone,
          fullName,
          shopName,
          aliases: userData.partnerCodeAliases,
        }),
      }).catch(() => {});
    } catch (_) {}

    // Create referral document if referred by a partner
    if (referredByPartnerCode) {
      let partnerUidToUse = referredByPartnerUid || "";
      console.log("[CREATE_ACCOUNT] 8. Writing referrals/" + firebaseUid);

      const userCountry: "MZ" | "BR" = phone?.startsWith("+55") || country === "BR" ? "BR" : "MZ";
      let partnerCountry: "MZ" | "BR" = "MZ";
      try {
        const pSnap = await getDocWithTimeout(
          doc(db, "partner_codes", referredByPartnerCode),
          1500,
        );
        if (pSnap && pSnap.exists()) {
          const pData = pSnap.data();
          if (!partnerUidToUse && pData.uid) {
            partnerUidToUse = pData.uid;
          }
          partnerCountry = pData.phone?.startsWith("+55") || pData.country === "BR" ? "BR" : "MZ";
        }
      } catch (_) {}

      const isCrossBorder = partnerCountry !== userCountry;
      try {
        await setDocWithTimeout(
          doc(db, "referrals", firebaseUid),
          {
            id: firebaseUid,
            referredUid: firebaseUid,
            referredPhone: phone,
            referredName: fullName,
            referredShopName: shopName,
            referredCountry: userCountry,
            partnerUid: partnerUidToUse,
            partnerCode: referredByPartnerCode,
            partnerCountry,
            isCrossBorder,
            commissionEligible: true,
            status: "conta_criada",
            createdAt: new Date().toISOString(),
            firstSubscriptionPaid: false,
            totalRenewalsCount: 0,
            totalRewardsAmount: 0,
          },
          undefined,
          3000,
        );
      } catch (refErr) {
        console.warn("Could not write referral to firestore:", refErr);
      }

      // Also register referral in backend server registry for instant cross-device tracking
      try {
        fetch("/api/register-referral", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            partnerCode: referredByPartnerCode,
            partnerUid: partnerUidToUse,
            referredUid: firebaseUid,
            referredPhone: phone,
            referredName: fullName,
            referredShopName: shopName,
            referredCountry: userCountry,
            partnerCountry,
            isCrossBorder,
            commissionEligible: true,
          }),
        }).catch(() => {});
      } catch (_) {}
    }

    // Write phone mapping for all phone variations concurrently with timeout
    console.log("[CREATE_ACCOUNT] 9. Writing phone_mappings for all phone variations...");
    await Promise.all(
      getPhoneVariations(phone).map((pVar) =>
        setDocWithTimeout(
          doc(db, "phone_mappings", pVar),
          { uid: firebaseUid, pin: cleanPin, phone },
          { merge: true },
          3000,
        ),
      ),
    );
    console.log("[CREATE_ACCOUNT] 9. Phone mappings write completed.");

    // Create primary banca record
    console.log("[CREATE_ACCOUNT] 10. BANK_START: Writing bancas/banca-" + firebaseUid);
    const bancaId = `banca-${firebaseUid}`;
    const bancaData = {
      id: bancaId,
      name: shopName || "Minha Banca",
      ownerUid: firebaseUid,
      createdAt: new Date().toISOString(),
      country: country || "MZ",
    };
    await setDocWithTimeout(doc(db, "bancas", bancaId), bancaData, { merge: true }, 3000);
    try {
      await dexieDb.bancas.put(bancaData as any);
    } catch (bErr) {
      console.warn("Could not write primary banca locally:", bErr);
    }
    console.log("[CREATE_ACCOUNT] 10. BANK_SUCCESS");

    // 5. Save the profile locally in Dexie now that creation steps are complete
    console.log("[CREATE_ACCOUNT] 11. Saving local Dexie user record...");
    const newUserLocal: any = {
      fullName,
      shopName,
      phone,
      pin: cleanPin,
      onboardingAnswers: onboardingAnswers || {},
      country: (phone?.startsWith("+55") ? "BR" : country || "MZ") as "MZ" | "BR",
      createdAt: new Date(),
      avatarId: 1,
      avatarPhoto: safeAvatarPhoto,
      firebaseUid,
      subscriptionPlan,
      subscriptionStatus,
      subscriptionExpiresAt,
      subscriptionStartedAt,
      usedTestCode: false,
      partnerCode,
      referredByPartnerCode: referredByPartnerCode || "",
      referredByPartnerUid: referredByPartnerUid || "",
      primaryColor: primaryColor || "cinza",
      theme: theme || "light",
      preferencesUpdatedAt: Date.now(),
      updatedAt: Date.now(),
    };

    const localId = await dexieDb.users.add(newUserLocal);
    const finalLocalUser = { ...newUserLocal, id: localId };

    console.log(
      `[CREATE_ACCOUNT] 12. COMPLETE: Cloud account created & confirmed for ${phone} -> UID ${firebaseUid}`,
    );

    return { success: true, user: finalLocalUser };
  } catch (err: any) {
    console.error("[CREATE_ACCOUNT] ERROR in registerAccountInCloud:", err);
    return {
      success: false,
      user: null,
      error:
        err?.message ||
        "Erro de rede ou falha ao salvar dados na nuvem. Verifique a sua conexão com a internet.",
    };
  }
}

/**
 * Updates the user's PIN both locally (if available) and in Cloud Firestore (if online).
 * Now uses UID-based paths for absolute isolation.
 */
export async function updateUserPin(phone: string, newPin: string): Promise<boolean> {
  try {
    const cleanPin = sanitizePin(newPin);
    if (!cleanPin) return false;

    logPinEvent("Update User PIN Request", { phone, cleanPin, rawNewPin: newPin });

    const currentUid = auth.currentUser?.uid;

    // Resolve canonical UID for PIN updates to make sure we update the correct document
    let targetUid = currentUid || phone;
    try {
      const mappingRef = doc(db, "phone_mappings", phone);
      const mappingSnap = await getDocWithTimeout(mappingRef, 3000);
      if (mappingSnap && mappingSnap.exists()) {
        targetUid = mappingSnap.data().uid;
      }
    } catch (e) {
      console.warn("Could not resolve canonical UID for PIN update, using fallback:", e);
    }

    logPinEvent("Resolved Target UID for PIN Update", { phone, targetUid, currentUid });

    // 1. Update Firestore at targetUid path
    try {
      const userDocRef = doc(db, "users", targetUid);
      await setDoc(userDocRef, { pin: cleanPin }, { merge: true });
      logPinEvent("Firestore PIN Updated at targetUid", { targetUid, cleanPin });
    } catch (fsErr) {
      console.warn("Could not update PIN in Firestore (targetUid):", fsErr);
    }

    // Also update phone_mappings for all phone variations concurrently
    await Promise.all(
      getPhoneVariations(phone).map((pVar) =>
        setDoc(
          doc(db, "phone_mappings", pVar),
          { uid: targetUid, pin: cleanPin, phone },
          { merge: true },
        )
          .then(() => {
            logPinEvent("Firestore Phone Mapping PIN Updated", { phoneVar: pVar, cleanPin });
          })
          .catch(() => {}),
      ),
    );

    // Also update legacy phone path if different
    if (phone && phone !== targetUid) {
      try {
        const legacyDocRef = doc(db, "users", phone);
        await setDoc(legacyDocRef, { pin: cleanPin }, { merge: true });
        logPinEvent("Firestore PIN Updated at legacy phone path", { phone, cleanPin });
      } catch (legacyErr) {
        // Silently catch
      }
    }

    // Also update currentUid if different from targetUid
    if (currentUid && currentUid !== targetUid) {
      try {
        const currentDocRef = doc(db, "users", currentUid);
        await setDoc(currentDocRef, { pin: cleanPin }, { merge: true });
        logPinEvent("Firestore PIN Updated at currentUid", { currentUid, cleanPin });
      } catch (currErr) {
        // Silently catch
      }
    }

    // Update Firebase Auth password if currentUser exists
    if (auth.currentUser && auth.currentUser.email) {
      try {
        await updatePassword(auth.currentUser, `${cleanPin}mbmb`);
        logPinEvent("Firebase Auth Password Updated", { email: auth.currentUser.email });
      } catch (authPwErr) {
        console.warn("Could not update Auth password:", authPwErr);
      }
    }

    // 2. Update local Dexie
    const localUser = await dexieDb.users.where("phone").equals(phone).first();
    if (localUser) {
      await dexieDb.users.update(localUser.id!, { pin: cleanPin });
      logPinEvent("Local Dexie User PIN Updated", { userId: localUser.id, phone, cleanPin });
    }

    // 3. Trigger push notification
    fetch("/api/notify-event", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        eventName: "PIN_UPDATED",
        uid: targetUid,
      }),
    }).catch((e) => console.warn("Push notification for PIN update failed:", e));

    return true;
  } catch (err) {
    console.error("Error updating user PIN:", err);
    return false;
  }
}

// Robust Date parsers to handle ISO strings, raw JS Date, or Firestore Timestamps safely
export function parseDateSafe(val: any): Date {
  if (!val) return new Date();
  if (val instanceof Date) {
    return isNaN(val.getTime()) ? new Date() : val;
  }
  if (typeof val === "object") {
    if (typeof val.toDate === "function") {
      return val.toDate();
    }
    if (val.seconds !== undefined) {
      return new Date(val.seconds * 1000);
    }
  }
  const parsed = new Date(val);
  return isNaN(parsed.getTime()) ? new Date() : parsed;
}

export function parseDueDateSafe(val: any): Date | undefined {
  if (!val) return undefined;
  if (val instanceof Date) {
    return isNaN(val.getTime()) ? undefined : val;
  }
  if (typeof val === "object") {
    if (typeof val.toDate === "function") {
      return val.toDate();
    }
    if (val.seconds !== undefined) {
      return new Date(val.seconds * 1000);
    }
  }
  const parsed = new Date(val);
  return isNaN(parsed.getTime()) ? undefined : parsed;
}

export function parseUpdatedAtSafe(val: any): number {
  if (!val) return 0;
  if (typeof val === "number") return isNaN(val) ? 0 : val;
  if (typeof val === "object") {
    if (typeof val.toMillis === "function") return val.toMillis();
    if (typeof val.toDate === "function") return val.toDate().getTime();
    if (typeof val.seconds === "number") return val.seconds * 1000;
  }
  if (typeof val === "string") {
    const t = new Date(val).getTime();
    return isNaN(t) ? Number(val) || 0 : t;
  }
  return Number(val) || 0;
}

function formatDateToISO(val: any): string {
  if (!val) return new Date().toISOString();
  if (val instanceof Date) {
    return isNaN(val.getTime()) ? new Date().toISOString() : val.toISOString();
  }
  if (typeof val === "object") {
    if (typeof val.toDate === "function") {
      return val.toDate().toISOString();
    }
    if (val.seconds !== undefined) {
      return new Date(val.seconds * 1000).toISOString();
    }
  }
  try {
    const parsed = new Date(val);
    return isNaN(parsed.getTime()) ? new Date().toISOString() : parsed.toISOString();
  } catch (e) {
    return new Date().toISOString();
  }
}

/**
 * Safely updates the local synchronization checkpoint timestamp to prevent redundant cloud uploads.
 */
function updateLastSyncTime(ts: number) {
  try {
    const current = Number(safeLocalStorage.getItem("minha_banca_last_sync_time") || "0");
    if (ts > current) {
      safeLocalStorage.setItem("minha_banca_last_sync_time", String(ts));
    }
  } catch (e) {
    console.error("Failed to update lastSyncTime:", e);
  }
}

let isSyncingToCloud = false;

/**
 * Cloud Synchronization Engine
 * Uploads all local Dexie data to Cloud Firestore UID-path for absolute isolation.
 */
export async function syncDataToCloud(uid: string, isSilent = false): Promise<boolean> {
  if (isCloudWriteSuspended || isCloudQuotaCurrentlyExceeded()) {
    console.log("[Sync] Cloud sync bypassed: Cloud operations suspended due to quota limit.");
    return false;
  }
  if (isSyncingToCloud) {
    console.log("Sync deferred: Already syncing to cloud.");
    // Re-trigger sync in 2 seconds to capture any modifications during this sync
    setTimeout(() => {
      triggerCloudSync();
    }, 2000);
    return false;
  }

  isSyncingToCloud = true;
  try {
    if (!isSilent) {
      triggerProcessing("A guardar dados...", 4000, "info");
    }
    if (!auth.currentUser) {
      await ensureFirebaseAuth();
    }
    const currentAuthUid = auth.currentUser?.uid;

    if (!currentAuthUid) {
      console.warn("Skipping sync: No active authenticated Firebase user session.");
      isSyncingToCloud = false;
      return false;
    }

    // 1. Fetch local user profile strictly for the current session or auth UID
    let localUser: any = null;
    const savedUserStr = safeLocalStorage.getItem("minha_banca_user");
    if (savedUserStr) {
      try {
        const parsed = JSON.parse(savedUserStr);
        if (
          parsed?.firebaseUid &&
          (parsed.firebaseUid === currentAuthUid || parsed.firebaseUid === uid)
        ) {
          localUser = parsed;
        } else if (parsed?.phone) {
          localUser = await dexieDb.users.where("phone").equals(parsed.phone).first();
        }
      } catch (e) {}
    }
    if (!localUser && currentAuthUid) {
      localUser = await dexieDb.users.where("firebaseUid").equals(currentAuthUid).first();
    }
    if (!localUser && uid) {
      localUser = await dexieDb.users.where("firebaseUid").equals(uid).first();
    }

    if (!localUser) {
      console.warn("Sync aborted: No matching authenticated local user profile found to sync.");
      isSyncingToCloud = false;
      return false;
    }

    const canonicalUid = await getCanonicalUid(
      uid || localUser.firebaseUid || currentAuthUid || localUser.phone,
      localUser.phone,
    );
    const targetSyncUid = canonicalUid || currentAuthUid;

    // MANDATORY: Keep local user firebaseUid in sync with canonical UID
    if (localUser.firebaseUid !== targetSyncUid) {
      try {
        await dexieDb.users.update(localUser.id!, { firebaseUid: targetSyncUid });
        localUser.firebaseUid = targetSyncUid;
        console.log(`Linked local user with canonical UID: ${targetSyncUid}`);
      } catch (e) {
        console.warn("Failed to update local user firebaseUid in Dexie during sync:", e);
      }
    }

    // MANDATORY: Ensure phone-to-UID mapping exists for discovery on other devices
    if (
      localUser.phone &&
      targetSyncUid &&
      !targetSyncUid.startsWith("+") &&
      !targetSyncUid.startsWith("demo-uid-")
    ) {
      try {
        const phoneVars = getPhoneVariations(localUser.phone);
        await Promise.all(
          phoneVars.map(async (pVar) => {
            try {
              const existingSnap = await getDocWithTimeout(doc(db, "phone_mappings", pVar), 3000);
              const existingLinked = existingSnap?.data()?.uid;
              const uidToWrite =
                existingLinked && !existingLinked.startsWith("+") && isNaN(Number(existingLinked))
                  ? existingLinked
                  : targetSyncUid;
              await setDoc(
                doc(db, "phone_mappings", pVar),
                { uid: uidToWrite, phone: localUser.phone, pin: localUser.pin },
                { merge: true },
              );
            } catch (e) {}
          }),
        );
      } catch (err) {
        console.warn("Failed to update phone mapping (discovery index):", err);
      }

      // Workaround for Firestore rules requiring the phone in the current anonymous UID for admins
      if (auth.currentUser && auth.currentUser.uid !== targetSyncUid && isAdmin(localUser.phone)) {
        try {
          await setDoc(
            doc(db, "users", auth.currentUser.uid),
            { phone: localUser.phone },
            { merge: true },
          );
        } catch (err) {
          console.warn("Failed to sync anonymous uid for admin access:", err);
        }
      }
    }

    // Pre-calculate dirty/pending counts and total user stats to sync to Firestore for real-time admin indicators
    let dirtyProductsCount = 0;
    let dirtySalesCount = 0;
    let dirtyDebtsCount = 0;
    let dirtyHistoryCount = 0;
    let dirtyDocsCount = 0;

    let totalProductsCount = 0;
    let totalStockUnits = 0;
    let totalSalesCount = 0;
    let totalDebtsCount = 0;
    let totalSoldValue = 0;
    let totalAccumulatedProfit = 0;
    let lastSaleDateStr: string | undefined = undefined;
    let lastProductDateStr: string | undefined = undefined;
    let lastStockChangeAtNum: number | undefined = undefined;
    let lastDebtPaymentAtNum: number | undefined = undefined;
    let lastRealActivityAtNum: number | undefined = undefined;
    let lastRealActivityTypeStr: string | undefined = undefined;
    let lastRealActivityDescStr: string | undefined = undefined;
    let salesCount24hVal = 0;
    let salesCount7dVal = 0;
    let salesCount30dVal = 0;
    let activeDaysSet30d = new Set<string>();

    try {
      const nowMs = Date.now();
      const oneDayAgo = nowMs - 24 * 60 * 60 * 1000;
      const sevenDaysAgo = nowMs - 7 * 24 * 60 * 1000;
      const thirtyDaysAgo = nowMs - 30 * 24 * 60 * 1000;

      const localProductsPre = await dexieDb.products.toArray();
      const activeProdsPre = localProductsPre.filter((p) => !p.deleted);
      totalProductsCount = activeProdsPre.length;
      totalStockUnits = activeProdsPre.reduce((acc, p) => acc + (Number(p.quantity) || 0), 0);
      dirtyProductsCount = localProductsPre.filter(
        (p) => (p as any).syncStatus === "pending",
      ).length;

      const localSalesPre = await dexieDb.sales.toArray();
      totalSalesCount = localSalesPre.length;
      dirtySalesCount = localSalesPre.filter((s) => (s as any).syncStatus === "pending").length;

      const localDebtsPre = await dexieDb.debts.toArray();
      totalDebtsCount = localDebtsPre.length;
      dirtyDebtsCount = localDebtsPre.filter((d) => (d as any).syncStatus === "pending").length;

      const localHistoryPre = await dexieDb.history.toArray();
      dirtyHistoryCount = localHistoryPre.filter((h) => (h as any).syncStatus === "pending").length;

      const localDocsPre = await dexieDb.documents.toArray();
      dirtyDocsCount = localDocsPre.filter((d) => (d as any).syncStatus === "pending").length;

      // Calculate real total sales value, profit and last active dates
      localSalesPre.forEach((sale) => {
        totalSoldValue += sale.totalValue || 0;
        totalAccumulatedProfit += sale.profitAllocated || 0;
        if (sale.timestamp) {
          const sDate = new Date(sale.timestamp);
          const sMs = sDate.getTime();
          if (!isNaN(sMs)) {
            if (!lastSaleDateStr || sMs > new Date(lastSaleDateStr).getTime()) {
              lastSaleDateStr = sDate.toISOString();
            }
            if (sMs >= oneDayAgo) salesCount24hVal++;
            if (sMs >= sevenDaysAgo) salesCount7dVal++;
            if (sMs >= thirtyDaysAgo) {
              salesCount30dVal++;
              activeDaysSet30d.add(sDate.toISOString().slice(0, 10));
            }
            if (!lastRealActivityAtNum || sMs > lastRealActivityAtNum) {
              lastRealActivityAtNum = sMs;
              lastRealActivityTypeStr = "sale_completed";
              lastRealActivityDescStr = `Venda concluída de ${sale.totalValue || 0} MT`;
            }
          }
        }
      });

      localProductsPre.forEach((p) => {
        if (p.updatedAt) {
          const pMs = Number(p.updatedAt) || new Date(p.updatedAt).getTime();
          if (!isNaN(pMs)) {
            const pIso = new Date(pMs).toISOString();
            if (!lastProductDateStr || pMs > new Date(lastProductDateStr).getTime()) {
              lastProductDateStr = pIso;
            }
            if (!lastStockChangeAtNum || pMs > lastStockChangeAtNum) {
              lastStockChangeAtNum = pMs;
            }
            if (!lastRealActivityAtNum || pMs > lastRealActivityAtNum) {
              lastRealActivityAtNum = pMs;
              lastRealActivityTypeStr = p.deleted ? "product_deleted" : "product_updated";
              lastRealActivityDescStr = `Produto: ${p.name || "Artigo"}`;
            }
            if (pMs >= thirtyDaysAgo) {
              activeDaysSet30d.add(pIso.slice(0, 10));
            }
          }
        }
      });

      localDebtsPre.forEach((d) => {
        if (d.paymentHistory && d.paymentHistory.length > 0) {
          d.paymentHistory.forEach((ph) => {
            const phMs = new Date(ph.timestamp).getTime();
            if (!isNaN(phMs)) {
              if (!lastDebtPaymentAtNum || phMs > lastDebtPaymentAtNum) {
                lastDebtPaymentAtNum = phMs;
              }
              if (!lastRealActivityAtNum || phMs > lastRealActivityAtNum) {
                lastRealActivityAtNum = phMs;
                lastRealActivityTypeStr = "debt_paid";
                lastRealActivityDescStr = `Pagamento de dívida de ${(ph as any).amountPaid || (ph as any).amount || 0} MT`;
              }
              if (phMs >= thirtyDaysAgo) {
                activeDaysSet30d.add(new Date(phMs).toISOString().slice(0, 10));
              }
            }
          });
        }
        if (d.timestamp) {
          const dMs = new Date(d.timestamp).getTime();
          if (!isNaN(dMs) && (!lastRealActivityAtNum || dMs > lastRealActivityAtNum)) {
            lastRealActivityAtNum = dMs;
            lastRealActivityTypeStr = "debt_created";
            lastRealActivityDescStr = `Dívida de ${d.customerName || "Cliente"}`;
          }
        }
      });

      localHistoryPre.forEach((h) => {
        if (h.timestamp) {
          const hMs = new Date(h.timestamp).getTime();
          if (!isNaN(hMs)) {
            if (!lastRealActivityAtNum || hMs > lastRealActivityAtNum) {
              lastRealActivityAtNum = hMs;
              lastRealActivityTypeStr = h.type || "financial_movement";
              lastRealActivityDescStr = h.title || h.description || "Movimento financeiro";
            }
            if (hMs >= thirtyDaysAgo) {
              activeDaysSet30d.add(new Date(hMs).toISOString().slice(0, 10));
            }
          }
        }
      });
    } catch (e) {
      console.warn("Failed to calculate stats for sync payload:", e);
    }

    // Write profile to users/{uid} collection
    const userDocRef = doc(db, "users", targetSyncUid);

    // Read the current cloud document to check if there is an active subscription on the cloud
    let cloudSubscriptionPlan = "none";
    let cloudSubscriptionStatus = "expired";
    let cloudSubscriptionExpiresAt = "";
    let cloudUsedTestCode = false;
    let cloudAvatarPhoto = "";
    let cloudUpdatedAt = 0;
    let cloudDevicesList: any[] = [];

    let cloudUserObj: any = null;

    try {
      const userDocSnap = await getDocWithTimeout(userDocRef, 3000);
      if (userDocSnap && userDocSnap.exists()) {
        const cloudData = userDocSnap.data();
        cloudUserObj = cloudData;
        cloudSubscriptionPlan = cloudData.subscriptionPlan || "none";
        cloudSubscriptionStatus = cloudData.subscriptionStatus || "expired";
        cloudSubscriptionExpiresAt = cloudData.subscriptionExpiresAt || "";
        cloudUsedTestCode = cloudData.usedTestCode || false;
        cloudAvatarPhoto = cloudData.avatarPhoto || "";
        cloudUpdatedAt = Number(cloudData.updatedAt) || 0;
        cloudDevicesList = cloudData.devicesList || [];
      }
    } catch (e) {
      console.warn("Could not read existing user doc during sync:", e);
    }

    // Safeguard: NEVER overwrite real cloud data with 0s if local database is empty and cloud has data
    if (totalProductsCount === 0 && totalSalesCount === 0 && totalDebtsCount === 0) {
      if (
        cloudUserObj &&
        ((Number(cloudUserObj.productsCount) || 0) > 0 ||
          (Number(cloudUserObj.salesCount) || 0) > 0 ||
          (Number(cloudUserObj.totalSold) || 0) > 0)
      ) {
        console.warn(
          "[Sync Safeguard] Aborted sync: Local database is empty, but Cloud user has recorded items. Pulling from Cloud instead to protect data integrity.",
        );
        isSyncingToCloud = false;
        await pullDataFromCloud(targetSyncUid);
        return false;
      }
    }

    // RESOLVE SUBSCRIPTION: A valid subscription MUST remain active. We take the most authoritative/active state.
    let resolvedPlan = localUser.subscriptionPlan || "none";
    let resolvedStatus = localUser.subscriptionStatus || "expired";
    let resolvedExpiresAt = localUser.subscriptionExpiresAt || "";

    // ALWAYS resolve the stronger subscription state so that expiration date is NEVER decreased
    const resolved = resolveStrongerSubscription(
      localUser,
      cloudUserObj || {
        subscriptionPlan: cloudSubscriptionPlan,
        subscriptionStatus: cloudSubscriptionStatus,
        subscriptionExpiresAt: cloudSubscriptionExpiresAt,
      },
    );
    resolvedPlan = resolved.plan;
    resolvedStatus = resolved.status;
    resolvedExpiresAt = resolved.expiresAt;

    // If the resolved subscription state is different from local state, update local database immediately!
    if (
      resolvedPlan !== localUser.subscriptionPlan ||
      resolvedStatus !== localUser.subscriptionStatus ||
      resolvedExpiresAt !== localUser.subscriptionExpiresAt
    ) {
      console.log(
        "[Correção Assinatura] ATUALIZANDO DADOS! O estado final resolvido é diferente do local:",
        {
          antigo_plan: localUser.subscriptionPlan,
          novo_plan: resolvedPlan,
          antigo_status: localUser.subscriptionStatus,
          novo_status: resolvedStatus,
          antigo_expires: localUser.subscriptionExpiresAt,
          novo_expires: resolvedExpiresAt,
        },
      );
      localUser.subscriptionPlan = resolvedPlan;
      localUser.subscriptionStatus = resolvedStatus;
      localUser.subscriptionExpiresAt = resolvedExpiresAt;

      // Update locally in Dexie database
      try {
        await dexieDb.users.update(localUser.id!, {
          subscriptionPlan: resolvedPlan,
          subscriptionStatus: resolvedStatus,
          subscriptionExpiresAt: resolvedExpiresAt,
        });

        // Also update safeLocalStorage so state is immediately reflected in UI
        const savedUserStr = safeLocalStorage.getItem("minha_banca_user");
        if (savedUserStr) {
          const parsed = JSON.parse(savedUserStr);
          parsed.subscriptionPlan = resolvedPlan;
          parsed.subscriptionStatus = resolvedStatus;
          parsed.subscriptionExpiresAt = resolvedExpiresAt;
          safeLocalStorage.setItem("minha_banca_user", JSON.stringify(parsed));
        }
      } catch (e) {
        console.warn("Failed to update corrected local user:", e);
      }
    }

    const localUserUpdatedAt = Number((localUser as any).updatedAt) || Date.now();
    const hasDirtyCollections =
      dirtyProductsCount > 0 ||
      dirtySalesCount > 0 ||
      dirtyDebtsCount > 0 ||
      dirtyHistoryCount > 0 ||
      dirtyDocsCount > 0;
    const shouldWriteUserDoc = localUserUpdatedAt > cloudUpdatedAt || hasDirtyCollections;

    if (shouldWriteUserDoc) {
      const localMetrics = await dexieDb.metrics.get(1);
      const cloudProdsCount = Number(cloudUserObj?.productsCount) || 0;
      const cloudSalesCount = Number(cloudUserObj?.salesCount) || 0;
      const hasLocalData = totalProductsCount > 0 || totalSalesCount > 0;
      const isInitialSyncPending = !hasLocalData && (cloudProdsCount > 0 || cloudSalesCount > 0);

      const userPayload = {
        availableBalance: localMetrics
          ? localMetrics.availableBalance
          : isInitialSyncPending
            ? Number(cloudUserObj?.availableBalance || 0)
            : 0,
        fullName: localUser.fullName,
        shopName: localUser.shopName,
        phone: localUser.phone,
        pin: localUser.pin,
        country: localUser.phone?.startsWith("+55") ? "BR" : localUser.country || "MZ",
        avatarId: localUser.avatarId || 1,
        avatarPhoto: localUser.avatarPhoto || cloudAvatarPhoto || "",
        onboardingAnswers: localUser.onboardingAnswers || {},
        createdAt: formatDateToISO(localUser.createdAt),
        firebaseUid: targetSyncUid,
        blocked: localUser.blocked || false,
        blockedReason: localUser.blockedReason || "",
        subscriptionPlan: cloudUserObj?.subscriptionPlan || resolvedPlan,
        subscriptionStatus: cloudUserObj?.subscriptionStatus || resolvedStatus,
        subscriptionExpiresAt: cloudUserObj?.subscriptionExpiresAt || resolvedExpiresAt,
        isCancelled:
          cloudUserObj?.isCancelled !== undefined
            ? cloudUserObj.isCancelled
            : localUser.isCancelled || false,
        usedTestCode: localUser.usedTestCode || cloudUsedTestCode || false,
        ownerName: (localUser as any).ownerName || "",
        bancaPhone: (localUser as any).bancaPhone || "",
        bancaAddress: (localUser as any).bancaAddress || "",
        bancaTaxId: (localUser as any).bancaTaxId || "",
        receiptMessage: (localUser as any).receiptMessage || "",
        primaryColor:
          (localUser as any).primaryColor || (cloudUserObj as any)?.primaryColor || "cinza",
        theme: (localUser as any).theme || (cloudUserObj as any)?.theme || "light",
        preferencesUpdatedAt:
          Number((localUser as any).preferencesUpdatedAt) ||
          Number((cloudUserObj as any)?.preferencesUpdatedAt) ||
          localUserUpdatedAt,
        updatedAt: localUserUpdatedAt,
        pendingProductsCount: dirtyProductsCount,
        pendingSalesCount: dirtySalesCount,
        pendingDebtsCount: dirtyDebtsCount,
        pendingHistoryCount: dirtyHistoryCount,
        pendingDocumentsCount: dirtyDocsCount,
        productsCount: isInitialSyncPending ? cloudProdsCount : totalProductsCount,
        totalStockUnits: isInitialSyncPending
          ? Number(cloudUserObj?.totalStockUnits) || 0
          : totalStockUnits,
        salesCount: isInitialSyncPending ? cloudSalesCount : totalSalesCount,
        debtsCount: isInitialSyncPending ? Number(cloudUserObj?.debtsCount) || 0 : totalDebtsCount,
        totalSold: isInitialSyncPending ? Number(cloudUserObj?.totalSold) || 0 : totalSoldValue,
        accumulatedProfit: isInitialSyncPending
          ? Number(cloudUserObj?.accumulatedProfit) || 0
          : totalAccumulatedProfit,
        lastSaleDate: lastSaleDateStr || cloudUserObj?.lastSaleDate || "",
        lastProductDate: lastProductDateStr || cloudUserObj?.lastProductDate || "",
        lastStockChangeAt: lastStockChangeAtNum || cloudUserObj?.lastStockChangeAt || "",
        lastDebtPaymentAt: lastDebtPaymentAtNum || cloudUserObj?.lastDebtPaymentAt || "",
        lastRealActivityAt: lastRealActivityAtNum || cloudUserObj?.lastRealActivityAt || "",
        lastRealActivityType: lastRealActivityTypeStr || cloudUserObj?.lastRealActivityType || "",
        lastRealActivityDesc: lastRealActivityDescStr || cloudUserObj?.lastRealActivityDesc || "",
        salesCount24h: salesCount24hVal,
        salesCount7d: salesCount7dVal,
        salesCount30d: salesCount30dVal,
        activeDaysCount30d: activeDaysSet30d.size,
        lastSyncDevice: detectDeviceOrigin(),
        lastSyncAt: Date.now(),
        appVersion: getAppVersionInfo().version,
        appBuild: getAppVersionInfo().buildId,
        environment: getAppVersionInfo().environment,
        lastAppUpdateAt: getAppVersionInfo().lastUpdateFormatted,
        lastAppUpdateTimestamp: getAppVersionInfo().lastUpdateTimestamp,
      };

      // Manage connected devices (keep last 5 devices to avoid huge docs)
      const currentDeviceOrigin = detectDeviceOrigin();
      const currentAppVersion = getAppVersionInfo().version;
      const currentDeviceIdx = cloudDevicesList.findIndex(
        (d: any) => d.device === currentDeviceOrigin,
      );

      if (currentDeviceIdx >= 0) {
        cloudDevicesList[currentDeviceIdx].lastSync = Date.now();
        cloudDevicesList[currentDeviceIdx].appVersion = currentAppVersion;
        cloudDevicesList[currentDeviceIdx].appBuild = getAppVersionInfo().buildId;
        cloudDevicesList[currentDeviceIdx].environment = getAppVersionInfo().environment;
      } else {
        cloudDevicesList.push({
          device: currentDeviceOrigin,
          lastSync: Date.now(),
          appVersion: currentAppVersion,
          appBuild: getAppVersionInfo().buildId,
          environment: getAppVersionInfo().environment,
        });
      }

      // Sort by most recently synced and take max 5
      cloudDevicesList.sort((a, b) => (b.lastSync || 0) - (a.lastSync || 0));
      cloudDevicesList = cloudDevicesList.slice(0, 5);

      (userPayload as any).devicesList = cloudDevicesList;

      try {
        await setDoc(userDocRef, userPayload, { merge: true });
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `users/${targetSyncUid}`);
      }
    } else {
      console.log("[Sync] Skipped writing unchanged user profile to Cloud.");
    }

    // 2. Sync subcollections at UID-path

    // 2.0 First, process explicit pending deletions from the local queue to prevent any data loss
    const pendingDeletions = getPendingDeletions();
    if (pendingDeletions.length > 0) {
      console.log(
        `[Sync] Found ${pendingDeletions.length} pending local deletions to push to Cloud...`,
      );
      for (const del of pendingDeletions) {
        try {
          const docRef = doc(db, "users", targetSyncUid, del.collection, del.id);
          await deleteDoc(docRef);
          clearPendingDeletion(del.collection, del.id);
          console.log(
            `[Sync] Successfully pushed deletion of ${del.collection}/${del.id} to Cloud.`,
          );
        } catch (err) {
          console.warn(
            `[Sync] Failed to push deletion of ${del.collection}/${del.id} to Cloud (offline fallback):`,
            err,
          );
        }
      }
    }

    const lastSyncTime = Number(safeLocalStorage.getItem("minha_banca_last_sync_time") || "0");
    console.log(
      `[Sync] Initiating incremental sync for modifications after local checkpoint: ${lastSyncTime}`,
    );

    // Delegate the rest (collections and outbox) to the unified Sync Engine
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("trigger-cloud-sync-immediate"));
    }

    return true;
  } catch (error) {
    if (isOfflineError(error)) {
      console.info(
        "[Sync] Offline: sync to cloud deferred until online. Local data is protected in Dexie.",
      );
      return false;
    }
    if (isQuotaError(error)) {
      markCloudQuotaExceeded();
      console.warn("[Sync] Cloud quota reached during syncDataToCloud. Data is protected locally.");
      return false;
    }
    console.error("Error in syncDataToCloud:", error);
    return false;
  } finally {
    isSyncingToCloud = false;
  }
}

export async function triggerCloudSync() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("trigger-cloud-push-only"));
  }
}

export async function triggerCloudSyncImmediate(): Promise<boolean> {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("trigger-cloud-push-only"));
  }
  return true;
}

export async function pullDataFromCloud(_uid?: string, forceFull = true): Promise<boolean> {
  const pullStart = performance.now();
  const targetUid = _uid || auth.currentUser?.uid;
  try {
    if (targetUid && !targetUid.startsWith("demo-uid-")) {
      const { findAndMergeAuthoritativeUserProfile } = await import("./services/profileService");
      await findAndMergeAuthoritativeUserProfile(targetUid).catch((e) => {
        console.warn("[pullDataFromCloud] Profile restoration non-fatal:", e);
      });
    }
    const { executeSyncCycle } = await import("./services/syncEngine");
    const res = await executeSyncCycle(forceFull);
    const duration = Math.round(performance.now() - pullStart);
    logCloudPull({
      status: res.success ? "success" : "error",
      durationMs: duration,
      itemCount: res.pulledCount,
      targetUid,
      details: `Ciclo de sincronização (${duration}ms): Enviados ${res.pushedCount || 0}, Recebidos ${res.pulledCount || 0}`,
    }).catch(() => {});
    return res.success;
  } catch (err: any) {
    const duration = Math.round(performance.now() - pullStart);
    logCloudPull({
      status: "error",
      durationMs: duration,
      error: err?.message || String(err),
      targetUid,
      details: `Falha no ciclo de sincronização: ${err?.message || ""}`,
    }).catch(() => {});
    console.warn("[pullDataFromCloud] Execution error:", err);
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("trigger-cloud-sync"));
    }
    return false;
  }
}

export async function pullDataFromCloudIncrementally(_uid?: string): Promise<boolean> {
  return pullDataFromCloud(_uid, true);
}

// In App.tsx or syncEngine, we will add an event listener for these custom events
// to actually call executeSyncCycle().
// But wait, what about pushing the User profile?
// We can push the user profile right here!

let currentLiveSyncSessionId = 0;
interface ActiveSyncSession {
  sessionId: number;
  targetUid: string;
  unsubs: (() => void)[];
  isActive: boolean;
  refCount: number;
}
let activeLiveSyncSession: ActiveSyncSession | null = null;

export function stopLiveSync(expectedSessionId?: number, force = false) {
  if (!activeLiveSyncSession) return;
  // If a specific sessionId was requested, only stop if it matches the active session
  if (expectedSessionId !== undefined && activeLiveSyncSession.sessionId !== expectedSessionId) {
    return; // Superseded by a newer session, protect newer session's listeners!
  }

  if (!force && activeLiveSyncSession.refCount > 1) {
    activeLiveSyncSession.refCount--;
    console.log(
      `[LiveSync] Decremented refCount for session #${activeLiveSyncSession.sessionId} to ${activeLiveSyncSession.refCount}.`,
    );
    return;
  }

  console.log(`[LiveSync] Tearing down session #${activeLiveSyncSession.sessionId}.`);
  activeLiveSyncSession.isActive = false;
  activeLiveSyncSession.refCount = 0;
  const toClean = activeLiveSyncSession.unsubs;
  activeLiveSyncSession.unsubs = [];
  toClean.forEach((unsub) => {
    try {
      unsub();
    } catch (e) {}
  });
  activeLiveSyncSession = null;
}

export function isLiveSyncActiveForUid(uid: string): boolean {
  return (
    !!activeLiveSyncSession &&
    activeLiveSyncSession.isActive &&
    activeLiveSyncSession.targetUid === uid &&
    activeLiveSyncSession.unsubs.length > 0
  );
}

async function getSearchUidsFirebase(defaultUid: string): Promise<string[]> {
  try {
    const { getSearchUids } = await import("./services/syncEngine");
    return await getSearchUids(defaultUid);
  } catch (e) {
    const memberships = await dexieDb.memberships.toArray();
    const bancas = await dexieDb.bancas.toArray();
    const uids = new Set<string>();
    uids.add(defaultUid);
    if (auth.currentUser?.uid) uids.add(auth.currentUser.uid);
    memberships.forEach((m) => {
      if (m.addedByUid) uids.add(m.addedByUid);
    });
    bancas.forEach((b) => {
      if (b.ownerUid) uids.add(b.ownerUid);
    });
    return Array.from(uids).filter(Boolean);
  }
}

export async function startLiveSync(
  uid?: string,
  onUserUpdate?: (user: any) => void,
  onPermissionError?: (err: any) => void,
  forceReconnect = false,
): Promise<(() => void) | void> {
  const thisSessionId = ++currentLiveSyncSessionId;

  // 1. Resolve raw UID and phoneHint
  let rawUid = uid || auth.currentUser?.uid || "";
  let phoneHint: string | undefined = undefined;

  try {
    const saved = safeLocalStorage.getItem("minha_banca_user");
    if (saved) {
      const u = JSON.parse(saved);
      if (!rawUid && u.firebaseUid) rawUid = u.firebaseUid;
      if (u.phone) phoneHint = u.phone;
    }
  } catch (e) {}

  if (!rawUid && !phoneHint) {
    console.warn("[LiveSync] Cannot start live sync: no UID provided.");
    return;
  }

  // 2. Resolve canonical UID
  const targetUid = await getCanonicalUid(rawUid, phoneHint);

  // Guard against race condition: if another startLiveSync was invoked while awaiting canonicalUid, abort
  if (thisSessionId !== currentLiveSyncSessionId) {
    console.log(`[LiveSync] Session #${thisSessionId} superseded before canonical resolution.`);
    return;
  }

  if (!targetUid) {
    console.warn("[LiveSync] Cannot start live sync: canonical UID unresolved.");
    updateSyncState({ status: "error", lastError: "Canonical UID unresolved" });
    return;
  }

  logSyncInstrumentation("[SYNC_LIVE_START]", { targetUid, bancaId: `banca_${targetUid}` });
  updateSyncState({ status: "connecting", targetUid, bancaId: `banca_${targetUid}` });

  // Guard against redundant recreation: if already active for this exact UID, reuse existing listeners with refCount
  if (
    !forceReconnect &&
    activeLiveSyncSession &&
    activeLiveSyncSession.isActive &&
    activeLiveSyncSession.targetUid === targetUid &&
    activeLiveSyncSession.unsubs.length > 0
  ) {
    activeLiveSyncSession.refCount = (activeLiveSyncSession.refCount || 1) + 1;
    console.log(
      `[LiveSync] Listeners already actively connected for UID ${targetUid}. Reusing session #${activeLiveSyncSession.sessionId} (refCount: ${activeLiveSyncSession.refCount}).`,
    );
    logSyncInstrumentation("[SYNC_LISTENER_ACTIVE]", {
      targetUid,
      count: activeLiveSyncSession.unsubs.length,
      reused: true,
    });
    updateSyncState({
      status: "connected",
      targetUid,
      activeListenersCount: activeLiveSyncSession.unsubs.length,
    });
    const activeId = activeLiveSyncSession.sessionId;
    return () => {
      stopLiveSync(activeId);
    };
  }

  // Stop previous session cleanly
  stopLiveSync(undefined, true);

  const sessionRecord: ActiveSyncSession = {
    sessionId: thisSessionId,
    targetUid,
    unsubs: [],
    isActive: true,
    refCount: 1,
  };
  activeLiveSyncSession = sessionRecord;

  const registerUnsub = (unsub: () => void) => {
    if (sessionRecord.isActive) {
      sessionRecord.unsubs.push(unsub);
      updateSyncState({ activeListenersCount: sessionRecord.unsubs.length });
    } else {
      try {
        unsub();
      } catch (e) {}
    }
  };

  const targetBancaId = `banca_${targetUid}`;
  let active = true;

  const recordSnapshotTelemetry = (
    collectionName: string,
    snapshot: any,
    sUid: string,
    targetBanca?: string,
  ) => {
    try {
      const fromCache = snapshot.metadata?.fromCache ?? false;
      const hasPendingWrites = snapshot.metadata?.hasPendingWrites ?? false;
      let added = 0;
      let modified = 0;
      let removed = 0;
      const docIds: string[] = [];

      if (typeof snapshot.docChanges === "function") {
        const changes = snapshot.docChanges();
        for (const c of changes) {
          if (c.type === "added") added++;
          else if (c.type === "modified") modified++;
          else if (c.type === "removed") removed++;
          if (c.doc?.id && docIds.length < 8) {
            docIds.push(c.doc.id);
          }
        }
      }

      const listenerPath = `users/${sUid}/${collectionName}`;

      recordListenerUpdate(listenerPath, {
        collection: collectionName,
        path: listenerPath,
        lastEventAt: Date.now(),
        source: fromCache ? "CACHE" : "SERVER",
        docCount: snapshot.size !== undefined ? snapshot.size : 1,
        added,
        modified,
        removed,
        status: "active",
        error: null,
      });

      const now = Date.now();
      updateSyncState({
        download: {
          status: "listening",
          lastServerSnapshotTime: !fromCache ? now : undefined,
          lastCacheSnapshotTime: fromCache ? now : undefined,
          lastServerReadTime: !fromCache ? now : undefined,
        } as any,
        application: {
          lastAppliedTime: now,
        } as any,
      });

      logSyncInstrumentation("[SYNC_SNAPSHOT_RECEIVED]", {
        collectionName,
        path: listenerPath,
        size: snapshot.size,
        added,
        modified,
        removed,
        fromCache,
      });

      logFirestoreSnapshot({
        collectionName,
        fromCache,
        hasPendingWrites,
        size: snapshot.size !== undefined ? snapshot.size : 1,
        changeTypes: { added, modified, removed },
        docIds,
        targetUid: sUid,
        bancaId: targetBanca,
      }).catch(() => {});
    } catch (e) {}
  };

  const handleSnapshotError = (name: string, path: string, err: any) => {
    logSyncInstrumentation("[SYNC_LISTENER_ERROR]", {
      path,
      name,
      error: err?.message || String(err),
    });
    recordListenerUpdate(path, {
      collection: name,
      path,
      status: "error",
      error: err?.message || String(err),
    });
    if (!isOfflineError(err)) {
      console.warn(`[LiveSync] Error in ${name} snapshot (${path}):`, err);
      logFirestoreResponse({
        collectionName: name,
        docId: "*",
        operation: "snapshot",
        status: "error",
        error: err?.message || String(err),
        errorCode: err?.code,
        targetUid,
      }).catch(() => {});
      if (err?.code === "permission-denied" || String(err?.message).includes("permission")) {
        updateSyncState({ status: "error", lastError: `Permission denied on ${path}` });
        if (onPermissionError) {
          onPermissionError(err);
        }
      }
    } else {
      updateSyncState({ status: "offline" });
    }
  };

  const uidsToSync = await getSearchUidsFirebase(targetUid);

  if (thisSessionId !== currentLiveSyncSessionId || !sessionRecord.isActive) {
    console.log(
      `[LiveSync] Session #${thisSessionId} superseded during search UIDs resolution. Tearing down.`,
    );
    sessionRecord.isActive = false;
    sessionRecord.unsubs.forEach((u) => {
      try {
        u();
      } catch (e) {}
    });
    sessionRecord.unsubs = [];
    return;
  }

  if (onUserUpdate) {
    const userDocRef = doc(db, "users", targetUid);
    const unsub_user = onSnapshot(
      userDocRef,
      async (docSnap) => {
        if (!active || !sessionRecord.isActive || thisSessionId !== currentLiveSyncSessionId)
          return;
        recordSnapshotTelemetry(
          "users",
          { size: docSnap.exists() ? 1 : 0, metadata: docSnap.metadata, docChanges: () => [] },
          targetUid,
        );
        if (docSnap.metadata.hasPendingWrites) return;
        if (docSnap.exists() && onUserUpdate) {
          if (!active || !sessionRecord.isActive || thisSessionId !== currentLiveSyncSessionId)
            return;
          const cloudData = docSnap.data();

          // Fetch current local user to prevent wiping valid fields (like avatarPhoto, fullName) with partial cloud doc
          let currentLocal: any = null;
          try {
            const savedStr = safeLocalStorage.getItem("minha_banca_user");
            if (savedStr) currentLocal = JSON.parse(savedStr);
          } catch (e) {}

          if (!currentLocal) {
            try {
              currentLocal =
                (await dexieDb.users.where("firebaseUid").equals(targetUid).first()) ||
                (await dexieDb.users.toCollection().first());
            } catch (e) {}
          }

          const { mergeUserDataSafely } = await import("./services/profileService");
          const safeMergedUser = mergeUserDataSafely(currentLocal, cloudData);

          onUserUpdate(safeMergedUser);

          try {
            const localUser = await dexieDb.users.toCollection().first();
            if (localUser && localUser.id) {
              safeMergedUser.id = localUser.id;
              await dexieDb.users.update(localUser.id, safeMergedUser as any);
            } else {
              const newId = await dexieDb.users.put({ ...safeMergedUser, id: 1 } as any);
              safeMergedUser.id = Number(newId);
            }
            safeLocalStorage.setItem("minha_banca_user", JSON.stringify(safeMergedUser));
          } catch (e) {
            console.warn("[LiveSync] Dexie safe update non-fatal:", e);
          }
        }
      },
      (err) => handleSnapshotError("users", targetUid, err),
    );
    registerUnsub(unsub_user);
  }

  uidsToSync.forEach((sUid) => {
    const productsCol = collection(db, "users", sUid, "products");
    const unsub_products = onSnapshot(
      productsCol,
      async (snapshot) => {
        if (!active || !sessionRecord.isActive || thisSessionId !== currentLiveSyncSessionId)
          return;
        recordSnapshotTelemetry("products", snapshot, sUid, targetBancaId);
        setLiveSyncingFromCloud(true);
        try {
          const toPut: any[] = [];
          const toDelete: number[] = [];
          const pendingOps = await dexieDb.outbox.where("collection").equals("products").toArray();
          const pendingDocIds = new Set(
            pendingOps
              .filter(
                (op) =>
                  op.state === "PENDING" ||
                  op.state === "IN_FLIGHT" ||
                  op.state === "RETRYABLE_ERROR",
              )
              .map((op) => String(op.docId)),
          );

          for (const change of snapshot.docChanges()) {
            if (change.doc.metadata.hasPendingWrites) continue;
            const data = change.doc.data();

            // Check if an existing local record already corresponds to this docId or id
            let localRecord = await dexieDb.products.where("docId").equals(change.doc.id).first();
            if (!localRecord && data.id) {
              localRecord = await dexieDb.products.get(Number(data.id));
            }
            const defaultIdNum = parseRecordId(data.id || change.doc.id, false) as number;
            const idNum = localRecord && localRecord.id ? localRecord.id : defaultIdNum;
            if (!idNum) continue;
            const idKey = String(idNum);
            const cloudUpdatedAt = parseUpdatedAtSafe(data.updatedAt);

            if (change.type === "removed") {
              const hasPendingOutbox = pendingDocIds.has(idKey);
              if (hasPendingOutbox) {
                if (localRecord && (localRecord as any).syncStatus === "pending") continue;
              }
              toDelete.push(idNum);
            } else {
              const hasPendingOutbox = pendingDocIds.has(idKey);
              if (
                hasPendingOutbox &&
                localRecord &&
                (localRecord as any).syncStatus === "pending"
              ) {
                const localUpdatedAt = parseUpdatedAtSafe((localRecord as any).updatedAt);
                if (localUpdatedAt > cloudUpdatedAt && cloudUpdatedAt > 0) continue;
              }

              const cloudQty = Number(data.quantity) || 0;
              const cloudSell = Number(data.sellingPrice) || 0;
              const cloudBuy = Number(data.purchasePrice) || 0;
              const cloudName = String(data.name || "").trim();

              if (
                localRecord &&
                (localRecord as any).syncStatus === "synced" &&
                Number(localRecord.quantity) === cloudQty &&
                Number(localRecord.sellingPrice) === cloudSell &&
                Number(localRecord.purchasePrice) === cloudBuy &&
                String(localRecord.name || "").trim() === cloudName &&
                String(localRecord.bancaId || "") === String(data.bancaId || targetBancaId || "") &&
                Boolean(localRecord.deleted) === Boolean(data.deleted)
              ) {
                continue;
              }

              const record: any = { ...data };
              if (data.timestamp) record.timestamp = parseDateSafe(data.timestamp);
              if (data.dueDate) record.dueDate = parseDueDateSafe(data.dueDate);
              if (data.deletedAt) {
                const d = parseDateSafe(data.deletedAt);
                record.deletedAt = isNaN(d.getTime()) ? undefined : d.getTime();
              }
              if (data.settledAt) record.settledAt = parseDueDateSafe(data.settledAt);
              record.quantity = cloudQty;
              record.purchasePrice = cloudBuy;
              record.sellingPrice = cloudSell;
              record.name = cloudName || localRecord?.name || "";
              record.bancaId = data.bancaId || targetBancaId;
              record.syncStatus = "synced";
              record.updatedAt = cloudUpdatedAt || Date.now();

              toPut.push({ ...record, id: idNum, _isCloudWrite: true });
              if (cloudUpdatedAt) updateLastSyncTime(cloudUpdatedAt);
            }
          }
          if (toDelete.length > 0) await dexieDb.products.bulkDelete(toDelete);
          if (toPut.length > 0) await dexieDb.products.bulkPut(toPut as any);
          if (toDelete.length > 0 || toPut.length > 0) {
            invalidateLiveQueryCache();
            if (typeof window !== "undefined") {
              window.dispatchEvent(
                new CustomEvent("dexie-sync-completed", {
                  detail: { collection: "products", count: toPut.length + toDelete.length },
                }),
              );
            }
            recalculateFinancialMetrics().catch((err) =>
              console.warn("[LiveSync] Metrics recalc non-fatal:", err),
            );
          }
        } catch (e) {
          console.error("Error in products snapshot:", e);
        } finally {
          setLiveSyncingFromCloud(false);
        }
      },
      (err) => handleSnapshotError("products", `users/${sUid}/products`, err),
    );
    registerUnsub(unsub_products);
  });

  uidsToSync.forEach((sUid) => {
    const salesCol = collection(db, "users", sUid, "sales");
    const unsub_sales = onSnapshot(
      salesCol,
      async (snapshot) => {
        if (!active || !sessionRecord.isActive || thisSessionId !== currentLiveSyncSessionId)
          return;
        recordSnapshotTelemetry("sales", snapshot, sUid, targetBancaId);
        if (snapshot.docChanges().some((c) => !c.doc.metadata.hasPendingWrites)) {
          console.log("[SALE_PULL_SNAPSHOT]", {
            sUid,
            size: snapshot.size,
            changes: snapshot
              .docChanges()
              .map((c) => ({
                type: c.type,
                id: c.doc.id,
                pending: c.doc.metadata.hasPendingWrites,
              })),
          });
        }
        setLiveSyncingFromCloud(true);
        try {
          const toPut: any[] = [];
          const toDelete: number[] = [];
          const pendingOps = await dexieDb.outbox.where("collection").equals("sales").toArray();
          const pendingDocIds = new Set(
            pendingOps
              .filter(
                (op) =>
                  op.state === "PENDING" ||
                  op.state === "IN_FLIGHT" ||
                  op.state === "RETRYABLE_ERROR",
              )
              .map((op) => String(op.docId)),
          );

          for (const change of snapshot.docChanges()) {
            if (change.doc.metadata.hasPendingWrites) continue;
            const data = change.doc.data();
            const idNum = parseRecordId(data.id || change.doc.id, false) as number;
            if (!idNum) continue;
            const idKey = String(idNum);
            const cloudUpdatedAt = parseUpdatedAtSafe(data.updatedAt);

            if (change.type === "removed") {
              const hasPendingOutbox = pendingDocIds.has(idKey);
              if (hasPendingOutbox) {
                const localRecord = await dexieDb.sales.get(idNum);
                if (localRecord && (localRecord as any).syncStatus === "pending") continue;
              }
              toDelete.push(idNum);
            } else {
              const localRecord = await dexieDb.sales.get(idNum);
              const hasPendingOutbox = pendingDocIds.has(idKey);
              if (
                hasPendingOutbox &&
                localRecord &&
                (localRecord as any).syncStatus === "pending"
              ) {
                const localUpdatedAt = parseUpdatedAtSafe((localRecord as any).updatedAt);
                if (localUpdatedAt > cloudUpdatedAt && cloudUpdatedAt > 0) continue;
              }

              const cloudTotal = Number(data.totalValue ?? data.total ?? data.amountPaid ?? 0);
              const cloudPaid = Number(data.amountPaid) || 0;

              if (
                localRecord &&
                (localRecord as any).syncStatus === "synced" &&
                Number(localRecord.totalValue || 0) === cloudTotal &&
                Number(localRecord.amountPaid || 0) === cloudPaid &&
                String(localRecord.status || "") === String(data.status || "") &&
                String(localRecord.bancaId || "") === String(data.bancaId || targetBancaId || "") &&
                Boolean(localRecord.deleted) === Boolean(data.deleted)
              ) {
                continue;
              }

              const record: any = { ...data };
              if (data.timestamp) record.timestamp = parseDateSafe(data.timestamp);
              if (data.dueDate) record.dueDate = parseDueDateSafe(data.dueDate);
              if (data.deletedAt) {
                const d = parseDateSafe(data.deletedAt);
                record.deletedAt = isNaN(d.getTime()) ? undefined : d.getTime();
              }
              if (data.settledAt) record.settledAt = parseDueDateSafe(data.settledAt);
              record.bancaId = data.bancaId || targetBancaId;
              record.syncStatus = "synced";
              record.updatedAt = cloudUpdatedAt || Date.now();

              toPut.push({ ...record, id: idNum, _isCloudWrite: true });
              if (cloudUpdatedAt) updateLastSyncTime(cloudUpdatedAt);
            }
          }
          if (toDelete.length > 0) await dexieDb.sales.bulkDelete(toDelete);
          if (toPut.length > 0) await dexieDb.sales.bulkPut(toPut as any);
          if (toDelete.length > 0 || toPut.length > 0) {
            invalidateLiveQueryCache();
            if (typeof window !== "undefined") {
              window.dispatchEvent(
                new CustomEvent("dexie-sync-completed", {
                  detail: { collection: "sales", count: toPut.length + toDelete.length },
                }),
              );
            }
            recalculateFinancialMetrics().catch((err) =>
              console.warn("[LiveSync] Metrics recalc non-fatal:", err),
            );
          }
        } catch (e) {
          console.error("Error in sales snapshot:", e);
        } finally {
          setLiveSyncingFromCloud(false);
        }
      },
      (err) => handleSnapshotError("sales", `users/${sUid}/sales`, err),
    );
    registerUnsub(unsub_sales);
  });

  uidsToSync.forEach((sUid) => {
    const debtsCol = collection(db, "users", sUid, "debts");
    const unsub_debts = onSnapshot(
      debtsCol,
      async (snapshot) => {
        if (!active || !sessionRecord.isActive || thisSessionId !== currentLiveSyncSessionId)
          return;
        recordSnapshotTelemetry("debts", snapshot, sUid, targetBancaId);
        setLiveSyncingFromCloud(true);
        try {
          const toPut: any[] = [];
          const toDelete: number[] = [];
          const pendingOps = await dexieDb.outbox.where("collection").equals("debts").toArray();
          const pendingDocIds = new Set(
            pendingOps
              .filter(
                (op) =>
                  op.state === "PENDING" ||
                  op.state === "IN_FLIGHT" ||
                  op.state === "RETRYABLE_ERROR",
              )
              .map((op) => String(op.docId)),
          );

          for (const change of snapshot.docChanges()) {
            if (change.doc.metadata.hasPendingWrites) continue;
            const data = change.doc.data();
            const idNum = parseRecordId(data.id || change.doc.id, false) as number;
            if (!idNum) continue;
            const idKey = String(idNum);
            const cloudUpdatedAt = parseUpdatedAtSafe(data.updatedAt);

            if (change.type === "removed") {
              const hasPendingOutbox = pendingDocIds.has(idKey);
              if (hasPendingOutbox) {
                const localRecord = await dexieDb.debts.get(idNum);
                if (localRecord && (localRecord as any).syncStatus === "pending") continue;
              }
              toDelete.push(idNum);
            } else {
              const localRecord = await dexieDb.debts.get(idNum);
              const hasPendingOutbox = pendingDocIds.has(idKey);
              if (
                hasPendingOutbox &&
                localRecord &&
                (localRecord as any).syncStatus === "pending"
              ) {
                const localUpdatedAt = parseUpdatedAtSafe((localRecord as any).updatedAt);
                if (localUpdatedAt > cloudUpdatedAt && cloudUpdatedAt > 0) continue;
              }

              const cloudPayments = Array.isArray(data.paymentHistory) ? data.paymentHistory : [];
              const localPayments = localRecord ? localRecord.paymentHistory || [] : [];

              const cloudTotal = Number(data.totalAmount) || 0;
              const cloudPaid = Number(data.amountPaid) || 0;
              const cloudStatus =
                data.status === "paid" ||
                data.status === "settled" ||
                cloudPaid >= cloudTotal - 0.01
                  ? "paid"
                  : "pending";

              if (
                localRecord &&
                (localRecord as any).syncStatus === "synced" &&
                Number(localRecord.totalAmount || 0) === cloudTotal &&
                Number(localRecord.amountPaid || 0) === cloudPaid &&
                (localRecord.status || "pending") === cloudStatus &&
                localPayments.length === cloudPayments.length &&
                String(localRecord.bancaId || "") === String(data.bancaId || targetBancaId || "") &&
                Boolean(localRecord.deleted) === Boolean(data.deleted)
              ) {
                continue;
              }

              // Merging payment histories preserving any offline local payments
              const mergedPayments = mergePaymentHistories(cloudPayments, localPayments);
              const totalPaid = roundAmount(
                Math.max(
                  cloudPaid,
                  mergedPayments.reduce((acc, p) => acc + (Number(p.amountPaid) || 0), 0),
                ),
              );
              const totalDebt = cloudTotal > 0 ? cloudTotal : Number(localRecord?.totalAmount || 0);

              const localItems = Array.isArray(localRecord?.items) ? localRecord.items : [];
              const cloudItems = Array.isArray(data.items) ? data.items : [];
              let mergedItems = localItems;
              if (localItems.length > 0 || cloudItems.length > 0) {
                const itemMap = new Map<any, any>();
                localItems.forEach((it: any) => itemMap.set(it.productId || it.name, { ...it }));
                cloudItems.forEach((it: any) => {
                  const k = it.productId || it.name;
                  if (itemMap.has(k)) {
                    const existing = itemMap.get(k);
                    existing.quantity = Math.max(
                      Number(existing.quantity) || 0,
                      Number(it.quantity) || 0,
                    );
                  } else {
                    itemMap.set(k, { ...it });
                  }
                });
                mergedItems = Array.from(itemMap.values());
              }

              const record: any = { ...(localRecord || {}), ...data };
              if (data.timestamp) record.timestamp = parseDateSafe(data.timestamp);
              if (data.dueDate) record.dueDate = parseDueDateSafe(data.dueDate);
              if (data.deletedAt) {
                const d = parseDateSafe(data.deletedAt);
                record.deletedAt = isNaN(d.getTime()) ? undefined : d.getTime();
              }

              record.paymentHistory = mergedPayments;
              record.totalAmount = totalDebt;
              record.items = mergedItems;

              const isPaid =
                data.status === "paid" ||
                data.status === "settled" ||
                (totalDebt > 0 && totalPaid >= totalDebt - 0.01) ||
                cloudPaid >= totalDebt - 0.01;
              if (isPaid) {
                record.status = "paid";
                record.amountPaid = Math.max(totalDebt, totalPaid, cloudPaid);
                record.settledAt =
                  parseDueDateSafe(data.settledAt) || localRecord?.settledAt || new Date();
                record.paidAt =
                  parseDueDateSafe(data.paidAt) || localRecord?.paidAt || record.settledAt;
              } else {
                record.status = "pending";
                record.amountPaid = totalPaid;
                record.settledAt = undefined;
              }

              record.bancaId = data.bancaId || targetBancaId;
              record.syncStatus = "synced";
              record.updatedAt = cloudUpdatedAt || Date.now();

              toPut.push({ ...record, id: idNum, _isCloudWrite: true });
              if (cloudUpdatedAt) updateLastSyncTime(cloudUpdatedAt);
            }
          }
          if (toDelete.length > 0) await dexieDb.debts.bulkDelete(toDelete);
          if (toPut.length > 0) await dexieDb.debts.bulkPut(toPut as any);
          if (toDelete.length > 0 || toPut.length > 0) {
            invalidateLiveQueryCache();
            if (typeof window !== "undefined") {
              window.dispatchEvent(
                new CustomEvent("dexie-sync-completed", {
                  detail: { collection: "debts", count: toPut.length + toDelete.length },
                }),
              );
            }
            recalculateFinancialMetrics().catch((err) =>
              console.warn("[LiveSync] Metrics recalc non-fatal:", err),
            );
          }
        } catch (e) {
          console.error("Error in debts snapshot:", e);
        } finally {
          setLiveSyncingFromCloud(false);
        }
      },
      (err) => handleSnapshotError("debts", `users/${sUid}/debts`, err),
    );
    registerUnsub(unsub_debts);
  });

  uidsToSync.forEach((sUid) => {
    const historyCol = collection(db, "users", sUid, "history");
    const unsub_history = onSnapshot(
      historyCol,
      async (snapshot) => {
        if (!active || !sessionRecord.isActive || thisSessionId !== currentLiveSyncSessionId)
          return;
        recordSnapshotTelemetry("history", snapshot, sUid, targetBancaId);
        setLiveSyncingFromCloud(true);
        try {
          const toPut: any[] = [];
          const toDelete: number[] = [];
          const pendingOps = await dexieDb.outbox.where("collection").equals("history").toArray();
          const pendingDocIds = new Set(
            pendingOps
              .filter(
                (op) =>
                  op.state === "PENDING" ||
                  op.state === "IN_FLIGHT" ||
                  op.state === "RETRYABLE_ERROR",
              )
              .map((op) => String(op.docId)),
          );

          for (const change of snapshot.docChanges()) {
            if (change.doc.metadata.hasPendingWrites) continue;
            const data = change.doc.data();
            const idNum = parseRecordId(data.id || change.doc.id, false) as number;
            if (!idNum) continue;
            const idKey = String(idNum);
            const cloudUpdatedAt = parseUpdatedAtSafe(data.updatedAt);

            if (change.type === "removed") {
              const hasPendingOutbox = pendingDocIds.has(idKey);
              if (hasPendingOutbox) {
                const localRecord = await dexieDb.history.get(idNum);
                if (localRecord && (localRecord as any).syncStatus === "pending") continue;
              }
              toDelete.push(idNum);
            } else {
              const localRecord = await dexieDb.history.get(idNum);
              const hasPendingOutbox = pendingDocIds.has(idKey);
              if (
                hasPendingOutbox &&
                localRecord &&
                (localRecord as any).syncStatus === "pending"
              ) {
                const localUpdatedAt = parseUpdatedAtSafe((localRecord as any).updatedAt);
                if (localUpdatedAt > cloudUpdatedAt && cloudUpdatedAt > 0) continue;
              }

              if (
                localRecord &&
                (localRecord as any).syncStatus === "synced" &&
                Number(localRecord.amount || 0) === (Number(data.amount) || 0) &&
                String(localRecord.title || "") === String(data.title || "") &&
                String(localRecord.bancaId || "") === String(data.bancaId || targetBancaId || "") &&
                Boolean((localRecord as any).deleted) === Boolean(data.deleted)
              ) {
                continue;
              }

              const record: any = { ...data };
              if (data.timestamp) record.timestamp = parseDateSafe(data.timestamp);
              if (data.dueDate) record.dueDate = parseDueDateSafe(data.dueDate);
              if (data.deletedAt) {
                const d = parseDateSafe(data.deletedAt);
                record.deletedAt = isNaN(d.getTime()) ? undefined : d.getTime();
              }
              if (data.settledAt) record.settledAt = parseDueDateSafe(data.settledAt);
              record.bancaId = data.bancaId || targetBancaId;
              record.syncStatus = "synced";
              record.updatedAt = cloudUpdatedAt || Date.now();

              toPut.push({ ...record, id: idNum, _isCloudWrite: true });
              if (cloudUpdatedAt) updateLastSyncTime(cloudUpdatedAt);
            }
          }
          if (toDelete.length > 0) await dexieDb.history.bulkDelete(toDelete);
          if (toPut.length > 0) await dexieDb.history.bulkPut(toPut as any);
          if (toDelete.length > 0 || toPut.length > 0) {
            invalidateLiveQueryCache();
            if (typeof window !== "undefined") {
              window.dispatchEvent(
                new CustomEvent("dexie-sync-completed", {
                  detail: { collection: "history", count: toPut.length + toDelete.length },
                }),
              );
            }
            recalculateFinancialMetrics().catch((err) =>
              console.warn("[LiveSync] Metrics recalc non-fatal:", err),
            );
          }
        } catch (e) {
          console.error("Error in history snapshot:", e);
        } finally {
          setLiveSyncingFromCloud(false);
        }
      },
      (err) => handleSnapshotError("history", `users/${sUid}/history`, err),
    );
    registerUnsub(unsub_history);
  });

  uidsToSync.forEach((sUid) => {
    const documentsCol = collection(db, "users", sUid, "documents");
    const unsub_documents = onSnapshot(
      documentsCol,
      async (snapshot) => {
        if (!active || !sessionRecord.isActive || thisSessionId !== currentLiveSyncSessionId)
          return;
        recordSnapshotTelemetry("documents", snapshot, sUid, targetBancaId);
        setLiveSyncingFromCloud(true);
        try {
          const toPut: any[] = [];
          const toDelete: number[] = [];
          for (const change of snapshot.docChanges()) {
            const data = change.doc.data();
            const idNum = parseRecordId(data.id || change.doc.id, false) as number;
            if (!idNum) continue;

            if (change.type === "removed") {
              const hasPendingOutbox = await dexieDb.outbox
                .where("docId")
                .equals(String(idNum))
                .filter(
                  (op) =>
                    op.collection === "documents" &&
                    (op.state === "PENDING" || op.state === "IN_FLIGHT"),
                )
                .count();
              if (hasPendingOutbox > 0) continue;
              toDelete.push(idNum);
            } else {
              const localRecord = await dexieDb.documents.get(idNum);
              if (localRecord) {
                const hasPendingOutbox = await dexieDb.outbox
                  .where("docId")
                  .equals(String(idNum))
                  .filter(
                    (op) =>
                      op.collection === "documents" &&
                      (op.state === "PENDING" || op.state === "IN_FLIGHT"),
                  )
                  .count();
                if (hasPendingOutbox > 0) continue;
              }
              const cloudUpdatedAt = parseUpdatedAtSafe(data.updatedAt);

              const record: any = { ...data };
              if (data.timestamp) record.timestamp = parseDateSafe(data.timestamp);
              if (data.dueDate) record.dueDate = parseDueDateSafe(data.dueDate);
              if (data.deletedAt) {
                const d = parseDateSafe(data.deletedAt);
                record.deletedAt = isNaN(d.getTime()) ? undefined : d.getTime();
              }
              if (data.settledAt) record.settledAt = parseDueDateSafe(data.settledAt);
              record.bancaId = data.bancaId || targetBancaId;
              record.syncStatus = "synced";
              record.updatedAt = cloudUpdatedAt || Date.now();

              toPut.push({ ...record, id: idNum, _isCloudWrite: true });
              if (cloudUpdatedAt) updateLastSyncTime(cloudUpdatedAt);
            }
          }
          if (toDelete.length > 0) await dexieDb.documents.bulkDelete(toDelete);
          if (toPut.length > 0) await dexieDb.documents.bulkPut(toPut as any);
          if (toDelete.length > 0 || toPut.length > 0) {
            invalidateLiveQueryCache();
            if (typeof window !== "undefined") {
              window.dispatchEvent(
                new CustomEvent("dexie-sync-completed", {
                  detail: { collection: "documents", count: toPut.length + toDelete.length },
                }),
              );
            }
            recalculateFinancialMetrics().catch((err) =>
              console.warn("[LiveSync] Metrics recalc non-fatal:", err),
            );
          }
        } catch (e) {
          console.error("Error in documents snapshot:", e);
        } finally {
          setLiveSyncingFromCloud(false);
        }
      },
      (err) => handleSnapshotError("documents", `users/${sUid}/documents`, err),
    );
    registerUnsub(unsub_documents);
  });

  uidsToSync.forEach((sUid) => {
    const metricsCol = collection(db, "users", sUid, "metrics");
    const unsub_metrics = onSnapshot(
      metricsCol,
      async (snapshot) => {
        if (!active || !sessionRecord.isActive || thisSessionId !== currentLiveSyncSessionId)
          return;
        recordSnapshotTelemetry("metrics", snapshot, sUid, targetBancaId);
        setLiveSyncingFromCloud(true);
        try {
          const toPut: any[] = [];
          const toDelete: number[] = [];
          for (const change of snapshot.docChanges()) {
            const data = change.doc.data();
            const idNum = parseRecordId(data.id || change.doc.id, false) as number;
            if (!idNum) continue;

            if (change.type === "removed") {
              toDelete.push(idNum);
            } else {
              const cloudUpdatedAt = parseUpdatedAtSafe(data.updatedAt);
              const localRecord = await dexieDb.metrics.get(idNum);
              if (localRecord) {
                const localUpdatedAt = parseUpdatedAtSafe((localRecord as any)?.updatedAt);
                if (
                  (localRecord as any).syncStatus === "pending" &&
                  localUpdatedAt >= cloudUpdatedAt
                ) {
                  continue;
                }
                if (localUpdatedAt > cloudUpdatedAt) {
                  continue;
                }
              }
              const record: any = { ...data };
              if (data.timestamp) record.timestamp = parseDateSafe(data.timestamp);
              if (data.dueDate) record.dueDate = parseDueDateSafe(data.dueDate);
              if (data.deletedAt) {
                const d = parseDateSafe(data.deletedAt);
                record.deletedAt = isNaN(d.getTime()) ? undefined : d.getTime();
              }
              if (data.settledAt) record.settledAt = parseDueDateSafe(data.settledAt);
              record.bancaId = data.bancaId || targetBancaId;
              record.syncStatus = "synced";
              record.updatedAt = cloudUpdatedAt || Date.now();

              toPut.push({ ...record, id: idNum, _isCloudWrite: true });
              if (cloudUpdatedAt) updateLastSyncTime(cloudUpdatedAt);
            }
          }
          if (toDelete.length > 0) await dexieDb.metrics.bulkDelete(toDelete);
          if (toPut.length > 0) await dexieDb.metrics.bulkPut(toPut as any);
          if (toDelete.length > 0 || toPut.length > 0) {
            invalidateLiveQueryCache();
            if (typeof window !== "undefined") {
              window.dispatchEvent(
                new CustomEvent("dexie-sync-completed", {
                  detail: { collection: "metrics", count: toPut.length + toDelete.length },
                }),
              );
            }
          }
        } catch (e) {
          console.error("Error in metrics snapshot:", e);
        } finally {
          setLiveSyncingFromCloud(false);
        }
      },
      (err) => handleSnapshotError("metrics", `users/${sUid}/metrics`, err),
    );
    registerUnsub(unsub_metrics);
  });

  uidsToSync.forEach((sUid) => {
    const bancasCol = collection(db, "users", sUid, "bancas");
    const unsub_bancas = onSnapshot(
      bancasCol,
      async (snapshot) => {
        if (!active || !sessionRecord.isActive || thisSessionId !== currentLiveSyncSessionId)
          return;
        recordSnapshotTelemetry("bancas", snapshot, sUid);
        setLiveSyncingFromCloud(true);
        try {
          const toPut: any[] = [];
          const toDelete: string[] = [];
          for (const change of snapshot.docChanges()) {
            const data = change.doc.data();
            const id = String(data.id || change.doc.id);
            if (!id) continue;
            if (change.type === "removed") {
              toDelete.push(id);
            } else {
              toPut.push({ ...data, id, _isCloudWrite: true });
            }
          }
          if (toDelete.length > 0) await dexieDb.bancas.bulkDelete(toDelete);
          if (toPut.length > 0) await dexieDb.bancas.bulkPut(toPut as any);
        } catch (e) {
          console.error("Error in bancas snapshot:", e);
        } finally {
          setLiveSyncingFromCloud(false);
        }
      },
      (err) => handleSnapshotError("bancas", `users/${sUid}/bancas`, err),
    );
    registerUnsub(unsub_bancas);
  });

  uidsToSync.forEach((sUid) => {
    const memCol = collection(db, "users", sUid, "memberships");
    const unsub_mem = onSnapshot(
      memCol,
      async (snapshot) => {
        if (!active || !sessionRecord.isActive || thisSessionId !== currentLiveSyncSessionId)
          return;
        recordSnapshotTelemetry("memberships", snapshot, sUid);
        setLiveSyncingFromCloud(true);
        try {
          const toPut: any[] = [];
          const toDelete: string[] = [];
          for (const change of snapshot.docChanges()) {
            const data = change.doc.data();
            const id = String(data.id || change.doc.id);
            if (!id) continue;
            if (change.type === "removed") {
              toDelete.push(id);
            } else {
              toPut.push({ ...data, id, _isCloudWrite: true });
            }
          }
          if (toDelete.length > 0) await dexieDb.memberships.bulkDelete(toDelete);
          if (toPut.length > 0) await dexieDb.memberships.bulkPut(toPut as any);
        } catch (e) {
          console.error("Error in memberships snapshot:", e);
        } finally {
          setLiveSyncingFromCloud(false);
        }
      },
      (err) => handleSnapshotError("memberships", `users/${sUid}/memberships`, err),
    );
    registerUnsub(unsub_mem);
  });

  uidsToSync.forEach((sUid) => {
    const invCol = collection(db, "users", sUid, "invitations");
    const unsub_inv = onSnapshot(
      invCol,
      async (snapshot) => {
        if (!active || !sessionRecord.isActive || thisSessionId !== currentLiveSyncSessionId)
          return;
        recordSnapshotTelemetry("invitations", snapshot, sUid);
        setLiveSyncingFromCloud(true);
        try {
          const toPut: any[] = [];
          const toDelete: string[] = [];
          for (const change of snapshot.docChanges()) {
            const data = change.doc.data();
            const id = String(data.id || change.doc.id);
            if (!id) continue;
            if (change.type === "removed") {
              toDelete.push(id);
            } else {
              toPut.push({ ...data, id, _isCloudWrite: true });
            }
          }
          if (toDelete.length > 0) await dexieDb.invitations.bulkDelete(toDelete);
          if (toPut.length > 0) await dexieDb.invitations.bulkPut(toPut as any);
        } catch (e) {
          console.error("Error in invitations snapshot:", e);
        } finally {
          setLiveSyncingFromCloud(false);
        }
      },
      (err) => handleSnapshotError("invitations", `users/${sUid}/invitations`, err),
    );
    registerUnsub(unsub_inv);
  });

  return () => {
    active = false;
    stopLiveSync(thisSessionId);
  };
}

export async function checkShopNameAvailability(shopName: string): Promise<boolean> {
  try {
    const q = query(collection(db, "users"), where("shopName", "==", shopName), limit(1));
    const snap = await getDocsWithTimeout(q, 3000);
    return !snap || snap.empty;
  } catch (e) {
    return true; // Assume available if offline
  }
}

export async function forceLogoutAndClear() {
  safeLocalStorage.setItem("force_logged_out", "true");
  safeLocalStorage.removeItem("minha_banca_user");
  safeLocalStorage.removeItem("minha_banca_last_sync_time");
  safeLocalStorage.removeItem("minha_banca_active_banca_id");
  safeLocalStorage.removeItem("minha_banca_last_sync_status");
  safeLocalStorage.removeItem("minha_banca_canonical_uid");
  safeLocalStorage.removeItem("minha_banca_real_user_backup");
  safeLocalStorage.removeItem("minha_banca_ref_code");
  invalidateCanonicalUidCache();
  try {
    stopLiveSync(undefined, true);
  } catch (e) {}
  try {
    await Promise.race([signOut(auth), new Promise((resolve) => setTimeout(resolve, 1500))]);
  } catch (e) {}
}

const canonicalUidCache = new Map<string, string>();

export function invalidateCanonicalUidCache(uid?: string) {
  if (uid) {
    canonicalUidCache.delete(uid);
  } else {
    canonicalUidCache.clear();
  }
}

export async function getCanonicalUid(uid: string, phoneHint?: string): Promise<string> {
  // If demo user, don't do any cloud lookups
  if (uid && uid.startsWith("demo-uid-")) return uid;

  if (!auth.currentUser) {
    try {
      await ensureFirebaseAuth();
    } catch (e) {}
  }

  const currentAuthUid = auth.currentUser?.uid || "";

  // 1. Resolve phone number associated with this user session
  let phoneToQuery = phoneHint ? canonicalizePhone(phoneHint) : "";

  if (!phoneToQuery && uid && (uid.startsWith("+") || !isNaN(Number(uid)))) {
    phoneToQuery = canonicalizePhone(uid);
  }

  if (!phoneToQuery && uid) {
    try {
      const savedUserStr = safeLocalStorage.getItem("minha_banca_user");
      if (savedUserStr) {
        const u = JSON.parse(savedUserStr);
        if (u?.firebaseUid === uid && u?.phone) {
          phoneToQuery = canonicalizePhone(u.phone);
        }
      }
    } catch (e) {}
  }

  if (!phoneToQuery && uid) {
    try {
      const localUser = await dexieDb.users.where("firebaseUid").equals(uid).first();
      if (localUser?.phone) phoneToQuery = canonicalizePhone(localUser.phone);
    } catch (e) {}
  }

  if (!phoneToQuery && auth.currentUser?.email?.includes("@minhabanca.app")) {
    if (!uid || auth.currentUser.uid === uid) {
      const emailPhone = auth.currentUser.email.split("@")[0];
      phoneToQuery = canonicalizePhone(emailPhone);
    }
  }

  // 2. If phone is known, query phone_mappings for the single immutable canonical UID
  if (phoneToQuery) {
    const cacheKey = `phone:${phoneToQuery}`;
    if (canonicalUidCache.has(cacheKey)) {
      return canonicalUidCache.get(cacheKey)!;
    }

    const phoneVars = getPhoneVariations(phoneToQuery);
    let mappedUid: string | null = null;

    try {
      // Check all phone variations in phone_mappings concurrently
      const mappingResults = await Promise.all(
        phoneVars.map(async (pVar) => {
          try {
            const snap = await getDocWithTimeout(doc(db, "phone_mappings", pVar), 3000);
            if (snap && snap.exists()) {
              const d = snap.data();
              if (
                d?.uid &&
                !d.uid.startsWith("demo-uid-") &&
                !d.uid.startsWith("+") &&
                isNaN(Number(d.uid))
              ) {
                return d.uid as string;
              }
            }
          } catch (e) {}
          return null;
        }),
      );
      mappedUid = mappingResults.find(Boolean) || null;
    } catch (e) {
      console.warn("[getCanonicalUid] phone_mappings lookup error:", e);
    }

    if (mappedUid) {
      // Authoritative canonical UID found! Cache and return it.
      canonicalUidCache.set(cacheKey, mappedUid);
      if (uid) canonicalUidCache.set(`uid:${uid}`, mappedUid);
      return mappedUid;
    }

    // If no mapping document exists in Firestore (first time this phone number ever registers):
    // Bind this phone number to the primary Auth UID (or provided alphanumeric UID)
    const targetUidForNewUser =
      uid && !uid.startsWith("+") && isNaN(Number(uid)) ? uid : currentAuthUid || uid;
    if (targetUidForNewUser && !targetUidForNewUser.startsWith("demo-uid-")) {
      try {
        await Promise.all(
          phoneVars.map((pVar) =>
            setDoc(
              doc(db, "phone_mappings", pVar),
              {
                uid: targetUidForNewUser,
                phone: phoneToQuery,
                canonical: true,
                updatedAt: Date.now(),
              },
              { merge: true },
            ),
          ),
        );
      } catch (e) {
        console.warn("[getCanonicalUid] setting new phone_mappings error:", e);
      }
      canonicalUidCache.set(cacheKey, targetUidForNewUser);
      return targetUidForNewUser;
    }
  }

  // 3. If no phone could be found, but uid is an alphanumeric ID:
  if (uid && !uid.startsWith("+") && isNaN(Number(uid)) && !uid.startsWith("demo-uid-")) {
    // Check if users/{uid} has a phone field to resolve mapping
    try {
      const userSnap = await getDocWithTimeout(doc(db, "users", uid), 3000);
      if (userSnap && userSnap.exists() && userSnap.data()?.phone) {
        const discoveredPhone = canonicalizePhone(userSnap.data().phone);
        if (discoveredPhone) {
          return getCanonicalUid(uid, discoveredPhone);
        }
      }
    } catch (e) {}

    return uid;
  }

  // 4. Fallback to current auth UID or uid
  return currentAuthUid || uid;
}

export async function clearCloudUserCollection(_uid: string) {
  // Not used in this new sync paradigm because data is just overridden, but stub for compilation
}

export async function getAllUsersFromCloud(): Promise<any[]> {
  try {
    await ensureFirebaseAuth();
    const usersSnap = await getDocsWithTimeout(collection(db, "users"), 3000);
    if (usersSnap && usersSnap.docs && usersSnap.docs.length > 0) {
      return usersSnap.docs.map((doc: any) => ({
        ...doc.data(),
        id: doc.id,
        firebaseUid: doc.id,
      }));
    }
  } catch (e) {
    console.warn("Client getDocs users failed, trying backend API fallback:", e);
  }

  // API Fallback via adminDb on server
  try {
    const res = await fetch("/api/admin/users");
    if (res.ok) {
      const json: any = await res.json();
      if (json && json.success && Array.isArray(json.users)) {
        return json.users;
      }
    }
  } catch (err) {
    console.warn("API fallback for getAllUsersFromCloud failed:", err);
  }

  return [];
}

export async function getAllReceiptsFromCloud(): Promise<any[]> {
  try {
    await ensureFirebaseAuth();
    const receiptsSnap = await getDocsWithTimeout(collection(db, "receipts"), 3000);
    if (receiptsSnap && receiptsSnap.docs && receiptsSnap.docs.length > 0) {
      const list = receiptsSnap.docs.map((doc: any) => ({
        id: doc.id,
        ...doc.data(),
      }));
      list.sort(
        (a: any, b: any) =>
          new Date(b.timestamp || b.createdAt || 0).getTime() -
          new Date(a.timestamp || a.createdAt || 0).getTime(),
      );
      return list;
    }
  } catch (e) {
    console.warn("Client getDocs receipts failed, trying backend API fallback:", e);
  }

  // API Fallback via adminDb on server
  try {
    const token = await auth.currentUser?.getIdToken();
    if (!token) return [];
    const res = await fetch("/api/admin/receipts", {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.ok) {
      const json: any = await res.json();
      if (json && json.success && Array.isArray(json.receipts)) {
        return json.receipts;
      }
    }
  } catch (err) {
    console.warn("API fallback for getAllReceiptsFromCloud failed:", err);
  }

  return [];
}

export async function adminUpdateUserBlockInCloud(
  uid: string,
  blocked: boolean,
  reason?: string,
): Promise<boolean> {
  try {
    await setDoc(
      doc(db, "users", uid),
      { isBlocked: blocked, blockedReason: reason || "" },
      { merge: true },
    );
    return true;
  } catch (e) {
    return false;
  }
}

export async function updateUserPresence(uid: string, isOnline: boolean = true) {
  if (!uid || uid.startsWith("demo-uid-") || !auth.currentUser) return;
  try {
    await setDoc(
      doc(db, "users", uid),
      {
        lastActiveAt: Date.now(),
        isOnline,
        platform: "web",
      },
      { merge: true },
    );
  } catch (e) {}
}

export async function logout() {
  try {
    await signOut(auth);
  } catch (e) {}
}
