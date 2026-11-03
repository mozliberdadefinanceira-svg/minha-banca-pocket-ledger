import "./lib/indexeddb-polyfill";
import "./lib/dom-guards";
import App from "./App";
import ErrorBoundary from "./components/ErrorBoundary";
import { setupNativeApiInterceptor } from "./lib/apiConfig";
import { initNativeBridge } from "./lib/nativeBridge";

let booted = false;
function boot() {
  if (booted || typeof window === "undefined") return;
  booted = true;
  setupNativeApiInterceptor();
  initNativeBridge().catch(() => {});
  // Remove any service worker left over from the previous hosting so stale bundles are never served.
  if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
    void navigator.serviceWorker
      .getRegistrations()
      .then((regs) => regs.forEach((r) => void r.unregister()))
      .catch(() => {});
  }
}

export default function ClientApp() {
  boot();
  return (
    <div id="root">
      <ErrorBoundary>
        <App />
      </ErrorBoundary>
    </div>
  );
}
