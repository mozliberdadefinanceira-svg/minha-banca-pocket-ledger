// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - TanStack devtools (dev-only, first), tanstackStart, viteReact, tailwindcss, tsConfigPaths,
//     nitro (build-only using cloudflare as a default target), VITE_* env injection, @ path alias,
//     React/TanStack dedupe, error logger plugins, and sandbox detection (port/host/strictPort).
// You can pass additional config via defineConfig({ vite: { ... }, etc... }) if needed.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { defineConfig } from "@lovable.dev/vite-tanstack-config";
import { VitePWA } from "vite-plugin-pwa";
import { NON_PUBLIC_BUILD_FILES, createOfflineNavigationPlugins } from "./src/app/lib/offlinePolicy";
import { versionFromBuild } from "./src/app/config/version";

const shellRevision = String(Date.now());
// Embedded in the worker so the last-resort screen needs no extra request
// (Cloudflare redirects /offline.html to /offline, other hosts do not).
const offlineFallbackHtml = readFileSync(resolve(__dirname, "public/offline.html"), "utf8");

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
    // The app stores its reserve copy of the start page under the worker's own key.
    // __MB_BUILD_ID__ is this build's moment: the app derives its version from it.
    define: { __MB_SHELL_REVISION__: JSON.stringify(shellRevision), __MB_BUILD_ID__: JSON.stringify(shellRevision) },
    plugins: [
      {
        // Publishes the same build moment beside the app, so every address
        // (Lovable or the owner's Cloudflare) reports the version it really serves.
        name: "minha-banca-version-file",
        generateBundle() {
          if (this.environment.name !== "client") return;
          this.emitFile({
            type: "asset",
            fileName: "version.json",
            source: JSON.stringify({ version: versionFromBuild(shellRevision), buildId: shellRevision, buildDate: new Date(Number(shellRevision)).toISOString() }),
          });
        },
      },
      VitePWA({
        registerType: "autoUpdate",
        injectRegister: null,
        devOptions: { enabled: false },
        manifest: false,
        filename: "sw.js",
        integration: {
          // The public folder differs per build target (dist/client on Lovable,
          // .output/public on a plain Cloudflare build). Follow the real client
          // output so sw.js and its workbox file always land beside the assets
          // and the precache list is never empty.
          configureOptions: (config, options) => {
            const clientOut = resolve(config.root, config.environments?.["client"]?.build?.outDir ?? config.build.outDir);
            options.outDir = clientOut;
            options.workbox = { ...options.workbox, globDirectory: clientOut };
          },
          // autoUpdate forcibly re-enables skipWaiting AND clientsClaim after the
          // workbox options below are read, so both must be overridden here.
          // Activation waits for old clients to close (or the update prompt), and
          // an unawaited clients.claim() would discard the worker in Chromium.
          beforeBuildServiceWorker: (options) => {
            options.workbox.skipWaiting = false;
            options.workbox.clientsClaim = false;
          },
        },
        workbox: {
          navigateFallback: null,
          globPatterns: ["**/*.{js,css,woff,woff2,png,svg,ico,webp,jpg,json,webmanifest}"],
          // Cloudflare Pages writes its server bundle and control files into the
          // public folder but never serves them; one 404 aborts the whole install.
          // version.json must always come from the network, never from the precache.
          globIgnores: [...NON_PUBLIC_BUILD_FILES, "version.json"],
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
                plugins: createOfflineNavigationPlugins(shellRevision, offlineFallbackHtml),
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
