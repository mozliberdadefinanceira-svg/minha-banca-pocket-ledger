import { safeLocalStorage } from "../lib/safeStorage";

// Single source for what the sync card shows: when this device last reached the
// cloud successfully, and which local changes are really still waiting to be sent.

const LAST_SYNC_OK_KEY = "minha_banca_last_sync_ok_at";
export const SYNC_STATUS_EVENT = "minha_banca_sync_status_changed";

export function recordSyncSuccess(at: number = Date.now()) {
  safeLocalStorage.setItem(LAST_SYNC_OK_KEY, String(at));
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(SYNC_STATUS_EVENT));
}

/** Time of the last successful sync on this device, or null when it never happened. */
export function readLastSyncAt(): number | null {
  const value = Number(safeLocalStorage.getItem(LAST_SYNC_OK_KEY) || "0");
  return Number.isFinite(value) && value > 0 ? value : null;
}

interface OutboxLike {
  state?: string;
  userId?: string;
  bancaId?: string;
  collection?: string;
  docId?: string | number;
  payload?: any;
}

/**
 * True when an outbox operation belongs to the signed-in account and may be sent
 * under it. Demo data, another account's work and operations without any owner
 * are never sent, so they must not be shown as "pending" either.
 */
export function ownsOutboxOperation(op: OutboxLike, accountUids: ReadonlySet<string>): boolean {
  if (String(op.bancaId || op.payload?.bancaId || "").startsWith("demo-")) return false;
  if (String(op.userId || "").startsWith("demo-uid-")) return false;
  if (op.userId && accountUids.size > 0 && !accountUids.has(op.userId)) return false;
  const operator = op.payload?.operatorUid || op.payload?.userUid || op.payload?.userId;
  if (operator && accountUids.size > 0 && !accountUids.has(operator) && !op.bancaId) return false;
  if (!op.userId && !operator && !op.bancaId) return false;
  return true;
}

export function isOutboxOperationPending(op: OutboxLike, accountUids: ReadonlySet<string>): boolean {
  return op.state !== "SYNCED" && ownsOutboxOperation(op, accountUids);
}

const UNSENT_RECORD_STATUSES = new Set(["pending", "error", "quota_exceeded"]);

export interface PendingSummary {
  sales: number;
  products: number;
  debts: number;
  other: number;
  total: number;
}

interface RecordLike {
  id?: unknown;
  syncStatus?: string;
  bancaId?: string;
  isDemo?: boolean;
}

/**
 * Counts each unsent item once: an outbox operation and the record it carries are
 * the same pending item, and several operations on one record are one item.
 */
export function summarizePending(input: {
  outbox: OutboxLike[];
  records: Partial<Record<"sales" | "products" | "debts" | "history" | "documents", RecordLike[]>>;
  deletions: { collection: string; id: string }[];
  accountUids: ReadonlySet<string>;
}): PendingSummary {
  const keys = new Set<string>();
  for (const op of input.outbox) {
    if (isOutboxOperationPending(op, input.accountUids)) keys.add(`${op.collection}/${String(op.docId)}`);
  }
  for (const [collection, records] of Object.entries(input.records)) {
    for (const record of records ?? []) {
      if (record.isDemo || String(record.bancaId || "").startsWith("demo-")) continue;
      if (UNSENT_RECORD_STATUSES.has(String(record.syncStatus || "").toLowerCase())) keys.add(`${collection}/${String(record.id)}`);
    }
  }
  for (const deletion of input.deletions) keys.add(`${deletion.collection}/${deletion.id}`);

  const summary: PendingSummary = { sales: 0, products: 0, debts: 0, other: 0, total: keys.size };
  for (const key of keys) {
    const collection = key.slice(0, key.indexOf("/"));
    if (collection === "sales" || collection === "products" || collection === "debts") summary[collection] += 1;
    else summary.other += 1;
  }
  return summary;
}

/** "2 vendas, 1 produto" for the card; empty when nothing is pending. */
export function describePending(summary: PendingSummary): string {
  const parts: string[] = [];
  if (summary.sales) parts.push(`${summary.sales} ${summary.sales === 1 ? "venda" : "vendas"}`);
  if (summary.products) parts.push(`${summary.products} ${summary.products === 1 ? "produto" : "produtos"}`);
  if (summary.debts) parts.push(`${summary.debts} ${summary.debts === 1 ? "dívida" : "dívidas"}`);
  if (summary.other) parts.push(`${summary.other} ${summary.other === 1 ? "outro registo" : "outros registos"}`);
  return parts.join(", ");
}

/** "hoje às 14:32", "ontem às 09:10" or "12/12/2026 às 18:05". */
export function formatSyncMoment(at: number | null, now: number = Date.now()): string {
  if (!at) return "Ainda não sincronizado neste aparelho";
  const date = new Date(at);
  const pad = (value: number) => String(value).padStart(2, "0");
  const time = `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  const startOfDay = (value: number) => {
    const day = new Date(value);
    day.setHours(0, 0, 0, 0);
    return day.getTime();
  };
  const days = Math.round((startOfDay(now) - startOfDay(at)) / 86400000);
  if (days <= 0) return `hoje às ${time}`;
  if (days === 1) return `ontem às ${time}`;
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()} às ${time}`;
}

interface IdentifiedRecord {
  id?: unknown;
  docId?: unknown;
  _docId?: unknown;
  bancaId?: string;
  isDemo?: boolean;
}

/**
 * Read-only comparison of one collection. Anything already deleted on this device
 * (still waiting in the deletion queue) is ignored on both sides, so a check never
 * reports, re-sends or brings back removed data.
 */
export function compareCollection(input: { local: IdentifiedRecord[]; cloudIds: string[]; deletedIds: ReadonlySet<string> }) {
  const localIds = new Set<string>();
  const localAliases = new Set<string>();
  for (const record of input.local) {
    if (record.isDemo || String(record.bancaId || "").startsWith("demo-")) continue;
    const id = String(record.id);
    if (input.deletedIds.has(id)) continue;
    localIds.add(id);
    localAliases.add(id);
    if (record.docId != null) localAliases.add(String(record.docId));
    if (record._docId != null) localAliases.add(String(record._docId));
  }
  const cloud = new Set(input.cloudIds.filter((id) => !input.deletedIds.has(id)));
  let onlyCloud = 0;
  for (const id of cloud) if (!localAliases.has(id)) onlyCloud += 1;
  let onlyLocal = 0;
  for (const record of input.local) {
    const id = String(record.id);
    if (!localIds.has(id)) continue;
    const known = cloud.has(id) || (record.docId != null && cloud.has(String(record.docId))) || (record._docId != null && cloud.has(String(record._docId)));
    if (!known) onlyLocal += 1;
  }
  return { onlyLocal, onlyCloud };
}
