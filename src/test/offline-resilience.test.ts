import "fake-indexeddb/auto";
import { webcrypto } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createLocalPinVerifier, protectLocalUser, verifyLocalPin } from "../app/lib/localPin";
import { safeLocalStorage } from "../app/lib/safeStorage";
import { boundedFetch, withNetworkTimeout } from "../app/lib/networkTimeout";
import { db, cleanupExcessStorage, isolateLocalDataForPhone } from "../app/db/db";
import { createOfflineNavigationPlugins, isOfflineNavigation } from "../app/lib/offlinePolicy";

const user = { fullName: "Teste Offline", shopName: "Banca Teste", phone: "+258841111111", pin: "0123", firebaseUid: "offline-owner", createdAt: new Date(), onboardingAnswers: {} };
beforeEach(async () => {
  Object.defineProperty(globalThis, "crypto", { value: webcrypto, configurable: true });
  localStorage.clear();
  for (const table of db.tables) await table.clear();
});

describe("durable offline credentials", () => {
  it("migrates numeric legacy PINs using a unique salt and rejects wrong PINs", async () => {
    const first = await protectLocalUser({ ...user, pin: 123, pinCode: "0123", profile: { pin: "0123" } });
    const second = await createLocalPinVerifier("0123");
    expect(first).not.toHaveProperty("pin");
    expect(first).not.toHaveProperty("pinCode");
    expect(first.profile).not.toHaveProperty("pin");
    expect((first as any).localPinVerifier.salt).not.toBe(second.salt);
    expect(await verifyLocalPin("0123", first)).toBe(true);
    expect(await verifyLocalPin("0124", first)).toBe(false);
  });
  it("rejects missing credentials and never downgrades a verifier to plaintext", async () => {
    expect(await verifyLocalPin("0123", { phone: user.phone })).toBe(false);
    expect(await verifyLocalPin("0123", { pin: "0123", localPinVerifier: { version: 99 } })).toBe(false);
  });
  it("sanitizes every Dexie write and preserves the verifier on a cloud profile update", async () => {
    const id = await db.users.add(user);
    const first = await db.users.get(id);
    expect(first).not.toHaveProperty("pin");
    expect(await verifyLocalPin("0123", first)).toBe(true);
    await db.users.update(id, { fullName: "Novo nome", pin: "9999", pinCode: "9999" });
    const updated = await db.users.get(id);
    expect(updated).not.toHaveProperty("pin");
    expect(updated).not.toHaveProperty("pinCode");
    expect(await verifyLocalPin("0123", updated)).toBe(true);
  });
  it("never serializes plaintext PIN aliases in saved sessions", () => {
    safeLocalStorage.setItem("minha_banca_user", JSON.stringify({ ...user, password: "0123", profile: { pin: "0123" } }));
    const saved = JSON.parse(localStorage.getItem("minha_banca_user") || "null");
    expect(saved).not.toHaveProperty("pin");
    expect(saved).not.toHaveProperty("password");
    expect(saved.profile).not.toHaveProperty("pin");
  });
});

describe("pending data isolation", () => {
  it("preserves an unsynced sale and account when switching phone", async () => {
    await db.users.add(user);
    safeLocalStorage.setItem("minha_banca_user", JSON.stringify(user));
    const saleId = await db.sales.add({ totalValue: 160, amountReceived: 160, totalProfit: 60, timestamp: new Date(), status: "fully_paid", items: [], syncStatus: "pending", bancaId: "banca_offline-owner" } as any);
    await expect(isolateLocalDataForPhone("+258842222222")).rejects.toThrow("dados ainda não sincronizados");
    expect((await db.sales.get(saleId))?.totalValue).toBe(160);
    expect((await db.users.toArray())[0]?.phone).toBe(user.phone);
    expect(JSON.parse(safeLocalStorage.getItem("minha_banca_user") || "null").phone).toBe(user.phone);
  });
  it("never expires old pending outbox operations during storage cleanup", async () => {
    const id = await db.outbox.add({ collection: "sales", docId: "sale-160", operation: "create", operationId: "offline-sale", state: "RETRYABLE_ERROR", attempts: 10, timestamp: Date.now() - 30 * 86400000, payload: { totalValue: 160 } } as any);
    await cleanupExcessStorage();
    expect((await db.outbox.get(id))?.payload.totalValue).toBe(160);
  });
});

describe("bounded network", () => {
  it("terminates a hanging provider call", async () => {
    await expect(withNetworkTimeout(new Promise(() => {}), 15)).rejects.toThrow("timeout");
  });
  it("terminates a response body that stalls after headers", async () => {
    const fetcher = vi.fn(async () => new Response(new ReadableStream({ start() {} }))) as typeof fetch;
    await expect(boundedFetch(fetcher, "https://example.test/data", undefined, 15)).rejects.toThrow("timeout");
  });
});

describe("offline app shell versions", () => {
  it("maps all app addresses and shortcuts to the same versioned shell", async () => {
    const plugin = createOfflineNavigationPlugins("release-2")[0];
    if (!plugin) throw new Error("Missing plugin");
    const root = await plugin.cacheKeyWillBeUsed({ request: new Request("https://app.test/") });
    const sale = await plugin.cacheKeyWillBeUsed({ request: new Request("https://app.test/?shortcut=new-sale") });
    const stock = await plugin.cacheKeyWillBeUsed({ request: new Request("https://app.test/?shortcut=stock") });
    const demo = await plugin.cacheKeyWillBeUsed({ request: new Request("https://app.test/demo") });
    expect(root).toBe("https://app.test/?mb-shell=release-2");
    expect(sale).toBe(root); expect(stock).toBe(root); expect(demo).toBe(root);
    const old = createOfflineNavigationPlugins("release-1")[0];
    if (!old) throw new Error("Missing old plugin");
    expect(await old.cacheKeyWillBeUsed({ request: new Request("https://app.test/") })).not.toBe(root);
  });
  it("never caches API or OAuth navigations", () => {
    expect(isOfflineNavigation({ mode: "navigate" }, new URL("https://app.test/api/admin/users"))).toBe(false);
    expect(isOfflineNavigation({ mode: "navigate" }, new URL("https://app.test/~oauth"))).toBe(false);
    expect(isOfflineNavigation({ mode: "navigate" }, new URL("https://app.test/?shortcut=stock"))).toBe(true);
  });
});