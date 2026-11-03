import {
  User,
  LilasMovement,
  LilasOperation,
  LilasReferenceRate,
  LilasMovementType,
  LilasOperationType,
  LilasPurchaseReceipt,
} from "../types";
import { db as dexieDb } from "../db/db";
import {
  doc,
  setDoc,
  getDoc,
  getDocs,
  query,
  collection,
  where,
  orderBy,
  limit,
} from "@/app/shims/firestore";
import { db as firestoreDb } from "../firebase";
import { safeLocalStorage } from "../lib/safeStorage";
import {
  getStableNotificationId,
  createOrUpdateSystemNotification,
} from "./systemNotificationService";

// ==============================================================
// 1. TABELA OFICIAL DE VALORES E CONFIGURAÇÃO DE COMPRA DE LILAS
// ==============================================================

export const LILAS_OFFICIAL_RATES: Record<"MZ" | "BR", LilasReferenceRate> = {
  MZ: {
    country: "MZ",
    currency: "MT",
    currencyCode: "MZN",
    rate: 50,
    formattedRate: "50 MT",
    label: "50 MT por Lila",
  },
  BR: {
    country: "BR",
    currency: "R$",
    currencyCode: "BRL",
    rate: 10,
    formattedRate: "R$ 10,00",
    label: "R$ 10,00 por Lila",
  },
};

export interface LilasPurchaseLimits {
  country: "MZ" | "BR";
  currency: string;
  currencyCode: "MZN" | "BRL";
  rate: number; // 50 em MZ, 10 em BR
  minAmount: number; // 10 MT em MZ, R$ 1,00 em BR
  maxAmount: number; // 1000 MT em MZ, R$ 200,00 em BR
  minLilas: number; // 0.20 em MZ, 0.10 em BR
  maxLilas: number; // 20.00 em MZ, 20.00 em BR
  hint: string;
  pixKey?: string;
}

export const LILAS_PURCHASE_CONFIG: Record<"MZ" | "BR", LilasPurchaseLimits> = {
  MZ: {
    country: "MZ",
    currency: "MT",
    currencyCode: "MZN",
    rate: 50,
    minAmount: 10,
    maxAmount: 1000,
    minLilas: 0.2,
    maxLilas: 20.0,
    hint: "Pode pagar entre 10 MT e 1.000 MT.",
  },
  BR: {
    country: "BR",
    currency: "R$",
    currencyCode: "BRL",
    rate: 10,
    minAmount: 1.0,
    maxAmount: 200.0,
    minLilas: 0.1,
    maxLilas: 20.0,
    hint: "Pode pagar entre R$ 1,00 e R$ 200,00 por transferência via Pix.",
    pixKey: "manotchiwassdam@gmail.com",
  },
};

/**
 * Obtém a tabela e taxa de referência oficial de Lilas para um país ou utilizador.
 * Regra: Não converte automaticamente por câmbio. Moçambique = 50 MT, Brasil = R$ 10,00.
 */
export function getLilasReferenceRate(countryOrUser?: string | User | null): LilasReferenceRate {
  let country: "MZ" | "BR" = "MZ";
  if (countryOrUser) {
    if (typeof countryOrUser === "string") {
      country = countryOrUser.toUpperCase() === "BR" ? "BR" : "MZ";
    } else if (countryOrUser.country) {
      country = countryOrUser.country === "BR" ? "BR" : "MZ";
    } else if (countryOrUser.phone?.startsWith("+55")) {
      country = "BR";
    }
  }
  return LILAS_OFFICIAL_RATES[country] || LILAS_OFFICIAL_RATES.MZ;
}

/**
 * Obtém os limites e configurações de compra de Lilas para um país ou utilizador.
 */
export function getLilasPurchaseConfig(countryOrUser?: string | User | null): LilasPurchaseLimits {
  let country: "MZ" | "BR" = "MZ";
  if (countryOrUser) {
    if (typeof countryOrUser === "string") {
      country = countryOrUser.toUpperCase() === "BR" ? "BR" : "MZ";
    } else if (countryOrUser.country) {
      country = countryOrUser.country === "BR" ? "BR" : "MZ";
    } else if (countryOrUser.phone?.startsWith("+55")) {
      country = "BR";
    }
  }
  return LILAS_PURCHASE_CONFIG[country] || LILAS_PURCHASE_CONFIG.MZ;
}

// ==============================================================
// 2. MATRIZ DE OPERAÇÕES GRATUITAS E ELEGÍVEIS PARA CONSUMO
// ==============================================================

export interface LilasOperationRule {
  operation: LilasOperation;
  label: string;
  category: "catalogo" | "estoque" | "vendas" | "dividas" | "acesso";
  ownerRule: string;
  employeeRule: string;
  countsForLilasConsumption: boolean;
}

export const LILAS_OPERATIONS_CATALOG: Record<LilasOperation, LilasOperationRule> = {
  access_banca: {
    operation: "access_banca",
    label: "Aceder à banca",
    category: "acesso",
    ownerRule: "Conforme a assinatura",
    employeeRule: "Gratuito, mediante convite",
    countsForLilasConsumption: false,
  },
  product_create: {
    operation: "product_create",
    label: "Cadastrar novos produtos",
    category: "catalogo",
    ownerRule: "Gratuito",
    employeeRule: "Gratuito, se autorizado",
    countsForLilasConsumption: false,
  },
  product_edit: {
    operation: "product_edit",
    label: "Editar produtos e preços",
    category: "catalogo",
    ownerRule: "Gratuito",
    employeeRule: "Gratuito, se autorizado",
    countsForLilasConsumption: false,
  },
  stock_increase: {
    operation: "stock_increase",
    label: "Aumentar estoque (entrada)",
    category: "estoque",
    ownerRule: "Gratuito",
    employeeRule: "Gratuito, se autorizado",
    countsForLilasConsumption: false,
  },
  stock_decrease: {
    operation: "stock_decrease",
    label: "Diminuir estoque (ajuste/perda)",
    category: "estoque",
    ownerRule: "Gratuito",
    employeeRule: "Gratuito, se autorizado",
    countsForLilasConsumption: false,
  },
  product_delete: {
    operation: "product_delete",
    label: "Eliminar produtos (lixeira)",
    category: "catalogo",
    ownerRule: "Gratuito",
    employeeRule: "Gratuito, se autorizado",
    countsForLilasConsumption: false,
  },
  product_view: {
    operation: "product_view",
    label: "Consultar produtos e estoque",
    category: "catalogo",
    ownerRule: "Gratuito",
    employeeRule: "Gratuito, se autorizado",
    countsForLilasConsumption: false,
  },
  new_sale: {
    operation: "new_sale",
    label: "Registar uma nova venda",
    category: "vendas",
    ownerRule: "Conforme a assinatura",
    employeeRule: "Conta no ciclo de 5 para consumo de 0,01 Lila",
    countsForLilasConsumption: true,
  },
  create_debt: {
    operation: "create_debt",
    label: "Registar uma nova dívida (fiado)",
    category: "dividas",
    ownerRule: "Conforme a assinatura",
    employeeRule: "Conta no ciclo de 5 para consumo de 0,01 Lila",
    countsForLilasConsumption: true,
  },
  pay_debt: {
    operation: "pay_debt",
    label: "Registar pagamento de dívida",
    category: "dividas",
    ownerRule: "Conforme a assinatura",
    employeeRule: "Conta no ciclo de 5 para consumo de 0,01 Lila",
    countsForLilasConsumption: true,
  },
};

// ==============================================================
// 3. AVISOS E MENSAGENS PADRÃO
// ==============================================================

export const LILAS_WARNING_MESSAGES: Record<
  LilasOperation | "insufficient_balance" | "negative_balance" | "generic",
  string
> = {
  new_sale:
    "Não possui Lilas suficientes para continuar. Faça uma recarga de Lilas ou contacte o proprietário da banca.",
  create_debt:
    "Não possui Lilas suficientes para continuar. Faça uma recarga de Lilas ou contacte o proprietário da banca.",
  pay_debt:
    "Não possui Lilas suficientes para continuar. Faça uma recarga de Lilas ou contacte o proprietário da banca.",
  access_banca: "Acesso não permitido.",
  product_create: "Sem permissão para cadastrar produtos.",
  product_edit: "Sem permissão para editar produtos.",
  stock_increase: "Sem permissão para aumentar estoque.",
  stock_decrease: "Sem permissão para diminuir estoque.",
  product_delete: "Sem permissão para eliminar produtos.",
  product_view: "Sem permissão para visualizar produtos.",
  insufficient_balance:
    "Não possui Lilas suficientes para continuar. Faça uma recarga de Lilas ou contacte o proprietário da banca.",
  negative_balance:
    "Possui um saldo negativo de Lilas decorrente de pagamentos anulados. Regularize a sua conta através de uma recarga de Lilas para continuar.",
  generic:
    "Não possui Lilas suficientes para continuar. Faça uma recarga de Lilas ou contacte o proprietário da banca.",
};

// ==============================================================
// 4. FORMATAÇÃO E CÁLCULO DE SALDO DE LILAS
// ==============================================================

/**
 * Retorna o saldo atual de Lilas do utilizador (suporta saldos positivos, zero e negativos).
 */
export function getUserLilasBalance(user: Partial<User> | null | undefined): number {
  if (!user || user.lilasBalance === undefined || user.lilasBalance === null) {
    return 0;
  }
  const val = Number(user.lilasBalance);
  return isNaN(val) ? 0 : Number(val.toFixed(4));
}

/**
 * Retorna o valor de dívida de Lilas do utilizador (quando o saldo for negativo ou dívida registrada).
 */
export function getUserLilasDebt(user: Partial<User> | null | undefined): number {
  if (!user) return 0;
  if (user.lilasDebt !== undefined && user.lilasDebt !== null && Number(user.lilasDebt) > 0) {
    return Number(Number(user.lilasDebt).toFixed(4));
  }
  const bal = getUserLilasBalance(user);
  if (bal < 0) {
    return Number(Math.abs(bal).toFixed(4));
  }
  return 0;
}

/**
 * Retorna a contagem atual de movimentações elegíveis no ciclo de 5 (0 a 4).
 */
export function getUserEligibleOpsCount(user: Partial<User> | null | undefined): number {
  if (!user || user.lilasEligibleOpsCount === undefined || user.lilasEligibleOpsCount === null) {
    return 0;
  }
  const val = Math.floor(Number(user.lilasEligibleOpsCount));
  return isNaN(val) || val < 0 ? 0 : val % 5;
}

/**
 * Formata a quantidade de Lilas com precisão adequada.
 * Suporta valores positivos, zero e negativos (ex: 0 Lilas, 1 Lila, 0,01 Lila, 2,00 Lilas, -0,50 Lilas).
 */
export function formatLilas(amount: number | null | undefined): string {
  const safeAmount = amount === null || amount === undefined || isNaN(amount) ? 0 : Number(amount);
  const isNegative = safeAmount < 0;
  const absAmount = Math.abs(safeAmount);

  // Formatação numérica em português (vírgula decimal)
  const isInteger = Number.isInteger(absAmount);
  const formattedNumber = isInteger
    ? String(absAmount)
    : absAmount.toLocaleString("pt-PT", { minimumFractionDigits: 2, maximumFractionDigits: 4 });

  const sign = isNegative ? "-" : "";
  if (absAmount === 1) {
    return `${sign}${formattedNumber} Lila`;
  }
  return `${sign}${formattedNumber} Lilas`;
}

// ==============================================================
// 5. VERIFICAÇÃO DE REQUISITOS E REGRAS DE LILAS
// ==============================================================

/**
 * Verifica se a promoção de lançamento de Lilas está ativa.
 * Período da promoção: Até 23 de janeiro de 2027, inclusive (fuso horário de Maputo, Africa/Maputo).
 * A partir de 24 de janeiro de 2027, o consumo normal de Lilas é retomado automaticamente.
 */
export function isLilasPromotionActive(): boolean {
  try {
    const now = new Date();
    const formatter = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Africa/Maputo",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
    const parts = formatter.formatToParts(now);
    const year = parseInt(parts.find((p) => p.type === "year")?.value || "2026", 10);
    const month = parseInt(parts.find((p) => p.type === "month")?.value || "1", 10);
    const day = parseInt(parts.find((p) => p.type === "day")?.value || "1", 10);

    if (year < 2027) return true;
    if (year === 2027 && month === 1 && day <= 23) return true;
    return false;
  } catch (e) {
    const promoEndTimestamp = Date.UTC(2027, 0, 23, 21, 59, 59, 999);
    return Date.now() <= promoEndTimestamp;
  }
}

export interface LilasRequirementCheck {
  allowed: boolean;
  requiresLilas: boolean;
  cost: number;
  currentBalance: number;
  isOwnerExempt: boolean;
  warningMessage?: string;
  reason:
    | "owner_exempt"
    | "free_operation"
    | "sufficient_balance"
    | "insufficient_balance"
    | "negative_balance";
}

/**
 * Avalia se uma operação pode ser realizada pelo utilizador.
 */
export function checkLilasOperationRequirements(
  user: User | null | undefined,
  operation: LilasOperation,
  isOwner: boolean,
  _bancaId?: string,
): LilasRequirementCheck {
  // Durante a promoção de lançamento (até 23 de janeiro de 2027, inclusive), nenhuma conta consome Lilas,
  // nenhum saldo negativo bloqueia operações e todas as funcionalidades estão 100% livres de cobrança.
  if (isLilasPromotionActive()) {
    return {
      allowed: true,
      requiresLilas: false,
      cost: 0,
      currentBalance: getUserLilasBalance(user),
      isOwnerExempt: isOwner,
      reason: "free_operation",
    };
  }

  if (!user) {
    return {
      allowed: false,
      requiresLilas: false,
      cost: 0,
      currentBalance: 0,
      isOwnerExempt: false,
      warningMessage: LILAS_WARNING_MESSAGES[operation] || LILAS_WARNING_MESSAGES.generic,
      reason: "insufficient_balance",
    };
  }

  // 1. O Proprietário é 100% isento de Lilas em todas as suas bancas
  if (isOwner) {
    return {
      allowed: true,
      requiresLilas: false,
      cost: 0,
      currentBalance: getUserLilasBalance(user),
      isOwnerExempt: true,
      reason: "owner_exempt",
    };
  }

  // 2. Membros e funcionários convidados gerindo a banca de outro proprietário (!isOwner):
  // Conseguem gerir a banca normalmente sem necessidade de plano ativo ou de saldo de Lilas pessoal
  if (!isOwner) {
    return {
      allowed: true,
      requiresLilas: false,
      cost: 0,
      currentBalance: getUserLilasBalance(user),
      isOwnerExempt: true,
      reason: "free_operation",
    };
  }

  // 2. Operações de catálogo e estoque são gratuitas para funcionários (se autorizados)
  const config = LILAS_OPERATIONS_CATALOG[operation] || {
    countsForLilasConsumption: false,
  };

  if (!config.countsForLilasConsumption) {
    return {
      allowed: true,
      requiresLilas: false,
      cost: 0,
      currentBalance: getUserLilasBalance(user),
      isOwnerExempt: false,
      reason: "free_operation",
    };
  }

  // 3. Operação elegível para consumo (venda, fiado, recebimento de fiado)
  const currentBalance = getUserLilasBalance(user);

  // Se o utilizador possui saldo negativo (decorrente de pagamento anulado):
  if (currentBalance < 0) {
    return {
      allowed: false,
      requiresLilas: true,
      cost: 0.01,
      currentBalance,
      isOwnerExempt: false,
      warningMessage: `Possui um saldo negativo de ${formatLilas(currentBalance)}. Regularize a sua conta através de uma recarga de Lilas para continuar.`,
      reason: "negative_balance",
    };
  }

  const currentCount = getUserEligibleOpsCount(user);
  const isFifth = currentCount % 5 === 4;

  return {
    allowed: true,
    requiresLilas: true,
    cost: isFifth && currentBalance >= 0.01 ? 0.01 : 0,
    currentBalance,
    isOwnerExempt: false,
    reason: "sufficient_balance",
  };
}

// ==============================================================
// 6. MOTOR DE CONSUMO AUTOMÁTICO (CICLO DE 5 MOVIMENTAÇÕES)
// ==============================================================

// Cache em memória para garantir idempotência imediata (evita contar duas vezes o mesmo ID)
const countedOperationsSet = new Set<string>();

export interface RecordEligibleOperationParams {
  userUid: string;
  operation: "new_sale" | "create_debt" | "pay_debt";
  operationId: string;
  isOwner: boolean;
  bancaId?: string;
  bancaName?: string;
  ownerUid?: string;
}

export interface RecordEligibleOperationResult {
  counted: boolean;
  consumed: boolean;
  lilasDiscounted: number;
  currentCycleCount: number;
  newBalance: number;
  reason?: string;
}

/**
 * Regista uma movimentação elegível concluída por um funcionário ou membro convidado.
 */
export async function recordEligibleLilasOperationConcluded(
  params: RecordEligibleOperationParams,
): Promise<RecordEligibleOperationResult> {
  const { userUid, operation, operationId, isOwner, bancaId, bancaName, ownerUid } = params;

  // Funcionários ou membros convidados gerindo a banca do proprietário (!isOwner) nunca consomem Lilás
  if (!isOwner) {
    return {
      counted: false,
      consumed: false,
      lilasDiscounted: 0,
      currentCycleCount: 0,
      newBalance: getUserLilasBalance(null),
      reason: "employee_guest_exempt",
    };
  }

  // Durante a promoção de lançamento (até 23 de janeiro de 2027, inclusive), o consumo de Lilas está totalmente suspenso.
  if (isLilasPromotionActive()) {
    return {
      counted: false,
      consumed: false,
      lilasDiscounted: 0,
      currentCycleCount: 0,
      newBalance: 0,
      reason: "promotion_active",
    };
  }

  // 1. Proprietário é 100% isento
  if (isOwner) {
    return {
      counted: false,
      consumed: false,
      lilasDiscounted: 0,
      currentCycleCount: 0,
      newBalance: 0,
      reason: "owner_exempt",
    };
  }

  if (!userUid || !operationId) {
    return {
      counted: false,
      consumed: false,
      lilasDiscounted: 0,
      currentCycleCount: 0,
      newBalance: 0,
      reason: "invalid_params",
    };
  }

  // 2. Proteção contra duplicação (Idempotência)
  const idempotencyKey = `${userUid}_${operation}_${operationId}`;
  if (countedOperationsSet.has(idempotencyKey)) {
    return {
      counted: false,
      consumed: false,
      lilasDiscounted: 0,
      currentCycleCount: 0,
      newBalance: 0,
      reason: "already_counted",
    };
  }
  countedOperationsSet.add(idempotencyKey);
  // Limpar chaves antigas se o set crescer muito
  if (countedOperationsSet.size > 2000) {
    countedOperationsSet.clear();
    countedOperationsSet.add(idempotencyKey);
  }

  // 3. Obter utilizador local ou do Firestore
  let localUser =
    (await dexieDb.users.where("firebaseUid").equals(userUid).first()) ||
    (await dexieDb.users.toCollection().first());

  let currentBalance = getUserLilasBalance(localUser);
  let currentOpsCount = getUserEligibleOpsCount(localUser);

  // Incrementar a contagem da movimentação concluída
  const nextOpsCount = currentOpsCount + 1;

  // Se ainda não completou 5 operações (1, 2, 3 ou 4):
  if (nextOpsCount < 5) {
    try {
      if (localUser && localUser.id) {
        await dexieDb.users.update(localUser.id, {
          lilasEligibleOpsCount: nextOpsCount,
          lilasUpdatedAt: Date.now(),
        });
      }

      const cachedUserStr = safeLocalStorage.getItem("minha_banca_user");
      if (cachedUserStr) {
        try {
          const parsed = JSON.parse(cachedUserStr);
          if (parsed.firebaseUid === userUid) {
            parsed.lilasEligibleOpsCount = nextOpsCount;
            safeLocalStorage.setItem("minha_banca_user", JSON.stringify(parsed));
          }
        } catch (e) {}
      }

      // Sincronizar com Firestore em segundo plano
      const userRef = doc(firestoreDb, "users", userUid);
      await setDoc(
        userRef,
        {
          lilasEligibleOpsCount: nextOpsCount,
          lilasUpdatedAt: Date.now(),
        },
        { merge: true },
      ).catch(() => {});
    } catch (e) {
      console.warn("[LilasService] Erro ao salvar contagem parcial:", e);
    }

    return {
      counted: true,
      consumed: false,
      lilasDiscounted: 0,
      currentCycleCount: nextOpsCount,
      newBalance: currentBalance,
    };
  }

  // 4. Completou a 5ª movimentação elegível! Descontar exatamente 0,01 Lila
  const lilasToDiscount = 0.01;
  const opType: LilasOperationType =
    operation === "new_sale"
      ? "sale"
      : operation === "create_debt"
        ? "debt_create"
        : "debt_payment";
  const opLabel =
    operation === "new_sale"
      ? "venda"
      : operation === "create_debt"
        ? "dívida"
        : "pagamento de dívida";

  try {
    const movement = await recordLilasMovement({
      userUid,
      type: "debit",
      amount: lilasToDiscount,
      operationType: opType,
      operationId,
      bancaId,
      bancaName,
      ownerUid,
      description: `Consumo de Lilas (5 movimentações concluídas: última ${opLabel})`,
    });

    // Reiniciar contagem do ciclo para 0
    if (localUser && localUser.id) {
      await dexieDb.users.update(localUser.id, {
        lilasEligibleOpsCount: 0,
        lilasUpdatedAt: Date.now(),
      });
    }

    const cachedUserStr = safeLocalStorage.getItem("minha_banca_user");
    if (cachedUserStr) {
      try {
        const parsed = JSON.parse(cachedUserStr);
        if (parsed.firebaseUid === userUid) {
          parsed.lilasEligibleOpsCount = 0;
          parsed.lilasBalance = movement.balanceAfter;
          safeLocalStorage.setItem("minha_banca_user", JSON.stringify(parsed));
        }
      } catch (e) {}
    }

    // Atualizar no Firestore
    const userRef = doc(firestoreDb, "users", userUid);
    await setDoc(
      userRef,
      {
        lilasEligibleOpsCount: 0,
        lilasUpdatedAt: Date.now(),
      },
      { merge: true },
    ).catch(() => {});

    return {
      counted: true,
      consumed: true,
      lilasDiscounted: lilasToDiscount,
      currentCycleCount: 0,
      newBalance: movement.balanceAfter,
    };
  } catch (err) {
    console.error("[LilasService] Erro ao descontar 0.01 Lila na 5ª operação:", err);
    return {
      counted: true,
      consumed: false,
      lilasDiscounted: 0,
      currentCycleCount: nextOpsCount,
      newBalance: currentBalance,
      reason: "discount_failed",
    };
  }
}

// ==============================================================
// 7. HISTÓRICO E MOVIMENTAÇÃO DE LILAS
// ==============================================================

export interface RecordLilasMovementParams {
  userUid: string;
  type: LilasMovementType;
  amount: number;
  operationType?: LilasOperationType;
  operationId?: string;
  bancaId?: string;
  bancaName?: string;
  ownerUid?: string;
  description: string;
}

/**
 * Regista uma movimentação de Lilas no histórico e atualiza o saldo do utilizador.
 * Suporta saldos positivos, zero e negativos (em caso de anulação de pagamentos pelo administrador).
 * Se o utilizador possui saldo negativo, novas compras compensam automaticamente o saldo negativo.
 */
export async function recordLilasMovement(
  params: RecordLilasMovementParams,
): Promise<LilasMovement> {
  const {
    userUid,
    type,
    amount,
    operationType,
    operationId,
    bancaId,
    bancaName,
    ownerUid,
    description,
  } = params;

  if (amount <= 0) {
    throw new Error("A quantidade de Lilas deve ser superior a zero.");
  }

  // 1. Obter utilizador local ou do Firestore com identificação estrita
  let balanceBefore = 0;
  let isLocalTarget = false;

  const localUser =
    (await dexieDb.users.where("firebaseUid").equals(userUid).first()) ||
    (await dexieDb.users.toCollection().first());
  if (localUser && (localUser.firebaseUid === userUid || String(localUser.id) === userUid)) {
    isLocalTarget = true;
    balanceBefore = getUserLilasBalance(localUser);
  } else {
    // Buscar saldo real do utilizador alvo no Firestore
    try {
      const userRef = doc(firestoreDb, "users", userUid);
      const uSnap = await getDoc(userRef);
      if (uSnap.exists()) {
        const uData = uSnap.data();
        const profile = (uData as any)?.profile || {};
        const b =
          profile.lilasBalance !== undefined ? profile.lilasBalance : (uData as any)?.lilasBalance;
        balanceBefore = Number(b) || 0;
      }
    } catch (e) {
      console.warn("[LilasService] Erro ao buscar saldo do utilizador alvo no Firestore:", e);
    }
  }

  let balanceAfter = balanceBefore;
  if (type === "credit" || type === "bonus" || type === "initial") {
    // Nova compra ou crédito: compensa saldo negativo automaticamente
    // Ex: balanceBefore = -0.50, amount = 2.00 -> balanceAfter = 1.50
    balanceAfter = Number((balanceBefore + amount).toFixed(4));
  } else if (type === "debit") {
    // Consumo normal
    balanceAfter = Number((balanceBefore - amount).toFixed(4));
  } else if (type === "adjustment") {
    // Ajuste ou reversão administrativa (pode gerar saldo negativo!)
    // Ex: balanceBefore = 0.50, amount revertido = 2.00 -> balanceAfter = -1.50
    balanceAfter = Number((balanceBefore - amount).toFixed(4));
  }

  const now = new Date();
  const timestamp = now.getTime();
  const movementId = `lila_mov_${timestamp}_${Math.random().toString(36).substring(2, 8)}`;

  const movement: LilasMovement = {
    id: movementId,
    userUid,
    type,
    amount: Number(amount.toFixed(4)),
    balanceBefore,
    balanceAfter,
    createdAt: now.toISOString(),
    timestamp,
    operationType,
    operationId,
    bancaId,
    bancaName,
    ownerUid,
    description,
  };

  // 2. Gravar no Dexie local (apenas se for o utilizador local alvo)
  try {
    await dexieDb.lilas_movements.put(movement);

    if (isLocalTarget && localUser && localUser.id) {
      const totalSpent = (localUser.lilasTotalSpent || 0) + (type === "debit" ? amount : 0);
      const totalEarned =
        (localUser.lilasTotalEarned || 0) + (type === "credit" || type === "bonus" ? amount : 0);

      await dexieDb.users.update(localUser.id, {
        lilasBalance: balanceAfter,
        lilasTotalSpent: Number(totalSpent.toFixed(4)),
        lilasTotalEarned: Number(totalEarned.toFixed(4)),
        lilasUpdatedAt: timestamp,
      });

      const cachedUserStr = safeLocalStorage.getItem("minha_banca_user");
      if (cachedUserStr) {
        try {
          const parsed = JSON.parse(cachedUserStr);
          if (parsed.firebaseUid === userUid || String(parsed.id) === userUid) {
            parsed.lilasBalance = balanceAfter;
            parsed.lilasTotalSpent = Number(totalSpent.toFixed(4));
            parsed.lilasTotalEarned = Number(totalEarned.toFixed(4));
            parsed.lilasUpdatedAt = timestamp;
            safeLocalStorage.setItem("minha_banca_user", JSON.stringify(parsed));
          }
        } catch (e) {}
      }
    }
  } catch (dexieErr) {
    console.warn("[LilasService] Dexie local write error:", dexieErr);
  }

  // 3. Sincronizar com Firestore (ambos os campos: de topo e perfil estruturado)
  try {
    const docRef = doc(firestoreDb, "lilas_movements", movementId);
    await setDoc(docRef, movement, { merge: true });

    // Atualizar documento do utilizador no Firestore
    const userRef = doc(firestoreDb, "users", userUid);
    await setDoc(
      userRef,
      {
        lilasBalance: balanceAfter,
        "profile.lilasBalance": balanceAfter,
        lilasUpdatedAt: timestamp,
      },
      { merge: true },
    );
  } catch (fsErr) {
    console.warn("[LilasService] Firestore write error (expected offline):", fsErr);
  }

  // Notificar toda a aplicação em tempo real se a conta alterada for a do utilizador atual
  try {
    const cachedUserStr = safeLocalStorage.getItem("minha_banca_user");
    if (cachedUserStr) {
      const parsed = JSON.parse(cachedUserStr);
      if (parsed.firebaseUid === userUid || String(parsed.id) === userUid) {
        window.dispatchEvent(
          new CustomEvent("lilas-balance-updated", { detail: { newBalance: balanceAfter } }),
        );
      }
    }
  } catch (_) {}

  return movement;
}

/**
 * Consulta o histórico de movimentações de Lilas de um utilizador.
 */
export async function getUserLilasMovements(userUid: string): Promise<LilasMovement[]> {
  if (!userUid) return [];

  // 1. Procurar no Dexie local
  try {
    const local = await dexieDb.lilas_movements
      .where("userUid")
      .equals(userUid)
      .reverse()
      .sortBy("timestamp");
    if (local && local.length > 0) {
      return local;
    }
  } catch (e) {}

  // 2. Consultar Firestore
  try {
    const q = query(
      collection(firestoreDb, "lilas_movements"),
      where("userUid", "==", userUid),
      orderBy("timestamp", "desc"),
      limit(100),
    );
    const snap = await getDocs(q);
    const results: LilasMovement[] = [];
    snap.forEach((d) => results.push(d.data() as LilasMovement));

    // Guardar no Dexie para offline
    for (const mov of results) {
      await dexieDb.lilas_movements.put(mov).catch(() => {});
    }
    return results;
  } catch (cloudErr) {
    console.warn(
      "[LilasService] Cloud movements fetch indexed error, tentando consulta simples:",
      cloudErr,
    );
    try {
      // Fallback sem orderBy para contornar ausência de índice composto
      const fallbackQ = query(
        collection(firestoreDb, "lilas_movements"),
        where("userUid", "==", userUid),
        limit(100),
      );
      const snap = await getDocs(fallbackQ);
      const results: LilasMovement[] = [];
      snap.forEach((d) => results.push(d.data() as LilasMovement));
      results.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
      return results;
    } catch (fallbackErr) {
      console.warn("[LilasService] Falha final ao buscar movimentações de Lilas:", fallbackErr);
    }
  }

  return [];
}

// ==============================================================
// 8. COMPRA DE LILAS E SUBMISSÃO DE COMPROVATIVOS
// ==============================================================

export interface SubmitLilasPurchaseParams {
  userUid: string;
  userName: string;
  userPhone?: string;
  userDucmaCode?: string;
  country: "MZ" | "BR";
  amount: number; // Valor monetário (MT ou R$)
  lilasAmount: number; // Quantidade de Lilas a receber
  paymentMethod: string; // 'mpesa' | 'emola' | 'bank_transfer' | 'pix'
  targetDetails?: string;
  receiptUrl?: string;
  receiptText?: string;
  aiVerified?: boolean;
  aiVerificationResult?: any;
}

/**
 * Submete um pedido de compra de Lilas com comprovativo de pagamento.
 * Regra: O envio do comprovativo NÃO credita Lilas imediatamente, a não ser que seja pré-validado pela IA.
 */
export async function submitLilasPurchaseReceipt(
  params: SubmitLilasPurchaseParams,
): Promise<LilasPurchaseReceipt> {
  const {
    userUid,
    userName,
    userPhone,
    userDucmaCode,
    country,
    amount,
    lilasAmount,
    paymentMethod,
    targetDetails,
    receiptUrl,
    receiptText,
    aiVerified,
    aiVerificationResult,
  } = params;
  const config = LILAS_PURCHASE_CONFIG[country] || LILAS_PURCHASE_CONFIG.MZ;

  // Validação estrita de limites
  if (amount < config.minAmount) {
    throw new Error(`O valor mínimo para compra é de ${config.minAmount} ${config.currency}.`);
  }
  if (amount > config.maxAmount) {
    throw new Error(`O valor máximo para compra é de ${config.maxAmount} ${config.currency}.`);
  }
  if (lilasAmount <= 0) {
    throw new Error("A quantidade de Lilas deve ser superior a zero.");
  }

  const now = new Date();
  const timestamp = now.getTime();
  const receiptId = `rcpt_lilas_${timestamp}_${Math.random().toString(36).substring(2, 8)}`;

  const purchaseReceipt: LilasPurchaseReceipt = {
    id: receiptId,
    type: "lilas_purchase",
    userId: userUid,
    userName: userName || "Cliente",
    userPhone: userPhone || "",
    userDucmaCode: userDucmaCode || "",
    userCountry: country,
    amount: Number(amount.toFixed(2)),
    currency: config.currency,
    lilasAmount: Number(lilasAmount.toFixed(4)),
    referenceRate: config.rate,
    paymentMethod,
    targetDetails: targetDetails || "",
    status: "pending",
    receiptUrl: receiptUrl || "",
    receiptText: receiptText || "",
    credited: false,
    aiVerified: aiVerified || false,
    aiVerificationResult: aiVerificationResult || null,
    createdAt: now.toISOString(),
    timestamp,
    timeline: [
      {
        timestamp: now.toISOString(),
        action: "compra_solicitada",
        message: aiVerified
          ? `Pedido de compra de ${formatLilas(lilasAmount)} (${amount} ${config.currency}) verificado e aprovado automaticamente por IA.`
          : `Pedido de compra de ${formatLilas(lilasAmount)} (${amount} ${config.currency}) submetido para validação.`,
        actor: aiVerified ? "system_ai" : "user",
      },
    ],
  };

  // 1. Guardar na coleção 'receipts' do Firestore
  try {
    const docRef = doc(firestoreDb, "receipts", receiptId);
    await setDoc(docRef, purchaseReceipt);
  } catch (fsErr) {
    console.error("[LilasService] Erro ao salvar pedido de compra de Lilas no Firestore:", fsErr);
    throw new Error("Falha ao registar o comprovativo. Verifique a sua conexão com a internet.");
  }

  return purchaseReceipt;
}

// ==============================================================
// 9. GESTÃO PELO ADMINISTRADOR (APROVAÇÃO, REJEIÇÃO E ANULAÇÃO)
// ==============================================================

/**
 * O Administrador aprova um comprovativo de compra de Lilas.
 * Ações:
 * 1. Valida se o pagamento já não foi creditado anteriormente (idempotência).
 * 2. Credita a quantidade de Lilas na conta do utilizador.
 * 3. Se o utilizador possuir saldo negativo, compensa o saldo negativo automaticamente.
 * 4. Marca o recibo como 'confirmed' e 'credited: true'.
 */
export async function approveLilasPurchaseReceipt(
  receiptId: string,
  adminUid?: string,
): Promise<{ success: boolean; creditedAmount: number; newBalance: number }> {
  if (!receiptId) throw new Error("ID do comprovativo não fornecido.");

  // 1. Obter recibo do Firestore
  const receiptRef = doc(firestoreDb, "receipts", receiptId);
  const snap = await getDoc(receiptRef);
  if (!snap.exists()) {
    throw new Error("Comprovativo não encontrado.");
  }

  const receipt = snap.data() as LilasPurchaseReceipt;
  if (receipt.credited === true || receipt.status === "confirmed") {
    throw new Error("Este pagamento de Lilas já foi aprovado e creditado anteriormente.");
  }

  const targetUid = receipt.userId;
  const lilasToCredit = Number(receipt.lilasAmount);
  if (lilasToCredit <= 0) {
    throw new Error("Quantidade de Lilas inválida no comprovativo.");
  }

  // 2. Creditar as Lilas e registrar movimentação
  // Se o saldo for negativo, o cálculo balanceBefore + lilasToCredit compensará automaticamente!
  const movement = await recordLilasMovement({
    userUid: targetUid,
    type: "credit",
    amount: lilasToCredit,
    operationType: "purchase",
    operationId: receipt.id,
    description: `Compra de Lilas aprovada pelo administrador (${formatLilas(lilasToCredit)} - ${receipt.amount} ${receipt.currency})`,
  });

  // 3. Atualizar recibo para confirmed
  const now = new Date();
  const existingTimeline = Array.isArray(receipt.timeline) ? receipt.timeline : [];
  await setDoc(
    receiptRef,
    {
      status: "confirmed",
      credited: true,
      approvedAt: now.toISOString(),
      approvedBy: adminUid || "admin",
      timeline: [
        ...existingTimeline,
        {
          timestamp: now.toISOString(),
          action: "compra_aprovada",
          message: `Pagamento aprovado pelo administrador. ${formatLilas(lilasToCredit)} creditadas com sucesso.`,
          actor: "admin",
        },
      ],
      updatedAt: now.getTime(),
    },
    { merge: true },
  );

  return {
    success: true,
    creditedAmount: lilasToCredit,
    newBalance: movement.balanceAfter,
  };
}

/**
 * O Administrador confirma manualmente uma compra de Lilas (inclusive já aprovada pela IA).
 * Idempotente: mantém o estado confirmado, registra confirmação manual na auditoria e timeline
 * SEM atribuir créditos novamente ou duplicar saldo.
 */
export async function confirmLilasPurchaseReceipt(
  receiptId: string,
  adminUid?: string,
): Promise<{ success: boolean; alreadyConfirmed: boolean }> {
  if (!receiptId) throw new Error("ID do comprovativo não fornecido.");

  const receiptRef = doc(firestoreDb, "receipts", receiptId);
  const snap = await getDoc(receiptRef);
  if (!snap.exists()) {
    throw new Error("Comprovativo não encontrado.");
  }

  const receipt = snap.data() as LilasPurchaseReceipt;
  const now = new Date();
  const existingTimeline = Array.isArray(receipt.timeline) ? receipt.timeline : [];

  if (receipt.adminConfirmed) {
    return { success: true, alreadyConfirmed: true };
  }

  // Atualizar recibo mantendo status confirmado e registando auditoria
  await setDoc(
    receiptRef,
    {
      status: "confirmed",
      adminConfirmed: true,
      adminConfirmedAt: now.toISOString(),
      adminConfirmedBy: adminUid || "admin",
      timeline: [
        ...existingTimeline,
        {
          timestamp: now.toISOString(),
          action: "confirmacao_manual_admin",
          message:
            "Compra e pagamento de Lilas verificados e confirmados manualmente pelo administrador. Créditos mantidos sem duplicação.",
          actor: "admin",
        },
      ],
      updatedAt: now.getTime(),
    },
    { merge: true },
  );

  // Registar operação administrativa
  try {
    const opId = `admin_confirm_${now.getTime()}_${Math.random().toString(36).substring(2, 7)}`;
    const opRef = doc(firestoreDb, "lilas_admin_operations", opId);
    await setDoc(
      opRef,
      {
        id: opId,
        operationType: "manual_confirmation",
        adminUid: adminUid || "admin",
        targetUserUid: receipt.userId,
        targetUserName: receipt.userName || "Cliente",
        receiptId: receipt.id,
        assignedAmount: receipt.lilasAmount,
        currency: receipt.currency || "MT",
        timestamp: now.getTime(),
        createdAt: now.toISOString(),
      },
      { merge: true },
    );
  } catch (err) {
    console.warn("[LilasService] Erro ao registrar log administrativo de confirmação:", err);
  }

  return { success: true, alreadyConfirmed: false };
}

/**
 * O Administrador rejeita um comprovativo de compra de Lilas.
 * Se a compra já tinha sido aprovada pela IA (ou manualmente), executa a reversão completa:
 * - Altera status para rejeitada
 * - Retira do saldo as Lilas atribuídas por essa compra
 * - Se o utilizador já utilizou parte ou todas as Lilas, registra o valor utilizado como dívida de Lilas
 * - Atualiza saldo e dívida no Firestore
 * - Notifica o comprador por notificação do sistema
 */
export async function rejectLilasPurchaseReceipt(
  receiptId: string,
  reason: string,
  adminUid?: string,
): Promise<{ success: boolean; revertedAmount: number; newBalance: number; debtCreated: number }> {
  if (!receiptId) throw new Error("ID do comprovativo não fornecido.");
  if (!reason.trim()) throw new Error("O motivo da rejeição é obrigatório.");

  const receiptRef = doc(firestoreDb, "receipts", receiptId);
  const snap = await getDoc(receiptRef);
  if (!snap.exists()) {
    throw new Error("Comprovativo não encontrado.");
  }

  const receipt = snap.data() as LilasPurchaseReceipt;
  const targetUid = receipt.userId;
  const now = new Date();
  const existingTimeline = Array.isArray(receipt.timeline) ? receipt.timeline : [];

  let revertedAmount = 0;
  let newBalance = 0;
  let debtCreated = 0;

  if (receipt.credited === true) {
    // A compra já tinha atribuído créditos: reverter estritamente a quantidade desta compra
    const amountToRevert = Number(receipt.lilasAmount);
    revertedAmount = amountToRevert;

    // Buscar saldo atual do utilizador
    let currentBalance = 0;
    try {
      const uDoc = await getDoc(doc(firestoreDb, "users", targetUid));
      if (uDoc.exists()) {
        currentBalance = getUserLilasBalance(uDoc.data());
      }
    } catch (_) {}

    // Calcular novo saldo e dívida
    newBalance = Number((currentBalance - amountToRevert).toFixed(4));
    if (newBalance < 0) {
      debtCreated = Number(Math.abs(newBalance).toFixed(4));
    }

    // Registar movimentação de reversão
    await recordLilasMovement({
      userUid: targetUid,
      type: "adjustment",
      amount: amountToRevert,
      operationType: "reversal",
      operationId: receipt.id,
      description: `Rejeição/anulação de compra de Lilas pelo administrador: ${reason.trim()}. Lilas retiradas: ${formatLilas(amountToRevert)}${debtCreated > 0 ? ` (${formatLilas(debtCreated)} Lilas registadas como dívida por já terem sido utilizadas)` : ""}`,
    });

    // Atualizar dívida e saldo na conta do utilizador
    try {
      await setDoc(
        doc(firestoreDb, "users", targetUid),
        {
          lilasBalance: newBalance,
          "profile.lilasBalance": newBalance,
          lilasDebt: debtCreated,
          lilasUpdatedAt: now.getTime(),
        },
        { merge: true },
      );
    } catch (e) {
      console.warn("[LilasService] Erro ao sincronizar dívida de utilizador:", e);
    }
  }

  // Atualizar recibo para status rejeitado
  await setDoc(
    receiptRef,
    {
      status: "rejected",
      credited: false,
      rejectedReason: reason.trim(),
      rejectedAt: now.toISOString(),
      rejectedBy: adminUid || "admin",
      timeline: [
        ...existingTimeline,
        {
          timestamp: now.toISOString(),
          action: "compra_rejeitada",
          message: `Comprovativo rejeitado pelo administrador. Motivo: ${reason.trim()}.${revertedAmount > 0 ? ` ${formatLilas(revertedAmount)} Lilas revertidas.${debtCreated > 0 ? ` ${formatLilas(debtCreated)} Lilas geradas em dívida.` : ""}` : ""}`,
          actor: "admin",
        },
      ],
      updatedAt: now.getTime(),
    },
    { merge: true },
  );

  // Notificar o comprador com ID estável e idempotente
  try {
    const notifId = getStableNotificationId("lilas_rej", receipt.id);
    await createOrUpdateSystemNotification({
      id: notifId,
      targetUserUid: targetUid,
      title: "Compra de Lilas Rejeitada ⚠️",
      body: `O seu comprovativo de compra de ${formatLilas(receipt.lilasAmount)} Lilas foi rejeitado pelo administrador. Motivo: ${reason.trim()}.${debtCreated > 0 ? ` Foi registada uma dívida de ${formatLilas(debtCreated)} Lilas que será compensada na próxima recarga.` : ""}`,
      type: "lilas_rejected",
      category: "lilas",
      tag: notifId,
      receiptId: receipt.id,
      actionTab: "lilas",
    });
  } catch (notifErr) {
    console.warn("[LilasService] Erro ao enviar notificação de rejeição:", notifErr);
  }

  // Registar auditoria administrativa
  try {
    const opId = `admin_rej_${now.getTime()}_${Math.random().toString(36).substring(2, 7)}`;
    const opRef = doc(firestoreDb, "lilas_admin_operations", opId);
    await setDoc(
      opRef,
      {
        id: opId,
        operationType: "purchase_reversal",
        adminUid: adminUid || "admin",
        targetUserUid: targetUid,
        targetUserName: receipt.userName || "Cliente",
        receiptId: receipt.id,
        revertedAmount,
        debtCreated,
        balanceAfter: newBalance,
        remainingDebt: debtCreated,
        reason: reason.trim(),
        timestamp: now.getTime(),
        createdAt: now.toISOString(),
      },
      { merge: true },
    );
  } catch (_) {}

  return {
    success: true,
    revertedAmount,
    newBalance,
    debtCreated,
  };
}

/**
 * O Administrador anula um pagamento de Lilas anteriormente aprovado.
 */
export async function cancelAndRevertLilasPurchase(
  receiptId: string,
  reason: string,
  adminUid?: string,
): Promise<{ success: boolean; revertedAmount: number; newBalance: number }> {
  const res = await rejectLilasPurchaseReceipt(receiptId, reason, adminUid);
  return {
    success: res.success,
    revertedAmount: res.revertedAmount,
    newBalance: res.newBalance,
  };
}

export interface AdminAssignLilasParams {
  targetUserUid: string;
  lilasAmount: number;
  reason?: string;
  adminNotes?: string;
  adminUid?: string;
  adminName?: string;
}

export interface AdminAssignLilasResult {
  success: boolean;
  operationId: string;
  targetUserUid: string;
  targetUserName: string;
  assignedAmount: number;
  debtCompensated: number;
  netAvailableAdded: number;
  remainingDebt: number;
  monetaryEquivalent: number;
  currency: "MT" | "R$";
  balanceBefore: number;
  balanceAfter: number;
}

/**
 * Atribuição Direta de Lilas pelo Administrador a qualquer conta (ou à própria conta).
 * Regras:
 * 1. Não exige código DUCMA nem compra paga nem comprovativo.
 * 2. Moçambique: 1 Lila = 50 MT (Ex: 10 Lilas = 500 MT, 20 Lilas = 1.000 MT).
 *    Brasil: 1 Lila = R$ 10 (Ex: 10 Lilas = R$ 100, 20 Lilas = R$ 200).
 * 3. Se houver dívida de Lilas, compensa a dívida primeiro:
 *    Ex: Dívida 3, Atribui 10 -> Compensa 3, Disponibiliza 7, Dívida restante 0.
 * 4. Atualiza em tempo real no Firebase, histórico e notificações.
 */
export async function adminAssignLilasToUser(
  params: AdminAssignLilasParams,
): Promise<AdminAssignLilasResult> {
  const { targetUserUid, lilasAmount, reason, adminNotes, adminUid, adminName } = params;

  if (!targetUserUid) {
    throw new Error("Identificador da conta destinatária é obrigatório.");
  }

  const numLilas = Number(lilasAmount);
  if (isNaN(numLilas) || numLilas <= 0) {
    throw new Error("Informe uma quantidade de Lilas válida superior a zero.");
  }

  // 1. Obter dados da conta destinatária
  let targetUser: Partial<User> | null = null;
  try {
    const userDocRef = doc(firestoreDb, "users", targetUserUid);
    const snap = await getDoc(userDocRef);
    if (snap.exists()) {
      targetUser = { ...snap.data(), firebaseUid: targetUserUid };
    } else {
      const localU = await dexieDb.users.where("firebaseUid").equals(targetUserUid).first();
      if (localU) targetUser = localU;
    }
  } catch (err) {
    console.warn("[LilasService] Erro ao carregar dados do utilizador destinatário:", err);
  }

  const targetUserName =
    targetUser?.fullName || targetUser?.shopName || targetUser?.ownerName || "Utilizador";
  const targetUserPhone = targetUser?.phone || "";
  const isBR = targetUser?.country === "BR" || targetUserPhone.startsWith("+55");
  const currency: "MT" | "R$" = isBR ? "R$" : "MT";
  const unitRate = isBR ? 10 : 50;
  const monetaryEquivalent = Number((numLilas * unitRate).toFixed(2));

  // 2. Saldos e Regra de Compensação de Dívida
  const balanceBefore = getUserLilasBalance(targetUser);
  const currentDebt = getUserLilasDebt(targetUser);

  let debtCompensated = 0;
  let netAvailableAdded = numLilas;
  let remainingDebt = 0;

  if (currentDebt > 0) {
    debtCompensated = Number(Math.min(currentDebt, numLilas).toFixed(4));
    netAvailableAdded = Number((numLilas - debtCompensated).toFixed(4));
    remainingDebt = Number((currentDebt - debtCompensated).toFixed(4));
  }

  const balanceAfter = Number((balanceBefore + numLilas).toFixed(4));

  const now = new Date();
  const timestamp = now.getTime();
  const operationId = `admin_assign_${timestamp}_${Math.random().toString(36).substring(2, 7)}`;

  // 3. Descrição detalhada para registo no histórico
  let description = `Atribuição administrativa de Lilas: +${formatLilas(numLilas)} (Equivalente: ${monetaryEquivalent} ${currency})`;
  if (debtCompensated > 0) {
    description += ` • Dívida compensada: ${formatLilas(debtCompensated)} Lilas • Disponibilizadas: ${formatLilas(netAvailableAdded)} Lilas`;
  }
  if (reason && reason.trim()) {
    description += ` • Motivo: ${reason.trim()}`;
  }
  if (adminNotes && adminNotes.trim()) {
    description += ` • Obs: ${adminNotes.trim()}`;
  }

  // 4. Registar movimentação em lilas_movements
  await recordLilasMovement({
    userUid: targetUserUid,
    type: "bonus",
    amount: numLilas,
    operationType: "admin_assignment",
    operationId,
    description,
  });

  // Se houve compensação de dívida, atualizar explicitamente o campo lilasDebt do utilizador
  try {
    const userRef = doc(firestoreDb, "users", targetUserUid);
    const existingEarned = Number(targetUser?.lilasTotalEarned || 0);
    const existingAssigned = Number(targetUser?.lilasAdminAssignedTotal || 0);

    await setDoc(
      userRef,
      {
        lilasBalance: balanceAfter,
        "profile.lilasBalance": balanceAfter,
        lilasDebt: remainingDebt,
        lilasAdminAssignedTotal: Number((existingAssigned + numLilas).toFixed(4)),
        lilasTotalEarned: Number((existingEarned + numLilas).toFixed(4)),
        lilasUpdatedAt: timestamp,
      },
      { merge: true },
    );

    // Atualizar no Dexie local se existir
    const localMatch = await dexieDb.users.where("firebaseUid").equals(targetUserUid).first();
    if (localMatch && localMatch.id) {
      await dexieDb.users.update(localMatch.id, {
        lilasBalance: balanceAfter,
        lilasDebt: remainingDebt,
        lilasAdminAssignedTotal: Number((existingAssigned + numLilas).toFixed(4)),
        lilasTotalEarned: Number((existingEarned + numLilas).toFixed(4)),
        lilasUpdatedAt: timestamp,
      });
    }
  } catch (fsErr) {
    console.warn("[LilasService] Erro ao sincronizar atribuição de Lilas no perfil:", fsErr);
  }

  // 5. Registar na coleção de auditoria lilas_admin_operations
  try {
    const opRef = doc(firestoreDb, "lilas_admin_operations", operationId);
    await setDoc(
      opRef,
      {
        id: operationId,
        operationType: "direct_assignment",
        adminUid: adminUid || "admin",
        adminName: adminName || "Administrador",
        targetUserUid,
        targetUserName,
        targetUserPhone,
        targetUserCountry: isBR ? "BR" : "MZ",
        assignedAmount: numLilas,
        debtCompensated,
        netAvailableAdded,
        remainingDebt,
        balanceBefore,
        balanceAfter,
        monetaryEquivalent,
        currency,
        reason: reason?.trim() || "Bonificação",
        adminNotes: adminNotes?.trim() || "",
        timestamp,
        createdAt: now.toISOString(),
      },
      { merge: true },
    );
  } catch (auditErr) {
    console.warn("[LilasService] Aviso ao salvar auditoria de atribuição de Lilas:", auditErr);
  }

  // 6. Enviar notificação em tempo real para a conta destinatária com ID estável
  try {
    const notifId = getStableNotificationId("lilas_assign", operationId);
    let notifMessage = `Foram atribuídas ${formatLilas(numLilas)} Lilas à sua conta pelo administrador.`;
    if (debtCompensated > 0) {
      notifMessage += ` (${formatLilas(debtCompensated)} Lilas foram aplicadas para compensar dívida anterior).`;
    }
    notifMessage += ` Saldo disponível: ${formatLilas(balanceAfter)} Lilas. Motivo: ${reason?.trim() || "Bonificação"}.`;
    if (adminNotes && adminNotes.trim()) {
      notifMessage += ` (${adminNotes.trim()})`;
    }

    await createOrUpdateSystemNotification({
      id: notifId,
      targetUserUid: targetUserUid,
      title: "💎 Lilas Atribuídas pelo Administrador",
      body: notifMessage,
      type: "lilas_assigned",
      category: "lilas",
      tag: notifId,
      amount: numLilas,
      actionTab: "lilas",
      metadata: { operationId },
    });
  } catch (notifErr) {
    console.warn("[LilasService] Aviso ao enviar notificação de atribuição:", notifErr);
  }

  // 7. Notificar a janela se a conta alvo for a atualmente conectada
  try {
    const cachedUserStr = safeLocalStorage.getItem("minha_banca_user");
    if (cachedUserStr) {
      const parsed = JSON.parse(cachedUserStr);
      if (parsed.firebaseUid === targetUserUid || String(parsed.id) === targetUserUid) {
        parsed.lilasBalance = balanceAfter;
        parsed.lilasDebt = remainingDebt;
        safeLocalStorage.setItem("minha_banca_user", JSON.stringify(parsed));
        window.dispatchEvent(
          new CustomEvent("lilas-balance-updated", { detail: { newBalance: balanceAfter } }),
        );
      }
    }
  } catch (_) {}

  return {
    success: true,
    operationId,
    targetUserUid,
    targetUserName,
    assignedAmount: numLilas,
    debtCompensated,
    netAvailableAdded,
    remainingDebt,
    monetaryEquivalent,
    currency,
    balanceBefore,
    balanceAfter,
  };
}

// ==============================================================
// 10. CONSULTAS E ESTATÍSTICAS PARA O ADMINISTRADOR
// ==============================================================

/**
 * Consulta todas as compras de Lilas (filtradas opcionalmente por utilizador).
 */
export async function getLilasPurchases(userUid?: string): Promise<LilasPurchaseReceipt[]> {
  try {
    let q;
    if (userUid) {
      q = query(
        collection(firestoreDb, "receipts"),
        where("type", "==", "lilas_purchase"),
        where("userId", "==", userUid),
        orderBy("timestamp", "desc"),
      );
    } else {
      q = query(
        collection(firestoreDb, "receipts"),
        where("type", "==", "lilas_purchase"),
        orderBy("timestamp", "desc"),
        limit(150),
      );
    }
    const snap = await getDocs(q);
    const list: LilasPurchaseReceipt[] = [];
    snap.forEach((d) => list.push(d.data() as LilasPurchaseReceipt));
    return list;
  } catch (err) {
    console.warn(
      "[LilasService] Erro com ordenação composta em getLilasPurchases, tentando consulta simples:",
      err,
    );
    try {
      let fallbackQ;
      if (userUid) {
        fallbackQ = query(
          collection(firestoreDb, "receipts"),
          where("type", "==", "lilas_purchase"),
          where("userId", "==", userUid),
          limit(150),
        );
      } else {
        fallbackQ = query(
          collection(firestoreDb, "receipts"),
          where("type", "==", "lilas_purchase"),
          limit(150),
        );
      }
      const snap = await getDocs(fallbackQ);
      const list: LilasPurchaseReceipt[] = [];
      snap.forEach((d) => list.push(d.data() as LilasPurchaseReceipt));
      list.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
      return list;
    } catch (fallbackErr) {
      console.warn("[LilasService] Falha final ao buscar compras de Lilas:", fallbackErr);
      return [];
    }
  }
}

/**
 * Resumo de Lilas de um membro para consulta pelo proprietário ou administrador.
 */
export interface MemberLilasStats {
  userUid: string;
  balance: number;
  formattedBalance: string;
  eligibleOpsCount: number;
  totalSpent: number;
  formattedTotalSpent: string;
  totalEarned: number;
  referenceRate: LilasReferenceRate;
  movementsCount: number;
  isNegativeBalance: boolean;
  recentMovements: LilasMovement[];
}

export async function getMemberLilasStats(
  userUid: string,
  country?: "MZ" | "BR",
): Promise<MemberLilasStats> {
  const movements = await getUserLilasMovements(userUid);

  let memberBalance = 0;
  let totalSpent = 0;
  let totalEarned = 0;
  let eligibleOpsCount = 0;

  try {
    const u = await dexieDb.users.where("firebaseUid").equals(userUid).first();
    if (u) {
      memberBalance = getUserLilasBalance(u);
      eligibleOpsCount = getUserEligibleOpsCount(u);
      totalSpent = u.lilasTotalSpent || 0;
      totalEarned = u.lilasTotalEarned || 0;
    }
  } catch (e) {}

  if (movements.length > 0) {
    if (memberBalance === 0 && movements[0].balanceAfter !== 0) {
      memberBalance = movements[0].balanceAfter;
    }
    const computedSpent = movements
      .filter((m) => m.type === "debit")
      .reduce((sum, m) => sum + m.amount, 0);
    if (computedSpent > totalSpent) {
      totalSpent = computedSpent;
    }
  }

  const rate = getLilasReferenceRate(country || "MZ");

  return {
    userUid,
    balance: memberBalance,
    formattedBalance: formatLilas(memberBalance),
    eligibleOpsCount,
    totalSpent,
    formattedTotalSpent: formatLilas(totalSpent),
    totalEarned,
    referenceRate: rate,
    movementsCount: movements.length,
    isNegativeBalance: memberBalance < 0,
    recentMovements: movements.slice(0, 15),
  };
}

// ==============================================================
// 11. SISTEMA OFICIAL DE CÓDIGO DUCMA E TRANSFERÊNCIA DE LILAS
// ==============================================================

/**
 * Gera um Código DUCMA no formato DUCMA-XXXXXX (ex: DUCMA-7K4P9X)
 */
export function generateRandomDucmaCode(): string {
  const chars = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
  let randomStr = "";
  for (let i = 0; i < 6; i++) {
    randomStr += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return `DUCMA-${randomStr}`;
}

/**
 * Garante que o utilizador possui um Código DUCMA único associado.
 * Se ainda não possuir, gera automaticamente, grava no Dexie e no Firestore.
 */
export async function ensureUserDucmaCode(user: Partial<User> | null | undefined): Promise<string> {
  if (!user) return "DUCMA-000000";

  if (user.ducmaCode && user.ducmaCode.startsWith("DUCMA-")) {
    return user.ducmaCode;
  }

  // Gerar novo Código DUCMA único
  let newCode = generateRandomDucmaCode();
  let attempts = 0;

  // Verificar se já existe no Firestore
  if (user.firebaseUid) {
    while (attempts < 5) {
      try {
        const q = query(
          collection(firestoreDb, "users"),
          where("ducmaCode", "==", newCode),
          limit(1),
        );
        const snap = await getDocs(q);
        if (snap.empty) {
          break; // Código único confirmado!
        }
        newCode = generateRandomDucmaCode();
        attempts++;
      } catch (e) {
        break;
      }
    }
  }

  // Descobrir a banca principal
  let primaryBancaName = user.primaryBancaName || "Minha Banca";
  let primaryBancaId = user.primaryBancaId || "";

  try {
    if (user.firebaseUid) {
      const bancasLocais = await dexieDb.bancas
        .where("ownerUid")
        .equals(user.firebaseUid)
        .toArray();
      if (bancasLocais && bancasLocais.length > 0) {
        const main =
          (bancasLocais as any[]).find((b) => b.isPrincipal || b.type === "principal") ||
          bancasLocais[0];
        primaryBancaName = main.name || primaryBancaName;
        primaryBancaId = main.id || primaryBancaId;
      }
    }
  } catch (e) {}

  // Atualizar localmente no Dexie
  try {
    if (user.id) {
      await dexieDb.users.update(user.id, {
        ducmaCode: newCode,
        primaryBancaName,
        primaryBancaId,
        lilasUpdatedAt: Date.now(),
      });
    } else if (user.firebaseUid) {
      const dbUser = await dexieDb.users.where("firebaseUid").equals(user.firebaseUid).first();
      if (dbUser && dbUser.id) {
        await dexieDb.users.update(dbUser.id, {
          ducmaCode: newCode,
          primaryBancaName,
          primaryBancaId,
          lilasUpdatedAt: Date.now(),
        });
      }
    }

    // Atualizar no LocalStorage
    const cachedUserStr = safeLocalStorage.getItem("minha_banca_user");
    if (cachedUserStr) {
      try {
        const parsed = JSON.parse(cachedUserStr);
        if (parsed.firebaseUid === user.firebaseUid) {
          parsed.ducmaCode = newCode;
          parsed.primaryBancaName = primaryBancaName;
          parsed.primaryBancaId = primaryBancaId;
          safeLocalStorage.setItem("minha_banca_user", JSON.stringify(parsed));
        }
      } catch (e) {}
    }
  } catch (err) {
    console.warn("[LilasService] Erro ao salvar Código DUCMA localmente:", err);
  }

  // Atualizar no Firestore
  if (user.firebaseUid) {
    try {
      const userRef = doc(firestoreDb, "users", user.firebaseUid);
      await setDoc(
        userRef,
        {
          ducmaCode: newCode,
          "profile.ducmaCode": newCode,
          primaryBancaName,
          primaryBancaId,
          lilasUpdatedAt: Date.now(),
        },
        { merge: true },
      );

      // Guardar também na coleção indexada ducma_codes para pesquisa ultrarrápida
      const ducmaDocRef = doc(firestoreDb, "ducma_codes", newCode);
      await setDoc(
        ducmaDocRef,
        {
          code: newCode,
          uid: user.firebaseUid,
          userUid: user.firebaseUid,
          name: user.fullName || user.ownerName || user.shopName || "Utilizador",
          primaryBancaName,
          primaryBancaId,
          createdAt: new Date().toISOString(),
          timestamp: Date.now(),
        },
        { merge: true },
      ).catch(() => {});

      if (primaryBancaId) {
        const bancaRef = doc(firestoreDb, "bancas", primaryBancaId);
        await setDoc(bancaRef, { ducmaCode: newCode }, { merge: true }).catch(() => {});
      }
    } catch (fsErr) {
      console.warn("[LilasService] Erro ao salvar Código DUCMA no Firestore:", fsErr);
    }
  }

  return newCode;
}

export interface DucmaRecipientInfo {
  firebaseUid: string;
  name: string;
  primaryBancaName: string;
  ducmaCode: string;
}

/**
 * Procura um destinatário pelo Código DUCMA (ex: DUCMA-7K4P9X)
 */
export async function lookupDucmaRecipient(ducmaCodeInput: string): Promise<DucmaRecipientInfo> {
  if (!ducmaCodeInput) {
    throw new Error("Informe o Código DUCMA de transferência de Lilas.");
  }

  // Normalizar código
  let cleanCode = ducmaCodeInput.trim().toUpperCase();
  if (!cleanCode.startsWith("DUCMA-")) {
    cleanCode = `DUCMA-${cleanCode.replace(/^DUCMA-?/i, "")}`;
  }

  // Validação de formato (DUCMA- + 6 caracteres)
  if (!/^DUCMA-[A-Z0-9]{6}$/.test(cleanCode)) {
    throw new Error("Formato do código inválido. O Código DUCMA deve ser no formato DUCMA-XXXXXX.");
  }

  // 1. Procurar na coleção indexada /ducma_codes/{code}
  try {
    const codeRef = doc(firestoreDb, "ducma_codes", cleanCode);
    const codeSnap = await getDoc(codeRef);
    if (codeSnap.exists()) {
      const cData = codeSnap.data();
      const resolvedUid = cData.uid || cData.userUid || codeSnap.id;
      if (resolvedUid) {
        return {
          firebaseUid: resolvedUid,
          name: cData.name || cData.userName || "Utilizador DUCMA",
          primaryBancaName: cData.primaryBancaName || cData.shopName || "Minha Banca",
          ducmaCode: cleanCode,
        };
      }
    }
  } catch (err) {
    console.warn("[LilasService] Erro ao consultar ducma_codes:", err);
  }

  // 2. Procurar na coleção /users por ducmaCode ou profile.ducmaCode
  try {
    const q1 = query(
      collection(firestoreDb, "users"),
      where("ducmaCode", "==", cleanCode),
      limit(1),
    );
    const snap1 = await getDocs(q1);
    if (!snap1.empty) {
      const docSnap = snap1.docs[0];
      const userData = docSnap.data() as any;
      const profile = userData.profile || {};
      const name =
        profile.fullName ||
        userData.fullName ||
        profile.shopName ||
        userData.shopName ||
        "Utilizador DUCMA";
      const primaryBancaName =
        profile.primaryBancaName ||
        userData.primaryBancaName ||
        profile.shopName ||
        userData.shopName ||
        "Minha Banca";
      return {
        firebaseUid: userData.firebaseUid || docSnap.id,
        name,
        primaryBancaName,
        ducmaCode: cleanCode,
      };
    }

    const q2 = query(
      collection(firestoreDb, "users"),
      where("profile.ducmaCode", "==", cleanCode),
      limit(1),
    );
    const snap2 = await getDocs(q2);
    if (!snap2.empty) {
      const docSnap = snap2.docs[0];
      const userData = docSnap.data() as any;
      const profile = userData.profile || {};
      const name =
        profile.fullName ||
        userData.fullName ||
        profile.shopName ||
        userData.shopName ||
        "Utilizador DUCMA";
      const primaryBancaName =
        profile.primaryBancaName ||
        userData.primaryBancaName ||
        profile.shopName ||
        userData.shopName ||
        "Minha Banca";
      return {
        firebaseUid: userData.firebaseUid || docSnap.id,
        name,
        primaryBancaName,
        ducmaCode: cleanCode,
      };
    }
  } catch (fsErr) {
    console.warn("[LilasService] Erro ao consultar Firestore por Código DUCMA:", fsErr);
  }

  // 3. Procurar no Dexie local
  try {
    const localUser = await dexieDb.users.where("ducmaCode").equals(cleanCode).first();
    if (localUser) {
      return {
        firebaseUid: localUser.firebaseUid || String(localUser.id),
        name: localUser.fullName || (localUser as any).name || "Utilizador DUCMA",
        primaryBancaName: localUser.primaryBancaName || localUser.shopName || "Minha Banca",
        ducmaCode: cleanCode,
      };
    }
  } catch (e) {}

  throw new Error(
    `Código DUCMA "${cleanCode}" não foi encontrado no sistema. Verifique o código e tente novamente.`,
  );
}

export interface TransferLilasParams {
  sender: User;
  recipientDucmaCode: string;
  amount: number;
}

export interface TransferLilasResult {
  success: boolean;
  senderNewBalance: number;
  recipientName: string;
  recipientBancaName: string;
  recipientDucmaCode: string;
  amountTransferred: number;
  message: string;
}

/**
 * Executa uma transferência real, persistente e segura de Lilas entre duas contas.
 */
export async function transferLilasByDucmaCode(
  params: TransferLilasParams,
): Promise<TransferLilasResult> {
  const { sender, recipientDucmaCode, amount } = params;

  if (!sender || (!sender.firebaseUid && !sender.id)) {
    throw new Error("Sessão expirada. Inicie sessão novamente para transferir Lilas.");
  }

  if (!amount || isNaN(amount) || amount <= 0) {
    throw new Error("A quantidade de Lilas para transferência deve ser maior que zero.");
  }

  const senderBalance = getUserLilasBalance(sender);
  if (senderBalance < amount) {
    throw new Error(
      `Saldo insuficiente. O seu saldo atual é de ${formatLilas(senderBalance)}, mas tentou transferir ${formatLilas(amount)}.`,
    );
  }

  // Procurar o destinatário
  const recipient = await lookupDucmaRecipient(recipientDucmaCode);

  // Impedir auto-transferência
  const senderUid = sender.firebaseUid || String(sender.id);
  if (recipient.firebaseUid === senderUid) {
    throw new Error("Não é possível transferir Lilas para o seu próprio Código DUCMA.");
  }

  const amountFixed = Number(amount.toFixed(4));
  const senderName = sender.fullName || (sender as any).name || "Utilizador";
  const senderDucmaCode = sender.ducmaCode || "DUCMA-SENDER";

  // 1. Debitar do Remetente
  const debitMovement = await recordLilasMovement({
    userUid: senderUid,
    type: "debit",
    amount: amountFixed,
    operationType: "transfer_sent",
    description: `Transferência enviada para ${recipient.name} (${recipient.ducmaCode})`,
  });

  // 2. Creditar no Destinatário
  await recordLilasMovement({
    userUid: recipient.firebaseUid,
    type: "credit",
    amount: amountFixed,
    operationType: "transfer_received",
    description: `Transferência recebida de ${senderName} (${senderDucmaCode})`,
  });

  // 3. Registar o recibo de transferência na coleção lilas_transfers
  const transferId = `trf_lilas_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
  try {
    const trfRef = doc(firestoreDb, "lilas_transfers", transferId);
    await setDoc(
      trfRef,
      {
        id: transferId,
        senderUid,
        senderName,
        senderDucmaCode,
        recipientUid: recipient.firebaseUid,
        recipientName: recipient.name,
        recipientDucmaCode: recipient.ducmaCode,
        amount: amountFixed,
        timestamp: Date.now(),
        createdAt: new Date().toISOString(),
      },
      { merge: true },
    );
  } catch (trfErr) {
    console.warn("[LilasService] Aviso ao registrar lilas_transfers:", trfErr);
  }

  return {
    success: true,
    senderNewBalance: debitMovement.balanceAfter,
    recipientName: recipient.name,
    recipientBancaName: recipient.primaryBancaName,
    recipientDucmaCode: recipient.ducmaCode,
    amountTransferred: amountFixed,
    message: `Transferência de ${formatLilas(amountFixed)} realizada com sucesso para ${recipient.name}!`,
  };
}

export interface AdminAdjustLilasParams {
  userUid: string;
  action: "add" | "deduct" | "set_balance" | "set_debt";
  amount: number;
  reason: string;
  adminUid?: string;
}

/**
 * Executa um ajuste manual administrativo de Lilas em qualquer conta de utilizador.
 * Regista o motivo e a movimentação no histórico e sincroniza em tempo real.
 */
export async function adjustUserLilasManually(params: AdminAdjustLilasParams): Promise<{
  newBalance: number;
  movement: LilasMovement;
}> {
  const { userUid, action, amount, reason } = params;

  if (!userUid) {
    throw new Error("Utilizador inválido para ajuste de Lilas.");
  }

  if (!reason || !reason.trim()) {
    throw new Error("É obrigatório indicar o motivo da alteração manual de Lilas.");
  }

  if (amount < 0 || isNaN(amount)) {
    throw new Error("A quantidade de Lilas deve ser um valor positivo.");
  }

  // 1. Obter saldo atual
  let currentBalance = 0;
  try {
    const userDocRef = doc(firestoreDb, "users", userUid);
    const snap = await getDoc(userDocRef);
    if (snap.exists()) {
      const uData = snap.data() as User;
      currentBalance = getUserLilasBalance(uData);
    } else {
      const localU = await dexieDb.users.where("firebaseUid").equals(userUid).first();
      currentBalance = getUserLilasBalance(localU);
    }
  } catch (err) {
    console.warn("[LilasService] Erro ao carregar saldo atual para ajuste:", err);
  }

  let type: LilasMovementType = "bonus";
  let movementAmount = amount;
  let description = `Ajuste manual pelo Administrador (${reason.trim()})`;

  if (action === "add") {
    type = "bonus";
    movementAmount = amount;
    description = `Crédito/Bónus manual (+${formatLilas(amount)}): ${reason.trim()}`;
  } else if (action === "deduct") {
    type = "debit";
    movementAmount = amount;
    description = `Débito manual (-${formatLilas(amount)}): ${reason.trim()}`;
  } else if (action === "set_balance") {
    const targetBalance = amount;
    const diff = Number((targetBalance - currentBalance).toFixed(4));
    if (diff > 0) {
      type = "bonus";
      movementAmount = diff;
      description = `Ajuste manual de saldo para ${formatLilas(targetBalance)} (+${formatLilas(movementAmount)}): ${reason.trim()}`;
    } else if (diff < 0) {
      type = "adjustment";
      movementAmount = Number(Math.abs(diff).toFixed(4));
      description = `Ajuste manual de saldo para ${formatLilas(targetBalance)} (-${formatLilas(movementAmount)}): ${reason.trim()}`;
    } else {
      throw new Error(`O saldo atual da conta já é ${formatLilas(targetBalance)}.`);
    }
  } else if (action === "set_debt") {
    const targetNegativeBalance = -Math.abs(amount);
    const diff = Number((targetNegativeBalance - currentBalance).toFixed(4));
    if (diff < 0) {
      type = "adjustment";
      movementAmount = Number(Math.abs(diff).toFixed(4));
      description = `Atribuição manual de dívida / saldo negativo de ${formatLilas(targetNegativeBalance)}: ${reason.trim()}`;
    } else if (diff > 0) {
      type = "bonus";
      movementAmount = diff;
      description = `Ajuste de dívida / saldo negativo para ${formatLilas(targetNegativeBalance)}: ${reason.trim()}`;
    } else {
      throw new Error(
        `A conta já possui o saldo negativo correspondente de ${formatLilas(targetNegativeBalance)}.`,
      );
    }
  }

  const movement = await recordLilasMovement({
    userUid,
    type,
    amount: movementAmount,
    operationType: "manual_adjustment",
    description,
  });

  return {
    newBalance: movement.balanceAfter,
    movement,
  };
}
