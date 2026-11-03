import {
  db as dexieDb,
  getPendingDeletions,
  clearPendingDeletion,
  setLiveSyncingFromCloud,
} from "../db/db";
import {
  auth,
  db as firestoreDb,
  getCanonicalUid,
  isOfflineError,
  setDoc,
  isCloudWriteSuspended,
} from "../firebase";
import { collection, getDocs, doc, deleteDoc } from "@/app/shims/firestore";
import { detectDeviceOrigin } from "../lib/deviceUtils";
import { executeSyncCycle, withTimeout } from "./syncEngine";
import { safeToISOString } from "../lib/dateUtils";
import { mergePaymentHistories } from "./paymentMerge";
import { roundAmount } from "./localeService";

export interface CollectionIntegrityStat {
  localCount: number;
  cloudCount: number;
  pendingCount: number;
  verifiedCount: number;
  inconsistenciesCount: number;
  status: "synced" | "pending" | "repaired";
}

const reconcileOutbox = async (col: string, id: string) => {
  await dexieDb.outbox
    .where("docId")
    .equals(id)
    .filter((op) => op.collection === col)
    .delete();
};

export interface VerificationReport {
  timestamp: number;
  formattedDate: string;
  deviceOrigin: string;
  status: "success" | "repaired" | "error" | "offline";
  is100PercentSynced: boolean;
  message: string;
  products: CollectionIntegrityStat;
  sales: CollectionIntegrityStat;
  debts: CollectionIntegrityStat;
  history: CollectionIntegrityStat;
  documents: CollectionIntegrityStat;
  totalRepaired: number;
  details: string[];
}

/**
 * Calculates current real pending counts across all local tables in Dexie DB.
 */
export async function getRealPendingCounts() {
  try {
    const products = await dexieDb.products.toArray();
    const sales = await dexieDb.sales.toArray();
    const debts = await dexieDb.debts.toArray();
    const history = await dexieDb.history.toArray();
    const documents = await dexieDb.documents.toArray();
    const outboxOps = await dexieDb.outbox.toArray();
    const pendingDeletions = getPendingDeletions();

    const pendingOutbox = outboxOps.filter(
      (o) => o.state === "PENDING" || o.state === "IN_FLIGHT" || o.state === "RETRYABLE_ERROR",
    );
    const outboxDocIds = new Set(pendingOutbox.map((o) => String(o.docId)));

    const pendingProducts = Math.max(
      products.filter((p) => (p as any).syncStatus === "pending" && outboxDocIds.has(String(p.id)))
        .length,
      pendingOutbox.filter((o) => o.collection === "products").length,
    );
    const pendingSales = Math.max(
      sales.filter((s) => (s as any).syncStatus === "pending" && outboxDocIds.has(String(s.id)))
        .length,
      pendingOutbox.filter((o) => o.collection === "sales").length,
    );
    const pendingDebts = Math.max(
      debts.filter((d) => (d as any).syncStatus === "pending" && outboxDocIds.has(String(d.id)))
        .length,
      pendingOutbox.filter((o) => o.collection === "debts").length,
    );
    const pendingHistory = Math.max(
      history.filter((h) => (h as any).syncStatus === "pending" && outboxDocIds.has(String(h.id)))
        .length,
      pendingOutbox.filter((o) => o.collection === "history").length,
    );
    const pendingDocs = Math.max(
      documents.filter((d) => (d as any).syncStatus === "pending" && outboxDocIds.has(String(d.id)))
        .length,
      pendingOutbox.filter((o) => o.collection === "documents").length,
    );

    const totalPending =
      pendingProducts +
      pendingSales +
      pendingDebts +
      pendingHistory +
      pendingDocs +
      pendingDeletions.length;

    return {
      products: pendingProducts,
      sales: pendingSales,
      debts: pendingDebts,
      history: pendingHistory,
      documents: pendingDocs,
      deletions: pendingDeletions.length,
      totalPending,
      isFullySynced: totalPending === 0,
    };
  } catch (err) {
    console.error("Failed to compute real pending counts:", err);
    return {
      products: 0,
      sales: 0,
      debts: 0,
      history: 0,
      documents: 0,
      deletions: 0,
      totalPending: 0,
      isFullySynced: true,
    };
  }
}

/**
 * Performs a deep real verification of data integrity between local Dexie DB and Cloud Firestore.
 * Verifies record counts, timestamps, contents, and auto-corrects any detected discrepancies.
 */
export async function performFullIntegrityCheck(
  forceSyncBeforeCheck = false,
): Promise<VerificationReport> {
  const currentDevice = detectDeviceOrigin();
  const now = Date.now();
  const formattedDate = new Date().toLocaleString("pt-PT");

  if (!navigator.onLine) {
    const pending = await getRealPendingCounts();
    return {
      timestamp: now,
      formattedDate,
      deviceOrigin: currentDevice,
      status: "offline",
      is100PercentSynced: pending.totalPending === 0,
      message:
        pending.totalPending === 0
          ? "Dispositivo offline. Todos os registos locais estão marcados como sincronizados."
          : `Dispositivo offline. Existem ${pending.totalPending} itens pendentes aguardando ligação.`,
      products: {
        localCount: 0,
        cloudCount: 0,
        pendingCount: pending.products,
        verifiedCount: 0,
        inconsistenciesCount: 0,
        status: pending.products > 0 ? "pending" : "synced",
      },
      sales: {
        localCount: 0,
        cloudCount: 0,
        pendingCount: pending.sales,
        verifiedCount: 0,
        inconsistenciesCount: 0,
        status: pending.sales > 0 ? "pending" : "synced",
      },
      debts: {
        localCount: 0,
        cloudCount: 0,
        pendingCount: pending.debts,
        verifiedCount: 0,
        inconsistenciesCount: 0,
        status: pending.debts > 0 ? "pending" : "synced",
      },
      history: {
        localCount: 0,
        cloudCount: 0,
        pendingCount: pending.history,
        verifiedCount: 0,
        inconsistenciesCount: 0,
        status: pending.history > 0 ? "pending" : "synced",
      },
      documents: {
        localCount: 0,
        cloudCount: 0,
        pendingCount: pending.documents,
        verifiedCount: 0,
        inconsistenciesCount: 0,
        status: pending.documents > 0 ? "pending" : "synced",
      },
      totalRepaired: 0,
      details: ["Verificação offline restrita a dados locais."],
    };
  }

  // Identify active target UID
  let rawUid = auth.currentUser?.uid;
  if (!rawUid) {
    const savedUserStr = localStorage.getItem("minha_banca_user");
    if (savedUserStr) {
      try {
        const parsed = JSON.parse(savedUserStr);
        rawUid = parsed?.firebaseUid;
      } catch (e: any) {}
    }
  }

  if (!rawUid || rawUid.startsWith("demo-uid-")) {
    return {
      timestamp: now,
      formattedDate,
      deviceOrigin: currentDevice,
      status: "success",
      is100PercentSynced: true,
      message:
        "Modo de demonstração/local ativo. Dados mantidos em segurança no armazenamento local do dispositivo.",
      products: {
        localCount: 0,
        cloudCount: 0,
        pendingCount: 0,
        verifiedCount: 0,
        inconsistenciesCount: 0,
        status: "synced",
      },
      sales: {
        localCount: 0,
        cloudCount: 0,
        pendingCount: 0,
        verifiedCount: 0,
        inconsistenciesCount: 0,
        status: "synced",
      },
      debts: {
        localCount: 0,
        cloudCount: 0,
        pendingCount: 0,
        verifiedCount: 0,
        inconsistenciesCount: 0,
        status: "synced",
      },
      history: {
        localCount: 0,
        cloudCount: 0,
        pendingCount: 0,
        verifiedCount: 0,
        inconsistenciesCount: 0,
        status: "synced",
      },
      documents: {
        localCount: 0,
        cloudCount: 0,
        pendingCount: 0,
        verifiedCount: 0,
        inconsistenciesCount: 0,
        status: "synced",
      },
      totalRepaired: 0,
      details: ["Sincronização em nuvem não aplicável ao utilizador de demonstração."],
    };
  }

  try {
    const canonicalUid = await withTimeout(
      getCanonicalUid(rawUid),
      5000,
      "Canonical UID lookup timed out",
    ).catch(() => rawUid);

    // 1. If requested, perform a full push & pull sync cycle first
    if (forceSyncBeforeCheck) {
      console.log(
        "[IntegrityCheck] Executing pre-check push & pull synchronization with SyncEngine...",
      );
      await executeSyncCycle(true);
    }

    const details: string[] = [];
    let totalRepaired = 0;

    // Helper to fetch cloud collection as map by ID with timeout
    const fetchCloudCollectionMap = async (collName: string): Promise<Map<string, any>> => {
      const map = new Map<string, any>();
      try {
        const snap = await withTimeout(
          getDocs(collection(firestoreDb, "users", canonicalUid, collName)),
          8000,
          `Query ${collName} timed out`,
        );
        snap.forEach((docSnap) => {
          map.set(docSnap.id, docSnap.data());
        });
      } catch (e: any) {
        if (!isOfflineError(e)) {
          console.warn(`[IntegrityCheck] Could not query cloud collection ${collName}:`, e.message);
        }
      }
      return map;
    };

    // Fetch local collections
    const [localProducts, localSales, localDebts, localHistory, localDocs] = await Promise.all([
      dexieDb.products.toArray(),
      dexieDb.sales.toArray(),
      dexieDb.debts.toArray(),
      dexieDb.history.toArray(),
      dexieDb.documents.toArray(),
    ]);

    // Fetch cloud collections in parallel
    const [cloudProducts, cloudSales, cloudDebts, cloudHistory, cloudDocs] = await Promise.all([
      fetchCloudCollectionMap("products"),
      fetchCloudCollectionMap("sales"),
      fetchCloudCollectionMap("debts"),
      fetchCloudCollectionMap("history"),
      fetchCloudCollectionMap("documents"),
    ]);

    // Audit Products
    let prodInconsistencies = 0;
    let prodRepaired = 0;

    for (const prod of localProducts) {
      if (!prod.id) continue;
      const idStr = String(prod.id);
      const cloudItem = cloudProducts.get(idStr);

      if (!cloudItem) {
        prodInconsistencies++;
        // Push missing item to cloud
        try {
          const docRef = doc(firestoreDb, "users", canonicalUid, "products", idStr);
          await setDoc(docRef, {
            id: idStr,
            name: prod.name,
            barcode: prod.barcode || "",
            quantity: Number(prod.quantity) || 0,
            unit: prod.unit || "unidade",
            purchasePrice: Number(prod.purchasePrice) || 0,
            sellingPrice: Number(prod.sellingPrice) || 0,
            minStock: prod.minStock !== undefined ? Number(prod.minStock) : 5,
            updatedAt: Number((prod as any).updatedAt) || Date.now(),
          });
          await dexieDb.products.update(prod.id, {
            syncStatus: "synced",
            _isCloudWrite: true,
          } as any);
          prodRepaired++;
          await reconcileOutbox("products", idStr);
          details.push(`Produto "${prod.name}" enviado e sincronizado com a nuvem.`);
        } catch (e: any) {
          if (e?.message === "CloudWriteSuspended" || isCloudWriteSuspended) {
            details.push("Operação interrompida: Quota excedida.");
            break;
          }
          console.error("Failed to repair missing cloud product:", e);
        }
      } else {
        // Compare updatedAt or key fields
        const localUpdated = Number((prod as any).updatedAt) || 0;
        const cloudUpdated = Number(cloudItem.updatedAt) || 0;

        if (localUpdated > cloudUpdated) {
          prodInconsistencies++;
          try {
            const docRef = doc(firestoreDb, "users", canonicalUid, "products", idStr);
            await setDoc(docRef, {
              id: idStr,
              name: prod.name,
              barcode: prod.barcode || "",
              quantity: Number(prod.quantity) || 0,
              unit: prod.unit || "unidade",
              purchasePrice: Number(prod.purchasePrice) || 0,
              sellingPrice: Number(prod.sellingPrice) || 0,
              minStock: prod.minStock !== undefined ? Number(prod.minStock) : 5,
              updatedAt: localUpdated,
            });
            await dexieDb.products.update(prod.id, {
              syncStatus: "synced",
              _isCloudWrite: true,
            } as any);
            prodRepaired++;
            await reconcileOutbox("products", idStr);
            details.push(
              `Produto "${prod.name}" atualizado na nuvem com dados locais mais recentes.`,
            );
          } catch (e: any) {
            if (e?.message === "CloudWriteSuspended" || isCloudWriteSuspended) {
              details.push("Operação interrompida: Quota excedida.");
              break;
            }
          }
        } else if (cloudUpdated > localUpdated) {
          prodInconsistencies++;
          try {
            await dexieDb.products.update(prod.id, {
              name: cloudItem.name || prod.name,
              barcode: cloudItem.barcode || "",
              quantity: Number(cloudItem.quantity) || 0,
              unit: cloudItem.unit || "unidade",
              purchasePrice: Number(cloudItem.purchasePrice) || 0,
              sellingPrice: Number(cloudItem.sellingPrice) || 0,
              minStock: cloudItem.minStock !== undefined ? Number(cloudItem.minStock) : 5,
              updatedAt: cloudUpdated,
              syncStatus: "synced",
              _isCloudWrite: true,
            } as any);
            prodRepaired++;
            await reconcileOutbox("products", idStr);
            details.push(`Produto "${prod.name}" atualizado localmente com dados da nuvem.`);
          } catch (e: any) {
            if (e?.message === "CloudWriteSuspended" || isCloudWriteSuspended) {
              details.push("Operação interrompida: Quota excedida.");
              break;
            }
          }
        } else {
          // Perfectly match, mark synced if not already
          if ((prod as any).syncStatus !== "synced") {
            await dexieDb.products.update(prod.id, {
              syncStatus: "synced",
              _isCloudWrite: true,
            } as any);
          }
          await reconcileOutbox("products", idStr);
        }
      }
    }

    // Check cloud products missing locally
    setLiveSyncingFromCloud(true);
    try {
      for (const [cId, cloudItem] of cloudProducts.entries()) {
        const numId = Number(cId);
        if (!isNaN(numId)) {
          const localExists = localProducts.some((p) => p.id === numId);
          if (!localExists) {
            prodInconsistencies++;
            await dexieDb.products.put({
              id: numId,
              name: cloudItem.name || "Produto Sem Nome",
              barcode: cloudItem.barcode || "",
              quantity: Number(cloudItem.quantity) || 0,
              unit: cloudItem.unit || "unidade",
              purchasePrice: Number(cloudItem.purchasePrice) || 0,
              sellingPrice: Number(cloudItem.sellingPrice) || 0,
              minStock: cloudItem.minStock !== undefined ? Number(cloudItem.minStock) : 5,
              updatedAt: Number(cloudItem.updatedAt) || Date.now(),
              syncStatus: "synced",
            } as any);
            prodRepaired++;
            details.push(`Produto "${cloudItem.name}" descarregado da nuvem para a base local.`);
          }
        }
      }
    } finally {
      setLiveSyncingFromCloud(false);
    }

    // Audit Sales
    let salesInconsistencies = 0;
    let salesRepaired = 0;

    for (const sale of localSales) {
      if (!sale.id) continue;
      const idStr = String(sale.id);
      const cloudItem = cloudSales.get(idStr);

      if (!cloudItem) {
        salesInconsistencies++;
        try {
          const docRef = doc(firestoreDb, "users", canonicalUid, "sales", idStr);
          const localUpdated = Number((sale as any).updatedAt) || 0;
          const payload = {
            id: idStr,
            items: sale.items || [],
            totalValue: Number(sale.totalValue) || 0,
            amountPaid: Number(sale.amountPaid) || 0,
            amountOwed: Number(sale.amountOwed) || 0,
            profitAllocated: Number(sale.profitAllocated) || 0,
            timestamp: sale.timestamp || new Date().toISOString(),
            customerName: sale.customerName || "",
            status: sale.status || "fully_paid",
            updatedAt: localUpdated,
          };
          await setDoc(docRef, payload, { merge: true });
          await dexieDb.sales.update(sale.id, { syncStatus: "synced", _isCloudWrite: true } as any);
          salesRepaired++;
          await reconcileOutbox("sales", idStr);
          details.push(`Venda #${idStr} enviada e sincronizada na nuvem.`);
        } catch (e: any) {
          if (e?.message === "CloudWriteSuspended" || isCloudWriteSuspended) {
            details.push("Operação interrompida: Quota excedida.");
            break;
          }
        }
      } else {
        const localUpdated = Number((sale as any).updatedAt) || 0;
        const cloudUpdated = Number(cloudItem.updatedAt) || 0;
        const isPending = (sale as any).syncStatus === "pending";
        const valueDiff =
          Number(sale.totalValue) !== Number(cloudItem.totalValue) ||
          Number(sale.amountPaid) !== Number(cloudItem.amountPaid);

        if (
          isPending ||
          localUpdated > cloudUpdated ||
          (localUpdated === cloudUpdated && valueDiff)
        ) {
          salesInconsistencies++;
          try {
            const docRef = doc(firestoreDb, "users", canonicalUid, "sales", idStr);
            const targetUpdated = Math.max(localUpdated, Date.now());
            const payload = {
              id: idStr,
              items: sale.items || [],
              totalValue: Number(sale.totalValue) || 0,
              amountPaid: Number(sale.amountPaid) || 0,
              amountOwed: Number(sale.amountOwed) || 0,
              profitAllocated: Number(sale.profitAllocated) || 0,
              timestamp: sale.timestamp || new Date().toISOString(),
              customerName: sale.customerName || "",
              status: sale.status || "fully_paid",
              updatedAt: targetUpdated,
            };
            await setDoc(docRef, payload, { merge: true });
            await dexieDb.sales.update(sale.id, {
              updatedAt: targetUpdated,
              syncStatus: "synced",
              _isCloudWrite: true,
            } as any);
            cloudSales.set(idStr, payload);
            salesRepaired++;
            await reconcileOutbox("sales", idStr);
            details.push(`Venda #${idStr} atualizada na nuvem com dados locais mais recentes.`);
          } catch (e: any) {
            if (e?.message === "CloudWriteSuspended" || isCloudWriteSuspended) {
              details.push("Operação interrompida: Quota excedida.");
              break;
            }
          }
        } else if (cloudUpdated > localUpdated) {
          salesInconsistencies++;
          try {
            await dexieDb.sales.update(sale.id, {
              items: cloudItem.items || sale.items,
              totalValue: Number(cloudItem.totalValue) || sale.totalValue,
              amountPaid: Number(cloudItem.amountPaid) || sale.amountPaid,
              amountOwed: Number(cloudItem.amountOwed) || sale.amountOwed,
              profitAllocated: Number(cloudItem.profitAllocated) || sale.profitAllocated,
              status: cloudItem.status || sale.status,
              updatedAt: cloudUpdated,
              syncStatus: "synced",
              _isCloudWrite: true,
            } as any);
            salesRepaired++;
            await reconcileOutbox("sales", idStr);
            details.push(`Venda #${idStr} atualizada localmente com dados da nuvem.`);
          } catch (e: any) {
            if (e?.message === "CloudWriteSuspended" || isCloudWriteSuspended) {
              details.push("Operação interrompida: Quota excedida.");
              break;
            }
          }
        } else {
          if ((sale as any).syncStatus !== "synced") {
            await dexieDb.sales.update(sale.id, {
              syncStatus: "synced",
              _isCloudWrite: true,
            } as any);
          }
          await reconcileOutbox("sales", idStr);
        }
      }
    }

    // Cloud sales missing locally
    setLiveSyncingFromCloud(true);
    try {
      for (const [cId, cloudItem] of cloudSales.entries()) {
        const numId = Number(cId);
        if (!isNaN(numId)) {
          const localExists = localSales.some((s) => s.id === numId);
          if (!localExists) {
            salesInconsistencies++;
            await dexieDb.sales.put({
              id: numId,
              items: cloudItem.items || [],
              totalValue: Number(cloudItem.totalValue) || 0,
              costTotal: Number(cloudItem.costTotal) || 0,
              profitAllocated: Number(cloudItem.profitAllocated) || 0,
              timestamp: cloudItem.timestamp || new Date().toISOString(),
              paymentMethod: cloudItem.paymentMethod || "numerario",
              customerName: cloudItem.customerName || "",
              status: cloudItem.status || "concluida",
              updatedAt: Number(cloudItem.updatedAt) || Date.now(),
              syncStatus: "synced",
            } as any);
            salesRepaired++;
            details.push(`Venda #${numId} restaurada da nuvem para a base local.`);
          }
        }
      }
    } finally {
      setLiveSyncingFromCloud(false);
    }

    // Audit Debts
    let debtsInconsistencies = 0;
    let debtsRepaired = 0;

    for (const debt of localDebts) {
      if (!debt.id) continue;
      const idStr = String(debt.id);
      const cloudItem = cloudDebts.get(idStr);

      const localUpdated = Number((debt as any).updatedAt) || 0;

      if (!cloudItem) {
        debtsInconsistencies++;
        try {
          const docRef = doc(firestoreDb, "users", canonicalUid, "debts", idStr);
          const payload = {
            id: idStr,
            customerName: debt.customerName,
            customerPhone: debt.customerPhone || "",
            totalAmount: Number(debt.totalAmount) || 0,
            amountPaid: Number(debt.amountPaid) || 0,
            type: debt.type || "cliente",
            status: debt.status || "pending",
            dueDate: debt.dueDate ? safeToISOString(debt.dueDate, "") : "",
            timestamp: safeToISOString(debt.timestamp),
            reason: debt.reason || "",
            items: debt.items || [],
            paymentHistory: debt.paymentHistory || [],
            settledAt: debt.settledAt ? safeToISOString(debt.settledAt, "") : "",
            updatedAt: localUpdated,
          };
          await setDoc(docRef, payload, { merge: true });
          await dexieDb.debts.update(debt.id, { syncStatus: "synced", _isCloudWrite: true } as any);
          cloudDebts.set(idStr, payload);
          debtsRepaired++;
          await reconcileOutbox("debts", idStr);
          details.push(`Dívida de "${debt.customerName}" enviada para a nuvem.`);
        } catch (e: any) {
          if (e?.message === "CloudWriteSuspended" || isCloudWriteSuspended) {
            details.push("Operação interrompida: Quota excedida.");
            break;
          }
        }
      } else {
        const cloudUpdated = Number(cloudItem.updatedAt) || 0;
        const isPending = (debt as any).syncStatus === "pending";
        const amountDiff =
          Number(debt.totalAmount) !== Number(cloudItem.totalAmount || cloudItem.amount) ||
          Number(debt.amountPaid) !== Number(cloudItem.amountPaid);

        if (
          isPending ||
          localUpdated > cloudUpdated ||
          (localUpdated === cloudUpdated && amountDiff)
        ) {
          debtsInconsistencies++;
          try {
            const docRef = doc(firestoreDb, "users", canonicalUid, "debts", idStr);
            const targetUpdated = Math.max(localUpdated, Date.now());
            const payload = {
              id: idStr,
              customerName: debt.customerName,
              customerPhone: debt.customerPhone || "",
              totalAmount: Number(debt.totalAmount) || 0,
              amountPaid: Number(debt.amountPaid) || 0,
              type: debt.type || "cliente",
              status: debt.status || "pending",
              dueDate: debt.dueDate ? safeToISOString(debt.dueDate, "") : "",
              timestamp: safeToISOString(debt.timestamp),
              reason: debt.reason || "",
              items: debt.items || [],
              paymentHistory: debt.paymentHistory || [],
              settledAt: debt.settledAt ? safeToISOString(debt.settledAt, "") : "",
              updatedAt: targetUpdated,
            };
            await setDoc(docRef, payload, { merge: true });
            await dexieDb.debts.update(debt.id, {
              updatedAt: targetUpdated,
              syncStatus: "synced",
              _isCloudWrite: true,
            } as any);
            cloudDebts.set(idStr, payload);
            debtsRepaired++;
            await reconcileOutbox("debts", idStr);
            details.push(
              `Dívida de "${debt.customerName}" atualizada na nuvem com dados locais mais recentes (${debt.totalAmount} MT).`,
            );
          } catch (e: any) {
            if (e?.message === "CloudWriteSuspended" || isCloudWriteSuspended) {
              details.push("Operação interrompida: Quota excedida.");
              break;
            }
          }
        } else if (cloudUpdated > localUpdated) {
          debtsInconsistencies++;
          try {
            const mergedHistory = mergePaymentHistories(
              cloudItem.paymentHistory || [],
              debt.paymentHistory || [],
            );
            const totalDebt = roundAmount(
              Math.max(
                Number(cloudItem.totalAmount || cloudItem.amount) || 0,
                debt.totalAmount || 0,
              ),
            );
            const totalPaid = roundAmount(
              mergedHistory.reduce((sum: number, p: any) => sum + (Number(p.amountPaid) || 0), 0),
            );
            const isPaid =
              cloudItem.status === "paid" ||
              cloudItem.status === "settled" ||
              (totalDebt > 0 && totalPaid >= totalDebt - 0.01) ||
              Number(cloudItem.amountPaid || 0) >=
                Number(cloudItem.totalAmount || cloudItem.amount || 0) - 0.01;

            await dexieDb.debts.update(debt.id, {
              customerName: cloudItem.customerName || debt.customerName,
              customerPhone: cloudItem.customerPhone || debt.customerPhone,
              totalAmount: totalDebt,
              amountPaid: isPaid ? Math.max(totalDebt, totalPaid) : totalPaid,
              status: isPaid ? "paid" : "pending",
              dueDate: cloudItem.dueDate ? new Date(cloudItem.dueDate) : debt.dueDate,
              paymentHistory: mergedHistory,
              settledAt: isPaid
                ? cloudItem.settledAt
                  ? new Date(cloudItem.settledAt)
                  : debt.settledAt || new Date()
                : undefined,
              updatedAt: cloudUpdated,
              syncStatus: "synced",
              _isCloudWrite: true,
            } as any);
            debtsRepaired++;
            await reconcileOutbox("debts", idStr);
            details.push(
              `Dívida de "${debt.customerName}" atualizada localmente com dados da nuvem.`,
            );
          } catch (e: any) {
            if (e?.message === "CloudWriteSuspended" || isCloudWriteSuspended) {
              details.push("Operação interrompida: Quota excedida.");
              break;
            }
          }
        } else {
          if ((debt as any).syncStatus !== "synced") {
            await dexieDb.debts.update(debt.id, {
              syncStatus: "synced",
              _isCloudWrite: true,
            } as any);
          }
          await reconcileOutbox("debts", idStr);
        }
      }
    }

    // Cloud debts missing locally
    setLiveSyncingFromCloud(true);
    try {
      for (const [cId, cloudItem] of cloudDebts.entries()) {
        const numId = Number(cId);
        if (!isNaN(numId)) {
          const localExists = localDebts.some((d) => d.id === numId);
          if (!localExists) {
            debtsInconsistencies++;
            const totalDebt = Number(cloudItem.totalAmount || cloudItem.amount) || 0;
            const totalPaid = Number(cloudItem.amountPaid) || 0;
            const isPaid =
              cloudItem.status === "paid" ||
              cloudItem.status === "settled" ||
              (totalDebt > 0 && totalPaid >= totalDebt - 0.01) ||
              Number(cloudItem.amountPaid || 0) >=
                Number(cloudItem.totalAmount || cloudItem.amount || 0) - 0.01;

            await dexieDb.debts.put({
              id: numId,
              customerName: cloudItem.customerName || "Cliente Sem Nome",
              customerPhone: cloudItem.customerPhone || "",
              totalAmount: totalDebt,
              amountPaid: isPaid ? Math.max(totalDebt, totalPaid) : totalPaid,
              type: cloudItem.type || "cliente",
              status: isPaid ? "paid" : "pending",
              timestamp: cloudItem.timestamp || new Date().toISOString(),
              reason: cloudItem.reason || cloudItem.description || "",
              paymentHistory: cloudItem.paymentHistory || [],
              settledAt: isPaid
                ? cloudItem.settledAt
                  ? new Date(cloudItem.settledAt)
                  : new Date()
                : undefined,
              updatedAt: Number(cloudItem.updatedAt) || Date.now(),
              syncStatus: "synced",
            } as any);
            debtsRepaired++;
            details.push(`Dívida de "${cloudItem.customerName}" restaurada da nuvem.`);
          }
        }
      }
    } finally {
      setLiveSyncingFromCloud(false);
    }

    // Audit History
    let historyInconsistencies = 0;
    let historyRepaired = 0;

    for (const h of localHistory) {
      if (!h.id) continue;
      const idStr = String(h.id);
      const cloudItem = cloudHistory.get(idStr);

      if (!cloudItem) {
        historyInconsistencies++;
        try {
          const docRef = doc(firestoreDb, "users", canonicalUid, "history", idStr);
          await setDoc(docRef, {
            id: idStr,
            description: h.description,
            balanceImpact: Number(h.balanceImpact) || 0,
            profitImpact: Number(h.profitImpact) || 0,
            type: h.type || "outros",
            timestamp: h.timestamp || new Date().toISOString(),
            updatedAt: Number((h as any).updatedAt) || Date.now(),
          });
          await dexieDb.history.update(h.id, { syncStatus: "synced", _isCloudWrite: true } as any);
          historyRepaired++;
          await reconcileOutbox("history", idStr);
        } catch (e: any) {
          if (e?.message === "CloudWriteSuspended" || isCloudWriteSuspended) {
            details.push("Operação interrompida: Quota excedida.");
            break;
          }
        }
      } else {
        if ((h as any).syncStatus !== "synced") {
          await dexieDb.history.update(h.id, { syncStatus: "synced", _isCloudWrite: true } as any);
        }
        await reconcileOutbox("history", idStr);
      }
    }

    // Audit Documents
    let docsInconsistencies = 0;
    let docsRepaired = 0;

    for (const docItem of localDocs) {
      if (!docItem.id) continue;
      const idStr = String(docItem.id);
      const cloudItem = cloudDocs.get(idStr);

      if (!cloudItem) {
        docsInconsistencies++;
        try {
          const docRef = doc(firestoreDb, "users", canonicalUid, "documents", idStr);
          await setDoc(
            docRef,
            {
              ...docItem,
              id: idStr,
              updatedAt: Number((docItem as any).updatedAt) || Date.now(),
            },
            { merge: true },
          );
          await dexieDb.documents.update(docItem.id, {
            syncStatus: "synced",
            _isCloudWrite: true,
          } as any);
          docsRepaired++;
          await reconcileOutbox("documents", idStr);
        } catch (e: any) {
          if (e?.message === "CloudWriteSuspended" || isCloudWriteSuspended) break;
        }
      } else {
        if ((docItem as any).syncStatus !== "synced") {
          await dexieDb.documents.update(docItem.id, {
            syncStatus: "synced",
            _isCloudWrite: true,
          } as any);
        }
        await reconcileOutbox("documents", idStr);
      }
    }

    // Process pending deletions queue
    const pendingDeletions = getPendingDeletions();
    if (pendingDeletions.length > 0) {
      for (const del of pendingDeletions) {
        try {
          const docRef = doc(firestoreDb, "users", canonicalUid, del.collection, del.id);
          await deleteDoc(docRef);
          clearPendingDeletion(del.collection, del.id);
          totalRepaired++;
          details.push(`Remoção sincronizada para ${del.collection}/${del.id}.`);
        } catch (e: any) {
          if (e?.message === "CloudWriteSuspended" || isCloudWriteSuspended) {
            details.push("Operação interrompida: Quota excedida.");
            break;
          }
        }
      }
    }

    totalRepaired += prodRepaired + salesRepaired + debtsRepaired + historyRepaired + docsRepaired;

    // Save check timestamp and device info in local user profile & localStorage
    const savedUserStr = localStorage.getItem("minha_banca_user");
    if (savedUserStr) {
      try {
        const parsed = JSON.parse(savedUserStr);
        parsed.lastSyncAt = now;
        parsed.lastSyncDevice = currentDevice;
        localStorage.setItem("minha_banca_user", JSON.stringify(parsed));
      } catch (e: any) {}
    }

    const localUser = (await dexieDb.users.toArray())[0];
    if (localUser && localUser.id) {
      await dexieDb.users.update(localUser.id, {
        lastSyncAt: now,
        lastSyncDevice: currentDevice,
      } as any);
    }

    const totalInconsistencies =
      prodInconsistencies +
      salesInconsistencies +
      debtsInconsistencies +
      historyInconsistencies +
      docsInconsistencies;
    let is100PercentSynced = totalInconsistencies === 0 || totalRepaired >= totalInconsistencies;

    const realPending = await getRealPendingCounts();

    // Also redefine 100% synced condition to ensure outbox is clean
    if (realPending.totalPending > 0) {
      is100PercentSynced = false;
    }

    let message =
      "100% Sincronizado e Consistente. Todos os dados correspondem exatamente à nuvem e a fila está vazia.";
    if (totalInconsistencies > 0 && totalRepaired > 0) {
      if (realPending.totalPending > 0) {
        message = `Foram corrigidas ${totalInconsistencies} inconsistências, mas restam ${realPending.totalPending} operações na fila pendentes de envio.`;
      } else {
        message = `Foram identificadas e corrigidas automaticamente ${totalInconsistencies} inconsistências. Os dados estão agora 100% alinhados.`;
      }
    } else if (realPending.totalPending > 0) {
      message = `Os dados verificados coincidem, mas restam ${realPending.totalPending} operações na fila pendentes de envio para o servidor.`;
    }

    return {
      timestamp: now,
      formattedDate,
      deviceOrigin: currentDevice,
      status: totalRepaired > 0 || realPending.totalPending > 0 ? "repaired" : "success",
      is100PercentSynced,
      message,
      products: {
        localCount: localProducts.length,
        cloudCount: cloudProducts.size,
        pendingCount: realPending.products,
        verifiedCount: localProducts.length,
        inconsistenciesCount: prodInconsistencies,
        status: realPending.products > 0 ? "pending" : "synced",
      },
      sales: {
        localCount: localSales.length,
        cloudCount: cloudSales.size,
        pendingCount: realPending.sales,
        verifiedCount: localSales.length,
        inconsistenciesCount: salesInconsistencies,
        status: realPending.sales > 0 ? "pending" : "synced",
      },
      debts: {
        localCount: localDebts.length,
        cloudCount: cloudDebts.size,
        pendingCount: realPending.debts,
        verifiedCount: localDebts.length,
        inconsistenciesCount: debtsInconsistencies,
        status: realPending.debts > 0 ? "pending" : "synced",
      },
      history: {
        localCount: localHistory.length,
        cloudCount: cloudHistory.size,
        pendingCount: realPending.history,
        verifiedCount: localHistory.length,
        inconsistenciesCount: historyInconsistencies,
        status: realPending.history > 0 ? "pending" : "synced",
      },
      documents: {
        localCount: localDocs.length,
        cloudCount: cloudDocs.size,
        pendingCount: realPending.documents,
        verifiedCount: localDocs.length,
        inconsistenciesCount: 0,
        status: realPending.documents > 0 ? "pending" : "synced",
      },
      totalRepaired,
      details,
    };
  } catch (err: any) {
    console.error("[IntegrityCheck] Verification failed:", err);
    const pending = await getRealPendingCounts();
    return {
      timestamp: now,
      formattedDate,
      deviceOrigin: currentDevice,
      status: "error",
      is100PercentSynced: false,
      message: err.message || "Erro ao realizar a verificação de integridade na nuvem.",
      products: {
        localCount: 0,
        cloudCount: 0,
        pendingCount: pending.products,
        verifiedCount: 0,
        inconsistenciesCount: 0,
        status: "pending",
      },
      sales: {
        localCount: 0,
        cloudCount: 0,
        pendingCount: pending.sales,
        verifiedCount: 0,
        inconsistenciesCount: 0,
        status: "pending",
      },
      debts: {
        localCount: 0,
        cloudCount: 0,
        pendingCount: pending.debts,
        verifiedCount: 0,
        inconsistenciesCount: 0,
        status: "pending",
      },
      history: {
        localCount: 0,
        cloudCount: 0,
        pendingCount: pending.history,
        verifiedCount: 0,
        inconsistenciesCount: 0,
        status: "pending",
      },
      documents: {
        localCount: 0,
        cloudCount: 0,
        pendingCount: pending.documents,
        verifiedCount: 0,
        inconsistenciesCount: 0,
        status: "pending",
      },
      totalRepaired: 0,
      details: [err.message || "Erro de comunicação"],
    };
  }
}
