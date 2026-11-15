import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "../app/db/db";
import { executeCompleteSaleAtomic } from "../app/services/financialService";

const demoUser = {
  fullName: "Utilizador Demo",
  shopName: "Banca Demo",
  phone: "+258840000000",
  pin: "0000",
  firebaseUid: "demo-uid-sale-test",
  country: "MZ" as const,
  onboardingAnswers: {},
  createdAt: new Date(),
  subscriptionStatus: "active",
  subscriptionExpiresAt: "2099-12-31T23:59:59.000Z",
};

describe("immediate sale accounting", () => {
  beforeEach(async () => {
    await Promise.all([
      db.products.clear(),
      db.sales.clear(),
      db.debts.clear(),
      db.history.clear(),
      db.metrics.clear(),
      db.outbox.clear(),
    ]);
  });

  it("persists the sale, stock, history and metrics before returning", async () => {
    const productId = await db.products.add({
      name: "Arroz",
      quantity: 10,
      unit: "kg",
      purchasePrice: 50,
      sellingPrice: 80,
      bancaId: "demo-banca-mz",
    });

    const result = await executeCompleteSaleAtomic({
      cart: [{
        productId,
        name: "Arroz",
        quantity: 2,
        unit: "kg",
        purchasePrice: 50,
        sellingPrice: 80,
      }],
      totalValue: 160,
      amountReceived: 160,
      proportionalProfit: 60,
      debtAmount: 0,
      changeDebt: 0,
      bancaId: "demo-banca-mz",
      operator: {
        operatorUid: demoUser.firebaseUid,
        operatorName: demoUser.fullName,
        operatorPhone: demoUser.phone,
        operatorRole: "Proprietário",
      },
      userCountry: "MZ",
      user: demoUser,
      isOwner: true,
      ownerHasActivePlan: true,
    });

    const sale = await db.sales.get(result.saleId);
    const product = await db.products.get(productId);
    const history = await db.history.filter((entry) => entry.saleId === result.saleId).first();
    const metrics = await db.metrics.get(1);

    expect(sale?.totalValue).toBe(160);
    expect(sale?.status).toBe("fully_paid");
    expect(product?.quantity).toBe(8);
    expect(history?.balanceImpact).toBe(160);
    expect(history?.profitImpact).toBe(60);
    expect(metrics?.availableBalance).toBe(160);
    expect(metrics?.totalProfit).toBe(60);
  });
});
