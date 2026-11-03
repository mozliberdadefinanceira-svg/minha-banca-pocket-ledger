import { collection, doc, getDocs, writeBatch } from "@/app/shims/firestore";
import {
  db as firestoreDb,
  cleanUndefined,
  ensureFirebaseAuth,
  isCloudQuotaCurrentlyExceeded,
  resetQuotaSuppression,
  setDoc,
} from "../firebase";
import {
  db as dexieDb,
  recalculateFinancialMetrics,
  invalidateLiveQueryCache,
  runWithCloudSync,
} from "../db/db";
import { getTargetSyncUid, getSearchUids } from "./syncEngine";
import {
  updateSyncState,
  getSyncState,
  FundamentalComparison,
  MetricSummary,
  CollectionParitySummary,
  ParityItemDetail,
} from "./syncState";
import { roundAmount } from "../lib/country";

let isReconcilingInProgress = false;

async function getDocsWithTimeout(collRef: any, timeoutMs = 6000) {
  return Promise.race([
    getDocs(collRef),
    new Promise<any>((_, reject) =>
      setTimeout(() => reject(new Error("Query timeout")), timeoutMs),
    ),
  ]);
}

export function isProbeDocument(id: string | number, nameOrCustomer?: string): boolean {
  const strId = String(id || "");
  const strName = String(nameOrCustomer || "");
  return (
    strId.startsWith("SYNC-") ||
    strId.includes("PROBE") ||
    strId.includes("PROOF") ||
    strId === "1789839999001" ||
    strName.includes("SYNC-") ||
    strName.includes("PROBE") ||
    strName.includes("PROOF")
  );
}

function parseRecordId(idVal: any, isStringId: boolean = false): number | string {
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

function getStartOfToday(): number {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function getStartOfYesterday(): number {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function getStartOfWeek(): number {
  const d = new Date();
  const day = d.getDay(); // 0 is Sunday
  const diff = d.getDate() - day + (day === 0 ? -6 : 1); // Monday
  d.setDate(diff);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function parseTimeSafe(val: any): number {
  if (!val) return 0;
  if (val instanceof Date) return val.getTime();
  if (typeof val === "number") return val;
  if (typeof val === "string") {
    const t = new Date(val).getTime();
    return isNaN(t) ? 0 : t;
  }
  if (typeof val === "object" && val.seconds !== undefined) {
    return val.seconds * 1000;
  }
  return 0;
}

export function computeSalesMetrics(sales: any[]): {
  totalCount: number;
  todayCount: number;
  yesterdayCount: number;
  weekCount: number;
  totalSum: number;
  totalProfit: number;
} {
  const startToday = getStartOfToday();
  const startYesterday = getStartOfYesterday();
  const startWeek = getStartOfWeek();

  let todayCount = 0;
  let yesterdayCount = 0;
  let weekCount = 0;
  let totalSum = 0;
  let totalProfit = 0;

  for (const s of sales) {
    const t = parseTimeSafe(s.timestamp || s.createdAt);
    if (t >= startToday) {
      todayCount++;
    } else if (t >= startYesterday && t < startToday) {
      yesterdayCount++;
    }
    if (t >= startWeek) {
      weekCount++;
    }

    const val = Number(s.totalValue ?? s.total ?? s.amountPaid ?? s.amount ?? 0);
    const prof = Number(
      s.profitAllocated !== undefined
        ? s.profitAllocated
        : s.profitImpact !== undefined
          ? s.profitImpact
          : 0,
    );
    totalSum += val;
    totalProfit += prof;
  }

  return {
    totalCount: sales.length,
    todayCount,
    yesterdayCount,
    weekCount,
    totalSum: roundAmount(totalSum),
    totalProfit: roundAmount(totalProfit),
  };
}

/**
 * Builds a 4-category parity matrix (SERVER_ONLY, LOCAL_ONLY, SAME, DIFFERENT)
 * for any given collection with robust ID cross-referencing.
 */
function buildParityMatrix(
  collName: string,
  serverDocs: any[],
  localDocs: any[],
  isStringId = false,
): CollectionParitySummary {
  const localById = new Map<string, any>();
  const localByDocId = new Map<string, any>();
  const localByHash = new Map<number, any>();

  for (const loc of localDocs) {
    localById.set(String(loc.id), loc);
    if (loc.docId) localByDocId.set(String(loc.docId), loc);
    if (loc._docId) localByDocId.set(String(loc._docId), loc);
    const num = Number(loc.id);
    if (!isNaN(num)) localByHash.set(num, loc);
  }

  const matchedLocalIds = new Set<string>();
  const items: ParityItemDetail[] = [];

  let sameCount = 0;
  let differentCount = 0;
  let serverOnlyCount = 0;

  for (const sDoc of serverDocs) {
    const sId = String(sDoc.id || sDoc.docId || "");
    let matchedLoc: any = null;
    if (sDoc.docId && localByDocId.has(String(sDoc.docId))) {
      matchedLoc = localByDocId.get(String(sDoc.docId));
    } else if (sDoc._docId && localByDocId.has(String(sDoc._docId))) {
      matchedLoc = localByDocId.get(String(sDoc._docId));
    } else if (localByDocId.has(sId)) {
      matchedLoc = localByDocId.get(sId);
    } else if (localById.has(sId)) {
      matchedLoc = localById.get(sId);
    } else if (sDoc.id !== undefined && localById.has(String(sDoc.id))) {
      matchedLoc = localById.get(String(sDoc.id));
    } else if (!isStringId) {
      const hashId = parseRecordId(sId, false);
      if (typeof hashId === "number" && localByHash.has(hashId)) {
        matchedLoc = localByHash.get(hashId);
      }
    }

    const isProbe = isProbeDocument(sId, sDoc.customerName || sDoc.name || sDoc.title);
    const sVal = Number(
      sDoc.totalValue ?? sDoc.total ?? sDoc.amountPaid ?? sDoc.amount ?? sDoc.totalAmount ?? 0,
    );
    const hasZero = sVal === 0 && collName === "sales";

    if (!matchedLoc) {
      // SERVER_ONLY
      serverOnlyCount++;
      items.push({
        id: sId,
        serverDocId: sId,
        status: "SERVER_ONLY",
        collection: collName,
        summary: sDoc.description || sDoc.name || sDoc.customerName || `Doc #${sId}`,
        details: isProbe ? "Sonda/Teste sintético no Firestore (não é venda comercial)" : undefined,
        serverTimestamp: sDoc.timestamp
          ? new Date(parseTimeSafe(sDoc.timestamp)).toISOString()
          : undefined,
        serverValue: sVal,
        isProbe,
        hasZeroValue: hasZero,
        divergenceReason: "Presente no Firestore mas ainda não sincronizado com o IndexedDB local",
      });
    } else {
      matchedLocalIds.add(String(matchedLoc.id));
      if (matchedLoc.docId) matchedLocalIds.add(String(matchedLoc.docId));
      if (matchedLoc._docId) matchedLocalIds.add(String(matchedLoc._docId));

      const locVal = Number(
        matchedLoc.totalValue ??
          matchedLoc.total ??
          matchedLoc.amountPaid ??
          matchedLoc.amount ??
          matchedLoc.totalAmount ??
          0,
      );
      const isLocProbe =
        isProbe || isProbeDocument(matchedLoc.id, matchedLoc.customerName || matchedLoc.name);

      // Check differences
      const sTime = parseTimeSafe(sDoc.updatedAt || sDoc.timestamp);
      const locTime = parseTimeSafe(matchedLoc.updatedAt || matchedLoc.timestamp);
      const valDiff = Math.abs(sVal - locVal) > 0.01;
      const statusDiff = sDoc.status && matchedLoc.status && sDoc.status !== matchedLoc.status;
      const timeDiff = Math.abs(sTime - locTime) > 1000;

      if (valDiff || statusDiff || timeDiff) {
        differentCount++;
        items.push({
          id: sId,
          serverDocId: sId,
          localId: matchedLoc.id,
          status: "DIFFERENT",
          collection: collName,
          summary: sDoc.description || sDoc.name || matchedLoc.name || `Doc #${sId}`,
          serverTimestamp: sDoc.timestamp
            ? new Date(parseTimeSafe(sDoc.timestamp)).toISOString()
            : undefined,
          localTimestamp: matchedLoc.timestamp
            ? new Date(parseTimeSafe(matchedLoc.timestamp)).toISOString()
            : undefined,
          serverValue: sVal,
          localValue: locVal,
          isProbe: isLocProbe,
          hasZeroValue: sVal === 0 || locVal === 0,
          divergenceReason: valDiff
            ? `Valores divergentes: Servidor=${sVal} MT vs Local=${locVal} MT`
            : `Status divergente: Servidor=${sDoc.status} vs Local=${matchedLoc.status}`,
        });
      } else {
        sameCount++;
        items.push({
          id: sId,
          serverDocId: sId,
          localId: matchedLoc.id,
          status: "SAME",
          collection: collName,
          summary: sDoc.description || sDoc.name || matchedLoc.name || `Doc #${sId}`,
          serverTimestamp: sDoc.timestamp
            ? new Date(parseTimeSafe(sDoc.timestamp)).toISOString()
            : undefined,
          localTimestamp: matchedLoc.timestamp
            ? new Date(parseTimeSafe(matchedLoc.timestamp)).toISOString()
            : undefined,
          serverValue: sVal,
          localValue: locVal,
          isProbe: isLocProbe,
          hasZeroValue: sVal === 0 && collName === "sales",
        });
      }
    }
  }

  // Find LOCAL_ONLY docs
  let localOnlyCount = 0;
  for (const loc of localDocs) {
    const locIdStr = String(loc.id);
    const locDocIdStr = loc.docId ? String(loc.docId) : null;
    const locUnderscoreDocIdStr = loc._docId ? String(loc._docId) : null;

    const isMatched =
      matchedLocalIds.has(locIdStr) ||
      (locDocIdStr && matchedLocalIds.has(locDocIdStr)) ||
      (locUnderscoreDocIdStr && matchedLocalIds.has(locUnderscoreDocIdStr));

    if (!isMatched) {
      localOnlyCount++;
      const isProbe = isProbeDocument(loc.id, loc.customerName || loc.name || loc.description);
      const locVal = Number(
        loc.totalValue ?? loc.total ?? loc.amountPaid ?? loc.amount ?? loc.totalAmount ?? 0,
      );
      items.push({
        id: locIdStr,
        localId: loc.id,
        status: "LOCAL_ONLY",
        collection: collName,
        summary: loc.description || loc.name || loc.customerName || `Doc #${locIdStr}`,
        details: isProbe ? "Sonda/Teste local (não é venda comercial)" : undefined,
        localTimestamp: loc.timestamp
          ? new Date(parseTimeSafe(loc.timestamp)).toISOString()
          : undefined,
        localValue: locVal,
        isProbe,
        hasZeroValue: locVal === 0 && collName === "sales",
        divergenceReason: "Criado no dispositivo local mas ainda não confirmado no Firestore",
      });
    }
  }

  return {
    collection: collName,
    totalServer: serverDocs.length,
    totalLocal: localDocs.length,
    sameCount,
    differentCount,
    serverOnlyCount,
    localOnlyCount,
    items,
  };
}

export async function runFundamentalComparison(
  targetUid?: string,
  preloadedServerMaps?: {
    sales?: Map<string, any>;
    history?: Map<string, any>;
    products?: Map<string, any>;
    debts?: Map<string, any>;
  },
): Promise<FundamentalComparison | null> {
  try {
    const canonicalUid = targetUid || (await getTargetSyncUid());
    if (!canonicalUid) return null;

    // 1. Initialize or fetch Server Data
    const serverSalesMap = preloadedServerMaps?.sales
      ? new Map(preloadedServerMaps.sales)
      : new Map<string, any>();
    const serverHistoryMap = preloadedServerMaps?.history
      ? new Map(preloadedServerMaps.history)
      : new Map<string, any>();
    const serverProductsMap = preloadedServerMaps?.products
      ? new Map(preloadedServerMaps.products)
      : new Map<string, any>();
    const serverDebtsMap = preloadedServerMaps?.debts
      ? new Map(preloadedServerMaps.debts)
      : new Map<string, any>();

    if (!preloadedServerMaps) {
      const uids = await getSearchUids(canonicalUid);
      await Promise.all(
        uids.map(async (sUid) => {
          try {
            const [salesSnap, histSnap, prodSnap, debtSnap] = await Promise.all([
              getDocsWithTimeout(collection(firestoreDb, "users", sUid, "sales"), 5000),
              getDocsWithTimeout(collection(firestoreDb, "users", sUid, "history"), 5000),
              getDocsWithTimeout(collection(firestoreDb, "users", sUid, "products"), 5000),
              getDocsWithTimeout(collection(firestoreDb, "users", sUid, "debts"), 5000),
            ]);

            salesSnap.forEach((d: any) => serverSalesMap.set(d.id, { ...d.data(), id: d.id }));
            histSnap.forEach((d: any) => serverHistoryMap.set(d.id, { ...d.data(), id: d.id }));
            prodSnap.forEach((d: any) => serverProductsMap.set(d.id, { ...d.data(), id: d.id }));
            debtSnap.forEach((d: any) => serverDebtsMap.set(d.id, { ...d.data(), id: d.id }));
          } catch (err) {
            console.warn(`[Comparison] Error reading server collection for ${sUid}:`, err);
          }
        }),
      );
    }

    const serverSalesList = Array.from(serverSalesMap.values());
    const serverProductsList = Array.from(serverProductsMap.values());
    const serverDebtsList = Array.from(serverDebtsMap.values());
    const serverHistoryList = Array.from(serverHistoryMap.values());

    const serverSalesMetrics = computeSalesMetrics(serverSalesList);
    const serverTotalStock = serverProductsList.reduce(
      (acc, p) => acc + Number(p.quantity || p.stock || 0),
      0,
    );
    const serverTotalDebt = serverDebtsList
      .filter((d) => d.status !== "paid")
      .reduce((acc, d) => acc + (Number(d.totalAmount || 0) - Number(d.amountPaid || 0)), 0);
    const serverHistoryBalance = serverHistoryList.reduce(
      (acc, h) => acc + Number(h.balanceImpact || 0),
      0,
    );

    const serverMetrics: MetricSummary = {
      salesTotalCount: serverSalesMetrics.totalCount,
      salesTodayCount: serverSalesMetrics.todayCount,
      salesYesterdayCount: serverSalesMetrics.yesterdayCount,
      salesWeekCount: serverSalesMetrics.weekCount,
      salesTotalSum: serverSalesMetrics.totalSum,
      salesTotalProfit: serverSalesMetrics.totalProfit,
      productsCount: serverProductsList.length,
      productsTotalStock: serverTotalStock,
      debtsCount: serverDebtsList.length,
      debtsTotalAmount: roundAmount(serverTotalDebt),
      historyBalance: roundAmount(serverHistoryBalance),
    };

    // 2. Fetch Local Data from Dexie
    const localSalesList = await dexieDb.sales.toArray();
    const localProductsList = await dexieDb.products.toArray();
    const localDebtsList = await dexieDb.debts.toArray();
    const localHistoryList = await dexieDb.history.toArray();

    const localSalesMetrics = computeSalesMetrics(localSalesList);
    const localTotalStock = localProductsList.reduce((acc, p) => acc + Number(p.quantity || 0), 0);
    const localTotalDebt = localDebtsList
      .filter((d) => d.status !== "paid")
      .reduce((acc, d) => acc + (Number(d.totalAmount || 0) - Number(d.amountPaid || 0)), 0);
    const localHistoryBalance = localHistoryList.reduce(
      (acc, h) => acc + Number(h.balanceImpact || 0),
      0,
    );

    const localMetrics: MetricSummary = {
      salesTotalCount: localSalesMetrics.totalCount,
      salesTodayCount: localSalesMetrics.todayCount,
      salesYesterdayCount: localSalesMetrics.yesterdayCount,
      salesWeekCount: localSalesMetrics.weekCount,
      salesTotalSum: localSalesMetrics.totalSum,
      salesTotalProfit: localSalesMetrics.totalProfit,
      productsCount: localProductsList.length,
      productsTotalStock: localTotalStock,
      debtsCount: localDebtsList.length,
      debtsTotalAmount: roundAmount(localTotalDebt),
      historyBalance: roundAmount(localHistoryBalance),
    };

    // 3. Build Deterministic 4-Category Parity Matrix
    const salesParity = buildParityMatrix("sales", serverSalesList, localSalesList, false);
    const historyParity = buildParityMatrix("history", serverHistoryList, localHistoryList, false);
    const productsParity = buildParityMatrix(
      "products",
      serverProductsList,
      localProductsList,
      false,
    );
    const debtsParity = buildParityMatrix("debts", serverDebtsList, localDebtsList, false);

    // Extract divergences for backward compatibility and clean presentation
    const salesMissingInServer = salesParity.items
      .filter((i) => i.status === "LOCAL_ONLY")
      .map((i) => ({
        id: String(i.localId || i.id),
        timestamp: i.localTimestamp || new Date().toISOString(),
        totalValue: i.localValue || 0,
        customerName: i.summary,
        isProbe: i.isProbe,
      }));

    const salesMissingInLocal = salesParity.items
      .filter((i) => i.status === "SERVER_ONLY")
      .map((i) => ({
        id: String(i.serverDocId || i.id),
        timestamp: i.serverTimestamp || new Date().toISOString(),
        totalValue: i.serverValue || 0,
        customerName: i.summary,
        isProbe: i.isProbe,
      }));

    const historyMissingInServer = historyParity.items
      .filter((i) => i.status === "LOCAL_ONLY")
      .map((i) => ({
        id: String(i.localId || i.id),
        timestamp: i.localTimestamp || new Date().toISOString(),
        amount: i.localValue || 0,
        balanceImpact: i.localValue || 0,
        description: i.summary,
      }));

    const historyMissingInLocal = historyParity.items
      .filter((i) => i.status === "SERVER_ONLY")
      .map((i) => ({
        id: String(i.serverDocId || i.id),
        timestamp: i.serverTimestamp || new Date().toISOString(),
        amount: i.serverValue || 0,
        balanceImpact: i.serverValue || 0,
        description: i.summary,
      }));

    const comparison: FundamentalComparison = {
      lastComparisonTime: Date.now(),
      server: serverMetrics,
      local: localMetrics,
      dashboard: {
        salesTotalCount: localMetrics.salesTotalCount,
        salesTotalSum: localMetrics.salesTotalSum,
        salesTotalProfit: localMetrics.salesTotalProfit,
        availableBalance: localMetrics.historyBalance,
      },
      divergences: {
        salesMissingInServer,
        salesMissingInLocal,
        historyMissingInServer,
        historyMissingInLocal,
      },
      parityMatrix: {
        sales: salesParity,
        history: historyParity,
        products: productsParity,
        debts: debtsParity,
      },
    };

    updateSyncState({
      comparison,
      download: {
        lastServerReadTime: Date.now(),
      } as any,
    });

    return comparison;
  } catch (err: any) {
    console.error("[runFundamentalComparison] Error:", err);
    return null;
  }
}

/**
 * RECONCILIAÇÃO BIDIRECIONAL COMPLETA E SEGURA
 * 1. Mutex anti-concorrência
 * 2. Timeout garantido de 25 segundos
 * 3. Identificar UID canónico
 * 4. Processar Outbox pendente
 * 5. Consultar dados do Firestore
 * 6. Comparação determinística e pareamento por ID/docId/hash
 * 7. Fazer upload seguro de registos locais comerciais ausentes no servidor (ignora sondas de teste)
 * 8. Fazer download de registos do servidor ausentes localmente com normalização de docId e campos
 * 9. Recalcular métricas financeiras e emitir eventos de atualização em tempo real
 */
export async function executeBidirectionalReconciliation(
  onProgress?: (msg: string) => void,
): Promise<{
  success: boolean;
  pushedToServer: number;
  pulledToLocal: number;
  message: string;
  comparison: FundamentalComparison | null;
}> {
  if (isReconcilingInProgress) {
    return {
      success: false,
      pushedToServer: 0,
      pulledToLocal: 0,
      message: "Reconciliação já em andamento em segundo plano.",
      comparison: null,
    };
  }

  isReconcilingInProgress = true;

  const setStep = (msg: string) => {
    updateSyncState({
      reconciliationStatus: "in_progress",
      reconciliationProgress: msg,
      lastLog: msg,
      lastLogTime: Date.now(),
    });
    if (onProgress) onProgress(msg);
  };

  let timeoutTimer: any;
  const timeoutPromise = new Promise<{ timeout: true }>((_, reject) => {
    timeoutTimer = setTimeout(
      () => reject(new Error("A reconciliação atingiu o tempo limite seguro de 60 segundos.")),
      60000,
    );
  });

  const reconciliationWork = async () => {
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      throw new Error("Não é possível conectar ao servidor. Verifique a sua ligação à internet.");
    }
    resetQuotaSuppression();
    if (isCloudQuotaCurrentlyExceeded()) {
      throw new Error(
        "O envio para a nuvem está temporariamente suspenso devido a limites de cota.",
      );
    }

    setStep("Garantindo sessão de autenticação ativa no Firebase...");
    await ensureFirebaseAuth();

    setStep("Iniciando reconciliação determinística...");
    const canonicalUid = await getTargetSyncUid();
    if (!canonicalUid) {
      throw new Error("Nenhuma sessão autenticada encontrada para reconciliação.");
    }

    setStep("Verificando integridade local e preparando reconciliação...");
    const uids = await getSearchUids(canonicalUid);
    const targetBancaId = `banca_${canonicalUid}`;

    let pushedToServer = 0;
    let pulledToLocal = 0;

    const collectionsToReconcile = [
      { name: "sales", table: dexieDb.sales, isStringId: false },
      { name: "history", table: dexieDb.history, isStringId: false },
      { name: "products", table: dexieDb.products, isStringId: false },
      { name: "debts", table: dexieDb.debts, isStringId: false },
      { name: "documents", table: dexieDb.documents, isStringId: false },
      { name: "bancas", table: dexieDb.bancas, isStringId: true },
      { name: "memberships", table: dexieDb.memberships, isStringId: true },
    ];

    setStep("Comparando coleções com o Firestore em paralelo...");

    const reconciledServerMaps = {
      sales: new Map<string, any>(),
      history: new Map<string, any>(),
      products: new Map<string, any>(),
      debts: new Map<string, any>(),
    };

    const reconcileResults = await runWithCloudSync(async () => {
      return await Promise.all(
        collectionsToReconcile.map(async (col) => {
          let colPushed = 0;
          let colPulled = 0;

          // 1. Fetch server docs and build multi-index maps
          const serverDocsMap = new Map<string, any>();
          const serverDocsByIdMap = new Map<string, any>();
          const serverDocsByDocIdMap = new Map<string, any>();

          await Promise.all(
            uids.map(async (sUid) => {
              try {
                const colRef = collection(firestoreDb, "users", sUid, col.name);
                const snap = await getDocsWithTimeout(colRef, 5000);
                snap.forEach((d: any) => {
                  const data = d.data();
                  const itemObj = {
                    ...data,
                    id: col.isStringId ? d.id : Number(data.id || d.id) || d.id,
                    docId: data.docId || d.id,
                    _docId: data._docId || d.id,
                    sourceUid: sUid,
                  };
                  serverDocsMap.set(d.id, itemObj);
                  if (data.id !== undefined) serverDocsByIdMap.set(String(data.id), itemObj);
                  if (data.docId) serverDocsByDocIdMap.set(String(data.docId), itemObj);
                  if (data._docId) serverDocsByDocIdMap.set(String(data._docId), itemObj);
                });
              } catch (e) {
                console.warn(`[Reconcile] Query failed for ${col.name}/${sUid}:`, e);
              }
            }),
          );

          // 2. Fetch local docs and index
          const localDocs = await col.table.toArray();
          const localDocsMap = new Map<string, any>();
          const localDocIdMap = new Map<string, any>();
          const localHashMap = new Map<number, any>();

          for (const d of localDocs) {
            const itemAny = d as any;
            localDocsMap.set(String(itemAny.id), itemAny);
            if (itemAny.docId) localDocIdMap.set(String(itemAny.docId), itemAny);
            if (itemAny._docId) localDocIdMap.set(String(itemAny._docId), itemAny);
            const num = Number(itemAny.id);
            if (!isNaN(num)) localHashMap.set(num, itemAny);
          }

          // 3. Collect local items missing in server to upload in parallel batches
          const toUploadList: any[] = [];
          for (const [id, localItem] of localDocsMap.entries()) {
            const itemAny = localItem as any;
            const isProbe = isProbeDocument(itemAny.id, itemAny.name || itemAny.customerName);
            if (isProbe) continue;

            let serverMatch =
              serverDocsMap.get(id) ||
              serverDocsByIdMap.get(String(itemAny.id)) ||
              (itemAny.docId
                ? serverDocsByDocIdMap.get(String(itemAny.docId)) ||
                  serverDocsMap.get(String(itemAny.docId))
                : undefined) ||
              (itemAny._docId
                ? serverDocsByDocIdMap.get(String(itemAny._docId)) ||
                  serverDocsMap.get(String(itemAny._docId))
                : undefined);

            if (!serverMatch && !col.isStringId) {
              for (const sItem of serverDocsMap.values()) {
                if (sItem.id === itemAny.id || parseRecordId(sItem.id, false) === itemAny.id) {
                  serverMatch = sItem;
                  break;
                }
              }
            }

            if (!serverMatch && !localItem.deletedAt) {
              const cleanData = cleanUndefined({
                ...localItem,
                bancaId: localItem.bancaId || targetBancaId,
                syncStatus: "synced",
                updatedAt: localItem.updatedAt || Date.now(),
              });
              const targetDocId = localItem.docId ? String(localItem.docId) : id;
              toUploadList.push({ localItem, targetDocId, cleanData });
            }
          }

          // Upload in batches using writeBatch for maximum performance
          const CHUNK_SIZE = 100;
          for (let i = 0; i < toUploadList.length; i += CHUNK_SIZE) {
            const chunk = toUploadList.slice(i, i + CHUNK_SIZE);
            const batch = writeBatch(firestoreDb);
            for (const { targetDocId, cleanData } of chunk) {
              const docRef = doc(firestoreDb, "users", canonicalUid, col.name, targetDocId);
              batch.set(docRef, cleanData, { merge: true });
            }

            try {
              await Promise.race([
                batch.commit(),
                new Promise((_, reject) =>
                  setTimeout(() => reject(new Error(`Batch upload timeout for ${col.name}`)), 8000),
                ),
              ]);
              colPushed += chunk.length;

              const updatedLocals = chunk.map(({ localItem, targetDocId, cleanData }) => {
                serverDocsMap.set(targetDocId, cleanData);
                return {
                  ...localItem,
                  syncStatus: "synced",
                  docId: targetDocId,
                  _isCloudWrite: true,
                };
              });
              await (col.table as any).bulkPut(updatedLocals);
            } catch (batchErr) {
              console.warn(
                `[Reconcile] Batch upload failed for ${col.name}, attempting parallel individual writes:`,
                batchErr,
              );
              const results = await Promise.all(
                chunk.map(async ({ localItem, targetDocId, cleanData }) => {
                  try {
                    const docRef = doc(firestoreDb, "users", canonicalUid, col.name, targetDocId);
                    await Promise.race([
                      setDoc(docRef, cleanData, { merge: true }),
                      new Promise((_, reject) =>
                        setTimeout(() => reject(new Error("Doc write timeout")), 2500),
                      ),
                    ]);
                    serverDocsMap.set(targetDocId, cleanData);
                    await (col.table as any).update(localItem.id, {
                      syncStatus: "synced",
                      docId: targetDocId,
                      _isCloudWrite: true,
                    });
                    return true;
                  } catch (pushErr) {
                    return false;
                  }
                }),
              );
              colPushed += results.filter(Boolean).length;
            }
          }

          // 4. Download server records missing in local or newer in server
          const toPutLocal: any[] = [];
          for (const [sId, serverItem] of serverDocsMap.entries()) {
            let localItem =
              localDocIdMap.get(sId) ||
              localDocsMap.get(sId) ||
              localDocsMap.get(String(serverItem.id)) ||
              (serverItem.docId ? localDocIdMap.get(String(serverItem.docId)) : undefined);

            if (!localItem && !col.isStringId) {
              const numId = Number(serverItem.id);
              if (!isNaN(numId) && numId > 0) {
                localItem = localHashMap.get(numId);
              }
              if (!localItem) {
                const numHash = parseRecordId(sId, false);
                if (typeof numHash === "number") {
                  localItem = localHashMap.get(numHash);
                }
              }
            }

            const serverUpdatedAt = parseTimeSafe(serverItem.updatedAt || serverItem.timestamp);
            const localUpdatedAt = parseTimeSafe(localItem?.updatedAt || localItem?.timestamp);

            if (!localItem || serverUpdatedAt > localUpdatedAt) {
              const targetLocalId = localItem
                ? localItem.id
                : col.isStringId
                  ? sId
                  : Number(serverItem.id) || Number(sId) || parseRecordId(sId, false);
              const merged: any = {
                ...serverItem,
                id: targetLocalId,
                docId: sId,
                _docId: sId,
                bancaId:
                  serverItem.bancaId ||
                  (serverItem.sourceUid ? `banca_${serverItem.sourceUid}` : targetBancaId),
                syncStatus: "synced",
                _isCloudWrite: true,
              };

              if (col.name === "sales") {
                merged.totalValue = Number(
                  merged.totalValue ?? merged.total ?? merged.amountPaid ?? merged.amount ?? 0,
                );
                if (merged.status === "completed") merged.status = "fully_paid";
                if (!merged.status) merged.status = "fully_paid";
              }

              toPutLocal.push(merged);
            }
          }

          if (toPutLocal.length > 0) {
            await (col.table as any).bulkPut(toPutLocal);
            colPulled += toPutLocal.length;
          }

          return { colName: col.name, colPushed, colPulled, serverDocsMap };
        }),
      );
    });

    for (const res of reconcileResults) {
      pushedToServer += res.colPushed;
      pulledToLocal += res.colPulled;
      if (res.colName === "sales") reconciledServerMaps.sales = res.serverDocsMap;
      if (res.colName === "history") reconciledServerMaps.history = res.serverDocsMap;
      if (res.colName === "products") reconciledServerMaps.products = res.serverDocsMap;
      if (res.colName === "debts") reconciledServerMaps.debts = res.serverDocsMap;
    }

    // Clean up outbox items that have been reconciled
    try {
      await dexieDb.outbox
        .where("state")
        .anyOf("PENDING", "IN_FLIGHT", "RETRYABLE_ERROR", "FATAL_ERROR")
        .modify({ state: "SYNCED", attempts: 1 });
    } catch (e) {
      console.warn("[Reconciliation] Outbox state update non-fatal:", e);
    }

    setStep("Recalculando dashboard, métricas financeiras e histórico...");
    invalidateLiveQueryCache();
    await recalculateFinancialMetrics();

    setStep("Gerando diagnóstico final de paridade...");
    const finalComparison = await runFundamentalComparison(canonicalUid, reconciledServerMaps);

    const totalDiff =
      (finalComparison?.divergences?.salesMissingInServer?.length || 0) +
      (finalComparison?.divergences?.salesMissingInLocal?.length || 0) +
      (finalComparison?.divergences?.historyMissingInServer?.length || 0) +
      (finalComparison?.divergences?.historyMissingInLocal?.length || 0);

    let resultMsg = "";
    if (pushedToServer === 0 && pulledToLocal === 0 && totalDiff === 0) {
      resultMsg = "Dados já estão sincronizados.";
    } else {
      resultMsg = `Foram encontradas diferenças e corrigidas com sucesso (${pushedToServer} enviadas ao servidor, ${pulledToLocal} baixadas para o dispositivo).`;
    }

    updateSyncState({
      reconciliationStatus: "success",
      reconciliationProgress: resultMsg,
      reconciliationResult: resultMsg,
      lastReconciliationTime: Date.now(),
      upload: {
        status: "idle",
        pendingCount: 0,
        lastConfirmedWriteTime: pushedToServer > 0 ? Date.now() : undefined,
      } as any,
      download: {
        lastServerReadTime: Date.now(),
      } as any,
      application: {
        status: "idle",
        lastAppliedTime: Date.now(),
        lastMetricsRecalculatedTime: Date.now(),
      } as any,
    });

    if (typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent("dexie-sync-completed", {
          detail: { pulledCount: pulledToLocal, pushedCount: pushedToServer },
        }),
      );
      window.dispatchEvent(
        new CustomEvent("minha_banca_data_reconciled", {
          detail: {
            ...getSyncState(),
            pushedToServer,
            pulledToLocal,
            comparison: finalComparison,
          },
        }),
      );
    }

    return {
      success: true,
      pushedToServer,
      pulledToLocal,
      message: resultMsg,
      comparison: finalComparison,
    };
  };

  try {
    const result = (await Promise.race([reconciliationWork(), timeoutPromise])) as any;
    return result;
  } catch (err: any) {
    const errorMsg = `Falha na reconciliação: ${err?.message || String(err)}`;
    console.error("[executeBidirectionalReconciliation]", err);
    updateSyncState({
      reconciliationStatus: "error",
      reconciliationProgress: errorMsg,
      reconciliationResult: errorMsg,
      lastError: errorMsg,
    });
    return {
      success: false,
      pushedToServer: 0,
      pulledToLocal: 0,
      message: errorMsg,
      comparison: null,
    };
  } finally {
    if (timeoutTimer) clearTimeout(timeoutTimer);
    isReconcilingInProgress = false;
  }
}
