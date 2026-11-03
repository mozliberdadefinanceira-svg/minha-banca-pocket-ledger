export type SyncStatusType =
  | "initializing"
  | "waiting_auth"
  | "waiting_business"
  | "connecting"
  | "connected"
  | "offline"
  | "error"
  | "quota_blocked";

export interface ListenerDetail {
  id: string;
  collection: string;
  path: string;
  createdAt: number;
  lastEventAt: number | null;
  source: "SERVER" | "CACHE" | "WAITING";
  docCount: number;
  added: number;
  modified: number;
  removed: number;
  status: "active" | "error";
  error?: string | null;
}

export interface MetricSummary {
  salesTotalCount: number;
  salesTodayCount: number;
  salesYesterdayCount: number;
  salesWeekCount: number;
  salesTotalSum: number;
  salesTotalProfit: number;
  productsCount: number;
  productsTotalStock: number;
  debtsCount: number;
  debtsTotalAmount: number;
  historyBalance: number;
}

export type ParityCategory = "SERVER_ONLY" | "LOCAL_ONLY" | "SAME" | "DIFFERENT";

export interface ParityItemDetail {
  id: string;
  serverDocId?: string;
  localId?: string | number;
  status: ParityCategory;
  collection: string;
  summary: string;
  details?: string;
  serverTimestamp?: string;
  localTimestamp?: string;
  serverValue?: number;
  localValue?: number;
  isProbe?: boolean;
  hasZeroValue?: boolean;
  divergenceReason?: string;
}

export interface CollectionParitySummary {
  collection: string;
  totalServer: number;
  totalLocal: number;
  sameCount: number;
  differentCount: number;
  serverOnlyCount: number;
  localOnlyCount: number;
  items: ParityItemDetail[];
}

export interface FundamentalComparison {
  lastComparisonTime: number;
  server: MetricSummary;
  local: MetricSummary;
  dashboard?: Partial<MetricSummary> & { availableBalance?: number };
  divergences: {
    salesMissingInServer: Array<{
      id: string;
      timestamp: string;
      totalValue: number;
      customerName?: string;
      isProbe?: boolean;
    }>;
    salesMissingInLocal: Array<{
      id: string;
      timestamp: string;
      totalValue: number;
      customerName?: string;
      isProbe?: boolean;
    }>;
    historyMissingInServer: Array<{
      id: string;
      timestamp: string;
      amount: number;
      balanceImpact: number;
      description?: string;
    }>;
    historyMissingInLocal: Array<{
      id: string;
      timestamp: string;
      amount: number;
      balanceImpact: number;
      description?: string;
    }>;
  };
  parityMatrix?: Record<string, CollectionParitySummary>;
}

export interface SyncStateDetail {
  status: SyncStatusType;
  targetUid: string;
  bancaId: string;
  bancaName?: string;
  accountPhone?: string;
  projectId: string;
  firestoreDatabaseId: string;

  // Tri-phase architecture states
  upload: {
    status: "idle" | "in_flight" | "error";
    pendingCount: number;
    lastConfirmedWriteTime: number | null;
    lastWrittenDoc?: string | null;
  };
  download: {
    status: "listening" | "idle" | "error";
    lastServerSnapshotTime: number | null;
    lastCacheSnapshotTime: number | null;
    lastServerReadTime: number | null;
  };
  application: {
    status: "idle" | "applying" | "error";
    lastAppliedTime: number | null;
    lastMetricsRecalculatedTime: number | null;
  };

  lastLog: string;
  lastLogTime: number;
  activeListenersCount: number;
  pendingOutboxCount: number;
  lastError: string | null;

  // Real-time listener details
  listeners: Record<string, ListenerDetail>;

  // Reconciliation state
  reconciliationStatus: "idle" | "in_progress" | "success" | "error";
  reconciliationProgress: string;
  reconciliationResult: string | null;
  lastReconciliationTime: number | null;

  // Comparison Test
  comparison: FundamentalComparison | null;
}

let currentSyncState: SyncStateDetail = {
  status: "initializing",
  targetUid: "",
  bancaId: "",
  bancaName: "",
  accountPhone: "",
  projectId: "gen-lang-client-0018599768",
  firestoreDatabaseId: "ai-studio-minhabanca-93e2bc9f-0b9d-4a72-a652-7ac386a327f6",
  upload: {
    status: "idle",
    pendingCount: 0,
    lastConfirmedWriteTime: null,
    lastWrittenDoc: null,
  },
  download: {
    status: "idle",
    lastServerSnapshotTime: null,
    lastCacheSnapshotTime: null,
    lastServerReadTime: null,
  },
  application: {
    status: "idle",
    lastAppliedTime: null,
    lastMetricsRecalculatedTime: null,
  },
  lastLog: "Inicializando motor de sincronização",
  lastLogTime: Date.now(),
  activeListenersCount: 0,
  pendingOutboxCount: 0,
  lastError: null,
  listeners: {},
  reconciliationStatus: "idle",
  reconciliationProgress: "",
  reconciliationResult: null,
  lastReconciliationTime: null,
  comparison: null,
};

export function getSyncState(): SyncStateDetail {
  return { ...currentSyncState };
}

export function updateSyncState(patch: Partial<SyncStateDetail>) {
  currentSyncState = {
    ...currentSyncState,
    ...patch,
    upload: patch.upload
      ? { ...currentSyncState.upload, ...patch.upload }
      : currentSyncState.upload,
    download: patch.download
      ? { ...currentSyncState.download, ...patch.download }
      : currentSyncState.download,
    application: patch.application
      ? { ...currentSyncState.application, ...patch.application }
      : currentSyncState.application,
    listeners: patch.listeners
      ? { ...currentSyncState.listeners, ...patch.listeners }
      : currentSyncState.listeners,
  };
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent("minha_banca_sync_state_changed", { detail: currentSyncState }),
    );
  }
}

export function recordListenerUpdate(listenerKey: string, detail: Partial<ListenerDetail>) {
  const existing = currentSyncState.listeners[listenerKey] || {
    id: listenerKey,
    collection: listenerKey.split("/").pop() || listenerKey,
    path: listenerKey,
    createdAt: Date.now(),
    lastEventAt: null,
    source: "WAITING",
    docCount: 0,
    added: 0,
    modified: 0,
    removed: 0,
    status: "active",
    error: null,
  };

  const updated: ListenerDetail = {
    ...existing,
    ...detail,
  };

  const updatedListeners = {
    ...currentSyncState.listeners,
    [listenerKey]: updated,
  };

  const activeCount = Object.values(updatedListeners).filter((l) => l.status === "active").length;

  updateSyncState({
    listeners: updatedListeners,
    activeListenersCount: activeCount,
  });
}

export function logSyncInstrumentation(tag: string, details: Record<string, any>) {
  const payload = {
    timestamp: new Date().toISOString(),
    tag,
    ambiente:
      typeof window !== "undefined"
        ? window.location.hostname.includes("ais-dev")
          ? "dev"
          : "production"
        : "node",
    projectId: "gen-lang-client-0018599768",
    firestoreDatabaseId: "ai-studio-minhabanca-93e2bc9f-0b9d-4a72-a652-7ac386a327f6",
    ...details,
  };

  console.log(`${tag}`, payload);
  updateSyncState({
    lastLog: `${tag}: ${details.message || details.path || details.uid || details.collectionName || ""}`,
    lastLogTime: Date.now(),
  });
}
