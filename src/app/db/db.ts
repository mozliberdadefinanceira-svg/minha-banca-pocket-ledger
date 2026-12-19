import Dexie, { type Table } from "dexie";
import { useState, useEffect } from "react";
import { liveQuery } from "dexie";
import {
  User,
  Product,
  Sale,
  Debt,
  FinancialLog,
  GeneratedDocument,
  FinancialMetrics,
  OutboxOperation,
  Banca,
  BancaMembership,
  BancaInvitation,
  SyncLogEntry,
  LilasMovement,
} from "../types";
import { safeLocalStorage } from "../lib/safeStorage";
import { protectLocalUser } from "../lib/localPin";

let metricsRecalcTimer: any = null;
function triggerMetricsRecalculation() {
  if (metricsRecalcTimer) clearTimeout(metricsRecalcTimer);
  metricsRecalcTimer = setTimeout(() => {
    Dexie.ignoreTransaction(async () => {
      try {
        await recalculateFinancialMetrics();
      } catch (e: any) {
        if (
          e?.name === "QuotaExceededError" ||
          e?.message?.includes("QuotaExceeded") ||
          e?.message?.includes("quota")
        ) {
          console.warn(
            "[Metrics] Storage quota reached during debounce recalculation, using in-memory fallback.",
          );
          cleanupExcessStorage().catch(() => {});
        } else {
          console.warn("Non-critical issue in metrics recalculation:", e);
        }
      }
    });
  }, 300);
}

// Registry to allow external files (like firebase.ts) to subscribe to writes without circular imports
type OnWriteCallback = () => void;
type OnCloudSyncFinishedCallback = () => void;
const writeCallbacks: OnWriteCallback[] = [];
const cloudSyncFinishedCallbacks: OnCloudSyncFinishedCallback[] = [];
export let isLiveSyncingFromCloud = false;
let activeSyncsCounter = 0;

export function registerOnWrite(cb: OnWriteCallback) {
  writeCallbacks.push(cb);
}

export function registerOnCloudSyncFinished(cb: OnCloudSyncFinishedCallback) {
  cloudSyncFinishedCallbacks.push(cb);
}

export function resetLiveSyncingFromCloud() {
  activeSyncsCounter = 0;
  isLiveSyncingFromCloud = false;
  console.log(
    "resetLiveSyncingFromCloud: Forcefully reset activeSyncsCounter and isLiveSyncingFromCloud to false",
  );
}

export function setLiveSyncingFromCloud(val: boolean) {
  const wasSyncing = isLiveSyncingFromCloud;
  if (val) {
    activeSyncsCounter++;
  } else {
    activeSyncsCounter = Math.max(0, activeSyncsCounter - 1);
  }
  isLiveSyncingFromCloud = activeSyncsCounter > 0;

  if (wasSyncing && !isLiveSyncingFromCloud) {
    cloudSyncFinishedCallbacks.forEach((cb) => {
      try {
        cb();
      } catch (e) {
        console.error("Error in cloudSyncFinishedCallback:", e);
      }
    });
  }
  console.log(
    "setLiveSyncingFromCloud:",
    val,
    "-> overall isLiveSyncing:",
    isLiveSyncingFromCloud,
    "Counter:",
    activeSyncsCounter,
  );
}

export async function runWithCloudSync<T>(operation: () => Promise<T>): Promise<T> {
  setLiveSyncingFromCloud(true);
  try {
    return await operation();
  } finally {
    setLiveSyncingFromCloud(false);
  }
}

export class MinhaBancaDB extends Dexie {
  users!: Table<User>;
  products!: Table<Product>;
  sales!: Table<Sale>;
  debts!: Table<Debt>;
  history!: Table<FinancialLog>;
  documents!: Table<GeneratedDocument>;
  metrics!: Table<FinancialMetrics>;
  outbox!: Table<OutboxOperation>;
  bancas!: Table<Banca>;
  memberships!: Table<BancaMembership>;
  invitations!: Table<BancaInvitation>;
  syncLogs!: Table<SyncLogEntry>;
  lilas_movements!: Table<LilasMovement, string>;
  accountArchives!: Table<AccountArchive, string>;

  constructor() {
    super("MinhaBancaDB");
    this.version(1).stores({
      users: "++id, phone, pin, firebaseUid",
      products: "++id, name, quantity, barcode",
      sales: "++id, timestamp, status, syncStatus",
      debts: "++id, type, customerName, status, timestamp",
      history: "++id, timestamp, type",
      documents: "++id, type, number, timestamp, saleId",
      metrics: "++id",
    });

    this.version(9).stores({
      users: "++id, phone, pin, firebaseUid",
      products: "++id, name, quantity, barcode",
      sales: "++id, timestamp, status, syncStatus",
      debts: "++id, type, customerName, status, timestamp",
      history: "++id, timestamp, type",
      documents: "++id, type, number, timestamp, saleId",
      metrics: "++id",
      outbox: "++id, collection, docId, timestamp",
    });

    this.version(10).stores({
      users: "++id, phone, pin, firebaseUid",
      products: "++id, name, quantity, barcode, bancaId",
      sales: "++id, timestamp, status, syncStatus, bancaId",
      debts: "++id, type, customerName, status, timestamp, bancaId",
      history: "++id, timestamp, type, bancaId",
      documents: "++id, type, number, timestamp, saleId",
      metrics: "++id",
      outbox: "++id, collection, docId, timestamp",
      bancas: "id, ownerUid, name",
      memberships: "id, bancaId, userUid, role, status",
      invitations: "id, bancaId, targetPhone, status, ownerUid",
    });

    this.version(11).stores({
      users: "++id, phone, pin, firebaseUid",
      products: "++id, name, quantity, barcode, bancaId",
      sales: "++id, timestamp, status, syncStatus, bancaId",
      debts: "++id, type, customerName, status, timestamp, bancaId",
      history: "++id, timestamp, type, bancaId",
      documents: "++id, type, number, timestamp, saleId",
      metrics: "++id",
      outbox: "++id, collection, docId, timestamp, state, operationId",
      bancas: "id, ownerUid, name",
      memberships: "id, bancaId, userUid, role, status",
      invitations: "id, bancaId, targetPhone, status, ownerUid",
    });

    this.version(12).stores({
      users: "++id, phone, pin, firebaseUid",
      products: "++id, name, quantity, barcode, bancaId",
      sales: "++id, timestamp, status, syncStatus, bancaId",
      debts: "++id, type, customerName, status, timestamp, bancaId",
      history: "++id, timestamp, type, bancaId",
      documents: "++id, type, number, timestamp, saleId",
      metrics: "++id",
      outbox: "++id, collection, docId, timestamp, state, operationId",
      bancas: "id, ownerUid, name",
      memberships: "id, bancaId, userUid, role, status",
      invitations: "id, bancaId, targetPhone, status, ownerUid",
    });

    this.version(13).stores({
      users: "++id, phone, pin, firebaseUid",
      products: "++id, name, quantity, barcode, bancaId",
      sales: "++id, timestamp, status, syncStatus, bancaId",
      debts: "++id, type, customerName, status, timestamp, bancaId",
      history: "++id, timestamp, type, bancaId",
      documents: "++id, type, number, timestamp, saleId",
      metrics: "++id",
      outbox: "++id, collection, docId, timestamp, state, operationId",
      bancas: "id, ownerUid, name",
      memberships: "id, bancaId, userUid, role, status",
      invitations: "id, bancaId, targetPhone, status, ownerUid",
    });

    this.version(14).stores({
      users: "++id, phone, pin, firebaseUid",
      products: "++id, name, quantity, barcode, bancaId",
      sales: "++id, timestamp, status, syncStatus, bancaId",
      debts: "++id, type, customerName, status, timestamp, bancaId",
      history: "++id, timestamp, type, bancaId",
      documents: "++id, type, number, timestamp, saleId",
      metrics: "++id",
      outbox: "++id, collection, docId, timestamp, state, operationId",
      bancas: "id, ownerUid, name",
      memberships: "id, bancaId, userUid, role, status",
      invitations: "id, bancaId, targetPhone, status, ownerUid",
      syncLogs:
        "++id, timestamp, type, category, status, collectionName, docId, origin, outboxState",
    });

    this.version(15).stores({
      users: "++id, phone, pin, firebaseUid",
      products: "++id, name, quantity, barcode, bancaId",
      sales: "++id, timestamp, status, syncStatus, bancaId",
      debts: "++id, type, customerName, status, timestamp, bancaId",
      history: "++id, timestamp, type, bancaId",
      documents: "++id, type, number, timestamp, saleId",
      metrics: "++id",
      outbox: "++id, collection, docId, timestamp, state, operationId",
      bancas: "id, ownerUid, name",
      memberships: "id, bancaId, userUid, role, status",
      invitations: "id, bancaId, targetPhone, status, ownerUid",
      syncLogs:
        "++id, timestamp, type, category, status, collectionName, docId, origin, outboxState",
      lilas_movements: "id, userUid, timestamp, type, operationType, bancaId",
    });

    this.version(16).stores({
      users: "++id, phone, pin, firebaseUid, docId",
      products: "++id, name, quantity, barcode, bancaId, docId",
      sales: "++id, timestamp, status, syncStatus, bancaId, docId",
      debts: "++id, type, customerName, status, timestamp, bancaId, docId",
      history: "++id, timestamp, type, bancaId, docId",
      documents: "++id, type, number, timestamp, saleId, docId",
      metrics: "++id",
      outbox: "++id, collection, docId, timestamp, state, operationId",
      bancas: "id, ownerUid, name, docId",
      memberships: "id, bancaId, userUid, role, status, docId",
      invitations: "id, bancaId, targetPhone, status, ownerUid, docId",
      syncLogs:
        "++id, timestamp, type, category, status, collectionName, docId, origin, outboxState",
      lilas_movements: "id, userUid, timestamp, type, operationType, bancaId, docId",
    });

    this.version(17).stores({ users: "++id, phone, firebaseUid, docId" });
    this.version(18).stores({
      accountArchives: "&phoneKey, ownerUid, archivedAt",
    });
    // The persistence boundary protects every profile source, including cloud
    // snapshots and backups, rather than relying on each caller to sanitize it.
    this.use({
      stack: "dbcore",
      name: "LocalCredentials",
      create: (down) => ({
        ...down,
        table: (name) => {
          const table = down.table(name);
          if (name !== "users") return table;
          return { ...table, mutate: async (request) => {
            if (request.type !== "add" && request.type !== "put") return table.mutate(request);
            const values = await Dexie.waitFor(Promise.all(request.values.map(async (value: any) => {
              const existing = value.id ? await table.get({ trans: request.trans, key: value.id }) : undefined;
              return protectLocalUser(value, existing);
            })));
            return table.mutate({ ...request, values });
          } };
        },
      }),
    });

    // The "_isCloudWrite" marker only tells the hooks above that a write came from the cloud.
    // It must never be stored: a stored marker hides the next cloud write from the hooks
    // (the diff no longer contains it), so the record is queued again, sent, echoed back, forever.
    this.use({
      stack: "dbcore",
      name: "strip-cloud-write-marker",
      level: 1.5, // below the hooks middleware (level 2), so hooks still see the marker
      create: (down) => ({
        ...down,
        table: (name) => {
          const table = down.table(name);
          return { ...table, mutate: (request) => {
            if (request.type === "add" || request.type === "put") {
              for (const value of request.values as any[]) {
                if (value && typeof value === "object" && "_isCloudWrite" in value) {
                  delete value._isCloudWrite;
                }
              }
            }
            return table.mutate(request);
          } };
        },
      }),
    });

    // Generate unique numeric IDs to prevent conflicts across devices
    let lastId = 0;
    const generateUniqueId = () => {
      const ts = Date.now();
      const rand = Math.floor(Math.random() * 1000);
      let id = ts * 1000 + rand;
      if (id <= lastId) {
        id = lastId + 1;
      }
      lastId = id;
      return id;
    };

    let notifyChangeTimer: any = null;
    const notifyChange = (_force?: boolean) => {
      if (notifyChangeTimer) clearTimeout(notifyChangeTimer);
      const delay = _force ? 30 : 80;
      notifyChangeTimer = setTimeout(() => {
        Dexie.ignoreTransaction(() => {
          writeCallbacks.forEach((cb) => {
            try {
              cb();
            } catch (e) {
              console.error("Error in write callback:", e);
            }
          });
          if (typeof window !== "undefined") {
            window.dispatchEvent(new CustomEvent("trigger-cloud-push-only"));
          }
        });
      }, delay);
    };

    // Robust context helper to identify cloud-initiated writes vs local user actions.
    // IMPORTANT: Never use the global `isLiveSyncingFromCloud` flag for creating/updating business records,
    // because background pulls/snapshots are async and would misclassify concurrent local sales/stock/debts as cloud writes!
    const isCloudOperation = (mods: any, obj?: any): boolean => {
      if (!mods) return false;
      // 1. Explicit cloud write indicator on modifications or object
      if (mods._isCloudWrite === true || mods._isCloudWrite === "true") {
        delete mods._isCloudWrite;
        return true;
      }
      // 2. Explicit sync confirmation (e.g. sync engine marking records synced)
      if (mods.syncStatus === "synced") {
        return true;
      }
      // 3. Object was marked as cloud write and mods only touch metadata
      if (obj && (obj._isCloudWrite === true || obj._isCloudWrite === "true")) {
        const modKeys = Object.keys(mods).filter((k) => k !== "_isCloudWrite");
        const isOnlyMetadata = modKeys.every(
          (k) => k === "syncStatus" || k === "updatedAt" || k === "lastSyncAt",
        );
        if (isOnlyMetadata) {
          return true;
        }
      }
      return false;
    };

    const trackOutbox = (
      collection: string,
      docId: string,
      operation: "create" | "update" | "delete",
      payload: any,
      _transaction?: any,
      bancaId?: string,
    ) => {
      const safePayload = JSON.parse(JSON.stringify(payload));
      delete safePayload._isCloudWrite;
      const operationId = `${collection}_${docId}_${operation}_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;

      let currentUid: string | undefined = undefined;
      try {
        const uStr = safeLocalStorage.getItem("minha_banca_user");
        if (uStr) currentUid = JSON.parse(uStr)?.firebaseUid;
      } catch (e) {}

      const effectiveUid = currentUid || safePayload.operatorUid || safePayload.userId;
      if (effectiveUid && String(effectiveUid).startsWith("demo-uid-")) {
        return; // Do not queue demo records into cloud outbox
      }
      if (String(bancaId || safePayload.bancaId || "").startsWith("demo-")) {
        return; // Demo shop data must never reach a real account in the cloud
      }

      const opRecord: OutboxOperation = {
        operationId,
        userId: effectiveUid,
        collection,
        docId: String(docId),
        operation,
        payload: safePayload,
        state: "PENDING",
        attempts: 0,
        bancaId: bancaId || safePayload.bancaId || undefined,
        timestamp: Date.now(),
      };

      const writeToOutbox = () => {
        if (this.outbox) {
          Dexie.ignoreTransaction(async () => {
            try {
              // Deduplicate outbox: remove any existing non-synced operations for the same document
              const existingOps = await this.outbox!.where("docId")
                .equals(String(docId))
                .filter((op) => op.collection === collection && op.state !== "SYNCED")
                .toArray();

              if (existingOps.length > 0) {
                // If an earlier operation was 'create' and this is 'update', keep 'create' with the latest merged payload
                if (operation === "update" && existingOps.some((ex) => ex.operation === "create")) {
                  opRecord.operation = "create";
                }
                // Accumulate stock deltas across deduplicated operations
                if (
                  collection === "products" &&
                  typeof opRecord.payload?._stockDelta === "number"
                ) {
                  let accumulatedDelta = 0;
                  for (const ex of existingOps) {
                    if (typeof ex.payload?._stockDelta === "number") {
                      accumulatedDelta += ex.payload._stockDelta;
                    }
                  }
                  opRecord.payload._stockDelta += accumulatedDelta;
                }
                await Promise.all(existingOps.map((op) => this.outbox!.delete(op.id!)));
              }

              await this.outbox!.add(opRecord).catch((err) => {
                console.warn("Failed to add outbox operation:", err);
              });

              if (collection === "sales") {
                console.log("[SALE_QUEUE]", opRecord);
              }
            } catch (e) {
              console.warn("Outbox write exception:", e);
            }
          });
        }
      };

      writeToOutbox();
    };

    // Creating hooks: assign high-entropy unique numeric IDs and notify sync
    this.users.hook("creating", (_primKey, obj) => {
      const isCloud = isCloudOperation(obj);
      if (!obj.id) {
        obj.id = generateUniqueId();
      }
      if (!obj.updatedAt) {
        obj.updatedAt = Date.now();
      }
      delete (obj as any)._isCloudWrite;
      if (!isCloud) {
        notifyChange(true);
      }
      return obj.id;
    });
    this.products.hook("creating", (_primKey, obj, transaction) => {
      const isCloud = isCloudOperation(obj);
      if (!obj.id) {
        obj.id = generateUniqueId();
      }
      if (!obj.updatedAt) {
        obj.updatedAt = Date.now();
      }
      if (!obj.syncStatus) {
        obj.syncStatus = isCloud ? "synced" : "pending";
      }
      delete (obj as any)._isCloudWrite;
      if (!isCloud) {
        trackOutbox("products", String(obj.id), "create", obj, transaction);
        notifyChange(true);
      }
      return obj.id;
    });
    this.sales.hook("creating", (_primKey, obj, transaction) => {
      const isCloud = isCloudOperation(obj);
      if (!obj.id) {
        obj.id = generateUniqueId();
      }
      if (!obj.updatedAt) {
        obj.updatedAt = Date.now();
      }
      if (!obj.syncStatus) {
        obj.syncStatus = isCloud ? "synced" : "pending";
      }
      delete (obj as any)._isCloudWrite;
      if (!isCloud) {
        trackOutbox("sales", String(obj.id), "create", obj, transaction);
        notifyChange(true);
      }
      return obj.id;
    });
    this.debts.hook("creating", (_primKey, obj, transaction) => {
      const isCloud = isCloudOperation(obj);
      if (!obj.id) {
        obj.id = generateUniqueId();
      }
      if (!obj.updatedAt) {
        obj.updatedAt = Date.now();
      }
      if (!obj.syncStatus) {
        obj.syncStatus = isCloud ? "synced" : "pending";
      }
      delete (obj as any)._isCloudWrite;
      if (!isCloud) {
        trackOutbox("debts", String(obj.id), "create", obj, transaction);
        notifyChange(true);
      }
      return obj.id;
    });
    this.history.hook("creating", (_primKey, obj, transaction) => {
      const isCloud = isCloudOperation(obj);
      if (!obj.id) {
        obj.id = generateUniqueId();
      }
      if (!obj.updatedAt) {
        obj.updatedAt = Date.now();
      }
      if (!obj.syncStatus) {
        obj.syncStatus = isCloud ? "synced" : "pending";
      }
      const metricsHandled = (obj as any)._metricsHandled === true;
      delete (obj as any)._metricsHandled;
      delete (obj as any)._isCloudWrite;
      // Atomic sales update metrics in the same transaction; cloud pulls recalculate after batching.
      if (!isCloud && !metricsHandled) triggerMetricsRecalculation();
      if (!isCloud) {
        trackOutbox("history", String(obj.id), "create", obj, transaction);
        notifyChange(true);
      }
      return obj.id;
    });
    this.documents.hook("creating", (_primKey, obj, transaction) => {
      const isCloud = isCloudOperation(obj);
      if (!obj.id) {
        obj.id = generateUniqueId();
      }
      if (!obj.updatedAt) {
        obj.updatedAt = Date.now();
      }
      if (!obj.syncStatus) {
        obj.syncStatus = isCloud ? "synced" : "pending";
      }
      delete (obj as any)._isCloudWrite;
      if (!isCloud) {
        trackOutbox("documents", String(obj.id), "create", obj, transaction);
        notifyChange(true);
      }
      return obj.id;
    });

    this.metrics.hook("creating", (_primKey, obj) => {
      if (!obj.id) obj.id = 1; // Always id=1
      if (!obj.updatedAt) obj.updatedAt = Date.now();
      obj.syncStatus = "synced";
      delete (obj as any)._isCloudWrite;
      // Metrics are an internal computed ledger summary; do NOT trigger notifyChange or cloud sync
      return obj.id;
    });

    // Updating hooks: notify sync of updates with monotonically increasing timestamps to survive clock drift
    this.users.hook("updating", (mods, _primKey, obj) => {
      const isCloud = isCloudOperation(mods, obj);
      if (isCloud || (mods as any).syncStatus === "synced") {
        (mods as any).syncStatus = "synced";
        delete (mods as any)._isCloudWrite;
        return;
      }
      const oldUpdatedAt = Number(obj?.updatedAt) || 0;
      (mods as any).updatedAt = Math.max(Date.now(), oldUpdatedAt + 1);
      notifyChange(true);
    });
    this.products.hook("updating", function (mods, _primKey, obj, transaction) {
      const isCloud = isCloudOperation(mods, obj);
      const modKeys = Object.keys(mods).filter((k) => k !== "_isCloudWrite");
      if (isCloud || (mods as any).syncStatus === "synced") {
        (mods as any).syncStatus = "synced";
        delete (mods as any)._isCloudWrite;
        return;
      }
      if (modKeys.length === 1 && modKeys[0] === "syncStatus") {
        return;
      }
      const oldUpdatedAt = Number(obj?.updatedAt) || 0;
      (mods as any).updatedAt = Math.max(Date.now(), oldUpdatedAt + 1);
      (mods as any).syncStatus = "pending";
      const payloadToSync = { ...obj, ...mods };
      if ((mods as any).quantity !== undefined && (obj as any).quantity !== undefined) {
        const delta = Number((mods as any).quantity) - Number((obj as any).quantity);
        if (!isNaN(delta) && delta !== 0) {
          (payloadToSync as any)._stockDelta = delta;
        }
      }
      delete (payloadToSync as any)._isCloudWrite;
      const targetDocId = String(_primKey || obj?.id || payloadToSync.id);
      trackOutbox(
        "products",
        targetDocId,
        "update",
        payloadToSync,
        transaction,
        obj?.bancaId || payloadToSync.bancaId,
      );
      notifyChange(true);
    });
    this.sales.hook("updating", function (mods, _primKey, obj, transaction) {
      const isCloud = isCloudOperation(mods, obj);
      const modKeys = Object.keys(mods).filter((k) => k !== "_isCloudWrite");
      if (isCloud || (mods as any).syncStatus === "synced") {
        (mods as any).syncStatus = "synced";
        delete (mods as any)._isCloudWrite;
        return;
      }
      if (modKeys.length === 1 && modKeys[0] === "syncStatus") {
        return;
      }
      const oldUpdatedAt = Number(obj?.updatedAt) || 0;
      (mods as any).updatedAt = Math.max(Date.now(), oldUpdatedAt + 1);
      (mods as any).syncStatus = "pending";
      const payloadToSync = { ...obj, ...mods };
      delete (payloadToSync as any)._isCloudWrite;
      const targetDocId = String(_primKey || obj?.id || payloadToSync.id);
      trackOutbox(
        "sales",
        targetDocId,
        "update",
        payloadToSync,
        transaction,
        obj?.bancaId || payloadToSync.bancaId,
      );
      notifyChange(true);
    });
    this.debts.hook("updating", function (mods, _primKey, obj, transaction) {
      const isCloud = isCloudOperation(mods, obj);
      const modKeys = Object.keys(mods).filter((k) => k !== "_isCloudWrite");
      if (isCloud || (mods as any).syncStatus === "synced") {
        (mods as any).syncStatus = "synced";
        delete (mods as any)._isCloudWrite;
        return;
      }
      if (modKeys.length === 1 && modKeys[0] === "syncStatus") {
        return;
      }
      const oldUpdatedAt = Number(obj?.updatedAt) || 0;
      (mods as any).updatedAt = Math.max(Date.now(), oldUpdatedAt + 1);
      (mods as any).syncStatus = "pending";
      const payloadToSync = { ...obj, ...mods };
      delete (payloadToSync as any)._isCloudWrite;
      const targetDocId = String(_primKey || obj?.id || payloadToSync.id);
      trackOutbox(
        "debts",
        targetDocId,
        "update",
        payloadToSync,
        transaction,
        obj?.bancaId || payloadToSync.bancaId,
      );
      notifyChange(true);
    });
    this.history.hook("updating", function (mods, _primKey, obj, transaction) {
      const isCloud = isCloudOperation(mods, obj);
      const modKeys = Object.keys(mods).filter((k) => k !== "_isCloudWrite");
      if (isCloud || (mods as any).syncStatus === "synced") {
        (mods as any).syncStatus = "synced";
        delete (mods as any)._isCloudWrite;
        return;
      }
      if (modKeys.length === 1 && modKeys[0] === "syncStatus") {
        return;
      }
      triggerMetricsRecalculation();
      const oldUpdatedAt = Number(obj?.updatedAt) || 0;
      (mods as any).updatedAt = Math.max(Date.now(), oldUpdatedAt + 1);
      (mods as any).syncStatus = "pending";
      const payloadToSync = { ...obj, ...mods };
      delete (payloadToSync as any)._isCloudWrite;
      trackOutbox("history", String(obj.id), "update", payloadToSync, transaction, obj.bancaId);
      notifyChange(true);
    });
    this.documents.hook("updating", function (mods, _primKey, obj, transaction) {
      const isCloud = isCloudOperation(mods, obj);
      const modKeys = Object.keys(mods).filter((k) => k !== "_isCloudWrite");
      if (isCloud || (mods as any).syncStatus === "synced") {
        (mods as any).syncStatus = "synced";
        delete (mods as any)._isCloudWrite;
        return;
      }
      if (modKeys.length === 1 && modKeys[0] === "syncStatus") {
        return;
      }
      const oldUpdatedAt = Number(obj?.updatedAt) || 0;
      (mods as any).updatedAt = Math.max(Date.now(), oldUpdatedAt + 1);
      (mods as any).syncStatus = "pending";
      const payloadToSync = { ...obj, ...mods };
      delete (payloadToSync as any)._isCloudWrite;
      trackOutbox("documents", String(obj.id), "update", payloadToSync, transaction, obj.bancaId);
      notifyChange(true);
    });

    this.metrics.hook("updating", (mods, _primKey, _obj) => {
      // Metrics are an internal computed ledger summary; do NOT trigger notifyChange or cloud sync
      (mods as any).syncStatus = "synced";
    });

    // Deleting hooks: notify sync of deletions and track them
    this.users.hook("deleting", (primKey) => {
      if (!isLiveSyncingFromCloud) {
        trackDeletion("users", primKey);
        notifyChange();
      }
    });
    this.products.hook("deleting", (primKey, obj: any) => {
      if (!isLiveSyncingFromCloud) {
        trackDeletion("products", primKey, obj?.bancaId);
        notifyChange();
      }
    });
    this.sales.hook("deleting", (primKey, obj: any) => {
      if (!isLiveSyncingFromCloud) {
        trackDeletion("sales", primKey, obj?.bancaId);
        notifyChange();
      }
    });
    this.debts.hook("deleting", (primKey, obj: any) => {
      if (!isLiveSyncingFromCloud) {
        trackDeletion("debts", primKey, obj?.bancaId);
        notifyChange();
      }
    });
    this.history.hook("deleting", (primKey, obj: any) => {
      if (!isLiveSyncingFromCloud) {
        trackDeletion("history", primKey, obj?.bancaId);
        triggerMetricsRecalculation();
        notifyChange();
      }
    });
    this.documents.hook("deleting", (primKey, obj: any) => {
      if (!isLiveSyncingFromCloud) {
        trackDeletion("documents", primKey, obj?.bancaId);
        notifyChange();
      }
    });
  }
}

export const db = new MinhaBancaDB();

// Self-healing: remove cloud markers stored by earlier versions, once per device, before the
// cloud listeners replay their data. Each record is rewritten as a cloud write, so nothing is queued.
if (typeof window !== "undefined" && !safeLocalStorage.getItem("minha_banca_cloud_write_scrub_v2")) {
  Dexie.ignoreTransaction(async () => {
    try {
      const tables = [db.products, db.sales, db.debts, db.history, db.documents, db.metrics];
      for (const table of tables) {
        await (table as any)
          .filter((rec: any) => rec._isCloudWrite !== undefined)
          .modify((rec: any) => {
            delete rec._isCloudWrite;
          });
      }
      safeLocalStorage.setItem("minha_banca_cloud_write_scrub_v2", "true");
    } catch (e) {
      // Non-fatal; a later launch can retry.
    }
  });
}

export interface DeletionRecord {
  collection: string;
  id: string;
  deletedAt: number;
  bancaId?: string;
}

function getDeletionKey(): string {
  try {
    const userStr = safeLocalStorage.getItem("minha_banca_user");
    if (userStr) {
      const u = JSON.parse(userStr);
      if (u && u.firebaseUid) return `minha_banca_deleted_records_${u.firebaseUid}`;
    }
  } catch (e) {}
  return "minha_banca_deleted_records";
}

/**
 * Safely registers a deletion to the local queue so it can be pushed incrementally.
 * Prevents catastrophic cloud-clearing events when a device syncs with empty/partial tables.
 */
export function trackDeletion(collectionName: string, id: any, bancaId?: string) {
  if (isLiveSyncingFromCloud) return;
  try {
    const key = getDeletionKey();
    const queueStr = safeLocalStorage.getItem(key);
    const queue: DeletionRecord[] = queueStr ? JSON.parse(queueStr) : [];
    const idStr = String(id);
    if (!queue.some((d) => d.collection === collectionName && d.id === idStr)) {
      queue.push({
        collection: collectionName,
        id: idStr,
        deletedAt: Date.now(),
        bancaId,
      });
      safeLocalStorage.setItem(key, JSON.stringify(queue));
      console.log(`[DeletionTracker] Tracked local deletion of ${collectionName}/${idStr}`);
    }
  } catch (err) {
    console.error("Failed to track deletion in safeLocalStorage:", err);
  }
}

export function getPendingDeletions(): DeletionRecord[] {
  try {
    const key = getDeletionKey();
    const queueStr = safeLocalStorage.getItem(key);
    return queueStr ? JSON.parse(queueStr) : [];
  } catch (err) {
    console.error("Failed to get pending deletions:", err);
    return [];
  }
}

export function clearPendingDeletion(collectionName: string, id: string) {
  try {
    const key = getDeletionKey();
    const queueStr = safeLocalStorage.getItem(key);
    if (!queueStr) return;
    const queue: DeletionRecord[] = JSON.parse(queueStr);
    const idStr = String(id);
    const filtered = queue.filter((d) => !(d.collection === collectionName && d.id === idStr));
    safeLocalStorage.setItem(key, JSON.stringify(filtered));
    console.log(`[DeletionTracker] Cleared pending deletion of ${collectionName}/${idStr}`);
  } catch (err) {
    console.error("Failed to clear pending deletion:", err);
  }
}

/**
 * Recovers any outbox operations that were left in 'IN_FLIGHT' for too long (e.g. crash, tab close, network hang)
 * and resets them back to 'PENDING'.
 */
export async function recoverStaleInFlightOperations(maxAgeMs = 8000): Promise<number> {
  try {
    const now = Date.now();
    const allOps = await db.outbox.toArray();
    let recoveredCount = 0;

    for (const op of allOps) {
      if (
        op.state === "IN_FLIGHT" &&
        (now - (op.lastAttemptAt || 0) > maxAgeMs || !op.lastAttemptAt)
      ) {
        await db.outbox.update(op.id!, {
          state: "PENDING",
          lastError: "Recuperado de tentativa anterior que excedeu tempo limite",
        });
        recoveredCount++;
      } else if (!op.state) {
        // Migration of legacy ops without state
        await db.outbox.update(op.id!, {
          state: "PENDING",
          attempts: 0,
        });
      }
    }
    if (recoveredCount > 0) {
      console.log(
        `[OutboxRecovery] Recovered ${recoveredCount} stale IN_FLIGHT operations back to PENDING`,
      );
    }
    return recoveredCount;
  } catch (e) {
    console.warn("[OutboxRecovery] Error recovering stale ops:", e);
    return 0;
  }
}

/**
 * Returns all pending outbox operations sorted by timestamp
 */
export async function getPendingOutboxOperations(): Promise<OutboxOperation[]> {
  try {
    await recoverStaleInFlightOperations();
    const ops = await db.outbox.toArray();
    return ops.filter((op) => op.state !== "SYNCED" && op.state !== "FATAL_ERROR");
  } catch (e) {
    console.error("[Outbox] Failed to get pending operations:", e);
    return [];
  }
}

/**
 * Returns outbox stats broken down by state
 */
export async function getOutboxStats() {
  try {
    const ops = await db.outbox.toArray();
    let pending = 0;
    let inFlight = 0;
    let synced = 0;
    let retryableError = 0;
    let fatalError = 0;

    for (const op of ops) {
      const state = op.state || "PENDING";
      if (state === "PENDING") pending++;
      else if (state === "IN_FLIGHT") inFlight++;
      else if (state === "SYNCED") synced++;
      else if (state === "RETRYABLE_ERROR") retryableError++;
      else if (state === "FATAL_ERROR") fatalError++;
    }

    return {
      total: ops.length,
      pending,
      inFlight,
      synced,
      retryableError,
      fatalError,
      operations: ops,
    };
  } catch (e) {
    return {
      total: 0,
      pending: 0,
      inFlight: 0,
      synced: 0,
      retryableError: 0,
      fatalError: 0,
      operations: [],
    };
  }
}

/**
 * Clears old already-synced operations from outbox
 */
export async function clearSyncedOutbox(): Promise<void> {
  try {
    const syncedOps = await db.outbox.filter((op) => op.state === "SYNCED").toArray();
    for (const op of syncedOps) {
      if (op.id) {
        await db.outbox.delete(op.id);
      }
    }
  } catch (e) {
    console.warn("[Outbox] Error clearing synced ops:", e);
  }
}

/**
 * Automatically prunes excess storage (synced outbox operations, old documents)
 * when browser quota pressure or QuotaExceededError is detected.
 */
export async function cleanupExcessStorage(): Promise<void> {
  try {
    // Pending operations are durable, regardless of their age or retry count.
    const now = Date.now();
    const outboxOps = await db.outbox.toArray().catch(() => []);
    const opsToDelete = outboxOps.filter(
      (op) =>
        op.state === "SYNCED",
    );
    for (const op of opsToDelete) {
      if (op.id) await db.outbox.delete(op.id).catch(() => {});
    }

    // 2. Clear old generated documents older than 30 days if any
    const thirtyDaysAgo = now - 30 * 24 * 60 * 60 * 1000;
    const docs = await db.documents.toArray().catch(() => []);
    const docsToDelete = docs.filter((d) => {
      const ts = d.timestamp instanceof Date ? d.timestamp.getTime() : Number(d.timestamp);
      return d.syncStatus === "synced" && ts && ts < thirtyDaysAgo;
    });
    for (const doc of docsToDelete) {
      if (doc.id) await db.documents.delete(doc.id).catch(() => {});
    }

    // 3. Request persistent storage from browser if available
    if (
      typeof navigator !== "undefined" &&
      (navigator as any).storage &&
      (navigator as any).storage.persist
    ) {
      (navigator as any).storage.persist().catch(() => {});
    }
  } catch (err) {
    console.warn("[Storage] Error during storage cleanup:", err);
  }
}

/**
 * Completely clears all local data from Dexie DB, localStorage, and sessionStorage.
 * Used during logout or when switching accounts to ensure absolute isolation.
 */
export async function clearAllData(options: { preserveAccountArchives?: boolean } = {}) {
  console.log("Starting absolute data wipe for account isolation...");

  // Disable live sync callbacks during the wipe to prevent accidental cloud deletion
  isLiveSyncingFromCloud = true;

  try {
    // 1. Clear Dexie Tables
    try {
      console.log("Clearing all tables for absolute isolation...");
      await db.users.clear().catch((e) => console.error("Failed to clear users:", e));
      await db.products.clear().catch((e) => console.error("Failed to clear products:", e));
      await db.sales.clear().catch((e) => console.error("Failed to clear sales:", e));
      await db.debts.clear().catch((e) => console.error("Failed to clear debts:", e));
      await db.history.clear().catch((e) => console.error("Failed to clear history:", e));
      await db.documents.clear().catch((e) => console.error("Failed to clear documents:", e));
      await db.metrics.clear().catch((e) => console.error("Failed to clear metrics:", e));
      await db.bancas.clear().catch((e) => console.error("Failed to clear bancas:", e));
      await db.memberships.clear().catch((e) => console.error("Failed to clear memberships:", e));
      await db.invitations.clear().catch((e) => console.error("Failed to clear invitations:", e));
      await db.outbox.clear().catch((e) => console.error("Failed to clear outbox:", e));
      if (db.syncLogs)
        await db.syncLogs.clear().catch((e) => console.error("Failed to clear syncLogs:", e));
      if (db.lilas_movements)
        await db.lilas_movements.clear().catch((e) => console.error("Failed to clear Lilás movements:", e));
      if (db.accountArchives && !options.preserveAccountArchives)
        await db.accountArchives.clear().catch((e) => console.error("Failed to clear account archives:", e));
      console.log("Tables cleared successfully.");
    } catch (err) {
      console.error("Unexpected error during table clear:", err);
    }

    // 2. Clear Storage
    try {
      console.log("Clearing local/session storage...");
      const userKey = "minha_banca_user";
      localStorage.removeItem(userKey);
      sessionStorage.clear();

      // Clear every single key in localStorage to be 100% sure
      const keys = Object.keys(localStorage);
      for (const key of keys) {
        // Which app version this device runs and when it arrived is not account data.
        if (key.startsWith("minha_banca_app_")) continue;
        localStorage.removeItem(key);
      }

      // Clear any pending deletion tracking queue as well!
      safeLocalStorage.removeItem("minha_banca_deleted_records");

      console.log("Storage cleared successfully.");
    } catch (err) {
      console.warn("Failed to clear storage:", err);
    }

    console.log("Absolute data wipe completed.");
    invalidateLiveQueryCache();
  } finally {
    activeSyncsCounter = 0;
    isLiveSyncingFromCloud = false;
  }
}

/** Resumable migration: no plaintext is removed until hashing succeeds. */
export async function migrateLocalCredentials() {
  for (const user of await db.users.toArray()) {
    if (user.pin || user.pinCode || user.password || user.passcode || user.senha) {
      await db.users.put(await protectLocalUser(user));
    }
  }
}

const last9 = (v: unknown) => String(v ?? "").replace(/\D/g, "").slice(-9);

const ACCOUNT_TABLE_NAMES = [
  "users", "products", "sales", "debts", "history", "documents", "metrics",
  "bancas", "memberships", "invitations", "outbox", "syncLogs", "lilas_movements",
] as const;

const ACCOUNT_STORAGE_KEYS = [
  "minha_banca_user",
  "minha_banca_active_banca_id",
  "minha_banca_last_sync_time",
  "minha_banca_last_sync_status",
  "minha_banca_last_sync_ok_at",
  "minha_banca_canonical_uid",
] as const;

export interface AccountArchive {
  phoneKey: string;
  ownerUid?: string;
  archivedAt: number;
  hasPendingWork: boolean;
  tables: Partial<Record<(typeof ACCOUNT_TABLE_NAMES)[number], any[]>>;
  storage: Record<string, string | null>;
  deletionKey: string;
  deletionQueue: string | null;
}

export interface AccountIsolationOptions {
  /** Attempt an online push using the previous account before archiving its work. */
  trySync?: () => Promise<unknown>;
}

function isDemoRecord(record: any): boolean {
  if (!record) return false;
  return Boolean(
    record.isDemo ||
    String(record.bancaId || "").startsWith("demo-") ||
    String(record.id || "").startsWith("demo-banca-") ||
    String(record.firebaseUid || "").startsWith("demo-uid-") ||
    String(record.operatorUid || "").startsWith("demo-uid-") ||
    String(record.userUid || "").startsWith("demo-uid-") ||
    String(record.userId || "").startsWith("demo-uid-") ||
    String(record.payload?.bancaId || "").startsWith("demo-") ||
    String(record.payload?.operatorUid || "").startsWith("demo-uid-")
  );
}

async function deleteDemoRecords(): Promise<boolean> {
  let found = false;
  for (const name of ACCOUNT_TABLE_NAMES) {
    const table = db.table(name);
    const demoIds = await table.filter(isDemoRecord).primaryKeys();
    if (demoIds.length) {
      found = true;
      await table.bulkDelete(demoIds);
    }
  }
  return found;
}

function deletionStorageFor(user: any): { key: string; value: string | null; count: number } {
  const key = user?.firebaseUid
    ? `minha_banca_deleted_records_${user.firebaseUid}`
    : "minha_banca_deleted_records";
  const value = safeLocalStorage.getItem(key);
  try {
    const queue = value ? JSON.parse(value) : [];
    return { key, value, count: Array.isArray(queue) ? queue.length : 0 };
  } catch {
    return { key, value, count: value ? 1 : 0 };
  }
}

async function inspectPendingWork(user: any) {
  const businessTables = [
    db.products, db.sales, db.debts, db.history, db.documents, db.lilas_movements,
  ];
  const pendingStatuses = new Set(["pending", "error", "quota_exceeded"]);
  let pendingRecords = 0;
  for (const table of businessTables) {
    pendingRecords += await table
      .filter((record: any) => pendingStatuses.has(String(record.syncStatus || "").toLowerCase()) && !isDemoRecord(record))
      .count();
  }
  const outbox = await db.outbox.toArray();
  const realOutbox = outbox.filter((op) => !isDemoRecord(op) && op.state !== "SYNCED" && op.state !== "FATAL_ERROR");
  const retainedOutbox = outbox.filter((op) => !isDemoRecord(op) && op.state !== "SYNCED");
  const deletions = deletionStorageFor(user);
  return {
    hasPendingWork: pendingRecords + realOutbox.length + deletions.count > 0,
    hasWorkToArchive: pendingRecords + retainedOutbox.length + deletions.count > 0,
  };
}

function accountSnapshot(user: any, hasPendingWork: boolean): AccountArchive {
  const deletion = deletionStorageFor(user);
  return {
    phoneKey: last9(user?.phone),
    ...(user?.firebaseUid ? { ownerUid: user.firebaseUid } : {}),
    archivedAt: Date.now(),
    hasPendingWork,
    tables: {},
    storage: {
      ...Object.fromEntries(ACCOUNT_STORAGE_KEYS.map((key) => [key, safeLocalStorage.getItem(key)])),
      minha_banca_user: user?.phone ? JSON.stringify(user) : null,
    },
    deletionKey: deletion.key,
    deletionQueue: deletion.value,
  };
}

async function restoreAccountArchive(archive: AccountArchive) {
  for (const name of ACCOUNT_TABLE_NAMES) {
    const records = archive.tables[name] || [];
    if (!records.length) continue;
    const table = db.table(name);
    // Suppress local-write hooks while restoring; the original outbox is restored verbatim.
    const values = name === "outbox"
      ? records
      : records.map((record) => ({ ...record, _isCloudWrite: true }));
    await table.bulkPut(values);
  }
  for (const [key, value] of Object.entries(archive.storage)) {
    if (value === null) safeLocalStorage.removeItem(key);
    else safeLocalStorage.setItem(key, value);
  }
  if (archive.deletionQueue) safeLocalStorage.setItem(archive.deletionKey, archive.deletionQueue);
  else safeLocalStorage.removeItem(archive.deletionKey);
}

function clearAccountSessionStorage(user?: any) {
  for (const key of [
    ...ACCOUNT_STORAGE_KEYS,
    "minha_banca_real_user_backup",
    "minha_banca_deleted_records",
    ...(user?.firebaseUid ? [`minha_banca_deleted_records_${user.firebaseUid}`] : []),
  ]) safeLocalStorage.removeItem(key);
}

/**
 * Switch accounts without ever refusing login or deleting unsent business work.
 * A foreign account with pending work is archived atomically and restored only
 * when that phone logs in again. Legacy records without syncStatus are not pending.
 */
export async function isolateLocalDataForPhone(
  phone: string,
  options: AccountIsolationOptions = {},
): Promise<boolean> {
  const target = last9(phone);
  if (!target) return false;
  let preservedPendingWork = false;

  try {
    let saved: any = null;
    try { saved = JSON.parse(safeLocalStorage.getItem("minha_banca_user") || "null"); } catch {}
    const hadDemoSession = String(saved?.firebaseUid || "").startsWith("demo-uid-");
    const hadDemoRecords = await db.users.filter(isDemoRecord).count() +
      await db.products.filter(isDemoRecord).count() +
      await db.sales.filter(isDemoRecord).count() +
      await db.bancas.filter(isDemoRecord).count() > 0;
    if (hadDemoSession || hadDemoRecords) await deleteDemoRecords();

    const users = (await db.users.toArray()).filter((user) => !isDemoRecord(user));
    let realBackup: any = null;
    try { realBackup = JSON.parse(safeLocalStorage.getItem("minha_banca_real_user_backup") || "null"); } catch {}
    const foreignUser = users.find((user) => last9(user.phone) !== target) || null;
    const owner = (!isDemoRecord(saved) && saved?.phone && last9(saved.phone) !== target ? saved : null) ||
      foreignUser ||
      (realBackup?.phone && last9(realBackup.phone) !== target ? realBackup : null) ||
      (!isDemoRecord(saved) && saved?.phone ? saved : null) ||
      (realBackup?.phone ? realBackup : null) || users[0] || null;
    const foreign = Boolean(
      users.some((user) => last9(user.phone) !== target) ||
      (owner?.phone && last9(owner.phone) !== target)
    );
    const targetArchive = await db.accountArchives.get(target).catch(() => undefined);

    if (!foreign) {
      if (hadDemoSession || hadDemoRecords) {
        if (owner?.phone && last9(owner.phone) === target) {
          safeLocalStorage.setItem("minha_banca_user", JSON.stringify(owner));
        } else if (!owner) {
          safeLocalStorage.removeItem("minha_banca_user");
        }
        safeLocalStorage.removeItem("minha_banca_real_user_backup");
      }
      if (targetArchive) {
        isLiveSyncingFromCloud = true;
        try {
          await db.transaction("rw", [...ACCOUNT_TABLE_NAMES.map((name) => db.table(name)), db.accountArchives], async () => {
            await restoreAccountArchive(targetArchive);
            await db.accountArchives.delete(target);
          });
          preservedPendingWork = targetArchive.hasPendingWork;
        } finally {
          activeSyncsCounter = 0;
          isLiveSyncingFromCloud = false;
        }
      }
      invalidateLiveQueryCache();
      return preservedPendingWork;
    }

    let pending = await inspectPendingWork(owner);
    if (pending.hasPendingWork && options.trySync && typeof navigator !== "undefined" && navigator.onLine) {
      try { await options.trySync(); } catch (error) {
        console.warn("[Isolation] Pre-switch sync failed; preserving account data.", error);
      }
      pending = await inspectPendingWork(owner);
    }

    const shouldArchive = pending.hasWorkToArchive && owner?.phone;
    const archive = shouldArchive ? accountSnapshot(owner, pending.hasPendingWork) : null;
    if (archive) {
      for (const name of ACCOUNT_TABLE_NAMES) archive.tables[name] = await db.table(name).toArray();
    }

    isLiveSyncingFromCloud = true;
    try {
      await db.transaction("rw", [...ACCOUNT_TABLE_NAMES.map((name) => db.table(name)), db.accountArchives], async () => {
        // The archive and the active-table wipe commit together. A failed archive
        // therefore leaves the original records untouched rather than losing them.
        if (archive) await db.accountArchives.put(archive);
        for (const name of ACCOUNT_TABLE_NAMES) await db.table(name).clear();
        if (targetArchive) {
          await restoreAccountArchive(targetArchive);
          await db.accountArchives.delete(target);
          preservedPendingWork = targetArchive.hasPendingWork;
        }
      });
      if (archive) preservedPendingWork = true;
      clearAccountSessionStorage(owner);
      if (targetArchive) {
        for (const [key, value] of Object.entries(targetArchive.storage)) {
          if (value !== null) safeLocalStorage.setItem(key, value);
        }
      }
    } finally {
      activeSyncsCounter = 0;
      isLiveSyncingFromCloud = false;
    }
    invalidateLiveQueryCache();
  } catch (error) {
    // Login must remain available even if browser storage fails. Dexie's atomic
    // transaction keeps the original account intact when an archive cannot finish.
    console.warn("[Isolation] Account switch continued without discarding local data:", error);
  } finally {
    activeSyncsCounter = 0;
    isLiveSyncingFromCloud = false;
  }
  return preservedPendingWork;
}

// In-memory cache for Live Query results to prevent momentary "00" flicker on tab switches or component re-renders
const liveQueryMemoryCache = new Map<string, any>();

export function invalidateLiveQueryCache() {
  liveQueryMemoryCache.clear();
}

// Reactive Hook for Dexie Live Queries in React
export function useLiveQuery<T>(
  querier: () => Promise<T> | T,
  deps: any[] = [],
  defaultValue: T,
): T {
  const querierKey = querier.toString();
  const cacheKey = querierKey + (deps.length > 0 ? JSON.stringify(deps) : "");

  const [value, setValue] = useState<T>(() => {
    if (liveQueryMemoryCache.has(cacheKey)) {
      const cached = liveQueryMemoryCache.get(cacheKey);
      if (cached !== undefined) return cached;
    }
    return defaultValue;
  });

  useEffect(() => {
    let isMounted = true;

    // Dexie liveQuery already observes bulkPut/bulkDelete from cloud sync.
    // A second global refresh here used to rerun every query in every tab.
    const observable = liveQuery(querier);
    const subscription = observable.subscribe({
      next: (val) => {
        if (isMounted && val !== undefined) {
          liveQueryMemoryCache.set(cacheKey, val);
          setValue(val);
        }
      },
      error: (err) => console.error("useLiveQuery error:", err),
    });

    return () => {
      isMounted = false;
      subscription.unsubscribe();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  return value;
}

// In-memory fallback for financial metrics if storage quota is constrained
let inMemoryMetrics: FinancialMetrics = {
  id: 1,
  availableBalance: 0,
  totalProfit: 0,
  workingCapital: 0,
  updatedAt: Date.now(),
  syncStatus: "synced",
};

// Helpers to calculate financial indicators reactively
export async function applyFinancialImpact(balanceImpact: number, profitImpact: number) {
  return Dexie.ignoreTransaction(async () => {
    let metrics: FinancialMetrics | undefined;
    try {
      metrics = await db.metrics.get(1);
    } catch (e) {}
    if (!metrics) {
      metrics = inMemoryMetrics || {
        id: 1,
        availableBalance: 0,
        totalProfit: 0,
        workingCapital: 0,
      };
    }

    // Incrementally update
    metrics.availableBalance = Math.max(0, metrics.availableBalance + balanceImpact);
    metrics.totalProfit = Math.max(0, metrics.totalProfit + profitImpact);
    metrics.workingCapital = Math.max(0, metrics.availableBalance - metrics.totalProfit);
    metrics.updatedAt = Date.now();
    metrics.syncStatus = "synced";

    inMemoryMetrics = { ...metrics };

    try {
      await db.metrics.put({ ...metrics, _isCloudWrite: true });
    } catch (e: any) {
      console.warn("[Metrics] Storage quota reached updating metrics, kept in memory cache:", e);
      cleanupExcessStorage().catch(() => {});
    }
  });
}

export async function recalculateFinancialMetrics(): Promise<FinancialMetrics> {
  return Dexie.ignoreTransaction(async () => {
    let historyLogs: FinancialLog[] = [];
    try {
      historyLogs = await db.history.toArray();
    } catch (e) {
      console.warn("Failed to read history for metrics calculation:", e);
    }

    let availableBalance = 0;
    let totalProfit = 0;

    if (historyLogs.length > 0) {
      for (const log of historyLogs) {
        if (!(log as any).deleted) {
          availableBalance += Number(log.balanceImpact) || 0;
          totalProfit += Number(log.profitImpact) || 0;
        }
      }
    } else {
      // If history has not yet synced or is empty, use inMemoryMetrics if available rather than sales alone,
      // because sales alone lacks all withdrawals, expenses, adjustments, and debt payments.
      if (inMemoryMetrics && inMemoryMetrics.availableBalance > 0) {
        availableBalance = inMemoryMetrics.availableBalance;
        totalProfit = inMemoryMetrics.totalProfit;
      }
    }

    const roundedBal = Math.round(availableBalance * 100) / 100;
    const roundedProfit = Math.round(totalProfit * 100) / 100;

    // Ensure values don't go below 0 inappropriately or represent correct ledger
    const computed: FinancialMetrics = {
      id: 1,
      availableBalance: Math.max(0, roundedBal),
      totalProfit: Math.max(0, roundedProfit),
      workingCapital: Math.max(0, Math.round((roundedBal - roundedProfit) * 100) / 100),
      updatedAt: Date.now(),
      syncStatus: "synced",
    };

    inMemoryMetrics = { ...computed };

    try {
      await db.metrics.put({ ...computed, _isCloudWrite: true });
    } catch (putErr: any) {
      console.warn(
        "[Metrics] Storage quota reached persisting metrics to IndexedDB, using memory cache:",
        putErr,
      );
      cleanupExcessStorage().catch(() => {});
    }

    return computed;
  });
}

export async function calculateFinancials() {
  return Dexie.ignoreTransaction(async () => {
    let metrics: FinancialMetrics | undefined;
    try {
      metrics = await db.metrics.get(1);
    } catch (e) {}
    if (!metrics) {
      metrics = inMemoryMetrics || (await recalculateFinancialMetrics());
    }
    return {
      availableBalance: metrics.availableBalance || 0,
      totalProfit: metrics.totalProfit || 0,
      workingCapital: metrics.workingCapital || 0,
    };
  });
}
