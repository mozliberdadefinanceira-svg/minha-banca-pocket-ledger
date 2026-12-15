import { existsSync, readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const root = resolve(__dirname, "../..");
// Final public folders: Lovable publishes dist/client; a plain Cloudflare build publishes .output/public.
const targets = [
  { name: "Lovable (dist/client)", dir: resolve(root, "dist/client") },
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

      it("sw.js is served without long caching", () => {
        const headers = read("_headers");
        expect(headers).toMatch(/^\/sw\.js\n\s+Cache-Control: public, max-age=0, must-revalidate/m);
        expect(headers).not.toMatch(/^\/\*\s/m);
      });
    });
  }
});
