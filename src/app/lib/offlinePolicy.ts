// Build-time factory: Workbox serializes these callbacks into the generated SW.
// Embed the revision as a literal, since callbacks cannot capture build globals.
// Files a host keeps in the public folder but does not serve (Cloudflare Pages
// server bundle and control files). Precaching any of them makes install fail.
export const NON_PUBLIC_BUILD_FILES = ["_worker.js", "_worker.js/**", "_routes.json", "_headers", "_redirects", "nitro.json", "**/wrangler.json", "**/*.map", "downloads/**"] as const;

// One key for the start page of a build: the worker reads it and both the
// worker and the registrar write it, so the reserve copy is always found.
export function shellCacheKey(revision: string) {
  return `/?mb-shell=${encodeURIComponent(revision)}`;
}

export function createOfflineNavigationPlugins(revision: string, fallbackHtml = "<!doctype html><title>Minha Banca</title><p>Sem ligação.</p><a href=\"/\">Tentar abrir novamente</a>") {
  const key = shellCacheKey(revision);
  const precache = `/?__WB_REVISION__=${encodeURIComponent(revision)}`;
  return [
    {
      // One saved copy per page address (query dropped): "/" keeps the start page's key, so
      // visiting /demo (also embedded in the sales page) can never overwrite the start page.
      cacheKeyWillBeUsed: new Function("context", `var u = new URL(context.request.url); return new URL(u.pathname + ${JSON.stringify(key.slice(1))}, u).href;`) as (context: { request: Request }) => Promise<string>,
      cachedResponseWillBeUsed: new Function("context", `return context.cachedResponse || caches.match(new URL(${JSON.stringify(precache)}, context.request.url).href);`) as (context: { request: Request; cachedResponse?: Response }) => Promise<Response | undefined>,
      handlerDidError: new Function("context", `return caches.match(new URL(${JSON.stringify(precache)}, context.request.url).href).then(response => response || new Response(${JSON.stringify(fallbackHtml)}, { status: 200, headers: { "content-type": "text/html; charset=utf-8" } }));`) as (context: { request: Request }) => Promise<Response | undefined>,
    },
  ];
}

export function isOfflineNavigation(request: { mode: string }, url: URL) {
  return request.mode === "navigate" && !url.pathname.startsWith("/~oauth") && !url.pathname.startsWith("/api/");
}