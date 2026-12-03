import { describe, it, expect } from "vitest";
import { compareReceipt } from "@/lib/legacy-api/ai-receipt-check.server";
const e = { amount: 270, currency: "MZN" as const, recipientName: "DURCERTO", recipientNumber: "841291074" };
const f = { isPaymentReceipt: true, amount: 270, currency: "MZN", recipientName: "Durcerto Muchiua", recipientNumber: "258841291074", payerName: "Ana", transactionId: "ABC", notes: "" };
describe("AI receipt match", () => {
  it("matches name, number and amount", () => expect(compareReceipt(f, e).match).toBe(true));
  it("rejects lower amount", () => expect(compareReceipt({ ...f, amount: 100 }, e).match).toBe(false));
  it("rejects wrong number", () => expect(compareReceipt({ ...f, recipientNumber: "849999999" }, e).match).toBe(false));
  it("rejects wrong first name", () => expect(compareReceipt({ ...f, recipientName: "Carlos" }, e).match).toBe(false));
});
