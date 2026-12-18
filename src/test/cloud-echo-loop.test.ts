import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "../app/db/db";

const settle = () => new Promise((r) => setTimeout(r, 60));

const cloudSale = (id: number, extra: Record<string, unknown> = {}) => ({
  id,
  items: [{ productId: 1, name: "Arroz", quantity: 2, price: 80 }],
  totalValue: 160,
  amountPaid: 160,
  status: "paid",
  timestamp: new Date("2026-11-01T10:00:00Z"),
  bancaId: "banca-real",
  syncStatus: "synced",
  updatedAt: 1000,
  _isCloudWrite: true,
  ...extra,
});

describe("data arriving from the cloud is never queued to be sent again", () => {
  beforeEach(async () => {
    await Promise.all([db.sales.clear(), db.debts.clear(), db.outbox.clear()]);
  });

  it("does not queue a sale the cloud sends repeatedly", async () => {
    await db.sales.bulkPut([cloudSale(501)] as any);
    // The cloud listener replays the same sale on every app start and after each push.
    await db.sales.bulkPut([cloudSale(501, { totalValue: 200, amountPaid: 200 })] as any);
    await db.sales.bulkPut([cloudSale(501, { totalValue: 200, amountPaid: 200, updatedAt: 2000 })] as any);
    await settle();
    expect(await db.outbox.count()).toBe(0);
  });

  it("does not keep the cloud marker in stored records", async () => {
    await db.sales.bulkPut([cloudSale(502)] as any);
    await db.sales.bulkPut([cloudSale(502, { status: "partial" })] as any);
    const stored: any = await db.sales.get(502);
    expect(stored._isCloudWrite).toBeUndefined();
    expect(stored.status).toBe("partial");
  });

  it("still queues a real local change to a record that came from the cloud", async () => {
    await db.sales.bulkPut([cloudSale(503)] as any);
    await db.sales.bulkPut([cloudSale(503, { updatedAt: 1500 })] as any);
    await db.sales.update(503, { amountPaid: 100, status: "partial" } as any);
    await settle();
    const ops = await db.outbox.toArray();
    expect(ops).toHaveLength(1);
    expect(ops[0]?.collection).toBe("sales");
    expect(ops[0]?.docId).toBe("503");
  });
});
