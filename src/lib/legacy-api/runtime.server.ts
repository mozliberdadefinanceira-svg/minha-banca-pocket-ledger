/**
 * Minimal Express-style runtime so the original Minha Banca API handlers run
 * unchanged inside a server route, plus worker-safe replacements for the Node
 * libraries the original server used (fs, path, web-push, Gemini SDK, Firebase Admin Auth).
 */
import { buildPushPayload } from "@block65/webcrypto-web-push";
import type { SupabaseClient } from "@supabase/supabase-js";

export interface LegacyRequest {
  method: string;
  path: string;
  url: string;
  body: any;
  query: Record<string, string>;
  headers: Record<string, string | undefined>;
  ip: string;
}

export class LegacyResponse {
  statusCode = 200;
  headers = new Headers();
  body: BodyInit | null = null;
  done = false;
  req?: LegacyRequest;
  status(code: number) {
    this.statusCode = code;
    return this;
  }
  setHeader(k: string, v: string) {
    this.headers.set(k, v);
    return this;
  }
  header(k: string, v: string) {
    return this.setHeader(k, v);
  }
  type(t: string) {
    this.headers.set(
      "content-type",
      t.includes("/") ? t : t === "text/plain" ? "text/plain" : `text/${t}`,
    );
    return this;
  }
  json(data: unknown) {
    this.headers.set("content-type", "application/json");
    this.body = JSON.stringify(data);
    this.done = true;
    return this;
  }
  send(data: unknown) {
    if (typeof data === "object" && data !== null) return this.json(data);
    this.body = String(data ?? "");
    this.done = true;
    return this;
  }
  end() {
    this.done = true;
    return this;
  }
  sendStatus(code: number) {
    return this.status(code).end();
  }
  toResponse() {
    return new Response(this.body, { status: this.statusCode, headers: this.headers });
  }
}

type Handler = (req: LegacyRequest, res: LegacyResponse, next: () => void) => unknown;

export class MiniApp {
  routes: { method: string; paths: string[]; handler: Handler }[] = [];
  middleware: Handler[] = [];
  private add(method: string, p: string | string[], ...handlers: Handler[]) {
    const paths = Array.isArray(p) ? p : [p];
    const handler = handlers[handlers.length - 1];
    this.routes.push({ method, paths, handler });
  }
  get(p: string | string[], ...h: Handler[]) {
    this.add("GET", p, ...h);
  }
  post(p: string | string[], ...h: Handler[]) {
    this.add("POST", p, ...h);
  }
  put(p: string | string[], ...h: Handler[]) {
    this.add("PUT", p, ...h);
  }
  delete(p: string | string[], ...h: Handler[]) {
    this.add("DELETE", p, ...h);
  }
  all(p: string | string[], ...h: Handler[]) {
    this.add("ALL", p, ...h);
  }
  use(...args: any[]) {
    const fn = args.find((a) => typeof a === "function");
    if (typeof args[0] === "function" && fn) this.middleware.push(fn);
  }
  async handle(req: LegacyRequest): Promise<Response> {
    const res = new LegacyResponse();
    res.req = req;
    for (const mw of this.middleware) {
      let nextCalled = false;
      await mw(req, res, () => {
        nextCalled = true;
      });
      if (res.done || !nextCalled) return res.toResponse();
    }
    const route = this.routes.find(
      (r) => (r.method === "ALL" || r.method === req.method) && r.paths.includes(req.path),
    );
    if (!route) return Response.json({ error: "Endpoint não encontrado" }, { status: 404 });
    await route.handler(req, res, () => {});
    if (!res.done) res.end();
    return res.toResponse();
  }
}

// ----- express namespace (types only + no-op middleware factories)
export const express = Object.assign(() => new MiniApp(), {
  json: (_o?: any) => (_q: any, _s: any, n: () => void) => n(),
  urlencoded: (_o?: any) => (_q: any, _s: any, n: () => void) => n(),
  static: (_p: string, _o?: any) => (_q: any, _s: any, n: () => void) => n(),
});
// eslint-disable-next-line @typescript-eslint/no-namespace
export declare namespace express {
  type Request = LegacyRequest;
  type Response = LegacyResponse;
}

// ----- fs / path stubs: the worker has no local disk; the original code guards every read with existsSync
export const fs = {
  existsSync: (_p: string) => false,
  readFileSync: (_p: string, _e?: string): string => {
    throw new Error("No local filesystem");
  },
  writeFileSync: (_p: string, _d: string, _e?: string) => {},
  mkdirSync: (_p: string, _o?: any) => {},
};
export const path = {
  join: (...p: string[]) => p.join("/"),
  dirname: (p: string) => p.split("/").slice(0, -1).join("/"),
};

// ----- Auth: verify Lovable Cloud bearer tokens; uid is the legacy Firebase UID when mapped
export function makeAuth(sb: SupabaseClient<any>) {
  return () => ({
    async verifyIdToken(token: string) {
      const { data, error } = await sb.auth.getUser(token);
      if (error || !data.user) throw new Error("invalid token");
      const u = data.user;
      const [{ data: map, error: mapError }, { data: role, error: roleError }] = await Promise.all([
        sb.from("legacy_uid_map").select("legacy_uid").eq("auth_id", u.id).maybeSingle(),
        sb.from("user_roles").select("role").eq("user_id", u.id).eq("role", "admin").maybeSingle(),
      ]);
      if (mapError || roleError) throw new Error("identity lookup unavailable");
      return {
        uid: (map as any)?.legacy_uid ?? u.id,
        email: u.email,
        admin: !!role,
        phone_number: u.phone,
      };
    },
  });
}

// ----- Web push (worker-compatible). Keys come from VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY secrets.
export const webpush = {
  generateVAPIDKeys: () => ({
    publicKey: process.env.VAPID_PUBLIC_KEY ?? "",
    privateKey: process.env.VAPID_PRIVATE_KEY ?? "",
  }),
  setVapidDetails: (_s: string, _pub: string, _priv: string) => {},
  async sendNotification(subscription: any, payload: string) {
    const publicKey = process.env.VAPID_PUBLIC_KEY;
    const privateKey = process.env.VAPID_PRIVATE_KEY;
    if (!publicKey || !privateKey)
      throw Object.assign(new Error("Push keys not configured"), { statusCode: 0 });
    const req = await buildPushPayload(
      { data: payload, options: { ttl: 60 * 60 * 24 } },
      subscription,
      { subject: "mailto:suporte@minhabanca.co.mz", publicKey, privateKey },
    );
    const r = await fetch(subscription.endpoint, req as any);
    if (!r.ok) throw Object.assign(new Error(`push failed ${r.status}`), { statusCode: r.status });
  },
};

// ----- Gemini SDK replacement backed by the Lovable AI gateway
export const Type = {
  OBJECT: "object",
  BOOLEAN: "boolean",
  NUMBER: "number",
  STRING: "string",
  ARRAY: "array",
  INTEGER: "integer",
} as const;

export class GoogleGenAI {
  constructor(_o?: any) {}
  models = {
    async generateContent(req: { model?: string; contents: any; config?: any }) {
      const key = process.env.LOVABLE_API_KEY;
      if (!key) throw new Error("AI not configured");
      const parts: any[] = Array.isArray(req.contents?.parts)
        ? req.contents.parts
        : [{ text: String(req.contents) }];
      const content = parts.map((p) =>
        p.inlineData
          ? {
              type: "image_url",
              image_url: { url: `data:${p.inlineData.mimeType};base64,${p.inlineData.data}` },
            }
          : { type: "text", text: p.text ?? "" },
      );
      const body: any = {
        model: "google/gemini-3-flash-preview",
        messages: [{ role: "user", content }],
      };
      if (req.config?.responseSchema) {
        body.response_format = {
          type: "json_schema",
          json_schema: { name: "result", schema: req.config.responseSchema },
        };
      } else if (req.config?.responseMimeType === "application/json") {
        body.response_format = { type: "json_object" };
      }
      const r = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
        method: "POST",
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!r.ok) throw new Error(`AI gateway ${r.status}: ${(await r.text()).slice(0, 300)}`);
      const j: any = await r.json();
      const text: string = j.choices?.[0]?.message?.content ?? "";
      return { text };
    },
  };
}
