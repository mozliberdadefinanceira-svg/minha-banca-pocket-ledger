// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - TanStack devtools (dev-only, first), tanstackStart, viteReact, tailwindcss, tsConfigPaths,
//     nitro (build-only using cloudflare as a default target), VITE_* env injection, @ path alias,
//     React/TanStack dedupe, error logger plugins, and sandbox detection (port/host/strictPort).
// You can pass additional config via defineConfig({ vite: { ... }, etc... }) if needed.
import { defineConfig } from "@lovable.dev/vite-tanstack-config";
import { VitePWA } from "vite-plugin-pwa";
import { createOfflineNavigationPlugins } from "./src/app/lib/offlinePolicy";

const shellRevision = String(Date.now());

export default defineConfig({
  tanstackStart: {
    // Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
    // nitro/vite builds from this
    server: { entry: "server" },
  },
  react: {
    jsxRuntime: "automatic",
    jsxDev: false,
  },
  vite: {
    plugins: [
      VitePWA({
        registerType: "autoUpdate",
        injectRegister: null,
        devOptions: { enabled: false },
        manifest: false,
        outDir: "dist/client",
        filename: "sw.js",
        integration: {
          // autoUpdate otherwise forcibly enables skipWaiting. Keep automatic
          // installation, but activation must wait for all old clients to close.
          beforeBuildServiceWorker: (options) => { options.workbox.skipWaiting = false; },
        },
        workbox: {
          navigateFallback: null,
          globDirectory: "dist/client",
          globPatterns: ["**/*.{js,css,html,woff,woff2,png,svg,ico,webp,jpg,json,webmanifest}"],
          additionalManifestEntries: [{ url: "/", revision: shellRevision }],
          maximumFileSizeToCacheInBytes: 15 * 1024 * 1024,
          cleanupOutdatedCaches: true,
          // Workbox 7.4 calls clients.claim() without waitUntil during activation.
          // Chromium rejects that call while the worker is still "activating",
          // which discards the worker and makes every offline open fail.
          // UpdatePrompt reloads after SKIP_WAITING, so claiming is unnecessary.
          clientsClaim: false,
          // Install shell and all chunks atomically; do not replace the worker
          // underneath an open sale. Activate after the old app closes.
          skipWaiting: false,
          runtimeCaching: [
            {
              urlPattern: ({ request, url }) =>
                request.mode === "navigate" && !url.pathname.startsWith("/~oauth") && !url.pathname.startsWith("/api/"),
              handler: "NetworkFirst",
              options: {
                networkTimeoutSeconds: 4,
                plugins: createOfflineNavigationPlugins(shellRevision),
              },
            },
            {
              urlPattern: ({ url, sameOrigin }) => sameOrigin && /\/assets\/.*-[\w-]+\.(?:js|css|woff2?)$/.test(url.pathname),
              handler: "CacheFirst",
              options: { cacheName: "minha-banca-hashed-assets" },
            },
          ],
        },
      }),
    ],
    esbuild: {
      jsxDev: false,
    },
  },
});
