import { db as dexieDb } from "../db/db";
import {
  SyncLogEntry,
  SyncLogCategory,
  SyncLogStatus,
  SnapshotOrigin,
  OutboxState,
} from "../types";
import { detectDeviceOrigin } from "../lib/deviceUtils";
import { safeFormatDateTime } from "../lib/dateUtils";

const MAX_LOG_ENTRIES = 1200;
const PRUNE_THRESHOLD = 1500;
let writeCounter = 0;
let isPruning = false;

/**
 * Inserts a persistent diagnostic log into IndexedDB (dexieDb.syncLogs).
 * Automatically throttles pruning to keep storage lightweight.
 */
export async function addSyncLog(
  entry: Omit<SyncLogEntry, "id" | "timestamp"> & { timestamp?: number },
): Promise<void> {
  try {
    if (!dexieDb.syncLogs) return;

    const record: SyncLogEntry = {
      ...entry,
      timestamp: entry.timestamp || Date.now(),
    };

    await dexieDb.syncLogs.add(record);

    // Notify UI in real-time
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("sync-log-added", { detail: record }));
    }

    // Periodic lightweight pruning check
    writeCounter++;
    if (writeCounter % 50 === 0 && !isPruning) {
      pruneOldLogsIfNeeded().catch(() => {});
    }
  } catch (err) {
    // Non-blocking: never crash core operations due to diagnostic logging
    console.warn("[SyncLogService] Failed to record sync log:", err);
  }
}

/**
 * Records an Outbox lifecycle event (PENDING, IN_FLIGHT, SYNCED, RETRYABLE_ERROR, FATAL_ERROR, etc.)
 */
export async function logOutboxState(params: {
  collectionName: string;
  docId: string;
  state: OutboxState;
  operation?: "create" | "update" | "delete";
  attempts?: number;
  error?: string;
  details?: string;
  bancaId?: string;
  targetUid?: string;
}): Promise<void> {
  let status: SyncLogStatus = "info";
  if (params.state === "SYNCED") {
    status = "success";
  } else if (
    params.state === "FATAL_ERROR" ||
    params.state === "RETRYABLE_ERROR" ||
    params.state === "QUOTA_EXCEEDED" ||
    params.state === "PERMISSION_ERROR"
  ) {
    status = "error";
  }

  await addSyncLog({
    type: "outbox_state",
    category: "outbox",
    status,
    collectionName: params.collectionName,
    docId: params.docId,
    operation: params.operation,
    outboxState: params.state,
    origin: "local",
    error: params.error,
    details:
      params.details ||
      `Outbox estado: ${params.state}${params.attempts ? ` (Tentativa ${params.attempts})` : ""}`,
    bancaId: params.bancaId,
    targetUid: params.targetUid,
  });
}

/**
 * Records a direct Firestore cloud response (success or error)
 */
export async function logFirestoreResponse(params: {
  collectionName: string;
  docId: string;
  operation: "create" | "update" | "delete" | "read" | "snapshot" | "batch_write";
  status: "success" | "error";
  durationMs?: number;
  error?: string;
  errorCode?: string;
  details?: string;
  targetUid?: string;
  bancaId?: string;
}): Promise<void> {
  await addSyncLog({
    type: "firestore_response",
    category: "write",
    status: params.status,
    collectionName: params.collectionName,
    docId: params.docId,
    operation: params.operation,
    origin: "cloud",
    durationMs: params.durationMs,
    error: params.error,
    errorCode: params.errorCode,
    details:
      params.details ||
      (params.status === "success"
        ? `Firestore resposta: Sucesso na nuvem (${params.durationMs ? `${params.durationMs}ms` : "ok"})`
        : `Firestore erro: ${params.errorCode || ""} - ${params.error || "Falha na escrita"}`),
    targetUid: params.targetUid,
    bancaId: params.bancaId,
  });
}

/**
 * Records a real-time Firestore onSnapshot listener update, tracking origin (cache vs server)
 */
export async function logFirestoreSnapshot(params: {
  collectionName: string;
  fromCache: boolean;
  hasPendingWrites: boolean;
  size: number;
  changeTypes?: { added: number; modified: number; removed: number };
  docIds?: string[];
  details?: string;
  targetUid?: string;
  bancaId?: string;
}): Promise<void> {
  const origin: SnapshotOrigin = params.fromCache ? "cache" : "server";
  const changeSummary = params.changeTypes
    ? `[+${params.changeTypes.added} ~${params.changeTypes.modified} -${params.changeTypes.removed}]`
    : "";

  await addSyncLog({
    type: "firestore_snapshot",
    category: "snapshot",
    status: params.fromCache ? "info" : "success",
    collectionName: params.collectionName,
    origin,
    hasPendingWrites: params.hasPendingWrites,
    itemCount: params.size,
    details:
      params.details ||
      `Snapshot via ${origin.toUpperCase()} (${params.size} docs) ${changeSummary}${params.hasPendingWrites ? " [Possui escritas locais pendentes]" : ""}`,
    targetUid: params.targetUid,
    bancaId: params.bancaId,
  });
}

/**
 * Records a bulk or incremental cloud pull operation
 */
export async function logCloudPull(params: {
  collectionName?: string;
  status: "success" | "error";
  itemCount?: number;
  durationMs?: number;
  fromCache?: boolean;
  error?: string;
  details?: string;
  targetUid?: string;
}): Promise<void> {
  await addSyncLog({
    type: "cloud_pull",
    category: "pull",
    status: params.status,
    collectionName: params.collectionName,
    origin: params.fromCache ? "cache" : "server",
    itemCount: params.itemCount,
    durationMs: params.durationMs,
    error: params.error,
    details:
      params.details ||
      `Cloud Pull ${params.status === "success" ? "concluído" : "falhou"}${params.itemCount !== undefined ? ` (${params.itemCount} itens)` : ""}${params.durationMs ? ` em ${params.durationMs}ms` : ""}`,
    targetUid: params.targetUid,
  });
}

/**
 * Retrieves the most recent sync logs with optional filters
 */
export async function getSyncLogs(options?: {
  limit?: number;
  category?: SyncLogCategory | "all";
  status?: SyncLogStatus | "all";
  collectionName?: string | "all";
  origin?: SnapshotOrigin | "all";
}): Promise<SyncLogEntry[]> {
  try {
    if (!dexieDb.syncLogs) return [];

    const limit = options?.limit || 200;
    let collection = dexieDb.syncLogs.orderBy("timestamp").reverse();

    let logs = await collection.limit(limit * 3).toArray();

    if (options?.category && options.category !== "all") {
      logs = logs.filter((l) => l.category === options.category);
    }
    if (options?.status && options.status !== "all") {
      logs = logs.filter((l) => l.status === options.status);
    }
    if (options?.collectionName && options.collectionName !== "all") {
      logs = logs.filter((l) => l.collectionName === options.collectionName);
    }
    if (options?.origin && options.origin !== "all") {
      logs = logs.filter((l) => l.origin === options.origin);
    }

    return logs.slice(0, limit);
  } catch (err) {
    console.warn("[SyncLogService] Error querying sync logs:", err);
    return [];
  }
}

/**
 * Clears all persistent sync logs in IndexedDB
 */
export async function clearSyncLogs(): Promise<void> {
  try {
    if (dexieDb.syncLogs) {
      await dexieDb.syncLogs.clear();
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("sync-logs-cleared"));
      }
    }
  } catch (err) {
    console.error("[SyncLogService] Error clearing sync logs:", err);
  }
}

/**
 * Prunes older entries if log count exceeds threshold
 */
async function pruneOldLogsIfNeeded(): Promise<void> {
  if (isPruning || !dexieDb.syncLogs) return;
  isPruning = true;
  try {
    const totalCount = await dexieDb.syncLogs.count();
    if (totalCount > PRUNE_THRESHOLD) {
      const itemsToDeleteCount = totalCount - MAX_LOG_ENTRIES;
      const oldestKeys = await dexieDb.syncLogs
        .orderBy("timestamp")
        .limit(itemsToDeleteCount)
        .primaryKeys();
      await dexieDb.syncLogs.bulkDelete(oldestKeys);
    }
  } catch (e) {
    // Non-critical
  } finally {
    isPruning = false;
  }
}

/**
 * Aggregates diagnostic statistics from stored logs
 */
export async function getSyncDiagnosticStats() {
  try {
    if (!dexieDb.syncLogs) {
      return {
        totalLogs: 0,
        outboxPending: 0,
        outboxInFlight: 0,
        outboxErrors: 0,
        outboxSynced: 0,
        firestoreSuccess: 0,
        firestoreErrors: 0,
        snapshotsServer: 0,
        snapshotsCache: 0,
        avgWriteLatencyMs: 0,
      };
    }

    const allLogs = await dexieDb.syncLogs.toArray();

    let outboxPending = 0;
    let outboxInFlight = 0;
    let outboxErrors = 0;
    let outboxSynced = 0;
    let firestoreSuccess = 0;
    let firestoreErrors = 0;
    let snapshotsServer = 0;
    let snapshotsCache = 0;
    let totalLatency = 0;
    let latencyCount = 0;

    for (const log of allLogs) {
      if (log.category === "outbox") {
        if (log.outboxState === "PENDING") outboxPending++;
        else if (log.outboxState === "IN_FLIGHT") outboxInFlight++;
        else if (log.outboxState === "SYNCED") outboxSynced++;
        else if (log.status === "error") outboxErrors++;
      } else if (log.category === "write") {
        if (log.status === "success") firestoreSuccess++;
        else if (log.status === "error") firestoreErrors++;

        if (log.durationMs && log.durationMs > 0) {
          totalLatency += log.durationMs;
          latencyCount++;
        }
      } else if (log.category === "snapshot") {
        if (log.origin === "server") snapshotsServer++;
        else if (log.origin === "cache") snapshotsCache++;
      }
    }

    const avgWriteLatencyMs = latencyCount > 0 ? Math.round(totalLatency / latencyCount) : 0;

    return {
      totalLogs: allLogs.length,
      outboxPending,
      outboxInFlight,
      outboxErrors,
      outboxSynced,
      firestoreSuccess,
      firestoreErrors,
      snapshotsServer,
      snapshotsCache,
      avgWriteLatencyMs,
    };
  } catch (err) {
    return {
      totalLogs: 0,
      outboxPending: 0,
      outboxInFlight: 0,
      outboxErrors: 0,
      outboxSynced: 0,
      firestoreSuccess: 0,
      firestoreErrors: 0,
      snapshotsServer: 0,
      snapshotsCache: 0,
      avgWriteLatencyMs: 0,
    };
  }
}

/**
 * Generates an easy-to-share plain text / markdown diagnostic report
 * Designed for comparing device states between mobile and desktop!
 */
export async function generateDiagnosticExportText(targetUid?: string): Promise<string> {
  const device = detectDeviceOrigin();
  const nowStr = safeFormatDateTime(Date.now(), "pt-PT") || new Date().toISOString();
  const stats = await getSyncDiagnosticStats();
  const recentLogs = await getSyncLogs({ limit: 40 });

  let outboxOps: any[] = [];
  try {
    outboxOps = await dexieDb.outbox.toArray();
  } catch (e) {}

  const lines: string[] = [];
  lines.push(`=======================================================`);
  lines.push(`MINHA BANCA - RELATÓRIO DIAGNÓSTICO DE SINCRONIZAÇÃO`);
  lines.push(`Data/Hora: ${nowStr}`);
  lines.push(`Dispositivo: ${device}`);
  lines.push(`UID Canónico: ${targetUid || "N/A"}`);
  lines.push(`=======================================================`);
  lines.push(``);
  lines.push(`--- ESTADO ATUAL DA OUTBOX (FILA LOCAL) ---`);
  lines.push(`Total na Outbox neste momento: ${outboxOps.length}`);
  if (outboxOps.length > 0) {
    outboxOps.slice(0, 10).forEach((op, idx) => {
      lines.push(
        `  ${idx + 1}. [${op.collection.toUpperCase()}] ID: ${op.docId} | Op: ${op.operation} | Estado: ${op.state || "PENDING"} | Tentativas: ${op.attempts || 0}${op.lastError ? ` | Erro: ${op.lastError}` : ""}`,
      );
    });
    if (outboxOps.length > 10) {
      lines.push(`  ... e mais ${outboxOps.length - 10} operações na fila.`);
    }
  } else {
    lines.push(`  Nenhuma operação pendente. Fila 100% livre.`);
  }

  lines.push(``);
  lines.push(`--- MÉTRICAS DE SINCRONIZAÇÃO (HISTÓRICO LOCAL) ---`);
  lines.push(`Total de eventos registrados no IndexedDB: ${stats.totalLogs}`);
  lines.push(`Outbox Processadas com Sucesso (SYNCED): ${stats.outboxSynced}`);
  lines.push(`Outbox Falhas / Erros de Envio: ${stats.outboxErrors}`);
  lines.push(`Firestore Respostas de Sucesso: ${stats.firestoreSuccess}`);
  lines.push(`Firestore Respostas de Erro: ${stats.firestoreErrors}`);
  lines.push(`Latência Média de Escrita: ${stats.avgWriteLatencyMs}ms`);
  lines.push(`Snapshots recebidos do Servidor (Nuvem): ${stats.snapshotsServer}`);
  lines.push(`Snapshots resolvidos do Cache local: ${stats.snapshotsCache}`);

  lines.push(``);
  lines.push(`--- ÚLTIMOS EVENTOS DE SINCRONIZAÇÃO (ÚLTIMOS ${recentLogs.length}) ---`);
  recentLogs.forEach((log) => {
    const time =
      safeFormatDateTime(log.timestamp, "pt-PT") || new Date(log.timestamp).toLocaleTimeString();
    const originTag = log.origin ? `[${log.origin.toUpperCase()}]` : "";
    const statusTag =
      log.status === "success" ? "✓ OK" : log.status === "error" ? "✗ ERRO" : "ℹ INFO";
    lines.push(
      `[${time}] ${statusTag} ${originTag} [${log.type}] ${log.collectionName ? `(${log.collectionName}/${log.docId || "*"})` : ""} - ${log.details || log.error || ""}`,
    );
  });
  lines.push(``);
  lines.push(`=======================================================`);

  return lines.join("\n");
}

/**
 * Returns raw logs formatted as JSON
 */
export async function exportSyncLogsAsJson(): Promise<string> {
  const logs = await getSyncLogs({ limit: 500 });
  return JSON.stringify(logs, null, 2);
}
