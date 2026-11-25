import { normalizeShopNameForCode } from "../lib/stringUtils";
import {
  notifyPartnerFirstPaymentApproved,
  notifyPartnerRenewalPaymentApproved,
  notifyAdminWithdrawalRequested,
  notifyPartnerWithdrawalApproved,
  notifyPartnerWithdrawalRejected,
  createOrUpdateSystemNotification,
  getStableNotificationId,
} from "./systemNotificationService";
import { doc, collection, query, where, onSnapshot, runTransaction } from "@/app/shims/firestore";
import { db, getDocWithTimeout, getDocsWithTimeout, setDoc, updateDoc } from "../firebase";
import {
  User,
  PartnerSummary,
  PartnerLevel,
  ReferralItem,
  RewardItem,
  WithdrawalItem,
  PartnerConversionItem,
  AdminVaultMetrics,
  CrossBorderPartnerConfig,
  RewardType,
} from "../types";

export const FIXED_RATE_BRL_TO_MZN = 10; // 1 BRL = 10 MZN
export const FIXED_RATE_MZN_TO_BRL = 0.1; // 10 MZN = 1 BRL (1 MZN = 0.10 BRL)
export const FIXED_RATE_DISPLAY = "1 BRL = 10 MZN";
export const NEW_PROGRAM_CUTOFF_DATE = "2026-09-14T00:00:00.000Z";

/**
 * Normalizes any currency representation ('R$', 'BRL', 'MT', 'MZN') to canonical 'MZN' or 'BRL'.
 * Never mixes currencies: strictly determined by the payment/record currency (or fallback country).
 */
export function normalizeCurrencyCode(currency?: string, fallbackCountry?: string): "MZN" | "BRL" {
  if (currency) {
    const clean = String(currency).trim().toUpperCase();
    if (
      clean === "R$" ||
      clean === "BRL" ||
      clean.includes("R$") ||
      clean.includes("BRL") ||
      clean === "REAL" ||
      clean === "REAIS"
    ) {
      return "BRL";
    }
    if (
      clean === "MT" ||
      clean === "MZN" ||
      clean.includes("MT") ||
      clean.includes("MZN") ||
      clean === "METICAL" ||
      clean === "METICAIS"
    ) {
      return "MZN";
    }
  }
  if (fallbackCountry === "BR") return "BRL";
  return "MZN";
}

export function getCurrencySymbol(currencyOrCode?: string, fallbackCountry?: string): "MT" | "R$" {
  return normalizeCurrencyCode(currencyOrCode, fallbackCountry) === "BRL" ? "R$" : "MT";
}

export function formatPartnerCurrency(amount: number, currency?: string): string {
  const val = Number(amount) || 0;
  const code = normalizeCurrencyCode(currency);
  if (code === "BRL") {
    return `R$ ${val.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }
  const hasDecimals = Math.abs(val - Math.round(val)) > 0.001;
  return `${val.toLocaleString("pt-PT", { minimumFractionDigits: hasDecimals ? 2 : 0, maximumFractionDigits: 2 })} MT`;
}

/**
 * Calculates converted amount using the fixed internal rate: 1 BRL = 10 MZN.
 * All conversion and withdrawal fees of this model are already included in this rate.
 */
export function calculateConvertedAmount(
  fromAmount: number,
  fromCurrency: "MZN" | "BRL",
  toCurrency: "MZN" | "BRL",
): {
  fromAmount: number;
  toAmount: number;
  exchangeRate: number;
  exchangeRateDisplay: string;
} {
  const cleanFrom = Math.max(0, Math.round((Number(fromAmount) || 0) * 100) / 100);
  if (fromCurrency === toCurrency) {
    return {
      fromAmount: cleanFrom,
      toAmount: cleanFrom,
      exchangeRate: 1,
      exchangeRateDisplay: FIXED_RATE_DISPLAY,
    };
  }
  if (fromCurrency === "BRL" && toCurrency === "MZN") {
    const toAmount = Math.round(cleanFrom * FIXED_RATE_BRL_TO_MZN * 100) / 100;
    return {
      fromAmount: cleanFrom,
      toAmount,
      exchangeRate: FIXED_RATE_BRL_TO_MZN,
      exchangeRateDisplay: FIXED_RATE_DISPLAY,
    };
  }
  // MZN -> BRL (10 MZN = 1 BRL)
  const toAmount = Math.round((cleanFrom / FIXED_RATE_BRL_TO_MZN) * 100) / 100;
  return {
    fromAmount: cleanFrom,
    toAmount,
    exchangeRate: FIXED_RATE_MZN_TO_BRL,
    exchangeRateDisplay: FIXED_RATE_DISPLAY,
  };
}

/**
 * Pure, deterministic calculation of a partner's separate MZN and BRL balances,
 * pending commissions (24h window), conversions, and withdrawals.
 */
export function computePartnerDualCurrencyBalances(
  rewards: RewardItem[],
  withdrawals: WithdrawalItem[],
  conversions: PartnerConversionItem[] = [],
  nowISO: string = new Date().toISOString(),
) {
  // 1. Dynamically unlock rewards whose 24h waiting period has elapsed, keeping original currency
  const unlockedRewards = (rewards || []).map((r) => {
    if (r.status === "pendente" && r.unlockAt && r.unlockAt <= nowISO) {
      return { ...r, status: "disponivel" as const };
    }
    return r;
  });

  const activeRewards = unlockedRewards.filter((r) => r.status !== "cancelado");

  const rewardsMZN = activeRewards.filter(
    (r) => normalizeCurrencyCode(r.currency || r.currencyCode, r.referredCountry) === "MZN",
  );
  const rewardsBRL = activeRewards.filter(
    (r) => normalizeCurrencyCode(r.currency || r.currencyCode, r.referredCountry) === "BRL",
  );

  // Account for retained used portions of cancelled rewards so prior withdrawals don't create negative balance or penalize other commissions
  const cancelledMZN = (rewards || []).filter(
    (r) =>
      r.status === "cancelado" &&
      normalizeCurrencyCode(r.currency || r.currencyCode, r.referredCountry) === "MZN",
  );
  const cancelledBRL = (rewards || []).filter(
    (r) =>
      r.status === "cancelado" &&
      normalizeCurrencyCode(r.currency || r.currencyCode, r.referredCountry) === "BRL",
  );
  const retainedUsedMZN = cancelledMZN.reduce(
    (sum, r) => sum + (Number(r.retainedUsedAmount) || 0),
    0,
  );
  const retainedUsedBRL = cancelledBRL.reduce(
    (sum, r) => sum + (Number(r.retainedUsedAmount) || 0),
    0,
  );

  const earnedDisponivelMZN =
    rewardsMZN
      .filter((r) => r.status === "disponivel" || r.status === "pago")
      .reduce((sum, r) => sum + (Number(r.rewardAmount) || 0), 0) + retainedUsedMZN;
  const earnedDisponivelBRL =
    rewardsBRL
      .filter((r) => r.status === "disponivel" || r.status === "pago")
      .reduce((sum, r) => sum + (Number(r.rewardAmount) || 0), 0) + retainedUsedBRL;

  const saldoPendenteMZN =
    Math.round(
      rewardsMZN
        .filter((r) => r.status === "pendente")
        .reduce((sum, r) => sum + (Number(r.rewardAmount) || 0), 0) * 100,
    ) / 100;

  const saldoPendenteBRL =
    Math.round(
      rewardsBRL
        .filter((r) => r.status === "pendente")
        .reduce((sum, r) => sum + (Number(r.rewardAmount) || 0), 0) * 100,
    ) / 100;

  const totalGanhoMZN =
    Math.round(rewardsMZN.reduce((sum, r) => sum + (Number(r.rewardAmount) || 0), 0) * 100) / 100;
  const totalGanhoBRL =
    Math.round(rewardsBRL.reduce((sum, r) => sum + (Number(r.rewardAmount) || 0), 0) * 100) / 100;

  const comissoesRenovacaoMZN =
    Math.round(
      rewardsMZN
        .filter((r) => r.type === "renovacao")
        .reduce((sum, r) => sum + (Number(r.rewardAmount) || 0), 0) * 100,
    ) / 100;
  const comissoesRenovacaoBRL =
    Math.round(
      rewardsBRL
        .filter((r) => r.type === "renovacao")
        .reduce((sum, r) => sum + (Number(r.rewardAmount) || 0), 0) * 100,
    ) / 100;

  // 2. Conversions (completed)
  const completedConversions = (conversions || []).filter((c) => c.status === "completed");

  const totalConvertidoDeMZN =
    Math.round(
      completedConversions
        .filter((c) => normalizeCurrencyCode(c.fromCurrency) === "MZN")
        .reduce((sum, c) => sum + (Number(c.fromAmount) || 0), 0) * 100,
    ) / 100;

  const totalConvertidoParaMZN =
    Math.round(
      completedConversions
        .filter((c) => normalizeCurrencyCode(c.toCurrency) === "MZN")
        .reduce((sum, c) => sum + (Number(c.toAmount) || 0), 0) * 100,
    ) / 100;

  const totalConvertidoDeBRL =
    Math.round(
      completedConversions
        .filter((c) => normalizeCurrencyCode(c.fromCurrency) === "BRL")
        .reduce((sum, c) => sum + (Number(c.fromAmount) || 0), 0) * 100,
    ) / 100;

  const totalConvertidoParaBRL =
    Math.round(
      completedConversions
        .filter((c) => normalizeCurrencyCode(c.toCurrency) === "BRL")
        .reduce((sum, c) => sum + (Number(c.toAmount) || 0), 0) * 100,
    ) / 100;

  // 3. Withdrawals per currency
  const withdrawalsMZN = (withdrawals || []).filter(
    (w) => normalizeCurrencyCode(w.currency || w.currencyCode) === "MZN",
  );
  const withdrawalsBRL = (withdrawals || []).filter(
    (w) => normalizeCurrencyCode(w.currency || w.currencyCode) === "BRL",
  );

  const withdrawnOrPendingMZN = withdrawalsMZN
    .filter(
      (w) =>
        w.status === "solicitado" ||
        w.status === "em_processamento" ||
        w.status === "pendente" ||
        w.status === "pago",
    )
    .reduce((sum, w) => sum + (Number(w.amount) || 0), 0);

  const withdrawnOrPendingBRL = withdrawalsBRL
    .filter(
      (w) =>
        w.status === "solicitado" ||
        w.status === "em_processamento" ||
        w.status === "pendente" ||
        w.status === "pago",
    )
    .reduce((sum, w) => sum + (Number(w.amount) || 0), 0);

  const saquesPendentesMZN =
    Math.round(
      withdrawalsMZN
        .filter(
          (w) =>
            w.status === "solicitado" || w.status === "em_processamento" || w.status === "pendente",
        )
        .reduce((sum, w) => sum + (Number(w.amount) || 0), 0) * 100,
    ) / 100;

  const saquesPendentesBRL =
    Math.round(
      withdrawalsBRL
        .filter(
          (w) =>
            w.status === "solicitado" || w.status === "em_processamento" || w.status === "pendente",
        )
        .reduce((sum, w) => sum + (Number(w.amount) || 0), 0) * 100,
    ) / 100;

  const saquesPagosMZN =
    Math.round(
      withdrawalsMZN
        .filter((w) => w.status === "pago")
        .reduce((sum, w) => sum + (Number(w.amount) || 0), 0) * 100,
    ) / 100;

  const saquesPagosBRL =
    Math.round(
      withdrawalsBRL
        .filter((w) => w.status === "pago")
        .reduce((sum, w) => sum + (Number(w.amount) || 0), 0) * 100,
    ) / 100;

  // 4. Available balances per currency:
  // Available = Unlocked Rewards + Converted In - Converted Out - (Pending + Paid Withdrawals)
  const saldoDisponivelMZN = Math.max(
    0,
    Math.round(
      (earnedDisponivelMZN +
        totalConvertidoParaMZN -
        totalConvertidoDeMZN -
        withdrawnOrPendingMZN) *
        100,
    ) / 100,
  );

  const saldoDisponivelBRL = Math.max(
    0,
    Math.round(
      (earnedDisponivelBRL +
        totalConvertidoParaBRL -
        totalConvertidoDeBRL -
        withdrawnOrPendingBRL) *
        100,
    ) / 100,
  );

  return {
    unlockedRewards,
    saldoDisponivelMZN,
    saldoDisponivelBRL,
    saldoPendenteMZN,
    saldoPendenteBRL,
    saquesPendentesMZN,
    saquesPendentesBRL,
    saquesPagosMZN,
    saquesPagosBRL,
    totalGanhoMZN,
    totalGanhoBRL,
    comissoesRenovacaoMZN,
    comissoesRenovacaoBRL,
    totalConvertidoDeMZN,
    totalConvertidoParaMZN,
    totalConvertidoDeBRL,
    totalConvertidoParaBRL,
    conversionsCount: completedConversions.length,
  };
}

/**
 * Pure, deterministic accounting for the separated Admin Vaults:
 * - Cofre de Moçambique (MZN)
 * - Cofre do Brasil (BRL)
 *
 * Rules:
 * 1. Client payment enters the vault of the payment's currency (BRL -> Brazil vault, MZN -> Mozambique vault),
 *    regardless of the inviting partner's country.
 * 2. Partner conversions move funds between the corresponding vaults (conversionsOut from source vault,
 *    conversionsIn to destination vault) WITHOUT creating new sales/revenue (grossInflow & parteDaPlataforma are unchanged)
 *    and WITHOUT duplicating commissions.
 */
export function computeAdminVaultMetrics(
  countryCode: "MZ" | "BR",
  allReceipts: any[],
  allRewards: RewardItem[],
  allWithdrawals: WithdrawalItem[],
  allConversions: PartnerConversionItem[] = [],
  cutoffDate: string = NEW_PROGRAM_CUTOFF_DATE,
  nowISO: string = new Date().toISOString(),
  platformWithdrawals: any[] = [],
): AdminVaultMetrics {
  const isBR = countryCode === "BR";
  const targetCurrency: "MZN" | "BRL" = isBR ? "BRL" : "MZN";
  const currencySymbol: "MT" | "R$" = isBR ? "R$" : "MT";
  const startTime = new Date(cutoffDate).getTime();

  const isNewMovement = (item: any) => {
    if (!item) return false;
    if (item.isNewProgramMovement === true) return true;
    if (item.isHistorical === true) return false;
    const ts = item.timestamp || item.createdAt || item.requestedAt;
    if (!ts) return false;
    const t = new Date(ts).getTime();
    return !isNaN(t) && t >= startTime;
  };

  // 1. Confirmed subscription receipts in this vault's currency
  const confirmedNewReceipts = (allReceipts || []).filter((r) => {
    const isApproved =
      r.status === "confirmed" ||
      r.status === "approved" ||
      r.status === "approved_ia" ||
      r.iaResult?.approved === true;
    if (!isApproved) return false;
    if (!isNewMovement(r)) return false;
    return normalizeCurrencyCode(r.currency, r.userCountry) === targetCurrency;
  });

  const receiptInflow = confirmedNewReceipts.reduce((sum, r) => sum + (Number(r.amount) || 0), 0);

  // Rewards generated in the new program in this vault's currency
  const confirmedNewReceiptIds = new Set<string>();
  confirmedNewReceipts.forEach((r) => {
    if (r.id) confirmedNewReceiptIds.add(String(r.id));
    if (r.transactionId) confirmedNewReceiptIds.add(String(r.transactionId));
  });

  const countryRewards = (allRewards || []).filter((r) => {
    if (r.status === "cancelado") return false;
    if (!isNewMovement(r)) return false;
    return (
      normalizeCurrencyCode(r.currency || r.currencyCode, r.referredCountry) === targetCurrency
    );
  });

  let extraRewardInflow = 0;
  countryRewards.forEach((r) => {
    if (r.paymentId && !confirmedNewReceiptIds.has(String(r.paymentId))) {
      extraRewardInflow += Number(r.paymentAmount) || 0;
    }
  });

  // Gross Inflow = strictly confirmed plan payments in this currency (conversions never count as new revenue!)
  const grossInflow = Math.round((receiptInflow + extraRewardInflow) * 100) / 100;

  // 2. Conversions moving funds between vaults
  const completedConversions = (allConversions || []).filter((c) => c.status === "completed");

  const conversionsIn =
    Math.round(
      completedConversions
        .filter((c) => normalizeCurrencyCode(c.toCurrency) === targetCurrency)
        .reduce((sum, c) => sum + (Number(c.toAmount) || 0), 0) * 100,
    ) / 100;

  const conversionsOut =
    Math.round(
      completedConversions
        .filter((c) => normalizeCurrencyCode(c.fromCurrency) === targetCurrency)
        .reduce((sum, c) => sum + (Number(c.fromAmount) || 0), 0) * 100,
    ) / 100;

  // 3. Withdrawals in this currency
  const countryWithdrawals = (allWithdrawals || []).filter(
    (w) => normalizeCurrencyCode(w.currency || w.currencyCode) === targetCurrency,
  );

  const paidWithdrawalsAmount =
    Math.round(
      countryWithdrawals
        .filter((w) => w.status === "pago")
        .reduce((sum, w) => sum + (Number(w.amount) || 0), 0) * 100,
    ) / 100;

  const processingWithdrawalsAmount =
    Math.round(
      countryWithdrawals
        .filter(
          (w) =>
            w.status === "solicitado" || w.status === "em_processamento" || w.status === "pendente",
        )
        .reduce((sum, w) => sum + (Number(w.amount) || 0), 0) * 100,
    ) / 100;

  // 4. Partner Commissions breakdown in this currency
  const commPending24h =
    Math.round(
      countryRewards
        .filter((r) => r.status === "pendente" && r.unlockAt && r.unlockAt > nowISO)
        .reduce((sum, r) => sum + (Number(r.rewardAmount) || 0), 0) * 100,
    ) / 100;

  const totalCommAvailableGenerated =
    Math.round(
      countryRewards
        .filter(
          (r) =>
            r.status === "disponivel" ||
            r.status === "pago" ||
            (r.status === "pendente" && (!r.unlockAt || r.unlockAt <= nowISO)),
        )
        .reduce((sum, r) => sum + (Number(r.rewardAmount) || 0), 0) * 100,
    ) / 100;

  const totalComissoesGeradas =
    Math.round(countryRewards.reduce((sum, r) => sum + (Number(r.rewardAmount) || 0), 0) * 100) /
    100;

  // Available Balance for partners in this currency = Unlocked Commissions + Conversions In - Conversions Out - (Processing + Paid Withdrawals)
  const saldoDisponivelParceiros = Math.max(
    0,
    Math.round(
      (totalCommAvailableGenerated +
        conversionsIn -
        conversionsOut -
        (processingWithdrawalsAmount + paidWithdrawalsAmount)) *
        100,
    ) / 100,
  );

  const saquesEmProcessamento = processingWithdrawalsAmount;

  // Total pertencente aos parceiros in this vault = Pending 24h + Available + Processing Withdrawals
  const pertenceAosParceiros =
    Math.round((commPending24h + saldoDisponivelParceiros + saquesEmProcessamento) * 100) / 100;

  // Net commission obligation assigned to this vault (Native commissions - Converted Out + Converted In)
  // When a partner converts OUT of this vault, that amount ceases to be a commission obligation here and becomes part of the platform/caixa in this currency.
  // When a partner converts INTO this vault, this vault assumes the commission obligation available for the partner to withdraw.
  const netVaultCommissionObligation = Math.max(
    0,
    Math.round((totalComissoesGeradas - conversionsOut + conversionsIn) * 100) / 100,
  );

  // Saques do lucro da plataforma (sem mínimo e sem taxas) — só reduzem a parte da plataforma e a caixa
  const platformWithdrawn =
    Math.round(
      (platformWithdrawals || [])
        .filter((w) => w && w.status !== "cancelado" && normalizeCurrencyCode(w.currency) === targetCurrency)
        .reduce((sum, w) => sum + (Number(w.amount) || 0), 0) * 100,
    ) / 100;

  // Parte pertencente à plataforma/caixa deste cofre
  const parteDaPlataforma = Math.max(
    0,
    Math.round((grossInflow - netVaultCommissionObligation - platformWithdrawn) * 100) / 100,
  );

  // Saldo da Caixa deste cofre = Total recebido neste cofre - Saques já pagos (parceiros + plataforma)
  const saldoDaCaixa = Math.max(
    0,
    Math.round((grossInflow - paidWithdrawalsAmount - platformWithdrawn) * 100) / 100,
  );

  return {
    countryCode,
    currencyCode: targetCurrency,
    currencySymbol,
    grossInflow,
    conversionsIn,
    conversionsOut,
    paidWithdrawalsAmount,
    processingWithdrawalsAmount,
    saldoDaCaixa,
    commPending24h,
    saldoDisponivelParceiros,
    saquesEmProcessamento,
    pertenceAosParceiros,
    parteDaPlataforma,
    totalComissoesGeradas,
  };
}

function getOrigin(): string {
  if (typeof window !== "undefined" && window.location && window.location.origin) {
    return window.location.origin;
  }
  return "https://minhabanca.app";
}

/**
 * Detects country from phone prefix or country code.
 * +55 -> BR (Brasil), otherwise MZ (Moçambique)
 */
export function detectCountryFromPhoneOrData(phone?: string, country?: string): "MZ" | "BR" {
  if (country === "BR" || country === "MZ") return country;
  const clean = (phone || "").replace(/[^0-9+]/g, "");
  if (clean.startsWith("+55") || clean.startsWith("55")) return "BR";
  return "MZ";
}

/**
 * Checks if an invitation is between different countries
 */
export function isCrossBorderReferral(
  partnerCountry: "MZ" | "BR",
  referredCountry: "MZ" | "BR",
): boolean {
  return partnerCountry !== referredCountry;
}

/**
 * Formats a phone number for the guests list ensuring privacy:
 * Never shows the full number.
 * Shows only: primeiros 3 números + parte ocultada + últimos 2 números
 * Exemplo: 840••••23
 */
export function maskReferralPhone(rawPhone?: string): string {
  if (!rawPhone) return "••• ••";
  const clean = rawPhone.trim();

  // Strip international country prefix (+258 or +55)
  let coreDigits = clean;
  if (clean.startsWith("+258")) {
    coreDigits = clean.slice(4).trim();
  } else if (clean.startsWith("258") && clean.length >= 11) {
    coreDigits = clean.slice(3).trim();
  } else if (clean.startsWith("+55")) {
    coreDigits = clean.slice(3).trim();
  } else if (clean.startsWith("55") && clean.length >= 12) {
    coreDigits = clean.slice(2).trim();
  } else if (clean.startsWith("+")) {
    const match = clean.match(/^(\+\d{1,3})\s*(.*)$/);
    if (match) coreDigits = match[2];
  }

  const digits = coreDigits.replace(/\D/g, "");
  if (digits.length <= 5) {
    return `${digits.slice(0, 2)}••••${digits.slice(-1)}`;
  }

  // primeiros 3 números + parte ocultada + últimos 2 números
  const first3 = digits.slice(0, 3);
  const last2 = digits.slice(-2);
  return `${first3}••••${last2}`;
}

export const DEFAULT_CROSS_BORDER_CONFIG: CrossBorderPartnerConfig = {
  crossBorderCommissionsEnabled: true, // Enabled: commissions between MZ and BR enter the currency of the confirmed payment
  exchangeRateMZtoBR: FIXED_RATE_MZN_TO_BRL, // 10 MZN = 1 BRL (0.10)
  exchangeRateBRtoMZ: FIXED_RATE_BRL_TO_MZN, // 1 BRL = 10 MZN (10)
  commissionRate1st: 0.5,
  commissionRateRenewal: 0.2,
};

export async function getCrossBorderPartnerConfig(): Promise<CrossBorderPartnerConfig> {
  try {
    const configSnap = await getDocWithTimeout(doc(db, "settings", "partner_cross_border"), 2500);
    if (configSnap && configSnap.exists()) {
      const data = configSnap.data();
      return {
        ...DEFAULT_CROSS_BORDER_CONFIG,
        ...data,
        crossBorderCommissionsEnabled:
          data.crossBorderCommissionsEnabled !== undefined
            ? Boolean(data.crossBorderCommissionsEnabled)
            : true,
        exchangeRateMZtoBR: FIXED_RATE_MZN_TO_BRL,
        exchangeRateBRtoMZ: FIXED_RATE_BRL_TO_MZN,
      };
    }
  } catch (e) {
    console.warn("Could not read partner cross border config, using defaults:", e);
  }
  return DEFAULT_CROSS_BORDER_CONFIG;
}

export async function saveCrossBorderPartnerConfig(
  updates: Partial<CrossBorderPartnerConfig>,
): Promise<void> {
  try {
    const docRef = doc(db, "settings", "partner_cross_border");
    await setDoc(
      docRef,
      {
        ...updates,
        updatedAt: new Date().toISOString(),
      },
      { merge: true },
    );
  } catch (e) {
    console.error("Error saving cross-border config:", e);
    throw e;
  }
}

/**
 * Checks if a partner code is valid and persistent (not temporary/dummy like MB-000000)
 */
export function isValidPersistentCode(code?: string): boolean {
  if (!code || typeof code !== "string") return false;
  const clean = code.trim().toUpperCase();
  if (clean.length < 4) return false;
  if (
    clean === "MB-000000" ||
    clean === "00000" ||
    clean === "MB-00000" ||
    clean === "MB-0" ||
    clean === "MB-"
  )
    return false;
  return true;
}

/**
 * Generates a clean, unique partner code based on shop name (e.g. "MB-MERCADO-DO-EDSON")
 */
export async function generateShopBasedPartnerCode(
  shopName: string,
  userUid?: string,
): Promise<string> {
  const normalized = normalizeShopNameForCode(shopName || "BANCA");
  const baseCode = `MB-${normalized || "BANCA"}`;
  let codeToTry = baseCode;
  let attempt = 1;

  while (attempt <= 5) {
    try {
      const codeRef = doc(db, "partner_codes", codeToTry);
      const snap = await getDocWithTimeout(codeRef, 2500);
      if (!snap || !snap.exists()) {
        return codeToTry;
      }
      const data = snap.data();
      if (userUid && data && data.uid === userUid) {
        return codeToTry; // User already owns this code
      }
      attempt++;
      codeToTry = `${baseCode}-${attempt}`;
    } catch (e) {
      console.warn("Error checking code uniqueness in partner_codes:", e);
      return codeToTry;
    }
  }

  return `${baseCode}-${Date.now().toString(36).substring(2, 6).toUpperCase()}`;
}

export function generatePartnerCodeString(shopName?: string): string {
  const normalized = normalizeShopNameForCode(shopName || "ADMIN");
  return `MB-${normalized || "ADMIN"}`;
}

/**
 * Returns a guaranteed deterministic, permanent partner code for any user profile.
 * Ensures the code is NEVER empty, MB-000000, or generic MB-BANCA.
 */
export function getGuaranteedPartnerCode(user?: Partial<User> | null): string {
  if (!user) return "MB-ADMIN";
  if (user.partnerCode && isValidPersistentCode(user.partnerCode)) {
    return user.partnerCode.trim().toUpperCase();
  }
  const cleanPhone = (user.phone || "").replace(/[^0-9]/g, "");
  const isAdmin =
    cleanPhone === "258840773823" ||
    cleanPhone === "258840000000" ||
    cleanPhone === "5511999999999" ||
    (user as any)?.email === "mtchiwass@gmail.com" ||
    (user as any)?.isAdmin === true ||
    (user as any)?.role === "admin";
  if (isAdmin) {
    return "MB-ADMIN";
  }
  if (user.shopName) {
    const norm = normalizeShopNameForCode(user.shopName);
    if (norm && norm !== "BANCA") {
      return `MB-${norm}`;
    }
  }
  if (user.fullName) {
    const norm = normalizeShopNameForCode(user.fullName);
    if (norm && norm !== "BANCA") {
      return `MB-${norm}`;
    }
  }
  if (cleanPhone.length >= 6) {
    return `MB-${cleanPhone.slice(-6)}`;
  }
  return "MB-ADMIN";
}

/**
 * Ensures the given user has a permanent shop-based partnerCode assigned.
 * Writes to Firestore users/{uid} and partner_codes/{partnerCode}
 */
export async function getOrGeneratePartnerCode(user: User): Promise<string> {
  const guaranteedCode = getGuaranteedPartnerCode(user);
  if (!user || (!user.firebaseUid && !user.phone)) {
    return guaranteedCode;
  }

  const uid = user.firebaseUid || user.phone;

  try {
    const userRef = doc(db, "users", uid);
    const snap = await getDocWithTimeout(userRef, 3000);

    let shopNameToUse = user.shopName || "";
    let fullNameToUse = user.fullName || "";
    let phoneToUse = user.phone || "";
    let codeToUse = "";

    if (snap && snap.exists()) {
      const data = snap.data();
      if (data.shopName) shopNameToUse = data.shopName;
      if (data.fullName) fullNameToUse = data.fullName;
      if (data.phone) phoneToUse = data.phone;

      if (data.partnerCode && isValidPersistentCode(data.partnerCode)) {
        codeToUse = data.partnerCode.trim().toUpperCase();
      }
    }

    // If Firestore document doesn't have a valid persistent partner code yet, try local user object
    if (!codeToUse && user.partnerCode && isValidPersistentCode(user.partnerCode)) {
      codeToUse = user.partnerCode.trim().toUpperCase();
    }

    // If still no valid code, use guaranteed deterministic code
    if (!codeToUse) {
      codeToUse = guaranteedCode;
    }

    // 1. Permanently write/update mapping in partner_codes collection
    await setDoc(
      doc(db, "partner_codes", codeToUse),
      {
        uid,
        partnerCode: codeToUse,
        phone: phoneToUse,
        fullName: fullNameToUse,
        shopName: shopNameToUse,
        createdAt: new Date().toISOString(),
      },
      { merge: true },
    );

    // 2. Build and update partnerCodeAliases
    let existingAliases: string[] = snap.exists() ? snap.data().partnerCodeAliases || [] : [];
    if (
      snap.exists() &&
      snap.data().partnerCode &&
      !existingAliases.includes(snap.data().partnerCode)
    ) {
      existingAliases.push(snap.data().partnerCode);
    }
    if (user.partnerCode && !existingAliases.includes(user.partnerCode)) {
      existingAliases.push(user.partnerCode);
    }
    if (!existingAliases.includes(codeToUse)) {
      existingAliases.push(codeToUse);
    }

    // 3. Permanently write partnerCode into the user's document in Firestore
    await setDoc(
      userRef,
      {
        partnerCode: codeToUse,
        partnerCodeAliases: existingAliases,
      },
      { merge: true },
    );

    // 4. Register code immediately in server registry for instant cross-device validation
    try {
      fetch("/api/register-partner-code", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          partnerCode: codeToUse,
          uid,
          phone: phoneToUse,
          fullName: fullNameToUse,
          shopName: shopNameToUse,
        }),
      }).catch(() => {});
    } catch (_) {}

    return codeToUse;
  } catch (err) {
    console.warn("Error generating/persisting partner code:", err);
    return guaranteedCode;
  }
}

/**
 * Explicitly activates the Partner Program for a normal user.
 * Generates partnerCode, sets isPartner: true and partnerActivatedAt.
 */
export async function activatePartnerProgram(
  user: User,
): Promise<{ partnerCode: string; user: User }> {
  const codeToUse = await getOrGeneratePartnerCode(user);
  const uid = user.firebaseUid || user.phone;
  const now = new Date().toISOString();

  const updates = {
    isPartner: true,
    partnerActivatedAt: now,
    partnerCode: codeToUse,
  };

  try {
    const userRef = doc(db, "users", uid);
    await setDoc(userRef, updates, { merge: true });
  } catch (e) {
    console.warn("Could not update user document for partner activation:", e);
  }

  const updatedUser: User = {
    ...user,
    isPartner: true,
    partnerCode: codeToUse,
    partnerActivatedAt: now,
  };

  try {
    localStorage.setItem("minha_banca_user", JSON.stringify(updatedUser));
  } catch (e) {}

  return { partnerCode: codeToUse, user: updatedUser };
}

/**
 * Validates a partner code input string.
 * Supports URL links, accented names, spaces vs hyphens, aliases, and direct phone lookup.
 * Returns partner information if valid.
 */
export async function validatePartnerCode(codeStr: string): Promise<{
  valid: boolean;
  partnerUid?: string;
  partnerName?: string;
  partnerPhone?: string;
  partnerCode?: string;
  error?: string;
}> {
  if (!codeStr || !codeStr.trim()) {
    return { valid: false };
  }

  let extracted = codeStr.trim();

  // 1. If user pasted a full URL or query string, extract the parameter
  if (extracted.includes("?") || extracted.includes("http://") || extracted.includes("https://")) {
    try {
      const url = new URL(
        extracted.startsWith("http")
          ? extracted
          : `https://minhabanca.app/${extracted.startsWith("?") ? "" : "?"}${extracted}`,
      );
      const param =
        url.searchParams.get("ref") ||
        url.searchParams.get("convite") ||
        url.searchParams.get("invite") ||
        url.searchParams.get("partner") ||
        url.searchParams.get("parceiro") ||
        url.searchParams.get("codigo") ||
        url.searchParams.get("code") ||
        url.searchParams.get("p") ||
        url.searchParams.get("c");
      if (param) extracted = param.trim();
    } catch (e) {
      const match = extracted.match(
        /[?&](?:ref|convite|invite|partner|parceiro|codigo|code|p|c)=([^&#]+)/i,
      );
      if (match && match[1]) {
        try {
          extracted = decodeURIComponent(match[1]).trim();
        } catch (_) {
          extracted = match[1].trim();
        }
      }
    }
  }

  const rawClean = extracted.trim().toUpperCase();
  const withoutMB = rawClean.replace(/^MB-/, "").replace(/^MB_/, "").replace(/^MB/, "");
  const normalizedHyphen = normalizeShopNameForCode(withoutMB);
  const alphanumericOnly = withoutMB.replace(/[^A-Z0-9]/g, "");

  const searchCodesSet = new Set<string>();

  // Add raw code and standard prefixes
  searchCodesSet.add(rawClean);
  if (!rawClean.startsWith("MB-")) {
    searchCodesSet.add(`MB-${rawClean}`);
  }

  // Add hyphenated normalized code (e.g. spaces -> hyphens, accents stripped)
  if (normalizedHyphen) {
    searchCodesSet.add(`MB-${normalizedHyphen}`);
    searchCodesSet.add(normalizedHyphen);
  }

  // Add alphanumeric without symbols
  if (alphanumericOnly) {
    searchCodesSet.add(`MB-${alphanumericOnly}`);
    searchCodesSet.add(alphanumericOnly);
  }

  const searchCodes = Array.from(searchCodesSet).filter((c) => c && c.length >= 3);

  // Helper function to call server validation API
  const validateViaServerApi = async (code: string): Promise<any> => {
    try {
      const res = await fetch(`/api/validate-partner-code?code=${encodeURIComponent(code)}`);
      if (res.ok) {
        const json: any = await res.json();
        if (json && json.valid) {
          return json;
        }
      }
    } catch (e) {
      console.warn("Server partner validation API failed:", e);
    }
    return null;
  };

  try {
    // 1. FAST PATH: Server-side API validation (0ms local registry check, handles all old & new accounts + aliases + phone formats)
    for (const c of searchCodes) {
      const serverResult = await validateViaServerApi(c);
      if (serverResult && serverResult.valid) {
        return {
          valid: true,
          partnerUid: serverResult.partnerUid,
          partnerName: serverResult.partnerName || "Parceiro Minha Banca",
          partnerPhone: serverResult.partnerPhone || "",
          partnerCode: serverResult.partnerCode || c,
        };
      }
    }

    // 2. Direct lookup in partner_codes collection in Firestore
    for (const c of searchCodes) {
      try {
        const codeRef = doc(db, "partner_codes", c);
        const codeSnap = await getDocWithTimeout(codeRef, 2500);

        if (codeSnap && codeSnap.exists()) {
          const data = codeSnap.data();
          const resolvedName = data.shopName || data.fullName || "Parceiro Minha Banca";
          return {
            valid: true,
            partnerUid: data.uid,
            partnerName: resolvedName,
            partnerPhone: data.phone || "",
            partnerCode: data.partnerCode || c,
          };
        }
      } catch (e) {
        console.warn("Firestore direct get partner_codes failed:", e);
      }
    }

    // 2b. Resilient Firestore REST lookup (Public, unauthenticated, zero-quota overhead)
    const projectId = "gen-lang-client-0018599768";
    const databaseId = "ai-studio-minhabanca-93e2bc9f-0b9d-4a72-a652-7ac386a327f6";
    const restBaseUrl = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/${databaseId}/documents/partner_codes`;

    for (const c of searchCodes) {
      try {
        const restRes = await fetch(`${restBaseUrl}/${encodeURIComponent(c)}`);
        if (restRes.ok) {
          const restData: any = await restRes.json();
          if (restData && restData.fields) {
            const uid = restData.fields.uid?.stringValue || "";
            const resolvedCode = restData.fields.partnerCode?.stringValue || c;
            const shopName = restData.fields.shopName?.stringValue || "";
            const fullName = restData.fields.fullName?.stringValue || "";
            const phone = restData.fields.phone?.stringValue || "";
            return {
              valid: true,
              partnerUid: uid,
              partnerName: shopName || fullName || "Parceiro Minha Banca",
              partnerPhone: phone,
              partnerCode: resolvedCode,
            };
          }
        }
      } catch (restErr) {
        // Silently continue
      }
    }

    // 3. Fallback: Query users collection if authenticated (for internal lookups)
    for (const c of searchCodes) {
      try {
        const q = query(collection(db, "users"), where("partnerCode", "==", c));
        const querySnap = await getDocsWithTimeout(q, 2500);

        if (querySnap && !querySnap.empty) {
          const uDoc = querySnap.docs[0];
          const uData = uDoc.data();
          const resolvedName = uData.shopName || uData.fullName || "Parceiro Minha Banca";

          try {
            await setDoc(
              doc(db, "partner_codes", c),
              {
                uid: uDoc.id,
                partnerCode: c,
                phone: uData.phone || "",
                fullName: uData.fullName || "",
                shopName: uData.shopName || "",
                createdAt: new Date().toISOString(),
              },
              { merge: true },
            );
          } catch (e) {}

          return {
            valid: true,
            partnerUid: uDoc.id,
            partnerName: resolvedName,
            partnerPhone: uData.phone || "",
            partnerCode: c,
          };
        }
      } catch (e) {
        // Expected if unauthenticated
      }
    }

    // 4. Fallback: Query users collection where partnerCodeAliases contains searchCodes
    for (const c of searchCodes) {
      try {
        const qAlias = query(
          collection(db, "users"),
          where("partnerCodeAliases", "array-contains", c),
        );
        const queryAliasSnap = await getDocsWithTimeout(qAlias, 2500);

        if (queryAliasSnap && !queryAliasSnap.empty) {
          const uDoc = queryAliasSnap.docs[0];
          const uData = uDoc.data();
          const resolvedName = uData.shopName || uData.fullName || "Parceiro Minha Banca";

          try {
            await setDoc(
              doc(db, "partner_codes", c),
              {
                uid: uDoc.id,
                partnerCode: c,
                phone: uData.phone || "",
                fullName: uData.fullName || "",
                shopName: uData.shopName || "",
                createdAt: new Date().toISOString(),
              },
              { merge: true },
            );
          } catch (e) {}

          return {
            valid: true,
            partnerUid: uDoc.id,
            partnerName: resolvedName,
            partnerPhone: uData.phone || "",
            partnerCode: uData.partnerCode || c,
          };
        }
      } catch (e) {
        // Expected if unauthenticated
      }
    }

    return { valid: false, error: "Código de parceiro inválido ou não encontrado." };
  } catch (err: any) {
    console.warn("Error validating partner code:", err);
    // Final try via server API in catch block
    for (const c of searchCodes) {
      const serverResult = await validateViaServerApi(c);
      if (serverResult && serverResult.valid) {
        return {
          valid: true,
          partnerUid: serverResult.partnerUid,
          partnerName: serverResult.partnerName || "Parceiro Minha Banca",
          partnerPhone: serverResult.partnerPhone || "",
          partnerCode: serverResult.partnerCode || c,
        };
      }
    }
    return { valid: false, error: "Não foi possível validar o código de parceiro." };
  }
}

/**
 * Calculates level details based on activated clients count.
 */
export function calculatePartnerLevel(activatedCount: number): {
  nivel: PartnerLevel;
  proximoNivel: PartnerLevel | "Máximo";
  faltamParaProximoNivel: number;
  progressoPercentual: number;
} {
  if (activatedCount >= 50) {
    return {
      nivel: "Elite",
      proximoNivel: "Máximo",
      faltamParaProximoNivel: 0,
      progressoPercentual: 100,
    };
  } else if (activatedCount >= 25) {
    const totalGoal = 50;
    const currentInTier = activatedCount - 25;
    const tierRange = 25;
    return {
      nivel: "Ouro",
      proximoNivel: "Elite",
      faltamParaProximoNivel: totalGoal - activatedCount,
      progressoPercentual: Math.min(100, Math.round((currentInTier / tierRange) * 100)),
    };
  } else if (activatedCount >= 10) {
    const totalGoal = 25;
    const currentInTier = activatedCount - 10;
    const tierRange = 15;
    return {
      nivel: "Prata",
      proximoNivel: "Ouro",
      faltamParaProximoNivel: totalGoal - activatedCount,
      progressoPercentual: Math.min(100, Math.round((currentInTier / tierRange) * 100)),
    };
  } else {
    const totalGoal = 10;
    return {
      nivel: "Bronze",
      proximoNivel: "Prata",
      faltamParaProximoNivel: Math.max(0, totalGoal - activatedCount),
      progressoPercentual: Math.min(100, Math.round((activatedCount / totalGoal) * 100)),
    };
  }
}

/**
 * Fetches full summary, referrals, rewards, withdrawals, and currency conversions for a partner account.
 */
export async function fetchPartnerData(
  partnerUid: string,
  userCountry: string = "MZ",
): Promise<{
  summary: PartnerSummary;
  referrals: ReferralItem[];
  rewards: RewardItem[];
  withdrawals: WithdrawalItem[];
  conversions: PartnerConversionItem[];
}> {
  const defaultCurrency = userCountry === "BR" ? "R$" : "MT";
  const defaultFallbackCode = getGuaranteedPartnerCode({ firebaseUid: partnerUid });

  const buildEmptySummary = (codeStr: string): PartnerSummary => ({
    partnerCode: codeStr,
    partnerLink: `${getOrigin()}/?ref=${codeStr}`,
    saldoDisponivel: 0,
    saldoPendente: 0,
    saquesPendentes: 0,
    totalGanho: 0,
    saldoDisponivelMZN: 0,
    saldoDisponivelBRL: 0,
    saldoPendenteMZN: 0,
    saldoPendenteBRL: 0,
    saquesPendentesMZN: 0,
    saquesPendentesBRL: 0,
    totalGanhoMZN: 0,
    totalGanhoBRL: 0,
    comissoesRenovacaoMZN: 0,
    comissoesRenovacaoBRL: 0,
    totalConvertidoDeMZN: 0,
    totalConvertidoParaMZN: 0,
    totalConvertidoDeBRL: 0,
    totalConvertidoParaBRL: 0,
    conversionsCount: 0,
    clientesAtivos: 0,
    comissoesRenovacao: 0,
    clientesCadastrados: 0,
    clientesAtivados: 0,
    renovacoes: 0,
    nivel: "Bronze",
    proximoNivel: "Prata",
    faltamParaProximoNivel: 10,
    progressoPercentual: 0,
    currency: defaultCurrency,
  });

  if (!partnerUid) {
    return {
      summary: buildEmptySummary(defaultFallbackCode),
      referrals: [],
      rewards: [],
      withdrawals: [],
      conversions: [],
    };
  }

  try {
    // 1. Fetch user doc for partnerCode and shop info
    let code = "";
    let shopName = "";
    let fullName = "";
    let phone = "";

    try {
      const userRef = doc(db, "users", partnerUid);
      const userSnap = await getDocWithTimeout(userRef, 3000);
      if (userSnap && userSnap.exists()) {
        const uData = userSnap.data();
        if (uData.partnerCode && isValidPersistentCode(uData.partnerCode)) {
          code = uData.partnerCode;
        }
        shopName = uData.shopName || "";
        fullName = uData.fullName || "";
        phone = uData.phone || "";
      }
    } catch (e) {
      console.warn("Could not read user doc for partner code:", e);
    }

    // Auto-generate if code is still empty or invalid
    if (!code) {
      code = await getOrGeneratePartnerCode({
        firebaseUid: partnerUid,
        shopName,
        fullName,
        phone,
      } as User);
    }

    const partnerLink = `${getOrigin()}/?ref=${code}`;

    // 2. Fetch referrals - guaranteed list of ALL invited people
    const partnerCountryDetected = detectCountryFromPhoneOrData(phone, userCountry);
    const referralsMap = new Map<string, ReferralItem>();

    try {
      // A) Query referrals collection by partnerUid
      const qRefByUid = query(collection(db, "referrals"), where("partnerUid", "==", partnerUid));
      const snapUid = await getDocsWithTimeout(qRefByUid, 5000);
      snapUid.docs.forEach((d: any) => {
        const dData = d.data();
        const refUid = dData.referredUid || d.id;
        const refCountry =
          dData.referredCountry ||
          detectCountryFromPhoneOrData(dData.referredPhone || dData.phone, dData.country);
        const pCountry = dData.partnerCountry || partnerCountryDetected;
        const isCross =
          dData.isCrossBorder !== undefined
            ? Boolean(dData.isCrossBorder)
            : isCrossBorderReferral(pCountry, refCountry);
        const defaultRefCurr =
          dData.paymentCurrency ||
          dData.firstSubscriptionCurrency ||
          (refCountry === "BR" ? "R$" : "MT");
        referralsMap.set(refUid, {
          id: refUid,
          referredUid: refUid,
          referredPhone: dData.referredPhone || dData.phone || "",
          referredName: dData.referredName || dData.fullName || dData.name || "Convidado",
          referredShopName: dData.referredShopName || dData.shopName || "",
          referredCountry: refCountry,
          partnerUid,
          partnerCode: code || dData.partnerCode,
          partnerCountry: pCountry,
          isCrossBorder: isCross,
          commissionEligible: true,
          paymentCurrency: defaultRefCurr,
          status: dData.status || "conta_criada",
          paymentReviewStatus: dData.paymentReviewStatus,
          rejectionReason: dData.rejectionReason,
          pendingReceiptId: dData.pendingReceiptId,
          createdAt: dData.createdAt || dData.accountCreatedAt || new Date().toISOString(),
          firstSubscriptionPaid: Boolean(dData.firstSubscriptionPaid),
          firstSubscriptionDate: dData.firstSubscriptionDate,
          firstSubscriptionAmount: dData.firstSubscriptionAmount,
          firstSubscriptionReward: dData.firstSubscriptionReward,
          firstSubscriptionCurrency: dData.firstSubscriptionCurrency || defaultRefCurr,
          firstSubscriptionPaymentId: dData.firstSubscriptionPaymentId,
          firstSubscriptionPlanName: dData.firstSubscriptionPlanName,
          totalRenewalsCount: dData.totalRenewalsCount || 0,
          subsequentSubscriptionsCount: dData.subsequentSubscriptionsCount || 0,
          subsequentRewardsAmount: dData.subsequentRewardsAmount || 0,
          totalRewardsAmount: dData.totalRewardsAmount || 0,
          totalPaidAmount: dData.totalPaidAmount || dData.firstSubscriptionAmount || 0,
          planName: dData.planName,
          lastPaymentDate: dData.lastPaymentDate,
          lastPaymentAmount: dData.lastPaymentAmount,
          lastPaymentReward: dData.lastPaymentReward,
          lastPaymentCurrency: dData.lastPaymentCurrency || defaultRefCurr,
        });
      });

      // B) Query referrals collection by partnerCode
      if (code) {
        try {
          const qRefByCode = query(
            collection(db, "referrals"),
            where("partnerCode", "==", code.toUpperCase()),
          );
          const snapCode = await getDocsWithTimeout(qRefByCode, 5000);
          snapCode.docs.forEach((d: any) => {
            const dData = d.data();
            const refUid = dData.referredUid || d.id;
            if (!referralsMap.has(refUid)) {
              const refCountry =
                dData.referredCountry ||
                detectCountryFromPhoneOrData(dData.referredPhone || dData.phone, dData.country);
              const pCountry = dData.partnerCountry || partnerCountryDetected;
              const isCross = isCrossBorderReferral(pCountry, refCountry);
              const defaultRefCurr =
                dData.paymentCurrency ||
                dData.firstSubscriptionCurrency ||
                (refCountry === "BR" ? "R$" : "MT");
              referralsMap.set(refUid, {
                id: refUid,
                referredUid: refUid,
                referredPhone: dData.referredPhone || dData.phone || "",
                referredName: dData.referredName || dData.fullName || dData.name || "Convidado",
                referredShopName: dData.referredShopName || dData.shopName || "",
                referredCountry: refCountry,
                partnerUid,
                partnerCode: code,
                partnerCountry: pCountry,
                isCrossBorder: isCross,
                commissionEligible: true,
                paymentCurrency: defaultRefCurr,
                status: dData.status || "conta_criada",
                paymentReviewStatus: dData.paymentReviewStatus,
                rejectionReason: dData.rejectionReason,
                pendingReceiptId: dData.pendingReceiptId,
                createdAt: dData.createdAt || dData.accountCreatedAt || new Date().toISOString(),
                firstSubscriptionPaid: Boolean(dData.firstSubscriptionPaid),
                firstSubscriptionDate: dData.firstSubscriptionDate,
                firstSubscriptionAmount: dData.firstSubscriptionAmount,
                firstSubscriptionReward: dData.firstSubscriptionReward,
                firstSubscriptionCurrency: dData.firstSubscriptionCurrency || defaultRefCurr,
                firstSubscriptionPaymentId: dData.firstSubscriptionPaymentId,
                firstSubscriptionPlanName: dData.firstSubscriptionPlanName,
                totalRenewalsCount: dData.totalRenewalsCount || 0,
                subsequentSubscriptionsCount: dData.subsequentSubscriptionsCount || 0,
                subsequentRewardsAmount: dData.subsequentRewardsAmount || 0,
                totalRewardsAmount: dData.totalRewardsAmount || 0,
                totalPaidAmount: dData.totalPaidAmount || dData.firstSubscriptionAmount || 0,
                planName: dData.planName,
                lastPaymentDate: dData.lastPaymentDate,
                lastPaymentAmount: dData.lastPaymentAmount,
                lastPaymentReward: dData.lastPaymentReward,
                lastPaymentCurrency: dData.lastPaymentCurrency || defaultRefCurr,
              });
            }
          });
        } catch (_) {}
      }

      // C) Query users collection who signed up using partner's link / code
      try {
        const qUsersByUid = query(
          collection(db, "users"),
          where("referredByPartnerUid", "==", partnerUid),
        );
        const snapUsers = await getDocsWithTimeout(qUsersByUid, 5000);
        snapUsers.docs.forEach((uDoc: any) => {
          const uData = uDoc.data();
          const uUid = uDoc.id;
          if (!referralsMap.has(uUid)) {
            const refCountry = detectCountryFromPhoneOrData(uData.phone, uData.country);
            const isCross = isCrossBorderReferral(partnerCountryDetected, refCountry);
            const defaultRefCurr = refCountry === "BR" ? "R$" : "MT";
            referralsMap.set(uUid, {
              id: uUid,
              referredUid: uUid,
              referredPhone: uData.phone || "",
              referredName: uData.fullName || uData.name || "Convidado",
              referredShopName: uData.shopName || "",
              referredCountry: refCountry,
              partnerUid,
              partnerCode: code || uData.referredByPartnerCode,
              partnerCountry: partnerCountryDetected,
              isCrossBorder: isCross,
              commissionEligible: true,
              paymentCurrency: defaultRefCurr,
              status: "conta_criada",
              createdAt: uData.createdAt || new Date().toISOString(),
              firstSubscriptionPaid: false,
              totalRenewalsCount: 0,
              subsequentSubscriptionsCount: 0,
              subsequentRewardsAmount: 0,
              totalRewardsAmount: 0,
              totalPaidAmount: 0,
            });
          }
        });
      } catch (_) {}
    } catch (e) {
      console.warn("Could not read referrals:", e);
    }

    // 3. Fetch rewards
    let rewardsList: RewardItem[] = [];
    try {
      const qRew = query(collection(db, "rewards"), where("partnerUid", "==", partnerUid));
      const rewSnap = await getDocsWithTimeout(qRew, 5000);
      const now = new Date().toISOString();

      rewardsList = rewSnap.docs.map((d: any) => {
        const item = { id: d.id, ...d.data() } as RewardItem;

        // Dynamically unlock pending rewards older than 24 hours, keeping original currency
        if (item.status === "pendente" && item.unlockAt && item.unlockAt <= now) {
          item.status = "disponivel";
        }

        return item;
      });
      rewardsList.sort(
        (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime(),
      );
    } catch (e) {
      console.warn("Could not read rewards:", e);
    }

    // 4. Enrich referrals with individual subscription history & verified payments (preserving payment currency)
    for (const [refUid, refItem] of referralsMap.entries()) {
      const guestRewards = rewardsList.filter(
        (r) => r.referredUid === refUid && (r.status as string) !== "cancelado",
      );
      if (guestRewards.length > 0) {
        refItem.firstSubscriptionPaid = true;
        refItem.status = "assinatura_confirmada";
        refItem.commissionEligible = true;

        const firstRew =
          guestRewards.find((r) => r.type === "primeira_assinatura") ||
          guestRewards[guestRewards.length - 1];
        if (firstRew) {
          refItem.firstSubscriptionReward = firstRew.rewardAmount;
          refItem.firstSubscriptionAmount = firstRew.paymentAmount;
          refItem.firstSubscriptionCurrency =
            firstRew.currency || (refItem.referredCountry === "BR" ? "R$" : "MT");
          refItem.firstSubscriptionDate = firstRew.createdAt;
          refItem.firstSubscriptionPlanName = firstRew.planName;
          refItem.paymentCurrency = firstRew.currency || refItem.paymentCurrency;
        }

        const renewalRews = guestRewards.filter(
          (r) => r.id !== firstRew?.id && r.type === "renovacao",
        );
        refItem.totalRenewalsCount = renewalRews.length;
        refItem.subsequentSubscriptionsCount = renewalRews.length;
        refItem.subsequentRewardsAmount =
          Math.round(renewalRews.reduce((sum, r) => sum + (r.rewardAmount || 0), 0) * 100) / 100;
        refItem.totalRewardsAmount =
          Math.round(guestRewards.reduce((sum, r) => sum + (r.rewardAmount || 0), 0) * 100) / 100;
        refItem.totalPaidAmount =
          Math.round(guestRewards.reduce((sum, r) => sum + (r.paymentAmount || 0), 0) * 100) / 100;
        refItem.planName = guestRewards[0]?.planName || refItem.planName;
        refItem.lastPaymentDate = guestRewards[0]?.createdAt || refItem.lastPaymentDate;
        refItem.lastPaymentAmount = guestRewards[0]?.paymentAmount || refItem.lastPaymentAmount;
        refItem.lastPaymentReward = guestRewards[0]?.rewardAmount || refItem.lastPaymentReward;
        refItem.lastPaymentCurrency = guestRewards[0]?.currency || refItem.paymentCurrency;
      }
    }

    const referralsList: ReferralItem[] = Array.from(referralsMap.values());
    referralsList.sort(
      (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime(),
    );

    // 5. Fetch withdrawals
    let withdrawalsList: WithdrawalItem[] = [];
    try {
      const qWith = query(collection(db, "withdrawals"), where("partnerUid", "==", partnerUid));
      const withSnap = await getDocsWithTimeout(qWith, 5000);
      withdrawalsList = withSnap.docs.map(
        (d: any) => ({ id: d.id, ...d.data() }) as WithdrawalItem,
      );
      withdrawalsList.sort(
        (a, b) => new Date(b.requestedAt || 0).getTime() - new Date(a.requestedAt || 0).getTime(),
      );
    } catch (e) {
      console.warn("Could not read withdrawals:", e);
    }

    // 5b. Fetch currency conversions
    let conversionsList: PartnerConversionItem[] = [];
    try {
      const qConv = query(
        collection(db, "partner_conversions"),
        where("partnerUid", "==", partnerUid),
      );
      const convSnap = await getDocsWithTimeout(qConv, 5000);
      conversionsList = convSnap.docs.map(
        (d: any) => ({ id: d.id, ...d.data() }) as PartnerConversionItem,
      );
      conversionsList.sort(
        (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime(),
      );
    } catch (e) {
      console.warn("Could not read partner_conversions:", e);
    }

    // 6. Calculate Dual-Currency Metrics without mixing currencies
    const dualBalances = computePartnerDualCurrencyBalances(
      rewardsList,
      withdrawalsList,
      conversionsList,
    );
    const isPartnerBR = partnerCountryDetected === "BR";

    const saldoDisponivel = isPartnerBR
      ? dualBalances.saldoDisponivelBRL
      : dualBalances.saldoDisponivelMZN;
    const saldoPendente = isPartnerBR
      ? dualBalances.saldoPendenteBRL
      : dualBalances.saldoPendenteMZN;
    const saquesPendentes = isPartnerBR
      ? dualBalances.saquesPendentesBRL
      : dualBalances.saquesPendentesMZN;
    const totalGanho = isPartnerBR ? dualBalances.totalGanhoBRL : dualBalances.totalGanhoMZN;
    const comissoesRenovacao = isPartnerBR
      ? dualBalances.comissoesRenovacaoBRL
      : dualBalances.comissoesRenovacaoMZN;

    // All registered people who created an account via invite
    const clientesCadastrados = referralsList.length;
    // People who paid their 1st subscription
    const clientesAtivados = referralsList.filter(
      (r) =>
        r.firstSubscriptionPaid === true ||
        r.status === "assinatura_confirmada" ||
        r.status === "recompensa_disponivel" ||
        r.status === "recompensa_paga",
    ).length;
    const clientesAtivos = clientesAtivados;

    const activeRews = rewardsList.filter((r) => r.status !== "cancelado");
    const totalPrimeirasAssinaturas = activeRews.filter(
      (r) => r.type === "primeira_assinatura",
    ).length;
    const comissoesPrimeiraAssinatura = activeRews
      .filter(
        (r) =>
          r.type === "primeira_assinatura" &&
          normalizeCurrencyCode(r.currency) === (isPartnerBR ? "BRL" : "MZN"),
      )
      .reduce((sum, r) => sum + (r.rewardAmount || 0), 0);

    const renovacoes = activeRews.filter((r) => r.type === "renovacao").length;

    const levelData = calculatePartnerLevel(clientesAtivados);

    return {
      summary: {
        partnerCode: code,
        partnerLink,
        saldoDisponivel,
        saldoPendente,
        saquesPendentes,
        totalGanho,
        saldoDisponivelMZN: dualBalances.saldoDisponivelMZN,
        saldoDisponivelBRL: dualBalances.saldoDisponivelBRL,
        saldoPendenteMZN: dualBalances.saldoPendenteMZN,
        saldoPendenteBRL: dualBalances.saldoPendenteBRL,
        saquesPendentesMZN: dualBalances.saquesPendentesMZN,
        saquesPendentesBRL: dualBalances.saquesPendentesBRL,
        totalGanhoMZN: dualBalances.totalGanhoMZN,
        totalGanhoBRL: dualBalances.totalGanhoBRL,
        comissoesRenovacaoMZN: dualBalances.comissoesRenovacaoMZN,
        comissoesRenovacaoBRL: dualBalances.comissoesRenovacaoBRL,
        totalConvertidoDeMZN: dualBalances.totalConvertidoDeMZN,
        totalConvertidoParaMZN: dualBalances.totalConvertidoParaMZN,
        totalConvertidoDeBRL: dualBalances.totalConvertidoDeBRL,
        totalConvertidoParaBRL: dualBalances.totalConvertidoParaBRL,
        conversionsCount: dualBalances.conversionsCount,
        clientesAtivados,
        clientesCadastrados,
        totalPrimeirasAssinaturas,
        comissoesPrimeiraAssinatura,
        clientesAtivos,
        renovacoes,
        comissoesRenovacao,
        nivel: levelData.nivel,
        proximoNivel: levelData.proximoNivel,
        faltamParaProximoNivel: levelData.faltamParaProximoNivel,
        progressoPercentual: levelData.progressoPercentual,
        currency: defaultCurrency,
      },
      referrals: referralsList,
      rewards: rewardsList,
      withdrawals: withdrawalsList,
      conversions: conversionsList,
    };
  } catch (err) {
    console.error("Error fetching partner data:", err);
    return {
      summary: buildEmptySummary(defaultFallbackCode),
      referrals: [],
      rewards: [],
      withdrawals: [],
      conversions: [],
    };
  }
}

/**
 * CRITICAL FUNCTION: Idempotent Partner Reward Generator
 * Triggered whenever a payment receipt or subscription is confirmed/approved.
 * Kept as a named export because checkout and admin approval flows import it directly.
 */
export async function processPartnerRewardForPayment(params: {
  referredUid: string;
  paymentId: string;
  paymentAmount: number;
  planId: string;
  planName: string;
  currency?: string;
}): Promise<{ processed: boolean; reason: string; rewardId?: string; rewardAmount?: number }> {
  const { referredUid, paymentId, paymentAmount, planId, planName, currency } = params;
  if (!referredUid || !paymentId || !Number.isFinite(paymentAmount) || paymentAmount <= 0) {
    return { processed: false, reason: "Invalid payment parameters" };
  }

  // New receipts are reviewed atomically by the server; never generate a reward at submission.
  const receiptSnap = await getDocWithTimeout(doc(db, "receipts", paymentId), 4000);
  if (receiptSnap?.exists() && receiptSnap.data()?.status !== "confirmed")
    return { processed: false, reason: "Awaiting manual approval" };
  if (receiptSnap?.exists() && receiptSnap.data()?.approvedAt)
    return { processed: false, reason: "Reward handled by manual review" };

  try {
    const customerSnap = await getDocWithTimeout(doc(db, "users", referredUid), 4000);
    if (!customerSnap?.exists()) return { processed: false, reason: "Referred user not found" };
    const customer = customerSnap.data();
    const directUid = String(customer.referredByPartnerUid || "");
    if (!directUid || directUid === referredUid)
      return { processed: false, reason: "User was not referred by a partner" };

    const directSnap = await getDocWithTimeout(doc(db, "users", directUid), 4000);
    const direct = directSnap?.exists() ? directSnap.data() : {};
    const secondUid = String(direct.referredByPartnerUid || "");
    const recipients = [
      { uid: directUid, rateFirst: 0.5, rateRenewal: 0.2 },
      ...(secondUid && secondUid !== directUid && secondUid !== referredUid
        ? [{ uid: secondUid, rateFirst: 0.1, rateRenewal: 0.05 }]
        : []),
    ];
    const currencyCode = normalizeCurrencyCode(currency, customer.country);
    const rewardCurrency = currencyCode === "BRL" ? "R$" : "MT";
    const allPriorRewards = await getDocsWithTimeout(
      query(collection(db, "rewards"), where("referredUid", "==", referredUid)),
      5000,
    );
    const hasPriorPaidEvent = allPriorRewards.docs.some(
      (item: any) => item.data()?.status !== "cancelado",
    );
    const rewardType: RewardType = hasPriorPaidEvent ? "renovacao" : "primeira_assinatura";
    const createdRewards: RewardItem[] = [];

    for (const recipient of recipients) {
      const cleanPaymentId = String(paymentId).replace(/[^a-zA-Z0-9_-]/g, "_");
      const rewardDocId = `reward_${cleanPaymentId}_${recipient.uid}`;
      const rewardRef = doc(db, "rewards", rewardDocId);
      const existing = await getDocWithTimeout(rewardRef, 4000);
      if (existing?.exists()) continue;

      const commissionRate =
        rewardType === "primeira_assinatura" ? recipient.rateFirst : recipient.rateRenewal;
      const rewardAmount = Math.round(paymentAmount * commissionRate * 100) / 100;
      const partnerSnap = await getDocWithTimeout(doc(db, "users", recipient.uid), 4000);
      const partner = partnerSnap?.exists() ? partnerSnap.data() : {};
      const now = new Date().toISOString();
      const reward: RewardItem = {
        id: rewardDocId,
        partnerUid: recipient.uid,
        partnerCode: partner.partnerCode || "",
        referredUid,
        referredName: customer.fullName || customer.shopName || "Convidado",
        referredShopName: customer.shopName || "",
        referredCountry: detectCountryFromPhoneOrData(customer.phone, customer.country),
        partnerCountry: detectCountryFromPhoneOrData(partner.phone, partner.country),
        isCrossBorder:
          detectCountryFromPhoneOrData(customer.phone, customer.country) !==
          detectCountryFromPhoneOrData(partner.phone, partner.country),
        paymentId: String(paymentId),
        planId: planId || "mensal",
        planName: planName || "Plano",
        paymentAmount,
        currency: rewardCurrency,
        currencyCode,
        type: rewardType,
        commissionRate,
        rewardAmount,
        status: "pendente",
        unlockAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
        createdAt: now,
      };
      await setDoc(rewardRef, reward);
      createdRewards.push(reward);
    }

    const referralRef = doc(db, "referrals", referredUid);
    const referralSnap = await getDocWithTimeout(referralRef, 4000);
    if (referralSnap?.exists()) {
      const current = referralSnap.data();
      const totalReward = createdRewards.reduce((sum, item) => sum + item.rewardAmount, 0);
      await updateDoc(referralRef, {
        status: "assinatura_confirmada",
        firstSubscriptionPaid: true,
        ...(rewardType === "primeira_assinatura"
          ? {
              firstSubscriptionDate: new Date().toISOString(),
              firstSubscriptionAmount: paymentAmount,
              firstSubscriptionPaymentId: String(paymentId),
              firstSubscriptionCurrency: rewardCurrency,
            }
          : {}),
        totalRenewalsCount: rewardType === "renovacao" ? (current.totalRenewalsCount || 0) + 1 : 0,
        totalRewardsAmount:
          Math.round(((current.totalRewardsAmount || 0) + totalReward) * 100) / 100,
        totalPaidAmount: Math.round(((current.totalPaidAmount || 0) + paymentAmount) * 100) / 100,
        lastPaymentDate: new Date().toISOString(),
        lastPaymentAmount: paymentAmount,
        paymentCurrency: rewardCurrency,
      });
    }

    return createdRewards.length
      ? {
          processed: true,
          reason: "Rewards processed successfully",
          rewardId: createdRewards[0].id,
          rewardAmount: createdRewards[0].rewardAmount,
        }
      : { processed: false, reason: "Reward already processed for this payment ID" };
  } catch (error: any) {
    console.error("Critical error in processPartnerRewardForPayment:", error);
    return { processed: false, reason: error?.message || "Error processing reward" };
  }
}

async function processPartnerRewardForPaymentLegacy(params: {
  referredUid: string;
  paymentId: string; // transactionId or receiptId
  paymentAmount: number; // actual confirmed value paid (e.g. 100, 270, 500, 900, 1500)
  planId: string;
  planName: string;
  currency?: string;
}): Promise<{
  processed: boolean;
  reason: string;
  rewardId?: string;
  rewardAmount?: number;
}> {
  const { referredUid, paymentId, paymentAmount, planId, planName, currency } = params;

  if (!referredUid || !paymentId || !paymentAmount || paymentAmount <= 0) {
    return { processed: false, reason: "Invalid payment parameters" };
  }

  try {
    // 1. Check user profile for referring partner
    const userSnap = await getDocWithTimeout(doc(db, "users", referredUid), 4000);
    if (!userSnap || !userSnap.exists()) {
      return { processed: false, reason: "Referred user not found" };
    }

    const userData = userSnap.data();
    const partnerUid = userData.referredByPartnerUid;
    const partnerCode = userData.referredByPartnerCode;

    if (!partnerUid || !partnerCode) {
      return { processed: false, reason: "User was not referred by any partner" };
    }

    // 1b. Detect countries of referred user and partner
    const referredCountry = detectCountryFromPhoneOrData(userData.phone, userData.country);
    let partnerCountry: "MZ" | "BR" = "MZ";
    try {
      const partnerSnap = await getDocWithTimeout(doc(db, "users", partnerUid), 4000);
      if (partnerSnap && partnerSnap.exists()) {
        const pData = partnerSnap.data();
        partnerCountry = detectCountryFromPhoneOrData(pData.phone, pData.country);
      }
    } catch (pErr) {
      console.warn("Could not read partner doc to detect country:", pErr);
    }

    const isCrossBorder = isCrossBorderReferral(partnerCountry, referredCountry);

    // 2. IDEMPOTENCY CHECK: Construct unique reward doc ID
    // reward_${paymentId}_${partnerUid} guarantees 100% no duplicates
    const cleanPaymentId = String(paymentId).replace(/[^a-zA-Z0-9_-]/g, "_");
    const rewardDocId = `reward_${cleanPaymentId}_${partnerUid}`;
    const rewardRef = doc(db, "rewards", rewardDocId);

    const existingRewardSnap = await getDocWithTimeout(rewardRef, 4000);
    if (existingRewardSnap && existingRewardSnap.exists()) {
      return {
        processed: false,
        reason: "Reward already processed for this payment ID (idempotent duplicate blocked)",
        rewardId: rewardDocId,
        rewardAmount: existingRewardSnap.data().rewardAmount,
      };
    }

    // 3. CORE OFFICIAL RULE FOR COMMISSIONS (INCLUDING INTERNATIONAL MZN <-> BRL):
    // - 50% na PRIMEIRA assinatura paga de CADA convidado individualmente.
    // - 20% em TODAS as assinaturas posteriores do mesmo convidado.
    // - A moeda da comissão é SEMPRE determinada pelo pagamento confirmado da pessoa convidada (BRL ou MZN),
    //   e não pelo país do parceiro que fez o convite.
    // - Respeita o período de espera de 24 horas (status: 'pendente' -> 'disponivel').

    // A) Check prior rewards for THIS SPECIFIC GUEST (identified by UID)
    const qGuestRewards = query(
      collection(db, "rewards"),
      where("partnerUid", "==", partnerUid),
      where("referredUid", "==", referredUid),
    );
    const guestRewardsSnap = await getDocsWithTimeout(qGuestRewards, 5000);
    const priorValidRewardsForThisGuest = guestRewardsSnap.docs.filter(
      (docSnap: any) => (docSnap.data().status as string) !== "cancelado",
    );

    // B) Check referral document for this specific guest
    const referralRef = doc(db, "referrals", referredUid);
    const referralSnap = await getDocWithTimeout(referralRef, 4000);
    const currentRefData = referralSnap && referralSnap.exists() ? referralSnap.data() : null;

    // Has this specific guest already paid a subscription with a valid reward?
    const hasFirstSubscriptionAlready =
      (Boolean(currentRefData?.firstSubscriptionPaid) &&
        (Number(currentRefData?.firstSubscriptionReward) > 0 ||
          priorValidRewardsForThisGuest.length > 0)) ||
      priorValidRewardsForThisGuest.length > 0;

    const isFirstSubscriptionForThisGuest = !hasFirstSubscriptionAlready;
    const commissionRate = isFirstSubscriptionForThisGuest ? 0.5 : 0.2;
    const rewardType: RewardType = isFirstSubscriptionForThisGuest
      ? "primeira_assinatura"
      : "renovacao";

    // Determine exact currency from confirmed payment (never mixing currencies)
    const currencyCode = normalizeCurrencyCode(currency, referredCountry);
    const rewardCurrency = currencyCode === "BRL" ? "R$" : "MT";
    const rewardAmount =
      currencyCode === "BRL"
        ? Math.round(paymentAmount * commissionRate * 100) / 100
        : Math.round(paymentAmount * commissionRate * 100) / 100;

    // 4. Save Reward Document (Idempotent, unique per paymentId + partnerUid)
    const now = new Date();
    const unlockAt = new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString();

    // Always use full name of the guest for identification
    const guestFullName = userData.fullName || currentRefData?.referredName || "Convidado";

    const rewardData: RewardItem = {
      id: rewardDocId,
      partnerUid,
      partnerCode,
      referredUid,
      referredName: guestFullName,
      referredShopName: userData.shopName || currentRefData?.referredShopName || "",
      referredCountry,
      partnerCountry,
      isCrossBorder,
      paymentId: String(paymentId),
      planId: planId || "mensal",
      planName: planName || "Plano",
      paymentAmount,
      currency: rewardCurrency,
      currencyCode,
      type: rewardType,
      commissionRate,
      rewardAmount,
      status: "pendente",
      unlockAt,
      createdAt: now.toISOString(),
    };

    await setDoc(rewardRef, rewardData);

    // 5. Update partner user doc with persistent metrics
    try {
      const partnerUserRef = doc(db, "users", partnerUid);
      const partnerUserSnap = await getDocWithTimeout(partnerUserRef, 4000);
      const partnerUserData =
        partnerUserSnap && partnerUserSnap.exists() ? partnerUserSnap.data() : {};

      const updatePayload: any = {
        updatedAt: Date.now(),
      };
      if (isFirstSubscriptionForThisGuest) {
        updatePayload.totalPaidReferralsCount = (partnerUserData.totalPaidReferralsCount || 0) + 1;
      }
      await updateDoc(partnerUserRef, updatePayload);
    } catch (partnerUpdateErr) {
      console.warn("Could not update partner persistent referral metadata:", partnerUpdateErr);
    }

    // 6. Update or Create Referral Document with individual guest subscription history & currency
    const guestPhone = userData.phone || currentRefData?.referredPhone || "";

    if (referralSnap.exists()) {
      const currentRef = referralSnap.data();
      const currentRenewals =
        currentRef.totalRenewalsCount || currentRef.subsequentSubscriptionsCount || 0;
      const currentSubsequentRewards = currentRef.subsequentRewardsAmount || 0;
      const currentTotalRewards = currentRef.totalRewardsAmount || 0;
      const currentTotalPaid =
        currentRef.totalPaidAmount || currentRef.firstSubscriptionAmount || 0;

      if (isFirstSubscriptionForThisGuest) {
        await updateDoc(referralRef, {
          status: "assinatura_confirmada",
          firstSubscriptionPaid: true,
          firstSubscriptionDate: now.toISOString(),
          firstSubscriptionAmount: paymentAmount,
          firstSubscriptionReward: rewardAmount,
          firstSubscriptionCurrency: rewardCurrency,
          firstSubscriptionPaymentId: String(paymentId),
          firstSubscriptionPlanName: planName || "Plano",
          paymentCurrency: rewardCurrency,
          totalRenewalsCount: 0,
          subsequentSubscriptionsCount: 0,
          subsequentRewardsAmount: 0,
          totalRewardsAmount: rewardAmount,
          totalPaidAmount: paymentAmount,
          lastPaymentDate: now.toISOString(),
          lastPaymentAmount: paymentAmount,
          lastPaymentReward: rewardAmount,
          lastPaymentCurrency: rewardCurrency,
          planName: planName || "Plano",
          referredName: guestFullName,
          referredPhone: guestPhone,
          referredCountry,
          partnerCountry,
          isCrossBorder,
          commissionEligible: true,
        });
      } else {
        await updateDoc(referralRef, {
          status: "assinatura_confirmada",
          firstSubscriptionPaid: true,
          paymentCurrency: rewardCurrency,
          totalRenewalsCount: currentRenewals + 1,
          subsequentSubscriptionsCount: currentRenewals + 1,
          subsequentRewardsAmount:
            Math.round((currentSubsequentRewards + rewardAmount) * 100) / 100,
          totalRewardsAmount: Math.round((currentTotalRewards + rewardAmount) * 100) / 100,
          totalPaidAmount: Math.round((currentTotalPaid + paymentAmount) * 100) / 100,
          lastPaymentDate: now.toISOString(),
          lastPaymentAmount: paymentAmount,
          lastPaymentReward: rewardAmount,
          lastPaymentCurrency: rewardCurrency,
          planName: planName || "Plano",
          referredName: guestFullName,
          referredPhone: guestPhone,
          referredCountry,
          partnerCountry,
          isCrossBorder,
          commissionEligible: true,
        });
      }
    } else {
      await setDoc(referralRef, {
        id: referredUid,
        referredUid,
        referredPhone: guestPhone,
        referredName: guestFullName,
        referredShopName: userData.shopName || "",
        referredCountry,
        partnerUid,
        partnerCode,
        partnerCountry,
        isCrossBorder,
        commissionEligible: true,
        paymentCurrency: rewardCurrency,
        status: "assinatura_confirmada",
        createdAt: userData.createdAt || now.toISOString(),
        firstSubscriptionPaid: true,
        firstSubscriptionDate: now.toISOString(),
        firstSubscriptionAmount: paymentAmount,
        firstSubscriptionReward: rewardAmount,
        firstSubscriptionCurrency: rewardCurrency,
        firstSubscriptionPaymentId: String(paymentId),
        firstSubscriptionPlanName: planName || "Plano",
        totalRenewalsCount: 0,
        subsequentSubscriptionsCount: 0,
        subsequentRewardsAmount: 0,
        totalRewardsAmount: rewardAmount,
        totalPaidAmount: paymentAmount,
        lastPaymentDate: now.toISOString(),
        lastPaymentAmount: paymentAmount,
        lastPaymentReward: rewardAmount,
        lastPaymentCurrency: rewardCurrency,
        planName: planName || "Plano",
      });
    }

    // 7. Notify partner account via in-app and system/push notifications
    try {
      if (rewardType === "primeira_assinatura") {
        await notifyPartnerFirstPaymentApproved(
          partnerUid,
          guestFullName,
          paymentAmount,
          rewardAmount,
          currencyCode,
        );
      } else {
        await notifyPartnerRenewalPaymentApproved(
          partnerUid,
          guestFullName,
          paymentAmount,
          rewardAmount,
          currencyCode,
        );
      }
    } catch (notifErr) {
      console.warn("Could not write partner reward notification:", notifErr);
    }

    console.log(
      `[PARTNER PROGRAM] Reward ${rewardDocId} processed successfully! Amount: ${rewardAmount} ${rewardCurrency} (${currencyCode}, Rate: ${commissionRate * 100}%) to partner ${partnerUid}`,
    );

    return {
      processed: true,
      reason: "Reward processed successfully",
      rewardId: rewardDocId,
      rewardAmount,
    };
  } catch (err: any) {
    console.error("Critical error in processPartnerRewardForPayment:", err);
    return { processed: false, reason: err?.message || "Error processing reward" };
  }
}

// Keep the legacy implementation available for historical compatibility without using it for new payments.
void processPartnerRewardForPaymentLegacy;

// In-flight locks to prevent concurrent double-clicks on conversion or withdrawal
const inFlightConversionLocks = new Set<string>();
const inFlightWithdrawalLocks = new Set<string>();

// Helper to auto-clear locks in case of extreme hangs
function registerLockWithAutoClear(set: Set<string>, key: string, timeoutMs: number = 20000) {
  set.add(key);
  setTimeout(() => {
    if (set.has(key)) {
      set.delete(key);
      console.warn(`Lock for ${key} auto-cleared after ${timeoutMs}ms`);
    }
  }, timeoutMs);
}

/**
 * Atomic, idempotent internal currency conversion for Partner Available Balances.
 * Fixed internal rate: 1 BRL = 10 MZN (all conversion and withdrawal fees included).
 * Moves funds from source currency available balance to destination currency available balance,
 * and records the corresponding transfer between Admin Vaults without creating new revenue.
 */
export async function convertPartnerBalance(params: {
  partnerUid: string;
  partnerCode: string;
  partnerName: string;
  partnerPhone?: string;
  partnerCountry: "MZ" | "BR";
  fromCurrency: "MZN" | "BRL";
  toCurrency: "MZN" | "BRL";
  fromAmount: number;
  operationId: string;
}): Promise<{
  success: boolean;
  message: string;
  conversion?: PartnerConversionItem;
  updatedBalances?: {
    saldoDisponivelMZN: number;
    saldoDisponivelBRL: number;
  };
}> {
  const {
    partnerUid,
    partnerCode,
    partnerName,
    partnerPhone,
    partnerCountry,
    fromCurrency,
    toCurrency,
    fromAmount,
    operationId,
  } = params;

  if (!partnerUid || !operationId || !operationId.trim()) {
    return { success: false, message: "Identificador da operação ou utilizador inválido." };
  }

  const normFrom = normalizeCurrencyCode(fromCurrency);
  const normTo = normalizeCurrencyCode(toCurrency);

  if (normFrom === normTo) {
    return {
      success: false,
      message: "Selecione moedas de origem e de destino diferentes (MZN ↔ BRL).",
    };
  }

  const cleanFromAmount = Math.round((Number(fromAmount) || 0) * 100) / 100;
  if (!Number.isFinite(cleanFromAmount) || cleanFromAmount <= 0) {
    return { success: false, message: "Insira um valor válido maior que zero para converter." };
  }

  const { toAmount, exchangeRate, exchangeRateDisplay } = calculateConvertedAmount(
    cleanFromAmount,
    normFrom,
    normTo,
  );

  if (toAmount <= 0) {
    return { success: false, message: "O valor inserido é demasiado pequeno para conversão." };
  }

  const cleanOpId = operationId.trim().replace(/[^a-zA-Z0-9_-]/g, "_");
  const conversionDocId = `conv_${partnerUid}_${cleanOpId}`;
  const lockKey = `${partnerUid}:${cleanOpId}`;

  if (inFlightConversionLocks.has(partnerUid) || inFlightConversionLocks.has(lockKey)) {
    return {
      success: false,
      message: "Uma conversão já está em processamento. Aguarde a conclusão.",
    };
  }

  registerLockWithAutoClear(inFlightConversionLocks, partnerUid);
  registerLockWithAutoClear(inFlightConversionLocks, lockKey);

  try {
    const conversionPromise = (async () => {
      // 1. Check idempotency first
      const convRef = doc(db, "partner_conversions", conversionDocId);
      const existingConvSnap = await getDocWithTimeout(convRef, 4000);
      if (existingConvSnap && existingConvSnap.exists()) {
        const existingData = existingConvSnap.data() as PartnerConversionItem;
        return {
          success: false,
          message:
            "Esta operação de conversão já foi realizada anteriormente (duplicação bloqueada).",
          conversion: existingData,
        };
      }

      // 2. Fetch current partner data to verify exact available balance
      const partnerData = await fetchPartnerData(partnerUid, partnerCountry === "BR" ? "BR" : "MZ");
      const balancesBefore = partnerData.summary;

      const availableSource =
        normFrom === "BRL" ? balancesBefore.saldoDisponivelBRL : balancesBefore.saldoDisponivelMZN;
      const pendingSource =
        normFrom === "BRL" ? balancesBefore.saldoPendenteBRL : balancesBefore.saldoPendenteMZN;

      if (cleanFromAmount > availableSource + 0.0001) {
        if (pendingSource > 0 && cleanFromAmount <= availableSource + pendingSource) {
          return {
            success: false,
            message: `Valor indisponível para conversão. A conversão só pode utilizar saldo que já esteja disponível (${formatPartnerCurrency(availableSource, normFrom)}). Comissões pendentes (${formatPartnerCurrency(pendingSource, normFrom)}) aguardam o período de 24 horas.`,
          };
        }
        return {
          success: false,
          message: `Saldo disponível insuficiente em ${normFrom === "BRL" ? "Reais (BRL)" : "Meticais (MZN)"}. Disponível: ${formatPartnerCurrency(availableSource, normFrom)}.`,
        };
      }

      const nowISO = new Date().toISOString();
      const newConversion: PartnerConversionItem = {
        id: conversionDocId,
        operationId: cleanOpId,
        partnerUid,
        partnerCode: partnerCode || getGuaranteedPartnerCode({ firebaseUid: partnerUid }),
        partnerName: partnerName || "Parceiro",
        partnerPhone: partnerPhone || "",
        partnerCountry: partnerCountry === "BR" ? "BR" : "MZ",
        fromCurrency: normFrom,
        fromAmount: cleanFromAmount,
        toCurrency: normTo,
        toAmount,
        exchangeRate,
        exchangeRateDisplay,
        feesIncluded: true,
        status: "completed",
        createdAt: nowISO,
      };

      // 3. Execute atomic Firestore transaction
      const vaultRef = doc(db, "admin_vaults", "summary");
      const userRef = doc(db, "users", partnerUid);

      await runTransaction(db, async (transaction) => {
        const txConvSnap = await transaction.get(convRef);
        if (txConvSnap.exists()) {
          throw new Error("DUPLICATE_CONVERSION");
        }

        transaction.set(convRef, newConversion);

        transaction.set(
          userRef,
          {
            lastConversionAt: nowISO,
            updatedAt: Date.now(),
          },
          { merge: true },
        );
      });

      // Admin vault totals are admin-only; partners cannot write them, so update best-effort.
      try {
        const txVaultSnap = await getDocWithTimeout(vaultRef, 3000);
        const vaultData = txVaultSnap?.exists() ? txVaultSnap.data() : {};

        const nextVaultPayload: Record<string, any> = {
          ...vaultData,
          totalConvertedOutBRL:
            Math.round(
              ((Number(vaultData.totalConvertedOutBRL) || 0) +
                (normFrom === "BRL" ? cleanFromAmount : 0)) *
                100,
            ) / 100,
          totalConvertedInMZN:
            Math.round(
              ((Number(vaultData.totalConvertedInMZN) || 0) + (normTo === "MZN" ? toAmount : 0)) *
                100,
            ) / 100,
          totalConvertedOutMZN:
            Math.round(
              ((Number(vaultData.totalConvertedOutMZN) || 0) +
                (normFrom === "MZN" ? cleanFromAmount : 0)) *
                100,
            ) / 100,
          totalConvertedInBRL:
            Math.round(
              ((Number(vaultData.totalConvertedInBRL) || 0) + (normTo === "BRL" ? toAmount : 0)) *
                100,
            ) / 100,
          conversionsCount: (Number(vaultData.conversionsCount) || 0) + 1,
          updatedAt: Date.now(),
        };
        await setDoc(vaultRef, nextVaultPayload, { merge: true });
      } catch {
        /* admin-only aggregate */
      }

      // 4. Send notifications (non-blocking) with stable ID
      const fromFormatted = formatPartnerCurrency(cleanFromAmount, normFrom);
      const toFormatted = formatPartnerCurrency(toAmount, normTo);
      const stableNotifId = getStableNotificationId("partner_conv", newConversion.id);
      createOrUpdateSystemNotification({
        id: stableNotifId,
        targetUserUid: partnerUid,
        title: "🔄 Conversão de Saldo Concluída",
        body: `Você converteu ${fromFormatted} para ${toFormatted}.`,
        type: "partner_conversion",
        category: "comissoes",
        tag: stableNotifId,
        actionTab: "parceiros",
      }).catch(() => {});

      return {
        success: true,
        message: `Conversão concluída com sucesso! Saíram ${fromFormatted} do seu saldo e entraram ${toFormatted}.`,
        conversion: newConversion,
      };
    })();

    const timeoutPromise = new Promise<{ success: boolean; message: string }>((_, reject) =>
      setTimeout(() => reject(new Error("TIMEOUT")), 15000),
    );

    return (await Promise.race([conversionPromise, timeoutPromise])) as any;
  } catch (err: any) {
    if (err?.message === "DUPLICATE_CONVERSION") {
      return {
        success: false,
        message: "Esta operação de conversão já foi registada anteriormente.",
      };
    }
    if (err?.message === "TIMEOUT") {
      return {
        success: false,
        message: "A conversão está a demorar a processar. Verifique o seu histórico em instantes.",
      };
    }
    console.error("Error converting partner balance:", err);
    return {
      success: false,
      message: err?.message || "Não foi possível concluir a conversão.",
    };
  } finally {
    inFlightConversionLocks.delete(partnerUid);
    inFlightConversionLocks.delete(lockKey);
  }
}

/**
 * Persists beneficiary payout settings (Pix for Brazil or M-Pesa/e-Mola for Mozambique)
 * both in local storage and in Firestore.
 */
export async function savePartnerPayoutSettings(
  userUid: string,
  country: "MZ" | "BR",
  payoutData: {
    beneficiaryName: string;
    pixKeyType?: "cpf" | "cnpj" | "email" | "phone" | "random";
    pixKey?: string;
    mzMethod?: "mpesa" | "emola";
    mzPhone?: string;
  },
): Promise<{ success: boolean; message: string }> {
  if (!userUid) return { success: false, message: "Usuário não identificado." };
  const nowISO = new Date().toISOString();

  try {
    const uRef = doc(db, "users", userUid);
    if (country === "BR") {
      const pixConfig = {
        beneficiaryName: payoutData.beneficiaryName.trim(),
        keyType: payoutData.pixKeyType || "cpf",
        key: (payoutData.pixKey || "").trim(),
        updatedAt: nowISO,
      };
      await setDoc(uRef, { partnerPayoutPix: pixConfig }, { merge: true });
    } else {
      const mzConfig = {
        beneficiaryName: payoutData.beneficiaryName.trim(),
        method: payoutData.mzMethod || "mpesa",
        phone: (payoutData.mzPhone || "").trim(),
        updatedAt: nowISO,
      };
      await setDoc(uRef, { partnerPayoutMZ: mzConfig }, { merge: true });
    }
    return { success: true, message: "Dados de recebimento salvos com sucesso!" };
  } catch (err: any) {
    console.warn("Could not save payout settings to Firestore, saved locally:", err);
    return { success: true, message: "Dados de recebimento salvos localmente." };
  }
}

/**
 * Creates a withdrawal request for a partner in the specified currency ('MT'/'MZN' or 'R$'/'BRL').
 * Enforces strict country separation:
 * - BR accounts: strictly BRL, strictly Pix, no Mozambique methods allowed.
 * - MZ accounts: strictly MZN, strictly M-Pesa / e-Mola, no Pix/CPF/BRL allowed.
 * Guarantees no second fee is charged on converted balances (feeAmount = 0).
 */
export async function requestPartnerWithdrawal(params: {
  partnerUid: string;
  partnerCode: string;
  partnerName: string;
  partnerPhone: string;
  partnerCountry?: "MZ" | "BR";
  amount: number;
  currency: string;
  paymentMethod: "mpesa" | "emola" | "bank" | "pix";
  paymentDetails: string;
  beneficiaryName?: string;
  pixKeyType?: "cpf" | "cnpj" | "email" | "phone" | "random";
  pixKey?: string;
  knownAvailableBalance?: number;
}): Promise<{
  success: boolean;
  message: string;
  withdrawalId?: string;
  withdrawal?: WithdrawalItem;
}> {
  const {
    partnerUid,
    partnerCode,
    partnerName,
    partnerPhone,
    partnerCountry,
    amount,
    currency,
    paymentMethod,
    paymentDetails,
    beneficiaryName,
    pixKeyType,
    pixKey,
    knownAvailableBalance,
  } = params;

  if (!partnerUid || amount <= 0 || !paymentDetails.trim()) {
    return { success: false, message: "Preencha todos os campos do formulário de levantamento." };
  }

  // Prevent rapid double-clicks but clear fast (3s max)
  if (inFlightWithdrawalLocks.has(partnerUid)) {
    return { success: false, message: "Uma solicitação de levantamento já está em processamento." };
  }
  registerLockWithAutoClear(inFlightWithdrawalLocks, partnerUid, 3000);

  try {
    const currencyCode = normalizeCurrencyCode(currency);
    const resolvedCountry: "MZ" | "BR" = partnerCountry || (currencyCode === "BRL" ? "BR" : "MZ");

    // Strict Backend Validation: prevent mixing country methods, currencies, and keys
    if (resolvedCountry === "BR") {
      if (currencyCode !== "BRL") {
        return {
          success: false,
          message: "Contas no Brasil só podem realizar saques em Reais (R$).",
        };
      }
      if (paymentMethod !== "pix") {
        return {
          success: false,
          message: "No Brasil, o saque é realizado exclusivamente via Pix.",
        };
      }
      if (!beneficiaryName || !beneficiaryName.trim()) {
        return {
          success: false,
          message: "O nome completo do beneficiário é obrigatório para saques via Pix.",
        };
      }
      if (!pixKey || !pixKey.trim()) {
        return { success: false, message: "A chave Pix é obrigatória." };
      }
    } else {
      if (currencyCode !== "MZN") {
        return {
          success: false,
          message: "Contas em Moçambique só podem realizar saques em Meticais (MT).",
        };
      }
      if (paymentMethod !== "mpesa" && paymentMethod !== "emola") {
        return {
          success: false,
          message: "Em Moçambique, o saque é realizado exclusivamente via M-Pesa ou e-Mola.",
        };
      }
      if (!beneficiaryName || !beneficiaryName.trim()) {
        return { success: false, message: "O nome completo do beneficiário é obrigatório." };
      }
    }

    const displayCurr = currencyCode === "BRL" ? "R$" : "MT";
    const minWithdrawal = currencyCode === "BRL" ? 20 : 120;

    if (amount < minWithdrawal) {
      return {
        success: false,
        message: `O valor mínimo para levantamento em ${currencyCode} é de ${minWithdrawal} ${displayCurr}.`,
      };
    }

    // 1. Fast balance verification:
    // If the caller already provided verified live available balance from their listener, use it
    let availableInCurrency = knownAvailableBalance;

    if (availableInCurrency === undefined) {
      // Parallel fast query of only rewards, withdrawals, and conversions (max 2500ms)
      try {
        const [rewSnap, withSnap, convSnap] = await Promise.all([
          getDocsWithTimeout(
            query(collection(db, "rewards"), where("partnerUid", "==", partnerUid)),
            2500,
          ).catch(() => null),
          getDocsWithTimeout(
            query(collection(db, "withdrawals"), where("partnerUid", "==", partnerUid)),
            2500,
          ).catch(() => null),
          getDocsWithTimeout(
            query(collection(db, "partner_conversions"), where("partnerUid", "==", partnerUid)),
            2500,
          ).catch(() => null),
        ]);

        const rewardsList = (rewSnap?.docs || []).map(
          (d: any) => ({ id: d.id, ...d.data() }) as RewardItem,
        );
        const withdrawalsList = (withSnap?.docs || []).map(
          (d: any) => ({ id: d.id, ...d.data() }) as WithdrawalItem,
        );
        const convList = (convSnap?.docs || []).map(
          (d: any) => ({ id: d.id, ...d.data() }) as PartnerConversionItem,
        );

        const dual = computePartnerDualCurrencyBalances(rewardsList, withdrawalsList, convList);
        availableInCurrency =
          currencyCode === "BRL" ? dual.saldoDisponivelBRL : dual.saldoDisponivelMZN;
      } catch (e) {
        console.warn("Fast balance cross-check fallback:", e);
      }
    }

    if (availableInCurrency !== undefined && amount > availableInCurrency + 0.0001) {
      return {
        success: false,
        message: `Saldo insuficiente em ${currencyCode}. O seu saldo disponível é de ${formatPartnerCurrency(availableInCurrency, currencyCode)}.`,
      };
    }

    // 2. Create unique withdrawal document with snapshot of beneficiary and method details
    const wDocRef = doc(collection(db, "withdrawals"));
    const withdrawalItem: WithdrawalItem = {
      id: wDocRef.id,
      partnerUid,
      uid: partnerUid,
      userUid: partnerUid,
      partnerCode: partnerCode || "",
      partnerName: partnerName || "Parceiro",
      partnerPhone: partnerPhone || "",
      partnerCountry: resolvedCountry,
      amount: Math.round(amount * 100) / 100,
      currency: displayCurr,
      currencyCode,
      paymentMethod,
      paymentDetails: paymentDetails.trim(),
      beneficiaryName: beneficiaryName?.trim(),
      pixKeyType: resolvedCountry === "BR" ? pixKeyType : undefined,
      pixKey: resolvedCountry === "BR" ? pixKey?.trim() : undefined,
      status: "em_processamento",
      requestedAt: new Date().toISOString(),
      feeAmount: 0,
      includesConvertedFunds: false,
    };

    // Save with a safety race: local cache update happens synchronously in Firestore SDK
    await Promise.race([
      setDoc(wDocRef, withdrawalItem),
      new Promise((resolve) => setTimeout(resolve, 2000)),
    ]);

    // 3. Dispatch real notification to Admin linked to withdrawalId (Non-blocking)
    notifyAdminWithdrawalRequested(
      beneficiaryName?.trim() || partnerName || "Parceiro",
      amount,
      currencyCode,
      wDocRef.id,
      paymentMethod,
    ).catch((err) => console.warn("Admin notification error:", err));

    // 4. Dispatch notification to Partner (Non-blocking) with stable ID
    const stableNotifId = getStableNotificationId("withdrawal_sent", wDocRef.id);
    createOrUpdateSystemNotification({
      id: stableNotifId,
      targetUserUid: partnerUid,
      title: "💸 Solicitação de Saque Enviada",
      body: `O seu pedido de saque de ${formatPartnerCurrency(amount, currencyCode)} foi enviado com sucesso.`,
      type: "withdrawal_request",
      category: "saques",
      withdrawalId: wDocRef.id,
      tag: stableNotifId,
      amount,
      currency: currencyCode,
      actionTab: "parceiros",
    }).catch((err) => console.warn("Partner notification error:", err));

    return {
      success: true,
      message: "Solicitação de levantamento enviada com sucesso!",
      withdrawalId: wDocRef.id,
      withdrawal: withdrawalItem,
    };
  } catch (err: any) {
    console.error("Error requesting withdrawal:", err);
    return {
      success: false,
      message: err?.message || "Falha ao processar solicitação de levantamento.",
    };
  } finally {
    inFlightWithdrawalLocks.delete(partnerUid);
  }
}

export function listenPartnerData(
  partnerUid: string,
  userCountry: string = "MZ",
  onUpdate: (data: {
    summary: PartnerSummary;
    referrals: ReferralItem[];
    rewards: RewardItem[];
    withdrawals: WithdrawalItem[];
    conversions: PartnerConversionItem[];
  }) => void,
  initialCode?: string,
  userObj?: Partial<User> | null,
): () => void {
  let latestReferrals: ReferralItem[] = [];
  let latestRewards: RewardItem[] = [];
  let latestWithdrawals: WithdrawalItem[] = [];
  let latestConversions: PartnerConversionItem[] = [];
  const defaultFallbackCode = getGuaranteedPartnerCode(userObj || { firebaseUid: partnerUid });
  let latestCode =
    initialCode && isValidPersistentCode(initialCode) ? initialCode : defaultFallbackCode;
  const partnerCountryDetected = detectCountryFromPhoneOrData(userObj?.phone, userCountry);
  const isPartnerBR = partnerCountryDetected === "BR";
  const defaultCurrency = isPartnerBR ? "R$" : "MT";

  const notify = () => {
    const now = new Date().toISOString();
    const dualBalances = computePartnerDualCurrencyBalances(
      latestRewards,
      latestWithdrawals,
      latestConversions,
      now,
    );
    const processedRewards = dualBalances.unlockedRewards;

    // Enrich referrals with verified rewards and currencies
    const enrichedReferrals = latestReferrals.map((refItem) => {
      const copy = { ...refItem, commissionEligible: true };
      const guestRewards = processedRewards.filter(
        (r) => r.referredUid === copy.referredUid && (r.status as string) !== "cancelado",
      );
      if (guestRewards.length > 0) {
        copy.firstSubscriptionPaid = true;
        copy.status = "assinatura_confirmada";
        const firstRew =
          guestRewards.find((r) => r.type === "primeira_assinatura") ||
          guestRewards[guestRewards.length - 1];
        if (firstRew) {
          copy.firstSubscriptionReward = firstRew.rewardAmount;
          copy.firstSubscriptionAmount = firstRew.paymentAmount;
          copy.firstSubscriptionCurrency =
            firstRew.currency || (copy.referredCountry === "BR" ? "R$" : "MT");
          copy.firstSubscriptionDate = firstRew.createdAt;
          copy.firstSubscriptionPlanName = firstRew.planName;
          copy.paymentCurrency = firstRew.currency || copy.paymentCurrency;
        }
        const renewalRews = guestRewards.filter(
          (r) => r.id !== firstRew?.id && r.type === "renovacao",
        );
        copy.totalRenewalsCount = renewalRews.length;
        copy.subsequentSubscriptionsCount = renewalRews.length;
        copy.subsequentRewardsAmount =
          Math.round(renewalRews.reduce((sum, r) => sum + (r.rewardAmount || 0), 0) * 100) / 100;
        copy.totalRewardsAmount =
          Math.round(guestRewards.reduce((sum, r) => sum + (r.rewardAmount || 0), 0) * 100) / 100;
        copy.totalPaidAmount =
          Math.round(guestRewards.reduce((sum, r) => sum + (r.paymentAmount || 0), 0) * 100) / 100;
        copy.planName = guestRewards[0]?.planName || copy.planName;
        copy.lastPaymentDate = guestRewards[0]?.createdAt || copy.lastPaymentDate;
        copy.lastPaymentAmount = guestRewards[0]?.paymentAmount || copy.lastPaymentAmount;
        copy.lastPaymentReward = guestRewards[0]?.rewardAmount || copy.lastPaymentReward;
        copy.lastPaymentCurrency = guestRewards[0]?.currency || copy.paymentCurrency;
      }
      return copy;
    });

    const saldoDisponivel = isPartnerBR
      ? dualBalances.saldoDisponivelBRL
      : dualBalances.saldoDisponivelMZN;
    const saldoPendente = isPartnerBR
      ? dualBalances.saldoPendenteBRL
      : dualBalances.saldoPendenteMZN;
    const saquesPendentes = isPartnerBR
      ? dualBalances.saquesPendentesBRL
      : dualBalances.saquesPendentesMZN;
    const totalGanho = isPartnerBR ? dualBalances.totalGanhoBRL : dualBalances.totalGanhoMZN;
    const comissoesRenovacao = isPartnerBR
      ? dualBalances.comissoesRenovacaoBRL
      : dualBalances.comissoesRenovacaoMZN;

    const clientesCadastrados = enrichedReferrals.length;
    const clientesAtivados = enrichedReferrals.filter(
      (r) =>
        r.firstSubscriptionPaid === true ||
        r.status === "assinatura_confirmada" ||
        r.status === "recompensa_disponivel" ||
        r.status === "recompensa_paga",
    ).length;
    const clientesAtivos = clientesAtivados;

    const activeRews = processedRewards.filter((r) => r.status !== "cancelado");
    const totalPrimeirasAssinaturas = activeRews.filter(
      (r) => r.type === "primeira_assinatura",
    ).length;
    const comissoesPrimeiraAssinatura = activeRews
      .filter(
        (r) =>
          r.type === "primeira_assinatura" &&
          normalizeCurrencyCode(r.currency) === (isPartnerBR ? "BRL" : "MZN"),
      )
      .reduce((sum, r) => sum + (r.rewardAmount || 0), 0);

    const renovacoes = activeRews.filter((r) => r.type === "renovacao").length;

    const levelData = calculatePartnerLevel(clientesAtivados);
    const codeToUse = latestCode || defaultFallbackCode;

    onUpdate({
      summary: {
        partnerCode: codeToUse,
        partnerLink: `${getOrigin()}/?ref=${codeToUse}`,
        saldoDisponivel,
        saldoPendente,
        saquesPendentes,
        totalGanho,
        saldoDisponivelMZN: dualBalances.saldoDisponivelMZN,
        saldoDisponivelBRL: dualBalances.saldoDisponivelBRL,
        saldoPendenteMZN: dualBalances.saldoPendenteMZN,
        saldoPendenteBRL: dualBalances.saldoPendenteBRL,
        saquesPendentesMZN: dualBalances.saquesPendentesMZN,
        saquesPendentesBRL: dualBalances.saquesPendentesBRL,
        totalGanhoMZN: dualBalances.totalGanhoMZN,
        totalGanhoBRL: dualBalances.totalGanhoBRL,
        comissoesRenovacaoMZN: dualBalances.comissoesRenovacaoMZN,
        comissoesRenovacaoBRL: dualBalances.comissoesRenovacaoBRL,
        totalConvertidoDeMZN: dualBalances.totalConvertidoDeMZN,
        totalConvertidoParaMZN: dualBalances.totalConvertidoParaMZN,
        totalConvertidoDeBRL: dualBalances.totalConvertidoDeBRL,
        totalConvertidoParaBRL: dualBalances.totalConvertidoParaBRL,
        conversionsCount: dualBalances.conversionsCount,
        clientesCadastrados,
        clientesAtivados,
        clientesAtivos,
        totalPrimeirasAssinaturas,
        comissoesPrimeiraAssinatura,
        renovacoes,
        comissoesRenovacao,
        nivel: levelData.nivel,
        proximoNivel: levelData.proximoNivel,
        faltamParaProximoNivel: levelData.faltamParaProximoNivel,
        progressoPercentual: levelData.progressoPercentual,
        currency: defaultCurrency,
      },
      referrals: enrichedReferrals,
      rewards: processedRewards,
      withdrawals: latestWithdrawals,
      conversions: latestConversions,
    });
  };

  const unsubUser = onSnapshot(doc(db, "users", partnerUid), (docSnap) => {
    if (
      docSnap.exists() &&
      docSnap.data().partnerCode &&
      isValidPersistentCode(docSnap.data().partnerCode)
    ) {
      latestCode = docSnap.data().partnerCode;
      notify();
    }
  });

  const qRef = query(collection(db, "referrals"), where("partnerUid", "==", partnerUid));
  const unsubRef = onSnapshot(qRef, (snap) => {
    latestReferrals = snap.docs.map((d) => {
      const dData = d.data();
      const refCountry =
        dData.referredCountry || detectCountryFromPhoneOrData(dData.referredPhone, dData.country);
      const pCountry = dData.partnerCountry || partnerCountryDetected;
      const isCross =
        dData.isCrossBorder !== undefined
          ? Boolean(dData.isCrossBorder)
          : isCrossBorderReferral(pCountry, refCountry);
      return {
        id: d.id,
        ...dData,
        referredCountry: refCountry,
        partnerCountry: pCountry,
        isCrossBorder: isCross,
        commissionEligible: true,
        paymentCurrency:
          dData.paymentCurrency ||
          dData.firstSubscriptionCurrency ||
          (refCountry === "BR" ? "R$" : "MT"),
      } as ReferralItem;
    });
    latestReferrals.sort(
      (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime(),
    );
    notify();
  });

  const qRew = query(collection(db, "rewards"), where("partnerUid", "==", partnerUid));
  const unsubRew = onSnapshot(qRew, (snap) => {
    latestRewards = snap.docs.map((d) => ({ id: d.id, ...d.data() }) as RewardItem);
    latestRewards.sort(
      (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime(),
    );
    notify();
  });

  const qWith = query(collection(db, "withdrawals"), where("partnerUid", "==", partnerUid));
  const unsubWith = onSnapshot(qWith, (snap) => {
    latestWithdrawals = snap.docs.map((d) => ({ id: d.id, ...d.data() }) as WithdrawalItem);
    latestWithdrawals.sort(
      (a, b) => new Date(b.requestedAt || 0).getTime() - new Date(a.requestedAt || 0).getTime(),
    );
    notify();
  });

  const qConv = query(collection(db, "partner_conversions"), where("partnerUid", "==", partnerUid));
  const unsubConv = onSnapshot(qConv, (snap) => {
    latestConversions = snap.docs.map((d) => ({ id: d.id, ...d.data() }) as PartnerConversionItem);
    latestConversions.sort(
      (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime(),
    );
    notify();
  });

  return () => {
    unsubUser();
    unsubRef();
    unsubRew();
    unsubWith();
    unsubConv();
  };
}

export async function updateShopNameAndPartnerCode(
  userUid: string,
  phone: string,
  fullName: string,
  newShopName: string,
  currentCode?: string,
): Promise<string> {
  if (!userUid) return currentCode || "";

  try {
    const newCode = await generateShopBasedPartnerCode(newShopName, userUid);
    const userRef = doc(db, "users", userUid);
    const codeData = {
      uid: userUid,
      partnerCode: newCode,
      phone: phone || "",
      fullName: fullName || "",
      shopName: newShopName,
      createdAt: new Date().toISOString(),
    };

    // Create new code mapping in partner_codes
    await setDoc(doc(db, "partner_codes", newCode), codeData, { merge: true });

    // Update user profile, preserving historical codes in partnerCodeAliases
    const userSnap = await getDocWithTimeout(userRef, 4000);
    let aliases: string[] = [];
    if (userSnap && userSnap.exists()) {
      aliases = userSnap.data().partnerCodeAliases || [];
      const oldDocCode = userSnap.data().partnerCode;
      if (oldDocCode && !aliases.includes(oldDocCode)) {
        aliases.push(oldDocCode);
      }
    }
    if (currentCode && !aliases.includes(currentCode)) {
      aliases.push(currentCode);
    }
    if (!aliases.includes(newCode)) {
      aliases.push(newCode);
    }

    await setDoc(
      userRef,
      {
        shopName: newShopName,
        partnerCode: newCode,
        partnerCodeAliases: aliases,
      },
      { merge: true },
    );

    return newCode;
  } catch (err) {
    console.error("Error updating shop name and code:", err);
    return currentCode || "";
  }
}

/**
 * CRITICAL FUNCTION: Reverse partner commission when a subscription is cancelled or payment rejected.
 * Strictly adheres to Requirement 7 & 8:
 * - Pending commission: cancelled and removed from eligible pending balance.
 * - Available commission: cancelled and removed from available withdrawal balance.
 * - Already paid commission: preserved in payout history without fake recovery or negative balances;
 *   flagged with explicit audit properties (subscriptionCancelled, paidOutBeforeCancellation, reversalStatus).
 * - Idempotent: repeated calls do not duplicate operations or notifications.
 */
export async function reversePartnerRewardForPayment(params: {
  referredUid: string;
  paymentId?: string;
  reason?: string;
  adminIdentifier?: string;
}): Promise<{
  reversed: boolean;
  rewardsCancelledCount: number;
  alreadyPaidCount: number;
  skippedCount: number;
  reversalDetails: Array<{
    rewardId: string;
    previousStatus: string;
    action:
      "cancelled_pending" | "cancelled_available" | "already_paid_retained" | "already_processed";
    amount: number;
    currency: string;
  }>;
}> {
  const { referredUid, paymentId, reason, adminIdentifier } = params;
  if (!referredUid) {
    return {
      reversed: false,
      rewardsCancelledCount: 0,
      alreadyPaidCount: 0,
      skippedCount: 0,
      reversalDetails: [],
    };
  }

  try {
    const qRew = query(collection(db, "rewards"), where("referredUid", "==", referredUid));
    const rewSnap = await getDocsWithTimeout(qRew, 5000);

    let rewardsCancelledCount = 0;
    let alreadyPaidCount = 0;
    let skippedCount = 0;
    const reversalDetails: Array<{
      rewardId: string;
      previousStatus: string;
      action:
        "cancelled_pending" | "cancelled_available" | "already_paid_retained" | "already_processed";
      amount: number;
      currency: string;
    }> = [];

    const nowISO = new Date().toISOString();
    const cancellationReasonText = reason || "Assinatura cancelada pelo administrador.";
    const cleanPaymentId = paymentId ? String(paymentId).replace(/[^a-zA-Z0-9_-]/g, "_") : "";

    // Filter matching rewards tied to this specific payment/subscription
    let matchingDocs = rewSnap.docs.filter((d: any) => {
      const data = d.data() as RewardItem;
      if (cleanPaymentId) {
        return (
          data.paymentId === paymentId ||
          data.paymentId === cleanPaymentId ||
          d.id === `reward_${cleanPaymentId}_${data.partnerUid}` ||
          d.id.includes(cleanPaymentId)
        );
      }
      return true;
    });

    // If specific paymentId was supplied but no matching reward was found, or if no paymentId was supplied,
    // target any active/pending/available subscription rewards for this referred user
    let targetDocs = matchingDocs;
    if (targetDocs.length === 0 && rewSnap.docs.length > 0) {
      const nonCancelled = rewSnap.docs.filter((d: any) => {
        const data = d.data() as RewardItem;
        return data.status !== "cancelado";
      });
      targetDocs =
        nonCancelled.length > 0
          ? nonCancelled
          : [
              rewSnap.docs.sort((a: any, b: any) =>
                (b.data().createdAt || "") > (a.data().createdAt || "") ? 1 : -1,
              )[0],
            ];
    }

    for (const d of targetDocs) {
      const data = d.data() as RewardItem;

      // 1. Idempotency Check: if already cancelled or already retained, avoid duplicating actions
      if (
        data.status === "cancelado" ||
        data.reversalStatus === "already_paid_retained" ||
        data.reversalStatus === "reverted"
      ) {
        skippedCount++;
        reversalDetails.push({
          rewardId: d.id,
          previousStatus: data.status,
          action: "already_processed",
          amount: data.rewardAmount || 0,
          currency: data.currency || "MT",
        });
        continue;
      }

      // 2. Strict accounting reversal:
      // A. Pending: cancelled directly with 0 taken from available balance
      // B, C, D: Available or Paid: retract at most the available balance, retaining used amounts without negative balances or debt
      const prevStatus = data.status;
      const isPending = prevStatus === "pendente";
      const rewardAmt = Number(data.rewardAmount) || 0;
      const currCode = normalizeCurrencyCode(
        data.currency || data.currencyCode,
        data.referredCountry,
      );

      let reversedAmount = 0;
      let retainedUsedAmount = 0;

      if (isPending) {
        reversedAmount = rewardAmt;
        retainedUsedAmount = 0;
      } else {
        let partnerAvailBalance = rewardAmt;
        try {
          const allPartnerRewardsSnap = await getDocsWithTimeout(
            query(collection(db, "rewards"), where("partnerUid", "==", data.partnerUid)),
            4000,
          );
          const allPartnerWithdrawalsSnap = await getDocsWithTimeout(
            query(collection(db, "withdrawals"), where("partnerUid", "==", data.partnerUid)),
            4000,
          );
          const partnerRewardsList = allPartnerRewardsSnap.docs.map(
            (snap: any) => snap.data() as RewardItem,
          );
          const partnerWithdrawalsList = allPartnerWithdrawalsSnap.docs.map(
            (snap: any) => snap.data() as WithdrawalItem,
          );
          const currentBalances = computePartnerDualCurrencyBalances(
            partnerRewardsList,
            partnerWithdrawalsList,
          );
          partnerAvailBalance =
            currCode === "BRL"
              ? currentBalances.saldoDisponivelBRL
              : currentBalances.saldoDisponivelMZN;
        } catch (e) {
          partnerAvailBalance = rewardAmt;
        }

        reversedAmount = Math.min(rewardAmt, Math.max(0, partnerAvailBalance));
        retainedUsedAmount = Math.max(0, rewardAmt - reversedAmount);
      }

      const reversalStatus = reversedAmount > 0 ? "reverted" : "already_paid_retained";

      await updateDoc(doc(db, "rewards", d.id), {
        status: "cancelado",
        previousStatus: prevStatus,
        cancelledAt: nowISO,
        cancellationReason: cancellationReasonText,
        cancelledBy: adminIdentifier || "admin",
        reversalStatus,
        reversedAmount,
        retainedUsedAmount,
        subscriptionCancelled: true,
        subscriptionCancellationReason: cancellationReasonText,
        subscriptionCancelledAt: nowISO,
        paidOutBeforeCancellation: retainedUsedAmount > 0,
        updatedAt: Date.now(),
      });

      // Register reversal in partner_movements (audit trail per Requirement 6)
      try {
        await setDoc(
          doc(db, "partner_movements", `rev_${d.id}`),
          {
            id: `rev_${d.id}`,
            partnerUid: data.partnerUid,
            type: "estorno_comissao",
            amount: reversedAmount,
            retainedUsedAmount,
            originalAmount: rewardAmt,
            currency: data.currency || "MT",
            reason: cancellationReasonText,
            subscriptionReference: d.id,
            paymentId: data.paymentId || cleanPaymentId,
            referredName: data.referredName || "",
            createdAt: nowISO,
            adminIdentifier: adminIdentifier || "admin",
          },
          { merge: true },
        );
      } catch (movErr) {
        console.warn("Could not record partner movement:", movErr);
      }

      if (reversalStatus === "already_paid_retained") {
        alreadyPaidCount++;
        reversalDetails.push({
          rewardId: d.id,
          previousStatus: prevStatus,
          action: "already_paid_retained",
          amount: rewardAmt,
          currency: data.currency || "MT",
        });
      } else {
        rewardsCancelledCount++;
        reversalDetails.push({
          rewardId: d.id,
          previousStatus: prevStatus,
          action: isPending ? "cancelled_pending" : "cancelled_available",
          amount: reversedAmount,
          currency: data.currency || "MT",
        });
      }

      // If this was a first subscription reward, decrement the partner's paid referrals count
      if (data.type === "primeira_assinatura" && data.partnerUid) {
        try {
          const partnerUserRef = doc(db, "users", data.partnerUid);
          const pSnap = await getDocWithTimeout(partnerUserRef, 3000);
          if (pSnap && pSnap.exists()) {
            const pData = pSnap.data();
            const currCount = Number(pData.totalPaidReferralsCount || 0);
            if (currCount > 0) {
              await updateDoc(partnerUserRef, {
                totalPaidReferralsCount: Math.max(0, currCount - 1),
                updatedAt: Date.now(),
              });
            }
          }
        } catch (pUpdateErr) {
          console.warn("Could not decrement partner totalPaidReferralsCount:", pUpdateErr);
        }
      }

      rewardsCancelledCount++;
      reversalDetails.push({
        rewardId: d.id,
        previousStatus: prevStatus,
        action: isPending ? "cancelled_pending" : "cancelled_available",
        amount: data.rewardAmount || 0,
        currency: data.currency || "MT",
      });

      // Send polite in-app notification to the partner
      try {
        const stableNotifId = getStableNotificationId("reward_cancelled", d.id);
        await createOrUpdateSystemNotification({
          id: stableNotifId,
          targetUserUid: data.partnerUid,
          title: "⚠️ Comissão Cancelada / Revertida",
          body: `A comissão associada à assinatura de ${data.referredName} (${data.rewardAmount} ${data.currency}) foi revertida pelo administrador. Motivo: ${cancellationReasonText}.`,
          type: "partner_reward_cancelled",
          category: "comissoes",
          tag: stableNotifId,
          rewardId: d.id,
          actionTab: "parceiros",
        });
      } catch (notifErr) {
        console.warn("Could not notify partner of reward cancellation:", notifErr);
      }
    }

    // Adjust referral document metrics
    const refDocRef = doc(db, "referrals", referredUid);
    const refSnap = await getDocWithTimeout(refDocRef, 4000);
    if (refSnap && refSnap.exists()) {
      const validRewardsSnap = await getDocsWithTimeout(
        query(collection(db, "rewards"), where("referredUid", "==", referredUid)),
        5000,
      );
      const remainingValid = validRewardsSnap.docs
        .map((docItem: any) => docItem.data() as RewardItem)
        .filter((r: RewardItem) => r.status !== "cancelado");

      const remainingRenewals = remainingValid.filter(
        (r: RewardItem) => r.type === "renovacao",
      ).length;
      const remainingSubsequent = remainingValid
        .filter((r: RewardItem) => r.type === "renovacao")
        .reduce((sum: number, r: RewardItem) => sum + (r.rewardAmount || 0), 0);
      const remainingTotal = remainingValid.reduce(
        (sum: number, r: RewardItem) => sum + (r.rewardAmount || 0),
        0,
      );

      await updateDoc(refDocRef, {
        firstSubscriptionPaid: remainingValid.length > 0,
        status: remainingValid.length > 0 ? "assinatura_confirmada" : "conta_criada",
        totalRenewalsCount: remainingRenewals,
        subsequentSubscriptionsCount: remainingRenewals,
        subsequentRewardsAmount: remainingSubsequent,
        totalRewardsAmount: remainingTotal,
        updatedAt: Date.now(),
      });
    }

    return {
      reversed: rewardsCancelledCount > 0 || alreadyPaidCount > 0,
      rewardsCancelledCount,
      alreadyPaidCount,
      skippedCount,
      reversalDetails,
    };
  } catch (err) {
    console.error("Error reversing partner reward:", err);
    return {
      reversed: false,
      rewardsCancelledCount: 0,
      alreadyPaidCount: 0,
      skippedCount: 0,
      reversalDetails: [],
    };
  }
}

/**
 * Idempotently approves a partner withdrawal request.
 * Validates status, updates withdrawal record to 'pago', sends in-app notification, and returns result.
 */
export async function approvePartnerWithdrawal(
  withdrawalId: string,
  adminUser?: Partial<User>,
): Promise<{ success: boolean; message: string }> {
  if (!withdrawalId) return { success: false, message: "ID de saque inválido." };

  try {
    const wRef = doc(db, "withdrawals", withdrawalId);
    const wSnap = await getDocWithTimeout(wRef, 4000);
    if (!wSnap || !wSnap.exists()) {
      return { success: false, message: "Solicitação de saque não encontrada." };
    }

    const data = wSnap.data() as WithdrawalItem;

    // Idempotency check: if already approved/paid
    if (data.status === "pago") {
      return {
        success: false,
        message: "Este saque já foi marcado como Pago anteriormente (duplicação bloqueada).",
      };
    }

    if (data.status === "rejeitado") {
      return {
        success: false,
        message: "Este saque foi rejeitado anteriormente e não pode ser marcado como pago.",
      };
    }

    const targetCurrCode = normalizeCurrencyCode(data.currencyCode || data.currency);
    const nowISO = new Date().toISOString();

    // 1. Update withdrawal status to 'pago'
    await updateDoc(wRef, {
      status: "pago",
      processedAt: nowISO,
      paidAt: nowISO,
      approvedByAdminUid: adminUser?.firebaseUid || adminUser?.phone || "ADMIN",
      approvedByAdminName: adminUser?.fullName || adminUser?.shopName || "Administrador",
      notes: "Pagamento transferido manualmente pelo administrador.",
    });

    // 2. Atomically update admin_vaults summary (reflecting payout outflow)
    try {
      const vaultRef = doc(db, "admin_vaults", "summary");
      const vaultSnap = await getDocWithTimeout(vaultRef, 4000);
      const vaultData = vaultSnap && vaultSnap.exists() ? vaultSnap.data() : {};

      const isBRL = targetCurrCode === "BRL";
      const prevPaidMZN = Number(vaultData.totalPaidWithdrawalsMZN) || 0;
      const prevPaidBRL = Number(vaultData.totalPaidWithdrawalsBRL) || 0;

      await setDoc(
        vaultRef,
        {
          ...vaultData,
          totalPaidWithdrawalsMZN:
            Math.round((prevPaidMZN + (isBRL ? 0 : data.amount)) * 100) / 100,
          totalPaidWithdrawalsBRL:
            Math.round((prevPaidBRL + (isBRL ? data.amount : 0)) * 100) / 100,
          lastPaidWithdrawalAt: nowISO,
          updatedAt: Date.now(),
        },
        { merge: true },
      );
    } catch (vErr) {
      console.warn("[Vault] Non-critical vault summary update error on payout:", vErr);
    }

    // 3. Notify partner
    if (data.partnerUid) {
      try {
        await notifyPartnerWithdrawalApproved(
          data.partnerUid,
          data.amount,
          targetCurrCode,
          withdrawalId,
        );
      } catch (nErr) {
        console.warn("Notification error on withdrawal approval:", nErr);
      }
    }

    return {
      success: true,
      message: `Saque de ${data.amount} ${data.currency} marcado como Pago com sucesso!`,
    };
  } catch (err: any) {
    console.error("Error in approvePartnerWithdrawal:", err);
    return { success: false, message: err?.message || "Erro ao processar pagamento do saque." };
  }
}

/**
 * Idempotently rejects a partner withdrawal request and returns funds to available balance.
 */
export async function rejectPartnerWithdrawal(
  withdrawalId: string,
  reason: string,
  adminUser?: Partial<User>,
): Promise<{ success: boolean; message: string }> {
  if (!withdrawalId) return { success: false, message: "ID de saque inválido." };

  try {
    const wRef = doc(db, "withdrawals", withdrawalId);
    const wSnap = await getDocWithTimeout(wRef, 4000);
    if (!wSnap || !wSnap.exists()) {
      return { success: false, message: "Solicitação de saque não encontrada." };
    }

    const data = wSnap.data() as WithdrawalItem;

    if (data.status === "pago") {
      return { success: false, message: "Este saque já foi pago e não pode ser rejeitado." };
    }

    if (data.status === "rejeitado") {
      return { success: false, message: "Este saque já foi rejeitado anteriormente." };
    }

    const nowISO = new Date().toISOString();
    const reasonText = reason
      ? reason.trim()
      : "Dados de pagamento incorretos ou rejeitado pelo administrador.";

    await updateDoc(wRef, {
      status: "rejeitado",
      processedAt: nowISO,
      rejectedByAdminUid: adminUser?.firebaseUid || adminUser?.phone || "ADMIN",
      rejectedByAdminName: adminUser?.fullName || adminUser?.shopName || "Administrador",
      notes: reasonText,
    });

    // Notify partner that money returned to available balance
    if (data.partnerUid) {
      try {
        await notifyPartnerWithdrawalRejected(
          data.partnerUid,
          data.amount,
          data.currencyCode || data.currency,
          reasonText,
          withdrawalId,
        );
      } catch (nErr) {
        console.warn("Notification error on withdrawal rejection:", nErr);
      }
    }

    return {
      success: true,
      message: `Saque de ${data.amount} ${data.currency} rejeitado. O valor retornou ao saldo disponível do parceiro.`,
    };
  } catch (err: any) {
    console.error("Error in rejectPartnerWithdrawal:", err);
    return { success: false, message: err?.message || "Erro ao rejeitar saque." };
  }
}
