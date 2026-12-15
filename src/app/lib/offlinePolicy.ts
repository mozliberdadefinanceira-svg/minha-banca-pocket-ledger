// Build-time factory: Workbox serializes these callbacks into the generated SW.
// Embed the revision as a literal, since callbacks cannot capture build globals.
export function createOfflineNavigationPlugins(revision: string, fallbackHtml = "<!doctype html><title>Minha Banca</title><p>Sem ligação.</p><a href=\"/\">Tentar abrir novamente</a>") {
  const key = `/?mb-shell=${encodeURIComponent(revision)}`;
  const precache = `/?__WB_REVISION__=${encodeURIComponent(revision)}`;
  return [
    {
      cacheKeyWillBeUsed: new Function("context", `return new URL(${JSON.stringify(key)}, context.request.url).href;`) as (context: { request: Request }) => Promise<string>,
      cachedResponseWillBeUsed: new Function("context", `return context.cachedResponse || caches.match(new URL(${JSON.stringify(precache)}, context.request.url).href);`) as (context: { request: Request; cachedResponse?: Response }) => Promise<Response | undefined>,
      handlerDidError: new Function("context", `return caches.match(new URL(${JSON.stringify(precache)}, context.request.url).href).then(response => response || new Response(${JSON.stringify(fallbackHtml)}, { status: 200, headers: { "content-type": "text/html; charset=utf-8" } }));`) as (context: { request: Request }) => Promise<Response | undefined>,
    },
  ];
}

export function isOfflineNavigation(request: { mode: string }, url: URL) {
  return request.mode === "navigate" && !url.pathname.startsWith("/~oauth") && !url.pathname.startsWith("/api/");
}