import { describe, expect, it } from "vitest";
import { canReviewReceipt, receiptForReview } from "@/app/lib/receiptReview";

describe("manual receipt selection", () => {
  it("prioritizes the submitted pending proof over a newer plan-selection attempt", () => {
    const pending = { id: "receipt_pending", status: "pending_review", textContent: "ID123", timestamp: "2026-11-04" };
    expect(receiptForReview([pending, { id: "receipt_attempt", status: "pending_payment", timestamp: "2026-11-05" }])?.id).toBe("receipt_pending");
  });
  it("does not approve a plan choice without a submitted receipt", () => {
    expect(canReviewReceipt({ status: "pending", textContent: "", fileData: "" })).toBe(false);
  });
  it("allows a legacy AI error with real text to be manually reviewed", () => {
    expect(canReviewReceipt({ status: "error", textContent: "Transação ABC123" })).toBe(true);
  });
  it("prevents a rejected receipt being approved again", () => {
    expect(canReviewReceipt({ status: "cancelled", fileData: "data:image/jpeg;base64,AA==" })).toBe(false);
  });
  it("does not mutate the saved receipt order", () => {
    const rows = [{ id: "old", timestamp: "2026-11-01" }, { id: "new", timestamp: "2026-11-02" }];
    receiptForReview(rows);
    expect(rows.map((r) => r.id)).toEqual(["old", "new"]);
  });
});