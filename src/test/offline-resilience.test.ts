import "fake-indexeddb/auto";
import { webcrypto } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createLocalPinVerifier, protectLocalUser, verifyLocalPin } from "../app/lib/localPin";
import { safeLocalStorage } from "../app/lib/safeStorage";
import { boundedFetch, withNetworkTimeout } from "../app/lib/networkTimeout";
import { db, cleanupExcessStorage, isolateLocalDataForPhone } from "../app/db/db";
import { resolveConfirmedLocalLogin } from "../app/lib/loginFallback";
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
  it.each(["pending", "error", "quota_exceeded"])("accepts a switch and restores %s sales only for their owner", async (syncStatus) => {
    await db.users.add(user);
    safeLocalStorage.setItem("minha_banca_user", JSON.stringify(user));
    const saleId = await db.sales.add({ totalValue: 160, amountReceived: 160, totalProfit: 60, timestamp: new Date(), status: "fully_paid", items: [], syncStatus, bancaId: "banca_offline-owner", _isCloudWrite: true } as any);
    safeLocalStorage.setItem("minha_banca_deleted_records_offline-owner", JSON.stringify([{ collection: "products", id: "old-product", deletedAt: 1 }]));

    await expect(isolateLocalDataForPhone("+258842222222")).resolves.toBe(true);
    expect(await db.sales.count()).toBe(0);
    expect(await db.accountArchives.count()).toBe(1);
    expect(safeLocalStorage.getItem("minha_banca_user")).toBeNull();

    const secondUser = { ...user, phone: "+258842222222", firebaseUid: "second-owner" };
    await db.users.add(secondUser);
    safeLocalStorage.setItem("minha_banca_user", JSON.stringify(secondUser));
    await expect(isolateLocalDataForPhone(user.phone)).resolves.toBe(true);

    expect((await db.sales.get(saleId))?.totalValue).toBe(160);
    expect((await db.sales.get(saleId))?.syncStatus).toBe(syncStatus);
    expect((await db.users.toArray()).map((entry) => entry.phone)).toEqual([user.phone]);
    expect(JSON.parse(safeLocalStorage.getItem("minha_banca_user") || "null").phone).toBe(user.phone);
    expect(safeLocalStorage.getItem("minha_banca_deleted_records_offline-owner")).toContain("old-product");
    expect(await db.accountArchives.count()).toBe(0);
  });

  it("does not treat legacy records or unmarked Lilás movements as pending", async () => {
    await db.users.add(user);
    safeLocalStorage.setItem("minha_banca_user", JSON.stringify(user));
    await db.products.add({ name: "Produto antigo", quantity: 2, bancaId: "banca_offline-owner", _isCloudWrite: true } as any);
    await db.lilas_movements.put({ id: "legacy-lilas", userUid: user.firebaseUid, bancaId: "banca_offline-owner", timestamp: Date.now(), type: "earn", operationType: "sale", amount: 5 } as any);

    await expect(isolateLocalDataForPhone("+258842222222")).resolves.toBe(false);
    expect(await db.products.count()).toBe(0);
    expect(await db.lilas_movements.count()).toBe(0);
    expect(await db.accountArchives.count()).toBe(0);
  });

  it("tries an online push before archiving and clears fully synced work", async () => {
    await db.users.add(user);
    safeLocalStorage.setItem("minha_banca_user", JSON.stringify(user));
    const saleId = await db.sales.add({ totalValue: 80, syncStatus: "pending", bancaId: "banca_offline-owner", _isCloudWrite: true } as any);
    const trySync = vi.fn(async () => {
      await db.sales.update(saleId, { syncStatus: "synced", _isCloudWrite: true } as any);
    });

    await expect(isolateLocalDataForPhone("+258842222222", { trySync })).resolves.toBe(false);
    expect(trySync).toHaveBeenCalledOnce();
    expect(await db.accountArchives.count()).toBe(0);
  });

  it("keeps permanently failed outbox work without letting it block a switch", async () => {
    await db.users.add(user);
    safeLocalStorage.setItem("minha_banca_user", JSON.stringify(user));
    const id = await db.outbox.add({ collection: "sales", docId: "sale-160", operation: "create", operationId: "offline-sale", userId: user.firebaseUid, state: "FATAL_ERROR", attempts: 10, timestamp: Date.now() - 30 * 86400000, payload: { totalValue: 160 } } as any);
    await cleanupExcessStorage();
    expect((await db.outbox.get(id))?.payload.totalValue).toBe(160);

    await expect(isolateLocalDataForPhone("+258842222222")).resolves.toBe(true);
    expect(await db.outbox.count()).toBe(0);
    const archived = await db.accountArchives.get("841111111");
    expect(archived?.tables.outbox?.[0]?.payload.totalValue).toBe(160);
    expect(archived?.hasPendingWork).toBe(false);
  });

  it("cleans demo records freely without creating an account archive", async () => {
    const demoUser = { ...user, phone: "+258841234567", firebaseUid: "demo-uid-mz" };
    await db.users.add(demoUser);
    safeLocalStorage.setItem("minha_banca_user", JSON.stringify(demoUser));
    await db.sales.add({ totalValue: 50, syncStatus: "pending", bancaId: "demo-banca-mz", operatorUid: "demo-uid-mz", _isCloudWrite: true } as any);

    await expect(isolateLocalDataForPhone(user.phone)).resolves.toBe(false);
    expect(await db.users.count()).toBe(0);
    expect(await db.sales.count()).toBe(0);
    expect(await db.accountArchives.count()).toBe(0);
  });
});

describe("confirmed local login fallback", () => {
  it("allows local data after cloud PIN confirmation and protects the entered PIN", async () => {
    const fallback = await resolveConfirmedLocalLogin(user, true, "+258841111111", "0123");
    expect(fallback?.phone).toBe(user.phone);
    expect(fallback).not.toHaveProperty("pin");
    expect(await verifyLocalPin("0123", fallback)).toBe(true);
  });

  it("never uses local data without cloud confirmation or for another phone", async () => {
    await expect(resolveConfirmedLocalLogin(user, false, user.phone, "0123")).resolves.toBeNull();
    await expect(resolveConfirmedLocalLogin(user, true, "+258842222222", "0123")).resolves.toBeNull();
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
  it("maps the start page and its shortcuts to one versioned shell, and other pages to their own", async () => {
    const plugin = createOfflineNavigationPlugins("release-2")[0];
    if (!plugin) throw new Error("Missing plugin");
    const root = await plugin.cacheKeyWillBeUsed({ request: new Request("https://app.test/") });
    const sale = await plugin.cacheKeyWillBeUsed({ request: new Request("https://app.test/?shortcut=new-sale") });
    const stock = await plugin.cacheKeyWillBeUsed({ request: new Request("https://app.test/?shortcut=stock") });
    const demo = await plugin.cacheKeyWillBeUsed({ request: new Request("https://app.test/demo") });
    expect(root).toBe("https://app.test/?mb-shell=release-2");
    expect(sale).toBe(root); expect(stock).toBe(root);
    // The demo page (embedded in the sales page) must never overwrite the start page's saved copy.
    expect(demo).toBe("https://app.test/demo?mb-shell=release-2");
    const old = createOfflineNavigationPlugins("release-1")[0];
    if (!old) throw new Error("Missing old plugin");
    expect(await old.cacheKeyWillBeUsed({ request: new Request("https://app.test/") })).not.toBe(root);
  });
  it("shows the embedded fallback screen without requesting any file when no shell is cached", async () => {
    const plugin = createOfflineNavigationPlugins("release-3", "<h1>Guardado</h1>")[0];
    if (!plugin) throw new Error("Missing plugin");
    const requested: string[] = [];
    vi.stubGlobal("caches", { match: async (key: string) => { requested.push(key); return undefined; } });
    try {
      const response = await plugin.handlerDidError({ request: new Request("https://app.test/?shortcut=stock") });
      expect(response?.status).toBe(200);
      expect(response?.headers.get("content-type")).toContain("text/html");
      expect(await response?.text()).toBe("<h1>Guardado</h1>");
      expect(requested).toEqual(["https://app.test/?__WB_REVISION__=release-3"]);
    } finally { vi.unstubAllGlobals(); }
  });
  it("never caches API or OAuth navigations", () => {
    expect(isOfflineNavigation({ mode: "navigate" }, new URL("https://app.test/api/admin/users"))).toBe(false);
    expect(isOfflineNavigation({ mode: "navigate" }, new URL("https://app.test/~oauth"))).toBe(false);
    expect(isOfflineNavigation({ mode: "navigate" }, new URL("https://app.test/?shortcut=stock"))).toBe(true);
  });
});