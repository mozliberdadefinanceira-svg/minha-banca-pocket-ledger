import { db as dexieDb, getPendingDeletions } from "../db/db";
import { db as firestoreDb } from "../firebase";
import { collection, getDocsFromServer } from "@/app/shims/firestore";
import { executeSyncCycle, getSearchUids, getTargetSyncUid, withTimeout } from "./syncEngine";
import { compareCollection } from "./syncStatus";

export interface VerifyResult {
  status: "ok" | "differences" | "offline" | "error";
  message: string;
}

const CHECKED = [
  { name: "sales", one: "venda", many: "vendas" },
  { name: "products", one: "produto", many: "produtos" },
  { name: "debts", one: "dívida", many: "dívidas" },
  { name: "history", one: "movimento", many: "movimentos" },
] as const;

const label = (count: number, item: (typeof CHECKED)[number]) => `${count} ${count === 1 ? item.one : item.many}`;

/**
 * Sends what is pending, then compares this device with what the cloud holds right
 * now. It only reads: nothing is re-sent or brought back, and anything deleted on
 * this device is left out of the comparison.
 */
export async function verifyAgainstCloud(): Promise<VerifyResult> {
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    return { status: "offline", message: "Sem internet. Ligue-se para comparar com a nuvem." };
  }
  try {
    await executeSyncCycle(true);
    const targetUid = await getTargetSyncUid();
    if (!targetUid) return { status: "error", message: "Não foi possível confirmar a conta. Entre novamente e tente outra vez." };
    const uids = await getSearchUids(targetUid);
    const deletions = getPendingDeletions();

    const onlyLocal: string[] = [];
    const onlyCloud: string[] = [];
    for (const item of CHECKED) {
      const snapshots = await Promise.all(
        uids.map((uid) => withTimeout(getDocsFromServer(collection(firestoreDb, "users", uid, item.name)), 20000, "A nuvem demorou a responder")),
      );
      const cloudIds = snapshots.flatMap((snapshot) => snapshot.docs.map((doc) => String(doc.id)));
      const deletedIds = new Set(deletions.filter((deletion) => deletion.collection === item.name).map((deletion) => String(deletion.id)));
      const local = await dexieDb.table(item.name).toArray();
      const result = compareCollection({ local, cloudIds, deletedIds });
      if (result.onlyLocal > 0) onlyLocal.push(label(result.onlyLocal, item));
      if (result.onlyCloud > 0) onlyCloud.push(label(result.onlyCloud, item));
    }

    if (onlyLocal.length === 0 && onlyCloud.length === 0) {
      return { status: "ok", message: "Tudo certo: este aparelho e a nuvem têm os mesmos dados." };
    }
    const parts: string[] = [];
    if (onlyLocal.length > 0) parts.push(`Só neste aparelho: ${onlyLocal.join(", ")}.`);
    if (onlyCloud.length > 0) parts.push(`Só na nuvem: ${onlyCloud.join(", ")}.`);
    return { status: "differences", message: parts.join(" ") };
  } catch {
    return { status: "error", message: "Não foi possível falar com a nuvem agora. Tente de novo daqui a pouco." };
  }
}
