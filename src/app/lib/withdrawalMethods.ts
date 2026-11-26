export type WithdrawalCurrency = "MZN" | "BRL";

/**
 * Withdrawal methods offered per currency.
 * Mozambique is mobile-money only (Vodacom M-Pesa, Movitel e-Mola);
 * bank transfer and "other" are not available there.
 */
export function platformWithdrawalMethods(currency: WithdrawalCurrency): string[] {
  return currency === "MZN"
    ? ["M-Pesa", "e-Mola"]
    : ["PIX", "Conta bancária", "Outro"];
}

/** Destination hint shown in the platform withdrawal form. */
export function platformWithdrawalPlaceholder(currency: WithdrawalCurrency): string {
  return currency === "MZN"
    ? "Número de telefone Vodacom (84/85) ou Movitel (86/87)"
    : "Chave PIX ou conta bancária";
}
