import "fake-indexeddb/auto";
import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ from: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: mocks.from } }));
import { doc, collection, getDoc, getDocFromCache, getDocsFromCache, getFirestore, query, where } from "../app/shims/firestore";
import { cacheDocument } from "../app/shims/localDocumentCache";

beforeEach(() => { localStorage.clear(); mocks.from.mockReset(); });

it("reads a cached document without making any network request", async () => {
  await cacheDocument("settings/offline-test", { currency: "MZN", stock: 80 });
  const snapshot = await getDocFromCache(doc(getFirestore(), "settings", "offline-test"));
  expect(snapshot.data()).toEqual({ currency: "MZN", stock: 80 });
  expect(snapshot.metadata.fromCache).toBe(true);
  expect(mocks.from).not.toHaveBeenCalled();
});
it("evaluates collection filters locally", async () => {
  await cacheDocument("offline-products/one", { stock: 80 });
  await cacheDocument("offline-products/two", { stock: 20 });
  const snapshot = await getDocsFromCache(query(collection(getFirestore(), "offline-products"), where("stock", ">", 50)));
  expect(snapshot.docs.map((entry) => entry.id)).toEqual(["one"]);
  expect(mocks.from).not.toHaveBeenCalled();
});
it("falls back to local data on network failure", async () => {
  await cacheDocument("settings/fallback", { currency: "BRL" });
  const chain: any = { select: () => chain, eq: () => chain, maybeSingle: () => Promise.reject(new Error("network offline")) };
  mocks.from.mockReturnValue(chain);
  const snapshot = await getDoc(doc(getFirestore(), "settings", "fallback"));
  expect(snapshot.data()).toEqual({ currency: "BRL" });
  expect(snapshot.metadata.fromCache).toBe(true);
});
it("isolates cached private documents by account", async () => {
  localStorage.setItem("minha_banca_user", JSON.stringify({ phone: "+258841111111" }));
  await cacheDocument("users/owner/products/one", { stock: 80 });
  localStorage.setItem("minha_banca_user", JSON.stringify({ phone: "+258842222222" }));
  expect((await getDocFromCache(doc(getFirestore(), "users", "owner", "products", "one"))).exists()).toBe(false);
  expect(mocks.from).not.toHaveBeenCalled();
});