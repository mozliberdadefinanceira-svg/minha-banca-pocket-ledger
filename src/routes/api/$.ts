import { createFileRoute } from "@tanstack/react-router";

// Serves the original Minha Banca /api/* endpoints. Each handler performs its own
// caller checks (bearer token / admin role) exactly as the original server did.
let appPromise: Promise<any> | undefined;

async function getApp() {
  if (!appPromise) {
    appPromise = (async () => {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { createLegacyApp } = await import("@/lib/legacy-api/legacy-app.server");
      return createLegacyApp(supabaseAdmin);
    })();
  }
  return appPromise;
}

async function handle({ request }: { request: Request }) {
  const url = new URL(request.url);
  let body: any = {};
  if (request.method !== "GET" && request.method !== "HEAD" && request.method !== "OPTIONS") {
    const text = await request.text();
    const type = request.headers.get("content-type") || "";
    if (text) {
      if (type.includes("application/x-www-form-urlencoded"))
        body = Object.fromEntries(new URLSearchParams(text));
      else {
        try {
          body = JSON.parse(text);
        } catch {
          body = {};
        }
      }
    }
  }
  const headers: Record<string, string> = {};
  request.headers.forEach((v, k) => (headers[k.toLowerCase()] = v));
  const app = await getApp();
  return app.handle({
    method: request.method,
    path: url.pathname,
    url: url.pathname + url.search,
    body,
    query: Object.fromEntries(url.searchParams),
    headers,
    ip: headers["cf-connecting-ip"] || headers["x-forwarded-for"]?.split(",")[0]?.trim() || "",
  });
}

export const Route = createFileRoute("/api/$")({
  server: {
    handlers: {
      GET: handle,
      POST: handle,
      PUT: handle,
      DELETE: handle,
      OPTIONS: handle,
    },
  },
});
