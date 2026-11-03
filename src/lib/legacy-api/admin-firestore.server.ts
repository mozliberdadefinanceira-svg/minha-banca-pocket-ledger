/**
 * Server-side Firestore Admin–compatible API over public.app_docs using the
 * service-role client. Only used by the ported legacy API after the caller
 * has been checked by each handler (same checks as the original server).
 */
import type { SupabaseClient } from "@supabase/supabase-js";

const TABLE = "app_docs";
const PAGE = 1000;
const TS_KEY = "__fs_ts";

function encode(v: any): any {
  if (v === undefined) return undefined;
  if (v === null) return null;
  if (v instanceof Date) return { [TS_KEY]: v.toISOString() };
  if (v && typeof v === "object" && typeof v.toDate === "function")
    return { [TS_KEY]: v.toDate().toISOString() };
  if (Array.isArray(v)) return v.map((x) => (x === undefined ? null : encode(x)));
  if (typeof v === "object") {
    if ("__sentinel" in v) return v;
    const o: any = {};
    for (const [k, x] of Object.entries(v)) {
      const e = encode(x);
      if (e !== undefined) o[k] = e;
    }
    return o;
  }
  return v;
}

function decode(v: any): any {
  if (v === null || typeof v !== "object") return v;
  if (Array.isArray(v)) return v.map(decode);
  const keys = Object.keys(v);
  if (keys.length === 1 && keys[0] === TS_KEY) {
    const d = new Date(v[TS_KEY]);
    return {
      toDate: () => d,
      toMillis: () => d.getTime(),
      seconds: Math.floor(d.getTime() / 1000),
      nanoseconds: 0,
      toJSON: () => d.toISOString(),
    };
  }
  const o: any = {};
  for (const k of keys) o[k] = decode(v[k]);
  return o;
}

function resolveSentinel(cur: any, s: any) {
  switch (s.__sentinel) {
    case "serverTimestamp":
      return { [TS_KEY]: new Date().toISOString() };
    case "increment":
      return (typeof cur === "number" ? cur : 0) + s.n;
    case "arrayUnion": {
      const a = Array.isArray(cur) ? [...cur] : [];
      for (const it of s.items)
        if (!a.some((x) => JSON.stringify(x) === JSON.stringify(it))) a.push(it);
      return a;
    }
    case "arrayRemove":
      return (Array.isArray(cur) ? cur : []).filter(
        (x) => !s.items.some((it: any) => JSON.stringify(it) === JSON.stringify(x)),
      );
    default:
      return undefined;
  }
}

function setPath(obj: any, field: string, value: any) {
  const parts = field.split(".");
  let cur = obj;
  for (let i = 0; i < parts.length - 1; i++) {
    if (!cur[parts[i]] || typeof cur[parts[i]] !== "object") cur[parts[i]] = {};
    cur = cur[parts[i]];
  }
  const last = parts[parts.length - 1];
  if (value === undefined) return;
  if (value && typeof value === "object" && "__sentinel" in value) {
    if (value.__sentinel === "delete") delete cur[last];
    else cur[last] = resolveSentinel(cur[last], value);
  } else cur[last] = encode(value);
}

function merge(base: any, data: any): any {
  const out = base && typeof base === "object" && !Array.isArray(base) ? { ...base } : {};
  for (const [k, v] of Object.entries(data || {})) {
    if (v === undefined) continue;
    if (v && typeof v === "object" && "__sentinel" in (v as any)) {
      if ((v as any).__sentinel === "delete") delete out[k];
      else out[k] = resolveSentinel(out[k], v);
    } else if (v && typeof v === "object" && !Array.isArray(v) && !(v instanceof Date))
      out[k] = merge(out[k], v);
    else out[k] = encode(v);
  }
  return out;
}

const getPath = (o: any, f: string) =>
  f.split(".").reduce((a, k) => (a == null ? undefined : a[k]), o);

function cmp(a: any, b: any) {
  const n = (x: any) =>
    x && typeof x === "object" && TS_KEY in x ? x[TS_KEY] : x instanceof Date ? x.toISOString() : x;
  const x = n(a);
  const y = n(b);
  if (x === y) return 0;
  if (x == null) return -1;
  if (y == null) return 1;
  if (typeof x === "number" && typeof y === "number") return x - y;
  return String(x) < String(y) ? -1 : 1;
}
const eq = (a: any, b: any) =>
  JSON.stringify(encode(a)) === JSON.stringify(encode(b)) || cmp(a, b) === 0;

type W = { field: string; op: string; value: any };

function matchW(data: any, w: W) {
  const v = getPath(data, w.field);
  switch (w.op) {
    case "==":
      return eq(v, w.value);
    case "!=":
      return v !== undefined && !eq(v, w.value);
    case "<":
      return v !== undefined && cmp(v, w.value) < 0;
    case "<=":
      return v !== undefined && cmp(v, w.value) <= 0;
    case ">":
      return v !== undefined && cmp(v, w.value) > 0;
    case ">=":
      return v !== undefined && cmp(v, w.value) >= 0;
    case "in":
      return Array.isArray(w.value) && w.value.some((t: any) => eq(v, t));
    case "array-contains":
      return Array.isArray(v) && v.some((x) => eq(x, w.value));
    default:
      return true;
  }
}

export function createAdminDb(sb: SupabaseClient<any>) {
  class DocSnap {
    constructor(
      public ref: DocRef,
      private raw: any,
    ) {}
    get id() {
      return this.ref.id;
    }
    get exists() {
      return this.raw !== undefined && this.raw !== null;
    }
    data() {
      return this.raw == null ? undefined : decode(JSON.parse(JSON.stringify(this.raw)));
    }
    get(f: string) {
      return decode(getPath(this.raw, f));
    }
  }

  class QuerySnap {
    constructor(public docs: DocSnap[]) {}
    get empty() {
      return this.docs.length === 0;
    }
    get size() {
      return this.docs.length;
    }
    forEach(cb: (d: DocSnap) => void) {
      this.docs.forEach(cb);
    }
  }

  async function read(path: string) {
    const { data, error } = await sb.from(TABLE).select("data").eq("path", path).maybeSingle();
    if (error) throw error;
    return data ? (data as any).data : undefined;
  }
  async function write(path: string, data: any) {
    const { error } = await sb.from(TABLE).upsert({ path, data }, { onConflict: "path" });
    if (error) throw error;
  }

  class DocRef {
    constructor(public path: string) {}
    get id() {
      return this.path.split("/").pop()!;
    }
    get parent() {
      return new ColRef(this.path.split("/").slice(0, -1).join("/"));
    }
    collection(name: string) {
      return new ColRef(`${this.path}/${name}`);
    }
    async get() {
      return new DocSnap(this, await read(this.path));
    }
    async set(data: any, opts?: { merge?: boolean }) {
      const base = opts?.merge ? ((await read(this.path)) ?? {}) : {};
      await write(this.path, merge(base, data));
    }
    async update(data: any) {
      const cur = await read(this.path);
      if (cur === undefined) throw Object.assign(new Error(`NOT_FOUND: ${this.path}`), { code: 5 });
      const next = JSON.parse(JSON.stringify(cur));
      for (const [k, v] of Object.entries(data || {})) setPath(next, k, v);
      await write(this.path, next);
    }
    async delete() {
      const { error } = await sb.from(TABLE).delete().eq("path", this.path);
      if (error) throw error;
    }
  }

  class Query {
    constructor(
      public _path: string,
      public _w: W[] = [],
      public _o: { field: string; dir: string }[] = [],
      public _l?: number,
    ) {}
    where(field: string, op: string, value: any) {
      return new Query(this._path, [...this._w, { field, op, value }], this._o, this._l);
    }
    orderBy(field: string, dir: string = "asc") {
      return new Query(this._path, this._w, [...this._o, { field, dir }], this._l);
    }
    limit(n: number) {
      return new Query(this._path, this._w, this._o, n);
    }
    async get() {
      const all: { path: string; data: any }[] = [];
      for (let from = 0; ; from += PAGE) {
        let b: any = sb.from(TABLE).select("path,data").eq("parent", this._path);
        for (const w of this._w) {
          if (w.op === "==" && w.value !== null && typeof w.value !== "object") {
            const o: any = {};
            setPath(o, w.field, w.value);
            b = b.contains("data", o);
          }
        }
        const { data, error } = await b.order("path").range(from, from + PAGE - 1);
        if (error) throw error;
        all.push(...data);
        if (data.length < PAGE) break;
      }
      let rows = all.filter((r) => this._w.every((w) => matchW(r.data, w)));
      if (this._o.length)
        rows.sort((a, b) => {
          for (const o of this._o) {
            const r = cmp(getPath(a.data, o.field), getPath(b.data, o.field));
            if (r) return o.dir === "desc" ? -r : r;
          }
          return 0;
        });
      if (this._l !== undefined) rows = rows.slice(0, this._l);
      return new QuerySnap(rows.map((r) => new DocSnap(new DocRef(r.path), r.data)));
    }
  }

  class ColRef extends Query {
    constructor(path: string) {
      super(path);
    }
    get id() {
      return this._path.split("/").pop()!;
    }
    get path() {
      return this._path;
    }
    doc(id?: string) {
      return new DocRef(
        `${this._path}/${id ?? crypto.randomUUID().replace(/-/g, "").slice(0, 20)}`,
      );
    }
    async add(data: any) {
      const ref = this.doc();
      await ref.set(data);
      return ref;
    }
  }

  class Batch {
    private ops: (() => Promise<void>)[] = [];
    set(ref: DocRef, data: any, opts?: any) {
      this.ops.push(() => ref.set(data, opts));
      return this;
    }
    update(ref: DocRef, data: any) {
      this.ops.push(() => ref.update(data));
      return this;
    }
    delete(ref: DocRef) {
      this.ops.push(() => ref.delete());
      return this;
    }
    async commit() {
      for (const o of this.ops) await o();
    }
  }

  return {
    collection: (name: string) => new ColRef(name),
    doc: (path: string) => new DocRef(path),
    batch: () => new Batch(),
    async runTransaction<R>(fn: (t: any) => Promise<R>) {
      const t = new Batch() as any;
      t.get = (ref: DocRef) => ref.get();
      const r = await fn(t);
      await t.commit();
      return r;
    },
  };
}

export type AdminDb = ReturnType<typeof createAdminDb>;

export const FieldValue = {
  serverTimestamp: () => ({ __sentinel: "serverTimestamp" }),
  delete: () => ({ __sentinel: "delete" }),
  increment: (n: number) => ({ __sentinel: "increment", n }),
  arrayUnion: (...items: any[]) => ({ __sentinel: "arrayUnion", items }),
  arrayRemove: (...items: any[]) => ({ __sentinel: "arrayRemove", items }),
};
