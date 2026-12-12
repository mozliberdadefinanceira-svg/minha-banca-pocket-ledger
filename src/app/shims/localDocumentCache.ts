import Dexie, { type Table } from "dexie";
import { safeLocalStorage } from "../lib/safeStorage";
import { withoutPlaintextPin } from "../lib/localPin";

interface CachedDocument { key: string; scope: string; path: string; parent: string; data: any }
class DocumentCache extends Dexie {
  documents: Table<CachedDocument, string>;
  constructor() {
    super("MinhaBancaDocumentCache");
    this.version(1).stores({ documents: "key,[scope+parent]" });
    this.documents = this.table("documents");
  }
}
let cache: DocumentCache | undefined;
function store() { return cache ??= new DocumentCache(); }
function scope() {
  try {
    const user = JSON.parse(safeLocalStorage.getItem("minha_banca_user") || "null");
    return String(user?.phone || safeLocalStorage.getItem("mb_cache_account") || "public");
  } catch { return "public"; }
}
export async function cacheDocument(path: string, data: any) {
  if (path.startsWith("users/") || path.startsWith("phone_mappings/")) data = withoutPlaintextPin(data);
  const account = scope();
  const key = `${account}:${path}`;
  if (data === undefined) { await store().documents.delete(key); return; }
  await store().documents.put({ key, scope: account, path, parent: path.slice(0, path.lastIndexOf("/")), data });
}
export async function cachedDocument(path: string) {
  const saved = (await store().documents.get(`${scope()}:${path}`))?.data;
  if (saved !== undefined) return saved;
  // Existing installations already have operational records in Dexie even if
  // this new document cache has not yet seen an online read.
  const { db } = await import("../db/db");
  let active: any;
  try { active = JSON.parse(safeLocalStorage.getItem("minha_banca_user") || "null"); } catch { return undefined; }
  if (!active?.phone || !active?.firebaseUid) return undefined;
  const parts = path.split("/");
  if (parts[0] === "phone_mappings" && parts[1]?.replace(/\D/g, "").slice(-9) === String(active.phone).replace(/\D/g, "").slice(-9)) return { uid: active.firebaseUid, phone: active.phone };
  if (parts[0] !== "users" || parts[1] !== active.firebaseUid) return undefined;
  if (parts.length === 2) return await db.users.where("firebaseUid").equals(active.firebaseUid).first() ?? active;
  const collection = parts[2];
  const id = parts[3];
  if (!collection || !id || !["products", "sales", "debts", "history", "documents", "bancas", "memberships", "invitations"].includes(collection)) return undefined;
  return db.table(collection).filter((record: any) => String(record.docId || record.id) === id).first();
}
export async function cachedCollection(parent: string) {
  const cached = await store().documents.where("[scope+parent]").equals([scope(), parent]).toArray();
  if (cached.length) return cached;
  let active: any;
  try { active = JSON.parse(safeLocalStorage.getItem("minha_banca_user") || "null"); } catch { return []; }
  const [root, uid, collection] = parent.split("/");
  if (root !== "users" || uid !== active?.firebaseUid || !collection || !["products", "sales", "debts", "history", "documents", "bancas", "memberships", "invitations"].includes(collection)) return [];
  const { db } = await import("../db/db");
  const account = scope();
  return (await db.table(collection).toArray()).map((record: any) => ({ key: `${account}:${parent}/${record.docId || record.id}`, scope: account, parent, path: `${parent}/${record.docId || record.id}`, data: record }));
}