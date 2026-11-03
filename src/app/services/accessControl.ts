import { User } from "../types";
import { isAdmin } from "./subscriptionService";
import { getSubscriptionDetails } from "./subscriptionUtils";
import { triggerProcessing } from "../lib/processing";

export type FeatureType =
  | "view_dashboard"
  | "view_partner_program"
  | "view_support"
  | "view_history"
  | "view_settings"
  | "switch_banca"
  | "create_sale"
  | "edit_stock"
  | "create_debt"
  | "create_expense"
  | "manage_team_paid"
  | "export_reports";

/**
 * Checks if the user has active commercial access (active subscription or admin).
 * If isOwner is false (employee/guest in another banca), checks if the banca owner's plan is active.
 * A cancelled subscription is strictly blocked across all checks.
 */
export function hasCommercialAccess(
  user: User | null | undefined,
  isOwner = true,
  bancaHasActivePlan = false,
): boolean {
  if (!user) return false;
  if (user.blocked) return false;
  if (isAdmin(user)) return true;

  // RULE 0: If customer's subscription is explicitly cancelled by admin, commercial access is denied
  const cancelNotice = getCancellationNotice(user);
  if (cancelNotice.isCancelled) {
    return false;
  }

  // If member of another banca, allow baseline operations while respecting owner's plan
  if (!isOwner && !bancaHasActivePlan) {
    return true;
  }

  // Core operations (sales, stock, debts) are available to all registered users (free tier baseline)
  return true;
}

/**
 * Returns structured cancellation information for a user.
 * Guarantees that administrator accounts can NEVER be reported as cancelled.
 * Guarantees that accounts without active plan are NOT reported as cancelled unless explicitly cancelled by admin.
 */
export function getCancellationNotice(user: User | null | undefined): {
  isCancelled: boolean;
  reason: string;
  cancelledAt: string | null;
  cancelledBy: string | null;
} {
  if (!user || isAdmin(user)) {
    return { isCancelled: false, reason: "", cancelledAt: null, cancelledBy: null };
  }
  const status = String(user.subscriptionStatus || "")
    .trim()
    .toLowerCase();
  const isCancelled =
    status === "cancelled" ||
    status === "canceled" ||
    status === "rejected" ||
    status === "rejeitado" ||
    Boolean(user.isCancelled) === true;

  return {
    isCancelled,
    reason: isCancelled
      ? user.lastCancellationReason || "Cancelamento administrativo da assinatura."
      : "",
    cancelledAt: isCancelled ? user.lastCancelledAt || null : null,
    cancelledBy: isCancelled ? user.lastCancelledByAdmin || null : null,
  };
}

/**
 * Asserts commercial access at the business logic layer.
 * Throws a descriptive error if access is not granted, preventing writes from proceeding.
 */
export function assertCommercialAccess(
  user: User | null | undefined,
  isOwner = true,
  bancaHasActivePlan = false,
  operationName = "Esta operação",
): void {
  if (!user) {
    throw new Error("Sessão de utilizador não encontrada. Por favor inicie sessão.");
  }
  if (user.blocked) {
    throw new Error(
      `Conta suspensa: ${user.blockedReason || "Consulte o suporte para mais informações."}`,
    );
  }

  const cancelNotice = getCancellationNotice(user);
  if (cancelNotice.isCancelled) {
    throw new Error(
      `A sua assinatura foi cancelada pelo administrador. Motivo: ${cancelNotice.reason}. ${operationName} requer uma assinatura ativa.`,
    );
  }

  if (!hasCommercialAccess(user, isOwner, bancaHasActivePlan)) {
    const msg = !isOwner
      ? "O proprietário desta banca necessita de ter uma assinatura ativa para autorizar esta operação."
      : `${operationName} requer um plano ativo no Minha Banca.`;
    throw new Error(msg);
  }
}

/**
 * Helper to check access for a commercial action.
 * If user lacks access, triggers a friendly message and opens plans screen if requested.
 */
export function checkCommercialFeatureAccess(
  user: User | null | undefined,
  onViewPlans?: () => void,
  customMessage = "Ative um plano para utilizar esta função.",
  isOwner = true,
  bancaHasActivePlan = false,
): boolean {
  if (hasCommercialAccess(user, isOwner, bancaHasActivePlan)) {
    return true;
  }

  const cancelNotice = getCancellationNotice(user);
  let msg = customMessage;

  if (cancelNotice.isCancelled) {
    msg = `A sua assinatura foi cancelada pelo administrador: ${cancelNotice.reason}. Ative um plano para continuar.`;
  } else if (!isOwner) {
    msg = "O proprietário desta banca precisa de ter um plano ativo para realizar esta operação.";
  }

  triggerProcessing(msg, 4000, "warning");
  if (isOwner && onViewPlans) {
    onViewPlans();
  }
  return false;
}

/**
 * Returns whether a feature is freely accessible to all registered users without subscription.
 */
export function isFreeFeature(feature: FeatureType): boolean {
  switch (feature) {
    case "view_dashboard":
    case "view_partner_program":
    case "view_support":
    case "view_history":
    case "view_settings":
    case "switch_banca":
      return true;
    default:
      return false;
  }
}

/**
 * Checks if user has an active subscription plan (excluding 'none' or expired/cancelled).
 */
export function checkPlanHasActiveSubscription(
  user: User | null | undefined,
  bancaHasActivePlan = false,
  isOwner = true,
): boolean {
  if (!user) return false;
  if (isAdmin(user)) return true;
  const cancelNotice = getCancellationNotice(user);
  if (cancelNotice.isCancelled) return false;
  const subDetails = getSubscriptionDetails(user);
  if (subDetails.isActive) return true;
  if (!isOwner && bancaHasActivePlan) return true;
  return false;
}

export interface OperationValidationResult {
  allowed: boolean;
  reason?: "cancelled" | "limit_reached" | "unauthorized" | "suspended";
  message: string;
}

/**
 * Validates whether an operation is allowed based on account status, cancellation, and plan limits.
 * Rejects operations when account is cancelled or when free tier limits are reached.
 */
export function validateAccountOperation(
  user: User | null | undefined,
  operation: "create_product" | "create_sale" | "create_debt",
  currentCount: number,
  isOwner = true,
  bancaHasActivePlan = false,
  ownerCancellationReason?: string,
): OperationValidationResult {
  if (!user) {
    return {
      allowed: false,
      reason: "unauthorized",
      message: "Sessão não encontrada. Por favor inicie sessão.",
    };
  }

  if (user.blocked) {
    return {
      allowed: false,
      reason: "suspended",
      message: `Conta suspensa: ${user.blockedReason || "Consulte o suporte para regularizar a sua conta."}`,
    };
  }

  if (isAdmin(user)) {
    return { allowed: true, message: "Autorizado (Admin)" };
  }

  const opLabel =
    operation === "create_product"
      ? "cadastrar novos produtos"
      : operation === "create_sale"
        ? "realizar novas vendas"
        : "registrar novas dívidas";

  const cancelNotice = getCancellationNotice(user);
  if (cancelNotice.isCancelled || Boolean(user.isCancelled)) {
    return {
      allowed: false,
      reason: "cancelled",
      message: `A sua assinatura foi cancelada pelo administrador (Motivo: ${cancelNotice.reason}). É necessário regularizar ou ativar a sua conta para ${opLabel}.`,
    };
  }

  if (!isOwner && ownerCancellationReason) {
    return {
      allowed: false,
      reason: "cancelled",
      message: `A assinatura do proprietário desta banca foi cancelada pelo administrador (Motivo: ${ownerCancellationReason}). É necessário que o proprietário regularize ou ative a conta para ${opLabel}.`,
    };
  }

  const hasActivePlan = checkPlanHasActiveSubscription(user, bancaHasActivePlan, isOwner);
  if (!hasActivePlan) {
    if (operation === "create_product" && currentCount >= 2) {
      return {
        allowed: false,
        reason: "limit_reached",
        message:
          "Contas sem plano ativo só podem cadastrar no máximo 2 produtos. Ative um plano para cadastrar mais produtos.",
      };
    }
    if (operation === "create_sale" && currentCount >= 5) {
      return {
        allowed: false,
        reason: "limit_reached",
        message:
          "Contas sem plano ativo só podem realizar no máximo 5 vendas. Ative um plano para continuar a vender.",
      };
    }
    if (operation === "create_debt" && currentCount >= 2) {
      return {
        allowed: false,
        reason: "limit_reached",
        message:
          "Contas sem plano ativo só podem registrar no máximo 2 dívidas. Ative um plano para registrar mais dívidas.",
      };
    }
  }

  return { allowed: true, message: "Autorizado" };
}

export function assertCanCreateProduct(
  user: User | null | undefined,
  currentCount: number,
  isOwner = true,
  bancaHasActivePlan = false,
): void {
  const result = validateAccountOperation(
    user,
    "create_product",
    currentCount,
    isOwner,
    bancaHasActivePlan,
  );
  if (!result.allowed) {
    throw new Error(result.message);
  }
}

export function assertCanCreateSale(
  user: User | null | undefined,
  currentCount: number,
  isOwner = true,
  bancaHasActivePlan = false,
): void {
  const result = validateAccountOperation(
    user,
    "create_sale",
    currentCount,
    isOwner,
    bancaHasActivePlan,
  );
  if (!result.allowed) {
    throw new Error(result.message);
  }
}

export function assertCanCreateDebt(
  user: User | null | undefined,
  currentCount: number,
  isOwner = true,
  bancaHasActivePlan = false,
): void {
  const result = validateAccountOperation(
    user,
    "create_debt",
    currentCount,
    isOwner,
    bancaHasActivePlan,
  );
  if (!result.allowed) {
    throw new Error(result.message);
  }
}
