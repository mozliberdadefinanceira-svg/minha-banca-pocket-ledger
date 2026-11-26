import { describe, expect, it } from "vitest";
import {
  platformWithdrawalMethods,
  platformWithdrawalPlaceholder,
} from "../app/lib/withdrawalMethods";

describe("platform withdrawal methods per country", () => {
  it("offers M-Pesa, e-Mola and bank transfer for Mozambique", () => {
    expect(platformWithdrawalMethods("MZN")).toEqual([
      "M-Pesa",
      "e-Mola",
      "Transferência bancária",
    ]);
  });

  it("keeps PIX and bank options for Brazil", () => {
    expect(platformWithdrawalMethods("BRL")).toEqual(["PIX", "Conta bancária", "Outro"]);
  });

  it("asks for a Vodacom or Movitel number when mobile money is chosen", () => {
    for (const method of ["M-Pesa", "e-Mola"]) {
      const hint = platformWithdrawalPlaceholder("MZN", method);
      expect(hint).toContain("Vodacom");
      expect(hint).toContain("84/85");
      expect(hint).toContain("Movitel");
      expect(hint).toContain("86/87");
      expect(hint).not.toContain("NIB");
    }
  });

  it("asks for bank and NIB when bank transfer is chosen", () => {
    const hint = platformWithdrawalPlaceholder("MZN", "Transferência bancária");
    expect(hint).toContain("Banco");
    expect(hint).toContain("NIB");
    expect(hint).not.toContain("Vodacom");
    expect(hint).not.toContain("Movitel");
  });

  it("asks for a PIX key or bank account in Brazil", () => {
    expect(platformWithdrawalPlaceholder("BRL", "PIX")).toContain("PIX");
    expect(platformWithdrawalPlaceholder("BRL", "Conta bancária")).toContain("conta bancária");
  });
});
