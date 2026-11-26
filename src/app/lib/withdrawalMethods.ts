export type WithdrawalCurrency = "MZN" | "BRL";

/**
 * Withdrawal methods offered per currency.
 * Mozambique: mobile money (Vodacom M-Pesa, Movitel e-Mola) plus bank transfer.
 * Brazil: PIX, bank account or other.
 */
export function platformWithdrawalMethods(currency: WithdrawalCurrency): string[] {
  return currency === "MZN"
    ? ["M-Pesa", "e-Mola", "Transferência bancária"]
    : ["PIX", "Conta bancária", "Outro"];
}

/**
 * Destination hint for the selected withdrawal method.
 * Bank transfer asks for the bank and NIB/account; mobile money asks for the phone number.
 */
export function platformWithdrawalPlaceholder(
  currency: WithdrawalCurrency,
  method: string,
): string {
  if (currency === "MZN") {
    return method === "Transferência bancária"
      ? "Banco e NIB ou conta bancária"
      : "Número de telefone Vodacom (84/85) ou Movitel (86/87)";
  }
  if (method === "PIX") return "Chave PIX";
  if (method === "Conta bancária") return "Banco e conta bancária";
  return "Dados de destino";
}
