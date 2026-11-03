import { temporaryAccess } from "../lib/manualPayment";
import { doc } from "@/app/shims/firestore";
import { db, getDocWithTimeout } from "../firebase";
import { calculatePlanExpiryDate, calculateRenewalExpiry, isAdmin } from "./subscriptionService";

export { calculateRenewalExpiry };

export interface PlanDefinition {
  id: string;
  name: string;
  priceMZ: number;
  priceBR: number;
  durationMonths: number;
  durationDays?: number;
  maxBancas: number;
  maxMembers: number;
  maxSellersPerBanca?: number;
}

export const PLANS_REGISTRY: Record<string, PlanDefinition> = {
  none: {
    id: "none",
    name: "Sem Plano Ativo",
    priceMZ: 0,
    priceBR: 0,
    durationMonths: 0,
    maxBancas: 1,
    maxMembers: 0,
  },
  teste: {
    id: "teste",
    name: "Plano Teste (7 dias)",
    priceMZ: 15,
    priceBR: 2.97,
    durationMonths: 0,
    durationDays: 7,
    maxBancas: 1,
    maxMembers: 0,
  },
  mensal: {
    id: "mensal",
    name: "Plano Mensal (1 mês)",
    priceMZ: 100,
    priceBR: 19.9,
    durationMonths: 1,
    durationDays: 30,
    maxBancas: 1,
    maxMembers: 0,
  },
  trimestral: {
    id: "trimestral",
    name: "Plano Trimestral (3 meses)",
    priceMZ: 270,
    priceBR: 49.9,
    durationMonths: 3,
    durationDays: 90,
    maxBancas: 1,
    maxMembers: 3,
  },
  semestral: {
    id: "semestral",
    name: "Plano Semestral (6 meses)",
    priceMZ: 500,
    priceBR: 89.9,
    durationMonths: 6,
    durationDays: 180,
    maxBancas: 2,
    maxMembers: 5,
  },
  anual: {
    id: "anual",
    name: "Plano Anual (12 meses)",
    priceMZ: 900,
    priceBR: 159.9,
    durationMonths: 12,
    durationDays: 365,
    maxBancas: 4,
    maxMembers: 4,
    maxSellersPerBanca: 1,
  },
  bianual: {
    id: "bianual",
    name: "Plano 2 Anos (24 meses)",
    priceMZ: 1500,
    priceBR: 279.9,
    durationMonths: 24,
    durationDays: 730,
    maxBancas: 6,
    maxMembers: 15,
    maxSellersPerBanca: 3,
  },
};

export const getPlanDetails = (planId: string | undefined | null): PlanDefinition => {
  if (!planId) return PLANS_REGISTRY.none;
  const normalized = planId.toLowerCase().replace("plano_", "").trim();
  if (["none", "sem plano", "null", "undefined", ""].includes(normalized))
    return PLANS_REGISTRY.none;
  if (["teste", "test", "trial", "semanal", "7", "7dias", "7_dias"].includes(normalized))
    return PLANS_REGISTRY.teste;
  if (["mensal", "monthly", "1", "1_mes", "1mes"].includes(normalized))
    return PLANS_REGISTRY.mensal;
  if (["trimestral", "quarterly", "3", "3_meses", "3meses", "tri"].includes(normalized))
    return PLANS_REGISTRY.trimestral;
  if (
    ["semestral", "semiannual", "half_year", "6", "6_meses", "6meses", "sem"].includes(normalized)
  )
    return PLANS_REGISTRY.semestral;
  if (["anual", "annual", "12", "12_meses", "12meses", "1_ano", "1ano"].includes(normalized))
    return PLANS_REGISTRY.anual;
  if (
    [
      "bianual",
      "dois_anos",
      "2years",
      "two_years",
      "2_anos",
      "biennial",
      "2anos",
      "dois anos",
      "24",
      "24_meses",
    ].includes(normalized)
  )
    return PLANS_REGISTRY.bianual;
  return PLANS_REGISTRY.none;
};

export type NormalizedPlan =
  "TESTE" | "MENSAL" | "TRIMESTRAL" | "SEMESTRAL" | "ANUAL" | "DOIS_ANOS";

export const normalizePlan = (plan: string | undefined | null): NormalizedPlan | null => {
  if (!plan) return null;
  const p = plan.toLowerCase().replace("plano_", "").trim();
  if (["none", "sem plano", "null", "undefined", ""].includes(p)) return null;
  if (["test", "trial", "weekly", "semanal", "7days", "teste", "7"].includes(p)) return "TESTE";
  if (["monthly", "mensal", "1", "1_mes", "1mes"].includes(p)) return "MENSAL";
  if (["trimestral", "quarterly", "3", "3_meses", "3meses"].includes(p)) return "TRIMESTRAL";
  if (["semestral", "semiannual", "half_year", "6", "6_meses", "6meses"].includes(p))
    return "SEMESTRAL";
  if (["annual", "anual", "12", "12_meses", "12meses", "1_ano", "1ano"].includes(p)) return "ANUAL";
  if (
    [
      "two_years",
      "biennial",
      "bianual",
      "2years",
      "2 anos",
      "2_anos",
      "dois_anos",
      "2anos",
      "24",
    ].includes(p)
  )
    return "DOIS_ANOS";
  return null;
};

export interface CountryPlanCard {
  id: string;
  name: string;
  durationLabel: string;
  durationMonths: number;
  durationDays?: number;
  price: number;
  currency: string;
  maxBancas?: number;
  maxMembers?: number;
  maxSellersPerBanca?: number;
  highlightBadge?: string;
  highlightBadgeClass?: string;
  isRecommended?: boolean;
  isBestValue?: boolean;
  cardBorderClass?: string;
  buttonClass?: string;
  description: string;
  features: string[];
}

export function calculateAvgMonthlyCost(
  price: number,
  durationMonths: number,
  currency: string = "R$",
): string {
  if (!durationMonths || durationMonths <= 0) durationMonths = 1;
  const avg = price / durationMonths;
  const formatted = avg.toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  if (currency === "R$" || currency === "BRL") {
    return `≈ R$ ${formatted} por mês`;
  }
  return `≈ ${formatted} MT/mês`;
}

export function getCountryPlans(country: "MZ" | "BR", customConfig?: any): CountryPlanCard[] {
  if (country === "MZ") {
    // FORCE official MZ prices, completely ignoring any old overrides from DB
    const trimestralPrice = 270;
    const semestralPrice = 500;
    const anualPrice = 900;
    const bianualPrice = 1500;

    const mzPlans = [
      {
        id: "dois_anos",
        name: "Plano 2 Anos",
        durationLabel: "2 Anos (730 dias)",
        durationMonths: 24,
        durationDays: 730,
        price: bianualPrice,
        currency: "MT",
        highlightBadge: "Mais Recomendado (Pacote Completo)",
        highlightBadgeClass: "bg-gradient-to-r from-[#F97316] to-[#EA580C] text-white",
        isRecommended: true,
        cardBorderClass: "border-2 border-[#F97316]",
        buttonClass: "bg-[#F97316] hover:bg-[#EA580C] text-white",
        description: "Pacote completo para escalar e gerir múltiplos negócios.",
        features: [
          "Até 6 bancas no total (principal + 5 adicionais)",
          "Até 15 funcionários no total",
          "Máximo 3 funcionários por banca",
          "730 dias (2 anos) de licença garantida",
          "Funcionamento offline & sincronização",
          "Suporte prioritário VIP",
        ],
      },
      {
        id: "anual",
        name: "Plano Anual",
        durationLabel: "12 Meses (365 dias)",
        durationMonths: 12,
        durationDays: 365,
        price: anualPrice,
        currency: "MT",
        highlightBadge: "Recomendado",
        highlightBadgeClass: "bg-emerald-600 text-white",
        isBestValue: true,
        cardBorderClass: "border-2 border-emerald-500",
        buttonClass: "bg-emerald-600 hover:bg-emerald-700 text-white",
        description: "Gestão completa com suporte a equipa e várias bancas.",
        features: [
          "Até 4 bancas no total (principal + 3 adicionais)",
          "Até 4 funcionários no total",
          "Máximo 1 funcionário por banca",
          "365 dias (12 meses) de licença",
          "Gestão de equipa",
          "Funcionamento offline & sincronização",
          "Suporte dedicado",
        ],
      },
      {
        id: "semestral",
        name: "Plano Semestral",
        durationLabel: "6 Meses (180 dias)",
        durationMonths: 6,
        durationDays: 180,
        price: semestralPrice,
        currency: "MT",
        highlightBadge: "Mais Liberdade",
        highlightBadgeClass: "bg-blue-600 text-white",
        description: "6 meses de uso contínuo com expansão para 2 bancas.",
        buttonClass: "bg-neutral-900 hover:bg-neutral-800 text-white",
        features: [
          "Até 2 bancas na mesma conta",
          "Até 5 membros convidados",
          "180 dias (6 meses) de licença",
          "Gestão de equipa",
          "Funcionamento offline & sincronização",
          "Suporte",
        ],
      },
      {
        id: "trimestral",
        name: "Plano Trimestral",
        durationLabel: "3 Meses (90 dias)",
        durationMonths: 3,
        durationDays: 90,
        price: trimestralPrice,
        currency: "MT",
        highlightBadge: "Para Pequenas Equipas",
        highlightBadgeClass: "bg-amber-600 text-white",
        description: "Perfeito para começar a gerir com até 3 membros.",
        buttonClass: "bg-neutral-900 hover:bg-neutral-800 text-white",
        features: [
          "1 banca na conta",
          "Até 3 membros convidados",
          "90 dias (3 meses) de licença",
          "Gestão de equipa",
          "Funcionamento offline & sincronização",
          "Suporte",
        ],
      },
    ] as CountryPlanCard[];

    return mzPlans.map((p) => {
      const reg = getPlanDetails(p.id);
      return {
        ...p,
        maxBancas: reg.maxBancas,
        maxMembers: reg.maxMembers,
        maxSellersPerBanca: reg.maxSellersPerBanca,
      };
    });
  }

  // Brazil
  const trimestralPrice = customConfig?.BR?.trimestral?.price ?? 49.9;
  const semestralPrice = customConfig?.BR?.semestral?.price ?? 89.9;
  const anualPrice = customConfig?.BR?.anual?.price ?? 159.9;
  const bianualPrice =
    customConfig?.BR?.bianual?.price ?? customConfig?.BR?.dois_anos?.price ?? 279.9;

  const plans = [
    {
      id: "dois_anos",
      name: "Plano 2 Anos",
      durationLabel: "2 Anos (730 dias)",
      durationMonths: 24,
      durationDays: 730,
      price: bianualPrice,
      currency: "R$",
      highlightBadge: "Mais recomendado",
      highlightBadgeClass: "bg-gradient-to-r from-[#F97316] to-[#EA580C] text-white",
      isRecommended: true,
      cardBorderClass: "border-2 border-[#F97316]",
      buttonClass: "bg-[#F97316] hover:bg-[#EA580C] text-white",
      description: "Pacote completo para escalar e gerir múltiplos negócios.",
      features: [
        "Até 6 bancas no total",
        "Até 15 funcionários no total",
        "Máximo 3 funcionários por banca",
        "2 anos de acesso",
        "Pacote completo",
      ],
    },
    {
      id: "anual",
      name: "Plano Anual",
      durationLabel: "12 Meses (1 Ano)",
      durationMonths: 12,
      durationDays: 365,
      price: anualPrice,
      currency: "R$",
      highlightBadge: "Recomendado",
      highlightBadgeClass: "bg-emerald-600 text-white",
      isBestValue: true,
      cardBorderClass: "border-2 border-emerald-500",
      buttonClass: "bg-emerald-600 hover:bg-emerald-700 text-white",
      description: "Gestão completa com suporte a equipe e várias bancas.",
      features: [
        "Até 4 bancas no total",
        "Até 4 funcionários no total",
        "Máximo 1 funcionário por banca",
        "1 ano de acesso",
      ],
    },
    {
      id: "semestral",
      name: "Plano Semestral",
      durationLabel: "6 Meses (180 dias)",
      durationMonths: 6,
      durationDays: 180,
      price: semestralPrice,
      currency: "R$",
      highlightBadge: "Mais Liberdade",
      highlightBadgeClass: "bg-blue-600 text-white",
      description: "6 meses de uso contínuo com suporte a até 2 bancas.",
      buttonClass: "bg-neutral-900 hover:bg-neutral-800 text-white",
      features: ["Até 2 bancas na mesma conta", "Até 5 funcionários", "6 meses de acesso"],
    },
    {
      id: "trimestral",
      name: "Plano Trimestral",
      durationLabel: "3 Meses (90 dias)",
      durationMonths: 3,
      durationDays: 90,
      price: trimestralPrice,
      currency: "R$",
      highlightBadge: "Para Pequenas Equipes",
      highlightBadgeClass: "bg-amber-600 text-white",
      description: "Perfeito para começar com até 3 membros.",
      buttonClass: "bg-neutral-900 hover:bg-neutral-800 text-white",
      features: ["1 banca na conta", "Até 3 funcionários", "3 meses de acesso"],
    },
  ] as CountryPlanCard[];

  return plans.map((p) => {
    const reg = getPlanDetails(p.id);
    return {
      ...p,
      maxBancas: reg.maxBancas,
      maxMembers: reg.maxMembers,
      maxSellersPerBanca: reg.maxSellersPerBanca,
    };
  });
}

export function getPlanLimits(user: any): {
  maxBancas: number;
  maxMembers: number;
  maxSellersPerBanca?: number;
} {
  if (!user) {
    return { maxBancas: 1, maxMembers: 0 };
  }

  if (isAdmin(user)) {
    return { maxBancas: 10, maxMembers: 15, maxSellersPerBanca: 9 };
  }

  const sub = getSubscriptionDetails(user);
  if (!sub.isActive) {
    return { maxBancas: 1, maxMembers: 0 };
  }

  const planDef = getPlanDetails(sub.normalizedPlan || user.subscriptionPlan);
  return {
    maxBancas: planDef.maxBancas || 1,
    maxMembers: planDef.maxMembers || 0,
    maxSellersPerBanca: planDef.maxSellersPerBanca,
  };
}

export function parseSubscriptionDate(rawDate: any): Date | null {
  if (!rawDate) return null;
  try {
    if (typeof rawDate.toDate === "function") {
      const d = rawDate.toDate();
      return isNaN(d.getTime()) ? null : d;
    }
    if (rawDate.seconds !== undefined) {
      const d = new Date(rawDate.seconds * 1000);
      return isNaN(d.getTime()) ? null : d;
    }
    const parsed = new Date(rawDate);
    if (!isNaN(parsed.getTime())) {
      return parsed;
    }
  } catch (e) {
    console.warn("Failed to parse subscription date:", e);
  }
  return null;
}

export const getSubscriptionDetails = (user: any) => {
  if (!user) return { isActive: false, normalizedPlan: null, expiresDate: null, reason: "no_user" };

  // Centralized Admin check: Admins are ALWAYS active and can NEVER be cancelled
  if (isAdmin(user)) {
    return {
      isActive: true,
      normalizedPlan: normalizePlan(user.subscriptionPlan) || "DOIS_ANOS",
      expiresDate: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000),
      reason: "admin",
    };
  }

  if (temporaryAccess(user))
    return {
      isActive: true,
      normalizedPlan: normalizePlan(user.temporaryPlan),
      expiresDate: new Date(user.temporaryAccessExpiresAt),
      reason: "temporary_review",
    };

  const explicitStatus = String(user.subscriptionStatus || "")
    .trim()
    .toLowerCase();
  const isExplicitlyCancelled =
    explicitStatus === "cancelled" ||
    explicitStatus === "canceled" ||
    explicitStatus === "rejected" ||
    explicitStatus === "rejeitado" ||
    Boolean(user.isCancelled) === true;

  // RULE 0: If status is explicitly cancelled or revoked/rejected, the plan is NOT active
  if (isExplicitlyCancelled) {
    return {
      isActive: false,
      normalizedPlan: null,
      expiresDate: null,
      reason: "subscription_cancelled",
    };
  }

  // RULE 0b: If user has no plan configured (e.g. new user), return no_plan instead of cancelled!
  const planStr = String(user.subscriptionPlan || "")
    .trim()
    .toLowerCase();
  if (!planStr || ["none", "sem plano", "null", "undefined", ""].includes(planStr)) {
    return {
      isActive: false,
      normalizedPlan: null,
      expiresDate: null,
      reason: "no_plan",
    };
  }

  const nowTime = Date.now();
  const expiresDate = parseSubscriptionDate(user.subscriptionExpiresAt);

  // RULE 1: Official Expiration Date check (Absolute Source of Truth)
  if (expiresDate && !isNaN(expiresDate.getTime())) {
    if (expiresDate.getTime() > nowTime) {
      // Future expiration date -> PLAN IS ACTIVE!
      return {
        isActive: true,
        normalizedPlan:
          normalizePlan(user.subscriptionPlan) || (user.usedTestCode ? "TESTE" : "MENSAL"),
        expiresDate,
        reason: "date_valid",
      };
    } else {
      // Past expiration date -> PLAN IS EXPIRED!
      return {
        isActive: false,
        normalizedPlan: normalizePlan(user.subscriptionPlan),
        expiresDate,
        reason: "date_expired",
      };
    }
  }

  // Fallback: If no direct expiration date, but explicitly active status with startedAt
  const validActiveStatuses = ["active", "trial", "approved", "paid"];

  if (validActiveStatuses.includes(explicitStatus) && user.subscriptionStartedAt) {
    const started = parseSubscriptionDate(user.subscriptionStartedAt);
    if (started && !isNaN(started.getTime())) {
      const calculatedExpiry = calculatePlanExpiryDate(planStr || "mensal", started);
      if (calculatedExpiry.getTime() > nowTime) {
        return {
          isActive: true,
          normalizedPlan: normalizePlan(planStr) || "MENSAL",
          expiresDate: calculatedExpiry,
          reason: "calculated_valid",
        };
      }
    }
  }

  return {
    isActive: false,
    normalizedPlan: normalizePlan(user.subscriptionPlan),
    expiresDate: null,
    reason: "no_valid_plan_or_date",
  };
};

export type UserAccountState =
  | "novo_utilizador" // Novo utilizador (sem pagamentos, sem plano)
  | "aguardando_pagamento" // Aguardando pagamento
  | "pagamento_em_analise" // Pagamento em análise (comprovativo enviado)
  | "plano_ativo" // Plano ativo (regular)
  | "plano_teste" // Plano de teste ativo
  | "plano_expirado"; // Plano expirado

export type SimpleSubscriptionStatus =
  "NEVER_ACTIVATED" | "ACTIVE" | "EXPIRED" | "PENDING_PAYMENT" | "IN_REVIEW";

export interface UserStatusInfo {
  state: UserAccountState;
  simpleStatus: SimpleSubscriptionStatus;
  label: string;
  shortLabel: string;
  badgeClass: string;
  planName: string;
  daysRemaining?: number;
  expiresDate: Date | null;
  startedDate: Date | null;
}

export function getUserAccountState(user: any, receiptsList: any[] = []): UserStatusInfo {
  const expiresDate = temporaryAccess(user)
    ? new Date(user.temporaryAccessExpiresAt)
    : parseSubscriptionDate(user?.subscriptionExpiresAt);
  const startedDate = parseSubscriptionDate(user?.subscriptionStartedAt);
  const subDetails = getSubscriptionDetails(user);

  // Format nice plan name
  const planDefinition = getPlanDetails(
    temporaryAccess(user) ? user.temporaryPlan : user?.subscriptionPlan,
  );
  let planName = planDefinition.name;
  if (user?.usedTestCode && planName === "Sem Plano Ativo") {
    planName = "Plano de Teste (7 dias)";
  } else if (!user?.subscriptionPlan || planName === "Sem Plano Ativo") {
    planName = "Sem Plano";
  }

  // Calculate days remaining
  let daysRemaining: number | undefined = undefined;
  if (expiresDate && !isNaN(expiresDate.getTime())) {
    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const expStart = new Date(
      expiresDate.getFullYear(),
      expiresDate.getMonth(),
      expiresDate.getDate(),
    ).getTime();
    daysRemaining = Math.round((expStart - todayStart) / (1000 * 60 * 60 * 24));
  }

  // 1. Admin account (Admins are always ACTIVE and NEVER cancelled)
  if (isAdmin(user)) {
    return {
      state: "plano_ativo",
      simpleStatus: "ACTIVE",
      label: "🟢 Administrador (Acesso Total)",
      shortLabel: "Admin",
      badgeClass: "bg-purple-50 text-purple-700 border-purple-200",
      planName: "Administrador",
      daysRemaining: 999,
      expiresDate: expiresDate || new Date(Date.now() + 365 * 24 * 60 * 60 * 1000),
      startedDate: startedDate || new Date(),
    };
  }

  if (subDetails.reason === "temporary_review")
    return {
      state: "pagamento_em_analise",
      simpleStatus: "IN_REVIEW",
      label: "Acesso temporário • Aprovação manual pendente",
      shortLabel: "Temporário (24h)",
      badgeClass: "bg-muted text-foreground border-border",
      planName,
      expiresDate,
      startedDate: null,
    };

  // 1b. Cancelled subscription (Only if explicitly cancelled by administrator)
  const explicitStatus = String(user?.subscriptionStatus || "")
    .trim()
    .toLowerCase();
  const isCancelled =
    !isAdmin(user) &&
    (explicitStatus === "cancelled" ||
      explicitStatus === "canceled" ||
      explicitStatus === "rejected" ||
      explicitStatus === "rejeitado" ||
      Boolean(user?.isCancelled) === true ||
      (explicitStatus === "cancelled" && Boolean(user?.lastCancellationReason)));

  if (isCancelled) {
    const cancelReason = user?.lastCancellationReason ? ` (${user.lastCancellationReason})` : "";
    return {
      state: "plano_expirado",
      simpleStatus: "EXPIRED",
      label: `🔴 Assinatura Cancelada${cancelReason}`,
      shortLabel: "Cancelada",
      badgeClass: "bg-red-50 text-red-700 border-red-200 font-bold",
      planName: "Assinatura Cancelada",
      daysRemaining: 0,
      expiresDate: null,
      startedDate,
    };
  }

  // 2. Is subscription currently ACTIVE (Strictly validated by subDetails.isActive)
  if (subDetails.isActive) {
    const isTrial =
      subDetails.normalizedPlan === "TESTE" ||
      String(user?.subscriptionPlan || "")
        .toLowerCase()
        .includes("teste") ||
      String(user?.subscriptionPlan || "")
        .toLowerCase()
        .includes("trial") ||
      user?.usedTestCode === true ||
      user?.subscriptionStatus === "trial";

    const daysText =
      daysRemaining !== undefined
        ? daysRemaining <= 0
          ? "expira hoje"
          : daysRemaining === 1
            ? "expira amanhã"
            : `expira em ${daysRemaining} dias`
        : "ativo";

    if (isTrial) {
      return {
        state: "plano_teste",
        simpleStatus: "ACTIVE",
        label: `🟣 Plano de Teste (${daysText})`,
        shortLabel: daysRemaining !== undefined ? `Teste (${daysRemaining}d)` : "Teste Ativo",
        badgeClass: "bg-violet-50 text-violet-700 border-violet-200",
        planName: "Plano de Teste",
        daysRemaining,
        expiresDate,
        startedDate,
      };
    }

    const isExpiringVerySoon = daysRemaining !== undefined && daysRemaining <= 7;
    const badgeClass = isExpiringVerySoon
      ? "bg-amber-50 text-amber-700 border-amber-200"
      : "bg-emerald-50 text-emerald-700 border-emerald-200";

    return {
      state: "plano_ativo",
      simpleStatus: "ACTIVE",
      label: `🟢 ${planName} (${daysText})`,
      shortLabel: daysRemaining !== undefined ? `Ativo (${daysRemaining}d)` : "Ativo",
      badgeClass,
      planName,
      daysRemaining,
      expiresDate,
      startedDate,
    };
  }

  // 3. User's receipts verification
  const userReceipts = receiptsList.filter(
    (r) => (r.userId && r.userId === user?.firebaseUid) || (r.phone && r.phone === user?.phone),
  );

  // Check if there is a receipt uploaded that is pending analysis (manual or IA)
  const pendingReceiptWithProof = userReceipts.find((r) => {
    const status = String(r.status || "").toLowerCase();
    const isPendingStatus = [
      "pending",
      "pending_review",
      "pending_payment",
      "manual_review",
      "em_analise",
      "review",
    ].includes(status);
    const hasProof = !!(
      r.receiptUrl ||
      r.imageUrl ||
      r.receiptImage ||
      r.proofUrl ||
      r.receiptData ||
      r.fileData ||
      r.textContent
    );
    return isPendingStatus && hasProof;
  });

  if (pendingReceiptWithProof) {
    return {
      state: "pagamento_em_analise",
      simpleStatus: "IN_REVIEW",
      label: "🟡 Pagamento em Análise",
      shortLabel: "Em Análise",
      badgeClass: "bg-amber-50 text-amber-800 border-amber-300 font-bold",
      planName: getPlanDetails(pendingReceiptWithProof.planId || user?.subscriptionPlan).name,
      expiresDate,
      startedDate,
    };
  }

  // Check if awaiting payment (checkout initiated or selected plan without receipt)
  const hasAwaitingReceipt = userReceipts.find((r) => {
    const status = String(r.status || "").toLowerCase();
    return status === "pending_payment";
  });

  if (
    hasAwaitingReceipt ||
    explicitStatus === "awaiting_payment" ||
    explicitStatus === "pending_payment"
  ) {
    return {
      state: "aguardando_pagamento",
      simpleStatus: "PENDING_PAYMENT",
      label: "🔵 Aguardando Pagamento",
      shortLabel: "Aguardando",
      badgeClass: "bg-sky-50 text-sky-700 border-sky-200 font-bold",
      planName,
      expiresDate,
      startedDate,
    };
  }

  // 4. Check if genuine EXPIRED subscription (Has past expiry date or previously active history)
  const isPastExpiry = expiresDate && expiresDate.getTime() <= Date.now();
  const hasEverHadSub =
    hasEverHadSubscription(user) ||
    userReceipts.some((r) => ["approved", "confirmed", "approved_ia"].includes(r.status));

  if (
    isPastExpiry ||
    (hasEverHadSub &&
      (explicitStatus === "expired" || explicitStatus === "cancelled" || !!startedDate))
  ) {
    const expDateStr =
      expiresDate && !isNaN(expiresDate.getTime()) ? expiresDate.toLocaleDateString("pt-PT") : "";
    const expiredLabel = expDateStr
      ? `🔴 ${planName} (Expirou em ${expDateStr})`
      : `🔴 ${planName} (Expirado)`;

    return {
      state: "plano_expirado",
      simpleStatus: "EXPIRED",
      label: expiredLabel,
      shortLabel: "Expirado",
      badgeClass: "bg-red-50 text-red-700 border-red-200 font-bold",
      planName,
      daysRemaining: 0,
      expiresDate,
      startedDate,
    };
  }

  // 5. Default state: NOVO UTILIZADOR (NEVER_ACTIVATED)
  return {
    state: "novo_utilizador",
    simpleStatus: "NEVER_ACTIVATED",
    label: "⚪ Novo Utilizador",
    shortLabel: "Novo",
    badgeClass: "bg-neutral-100 text-neutral-700 border-neutral-200 font-bold",
    planName: "Sem Plano",
    expiresDate: null,
    startedDate: null,
  };
}

export const isNewUserWithoutPlan = (user: any, receiptsList: any[] = []): boolean => {
  const status = getUserAccountState(user, receiptsList);
  return status.simpleStatus === "NEVER_ACTIVATED" || status.state === "novo_utilizador";
};

export const isExpiredSubscription = (user: any, receiptsList: any[] = []): boolean => {
  const status = getUserAccountState(user, receiptsList);
  return status.simpleStatus === "EXPIRED" || status.state === "plano_expirado";
};

export const hasEverHadSubscription = (user: any): boolean => {
  if (!user) return false;

  if (user.usedTestCode === true) return true;

  const planStr = String(user.subscriptionPlan || "")
    .trim()
    .toLowerCase();
  if (planStr && !["none", "sem plano", "null", "undefined", ""].includes(planStr)) {
    return true;
  }

  if (user.subscriptionExpiresAt && String(user.subscriptionExpiresAt).trim() !== "") {
    return true;
  }

  const statusStr = String(user.subscriptionStatus || "")
    .trim()
    .toLowerCase();
  if (
    statusStr &&
    !["none", "sem plano", "unsubscribed", "never_subscribed", ""].includes(statusStr)
  ) {
    return true;
  }

  return false;
};

export async function resolveUserSubscription(userId: string) {
  const userDocRef = doc(db, "users", userId);
  const userSnap = await getDocWithTimeout(userDocRef, 3000);

  if (!userSnap || !userSnap.exists()) {
    return { isActive: false, normalizedPlan: null, expiresDate: null };
  }

  const userData = userSnap.data();
  return getSubscriptionDetails(userData);
}

export function isUserSubscriptionActive(user: any): boolean {
  if (!user) return false;
  if (isAdmin(user)) return true;

  const status = String(user.subscriptionStatus || "")
    .trim()
    .toLowerCase();
  const planStr = String(user.subscriptionPlan || "")
    .trim()
    .toLowerCase();
  if (
    status === "cancelled" ||
    status === "canceled" ||
    status === "rejected" ||
    status === "rejeitado" ||
    Boolean(user.isCancelled) === true ||
    planStr === "none"
  ) {
    return false;
  }

  const rawExpiry = user.subscriptionExpiresAt;
  if (!rawExpiry) return false;
  try {
    const d = new Date(rawExpiry);
    return !isNaN(d.getTime()) && d.getTime() > Date.now();
  } catch {
    return false;
  }
}

export function resolveStrongerSubscription(userA: any, userB: any) {
  if (isAdmin(userA) || isAdmin(userB)) {
    return {
      plan: "bianual",
      status: "active",
      expiresAt: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString(),
    };
  }

  const planA = userA?.subscriptionPlan || "none";
  const statusA = String(userA?.subscriptionStatus || "expired")
    .trim()
    .toLowerCase();
  const expiresAtA = userA?.subscriptionExpiresAt || "";

  const planB = userB?.subscriptionPlan || "none";
  const statusB = String(userB?.subscriptionStatus || "expired")
    .trim()
    .toLowerCase();
  const expiresAtB = userB?.subscriptionExpiresAt || "";

  const isCancelledA =
    statusA === "cancelled" ||
    statusA === "canceled" ||
    statusA === "rejected" ||
    statusA === "rejeitado" ||
    Boolean(userA?.isCancelled) === true;

  const isCancelledB =
    statusB === "cancelled" ||
    statusB === "canceled" ||
    statusB === "rejected" ||
    statusB === "rejeitado" ||
    Boolean(userB?.isCancelled) === true;

  if (isCancelledA || isCancelledB) {
    const cancelledUser = isCancelledB ? userB : userA;
    return {
      plan: "none",
      status: "cancelled",
      expiresAt: new Date(Date.now() - 1000).toISOString(),
      lastCancellationReason:
        cancelledUser.lastCancellationReason || "Cancelamento administrativo da assinatura.",
      lastCancelledAt: cancelledUser.lastCancelledAt || new Date().toISOString(),
      lastCancelledByAdmin: cancelledUser.lastCancelledByAdmin || "Administrador",
    };
  }

  const isActiveA = isUserSubscriptionActive(userA);
  const isActiveB = isUserSubscriptionActive(userB);

  // Cloud authoritative resolution: If userB is cloud state and is not active,
  // local cache must NEVER override or resurrect an expired/cancelled cloud state
  if (userB && userB.subscriptionStatus && !isActiveB && isActiveA) {
    const bUpdated = Number(userB.updatedAt) || 0;
    const aUpdated = Number(userA?.updatedAt) || 0;
    if (
      bUpdated >= aUpdated ||
      userB.subscriptionStatus === "expired" ||
      userB.subscriptionStatus === "unsubscribed"
    ) {
      return { plan: planB, status: statusB, expiresAt: expiresAtB };
    }
  }

  if (isActiveB) {
    return { plan: planB, status: statusB, expiresAt: expiresAtB };
  }
  if (isActiveA) {
    return { plan: planA, status: statusA, expiresAt: expiresAtA };
  }

  return {
    plan: planB && planB !== "none" ? planB : planA && planA !== "none" ? planA : "none",
    status: "expired",
    expiresAt: expiresAtB || expiresAtA || "",
  };
}
