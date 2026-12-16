import { APP_BUILD_ID } from "../config/version";

export type UpdateCheck =
  | { status: "ready"; registration: ServiceWorkerRegistration | null }
  | { status: "current" }
  | { status: "offline" }
  | { status: "unknown" };

interface PublishedVersion {
  buildId: string;
}

/** Pure decision, so the rule can be tested without a browser. */
export function decideUpdate(input: { online: boolean; waiting: boolean; runningBuildId: string; published: PublishedVersion | null }): UpdateCheck["status"] {
  if (input.waiting) return "ready";
  if (!input.online) return "offline";
  if (!input.published) return "unknown";
  return Number(input.published.buildId) > Number(input.runningBuildId) ? "ready" : "current";
}

async function readPublishedVersion(): Promise<PublishedVersion | null> {
  try {
    const response = await fetch(`/version.json?t=${Date.now()}`, { cache: "no-store", signal: AbortSignal.timeout(10000) });
    if (!response.ok) return null;
    const data: unknown = await response.json();
    const buildId = typeof data === "object" && data !== null ? (data as Record<string, unknown>)["buildId"] : undefined;
    return typeof buildId === "string" && Number(buildId) > 0 ? { buildId } : null;
  } catch {
    return null;
  }
}

// A found update downloads in the background; wait for it so the answer is final.
function installFinished(registration: ServiceWorkerRegistration, timeoutMs = 45000) {
  const worker = registration.installing;
  if (!worker) return Promise.resolve();
  return new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, timeoutMs);
    worker.addEventListener("statechange", () => {
      if (worker.state === "installed" || worker.state === "redundant" || worker.state === "activated") {
        clearTimeout(timer);
        resolve();
      }
    });
  });
}

/** Asks this address whether a newer version exists, has arrived or is waiting. */
export async function checkForAppUpdate(): Promise<UpdateCheck> {
  const online = typeof navigator === "undefined" || navigator.onLine;
  let registration: ServiceWorkerRegistration | null = null;
  if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
    registration = (await navigator.serviceWorker.getRegistration().catch(() => undefined)) ?? null;
    if (registration && online) {
      await registration.update().catch(() => {});
      await installFinished(registration);
    }
  }
  // The dev server has no published version file; the running code is the latest.
  const published = online ? (import.meta.env.DEV ? { buildId: APP_BUILD_ID } : await readPublishedVersion()) : null;
  const status = decideUpdate({ online, waiting: Boolean(registration?.waiting), runningBuildId: APP_BUILD_ID, published });
  return status === "ready" ? { status, registration } : { status };
}

/** Switches to the waiting version (or simply reloads when the new one is only published). */
export function applyAppUpdate(registration: ServiceWorkerRegistration | null) {
  let reloaded = false;
  const reload = () => {
    if (reloaded) return;
    reloaded = true;
    window.location.reload();
  };
  if (registration?.waiting) {
    navigator.serviceWorker.addEventListener("controllerchange", reload);
    registration.waiting.postMessage({ type: "SKIP_WAITING" });
    setTimeout(reload, 1500);
  } else {
    reload();
  }
}
