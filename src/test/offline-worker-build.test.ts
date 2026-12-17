import { existsSync, readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { NON_PUBLIC_BUILD_FILES, createOfflineNavigationPlugins, shellCacheKey } from "../app/lib/offlinePolicy";
import { versionFromBuild } from "../app/config/version";
import { decideOfflineWorker } from "../app/lib/registerOfflineWorker";

const root = resolve(__dirname, "../..");
// Final public folders: Lovable publishes dist/client; Cloudflare Pages (the owner's
// domain) publishes dist itself, with its server bundle in dist/_worker.js; other hosts use .output/public.
const targets = [
  { name: "Lovable (dist/client)", dir: resolve(root, "dist/client") },
  { name: "Cloudflare Pages (dist)", dir: resolve(root, "dist") },
  { name: "Cloudflare (.output/public)", dir: resolve(root, ".output/public") },
].map((target) => ({ ...target, built: existsSync(resolve(target.dir, "assets")) }));

// Removes the only allowed skipWaiting(): the one answered to the update prompt's message.
function withoutUpdateMessageListener(source: string) {
  return source.replace(/self\.addEventListener\(\s*["']message["'][\s\S]*?self\.skipWaiting\(\)\s*\}?\s*\)/, "");
}

describe("offline worker", () => {
  it("the build config overrides both flags that autoUpdate re-enables", () => {
    const config = readFileSync(resolve(root, "vite.config.ts"), "utf8");
    const hook = config.slice(config.indexOf("beforeBuildServiceWorker"));
    expect(hook).toMatch(/options\.workbox\.clientsClaim\s*=\s*false/);
    expect(hook).toMatch(/options\.workbox\.skipWaiting\s*=\s*false/);
  });

  it("the build config keeps host-only files out of the precache", () => {
    expect(readFileSync(resolve(root, "vite.config.ts"), "utf8")).toMatch(/globIgnores:\s*\[\.\.\.NON_PUBLIC_BUILD_FILES, "version\.json"\]/);
    expect(NON_PUBLIC_BUILD_FILES).toEqual(expect.arrayContaining(["_worker.js/**", "_routes.json", "_headers", "_redirects"]));
  });

  it("the app saves its reserve start page under the key the worker reads", () => {
    const registrar = readFileSync(resolve(root, "src/app/lib/registerOfflineWorker.ts"), "utf8");
    expect(registrar).toContain("shellCacheKey(revision)");
    expect(registrar).not.toMatch(/cache\.add\(/);
    const [plugin] = createOfflineNavigationPlugins("123");
    const keyFor = (url: string) => plugin?.cacheKeyWillBeUsed({ request: { url } } as { request: Request });
    expect(keyFor("https://x.test/")).toBe(`https://x.test${shellCacheKey("123")}`);
    expect(keyFor("https://x.test/?shortcut=stock")).toBe(`https://x.test${shellCacheKey("123")}`);
    // Another page (the demo, also embedded in the sales page) never replaces the start page's copy.
    expect(keyFor("https://x.test/demo?country=MZ&embed=1")).toBe("https://x.test/demo?mb-shell=123");
    expect(shellCacheKey("123")).toBe("/?mb-shell=123");
  });

  it("no page asks another site for fonts", () => {
    expect(readFileSync(resolve(root, "src/routes/__root.tsx"), "utf8")).not.toMatch(/fonts\.(googleapis|gstatic)\.com/);
  });

  it("the build config follows the real client output folder instead of a fixed one", () => {
    const config = readFileSync(resolve(root, "vite.config.ts"), "utf8");
    expect(config).toMatch(/configureOptions/);
    expect(config).not.toMatch(/outDir:\s*["']dist\/client["']/);
    expect(config).not.toMatch(/globDirectory:\s*["']/);
  });

  it("the message-listener stripper leaves other skipWaiting calls detectable", () => {
    const sample = 'self.skipWaiting(),self.addEventListener("message",e=>{e.data&&"SKIP_WAITING"===e.data.type&&self.skipWaiting()}),x()';
    expect(withoutUpdateMessageListener(sample)).toContain("skipWaiting()");
    expect(withoutUpdateMessageListener(sample.slice(19))).not.toContain("skipWaiting()");
  });

  // Run after a build; each final public folder is checked when that target was built.
  for (const target of targets) {
    describe.skipIf(!target.built)(`${target.name} build output`, () => {
      const read = (file: string) => readFileSync(resolve(target.dir, file), "utf8");

      it("ships sw.js, its workbox file and offline.html beside the assets", () => {
        expect(existsSync(resolve(target.dir, "sw.js"))).toBe(true);
        expect(existsSync(resolve(target.dir, "offline.html"))).toBe(true);
        const workbox = /define\(\["\.\/(workbox-[\w-]+)"\]/.exec(read("sw.js"))?.[1];
        expect(workbox).toBeTruthy();
        expect(existsSync(resolve(target.dir, `${workbox}.js`))).toBe(true);
        // Nothing may land in a nested folder the host would serve as /client/sw.js.
        expect(existsSync(resolve(target.dir, "client/sw.js"))).toBe(false);
      });

      it("sw.js never claims clients nor skips waiting on its own", () => {
        const source = read("sw.js");
        expect(source).not.toMatch(/clientsClaim\s*\(/);
        expect(source).not.toMatch(/clients\.claim\s*\(/);
        expect(withoutUpdateMessageListener(source)).not.toMatch(/skipWaiting\s*\(/);
        expect(source).toContain("SKIP_WAITING");
      });

      it("sw.js precaches the start page and the app files of this folder", () => {
        const source = read("sw.js");
        expect(source).toMatch(/url:"\/",revision:/);
        const urls = [...source.matchAll(/url:"([^"]+)"/g)].map((match) => match[1] ?? "");
        const scripts = readdirSync(resolve(target.dir, "assets")).filter((file) => file.endsWith(".js"));
        expect(scripts.length).toBeGreaterThan(0);
        for (const script of scripts) expect(urls).toContain(`assets/${script}`);
        expect(urls.some((url) => url.startsWith("client/"))).toBe(false);
        // The fallback screen is embedded, so no redirect-prone .html request is needed.
        expect(urls.some((url) => url.endsWith(".html"))).toBe(false);
        expect(source).not.toContain("caches.match(\"/offline.html\"");
        expect(source).toContain("Tentar abrir novamente");
      });

      it("sw.js precaches only files the host serves publicly", () => {
        const urls = [...read("sw.js").matchAll(/url:"([^"]+)"/g)].map((match) => match[1] ?? "").filter((url) => url !== "/");
        expect(urls.length).toBeGreaterThan(0);
        for (const url of urls) {
          // Server bundle (_worker.js), control files (_routes.json, _headers, _redirects) and build metadata 404 on the host.
          expect(url).not.toMatch(/(^|\/)_|(^|\/)(nitro|wrangler)\.json$|\.map$|^downloads\//);
          expect(existsSync(resolve(target.dir, url)), url).toBe(true);
        }
      });

      it("the fonts ship with the app instead of coming from another site", () => {
        const fonts = readdirSync(resolve(target.dir, "assets")).filter((file) => file.endsWith(".woff2"));
        expect(fonts.some((file) => file.startsWith("plus-jakarta-sans-latin-wght"))).toBe(true);
        const urls = [...read("sw.js").matchAll(/url:"([^"]+)"/g)].map((match) => match[1] ?? "");
        for (const font of fonts) expect(urls).toContain(`assets/${font}`);
      });

      it("publishes this build's own version, always read from the network", () => {
        const published = JSON.parse(read("version.json")) as { version: string; buildId: string; buildDate: string };
        expect(Number(published.buildId)).toBeGreaterThan(Date.UTC(2026, 0, 1));
        expect(published.version).toBe(versionFromBuild(published.buildId));
        expect(published.buildDate).toBe(new Date(Number(published.buildId)).toISOString());
        // The app shows the same build it was published with.
        const scripts = readdirSync(resolve(target.dir, "assets")).filter((file) => file.endsWith(".js"));
        expect(scripts.some((file) => read(`assets/${file}`).includes(`"${published.buildId}"`))).toBe(true);
        const urls = [...read("sw.js").matchAll(/url:"([^"]+)"/g)].map((match) => match[1] ?? "");
        expect(urls).not.toContain("version.json");
        expect(read("_headers")).toMatch(/^\/version\.json\n\s+Cache-Control: no-cache, no-store, must-revalidate/m);
      });

      it("sw.js is served without long caching", () => {
        const headers = read("_headers");
        expect(headers).toMatch(/^\/sw\.js\n\s+Cache-Control: no-cache, no-store, must-revalidate/m);
        expect(headers).not.toMatch(/^\/\*\s/m);
      });
    });
  }
});

describe("offline worker registration", () => {
  const live = { prod: true, framed: false, framedByOwnApp: false, hostname: "minhabanca.ducma.online", search: "" };

  it("registers on the owner's domain and on the published Lovable address", () => {
    expect(decideOfflineWorker(live)).toBe("register");
    expect(decideOfflineWorker({ ...live, hostname: "minha-banca-app.lovable.app" })).toBe("register");
    expect(decideOfflineWorker({ ...live, search: "?shortcut=stock" })).toBe("register");
  });

  it("the demos embedded in the sales page never remove the worker of the page around them", () => {
    expect(decideOfflineWorker({ ...live, framed: true, framedByOwnApp: true })).toBe("leave");
  });

  it("previews, other sites' frames, development and ?sw=off remove it", () => {
    expect(decideOfflineWorker({ ...live, framed: true })).toBe("unregister");
    expect(decideOfflineWorker({ ...live, hostname: "id-preview--abc.lovable.app" })).toBe("unregister");
    expect(decideOfflineWorker({ ...live, hostname: "id-preview--abc.lovable.app", framed: true, framedByOwnApp: true })).toBe("unregister");
    expect(decideOfflineWorker({ ...live, prod: false })).toBe("unregister");
    expect(decideOfflineWorker({ ...live, search: "?sw=off" })).toBe("unregister");
  });
});
