import { shellCacheKey } from "./offlinePolicy";

declare const __MB_SHELL_REVISION__: string | undefined;

// The fetched start page is only kept when it belongs to the build that is running,
// so a reserve copy never points at files this device has not downloaded.
function belongsToRunningBuild(html: string) {
  const files = Array.from(document.querySelectorAll<HTMLLinkElement>('link[rel="modulepreload"][href^="/assets/"]'), (link) => link.getAttribute("href") ?? "");
  return files.length > 0 && files.every((file) => html.includes(file));
}

async function keepReserveStartPage(scope: string) {
  const revision = typeof __MB_SHELL_REVISION__ === "string" ? __MB_SHELL_REVISION__ : "";
  if (!revision) return;
  const cache = await caches.open(`workbox-runtime-${scope}`);
  // Copies saved by older versions under keys the worker never looked up.
  await Promise.all(["/", "/?shortcut=new-sale", "/?shortcut=stock"].map((stale) => cache.delete(stale)));
  const key = new URL(shellCacheKey(revision), window.location.origin).href;
  if (await cache.match(key)) return;
  const response = await fetch("/", { cache: "no-store", credentials: "same-origin" });
  if (!response.ok) return;
  if (belongsToRunningBuild(await response.clone().text())) await cache.put(key, response);
}

// Single registrar for the offline app worker. Never runs in dev, iframes or Lovable previews.
const PREVIEW_LABEL = /^(?:id-preview|preview)(?:-[a-z0-9]+)?--.+$/;

export type OfflineWorkerDecision = "register" | "leave" | "unregister";

// "leave": the app is embedded in one of its own pages (the demos on the sales page).
// That frame must neither register nor remove the worker the outer page relies on.
export function decideOfflineWorker(env: { prod: boolean; framed: boolean; framedByOwnApp: boolean; hostname: string; search: string }): OfflineWorkerDecision {
  if (!env.prod) return "unregister";
  const h = env.hostname.toLowerCase();
  const label = h.split(".")[0] || "";
  if (/\.(lovable\.app|gpt-eng\.com|gptengineer\.run)$/.test(h) && (PREVIEW_LABEL.test(label) || /^project--.+-dev$/.test(label))) return "unregister";
  if (/(^|\.)lovableproject(-dev)?\.com$/.test(h) || /(^|\.)beta\.lovable\.dev$/.test(h)) return "unregister";
  if (new URLSearchParams(env.search).get("sw") === "off") return "unregister";
  if (env.framed) return env.framedByOwnApp ? "leave" : "unregister";
  return "register";
}

function currentDecision(): OfflineWorkerDecision {
  let framed = true;
  let framedByOwnApp = false;
  try {
    framed = window.self !== window.top;
    // Reading the outer page's address throws unless it is this same site.
    framedByOwnApp = framed && window.top?.location.origin === window.location.origin;
  } catch {
    framed = true;
  }
  return decideOfflineWorker({ prod: import.meta.env.PROD, framed, framedByOwnApp, hostname: window.location.hostname, search: window.location.search });
}

export async function registerOfflineWorker() {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
  const decision = currentDecision();
  if (decision === "leave") return;
  if (decision === "unregister") {
    const regs = await navigator.serviceWorker.getRegistrations().catch(() => []);
    await Promise.all(regs.filter((r) => [r.active, r.installing, r.waiting].some((worker) => worker && new URL(worker.scriptURL).pathname === "/sw.js")).map((r) => r.unregister()));
    return;
  }
  try {
    const reg = await navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
    // Tell the update prompt as soon as a newer worker finishes installing while the app is open.
    reg.addEventListener("updatefound", () => {
      const next = reg.installing;
      next?.addEventListener("statechange", () => {
        if (next.state === "installed" && navigator.serviceWorker.controller) {
          window.dispatchEvent(new CustomEvent("sw-update-available", { detail: reg }));
        }
      });
    });
    if (navigator.storage?.persist) await navigator.storage.persist().catch(() => false);
    // Reserve copy of the start page under the same key the worker reads offline.
    await keepReserveStartPage(reg.scope).catch(() => {});
  } catch {
    /* ignore */
  }
}
