import { describe, expect, it } from "vitest";
import {
  manualPaymentSchema,
  manualReviewSchema,
  temporaryAccess,
  REVIEW_WINDOW_MS,
  commissionForApprovedPayment,
} from "@/app/lib/manualPayment";

const proof = {
  planId: "trimestral",
  holderName: "António Silva",
  text: "ID ABC123",
  paymentMethod: "mpesa",
};
describe("manual payment rules", () => {
  it("requires the holder name", () =>
    expect(manualPaymentSchema.safeParse({ ...proof, holderName: "" }).success).toBe(false));
  it("accepts transaction text without an image or AI", () =>
    expect(manualPaymentSchema.safeParse(proof).success).toBe(true));
  it("accepts a PDF", () =>
    expect(
      manualPaymentSchema.safeParse({
        ...proof,
        text: "",
        image: "data:application/pdf;base64,JVBERg==",
        mimeType: "application/pdf",
      }).success,
    ).toBe(true));
  it("requires proof", () =>
    expect(manualPaymentSchema.safeParse({ ...proof, text: "" }).success).toBe(false));
  it("requires a rejection reason", () =>
    expect(
      manualReviewSchema.safeParse({ receiptId: "receipt_123", action: "reject", reason: "" })
        .success,
    ).toBe(false));
  it("grants exactly 24 hours and expires at the boundary", () => {
    const start = Date.parse("2026-11-03T00:00:00Z");
    expect(REVIEW_WINDOW_MS).toBe(86400000);
    const user = {
      paymentStatus: "pending_review",
      temporaryPlan: "trimestral",
      temporaryAccessExpiresAt: new Date(start + REVIEW_WINDOW_MS).toISOString(),
    };
    expect(temporaryAccess(user, start + REVIEW_WINDOW_MS - 1)).toBe(true);
    expect(temporaryAccess(user, start + REVIEW_WINDOW_MS)).toBe(false);
  });
  it("ends temporary access on rejection", () =>
    expect(
      temporaryAccess({
        paymentStatus: "rejected",
        temporaryPlan: "trimestral",
        temporaryAccessExpiresAt: "2099-12-31",
      }),
    ).toBe(false));
  it("does not use official expiry for the temporary window", () =>
    expect(
      temporaryAccess({
        paymentStatus: "pending_review",
        temporaryPlan: "trimestral",
        subscriptionExpiresAt: "2099-12-31",
      }),
    ).toBe(false));
  it("keeps direct and second-level first-payment rates", () => {
    expect(commissionForApprovedPayment(270, false, 1)).toEqual({ rate: 0.5, amount: 135 });
    expect(commissionForApprovedPayment(270, false, 2)).toEqual({ rate: 0.1, amount: 27 });
  });
  it("keeps direct and second-level renewal rates in payer currency", () => {
    expect(commissionForApprovedPayment(49.9, true, 1)).toEqual({ rate: 0.2, amount: 9.98 });
    expect(commissionForApprovedPayment(49.9, true, 2)).toEqual({ rate: 0.05, amount: 2.5 });
  });
});
