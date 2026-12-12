import "./lib/indexeddb-polyfill";
import "./lib/dom-guards";
import App from "./App";
import ErrorBoundary from "./components/ErrorBoundary";
import { setupNativeApiInterceptor } from "./lib/apiConfig";
import { registerOfflineWorker } from "./lib/registerOfflineWorker";
import { initNativeBridge } from "./lib/nativeBridge";
import { installNetworkTimeouts } from "./lib/networkTimeout";

let booted = false;
function boot() {
  if (booted || typeof window === "undefined") return;
  booted = true;
  setupNativeApiInterceptor();
  installNetworkTimeouts();
  initNativeBridge().catch(() => {});
  void registerOfflineWorker();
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
