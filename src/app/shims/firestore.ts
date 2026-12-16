/**
 * Firestore-compatible API backed by Lovable Cloud (table public.app_docs).
 * Lets the original Minha Banca code keep its document paths and calls while
 * data lives in Lovable Cloud. Access rules are enforced in the database.
 */
import { supabase } from "@/integrations/supabase/client";
import { withNetworkTimeout } from "../lib/networkTimeout";
import { cacheDocument, cachedDocument, cachedCollection } from "./localDocumentCache";

const TABLE = "app_docs";
const PAGE = 1000;

// ---------------------------------------------------------------- errors
export class FirestoreError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
    this.name = "FirebaseError";
  }
}

function mapError(err: any): FirestoreError {
  if (err instanceof FirestoreError) return err;
  const msg = String(err?.message || err || "unknown error");
  const code = String(err?.code || "");
  if (code === "42501" || /row-level security|permission/i.test(msg)) {
    return new FirestoreError("permission-denied", `Missing or insufficient permissions. ${msg}`);
  }
  if (
    /fetch|network|Load failed|offline/i.test(msg) ||
    (typeof navigator !== "undefined" && !navigator.onLine)
  ) {
    return new FirestoreError("unavailable", `network unavailable: ${msg}`);
  }
  return new FirestoreError("internal", msg);
}

// ---------------------------------------------------------------- values
export class Timestamp {
  seconds: number;
  nanoseconds: number;
  constructor(seconds: number, nanoseconds: number) {
    this.seconds = seconds;
    this.nanoseconds = nanoseconds;
  }
  static now() {
    return Timestamp.fromMillis(Date.now());
  }
  static fromDate(d: Date) {
    return Timestamp.fromMillis(d.getTime());
  }
  static fromMillis(ms: number) {
    const s = Math.floor(ms / 1000);
    return new Timestamp(s, Math.round((ms - s * 1000) * 1e6));
  }
  toDate() {
    return new Date(this.toMillis());
  }
  toMillis() {
    return this.seconds * 1000 + Math.floor(this.nanoseconds / 1e6);
  }
  isEqual(o: Timestamp) {
    return (
      o instanceof Timestamp && o.seconds === this.seconds && o.nanoseconds === this.nanoseconds
    );
  }
  valueOf() {
    return String(this.toMillis()).padStart(20, "0");
  }
  toJSON() {
    return { seconds: this.seconds, nanoseconds: this.nanoseconds };
  }
  toString() {
    return this.toDate().toISOString();
  }
}

type Sentinel =
  | { __sentinel: "serverTimestamp" }
  | { __sentinel: "delete" }
  | { __sentinel: "increment"; n: number }
  | { __sentinel: "arrayUnion"; items: any[] }
  | { __sentinel: "arrayRemove"; items: any[] };

const isSentinel = (v: any): v is Sentinel => v && typeof v === "object" && "__sentinel" in v;

export const serverTimestamp = (): any => ({ __sentinel: "serverTimestamp" });
export const deleteField = (): any => ({ __sentinel: "delete" });
export const increment = (n: number): any => ({ __sentinel: "increment", n });
export const arrayUnion = (...items: any[]): any => ({ __sentinel: "arrayUnion", items });
export const arrayRemove = (...items: any[]): any => ({ __sentinel: "arrayRemove", items });
export const FieldValue = {
  serverTimestamp,
  delete: deleteField,
  increment,
  arrayUnion,
  arrayRemove,
};

const TS_KEY = "__fs_ts";

function encode(v: any): any {
  if (v === undefined) return undefined;
  if (v === null) return null;
  if (v instanceof Timestamp) return { [TS_KEY]: v.toDate().toISOString() };
  if (v instanceof Date) return isNaN(v.getTime()) ? null : { [TS_KEY]: v.toISOString() };
  if (v instanceof DocumentReference) return v.path;
  if (Array.isArray(v)) return v.map((x) => (x === undefined ? null : encode(x)));
  if (typeof v === "number" && !isFinite(v)) return null;
  if (typeof v === "object") {
    const out: any = {};
    for (const [k, val] of Object.entries(v)) {
      if (k === "localPinVerifier") continue;
      const e = encode(val);
      if (e !== undefined) out[k] = e;
    }
    return out;
  }
  return v;
}

function decode(v: any): any {
  if (v === null || typeof v !== "object") return v;
  if (Array.isArray(v)) return v.map(decode);
  const keys = Object.keys(v);
  if (keys.length === 1 && keys[0] === TS_KEY) return Timestamp.fromDate(new Date(v[TS_KEY]));
  if (keys.length === 2 && "_seconds" in v && "_nanoseconds" in v)
    return new Timestamp(v._seconds, v._nanoseconds);
  if (keys.length === 2 && "seconds" in v && "nanoseconds" in v && typeof v.seconds === "number")
    return new Timestamp(v.seconds, v.nanoseconds);
  if (keys.length === 1 && keys[0] === "__time__") return Timestamp.fromDate(new Date(v.__time__));
  const out: any = {};
  for (const k of keys) out[k] = decode(v[k]);
  return out;
}

function deepClone<T>(v: T): T {
  return v == null ? v : JSON.parse(JSON.stringify(v));
}

function resolveSentinel(current: any, s: Sentinel): any {
  switch (s.__sentinel) {
    case "serverTimestamp":
      return { [TS_KEY]: new Date().toISOString() };
    case "increment":
      return (typeof current === "number" ? current : 0) + s.n;
    case "arrayUnion": {
      const arr = Array.isArray(current) ? [...current] : [];
      for (const it of s.items.map(encode))
        if (!arr.some((x) => JSON.stringify(x) === JSON.stringify(it))) arr.push(it);
      return arr;
    }
    case "arrayRemove": {
      const rm = s.items.map((x) => JSON.stringify(encode(x)));
      return (Array.isArray(current) ? current : []).filter((x) => !rm.includes(JSON.stringify(x)));
    }
    default:
      return undefined;
  }
}

/** Apply raw user data (may contain sentinels) onto encoded base. */
function applyData(base: any, data: any, deep: boolean): any {
  const out = base && typeof base === "object" && !Array.isArray(base) ? { ...base } : {};
  for (const [k, v] of Object.entries(data || {})) {
    if (v === undefined) continue;
    if (isSentinel(v)) {
      if (v.__sentinel === "delete") delete out[k];
      else out[k] = resolveSentinel(out[k], v);
    } else if (
      deep &&
      v &&
      typeof v === "object" &&
      !Array.isArray(v) &&
      !(v instanceof Date) &&
      !(v instanceof Timestamp) &&
      !(v instanceof DocumentReference)
    ) {
      out[k] = applyData(out[k], v, true);
    } else {
      out[k] = encode(v);
    }
  }
  return out;
}

function stripSentinels(data: any): any {
  return applyData({}, data, true);
}

function setPath(obj: any, fieldPath: string, value: any) {
  const parts = fieldPath.split(".");
  let cur = obj;
  for (let i = 0; i < parts.length - 1; i++) {
    if (!cur[parts[i]] || typeof cur[parts[i]] !== "object" || Array.isArray(cur[parts[i]]))
      cur[parts[i]] = {};
    cur = cur[parts[i]];
  }
  const last = parts[parts.length - 1];
  if (value === undefined) return;
  if (isSentinel(value)) {
    if (value.__sentinel === "delete") delete cur[last];
    else cur[last] = resolveSentinel(cur[last], value);
  } else cur[last] = encode(value);
}

function getPath(obj: any, fieldPath: string): any {
  if (fieldPath === "__name__") return undefined;
  return fieldPath.split(".").reduce((acc, k) => (acc == null ? undefined : acc[k]), obj);
}

// ---------------------------------------------------------------- refs
export class Firestore {
  type = "firestore" as const;
  app: any = { name: "[DEFAULT]", options: {} };
  toJSON() {
    return { type: "firestore" };
  }
}
const singleton = new Firestore();
export function getFirestore(..._args: any[]): Firestore {
  return singleton;
}
export const initializeFirestore = getFirestore;

function autoId() {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  let s = "";
  const rnd = crypto.getRandomValues(new Uint8Array(20));
  for (let i = 0; i < 20; i++) s += chars[rnd[i] % chars.length];
  return s;
}

function joinPath(...parts: string[]) {
  return parts
    .flatMap((p) => String(p).split("/"))
    .filter((p) => p.length > 0)
    .join("/");
}

export class DocumentReference<T = DocumentData> {
  declare readonly __type?: T;
  type = "document" as const;
  firestore = singleton;
  path: string;
  constructor(path: string) {
    this.path = path;
  }
  get id() {
    return this.path.split("/").pop()!;
  }
  get parent(): CollectionReference<T> {
    return new CollectionReference<T>(this.path.split("/").slice(0, -1).join("/"));
  }
  collection(p: string) {
    return collection(this, p);
  }
  withConverter(_c: any) {
    return this;
  }
}

type Constraint =
  | { kind: "where"; field: string; op: string; value: any }
  | { kind: "orderBy"; field: string; dir: "asc" | "desc" }
  | { kind: "limit"; n: number }
  | { kind: "limitToLast"; n: number };

export class Query<T = DocumentData> {
  declare readonly __type?: T;
  type: "query" | "collection" = "query";
  firestore = singleton;
  _path: string;
  _constraints: Constraint[];
  constructor(path: string, constraints: Constraint[] = []) {
    this._path = path;
    this._constraints = constraints;
  }
  withConverter(_c: any): this {
    return this;
  }
}

export class CollectionReference<T = DocumentData> extends Query<T> {
  type = "collection" as const;
  constructor(path: string) {
    super(path, []);
  }
  get path() {
    return this._path;
  }
  get id() {
    return this._path.split("/").pop()!;
  }
  get parent(): DocumentReference | null {
    const p = this._path.split("/");
    return p.length > 1 ? new DocumentReference(p.slice(0, -1).join("/")) : null;
  }
  doc(id?: string) {
    return doc(this, id ?? autoId());
  }
}

export type DocumentData = { [field: string]: any };
export type Unsubscribe = () => void;
export type QueryConstraint = Constraint;

export function collection(parent: any, ...segments: string[]): CollectionReference<any> {
  const base =
    parent instanceof Firestore || parent?.type === "firestore"
      ? ""
      : (parent.path ?? parent._path ?? "");
  return new CollectionReference(joinPath(base, ...segments));
}

export function doc(parent: any, ...segments: string[]): DocumentReference<any> {
  if (parent instanceof CollectionReference && segments.length === 0) {
    return new DocumentReference(joinPath(parent.path, autoId()));
  }
  const base =
    parent instanceof Firestore || parent?.type === "firestore"
      ? ""
      : (parent.path ?? parent._path ?? "");
  return new DocumentReference(joinPath(base, ...segments));
}

export function where(field: any, op: string, value: any): Constraint {
  return { kind: "where", field: String(field), op, value };
}
export function orderBy(field: any, dir: "asc" | "desc" = "asc"): Constraint {
  return { kind: "orderBy", field: String(field), dir };
}
export function limit(n: number): Constraint {
  return { kind: "limit", n };
}
export function limitToLast(n: number): Constraint {
  return { kind: "limitToLast", n };
}
export function documentId() {
  return "__name__";
}
export function query<T>(q: Query<T>, ...constraints: Constraint[]): Query<T> {
  return new Query<T>(q._path, [...q._constraints, ...constraints.filter(Boolean)]);
}

// ---------------------------------------------------------------- snapshots
const META: { hasPendingWrites: boolean; fromCache: boolean; isEqual: () => boolean } = Object.freeze({ hasPendingWrites: false, fromCache: false, isEqual: () => true });

export class DocumentSnapshot<T = DocumentData> {
  ref: DocumentReference<T>;
  id: string;
  metadata = META;
  private _raw: any;
  constructor(ref: DocumentReference<T>, raw: any) {
    this.ref = ref;
    this.id = ref.id;
    this._raw = raw;
  }
  exists(): boolean {
    return this._raw !== undefined && this._raw !== null;
  }
  data(_opts?: any): T {
    return this._raw == null ? (undefined as any) : decode(deepClone(this._raw));
  }
  get(field: string) {
    return decode(getPath(this._raw, field));
  }
}
export class QueryDocumentSnapshot<T = DocumentData> extends DocumentSnapshot<T> {
  data(_opts?: any): T {
    return super.data() ?? ({} as T);
  }
}

export interface DocumentChange<T = DocumentData> {
  type: "added" | "modified" | "removed";
  doc: QueryDocumentSnapshot<T>;
  oldIndex: number;
  newIndex: number;
}

export class QuerySnapshot<T = DocumentData> {
  docs: QueryDocumentSnapshot<T>[];
  metadata = META;
  query: Query<T>;
  private _changes: DocumentChange<T>[];
  constructor(q: Query<T>, docs: QueryDocumentSnapshot<T>[], changes?: DocumentChange<T>[]) {
    this.query = q;
    this.docs = docs;
    this._changes =
      changes ?? docs.map((d, i) => ({ type: "added", doc: d, oldIndex: -1, newIndex: i }));
  }
  get size() {
    return this.docs.length;
  }
  get empty() {
    return this.docs.length === 0;
  }
  forEach(cb: (d: QueryDocumentSnapshot<T>) => void, thisArg?: any) {
    this.docs.forEach(cb, thisArg);
  }
  docChanges(_opts?: any): DocumentChange<T>[] {
    return this._changes;
  }
}

// ---------------------------------------------------------------- query evaluation
function cmp(a: any, b: any): number {
  const norm = (x: any) => {
    if (x && typeof x === "object" && TS_KEY in x) return x[TS_KEY];
    if (x instanceof Timestamp) return x.toDate().toISOString();
    if (x instanceof Date) return x.toISOString();
    return x;
  };
  const x = norm(a);
  const y = norm(b);
  if (x === y) return 0;
  if (x === undefined || x === null) return -1;
  if (y === undefined || y === null) return 1;
  if (typeof x === "number" && typeof y === "number") return x - y;
  return String(x) < String(y) ? -1 : 1;
}

function eqVal(a: any, b: any) {
  return JSON.stringify(encode(a)) === JSON.stringify(encode(b)) || cmp(a, b) === 0;
}

function matches(row: { path: string; data: any }, c: Constraint & { kind: "where" }): boolean {
  const v = c.field === "__name__" ? row.path.split("/").pop() : getPath(row.data, c.field);
  const target =
    c.field === "__name__" && c.value instanceof DocumentReference ? c.value.id : c.value;
  switch (c.op) {
    case "==":
      return eqVal(v, target);
    case "!=":
      return v !== undefined && !eqVal(v, target);
    case "<":
      return v !== undefined && cmp(v, target) < 0;
    case "<=":
      return v !== undefined && cmp(v, target) <= 0;
    case ">":
      return v !== undefined && cmp(v, target) > 0;
    case ">=":
      return v !== undefined && cmp(v, target) >= 0;
    case "in":
      return Array.isArray(target) && target.some((t) => eqVal(v, t));
    case "not-in":
      return v !== undefined && Array.isArray(target) && !target.some((t) => eqVal(v, t));
    case "array-contains":
      return Array.isArray(v) && v.some((x) => eqVal(x, target));
    case "array-contains-any":
      return (
        Array.isArray(v) && Array.isArray(target) && v.some((x) => target.some((t) => eqVal(x, t)))
      );
    default:
      return true;
  }
}

function nestedObj(field: string, value: any) {
  const out: any = {};
  setPath(out, field, value);
  return out;
}

function applyClientSide(rows: { path: string; data: any }[], cons: Constraint[]) {
  let out = rows.filter((r) => cons.every((c) => c.kind !== "where" || matches(r, c)));
  const orders = cons.filter((c) => c.kind === "orderBy") as Extract<
    Constraint,
    { kind: "orderBy" }
  >[];
  if (orders.length) {
    // Firestore excludes docs missing the orderBy field
    out = out.filter((r) =>
      orders.every((o) => o.field === "__name__" || getPath(r.data, o.field) !== undefined),
    );
    out.sort((a, b) => {
      for (const o of orders) {
        const av = o.field === "__name__" ? a.path : getPath(a.data, o.field);
        const bv = o.field === "__name__" ? b.path : getPath(b.data, o.field);
        const r = cmp(av, bv);
        if (r !== 0) return o.dir === "desc" ? -r : r;
      }
      return 0;
    });
  }
  const lim = cons.find((c) => c.kind === "limit") as any;
  if (lim) out = out.slice(0, lim.n);
  const limLast = cons.find((c) => c.kind === "limitToLast") as any;
  if (limLast) out = out.slice(-limLast.n);
  return out;
}

async function fetchRows(q: Query<any>): Promise<{ path: string; data: any }[]> {
  const cons = q._constraints;
  const hasOrder = cons.some((c) => c.kind === "orderBy");
  const lim = cons.find((c) => c.kind === "limit") as any;
  const onlyServerFilters = cons.every(
    (c) => c.kind !== "where" || c.op === "==" || c.op === "array-contains",
  );
  const all: { path: string; data: any }[] = [];
  let from = 0;
  for (;;) {
    let b: any = supabase.from(TABLE).select("path,data").eq("parent", q._path);
    for (const c of cons) {
      if (c.kind !== "where" || c.field === "__name__") continue;
      if (c.op === "==" && c.value !== null && typeof c.value !== "object") {
        b = b.contains("data", nestedObj(c.field, c.value));
      } else if (c.op === "array-contains" && c.value !== null && typeof c.value !== "object") {
        b = b.contains("data", nestedObj(c.field, [c.value]));
      }
    }
    if (hasOrder && onlyServerFilters && lim) {
      for (const c of cons)
        if (c.kind === "orderBy" && c.field !== "__name__")
          b = b.order(`data->${c.field.split(".").join("->")}`, {
            ascending: c.dir !== "desc",
            nullsFirst: false,
          });
      b = b.limit(lim.n);
      const { data, error } = await withNetworkTimeout<any>(b);
      if (error) throw mapError(error);
      return data as any;
    }
    b = b.order("path", { ascending: true }).range(from, from + PAGE - 1);
    const { data, error } = await withNetworkTimeout<any>(b);
    if (error) throw mapError(error);
    all.push(...(data as any));
    if (!data || data.length < PAGE) break;
    from += PAGE;
  }
  return all;
}

// Number of list reads answered from this device's saved copy instead of the cloud.
// Sync compares it before and after a cycle to know whether the cloud really answered.
let savedCopyReads = 0;
export function getSavedCopyReadCount() {
  return savedCopyReads;
}

async function runQuery<T>(q: Query<T>, serverOnly = false): Promise<{ path: string; data: any }[]> {
  try {
    if (!serverOnly && typeof navigator !== "undefined" && !navigator.onLine) {
      savedCopyReads += 1;
      return applyClientSide(await cachedCollection(q._path), q._constraints);
    }
    const rows = await fetchRows(q);
    await Promise.all(rows.map((row) => cacheDocument(row.path, row.data)));
    return applyClientSide(rows, q._constraints);
  } catch (e) {
    const error = mapError(e);
    if (!serverOnly && (error.code === "unavailable" || /timeout/i.test(error.message))) {
      savedCopyReads += 1;
      return applyClientSide(await cachedCollection(q._path), q._constraints);
    }
    throw error;
  }
}

function toQuerySnapshot<T>(
  q: Query<T>,
  rows: { path: string; data: any }[],
  changes?: DocumentChange<T>[],
) {
  return new QuerySnapshot<T>(
    q,
    rows.map((r) => new QueryDocumentSnapshot<T>(new DocumentReference<T>(r.path), r.data)),
    changes,
  );
}

// ---------------------------------------------------------------- reads
async function readRaw(path: string): Promise<any | undefined> {
  const { data, error } = await withNetworkTimeout(supabase.from(TABLE).select("data").eq("path", path).maybeSingle());
  if (error) throw mapError(error);
  const raw = data ? (data as any).data : undefined;
  await cacheDocument(path, raw);
  return raw;
}

export async function getDoc<T>(ref: DocumentReference<T>): Promise<DocumentSnapshot<T>> {
  try {
    if (typeof navigator !== "undefined" && !navigator.onLine) return getDocFromCache(ref);
    return new DocumentSnapshot<T>(ref, await readRaw(ref.path));
  } catch (e) {
    const error = mapError(e);
    if (error.code === "unavailable" || /timeout/i.test(error.message)) return getDocFromCache(ref);
    throw mapError(e);
  }
}
export const getDocFromServer = getDoc;
export async function getDocFromCache<T>(ref: DocumentReference<T>): Promise<DocumentSnapshot<T>> {
  const snapshot = new DocumentSnapshot<T>(ref, await cachedDocument(ref.path));
  snapshot.metadata = { ...META, fromCache: true };
  return snapshot;
}

export async function getDocs<T>(q: Query<T>): Promise<QuerySnapshot<T>> {
  return toQuerySnapshot(q, await runQuery(q));
}
// Never answers from the saved copy: fails when the cloud cannot be reached.
export async function getDocsFromServer<T>(q: Query<T>): Promise<QuerySnapshot<T>> {
  return toQuerySnapshot(q, await runQuery(q, true));
}
export async function getDocsFromCache<T>(q: Query<T>): Promise<QuerySnapshot<T>> {
  const snapshot = toQuerySnapshot(q, applyClientSide(await cachedCollection(q._path), q._constraints));
  snapshot.metadata = { ...META, fromCache: true };
  return snapshot;
}

export async function getCountFromServer(q: Query<any>) {
  const rows = await runQuery(q);
  return { data: () => ({ count: rows.length }) };
}

// ---------------------------------------------------------------- writes
async function writeRaw(path: string, data: any) {
  const { error } = await withNetworkTimeout(supabase
    .from(TABLE)
    .upsert({ path, data } as any, { onConflict: "path" }));
  if (error) throw mapError(error);
  await cacheDocument(path, data);
  notifyLocal(path, data);
}

export async function setDoc(
  ref: DocumentReference<any>,
  data: any,
  options?: { merge?: boolean; mergeFields?: string[] },
) {
  try {
    if (options?.merge || options?.mergeFields) {
      const existing = (await readRaw(ref.path)) ?? {};
      await writeRaw(ref.path, applyData(existing, data, true));
    } else {
      await writeRaw(ref.path, stripSentinels(data));
    }
  } catch (e) {
    throw mapError(e);
  }
}

function applyUpdate(existing: any, dataOrField: any, rest: any[]) {
  const next = deepClone(existing);
  if (typeof dataOrField === "string") {
    const pairs = [dataOrField, ...rest];
    for (let i = 0; i < pairs.length; i += 2) setPath(next, String(pairs[i]), pairs[i + 1]);
  } else {
    for (const [k, v] of Object.entries(dataOrField || {})) setPath(next, k, v);
  }
  return next;
}

export async function updateDoc(ref: DocumentReference<any>, dataOrField: any, ...rest: any[]) {
  try {
    const existing = await readRaw(ref.path);
    if (existing === undefined)
      throw new FirestoreError("not-found", `No document to update: ${ref.path}`);
    const next = applyUpdate(existing, dataOrField, rest);
    const { error } = await withNetworkTimeout(supabase
      .from(TABLE)
      .update({ data: next } as any)
      .eq("path", ref.path));
    if (error) throw mapError(error);
    await cacheDocument(ref.path, next);
    notifyLocal(ref.path, next);
  } catch (e) {
    throw mapError(e);
  }
}

export async function addDoc(col: CollectionReference<any>, data: any) {
  const ref = doc(col);
  await setDoc(ref, data);
  return ref;
}

export async function deleteDoc(ref: DocumentReference<any>) {
  const { error } = await withNetworkTimeout(supabase.from(TABLE).delete().eq("path", ref.path));
  if (error) throw mapError(error);
  await cacheDocument(ref.path, undefined);
  notifyLocal(ref.path, undefined);
}

export class WriteBatch {
  private ops: (() => Promise<void>)[] = [];
  set(ref: DocumentReference<any>, data: any, options?: any) {
    this.ops.push(() => setDoc(ref, data, options));
    return this;
  }
  update(ref: DocumentReference<any>, dataOrField: any, ...rest: any[]) {
    this.ops.push(() => updateDoc(ref, dataOrField, ...rest));
    return this;
  }
  delete(ref: DocumentReference<any>) {
    this.ops.push(() => deleteDoc(ref));
    return this;
  }
  async commit() {
    const ops = this.ops;
    this.ops = [];
    for (let i = 0; i < ops.length; i += 10)
      await Promise.all(ops.slice(i, i + 10).map((o) => o()));
  }
}
export function writeBatch(_db?: any) {
  return new WriteBatch();
}

export class Transaction {
  private ops: (() => Promise<void>)[] = [];
  async get<T>(ref: DocumentReference<T>) {
    return getDoc(ref);
  }
  set(ref: DocumentReference<any>, data: any, options?: any) {
    this.ops.push(() => setDoc(ref, data, options));
    return this;
  }
  update(ref: DocumentReference<any>, dataOrField: any, ...rest: any[]) {
    this.ops.push(() => updateDoc(ref, dataOrField, ...rest));
    return this;
  }
  delete(ref: DocumentReference<any>) {
    this.ops.push(() => deleteDoc(ref));
    return this;
  }
  async _commit() {
    for (const o of this.ops) await o();
  }
}
export async function runTransaction<R>(_db: any, fn: (t: Transaction) => Promise<R>): Promise<R> {
  const t = new Transaction();
  const result = await fn(t);
  await t._commit();
  return result;
}

// ---------------------------------------------------------------- realtime
type Listener = {
  matchPath: (path: string) => boolean;
  onChange: (path: string, data: any | undefined) => void;
};
const listeners = new Set<Listener>();

function notifyLocal(path: string, data: any | undefined) {
  for (const l of listeners) if (l.matchPath(path)) l.onChange(path, data);
}

let channelReady = false;
function ensureChannel() {
  if (channelReady || typeof window === "undefined") return;
  channelReady = true;
  supabase
    .channel(`app-docs-${Math.random().toString(36).slice(2)}`)
    .on("postgres_changes", { event: "*", schema: "public", table: TABLE }, (payload: any) => {
      const row = payload.new && payload.new.path ? payload.new : payload.old;
      if (!row?.path) return;
      notifyLocal(row.path, payload.eventType === "DELETE" ? undefined : payload.new.data);
    })
    .subscribe();
  // Session changes alter what the database lets us see; listeners refetch.
  supabase.auth.onAuthStateChange((event) => {
    if (event === "SIGNED_IN" || event === "SIGNED_OUT")
      for (const l of listeners) l.onChange("", undefined);
  });
}

type ErrCb = (e: FirestoreError) => void;
type Obs<S> = { next?: (s: S) => void; error?: ErrCb; complete?: () => void };
export function onSnapshot(
  ref: DocumentReference<any>,
  onNext: (s: DocumentSnapshot<any>) => void,
  onError?: ErrCb,
  onComplete?: () => void,
): Unsubscribe;
export function onSnapshot(
  ref: DocumentReference<any>,
  options: { includeMetadataChanges?: boolean },
  onNext: (s: DocumentSnapshot<any>) => void,
  onError?: ErrCb,
): Unsubscribe;
export function onSnapshot(
  ref: DocumentReference<any>,
  observer: Obs<DocumentSnapshot<any>>,
): Unsubscribe;
export function onSnapshot(
  q: Query<any>,
  onNext: (s: QuerySnapshot<any>) => void,
  onError?: ErrCb,
  onComplete?: () => void,
): Unsubscribe;
export function onSnapshot(
  q: Query<any>,
  options: { includeMetadataChanges?: boolean },
  onNext: (s: QuerySnapshot<any>) => void,
  onError?: ErrCb,
): Unsubscribe;
export function onSnapshot(q: Query<any>, observer: Obs<QuerySnapshot<any>>): Unsubscribe;
export function onSnapshot(target: any, ...args: any[]): Unsubscribe {
  let i = 0;
  if (
    args[0] &&
    typeof args[0] === "object" &&
    !("next" in args[0]) &&
    typeof args[0] !== "function"
  )
    i = 1;
  let onNext: (s: any) => void;
  let onError: ((e: any) => void) | undefined;
  if (args[i] && typeof args[i] === "object") {
    onNext = args[i].next?.bind(args[i]) ?? (() => {});
    onError = args[i].error?.bind(args[i]);
  } else {
    onNext = args[i];
    onError = args[i + 1];
  }
  ensureChannel();
  let active = true;
  const fail = (e: any) => {
    if (!active) return;
    if (onError) onError(mapError(e));
    else console.warn("[onSnapshot]", e);
  };

  if (target instanceof DocumentReference) {
    const path = target.path;
    let last: string | undefined = "__init__";
    const emit = (raw: any) => {
      const key = JSON.stringify(raw ?? null);
      if (key === last) return;
      last = key;
      if (active) onNext(new DocumentSnapshot(target, raw));
    };
    const refetch = () => getDoc(new DocumentReference(path)).then((snap) => emit(encode(snap.data())), fail);
    const l: Listener = {
      matchPath: (p) => p === path || p === "",
      onChange: (p, data) => (p === "" ? refetch() : emit(data)),
    };
    listeners.add(l);
    refetch();
    return () => {
      active = false;
      listeners.delete(l);
    };
  }

  const q = target as Query<any>;
  const parent = q._path;
  const hasLimit = q._constraints.some((c) => c.kind === "limit" || c.kind === "limitToLast");
  let rows = new Map<string, any>();
  let order: string[] = [];
  let timer: any = null;

  const emitRows = (nextRows: { path: string; data: any }[], initial: boolean) => {
    const nextMap = new Map(nextRows.map((r) => [r.path, r.data]));
    const nextOrder = nextRows.map((r) => r.path);
    const changes: DocumentChange<any>[] = [];
    nextOrder.forEach((p, idx) => {
      const snap = new QueryDocumentSnapshot(new DocumentReference(p), nextMap.get(p));
      if (!rows.has(p)) changes.push({ type: "added", doc: snap, oldIndex: -1, newIndex: idx });
      else if (JSON.stringify(rows.get(p)) !== JSON.stringify(nextMap.get(p)))
        changes.push({ type: "modified", doc: snap, oldIndex: order.indexOf(p), newIndex: idx });
    });
    order.forEach((p, idx) => {
      if (!nextMap.has(p))
        changes.push({
          type: "removed",
          doc: new QueryDocumentSnapshot(new DocumentReference(p), rows.get(p)),
          oldIndex: idx,
          newIndex: -1,
        });
    });
    rows = nextMap;
    order = nextOrder;
    if (!initial && changes.length === 0) return;
    if (active) onNext(toQuerySnapshot(q, nextRows, changes));
  };

  let loaded = false;
  const refetch = () =>
    runQuery(q).then((r) => {
      emitRows(r, !loaded);
      loaded = true;
    }, fail);

  const l: Listener = {
    matchPath: (p) => p === "" || p.slice(0, p.lastIndexOf("/")) === parent,
    onChange: (p, data) => {
      if (!loaded) return;
      if (p === "" || hasLimit) {
        clearTimeout(timer);
        timer = setTimeout(refetch, 250);
        return;
      }
      const all = order.map((path) => ({ path, data: rows.get(path) })).filter((r) => r.path !== p);
      if (data !== undefined) all.push({ path: p, data });
      emitRows(applyClientSide(all, q._constraints), false);
    },
  };
  listeners.add(l);
  refetch();
  return () => {
    active = false;
    clearTimeout(timer);
    listeners.delete(l);
  };
}

// ---------------------------------------------------------------- misc no-ops
export async function enableNetwork(_db?: any) {}
export async function disableNetwork(_db?: any) {}
export function setLogLevel(_l: any) {}
export async function clearIndexedDbPersistence(_db?: any) {}
export async function terminate(_db?: any) {}
export async function waitForPendingWrites(_db?: any) {}
export function persistentLocalCache(_o?: any) {
  return {};
}
export function persistentMultipleTabManager() {
  return {};
}
export function memoryLocalCache() {
  return {};
}
