import Dexie from "dexie";
import {
  db as firestoreDb,
  auth,
  ensureFirebaseAuth,
  getCanonicalUid,
  isOfflineError,
  isQuotaError,
  isCloudQuotaCurrentlyExceeded,
  isCloudWriteSuspended,
  suspendCloudWrites,
  resetQuotaSuppression,
  setDoc,
  getDocWithTimeout,
  cleanUndefined,
  parseUpdatedAtSafe,
  parseDateSafe,
  parseDueDateSafe,
} from "../firebase";
import {
  collection,
  doc,
  getDocs,
  deleteDoc,
  query,
  where,
  getSavedCopyReadCount,
} from "@/app/shims/firestore";
import {
  db as dexieDb,
  recoverStaleInFlightOperations,
  getOutboxStats,
  getPendingDeletions,
  clearPendingDeletion,
  recalculateFinancialMetrics,
  setLiveSyncingFromCloud,
  cleanupExcessStorage,
  invalidateLiveQueryCache,
} from "../db/db";
import { mergePaymentHistories } from "./paymentMerge";
export { mergePaymentHistories };
import { roundAmount } from "./localeService";
import { OutboxOperation, OutboxState } from "../types";
import { safeLocalStorage } from "../lib/safeStorage";
import { canonicalizePhone, getPhoneVariations } from "../lib/pinUtils";
import { logOutboxState, logFirestoreResponse } from "./syncLogService";
import { logSyncInstrumentation, updateSyncState } from "./syncState";
import { shouldFullCollectionPull } from "./syncPolicy";
import { isOutboxOperationPending, ownsOutboxOperation, recordSyncSuccess } from "./syncStatus";
import { cloudRecordKey, ownerPrincipalBancaId, sameBanca } from "../lib/bancaIdentity";
import { supabase } from "@/integrations/supabase/client";

export interface SyncCycleResult {
  success: boolean;
  pushedCount: number;
  pulledCount: number;
  failedCount: number;
  remainingCount?: number;
  errors: string[];
  durationMs: number;
  timestamp: number;
}

export interface SyncDiagnosticLog {
  timestamp: number;
  level: "info" | "warn" | "error" | "success";
  message: string;
  details?: any;
}

export interface SyncDiagnosticReport {
  timestamp: number;
  isOnline: boolean;
  authStatus: {
    authenticated: boolean;
    authUid: string | null;
    canonicalUid: string | null;
    email: string | null;
  };
  outbox: {
    total: number;
    pending: number;
    inFlight: number;
    synced: number;
    retryableError: number;
    fatalError: number;
    items: OutboxOperation[];
  };
  localCounts: {
    products: number;
    sales: number;
    debts: number;
    history: number;
    documents: number;
    bancas: number;
  };
  cloudCounts: {
    products: number;
    sales: number;
    debts: number;
    history: number;
    documents: number;
  };
  pendingLocalWrites: {
    products: number;
    sales: number;
    debts: number;
    history: number;
    documents: number;
    deletions: number;
    total: number;
  };
  latencyMs: number;
  health: "healthy" | "warning" | "error";
  logs: SyncDiagnosticLog[];
}

/**
 * Executes a promise with an enforced timeout. Prevents hanging Firebase SDK promises.
 */
export function withTimeout<T>(promise: PromiseLike<T>, ms: number, timeoutMsg: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let timer: any = setTimeout(() => {
      timer = null;
      reject(new Error(timeoutMsg));
    }, ms);

    Promise.resolve(promise)
      .then((result) => {
        if (timer) {
          clearTimeout(timer);
          timer = null;
          resolve(result);
        }
      })
      .catch((err) => {
        if (timer) {
          clearTimeout(timer);
          timer = null;
          reject(err);
        }
      });
  });
}

async function applyStockDeltaCloud(
  path: string,
  payload: any,
  delta: number,
  operationId: string,
): Promise<number> {
  const cleanPayload = cleanUndefined({ ...payload });
  delete cleanPayload._stockDelta;
  delete cleanPayload.syncStatus;
  const { data, error } = await withTimeout(
    supabase.rpc("app_apply_stock_delta", {
      _path: path,
      _delta: delta,
      _operation_id: operationId,
      _payload: cleanPayload,
    }),
    20000,
    "Product stock transaction timed out",
  );
  if (error) throw error;
  const result = data as any;
  if (!result?.ok) {
    const available = Number(result?.available) || 0;
    const productName = String(result?.productName || cleanPayload.name || "Produto");
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("stock-sync-conflict", {
        detail: { productName, available, path },
      }));
    }
    throw Object.assign(
      new Error(`STOCK_CONFLICT: ${productName}. Outra pessoa vendeu primeiro; disponível na nuvem: ${available}.`),
      { code: "stock-conflict" },
    );
  }
  return Number(result.quantity) || 0;
}

// Single-Flight Mutex with 25-second automatic expiration to prevent deadlocks
class SyncMutex {
  private isLocked = false;
  private lockedAt = 0;
  private lockOwner = "";
  private readonly MAX_LEASE_MS = 25000;

  public acquire(ownerName: string): boolean {
    const now = Date.now();
    if (this.isLocked) {
      if (now - this.lockedAt > this.MAX_LEASE_MS) {
        console.warn(
          `[SyncMutex] Mutex lease expired for '${this.lockOwner}' after ${now - this.lockedAt}ms. Force releasing.`,
        );
        this.release();
      } else {
        return false;
      }
    }
    this.isLocked = true;
    this.lockedAt = now;
    this.lockOwner = ownerName;
    return true;
  }

  public async acquireAsync(ownerName: string, timeoutMs: number = 30000): Promise<boolean> {
    const startTime = Date.now();
    while (Date.now() - startTime < timeoutMs) {
      if (this.acquire(ownerName)) {
        return true;
      }
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
    return false;
  }

  public release(): void {
    this.isLocked = false;
    this.lockedAt = 0;
    this.lockOwner = "";
  }

  public getStatus() {
    return {
      isLocked: this.isLocked,
      lockedAt: this.lockedAt,
      owner: this.lockOwner,
      ageMs: this.isLocked ? Date.now() - this.lockedAt : 0,
    };
  }
}

const syncMutex = new SyncMutex();
const diagnosticLogs: SyncDiagnosticLog[] = [];

function addDiagLog(level: "info" | "warn" | "error" | "success", message: string, details?: any) {
  const log: SyncDiagnosticLog = {
    timestamp: Date.now(),
    level,
    message,
    details,
  };
  diagnosticLogs.unshift(log);
  if (diagnosticLogs.length > 50) diagnosticLogs.pop();
  if (level === "error") console.error(`[SyncEngine] ${message}`, details || "");
  else if (level === "warn") console.warn(`[SyncEngine] ${message}`, details || "");
  else console.log(`[SyncEngine] ${message}`, details || "");
}

/**
 * Gets the target canonical UID for synchronization
 */
export async function getTargetSyncUid(): Promise<string | null> {
  // First, check local saved user session (authoritative identity of who is logged in!)
  let phoneHint = "";
  let localFirebaseUid = "";

  const savedUserStr = safeLocalStorage.getItem("minha_banca_user");
  if (savedUserStr) {
    try {
      const parsed = JSON.parse(savedUserStr);
      if (parsed?.phone) phoneHint = parsed.phone;
      if (parsed?.firebaseUid) localFirebaseUid = parsed.firebaseUid;
    } catch (e) {}
  }

  if (!phoneHint) {
    try {
      const dUser = await dexieDb.users.toCollection().first();
      if (dUser?.phone) phoneHint = dUser.phone;
      if (dUser?.firebaseUid) localFirebaseUid = dUser.firebaseUid;
    } catch (e) {}
  }

  if (!phoneHint) {
    if (auth.currentUser?.email) {
      const match = auth.currentUser.email.match(/^(\+?\d+)@/);
      if (match) phoneHint = match[1];
    }
    if (!phoneHint && auth.currentUser?.phoneNumber) {
      phoneHint = auth.currentUser.phoneNumber;
    }
  }

  if (phoneHint) {
    phoneHint = canonicalizePhone(phoneHint);
  }

  let authUid = localFirebaseUid || auth.currentUser?.uid;
  if (!auth.currentUser || !authUid) {
    try {
      const ensuredUid = await withTimeout(ensureFirebaseAuth(), 5000, "Auth check timed out");
      if (ensuredUid) authUid = ensuredUid;
    } catch (e) {
      // Offline fallback
    }
  }

  if (!authUid && !phoneHint) return null;
  if (authUid?.startsWith("demo-uid-")) return null;

  try {
    const canonical = await withTimeout(
      getCanonicalUid(authUid || phoneHint, phoneHint),
      6000,
      "Canonical UID lookup timed out",
    );
    return canonical || null;
  } catch (e) {
    return null;
  }
}

/**
 * Runs a full, robust synchronization cycle (PUSH outbox -> PULL delta -> RECONCILE)
 */

export async function getTargetSyncUidForItem(
  itemBancaId: string | undefined,
  defaultUid: string,
): Promise<string> {
  if (!itemBancaId) return defaultUid;

  // If this item belongs to a default or personal banca of this user, use defaultUid
  if (
    itemBancaId === "banca_default" ||
    itemBancaId === "banca-default" ||
    sameBanca(itemBancaId, ownerPrincipalBancaId(defaultUid))
  ) {
    return defaultUid;
  }

  // For shared or team bancas, only route to the banca owner if this user is a confirmed active member
  try {
    const memberships = await dexieDb.memberships.toArray();
    const foundMember = memberships.find(
      (m) =>
        sameBanca(m.bancaId, itemBancaId) &&
        m.userUid === defaultUid &&
        m.status === "active" &&
        m.addedByUid,
    );
    if (foundMember && foundMember.addedByUid) {
      return foundMember.addedByUid;
    }

    const bancas = await dexieDb.bancas.toArray();
    const foundBanca = bancas.find((b) => sameBanca(b.id, itemBancaId) && b.ownerUid === defaultUid);
    if (foundBanca) {
      return defaultUid;
    }
  } catch (e) {}

  return defaultUid;
}

export async function getSearchUids(defaultUid: string): Promise<string[]> {
  const uids = new Set<string>();

  let localUser: any = null;
  try {
    const savedUserStr = safeLocalStorage.getItem("minha_banca_user");
    if (savedUserStr) {
      const parsed = JSON.parse(savedUserStr);
      if (parsed?.firebaseUid === defaultUid || !defaultUid) {
        localUser = parsed;
      }
    }
  } catch (e) {}

  if (!localUser && defaultUid) {
    try {
      localUser = await dexieDb.users.where("firebaseUid").equals(defaultUid).first();
    } catch (e) {}
  }

  const phoneHint = localUser?.phone;

  // 1. Resolve authoritative Canonical UID
  try {
    const canonical = await getCanonicalUid(defaultUid, phoneHint);
    if (canonical && !canonical.startsWith("demo-uid-")) {
      uids.add(canonical);
    }
  } catch (e) {}

  // 2. ALWAYS include defaultUid, localUser.firebaseUid, and current auth UID so listeners find records
  if (defaultUid && !defaultUid.startsWith("demo-uid-")) {
    uids.add(defaultUid);
  }
  if (localUser?.firebaseUid && !localUser.firebaseUid.startsWith("demo-uid-")) {
    uids.add(localUser.firebaseUid);
  }
  if (auth.currentUser?.uid && !auth.currentUser.uid.startsWith("demo-uid-")) {
    uids.add(auth.currentUser.uid);
  }

  // 3. Include user phone and regional variations strictly for THIS user
  if (phoneHint) {
    const canonicalP = canonicalizePhone(phoneHint);
    if (canonicalP) uids.add(canonicalP);
    const variations = getPhoneVariations(phoneHint);
    for (const v of variations) {
      if (v && v.length >= 8) uids.add(v);
    }
  }

  // 4. Include genuine team/collaborator memberships only where THIS user is an active member
  try {
    const memberships = await dexieDb.memberships.toArray();
    memberships.forEach((m) => {
      if (
        m.userUid === defaultUid &&
        m.status === "active" &&
        m.addedByUid &&
        !m.addedByUid.startsWith("demo-uid-")
      ) {
        uids.add(m.addedByUid);
      }
    });
    const bancas = await dexieDb.bancas.toArray();
    bancas.forEach((b) => {
      if (b.ownerUid === defaultUid && !b.ownerUid.startsWith("demo-uid-")) {
        uids.add(b.ownerUid);
      }
    });
  } catch (e) {}

  return Array.from(uids).filter((u) => u && !u.startsWith("demo-uid-"));
}

let hasPendingSyncRequest = false;
// Collections whose cloud read failed in the running cycle (cycles never overlap).
let pullFailures = 0;
let pendingSyncIsForced = false;
let pendingSyncPushOnly = true;

export async function executeSyncCycle(
  _forced = false,
  options?: { pushOnly?: boolean },
): Promise<SyncCycleResult> {
  const isPushOnly = Boolean(options?.pushOnly && !_forced);
  return Dexie.ignoreTransaction(async () => {
    const startTime = Date.now();
    const errors: string[] = [];
    let pushedCount = 0;
    let pulledCount = 0;
    let failedCount = 0;
    let cycleReachedCloud = false;

    if (_forced) {
      resetQuotaSuppression();
      try {
        const errorOps = await dexieDb.outbox
          .filter(
            (op) =>
              op.state === "FATAL_ERROR" ||
              op.state === "PERMISSION_ERROR" ||
              op.state === "QUOTA_EXCEEDED" ||
              op.state === "RETRYABLE_ERROR",
          )
          .toArray();
        for (const errOp of errorOps) {
          if (errOp.id) {
            await dexieDb.outbox.update(errOp.id, {
              state: "PENDING",
              attempts: 0,
              lastError: undefined,
            });
          }
        }
      } catch (e) {}
    }

    if (isCloudWriteSuspended || isCloudQuotaCurrentlyExceeded()) {
      return {
        success: false,
        pushedCount: 0,
        pulledCount: 0,
        failedCount: 0,
        remainingCount: -1,
        errors: ["Operating in safe offline mode due to quota limits."],
        durationMs: 0,
        timestamp: startTime,
      };
    }

    if (_forced) {
      resetQuotaSuppression();
      const acquired = await syncMutex.acquireAsync("executeSyncCycle");
      if (!acquired) {
        return {
          success: false,
          pushedCount: 0,
          pulledCount: 0,
          failedCount: 0,
          remainingCount: -1,
          errors: [
            "A sincronização demorou demasiado tempo a iniciar. Outro processo pode estar bloqueado.",
          ],
          durationMs: Date.now() - startTime,
          timestamp: startTime,
        };
      }
    } else {
      if (!syncMutex.acquire("executeSyncCycle")) {
        hasPendingSyncRequest = true;
        if (!isPushOnly) {
          pendingSyncPushOnly = false;
        }
        return {
          success: false,
          pushedCount: 0,
          pulledCount: 0,
          failedCount: 0,
          remainingCount: -1,
          errors: ["Sync já em andamento. Nova sincronização enfileirada com sucesso."],
          durationMs: Date.now() - startTime,
          timestamp: startTime,
        };
      }
    }

    try {
      // 0. Ensure Firebase Auth session is authenticated before any Firestore calls
      if (!auth.currentUser) {
        try {
          await withTimeout(ensureFirebaseAuth(), 6000, "Auth verification timed out");
        } catch (e) {
          // Continue with offline/canonical resolution
        }
      }

      // 1. Resolve Target UID
      const targetUid = await getTargetSyncUid();
      if (!targetUid) {
        addDiagLog("warn", "No authenticated user session found for sync.");
        return {
          success: false,
          pushedCount: 0,
          pulledCount: 0,
          failedCount: 0,
          remainingCount: -1,
          errors: ["Nenhuma sessão de utilizador encontrada para sincronizar."],
          durationMs: Date.now() - startTime,
          timestamp: startTime,
        };
      }

      addDiagLog("info", `Starting sync cycle for UID: ${targetUid}`);

      // 2. Recover stale in-flight operations
      await recoverStaleInFlightOperations(10000);

      // 3. Process Pending Deletions
      const pendingDeletions = getPendingDeletions();
      for (const del of pendingDeletions) {
        try {
          // A member deletes only in the shared banca's owner account, never in every
          // account visible on the device (and never in their own personal account).
          const deletionTargetUid = del.bancaId
            ? await getTargetSyncUidForItem(del.bancaId, targetUid)
            : targetUid;
          const docRef = doc(firestoreDb, "users", deletionTargetUid, del.collection, String(del.id));
          await withTimeout(
            deleteDoc(docRef),
            6000,
            `Delete ${del.collection}/${del.id} timed out`,
          );
          clearPendingDeletion(del.collection, del.id);
          pushedCount++;
        } catch (err: any) {
          if (!isOfflineError(err)) {
            addDiagLog("warn", `Failed to delete doc ${del.collection}/${del.id}: ${err.message}`);
            errors.push(`Exclusão ${del.collection}/${del.id}: ${err.message}`);
          }
        }
      }

      // 4. Process Outbox Operations (State Machine: PENDING -> IN_FLIGHT -> SYNCED/ERROR)
      // Pre-pass: Self-healing reconciliation for orphaned, corrupt, or already-synced outbox operations
      const allOutbox = await dexieDb.outbox.toArray();
      const orphanedToDelete: number[] = [];

      for (const o of allOutbox) {
        if (!o.id) continue;
        const dId = String(o.docId);

        // 1. Corrupt or invalid docId or collection
        if (
          !dId ||
          dId === "undefined" ||
          dId === "null" ||
          dId === "[object Object]" ||
          dId.trim() === "" ||
          !o.collection
        ) {
          orphanedToDelete.push(o.id);
          continue;
        }

        // 2. Corrupt payload for create/update operations
        if (
          o.operation !== "delete" &&
          (!o.payload || typeof o.payload !== "object" || Object.keys(o.payload).length === 0)
        ) {
          orphanedToDelete.push(o.id);
          continue;
        }
      }

      if (orphanedToDelete.length > 0) {
        await dexieDb.outbox.bulkDelete(orphanedToDelete).catch((err) => {
          console.warn("[Sync] Failed to purge orphaned outbox items:", err);
        });
        addDiagLog(
          "info",
          `Self-healing pre-pass reconciled ${orphanedToDelete.length} orphaned/synced outbox items.`,
        );
      }

      const outboxOps = await dexieDb.outbox.toArray();
      const now = Date.now();
      const currentAuthUid = auth.currentUser?.uid;
      const allowedUids = new Set<string>();
      if (currentAuthUid) allowedUids.add(currentAuthUid);
      if (targetUid) allowedUids.add(targetUid);
      // Operations are stamped with the saved session's own id, which can differ
      // from the canonical id on migrated accounts; they still belong to it.
      try {
        const savedUid = JSON.parse(safeLocalStorage.getItem("minha_banca_user") || "null")?.firebaseUid;
        if (savedUid) allowedUids.add(String(savedUid));
      } catch (e) {}

      let pendingOps = outboxOps.filter((op) => {
        if (op.state === "SYNCED") return false;
        // Never push demo data, another account's work or ownerless operations
        // under this session (shared rule with the sync card).
        if (!ownsOutboxOperation(op, allowedUids)) return false;
        if (op.state === "FATAL_ERROR") {
          // Auto-sync retries fatal errors after 2 minutes
          const lastAttempt = op.lastAttemptAt || op.timestamp || 0;
          return now - lastAttempt > 120000;
        }
        if (op.state === "RETRYABLE_ERROR" || op.state === "PERMISSION_ERROR") {
          const attempts = op.attempts || 1;
          const backoffMs = Math.min(1000 * Math.pow(2, attempts), 60000); // Max 1 minute backoff
          if (op.lastAttemptAt && now - op.lastAttemptAt < backoffMs) return false;
        }
        return true;
      });

      logSyncInstrumentation("[SYNC_OUTBOX_START]", { count: pendingOps.length, targetUid });
      updateSyncState({ pendingOutboxCount: pendingOps.length });

      // Deduplicate memory queue: only keep the most recent operation per docId/collection
      const dedupedMap = new Map<string, (typeof pendingOps)[0]>();
      const opsToDelete: number[] = [];

      for (const op of pendingOps) {
        const key = `${op.collection}_${op.docId}`;
        const existing = dedupedMap.get(key);
        if (!existing) {
          dedupedMap.set(key, op);
        } else {
          // If this is a product update with _stockDelta, accumulate the deltas so stock decrements are not lost!
          if (
            op.collection === "products" &&
            (typeof op.payload?._stockDelta === "number" ||
              typeof existing.payload?._stockDelta === "number")
          ) {
            const sumDelta =
              (Number(existing.payload?._stockDelta) || 0) + (Number(op.payload?._stockDelta) || 0);
            op.payload = { ...existing.payload, ...op.payload, _stockDelta: sumDelta };
          }
          // Compare timestamps and keep the newer one, mark older for deletion
          const opTime = op.timestamp || op.createdAt || 0;
          const exTime = existing.timestamp || existing.createdAt || 0;
          if (opTime > exTime) {
            if (existing.id) opsToDelete.push(existing.id);
            dedupedMap.set(key, op);
          } else {
            if (op.id) opsToDelete.push(op.id);
            existing.payload = op.payload; // ensure accumulated payload is retained
          }
        }
      }

      // Cleanup redundant items in DB (Batch delete to avoid crashing IndexedDB)
      if (opsToDelete.length > 0) {
        dexieDb.outbox.bulkDelete(opsToDelete).catch((err) => {
          console.warn("[Sync] Failed to bulk delete redundant outbox items", err);
        });
      }

      let remainingOpsToProcess = Array.from(dedupedMap.values()).sort((a, b) => {
        // Prioritize PENDING operations before retries
        if (a.state === "PENDING" && b.state !== "PENDING") return -1;
        if (b.state === "PENDING" && a.state !== "PENDING") return 1;
        return (a.timestamp || a.createdAt || 0) - (b.timestamp || b.createdAt || 0);
      });

      // Batch limit to prevent freezing the UI (max 50 operations per cycle)
      const MAX_BATCH_SIZE = 50;
      let hasFatalNetworkError = false;

      while (remainingOpsToProcess.length > 0 && !hasFatalNetworkError) {
        const processBatch = remainingOpsToProcess.slice(0, MAX_BATCH_SIZE);
        remainingOpsToProcess = remainingOpsToProcess.slice(MAX_BATCH_SIZE);

        const CHUNK_SIZE = 5;
        for (let chunkIdx = 0; chunkIdx < processBatch.length; chunkIdx += CHUNK_SIZE) {
          if (hasFatalNetworkError) break;
          // Identity revalidation: abort outbox processing if user switched accounts mid-sync
          if (currentAuthUid && auth.currentUser?.uid && auth.currentUser.uid !== currentAuthUid) {
            addDiagLog("warn", "Session changed mid-sync. Aborting remaining outbox push.");
            break;
          }
          const chunk = processBatch.slice(chunkIdx, chunkIdx + CHUNK_SIZE);

          await Promise.all(
            chunk.map(async (op) => {
              if (!op.id || hasFatalNetworkError) return;
              if (
                currentAuthUid &&
                auth.currentUser?.uid &&
                auth.currentUser.uid !== currentAuthUid
              )
                return;

              const opDocId = String(op.docId);
              const collectionName = op.collection;

              if (
                !opDocId ||
                opDocId === "undefined" ||
                opDocId === "null" ||
                opDocId === "[object Object]" ||
                opDocId.trim() === "" ||
                !collectionName
              ) {
                await dexieDb.outbox.delete(op.id).catch(() => {});
                return;
              }

              // Update state to IN_FLIGHT
              await dexieDb.outbox.update(op.id, {
                state: "IN_FLIGHT",
                attempts: (op.attempts || 0) + 1,
                lastAttemptAt: Date.now(),
              });

              logOutboxState({
                collectionName,
                docId: opDocId,
                state: "IN_FLIGHT",
                operation: op.operation,
                attempts: (op.attempts || 0) + 1,
                bancaId: op.bancaId || op.payload?.bancaId,
                targetUid,
              }).catch(() => {});

              const writeStartTime = performance.now();

              try {
                const effectiveBancaId = op.bancaId || op.payload?.bancaId;
                const opTargetUid = await getTargetSyncUidForItem(effectiveBancaId, targetUid);
                const docRef = doc(firestoreDb, "users", opTargetUid, collectionName, opDocId);

                let safePayload: any = null;
                let appliedStockQuantity: number | undefined = undefined;
                if (op.operation === "delete") {
                  await withTimeout(deleteDoc(docRef), 7000, `Delete operation timed out`);
                } else {
                  // 'create' or 'update'
                  safePayload = cleanUndefined({ ...op.payload });
                  delete safePayload._isCloudWrite;
                  delete safePayload.syncStatus;
                  if (effectiveBancaId && !safePayload.bancaId) {
                    safePayload.bancaId = effectiveBancaId;
                  }
                  // Protect against clock skew (Time Traveling): Ensure updatedAt is never older than the last known cloud sync time
                  const lastSyncStr =
                    safeLocalStorage.getItem("minha_banca_last_sync_time") ||
                    safeLocalStorage.getItem("dexie_last_sync_time");
                  const lastKnownTime = lastSyncStr ? Number(lastSyncStr) : 0;
                  safePayload.updatedAt = Math.max(Date.now(), lastKnownTime + 1);

                  // For debts, merge payment histories so payments made on either side are preserved
                  if (collectionName === "debts") {
                    try {
                      const cloudDocSnap = await getDocWithTimeout(docRef, 4000);
                      if (cloudDocSnap && cloudDocSnap.exists()) {
                        const cloudData = cloudDocSnap.data();
                        const mergedHistory = mergePaymentHistories(
                          cloudData.paymentHistory || [],
                          safePayload.paymentHistory || [],
                        );
                        const totalPaid = roundAmount(
                          mergedHistory.reduce(
                            (sum: number, p: any) => sum + (Number(p.amountPaid) || 0),
                            0,
                          ),
                        );
                        const totalDebt = roundAmount(
                          Math.max(
                            Number(
                              safePayload.totalAmount !== undefined ? safePayload.totalAmount : 0,
                            ),
                            Number(cloudData.totalAmount || 0),
                          ),
                        );

                        safePayload.totalAmount = totalDebt;
                        safePayload.paymentHistory = mergedHistory;
                        safePayload.amountPaid = totalPaid;

                        if (Array.isArray(cloudData.items) && cloudData.items.length > 0) {
                          const itemMap = new Map<any, any>();
                          for (const item of safePayload.items || []) {
                            const key = item.productId || item.name;
                            itemMap.set(key, { ...item });
                          }
                          for (const cItem of cloudData.items) {
                            const key = cItem.productId || cItem.name;
                            if (itemMap.has(key)) {
                              const existing = itemMap.get(key);
                              existing.quantity = Math.max(
                                Number(existing.quantity) || 0,
                                Number(cItem.quantity) || 0,
                              );
                            } else {
                              itemMap.set(key, { ...cItem });
                            }
                          }
                          safePayload.items = Array.from(itemMap.values());
                        }

                        const isAlreadyPaid =
                          safePayload.status === "paid" || cloudData.status === "paid";

                        if (
                          (totalDebt > 0 && totalPaid >= totalDebt - 0.01) ||
                          (totalDebt === 0 && isAlreadyPaid)
                        ) {
                          safePayload.status = "paid";
                          safePayload.amountPaid = Math.max(totalPaid, totalDebt);
                          safePayload.settledAt =
                            safePayload.settledAt || cloudData.settledAt || new Date();
                          safePayload.paidAt =
                            safePayload.paidAt || cloudData.paidAt || safePayload.settledAt;
                        } else if (totalDebt > 0) {
                          safePayload.status = "pending";
                          delete safePayload.settledAt;
                        }
                      }
                    } catch (e) {
                      // Ignore fetch errors, proceed with merge push
                    }
                  }

                  if (collectionName === "sales") {
                    console.log("[SALE_FIREBASE_WRITE]", {
                      docId: opDocId,
                      path: docRef.path,
                      payload: safePayload,
                    });
                  }

                  if (
                    collectionName === "products" &&
                    typeof safePayload._stockDelta === "number"
                  ) {
                    const stockDelta = safePayload._stockDelta;
                    const opIdentifier = op.operationId || (op.id ? String(op.id) : "");
                    appliedStockQuantity = await applyStockDeltaCloud(
                      docRef.path,
                      safePayload,
                      stockDelta,
                      opIdentifier,
                    );
                  } else {
                    delete safePayload._stockDelta;
                    await withTimeout(
                      setDoc(docRef, safePayload, { merge: true }),
                      35000,
                      `Write operation on ${collectionName}/${opDocId} timed out`,
                    );
                  }

                  if (collectionName === "sales") {
                    console.log("[SALE_FIREBASE_SUCCESS]", { docId: opDocId, path: docRef.path });
                  }
                }

                // Mark Local Record as synced with the exact updatedAt timestamp pushed to cloud
                const updateLocalTable = async (
                  table: Dexie.Table<any, any>,
                  docIdStr: string,
                  meta: any,
                ) => {
                  const nId = Number(docIdStr);
                  let updatedCount = 0;
                  if (!isNaN(nId) && nId > 0) {
                    updatedCount = await table.update(nId, meta).catch(() => 0);
                  }
                  if (updatedCount === 0) {
                    await table.update(docIdStr, meta).catch(() => 0);
                  }
                };

                const syncedMeta: any = {
                  syncStatus: "synced",
                  _isCloudWrite: true,
                };
                if (safePayload?.updatedAt) {
                  syncedMeta.updatedAt = safePayload.updatedAt;
                }

                if (collectionName === "products") {
                  if (appliedStockQuantity !== undefined) {
                    syncedMeta.quantity = appliedStockQuantity;
                  }
                  await updateLocalTable(dexieDb.products, opDocId, syncedMeta);
                } else if (collectionName === "sales") {
                  await updateLocalTable(dexieDb.sales, opDocId, syncedMeta);
                  console.log("[SALE_SYNC_ACK]", { docId: opDocId });
                } else if (collectionName === "debts") {
                  if (safePayload?.totalAmount !== undefined)
                    syncedMeta.totalAmount = safePayload.totalAmount;
                  if (safePayload?.amountPaid !== undefined)
                    syncedMeta.amountPaid = safePayload.amountPaid;
                  if (safePayload?.paymentHistory !== undefined)
                    syncedMeta.paymentHistory = safePayload.paymentHistory;
                  if (safePayload?.status !== undefined) syncedMeta.status = safePayload.status;
                  if (safePayload?.settledAt !== undefined)
                    syncedMeta.settledAt = safePayload.settledAt;
                  if (safePayload?.items !== undefined) syncedMeta.items = safePayload.items;
                  await updateLocalTable(dexieDb.debts, opDocId, syncedMeta);
                } else if (collectionName === "history") {
                  await updateLocalTable(dexieDb.history, opDocId, syncedMeta);
                } else if (collectionName === "documents") {
                  await updateLocalTable(dexieDb.documents, opDocId, syncedMeta);
                }

                if (collectionName === "products" || collectionName === "debts") {
                  invalidateLiveQueryCache();
                  if (typeof window !== "undefined") {
                    window.dispatchEvent(
                      new CustomEvent("dexie-sync-completed", {
                        detail: { collection: collectionName, count: 1 },
                      }),
                    );
                  }
                }

                // Mark Outbox record as SYNCED then delete it
                await dexieDb.outbox.delete(op.id);
                pushedCount++;

                updateSyncState({
                  upload: {
                    status: "idle",
                    lastConfirmedWriteTime: Date.now(),
                    lastWrittenDoc: `${collectionName}/${opDocId}`,
                  } as any,
                });

                const writeDuration = Math.round(performance.now() - writeStartTime);
                logFirestoreResponse({
                  collectionName,
                  docId: opDocId,
                  operation: op.operation,
                  status: "success",
                  durationMs: writeDuration,
                  targetUid: opTargetUid,
                  bancaId: effectiveBancaId,
                }).catch(() => {});

                logOutboxState({
                  collectionName,
                  docId: opDocId,
                  state: "SYNCED",
                  operation: op.operation,
                  details: `Operação concluída na nuvem (${writeDuration}ms)`,
                  bancaId: effectiveBancaId,
                  targetUid: opTargetUid,
                }).catch(() => {});
              } catch (opErr: any) {
                failedCount++;
                const errorMsg = opErr?.message || String(opErr);
                const errorCode = opErr?.code || "";
                const writeDuration = Math.round(performance.now() - writeStartTime);

                if (collectionName === "sales") {
                  console.error("[SALE_FIREBASE_ERROR]", { docId: opDocId, error: errorMsg });
                }

                const isQuota =
                  isQuotaError(opErr) ||
                  errorMsg.includes("RESOURCE_EXHAUSTED") ||
                  errorCode === "resource-exhausted";
                const isPermission =
                  errorMsg.toLowerCase().includes("permission") ||
                  errorCode === "permission-denied";
                const isStockConflict = errorCode === "stock-conflict" || errorMsg.startsWith("STOCK_CONFLICT:");
                const isTemp =
                  isOfflineError(opErr) ||
                  errorMsg.includes("UNAVAILABLE") ||
                  errorMsg.includes("timed out") ||
                  errorMsg.includes("timeout") ||
                  errorMsg.includes("network");
                const currentAttempts = op.attempts || 1;
                const isFatal =
                  !isQuota &&
                  !isPermission &&
                  !isTemp &&
                  (errorMsg.includes("invalid-argument") ||
                    errorMsg.includes("Invalid document") ||
                    errorMsg.includes("cannot be called") ||
                    errorMsg.includes("empty path") ||
                    errorMsg.includes("not a valid string") ||
                    currentAttempts >= 5 ||
                    isStockConflict);

                let errorState: OutboxState = "RETRYABLE_ERROR";
                if (isQuota) errorState = "QUOTA_EXCEEDED";
                else if (isPermission) errorState = "PERMISSION_ERROR";
                else if (isFatal) errorState = "FATAL_ERROR";

                logFirestoreResponse({
                  collectionName,
                  docId: opDocId,
                  operation: op.operation,
                  status: "error",
                  durationMs: writeDuration,
                  error: errorMsg,
                  errorCode,
                  targetUid,
                  bancaId: op.bancaId || op.payload?.bancaId,
                }).catch(() => {});

                logOutboxState({
                  collectionName,
                  docId: opDocId,
                  state: errorState,
                  operation: op.operation,
                  attempts: currentAttempts,
                  error: errorMsg,
                  targetUid,
                  bancaId: op.bancaId || op.payload?.bancaId,
                }).catch(() => {});

                if (isQuota) {
                  suspendCloudWrites();
                  await dexieDb.outbox.update(op.id, {
                    state: "QUOTA_EXCEEDED",
                    lastError: errorMsg,
                    lastAttemptAt: Date.now(),
                  });
                } else if (isPermission) {
                  ensureFirebaseAuth().catch(() => {});
                  await dexieDb.outbox.update(op.id, {
                    state: "PERMISSION_ERROR",
                    lastError: errorMsg,
                    lastAttemptAt: Date.now(),
                  });
                } else if (isFatal) {
                  await dexieDb.outbox.update(op.id, {
                    state: "FATAL_ERROR",
                    lastError: errorMsg,
                    lastAttemptAt: Date.now(),
                  });
                  const numId = Number(opDocId);
                  if (!isNaN(numId)) {
                    const errMeta = {
                      syncStatus: "error" as const,
                      _isCloudWrite: true,
                      updatedAt: Date.now(),
                    };
                    try {
                      if (collectionName === "products")
                        await dexieDb.products.update(numId, errMeta);
                      else if (collectionName === "sales")
                        await dexieDb.sales.update(numId, errMeta);
                      else if (collectionName === "debts")
                        await dexieDb.debts.update(numId, errMeta);
                      else if (collectionName === "history")
                        await dexieDb.history.update(numId, errMeta);
                      else if (collectionName === "documents")
                        await dexieDb.documents.update(numId, errMeta);
                    } catch (healErr) {}
                  }
                } else {
                  // Temporary error: retry with exponential backoff
                  await dexieDb.outbox.update(op.id, {
                    state: "RETRYABLE_ERROR",
                    lastError: errorMsg,
                    lastAttemptAt: Date.now(),
                  });
                }

                if (!isOfflineError(opErr)) {
                  addDiagLog(
                    "warn",
                    `Outbox op failed for ${collectionName}/${opDocId}: ${errorMsg}`,
                  );
                  errors.push(`${collectionName}/${opDocId}: ${errorMsg}`);
                }

                // Abort batch on timeout or offline to avoid stalls
                if (
                  isOfflineError(opErr) ||
                  errorMsg.includes("timed out") ||
                  errorMsg.includes("timeout") ||
                  isQuota
                ) {
                  addDiagLog(
                    "warn",
                    `Network/Quota issue detected (${errorMsg}). Aborting remaining push queue to avoid stalls.`,
                  );
                  hasFatalNetworkError = true;
                }
              }
            }),
          );
        }
      }

      // 5. Fallback push for any dirty local entities remaining in local storage
      const pushDirtyCollection = async (table: any, collectionName: string) => {
        if (!table) return;
        const dirtyAll = await table.filter((item: any) => item.syncStatus === "pending").toArray();
        const dirty = dirtyAll.slice(0, 500); // Cap at 500 items per batch to avoid network saturation but allow faster recovery
        for (const item of dirty) {
          if (!item.id) continue;
          try {
            const itemTargetUid = await getTargetSyncUidForItem(item.bancaId, targetUid);
            const docRef = doc(
              firestoreDb,
              "users",
              itemTargetUid,
              collectionName,
              String(item.id),
            );
            const safeData = cleanUndefined({ ...item });
            delete safeData._isCloudWrite;
            delete safeData.syncStatus;

            // Protect against clock skew
            const lastSyncStr =
              safeLocalStorage.getItem("minha_banca_last_sync_time") ||
              safeLocalStorage.getItem("dexie_last_sync_time");
            const lastKnownTime = lastSyncStr ? Number(lastSyncStr) : 0;
            safeData.updatedAt = Math.max(Date.now(), lastKnownTime + 1);

            if (collectionName === "debts") {
              try {
                const cloudDocSnap = await getDocWithTimeout(docRef, 4000);
                if (cloudDocSnap && cloudDocSnap.exists()) {
                  const cloudData = cloudDocSnap.data();
                  const mergedHistory = mergePaymentHistories(
                    cloudData?.paymentHistory || [],
                    safeData.paymentHistory || [],
                  );
                  const totalPaid = roundAmount(
                    mergedHistory.reduce(
                      (sum: number, p: any) => sum + (Number(p.amountPaid) || 0),
                      0,
                    ),
                  );
                  const totalDebt = roundAmount(
                    Math.max(
                      Number(safeData.totalAmount !== undefined ? safeData.totalAmount : 0),
                      Number(cloudData?.totalAmount || 0),
                    ),
                  );

                  safeData.totalAmount = totalDebt;
                  safeData.paymentHistory = mergedHistory;
                  safeData.amountPaid = totalPaid;

                  if (Array.isArray(cloudData?.items) && cloudData.items.length > 0) {
                    const itemMap = new Map<any, any>();
                    for (const item of safeData.items || []) {
                      const key = item.productId || item.name;
                      itemMap.set(key, { ...item });
                    }
                    for (const cItem of cloudData.items) {
                      const key = cItem.productId || cItem.name;
                      if (itemMap.has(key)) {
                        const existing = itemMap.get(key);
                        existing.quantity = Math.max(
                          Number(existing.quantity) || 0,
                          Number(cItem.quantity) || 0,
                        );
                      } else {
                        itemMap.set(key, { ...cItem });
                      }
                    }
                    safeData.items = Array.from(itemMap.values());
                  }
                  if (totalDebt > 0 && totalPaid >= totalDebt - 0.01) {
                    safeData.status = "paid";
                    safeData.amountPaid = totalDebt;
                    safeData.settledAt = safeData.settledAt || cloudData?.settledAt || new Date();
                    safeData.paidAt = safeData.paidAt || cloudData?.paidAt || safeData.settledAt;
                  } else {
                    safeData.status = "pending";
                    delete safeData.settledAt;
                  }
                }
              } catch (e) {}
            }

            if (collectionName === "products") {
              let stockDelta = typeof safeData._stockDelta === "number" ? safeData._stockDelta : undefined;
              if (stockDelta === undefined) {
                const cloudProduct = await getDocWithTimeout(docRef, 5000);
                const cloudQuantity = cloudProduct?.exists() ? Number(cloudProduct.data().quantity) || 0 : 0;
                stockDelta = (Number(safeData.quantity) || 0) - cloudQuantity;
              }
              if (stockDelta !== 0) {
                await applyStockDeltaCloud(
                  docRef.path,
                  safeData,
                  stockDelta,
                  `fallback_${item.id}_${safeData.updatedAt}`,
                );
              } else {
                // A name/price edit must not write a stale quantity over a concurrent sale.
                delete safeData.quantity;
                delete safeData._stockDelta;
                await withTimeout(
                  setDoc(docRef, safeData, { merge: true }),
                  20000,
                  `Fallback push ${collectionName}/${item.id} timed out`,
                );
              }
            } else {
              await withTimeout(
                setDoc(docRef, safeData, { merge: true }),
                20000,
                `Fallback push ${collectionName}/${item.id} timed out`,
              );
            }
            await table.update(item.id, {
              syncStatus: "synced",
              updatedAt: safeData.updatedAt,
              _isCloudWrite: true,
            });
            pushedCount++;
          } catch (e: any) {
            const errorMsg = e?.message || String(e);
            if (!isOfflineError(e)) {
              addDiagLog(
                "warn",
                `Fallback push failed for ${collectionName}/${item.id}:`,
                errorMsg,
              );
            }
            if (
              isOfflineError(e) ||
              errorMsg.includes("timed out") ||
              errorMsg.includes("timeout")
            ) {
              addDiagLog(
                "warn",
                `Network issue detected in fallback (${errorMsg}). Aborting fallback push for ${collectionName}.`,
              );
              break;
            }
          }
        }
      };

      await Promise.all([
        pushDirtyCollection(dexieDb.products, "products"),
        pushDirtyCollection(dexieDb.sales, "sales"),
        pushDirtyCollection(dexieDb.debts, "debts"),
        pushDirtyCollection(dexieDb.history, "history"),
        pushDirtyCollection(dexieDb.documents, "documents"),
      ]);

      // 6. Pull from Cloud to Local (Delta or Forced Full Sync) — skipped on fast local pushOnly cycles
      if (!isPushOnly) {
        setLiveSyncingFromCloud(true);
        try {
          pullFailures = 0;
          const savedCopyReadsBefore = getSavedCopyReadCount();
          // Pre-pull bancas and memberships so getSearchUids and filters recognize all user workspaces
          const prePullResults = await Promise.all([
            pullCollectionDelta(targetUid, "bancas", dexieDb.bancas, _forced),
            pullCollectionDelta(targetUid, "memberships", dexieDb.memberships, _forced),
          ]);

          const pullResults = await Promise.all([
            pullCollectionDelta(targetUid, "products", dexieDb.products, _forced),
            pullCollectionDelta(targetUid, "sales", dexieDb.sales, _forced),
            pullCollectionDelta(targetUid, "debts", dexieDb.debts, _forced),
            pullCollectionDelta(targetUid, "history", dexieDb.history, _forced),
            pullCollectionDelta(targetUid, "documents", dexieDb.documents, _forced),
          ]);
          pulledCount += [...prePullResults, ...pullResults].reduce((sum, count) => sum + count, 0);

          // Reconcile financial metrics after pull ONLY if records were pulled or pushed
          if (pulledCount > 0) {
            try {
              await recalculateFinancialMetrics();
            } catch (metricsErr) {
              console.warn("[SyncEngine] Non-critical metrics recalculation failure:", metricsErr);
            }
          }
          safeLocalStorage.setItem("minha_banca_last_sync_time", String(Date.now()));
          safeLocalStorage.setItem("minha_banca_last_sync_status", "success");
          cycleReachedCloud = pullFailures === 0 && getSavedCopyReadCount() === savedCopyReadsBefore;

          // Periodically prune old synced operations from outbox to prevent IndexedDB storage bloat
          cleanupExcessStorage().catch(() => {});

          if (typeof window !== "undefined" && (pulledCount > 0 || pushedCount > 0)) {
            window.dispatchEvent(
              new CustomEvent("dexie-sync-completed", { detail: { pulledCount, pushedCount } }),
            );
          }
        } finally {
          setLiveSyncingFromCloud(false);
        }
      } else if (pushedCount > 0) {
        cycleReachedCloud = true;
        safeLocalStorage.setItem("minha_banca_last_sync_time", String(Date.now()));
        safeLocalStorage.setItem("minha_banca_last_sync_status", "success");
        if (typeof window !== "undefined") {
          window.dispatchEvent(
            new CustomEvent("dexie-sync-completed", { detail: { pulledCount: 0, pushedCount } }),
          );
        }
      }

      // The card's "last sync" only moves when the cloud really answered.
      if (cycleReachedCloud && failedCount === 0 && errors.length === 0 && (typeof navigator === "undefined" || navigator.onLine)) {
        recordSyncSuccess();
      }

      const remainingOutbox = await dexieDb.outbox.toArray();
      // Permanently failed work remains durable but is not an active pending
      // operation. It can be retried without blocking login or sync status.
      const realPendingCount = remainingOutbox.filter(
        (op) => op.state !== "FATAL_ERROR" && isOutboxOperationPending(op, allowedUids),
      ).length;

      updateSyncState({
        pendingOutboxCount: realPendingCount,
        upload: {
          status: "idle",
          pendingCount: realPendingCount,
          lastConfirmedWriteTime: pushedCount > 0 ? Date.now() : undefined,
          lastWrittenDoc: null,
        } as any,
      });

      // Never expire failed business operations: age and retry count are not
      // proof that the cloud received them.

      const duration = Date.now() - startTime;
      addDiagLog(
        "success",
        `Sync cycle (${isPushOnly ? "pushOnly" : "full"}) completed in ${duration}ms. Pushed: ${pushedCount}, Pulled: ${pulledCount}, Errors: ${failedCount}, ActiveRemaining: ${realPendingCount}`,
      );

      return {
        success: failedCount === 0 && realPendingCount === 0,
        pushedCount,
        pulledCount,
        failedCount,
        remainingCount: realPendingCount,
        errors,
        durationMs: duration,
        timestamp: Date.now(),
      };
    } catch (globalErr: any) {
      const errorMsg = globalErr?.message || String(globalErr);
      const isQuota =
        errorMsg.includes("QuotaExceeded") ||
        errorMsg.includes("quota") ||
        errorMsg.includes("RESOURCE_EXHAUSTED");
      if (isQuota) {
        cleanupExcessStorage().catch(() => {});
      }
      addDiagLog("error", `Global sync cycle failure: ${errorMsg}`);
      errors.push(errorMsg);

      return {
        success: false,
        pushedCount,
        pulledCount,
        failedCount: failedCount + 1,
        remainingCount: -1,
        errors,
        durationMs: Date.now() - startTime,
        timestamp: Date.now(),
      };
    } finally {
      syncMutex.release();
      if (hasPendingSyncRequest) {
        hasPendingSyncRequest = false;
        const nextForced = pendingSyncIsForced;
        const nextPushOnly = pendingSyncPushOnly;
        pendingSyncIsForced = false;
        pendingSyncPushOnly = true;
        setTimeout(() => {
          executeSyncCycle(nextForced, { pushOnly: nextPushOnly }).catch((e) => {
            if (!isOfflineError(e)) {
              console.warn("[SyncEngine] Queued cycle execution error:", e);
            }
          });
        }, 50);
      }
    }
  });
}

/**
 * Pulls updates from Firestore collection and updates Dexie with conflict resolution
 */
async function pullCollectionDelta(
  targetUid: string,
  collName: string,
  table: any,
  forceFull = false,
): Promise<number> {
  if (!table) return 0;
  let updatedCount = 0;
  try {
    const uids = await getSearchUids(targetUid);
    const allLocal = await table.toArray();
    const localCount = allLocal.length;
    const localById = new Map<string, any>();
    const localByDocId = new Map<string, any>();
    for (const loc of allLocal) {
      if (loc && loc.id !== undefined) {
        localById.set(String(loc.id), loc);
      }
      if (loc) {
        if (loc.docId) {
          localByDocId.set(String(loc.docId), loc);
          if (loc.cloudOwnerUid) localByDocId.set(`${loc.cloudOwnerUid}:${loc.docId}`, loc);
        }
        if (loc._docId) {
          localByDocId.set(String(loc._docId), loc);
          if (loc.cloudOwnerUid) localByDocId.set(`${loc.cloudOwnerUid}:${loc._docId}`, loc);
        }
      }
    }

    const reconciliationKey = `minha_banca_reconciled_${collName}_${targetUid}`;
    const fullReconciliationKey = `${reconciliationKey}_full_at`;
    const isReconciled = safeLocalStorage.getItem(reconciliationKey) === "true";
    const shouldFullPull = shouldFullCollectionPull({
      forceFull,
      localCount,
      isReconciled,
      lastFullPullAt: Number(safeLocalStorage.getItem(fullReconciliationKey) || "0"),
      now: Date.now(),
    });
    const lastSyncTime = shouldFullPull
      ? 0
      : Number(
          safeLocalStorage.getItem("minha_banca_last_sync_time") ||
            safeLocalStorage.getItem("dexie_last_sync_time") ||
            "0",
        );
    const isStringId =
      collName === "bancas" || collName === "memberships" || collName === "invitations";

    let snaps: any[] = [];
    const uidQueries = uids.map(async (sUid) => {
      const collRef = collection(firestoreDb, "users", sUid, collName);
      let q = collRef as any;
      if (lastSyncTime > 0) {
        const safeSince = Math.max(0, lastSyncTime - 300000);
        if (safeSince > 0) {
          q = query(collRef, where("updatedAt", ">", safeSince));
        }
      }
      try {
        const timeoutMs = shouldFullPull ? 20000 : 10000;
        const snap = await withTimeout(getDocs(q), timeoutMs, `Pull ${collName} timed out`);
        const docMapLocal = new Map<string, any>();
        snap.docs.forEach((d) => docMapLocal.set(d.id, d));

        if (
          shouldFullPull &&
          (snap.empty || snap.docs.length < 20) &&
          (localCount < 50 || !isReconciled) &&
          (collName === "history" || collName === "sales" || collName === "products")
        ) {
          const fallbackSnap = await withTimeout(
            getDocs(collRef),
            20000,
            `Fallback pull ${collName} timed out`,
          );
          fallbackSnap.docs.forEach((d) => docMapLocal.set(d.id, d));
        }
        const docs = Array.from(docMapLocal.values());
        return { docs: docs.map((d) => ({ docSnap: d, sUid })), error: false };
      } catch (e) {
        try {
          const fallbackSnap = await withTimeout(
            getDocs(collRef),
            20000,
            `Fallback pull ${collName} timed out`,
          );
          return { docs: fallbackSnap.docs.map((d) => ({ docSnap: d, sUid })), error: false };
        } catch (err2) {
          return { docs: [], error: true };
        }
      }
    });

    const uidResults = await Promise.all(uidQueries);
    let anyQueryHadError = false;
    for (const res of uidResults) {
      if (res.error) anyQueryHadError = true;
      snaps.push(...res.docs);
    }
    if (anyQueryHadError) pullFailures += 1;

    // Only advance checkpoints after a successful cloud response.
    if (!anyQueryHadError || snaps.length > 0) {
      safeLocalStorage.setItem(reconciliationKey, "true");
      if (shouldFullPull && !anyQueryHadError) {
        safeLocalStorage.setItem(fullReconciliationKey, String(Date.now()));
      }
    }

    // Deduplicate docs across queried collections by docSnap.id, keeping the newest snapshot
    const docMap = new Map<
      string,
      {
        docSnap: any;
        data: Record<string, any>;
        recordId: any;
        localRecord?: any;
        updatedAt: number;
        sourceUid: string;
      }
    >();
    for (const { docSnap, sUid } of snaps) {
      const data = docSnap.data() as Record<string, any>;
      if (!data.bancaId && !isStringId) {
        // Unmarked legacy records belong to the source account's principal banca,
        // never to the member's personal banca that happens to be pulling them.
        data.bancaId = sUid ? ownerPrincipalBancaId(sUid) : "banca_default";
      }

      // Check if an existing local record matches this docId or id
      let localRecord =
        localByDocId.get(`${sUid}:${String(docSnap.id)}`) || localByDocId.get(String(docSnap.id));
      if (localRecord?.bancaId && !sameBanca(localRecord.bancaId, data.bancaId)) {
        localRecord = undefined;
      }
      if (!localRecord && data.id !== undefined && data.id !== null) {
        const candidate = localById.get(String(data.id));
        if (!candidate?.bancaId || sameBanca(candidate.bancaId, data.bancaId)) localRecord = candidate;
      }
      if (!localRecord) {
        const candidate = localById.get(String(docSnap.id));
        if (!candidate?.bancaId || sameBanca(candidate.bancaId, data.bancaId)) localRecord = candidate;
      }

      let recordId: any;
      if (localRecord && localRecord.id !== undefined) {
        // PRESERVE the existing local primary key! Never duplicate records in local database
        recordId = localRecord.id;
      } else if (isStringId) {
        recordId = String(data.id || docSnap.id);
      } else {
        const num = Number(data.id || docSnap.id);
        if (!isNaN(num) && num > 0) {
          recordId = num;
        } else {
          let hash = 0;
          const str = String(docSnap.id || data.id || "");
          for (let i = 0; i < str.length; i++) {
            hash = (hash << 5) - hash + str.charCodeAt(i);
            hash |= 0;
          }
          recordId = Math.abs(hash) || Date.now();
        }
      }

      const cloudUpdatedAt = parseUpdatedAtSafe(data.updatedAt);
      // The same legacy numeric id can exist in two accounts; source + id is the real identity.
      const dedupeKey = cloudRecordKey(sUid, String(docSnap.id || recordId));
      const existing = docMap.get(dedupeKey);
      if (!existing || cloudUpdatedAt >= existing.updatedAt) {
        docMap.set(dedupeKey, { docSnap, data, recordId, localRecord, updatedAt: cloudUpdatedAt, sourceUid: sUid });
      }
    }

    const pendingOutboxOps = await dexieDb.outbox.where("collection").equals(collName).toArray();
    const pendingOutboxDocIds = new Set(
      pendingOutboxOps
        .filter(
          (op) =>
            op.state === "PENDING" || op.state === "IN_FLIGHT" || op.state === "RETRYABLE_ERROR",
        )
        .map((op) => String(op.docId)),
    );

    const toPut: any[] = [];

    for (const {
      docSnap,
      data,
      recordId,
      localRecord: matchedLoc,
      updatedAt: cloudUpdatedAt,
      sourceUid: sUid,
    } of docMap.values()) {
      const idKey = String(recordId);
      const localRecord =
        matchedLoc || localById.get(idKey) || localByDocId.get(String(docSnap.id));

      // 1. Never overwrite local records that have pending outbox operations waiting to be pushed
      if (localRecord) {
        if (pendingOutboxDocIds.has(idKey)) {
          continue;
        }
        if ((localRecord as any).syncStatus === "pending") {
          continue;
        }
        // Fast skip if local record is already synced and up-to-date with cloud
        if ((localRecord as any).syncStatus === "synced") {
          if (collName === "products") {
            const cloudQty = Number(data.quantity) || 0;
            const cloudSell = Number(data.sellingPrice) || 0;
            const cloudBuy = Number(data.purchasePrice) || 0;
            const cloudName = String(data.name || "").trim();
            if (
              Number(localRecord.quantity) === cloudQty &&
              Number(localRecord.sellingPrice) === cloudSell &&
              Number(localRecord.purchasePrice) === cloudBuy &&
              String(localRecord.name || "").trim() === cloudName &&
              Boolean((localRecord as any).deleted) === Boolean(data.deleted)
            ) {
              continue;
            }
          } else if (collName === "debts") {
            const localPayLen = Array.isArray((localRecord as any).paymentHistory)
              ? (localRecord as any).paymentHistory.length
              : 0;
            const cloudPayLen = Array.isArray(data.paymentHistory) ? data.paymentHistory.length : 0;
            const cloudTotal = Number(data.totalAmount) || 0;
            const cloudPaid = Number(data.amountPaid) || 0;
            const cloudStatus =
              data.status === "paid" || data.status === "settled" || cloudPaid >= cloudTotal - 0.01
                ? "paid"
                : "pending";
            if (
              Number((localRecord as any).totalAmount || 0) === cloudTotal &&
              Number((localRecord as any).amountPaid || 0) === cloudPaid &&
              ((localRecord as any).status || "pending") === cloudStatus &&
              localPayLen === cloudPayLen &&
              Boolean((localRecord as any).deleted) === Boolean(data.deleted)
            ) {
              continue;
            }
          } else if (
            (localRecord as any).syncStatus === "pending" &&
            Boolean((localRecord as any).deleted) === Boolean(data.deleted) &&
            parseUpdatedAtSafe((localRecord as any).updatedAt) >= cloudUpdatedAt &&
            cloudUpdatedAt > 0
          ) {
            continue;
          }
        }
      }

      const merged: any = {
        ...data,
        id: recordId,
        docId: String(docSnap.id),
        _docId: String(docSnap.id),
        cloudOwnerUid: sUid,
        syncStatus: "synced",
        updatedAt: cloudUpdatedAt || Date.now(),
        _isCloudWrite: true,
      };

      if (collName === "sales") {
        merged.totalValue = Number(
          merged.totalValue ?? merged.total ?? merged.amountPaid ?? merged.amount ?? 0,
        );
        if (merged.status === "completed") merged.status = "fully_paid";
        if (!merged.status) merged.status = "fully_paid";
      }

      // Format dates correctly using robust parsers
      if (merged.timestamp) merged.timestamp = parseDateSafe(merged.timestamp);
      if (merged.dueDate) merged.dueDate = parseDueDateSafe(merged.dueDate);
      if (merged.settledAt) merged.settledAt = parseDueDateSafe(merged.settledAt);
      if (merged.deletedAt) {
        const d = parseDateSafe(merged.deletedAt);
        merged.deletedAt = isNaN(d.getTime()) ? undefined : d.getTime();
      }

      if (collName === "debts") {
        const localPayments = Array.isArray((localRecord as any)?.paymentHistory)
          ? (localRecord as any).paymentHistory
          : [];
        const cloudPayments = Array.isArray(data.paymentHistory) ? data.paymentHistory : [];
        const mergedPayments = mergePaymentHistories(cloudPayments, localPayments);
        const cloudTotal = Number(data.totalAmount) || 0;
        const cloudPaid = Number(data.amountPaid) || 0;
        const totalPaid = roundAmount(
          Math.max(
            cloudPaid,
            mergedPayments.reduce((acc: number, p: any) => acc + (Number(p.amountPaid) || 0), 0),
          ),
        );
        const totalDebt =
          cloudTotal > 0 ? cloudTotal : Number((localRecord as any)?.totalAmount || 0);

        const localItems = Array.isArray((localRecord as any)?.items)
          ? (localRecord as any).items
          : [];
        const cloudItems = Array.isArray(data.items) ? data.items : [];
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
          merged.items = Array.from(itemMap.values());
        }

        merged.paymentHistory = mergedPayments;
        merged.totalAmount = totalDebt;

        const isPaid =
          data.status === "paid" ||
          data.status === "settled" ||
          (totalDebt > 0 && totalPaid >= totalDebt - 0.01) ||
          cloudPaid >= totalDebt - 0.01;
        if (isPaid) {
          merged.status = "paid";
          merged.amountPaid = Math.max(totalDebt, totalPaid, cloudPaid);
          merged.settledAt =
            parseDueDateSafe(merged.settledAt) || (localRecord as any)?.settledAt || new Date();
          merged.paidAt =
            parseDueDateSafe(merged.paidAt) || (localRecord as any)?.paidAt || merged.settledAt;
        } else {
          merged.status = "pending";
          merged.amountPaid = totalPaid;
          merged.settledAt = undefined;
        }
      } else if (Array.isArray(merged.paymentHistory)) {
        merged.paymentHistory = merged.paymentHistory.map((ph: any) => ({
          ...ph,
          timestamp: parseDateSafe(ph.timestamp),
          amountPaid: Number(ph.amountPaid) || 0,
          remaining: ph.remaining !== undefined ? Number(ph.remaining) : undefined,
        }));
      }

      // Format numeric fields safely
      if (merged.amount !== undefined) merged.amount = Number(merged.amount) || 0;
      if (merged.balanceImpact !== undefined)
        merged.balanceImpact = Number(merged.balanceImpact) || 0;
      if (merged.profitImpact !== undefined) merged.profitImpact = Number(merged.profitImpact) || 0;
      if (merged.totalValue !== undefined) merged.totalValue = Number(merged.totalValue) || 0;
      if (merged.amountPaid !== undefined) merged.amountPaid = Number(merged.amountPaid) || 0;
      if (merged.profitAllocated !== undefined)
        merged.profitAllocated = Number(merged.profitAllocated) || 0;
      if (merged.quantity !== undefined) merged.quantity = Number(merged.quantity) || 0;
      if (merged.purchasePrice !== undefined)
        merged.purchasePrice = Number(merged.purchasePrice) || 0;
      if (merged.sellingPrice !== undefined) merged.sellingPrice = Number(merged.sellingPrice) || 0;

      toPut.push(merged);
    }

    if (toPut.length > 0) {
      try {
        await table.bulkPut(toPut);
        updatedCount += toPut.length;
      } catch (putErr: any) {
        if (
          putErr?.name === "QuotaExceededError" ||
          putErr?.message?.includes("QuotaExceeded") ||
          putErr?.message?.includes("quota")
        ) {
          console.warn(
            `[SyncEngine] Storage quota reached while caching ${collName} locally:`,
            putErr,
          );
          cleanupExcessStorage().catch(() => {});
        } else {
          throw putErr;
        }
      }
    }

    // Reconcile deletions: If this was a full pull (or small collection) and we received valid snapshots from cloud,
    // remove locally stored records that were previously marked 'synced' but no longer exist in cloud
    if (shouldFullPull && docMap.size > 0) {
      try {
        const toDeleteIds: any[] = [];
        for (const loc of allLocal) {
          const locIdKey = String(loc.id);
          if (
            (loc as any).syncStatus === "synced" &&
            !pendingOutboxDocIds.has(locIdKey) &&
            !docMap.has(locIdKey)
          ) {
            toDeleteIds.push(loc.id);
          }
        }
        if (toDeleteIds.length > 0) {
          await table.bulkDelete(toDeleteIds);
          updatedCount += toDeleteIds.length;
          addDiagLog(
            "info",
            `Reconciled ${toDeleteIds.length} deleted records in ${collName} removed in cloud.`,
          );
        }
      } catch (delErr) {
        console.warn(
          `[SyncEngine] Non-critical error reconciling deleted records in ${collName}:`,
          delErr,
        );
      }
    }

    if (updatedCount > 0) {
      invalidateLiveQueryCache();
      if (typeof window !== "undefined") {
        window.dispatchEvent(
          new CustomEvent("dexie-sync-completed", {
            detail: { collection: collName, count: updatedCount },
          }),
        );
      }
    }
  } catch (err: any) {
    pullFailures += 1;
    if (!isOfflineError(err)) {
      addDiagLog("warn", `Pull delta for ${collName} encountered error: ${err.message}`);
    }
  }
  return updatedCount;
}

/**
 * Runs a complete diagnostic verification across network, auth, outbox state, and collection parity.
 */
export async function runSyncDiagnostics(): Promise<SyncDiagnosticReport> {
  const logs: SyncDiagnosticLog[] = [...diagnosticLogs];
  const isOnline = typeof navigator !== "undefined" ? navigator.onLine : true;

  // 1. Auth Status
  let currentAuth = auth.currentUser;
  let authUid = currentAuth?.uid || null;
  let email = currentAuth?.email || null;
  let canonicalUid: string | null = null;

  try {
    if (!authUid) {
      authUid = (await withTimeout(ensureFirebaseAuth(), 4000, "Auth check timed out")) || null;
      currentAuth = auth.currentUser;
      email = currentAuth?.email || null;
    }
    if (authUid) {
      canonicalUid = await withTimeout(
        getCanonicalUid(authUid),
        4000,
        "Canonical UID lookup timed out",
      );
    }
  } catch (e: any) {
    logs.unshift({
      timestamp: Date.now(),
      level: "warn",
      message: `Diagnostic auth check warning: ${e.message}`,
    });
  }

  // 2. Outbox Stats
  const outboxStats = await getOutboxStats();

  // 3. Local Counts & Pending Writes
  const [localProducts, localSales, localDebts, localHistory, localDocs, localBancas] =
    await Promise.all([
      dexieDb.products.toArray(),
      dexieDb.sales.toArray(),
      dexieDb.debts.toArray(),
      dexieDb.history.toArray(),
      dexieDb.documents.toArray(),
      dexieDb.bancas.toArray(),
    ]);

  const pendingProds = localProducts.filter((p) => (p as any).syncStatus === "pending").length;
  const pendingSales = localSales.filter((s) => s.syncStatus === "pending").length;
  const pendingDebts = localDebts.filter((d) => (d as any).syncStatus === "pending").length;
  const pendingHist = localHistory.filter((h) => (h as any).syncStatus === "pending").length;
  const pendingDocs = localDocs.filter((d) => (d as any).syncStatus === "pending").length;
  const pendingDels = getPendingDeletions().length;

  const totalPendingWrites =
    pendingProds +
    pendingSales +
    pendingDebts +
    pendingHist +
    pendingDocs +
    pendingDels +
    outboxStats.pending +
    outboxStats.inFlight;

  // 4. Cloud Counts & Latency Ping
  const cloudCounts = {
    products: 0,
    sales: 0,
    debts: 0,
    history: 0,
    documents: 0,
  };

  let latencyMs = 0;
  let pingSuccess = false;

  if (isOnline && canonicalUid && !isCloudQuotaCurrentlyExceeded()) {
    const pingStart = Date.now();
    try {
      const [prodSnap, salesSnap, debtsSnap, histSnap, docSnap] = await Promise.all([
        withTimeout(
          getDocs(collection(firestoreDb, "users", canonicalUid, "products")),
          6000,
          "Products count query timed out",
        ),
        withTimeout(
          getDocs(collection(firestoreDb, "users", canonicalUid, "sales")),
          6000,
          "Sales count query timed out",
        ),
        withTimeout(
          getDocs(collection(firestoreDb, "users", canonicalUid, "debts")),
          6000,
          "Debts count query timed out",
        ),
        withTimeout(
          getDocs(collection(firestoreDb, "users", canonicalUid, "history")),
          6000,
          "History count query timed out",
        ),
        withTimeout(
          getDocs(collection(firestoreDb, "users", canonicalUid, "documents")),
          6000,
          "Documents count query timed out",
        ),
      ]);

      cloudCounts.products = prodSnap.size;
      cloudCounts.sales = salesSnap.size;
      cloudCounts.debts = debtsSnap.size;
      cloudCounts.history = histSnap.size;
      cloudCounts.documents = docSnap.size;

      latencyMs = Date.now() - pingStart;
      pingSuccess = true;
    } catch (pingErr: any) {
      logs.unshift({
        timestamp: Date.now(),
        level: "warn",
        message: `Cloud query ping failed: ${pingErr.message}`,
      });
    }
  }

  // 5. Determine Overall Health
  let health: "healthy" | "warning" | "error" = "healthy";
  if (!isOnline || !canonicalUid) {
    health = "warning";
  } else if (outboxStats.fatalError > 0 || outboxStats.retryableError > 5) {
    health = "error";
  } else if (totalPendingWrites > 0 && !pingSuccess) {
    health = "warning";
  }

  return {
    timestamp: Date.now(),
    isOnline,
    authStatus: {
      authenticated: !!canonicalUid,
      authUid,
      canonicalUid,
      email,
    },
    outbox: {
      total: outboxStats.total,
      pending: outboxStats.pending,
      inFlight: outboxStats.inFlight,
      synced: outboxStats.synced,
      retryableError: outboxStats.retryableError,
      fatalError: outboxStats.fatalError,
      items: outboxStats.operations,
    },
    localCounts: {
      products: localProducts.length,
      sales: localSales.length,
      debts: localDebts.length,
      history: localHistory.length,
      documents: localDocs.length,
      bancas: localBancas.length,
    },
    cloudCounts,
    pendingLocalWrites: {
      products: pendingProds,
      sales: pendingSales,
      debts: pendingDebts,
      history: pendingHist,
      documents: pendingDocs,
      deletions: pendingDels,
      total: totalPendingWrites,
    },
    latencyMs,
    health,
    logs,
  };
}
