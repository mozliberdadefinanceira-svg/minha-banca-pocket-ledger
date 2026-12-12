export const NETWORK_TIMEOUT_MS = 8000;

export function withNetworkTimeout<T>(operation: PromiseLike<T>, ms = NETWORK_TIMEOUT_MS): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Object.assign(new Error("network timeout"), { code: "unavailable" })), ms);
    Promise.resolve(operation).then(
      (value) => { clearTimeout(timer); resolve(value); },
      (error: unknown) => { clearTimeout(timer); reject(error); },
    );
  });
}

// Includes response-body consumption; a server that sends headers then stalls
// must not leave authentication or a data read waiting indefinitely.
export async function boundedFetch(
  fetcher: typeof fetch, input: RequestInfo | URL, init?: RequestInit, ms = NETWORK_TIMEOUT_MS,
): Promise<Response> {
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    throw Object.assign(new Error("network offline"), { code: "unavailable" });
  }
  const controller = new AbortController();
  const source = init?.signal ?? (input instanceof Request ? input.signal : undefined);
  const abort = () => controller.abort(source?.reason);
  if (source?.aborted) abort();
  else source?.addEventListener("abort", abort, { once: true });
  const timer = setTimeout(() => controller.abort(new Error("network timeout")), ms);
  try {
    return await withNetworkTimeout((async () => {
      const response = await fetcher(input, { ...init, signal: controller.signal });
      if (response.status === 204 || response.status === 205 || response.status === 304) return response;
      const body = await response.arrayBuffer();
      return new Response(body, { status: response.status, statusText: response.statusText, headers: response.headers });
    })(), ms);
  } finally {
    clearTimeout(timer);
    source?.removeEventListener("abort", abort);
  }
}

let installed = false;
export function installNetworkTimeouts() {
  if (installed || typeof window === "undefined") return;
  installed = true;
  const original = window.fetch.bind(window);
  window.fetch = (input, init) => boundedFetch(original, input, init);
}