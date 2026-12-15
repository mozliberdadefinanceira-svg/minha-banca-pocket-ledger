// Single registrar for the offline app worker. Never runs in dev, iframes or Lovable previews.
const PREVIEW_LABEL = /^(?:id-preview|preview)(?:-[a-z0-9]+)?--.+$/;

function refused(): boolean {
  if (!import.meta.env.PROD) return true;
  try {
    if (window.self !== window.top) return true;
  } catch {
    return true;
  }
  const h = window.location.hostname.toLowerCase();
  const label = h.split(".")[0] || "";
  if (/\.(lovable\.app|gpt-eng\.com|gptengineer\.run)$/.test(h) && (PREVIEW_LABEL.test(label) || /^project--.+-dev$/.test(label))) return true;
  if (/(^|\.)lovableproject(-dev)?\.com$/.test(h) || /(^|\.)beta\.lovable\.dev$/.test(h)) return true;
  if (new URLSearchParams(window.location.search).get("sw") === "off") return true;
  return false;
}

export async function registerOfflineWorker() {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
  if (refused()) {
    const regs = await navigator.serviceWorker.getRegistrations().catch(() => []);
    await Promise.all(regs.filter((r) => [r.active, r.installing, r.waiting].some((worker) => worker && new URL(worker.scriptURL).pathname === "/sw.js")).map((r) => r.unregister()));
    return;
  }
  try {
    const reg = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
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
    // Make sure the page opened now is cached so the app opens from zero with no internet.
    const cache = await caches.open(`workbox-runtime-${reg.scope}`);
    for (const path of [location.pathname, "/", "/?shortcut=new-sale", "/?shortcut=stock"]) {
      if (!(await cache.match(path))) await cache.add(path).catch(() => {});
    }
  } catch {
    /* ignore */
  }
}
