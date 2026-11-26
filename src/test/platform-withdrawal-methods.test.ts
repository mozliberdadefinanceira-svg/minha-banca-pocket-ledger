import { describe, expect, it } from "vitest";
import {
  platformWithdrawalMethods,
  platformWithdrawalPlaceholder,
} from "../app/lib/withdrawalMethods";

describe("platform withdrawal methods per country", () => {
  it("offers only M-Pesa and e-Mola for Mozambique", () => {
    expect(platformWithdrawalMethods("MZN")).toEqual(["M-Pesa", "e-Mola"]);
  });

  it("keeps PIX and bank options for Brazil", () => {
    expect(platformWithdrawalMethods("BRL")).toEqual(["PIX", "Conta bancária", "Outro"]);
  });

  it("asks for a Vodacom or Movitel number in Mozambique", () => {
    const hint = platformWithdrawalPlaceholder("MZN");
    expect(hint).toContain("Vodacom");
    expect(hint).toContain("84/85");
    expect(hint).toContain("Movitel");
    expect(hint).toContain("86/87");
    expect(hint).not.toContain("NIB");
    expect(hint).not.toContain("IBAN");
  });

  it("asks for a PIX key or bank account in Brazil", () => {
    expect(platformWithdrawalPlaceholder("BRL")).toContain("PIX");
  });
});
