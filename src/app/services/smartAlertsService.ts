import { Product, Sale, Debt, FinancialLog, User, MemberPermissions, Banca } from "../types";
import { getUserAccountState } from "./subscriptionUtils";
import { formatCurrencyWithSymbol } from "../lib/country";
import { roundAmount } from "./localeService";

export type AlertImportance = "bom" | "info" | "atencao" | "recomendacao" | "urgente";

export interface SmartAlertItem {
  id: string;
  importance: AlertImportance;
  category: "vendas" | "estoque" | "dividas" | "financeiro" | "assinatura" | "equipa";
  title: string;
  explanation: string;
  timestampStr?: string;
  actionLabel?: string;
  actionTab?: "dividas" | "estoque" | "historico" | "vendas" | "configuracoes";
  operatorName?: string;
  read?: boolean;
}

export interface SmartAlertsSummary {
  total: number;
  unread: number;
  bomCount: number;
  infoCount: number;
  atencaoCount: number;
  recomendacaoCount: number;
  urgenteCount: number;
  hasEnoughData: boolean;
}

/**
 * Estratégia das 3 Categorias de Dinheiro da Banca:
 * 1. Capital de Reposição (manter o stock abastecido)
 * 2. Reserva e Compromissos (despesas essenciais e fiados pendentes)
 * 3. Lucro Disponível (lucro real disponível para reinvestimento ou pró-labore)
 */
export interface MoneyCategories {
  replacementCapital: number;
  replacementExplanation: string;
  businessReserve: number;
  pendingDebts: number;
  reserveExplanation: string;
  availableProfit: number;
  profitExplanation: string;
  suggestedReinvestmentRate: number; // ex: 0.25 (25%)
  suggestedReinvestmentAmount: number;
  reinvestmentGuidance: string;
  reinvestPct: number;
  withdrawPct: number;
  trend: "crescer" | "estavel" | "cair" | "sem_dados";
  trendReasons: string[];
  debtRiskLevel: "baixo" | "moderado" | "alto" | "critico";
  debtRiskRatio: number;
  clientDebtTotal: number;
  oldestDebtors: { name: string; phone?: string; remaining: number; daysOpen: number; overdue: boolean }[];
}

/**
 * Maturidade do Histórico da Conta (Respeito rigoroso ao tempo de utilização)
 */
export interface HistoryMaturity {
  days: number;
  level: "dia_1" | "poucos_dias" | "algumas_semanas" | "meses" | "avancado";
  levelLabel: string;
  reliabilityDescription: string;
}

/**
 * Análise Integral do Negócio
 */
export interface BusinessAnalysis {
  // 1. Caixa e Movimentação Imediata
  cashBalance: number;
  todayReceived: number;
  todaySales: number;
  todayPaidOrWithdrawn: number;
  todayExpenses: number;
  todayWithdrawals: number;
  todayProfit: number;

  // 2. Lucro Real vs Faturação vs Despesas
  totalRevenue: number;
  totalCogs: number;
  grossProfit: number;
  totalExpenses: number;
  estimatedProfit: number; // Lucro líquido acumulado

  // 3. Mercadorias e Estoque
  stockInvestment: number;
  stockPotentialRevenue: number;
  stockPotentialProfit: number;
  replacementCapital: number;

  // 4. Compromissos e Dívidas
  pendingCommitments: number;
  debtsOverdueAmount: number;
  debtsDueTodayAmount: number;
  availableAfterCommitments: number;

  // 5. As 3 Categorias de Dinheiro
  categories: MoneyCategories;

  // 6. Monitorização de Saques
  withdrawalsToday: number;
  withdrawalTotal7d: number;
  withdrawalCount7d: number;
  withdrawalTotal30d: number;
  withdrawalCount30d: number;
  withdrawalPurposeMissingCount: number;
  personalWithdrawalsTotal30d: number;
  stockReplenishWithdrawalsTotal30d: number;
  businessExpenseWithdrawalsTotal30d: number;

  // 7. Maturidade do Histórico
  historyDays: number;
  maturity: HistoryMaturity;

  // 8. Reinvestimento
  reinvestmentRate: number | null;
  reinvestmentAmount: number | null;
}

function isSameDay(value: Date | string | number, start: Date): boolean {
  const date = new Date(value);
  return !isNaN(date.getTime()) && date >= start;
}

/**
 * Categorização rigorosa de saques/levantamentos
 */
export type WithdrawalCategoryType =
  | "pessoal"
  | "reposicao_estoque"
  | "despesa_negocio"
  | "transporte"
  | "aluguer"
  | "salario"
  | "transferencia"
  | "emergencia"
  | "nao_registado"
  | "outro";

export interface CategorizedWithdrawal {
  type: WithdrawalCategoryType;
  label: string;
  isPersonal: boolean;
  isStockReplenishment: boolean;
  isBusinessExpense: boolean;
  isMissingPurpose: boolean;
}

export function parseWithdrawalReason(reason?: string): CategorizedWithdrawal {
  if (!reason || !reason.trim()) {
    return {
      type: "nao_registado",
      label: "Finalidade Não Registada",
      isPersonal: false,
      isStockReplenishment: false,
      isBusinessExpense: false,
      isMissingPurpose: true,
    };
  }

  const r = reason.toLowerCase().trim();

  // Se o motivo for apenas um termo genérico, trata como finalidade não especificada
  const genericTerms = [
    "saque",
    "saque total",
    "saque do saldo",
    "saque de caixa",
    "levantamento",
    "retirada",
    "retirada de fundos",
    "retirada total de fundos",
    "retirada do saldo disponível",
    "retirada do saldo disponivel",
    "retirada de caixa",
    "outro",
  ];
  if (genericTerms.includes(r)) {
    return {
      type: "nao_registado",
      label: "Finalidade Não Registada",
      isPersonal: false,
      isStockReplenishment: false,
      isBusinessExpense: false,
      isMissingPurpose: true,
    };
  }

  // 1. Reposição de Estoque / Mercadorias
  if (
    r.includes("estoque") ||
    r.includes("mercadoria") ||
    r.includes("reposição") ||
    r.includes("reposicao") ||
    r.includes("compra de produto") ||
    r.includes("comprar produto") ||
    r.includes("repor")
  ) {
    return {
      type: "reposicao_estoque",
      label: "Reposição de Estoque",
      isPersonal: false,
      isStockReplenishment: true,
      isBusinessExpense: false,
      isMissingPurpose: false,
    };
  }

  // 2. Uso Pessoal / Pró-labore
  if (
    r.includes("pessoal") ||
    r.includes("uso pessoal") ||
    r.includes("retirada de lucro") ||
    r.includes("casa") ||
    r.includes("família") ||
    r.includes("familia") ||
    r.includes("proprietário") ||
    r.includes("dono")
  ) {
    return {
      type: "pessoal",
      label: "Uso Pessoal",
      isPersonal: true,
      isStockReplenishment: false,
      isBusinessExpense: false,
      isMissingPurpose: false,
    };
  }

  // 3. Despesas do Negócio
  if (
    r.includes("despesa") ||
    r.includes("operacional") ||
    r.includes("luz") ||
    r.includes("energia") ||
    r.includes("água") ||
    r.includes("agua") ||
    r.includes("taxa") ||
    r.includes("imposto") ||
    r.includes("licença")
  ) {
    return {
      type: "despesa_negocio",
      label: "Despesas da Banca",
      isPersonal: false,
      isStockReplenishment: false,
      isBusinessExpense: true,
      isMissingPurpose: false,
    };
  }

  // 4. Transporte / Frete
  if (
    r.includes("transporte") ||
    r.includes("frete") ||
    r.includes("combustível") ||
    r.includes("chapa") ||
    r.includes("carreto")
  ) {
    return {
      type: "transporte",
      label: "Transporte e Frete",
      isPersonal: false,
      isStockReplenishment: false,
      isBusinessExpense: true,
      isMissingPurpose: false,
    };
  }

  // 5. Aluguer / Renda
  if (
    r.includes("aluguer") ||
    r.includes("aluguel") ||
    r.includes("renda") ||
    r.includes("espaço")
  ) {
    return {
      type: "aluguer",
      label: "Aluguer e Instalações",
      isPersonal: false,
      isStockReplenishment: false,
      isBusinessExpense: true,
      isMissingPurpose: false,
    };
  }

  // 6. Salário / Ajudante
  if (
    r.includes("salário") ||
    r.includes("salario") ||
    r.includes("comissão") ||
    r.includes("comissao") ||
    r.includes("ajudante") ||
    r.includes("funcionario")
  ) {
    return {
      type: "salario",
      label: "Salário e Pessoal",
      isPersonal: false,
      isStockReplenishment: false,
      isBusinessExpense: true,
      isMissingPurpose: false,
    };
  }

  // 7. Transferência entre caixas / bancos
  if (
    r.includes("transferência") ||
    r.includes("transferencia") ||
    r.includes("depósito no banco") ||
    r.includes("m-pesa") ||
    r.includes("e-mola")
  ) {
    return {
      type: "transferencia",
      label: "Transferência / Carteira",
      isPersonal: false,
      isStockReplenishment: false,
      isBusinessExpense: false,
      isMissingPurpose: false,
    };
  }

  // 8. Emergência
  if (r.includes("emergência") || r.includes("emergencia") || r.includes("urgente")) {
    return {
      type: "emergencia",
      label: "Emergência",
      isPersonal: false,
      isStockReplenishment: false,
      isBusinessExpense: false,
      isMissingPurpose: false,
    };
  }

  return {
    type: "outro",
    label: "Outro Motivo",
    isPersonal: false,
    isStockReplenishment: false,
    isBusinessExpense: false,
    isMissingPurpose: false,
  };
}

export function categorizeWithdrawal(reason?: string): string {
  return parseWithdrawalReason(reason).label;
}

/**
 * Avalia o nível de maturidade do histórico para calibrar a profundidade das análises.
 */
export function evaluateHistoryMaturity(historyDays: number): HistoryMaturity {
  if (historyDays <= 2) {
    return {
      days: historyDays,
      level: "dia_1",
      levelLabel: "Início da Atividade",
      reliabilityDescription:
        "Análise focada em caixa imediata, entradas, saídas e proteção do stock. Médias estatísticas e tendências requerem mais dias de histórico.",
    };
  }
  if (historyDays <= 13) {
    return {
      days: historyDays,
      level: "poucos_dias",
      levelLabel: "Primeiros Padrões",
      reliabilityDescription:
        "Identificação inicial do ritmo de vendas diárias e frequência de levantamentos. Comparações periódicas em formação.",
    };
  }
  if (historyDays <= 29) {
    return {
      days: historyDays,
      level: "algumas_semanas",
      levelLabel: "Comparações Periódicas",
      reliabilityDescription:
        "Comparações semanais fiáveis, deteção de produtos com alto e baixo giro e controlo do custo das mercadorias vendidas.",
    };
  }
  if (historyDays <= 89) {
    return {
      days: historyDays,
      level: "meses",
      levelLabel: "Tendências Consolidadas",
      reliabilityDescription:
        "Histórico consistente com análise de evolução do lucro, margem real e estimativas fundamentadas de reinvestimento.",
    };
  }
  return {
    days: historyDays,
    level: "avancado",
    levelLabel: "Visão Estratégica Completa",
    reliabilityDescription:
      "Previsões estatísticas fundamentadas com base em sazonalidade, retenção de clientes e expansão sustentável.",
  };
}

/**
 * Motor central de análise de dados do negócio
 * Reutiliza os mesmos campos e regras autoritativas da Dashboard:
 * NUNCA confunde vendas com lucro nem saldo com lucro.
 */
export function analyzeBusinessData(params: {
  products: Product[];
  sales: Sale[];
  debts: Debt[];
  logs: FinancialLog[];
  now?: Date;
  countryCode?: string;
}): BusinessAnalysis {
  const {
    products = [],
    sales = [],
    debts = [],
    logs = [],
    now = new Date(),
    countryCode = "MZ",
  } = params;
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
  const nowMs = now.getTime();
  const last7dMs = nowMs - 7 * 86400000;
  const last30dMs = nowMs - 30 * 86400000;

  const activeProducts = products.filter((p) => !p.deleted);
  const activeSales = sales.filter((s) => !s.deleted);
  const activeDebts = debts.filter((d) => !d.deleted && d.status === "pending");
  const activeLogs = logs.filter((l) => !(l as any).deleted);

  // 1. Filtragens temporais
  const todaySalesList = activeSales.filter((s) => isSameDay(s.timestamp, todayStart));
  const todayLogs = activeLogs.filter((l) => isSameDay(l.timestamp, todayStart));

  // 2. Caixa autoritativo (Soma de balanceImpact nos logs de histórico)
  const cashBalance = roundAmount(
    activeLogs.reduce((sum, log) => {
      const bImp =
        typeof log.balanceImpact === "number"
          ? log.balanceImpact
          : parseFloat(log.balanceImpact as any) || 0;
      return sum + bImp;
    }, 0),
  );

  // 3. Entradas de hoje (vendas a pronto, pagamentos de dívidas, depósitos)
  const todayReceived = roundAmount(
    todayLogs
      .filter(
        (l) =>
          l.type === "venda" ||
          l.type === "venda_parcial" ||
          l.type === "pagamento_divida" ||
          l.type === "deposito",
      )
      .reduce((sum, l) => sum + Math.max(0, Number(l.balanceImpact || l.amount || 0)), 0),
  );

  // 4. Vendas totais de hoje (faturamento nominal)
  const todaySales = roundAmount(
    todaySalesList.reduce((sum, s) => sum + Number(s.totalValue || 0), 0),
  );

  // 5. Saídas de hoje (saques, trocos, despesas e compras)
  const todayPaidOrWithdrawn = roundAmount(
    todayLogs
      .filter(
        (l) =>
          l.type === "saque" ||
          l.type === "troco_pago" ||
          l.type === "reposicao_estoque" ||
          l.type === "ajuste",
      )
      .reduce((sum, l) => sum + Math.abs(Number(l.balanceImpact || l.amount || 0)), 0),
  );

  // 6. Saques de hoje
  const todayWithdrawalsLogs = todayLogs.filter((l) => l.type === "saque");
  const todayWithdrawals = roundAmount(
    todayWithdrawalsLogs.reduce(
      (sum, l) => sum + Math.abs(Number(l.amount || l.balanceImpact || 0)),
      0,
    ),
  );

  // 7. Despesas operacionais de hoje (ajustes ou despesas que não sejam reposição nem pessoais)
  const todayExpenses = roundAmount(
    todayLogs
      .filter(
        (l) =>
          l.type === "ajuste" &&
          /despesa|gasto|custo|conta|luz|agua|alug|renda|frete/i.test(
            `${l.title} ${l.description}`,
          ),
      )
      .reduce((sum, l) => sum + Math.abs(Number(l.amount || l.balanceImpact || 0)), 0),
  );

  // 8. Lucro de hoje (lucro proporcional das vendas de hoje + lucro recebido de dívidas)
  const todaySalesProfit = todaySalesList.reduce(
    (sum, s) => sum + Number(s.profitAllocated || s.initialProfit || 0),
    0,
  );
  const todayDebtProfit = todayLogs
    .filter((l) => l.type === "pagamento_divida")
    .reduce((sum, l) => sum + Number(l.profitImpact || 0), 0);
  const todayProfit = roundAmount(todaySalesProfit + todayDebtProfit);

  // 9. Lucro Líquido Acumulado e Faturamento Global
  const totalRevenue = roundAmount(
    activeSales.reduce((sum, s) => sum + Number(s.totalValue || 0), 0),
  );

  // Custo das mercadorias vendidas (COGS)
  const totalCogs = roundAmount(
    activeSales.reduce((sum, s) => {
      return (
        sum +
        (s.items || []).reduce(
          (itemSum, item) => itemSum + Number(item.purchasePrice || 0) * Number(item.quantity || 0),
          0,
        )
      );
    }, 0),
  );

  const grossProfit = roundAmount(Math.max(0, totalRevenue - totalCogs));

  const totalExpenses = roundAmount(
    activeLogs
      .filter(
        (l) =>
          l.type === "ajuste" &&
          /despesa|gasto|custo|conta|luz|agua|alug|renda|frete/i.test(
            `${l.title} ${l.description}`,
          ),
      )
      .reduce((sum, l) => sum + Math.abs(Number(l.amount || l.balanceImpact || 0)), 0),
  );

  // Lucro acumulado real (soma dos impactos em lucro)
  const estimatedProfit = roundAmount(
    activeSales.reduce((sum, s) => sum + Number(s.profitAllocated || s.initialProfit || 0), 0) +
      activeLogs
        .filter((l) => !l.saleId && (l.type === "ajuste" || l.type === "pagamento_divida"))
        .reduce((sum, l) => sum + Number(l.profitImpact || 0), 0),
  );

  // 10. Capital de Reposição (Custo dos itens vendidos hoje que precisam ser repostos para o stock não esvaziar)
  const replacementCapital = roundAmount(
    todaySalesList.reduce((sum, s) => {
      return (
        sum +
        (s.items || []).reduce(
          (itemSum, item) => itemSum + Number(item.purchasePrice || 0) * Number(item.quantity || 0),
          0,
        )
      );
    }, 0),
  );

  // 11. Dinheiro Total Investido em Stock Ativo
  const stockInvestment = roundAmount(
    activeProducts.reduce((sum, p) => {
      return sum + Number(p.purchasePrice || 0) * Math.max(0, Number(p.quantity || 0));
    }, 0),
  );

  const stockPotentialRevenue = roundAmount(
    activeProducts.reduce((sum, p) => {
      return sum + Number(p.sellingPrice || 0) * Math.max(0, Number(p.quantity || 0));
    }, 0),
  );

  const stockPotentialProfit = roundAmount(Math.max(0, stockPotentialRevenue - stockInvestment));

  // 12. Compromissos e Dívidas (Valores a receber de fiados)
  const pendingCommitments = roundAmount(
    activeDebts.reduce((sum, d) => {
      return sum + Math.max(0, Number(d.totalAmount || 0) - Number(d.amountPaid || 0));
    }, 0),
  );

  const debtsOverdueAmount = roundAmount(
    activeDebts
      .filter((d) => d.dueDate && new Date(d.dueDate) < todayStart)
      .reduce(
        (sum, d) => sum + Math.max(0, Number(d.totalAmount || 0) - Number(d.amountPaid || 0)),
        0,
      ),
  );

  const debtsDueTodayAmount = roundAmount(
    activeDebts
      .filter((d) => d.dueDate && isSameDay(d.dueDate, todayStart))
      .reduce(
        (sum, d) => sum + Math.max(0, Number(d.totalAmount || 0) - Number(d.amountPaid || 0)),
        0,
      ),
  );

  // 13. Saldo Disponível Seguro após proteger a reposição
  const availableAfterCommitments = roundAmount(cashBalance - replacementCapital);

  // 14. Análise de Saques (7 e 30 dias)
  const withdrawals7dLogs = activeLogs.filter(
    (l) => l.type === "saque" && new Date(l.timestamp).getTime() >= last7dMs,
  );
  const withdrawals30dLogs = activeLogs.filter(
    (l) => l.type === "saque" && new Date(l.timestamp).getTime() >= last30dMs,
  );

  const withdrawalTotal7d = roundAmount(
    withdrawals7dLogs.reduce(
      (sum, l) => sum + Math.abs(Number(l.amount || l.balanceImpact || 0)),
      0,
    ),
  );
  const withdrawalCount7d = withdrawals7dLogs.length;

  const withdrawalTotal30d = roundAmount(
    withdrawals30dLogs.reduce(
      (sum, l) => sum + Math.abs(Number(l.amount || l.balanceImpact || 0)),
      0,
    ),
  );
  const withdrawalCount30d = withdrawals30dLogs.length;

  let personalWithdrawalsTotal30d = 0;
  let stockReplenishWithdrawalsTotal30d = 0;
  let businessExpenseWithdrawalsTotal30d = 0;
  let withdrawalPurposeMissingCount = 0;

  withdrawals30dLogs.forEach((w) => {
    const parsed = parseWithdrawalReason(w.description || w.title);
    const amt = Math.abs(Number(w.amount || w.balanceImpact || 0));
    if (parsed.isPersonal) personalWithdrawalsTotal30d += amt;
    if (parsed.isStockReplenishment) stockReplenishWithdrawalsTotal30d += amt;
    if (parsed.isBusinessExpense) businessExpenseWithdrawalsTotal30d += amt;
    if (parsed.isMissingPurpose) withdrawalPurposeMissingCount += 1;
  });

  personalWithdrawalsTotal30d = roundAmount(personalWithdrawalsTotal30d);
  stockReplenishWithdrawalsTotal30d = roundAmount(stockReplenishWithdrawalsTotal30d);
  businessExpenseWithdrawalsTotal30d = roundAmount(businessExpenseWithdrawalsTotal30d);

  // 15. Histórico e Maturidade
  const historyDates = activeLogs
    .map((l) => new Date(l.timestamp).getTime())
    .filter(Number.isFinite);
  const historyDays = historyDates.length
    ? Math.floor((nowMs - Math.min(...historyDates)) / 86400000) + 1
    : 1;
  const maturity = evaluateHistoryMaturity(historyDays);

  // 16. As 3 Categorias de Dinheiro
  // Categoria 1: Capital de Reposição = valor real investido no stock ativo (preço de custo).
  // Se o stock estiver vazio, usa o custo das mercadorias vendidas hoje (valor para repor).
  const catReplacement = roundAmount(stockInvestment > 0 ? stockInvestment : replacementCapital);
  const replacementExplanation = `Valor investido nas mercadorias em stock (a preço de custo). É o capital que mantém a banca abastecida.`;

  // Categoria 2: Reserva e Compromissos
  const businessReserve = roundAmount(Math.max(todayExpenses * 3, pendingCommitments * 0.2));
  const reserveExplanation = `Fundo de segurança para cobrir despesas imprevistas e absorver o impacto dos fiados pendentes (${formatCurrencyWithSymbol(pendingCommitments, countryCode)}).`;

  // Categoria 3: Lucro Real Disponível = lucro total realizado menos o que já foi retirado para uso pessoal
  const personalWithdrawalsAll = activeLogs
    .filter((l) => l.type === "saque" && parseWithdrawalReason(l.description || l.title).isPersonal)
    .reduce((sum, l) => sum + Math.abs(Number(l.amount || l.balanceImpact || 0)), 0);
  const availableProfit = roundAmount(Math.max(0, estimatedProfit - personalWithdrawalsAll));
  const profitExplanation = `Lucro realizado da banca que ainda não foi retirado e pode ser reinvestido ou levantado.`;

  // Tendência: lucro dos últimos 30 dias vs 30 dias anteriores
  const last60dMs = nowMs - 60 * 86400000;
  const saleProfit = (s: Sale) => Number(s.profitAllocated || s.initialProfit || 0);
  const saleTime = (s: Sale) => new Date(s.timestamp).getTime();
  const profitLast30d = roundAmount(
    activeSales.filter((s) => saleTime(s) >= last30dMs).reduce((a, s) => a + saleProfit(s), 0),
  );
  const profitPrev30d = roundAmount(
    activeSales
      .filter((s) => saleTime(s) >= last60dMs && saleTime(s) < last30dMs)
      .reduce((a, s) => a + saleProfit(s), 0),
  );

  // Risco de fiados
  const clientDebts = activeDebts.filter((d) => d.type !== "minha");
  const clientDebtTotal = roundAmount(
    clientDebts.reduce(
      (s, d) => s + Math.max(0, Number(d.totalAmount || 0) - Number(d.amountPaid || 0)),
      0,
    ),
  );
  const bancaCapital = Math.max(0, cashBalance) + stockInvestment;
  const debtRiskRatio = bancaCapital > 0 ? clientDebtTotal / bancaCapital : clientDebtTotal > 0 ? 1 : 0;
  const debtRiskLevel: "baixo" | "moderado" | "alto" | "critico" =
    clientDebtTotal <= 0
      ? "baixo"
      : debtRiskRatio >= 0.5 || clientDebtTotal > Math.max(0, cashBalance) * 2
        ? "critico"
        : debtRiskRatio >= 0.3
          ? "alto"
          : debtRiskRatio >= 0.15
            ? "moderado"
            : "baixo";

  const oldestDebtors = clientDebts
    .map((d) => {
      const created = new Date(d.debtCreatedAt || d.timestamp).getTime();
      const remaining = Math.max(0, Number(d.totalAmount || 0) - Number(d.amountPaid || 0));
      const overdue = !!d.dueDate && new Date(d.dueDate) < todayStart;
      return {
        name: d.customerName || "Cliente",
        phone: d.customerPhone,
        remaining: roundAmount(remaining),
        daysOpen: Number.isFinite(created) ? Math.max(0, Math.floor((nowMs - created) / 86400000)) : 0,
        overdue,
      };
    })
    .filter((d) => d.remaining > 0 && (d.overdue || d.daysOpen >= 15))
    .sort((a, b) => b.daysOpen - a.daysOpen)
    .slice(0, 5);

  // Tendência e motivos
  const trendReasons: string[] = [];
  let trend: "crescer" | "estavel" | "cair" | "sem_dados" = "sem_dados";
  if (profitPrev30d > 0) {
    const change = (profitLast30d - profitPrev30d) / profitPrev30d;
    trend = change > 0.1 ? "crescer" : change < -0.1 ? "cair" : "estavel";
    trendReasons.push(
      `Lucro dos últimos 30 dias: ${formatCurrencyWithSymbol(profitLast30d, countryCode)} contra ${formatCurrencyWithSymbol(profitPrev30d, countryCode)} nos 30 dias anteriores (${change >= 0 ? "+" : ""}${Math.round(change * 100)}%).`,
    );
  } else if (profitLast30d > 0) {
    trend = "crescer";
    trendReasons.push(`A banca já gerou ${formatCurrencyWithSymbol(profitLast30d, countryCode)} de lucro nos últimos 30 dias.`);
  }
  if (debtRiskLevel === "alto" || debtRiskLevel === "critico") {
    if (trend === "crescer") trend = "estavel";
    trendReasons.push(`Muito dinheiro preso em fiados (${formatCurrencyWithSymbol(clientDebtTotal, countryCode)}), o que trava a reposição.`);
  }
  if (estimatedProfit > 0 && personalWithdrawalsTotal30d > profitLast30d && profitLast30d > 0) {
    trend = "cair";
    trendReasons.push(`Retiradas pessoais dos últimos 30 dias (${formatCurrencyWithSymbol(personalWithdrawalsTotal30d, countryCode)}) maiores que o lucro gerado.`);
  }
  if (stockInvestment <= 0 && activeProducts.length > 0) {
    trendReasons.push(`O stock está vazio: sem mercadoria não há vendas.`);
  }

  // Percentual recomendado de reinvestimento vs retirada
  let reinvestPct = 50;
  if (trend === "cair" || debtRiskLevel === "critico" || stockInvestment <= 0) reinvestPct = 80;
  else if (debtRiskLevel === "alto") reinvestPct = 70;
  else if (trend === "estavel" || debtRiskLevel === "moderado") reinvestPct = 60;
  else if (trend === "crescer") reinvestPct = 50;
  const withdrawPct = 100 - reinvestPct;

  let reinvestmentRate: number | null = null;
  let reinvestmentAmount: number | null = null;
  let reinvestmentGuidance = "";
  if (availableProfit > 0) {
    reinvestmentRate = reinvestPct / 100;
    reinvestmentAmount = roundAmount(availableProfit * reinvestmentRate);
    const withdrawAmount = roundAmount(availableProfit - reinvestmentAmount);
    const trendText =
      trend === "crescer"
        ? "A banca está a crescer"
        : trend === "cair"
          ? "A banca está a cair"
          : trend === "estavel"
            ? "A banca está estável"
            : "Ainda há pouco histórico";
    reinvestmentGuidance = `${trendText}. Use ${reinvestPct}% do lucro (${formatCurrencyWithSymbol(reinvestmentAmount, countryCode)}) para repor e aumentar a mercadoria, e retire no máximo ${withdrawPct}% (${formatCurrencyWithSymbol(withdrawAmount, countryCode)}) para uso pessoal.`;
  } else {
    reinvestmentGuidance = `Ainda não há lucro livre para retirar. Mantenha todo o dinheiro na banca, proteja o capital de reposição e cobre os fiados pendentes.`;
  }

  const categories: MoneyCategories = {
    replacementCapital: catReplacement,
    replacementExplanation,
    businessReserve,
    pendingDebts: pendingCommitments,
    reserveExplanation,
    availableProfit,
    profitExplanation,
    suggestedReinvestmentRate: reinvestmentRate || 0,
    suggestedReinvestmentAmount: reinvestmentAmount || 0,
    reinvestmentGuidance,
    reinvestPct,
    withdrawPct,
    trend,
    trendReasons,
    debtRiskLevel,
    debtRiskRatio: roundAmount(debtRiskRatio),
    clientDebtTotal,
    oldestDebtors,
  };

  return {
    cashBalance,
    todayReceived,
    todaySales,
    todayPaidOrWithdrawn,
    todayExpenses,
    todayWithdrawals,
    todayProfit,
    totalRevenue,
    totalCogs,
    grossProfit,
    totalExpenses,
    estimatedProfit,
    stockInvestment,
    stockPotentialRevenue,
    stockPotentialProfit,
    replacementCapital,
    pendingCommitments,
    debtsOverdueAmount,
    debtsDueTodayAmount,
    availableAfterCommitments,
    categories,
    withdrawalsToday: todayWithdrawals,
    withdrawalTotal7d,
    withdrawalCount7d,
    withdrawalTotal30d,
    withdrawalCount30d,
    withdrawalPurposeMissingCount,
    personalWithdrawalsTotal30d,
    stockReplenishWithdrawalsTotal30d,
    businessExpenseWithdrawalsTotal30d,
    historyDays,
    maturity,
    reinvestmentRate,
    reinvestmentAmount,
  };
}

export const IMPORTANCE_CONFIG: Record<
  AlertImportance,
  {
    label: string;
    badgeBg: string;
    badgeText: string;
    borderColor: string;
    iconBg: string;
    priority: number;
  }
> = {
  urgente: {
    label: "Urgente",
    badgeBg: "bg-red-100",
    badgeText: "text-red-700 border-red-200",
    borderColor: "border-red-200 bg-red-50/50",
    iconBg: "bg-red-100 text-red-600",
    priority: 1,
  },
  atencao: {
    label: "Atenção",
    badgeBg: "bg-amber-100",
    badgeText: "text-amber-800 border-amber-200",
    borderColor: "border-amber-200 bg-amber-50/50",
    iconBg: "bg-amber-100 text-amber-700",
    priority: 2,
  },
  recomendacao: {
    label: "Recomendação",
    badgeBg: "bg-orange-100",
    badgeText: "text-orange-800 border-orange-200",
    borderColor: "border-orange-200 bg-orange-50/50",
    iconBg: "bg-orange-100 text-[#F97316]",
    priority: 3,
  },
  info: {
    label: "Informação",
    badgeBg: "bg-blue-100",
    badgeText: "text-blue-700 border-blue-200",
    borderColor: "border-blue-200 bg-blue-50/50",
    iconBg: "bg-blue-100 text-blue-600",
    priority: 4,
  },
  bom: {
    label: "Bom",
    badgeBg: "bg-emerald-100",
    badgeText: "text-emerald-700 border-emerald-200",
    borderColor: "border-emerald-200 bg-emerald-50/50",
    iconBg: "bg-emerald-100 text-emerald-600",
    priority: 5,
  },
};

/**
 * Motor Principal de Recomendações e Alertas Inteligentes da IA
 */
export function generateSmartAlerts(params: {
  products: Product[];
  sales: Sale[];
  debts: Debt[];
  logs: FinancialLog[];
  user?: User;
  permissions: MemberPermissions;
  activeBanca?: Banca;
  readNotificationIds: Set<string>;
  now?: Date;
}): { alerts: SmartAlertItem[]; summary: SmartAlertsSummary; analysis: BusinessAnalysis } {
  const {
    products = [],
    sales = [],
    debts = [],
    logs = [],
    user,
    permissions,
    readNotificationIds,
    now = new Date(),
  } = params;
  const alerts: SmartAlertItem[] = [];

  const countryCode = user?.country || "MZ";

  // -------------------------------------------------------------
  // 1. ALERTAS DE CONTA & ASSINATURA (Preservados integralmente)
  // -------------------------------------------------------------
  if (user) {
    const accountStatus = getUserAccountState(user);

    if (accountStatus.state === "novo_utilizador") {
      alerts.push({
        id: "sub-new-account-alert",
        importance: "info",
        category: "assinatura",
        title: "🚀 Ative a Sua Conta",
        explanation:
          "Sua conta foi criada com sucesso. Escolha um plano para ativar o seu comércio e começar a utilizar todas as funções.",
        actionLabel: "Escolher Plano",
        actionTab: "configuracoes",
      });
    } else if (accountStatus.state === "aguardando_pagamento") {
      alerts.push({
        id: "sub-awaiting-payment",
        importance: "info",
        category: "assinatura",
        title: "💳 Pagamento Pendente",
        explanation:
          "Você selecionou um plano. Conclua o pagamento e envie o comprovativo para ativar as funções comerciais.",
        actionLabel: "Concluir Pagamento",
        actionTab: "configuracoes",
      });
    } else if (accountStatus.state === "pagamento_em_analise") {
      alerts.push({
        id: "sub-review-alert",
        importance: "info",
        category: "assinatura",
        title: "⏳ Pagamento em Análise",
        explanation:
          "Comprovativo recebido para aprovação manual. Tem acesso temporário por 24 horas; o período contratado só começa quando o administrador aprovar. Os dados ficam preservados se o prazo terminar ou o pagamento for rejeitado.",
        actionLabel: "Ver Estado",
        actionTab: "configuracoes",
      });
    } else if (accountStatus.state === "plano_expirado") {
      alerts.push({
        id: "sub-expired-alert",
        importance: "urgente",
        category: "assinatura",
        title: "⚠️ Assinatura Expirada",
        explanation:
          "A sua assinatura terminou. Renove o seu plano para continuar a utilizar os recursos comerciais do Minha Banca sem interrupções.",
        actionLabel: "Renovar Assinatura",
        actionTab: "configuracoes",
      });
    } else if (accountStatus.state === "plano_ativo" || accountStatus.state === "plano_teste") {
      const daysRemaining = accountStatus.daysRemaining;
      const expDate = accountStatus.expiresDate;
      const expFormatted =
        expDate && !isNaN(expDate.getTime())
          ? expDate.toLocaleDateString(countryCode === "BR" ? "pt-BR" : "pt-MZ")
          : "";

      if (daysRemaining !== undefined && daysRemaining <= 1 && daysRemaining >= 0) {
        alerts.push({
          id: "sub-expiring-1d",
          importance: "urgente",
          category: "assinatura",
          title: "⚠️ Assinatura Termina Amanhã",
          explanation: `A sua assinatura expira ${daysRemaining === 0 ? "hoje" : "amanhã"}${expFormatted ? ` (${expFormatted})` : ""}. Renove para manter o seu acesso ininterrupto.`,
          actionLabel: "Renovar Hoje",
          actionTab: "configuracoes",
        });
      } else if (daysRemaining !== undefined && daysRemaining > 1 && daysRemaining <= 3) {
        alerts.push({
          id: "sub-expiring-3d",
          importance: "atencao",
          category: "assinatura",
          title: "🔔 Assinatura Termina em 3 Dias",
          explanation: `A sua assinatura termina em ${daysRemaining} dias${expFormatted ? ` (${expFormatted})` : ""}. Renove para continuar a utilizar sem interrupções.`,
          actionLabel: "Renovar Plano",
          actionTab: "configuracoes",
        });
      } else if (daysRemaining !== undefined && daysRemaining > 3 && daysRemaining <= 7) {
        alerts.push({
          id: "sub-expiring-7d",
          importance: "atencao",
          category: "assinatura",
          title: "🔔 Assinatura Termina em 7 Dias",
          explanation: `A sua assinatura expira em ${daysRemaining} dias${expFormatted ? ` (${expFormatted})` : ""}. Mantenha o seu plano em dia.`,
          actionLabel: "Ver Planos",
          actionTab: "configuracoes",
        });
      }
    }

    if ((user as any).pendingProof || (user as any).subscriptionStatus === "pending_approval") {
      alerts.push({
        id: "sub-proof-pending",
        importance: "info",
        category: "assinatura",
        title: "Comprovante em Análise",
        explanation:
          "Pagamento recebido. O seu comprovante está a ser analisado pela administração.",
        actionTab: "configuracoes",
      });
    }
  }

  // -------------------------------------------------------------
  // 2. FILTRAGEM POR BANCA E PREPARAÇÃO DOS DADOS
  // -------------------------------------------------------------
  const targetBancaId = params.activeBanca?.id;
  const activeProducts = products.filter(
    (p) => !p.deleted && (!targetBancaId || p.bancaId === targetBancaId || !p.bancaId),
  );
  const activeSales = sales.filter(
    (s) => !s.deleted && (!targetBancaId || s.bancaId === targetBancaId || !s.bancaId),
  );
  const activeDebts = debts.filter(
    (d) =>
      !d.deleted &&
      d.status === "pending" &&
      (!targetBancaId || d.bancaId === targetBancaId || !d.bancaId),
  );
  const activeLogs = logs.filter(
    (l) => !targetBancaId || l.bancaId === targetBancaId || !l.bancaId,
  );

  const totalRecordsCount =
    activeSales.length + activeProducts.length + activeDebts.length + activeLogs.length;
  const hasEnoughData = totalRecordsCount >= 2;

  // Análise integral consolidada
  const analysis = analyzeBusinessData({
    products: activeProducts,
    sales: activeSales,
    debts: activeDebts,
    logs: activeLogs,
    now,
    countryCode,
  });

  if (!hasEnoughData) {
    alerts.push({
      id: "insufficient-data-welcome",
      importance: "info",
      category: "vendas",
      title: "Assistente Inteligente Pronto",
      explanation:
        "A sua banca está pronta para iniciar. Registe vendas, produtos e despesas para acompanhar em tempo real o fluxo da caixa, a separação de lucro e alertas de stock!",
      actionLabel: "Registar Venda",
      actionTab: "vendas",
    });
  } else {
    // -------------------------------------------------------------
    // 3. TRANSPARÊNCIA TEMPORAL (Maturidade do Histórico)
    // -------------------------------------------------------------
    if (analysis.historyDays <= 3) {
      alerts.push({
        id: "analysis-maturity-day1",
        importance: "info",
        category: "vendas",
        title: "📊 Início da Atividade (Análise Imediata)",
        explanation: `A sua banca possui registos de ${analysis.historyDays} dia(s). O assistente já monitoriza o saldo da caixa (${formatCurrencyWithSymbol(analysis.cashBalance, countryCode)}), as entradas de hoje (${formatCurrencyWithSymbol(analysis.todayReceived, countryCode)}) e a reserva de reposição. Tendências e previsões ficarão mais fiáveis com o decorrer das próximas semanas.`,
        actionLabel: "Ver Histórico",
        actionTab: "historico",
      });
    }

    // -------------------------------------------------------------
    // 4. NOVA ANÁLISE RIGOROSA DOS SAQUES (Levantamentos)
    // -------------------------------------------------------------
    if (permissions.canViewHistory || permissions.canWithdraw) {
      // A. Saques comprometem capital de reposição de stock
      if (analysis.todayWithdrawals > 0 && analysis.availableAfterCommitments < 0) {
        alerts.push({
          id: "withdrawal-cogs-compromised",
          importance: "urgente",
          category: "financeiro",
          title: "🚨 Saques Ameaçam a Reposição de Stock",
          explanation: `Hoje foram retirados ${formatCurrencyWithSymbol(analysis.todayWithdrawals, countryCode)}. Para repor as mercadorias vendidas é necessário reservar ${formatCurrencyWithSymbol(analysis.replacementCapital, countryCode)}. Com este ritmo, a caixa não terá dinheiro suficiente para voltar a encher a banca. Proteja primeiro o capital de reposição.`,
          actionLabel: "Ver Extrato",
          actionTab: "historico",
        });
      } else if (
        analysis.withdrawalTotal7d > 0 &&
        analysis.cashBalance < analysis.replacementCapital * 1.2 &&
        analysis.withdrawalTotal7d > analysis.cashBalance * 0.4
      ) {
        alerts.push({
          id: "withdrawal-weekly-high-risk",
          importance: "atencao",
          category: "financeiro",
          title: "⚠️ Ritmo de Saques Elevado Esta Semana",
          explanation: `Os saques dos últimos 7 dias somam ${formatCurrencyWithSymbol(analysis.withdrawalTotal7d, countryCode)}, representando uma fatia expressiva do dinheiro disponível (${formatCurrencyWithSymbol(analysis.cashBalance, countryCode)}). Recomendamos limitar retiradas pessoais até garantir que o stock vendido seja recomprado.`,
          actionLabel: "Ver Extrato",
          actionTab: "historico",
        });
      }

      // B. Saques sem finalidade registada (Regra de segurança: pedir motivo com respeito, sem acusar)
      if (analysis.withdrawalPurposeMissingCount > 0) {
        alerts.push({
          id: "withdrawal-missing-purpose-alert",
          importance: "info",
          category: "financeiro",
          title: "📝 Indique a Finalidade dos Saques",
          explanation: `Existem ${analysis.withdrawalPurposeMissingCount} saque(s) sem motivo preenchido. Indicar se foi para compra de stock, despesas ou uso pessoal permite calcular o lucro real da sua banca sem distorções.`,
          actionLabel: "Ver Extrato",
          actionTab: "historico",
        });
      }

      // C. Uso pessoal elevado vs Lucro real
      if (analysis.personalWithdrawalsTotal30d > 0 && analysis.estimatedProfit > 0) {
        const personalRatio = analysis.personalWithdrawalsTotal30d / analysis.estimatedProfit;
        if (personalRatio > 0.8) {
          alerts.push({
            id: "withdrawal-personal-profit-ratio",
            importance: "atencao",
            category: "financeiro",
            title: "💸 Saques Pessoais Superiores a 80% do Lucro",
            explanation: `Foram retirados ${formatCurrencyWithSymbol(analysis.personalWithdrawalsTotal30d, countryCode)} para uso pessoal nos últimos 30 dias, face a um lucro estimado de ${formatCurrencyWithSymbol(analysis.estimatedProfit, countryCode)}. Manter parte do lucro na banca é essencial para criar reserva de segurança e comprar mercadorias em maior quantidade.`,
            actionLabel: "Ver Extrato",
            actionTab: "historico",
          });
        }
      }
    }

    // -------------------------------------------------------------
    // 5. EDUCAÇÃO FINANCEIRA: AS 3 CATEGORIAS & REINVESTIMENTO
    // -------------------------------------------------------------
    if (permissions.canViewProfit || permissions.canViewHistory) {
      if (
        analysis.estimatedProfit > 0 &&
        analysis.reinvestmentRate !== null &&
        analysis.reinvestmentAmount !== null
      ) {
        const percentLabel = Math.round(analysis.reinvestmentRate * 100);
        alerts.push({
          id: "smart-reinvestment-strategy",
          importance: "recomendacao",
          category: "financeiro",
          title: "💡 Estratégia de Reinvestimento do Lucro",
          explanation: `O lucro real apurado é de ${formatCurrencyWithSymbol(analysis.categories.availableProfit, countryCode)}, separado do saldo total da caixa (${formatCurrencyWithSymbol(analysis.cashBalance, countryCode)}). Recomendamos reinvestir ${percentLabel}% deste lucro (${formatCurrencyWithSymbol(analysis.reinvestmentAmount, countryCode)}) em novos produtos com alta saída, mantendo 75% para reserva e pró-labore.`,
          actionLabel: "Ver Produtos",
          actionTab: "estoque",
        });
      }
    }

    // -------------------------------------------------------------
    // 6. ANÁLISE DE VENDAS & TENDÊNCIAS
    // -------------------------------------------------------------
    if (permissions.canSell || permissions.canViewHistory) {
      const todayTotal = analysis.todaySales;

      // Ontem
      const yesterdayStart = new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate() - 1,
        0,
        0,
        0,
        0,
      );
      const yesterdayEnd = new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate() - 1,
        23,
        59,
        59,
        999,
      );
      const yesterdaySales = activeSales.filter((s) => {
        const t = new Date(s.timestamp).getTime();
        return t >= yesterdayStart.getTime() && t <= yesterdayEnd.getTime();
      });
      const yesterdayTotal = yesterdaySales.reduce((acc, s) => acc + Number(s.totalValue || 0), 0);

      if (yesterdayTotal > 0 && todayTotal >= yesterdayTotal * 1.25) {
        alerts.push({
          id: "sales-growth-today",
          importance: "bom",
          category: "vendas",
          title: "🚀 Vendas de Hoje em Alta!",
          explanation: `As vendas de hoje (${formatCurrencyWithSymbol(todayTotal, countryCode)}) já superaram em mais de 25% o dia de ontem (${formatCurrencyWithSymbol(yesterdayTotal, countryCode)}).`,
          actionTab: "vendas",
        });
      }

      // Semana atual vs Semana passada
      const dayOfWeek = now.getDay();
      const startOfThisWeek = new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate() - dayOfWeek,
        0,
        0,
        0,
        0,
      );
      const startOfLastWeek = new Date(startOfThisWeek.getTime() - 7 * 86400000);
      const endOfLastWeek = new Date(startOfThisWeek.getTime() - 1);

      const thisWeekSales = activeSales.filter((s) => new Date(s.timestamp) >= startOfThisWeek);
      const lastWeekSales = activeSales.filter((s) => {
        const d = new Date(s.timestamp);
        return d >= startOfLastWeek && d <= endOfLastWeek;
      });

      const thisWeekTotal = thisWeekSales.reduce((acc, s) => acc + Number(s.totalValue || 0), 0);
      const lastWeekTotal = lastWeekSales.reduce((acc, s) => acc + Number(s.totalValue || 0), 0);

      if (lastWeekTotal > 0 && thisWeekTotal > lastWeekTotal * 1.15) {
        const growthPercent = Math.round(((thisWeekTotal - lastWeekTotal) / lastWeekTotal) * 100);
        alerts.push({
          id: "sales-growth-week",
          importance: "bom",
          category: "vendas",
          title: "📈 Crescimento Semanal nas Vendas",
          explanation: `As vendas desta semana (${formatCurrencyWithSymbol(thisWeekTotal, countryCode)}) estão ${growthPercent}% acima da semana anterior (${formatCurrencyWithSymbol(lastWeekTotal, countryCode)}).`,
          actionTab: "vendas",
        });
      } else if (lastWeekTotal > 100 && thisWeekTotal < lastWeekTotal * 0.7 && dayOfWeek >= 4) {
        alerts.push({
          id: "sales-drop-week",
          importance: "atencao",
          category: "vendas",
          title: "📉 Queda no Ritmo de Vendas",
          explanation: `As vendas desta semana (${formatCurrencyWithSymbol(thisWeekTotal, countryCode)}) estão 30% abaixo do mesmo período da semana passada (${formatCurrencyWithSymbol(lastWeekTotal, countryCode)}). Verifique se faltam produtos de grande procura.`,
          actionLabel: "Ver Estoque",
          actionTab: "estoque",
        });
      }

      // Despesas a crescer mais rápido que receitas
      if (
        analysis.todayExpenses > 0 &&
        analysis.todaySales > 0 &&
        analysis.todayExpenses > analysis.todaySales * 0.45
      ) {
        alerts.push({
          id: "expenses-spike-today",
          importance: "atencao",
          category: "financeiro",
          title: "⚠️ Despesas Elevadas em Relação às Vendas",
          explanation: `As despesas de hoje somam ${formatCurrencyWithSymbol(analysis.todayExpenses, countryCode)}, consumindo mais de 45% do faturamento diário (${formatCurrencyWithSymbol(analysis.todaySales, countryCode)}). Reveja os gastos com transporte ou custos avulsos.`,
          actionLabel: "Ver Extrato",
          actionTab: "historico",
        });
      }
    }

    // -------------------------------------------------------------
    // 7. STOCK & PRODUTOS (Esgotados, Baixo Estoque, Top Sellers e Parados)
    // -------------------------------------------------------------
    if (permissions.canViewStock) {
      // A. Esgotados
      const outOfStock = activeProducts.filter((p) => p.quantity <= 0);
      if (outOfStock.length > 0) {
        const firstP = outOfStock[0];
        alerts.push({
          id: `prod-out-stock-${firstP.id}`,
          importance: "urgente",
          category: "estoque",
          title: "🚨 Produto Esgotado na Banca",
          explanation:
            outOfStock.length === 1
              ? `O produto "${firstP.name}" está totalmente esgotado (0 em stock). Reabasteça para não perder vendas.`
              : `Existem ${outOfStock.length} produtos totalmente esgotados (ex: "${firstP.name}"). Reponha com prioridade.`,
          actionLabel: "Ver Estoque",
          actionTab: "estoque",
        });
      }

      // B. Stock Crítico / Baixo
      const lowStock = activeProducts.filter(
        (p) => p.quantity > 0 && p.quantity <= (p.minStock ?? 5),
      );
      if (lowStock.length > 0) {
        const firstLow = lowStock[0];
        alerts.push({
          id: `prod-low-stock-${firstLow.id}`,
          importance: "atencao",
          category: "estoque",
          title: "⚠️ Nível de Stock Crítico",
          explanation:
            lowStock.length === 1
              ? `O produto "${firstLow.name}" possui apenas ${firstLow.quantity} ${firstLow.unit || "un"}(s) restante(s).`
              : `${lowStock.length} produto(s) perto do fim (ex: "${firstLow.name}" com ${firstLow.quantity} un). Prepare a reposição.`,
          actionLabel: "Repor Estoque",
          actionTab: "estoque",
        });
      }

      // C. Produto Mais Vendido (Top Seller nos últimos 7 dias)
      const last7DaysMs = now.getTime() - 7 * 86400000;
      const salesLast7Days = activeSales.filter(
        (s) => new Date(s.timestamp).getTime() >= last7DaysMs,
      );

      const productSalesMap: Record<
        number,
        { name: string; qty: number; total: number; profit: number }
      > = {};
      salesLast7Days.forEach((s) => {
        (s.items || []).forEach((item) => {
          if (!productSalesMap[item.productId]) {
            productSalesMap[item.productId] = { name: item.name, qty: 0, total: 0, profit: 0 };
          }
          productSalesMap[item.productId].qty += Number(item.quantity || 0);
          productSalesMap[item.productId].total +=
            Number(item.sellingPrice || 0) * Number(item.quantity || 0);
          productSalesMap[item.productId].profit +=
            (Number(item.sellingPrice || 0) - Number(item.purchasePrice || 0)) *
            Number(item.quantity || 0);
        });
      });

      const topProductsList = Object.values(productSalesMap).sort((a, b) => b.qty - a.qty);
      if (topProductsList.length > 0 && topProductsList[0].qty >= 3) {
        const topProd = topProductsList[0];
        alerts.push({
          id: `top-product-${topProd.name}`,
          importance: "bom",
          category: "vendas",
          title: "🔥 Produto Campeão de Vendas",
          explanation: `"${topProd.name}" liderou a procura esta semana com ${topProd.qty} unidades vendidas e faturamento de ${formatCurrencyWithSymbol(topProd.total, countryCode)}. Garanta que o fornecedor mantenha este item abastecido.`,
          actionLabel: "Ver Estoque",
          actionTab: "estoque",
        });
      }

      // D. Produtos Parados (>15 dias sem saída e com capital imobilizado)
      const last15DaysMs = now.getTime() - 15 * 86400000;
      const soldProductIdsLast15Days = new Set<number>();

      activeSales.forEach((s) => {
        if (new Date(s.timestamp).getTime() >= last15DaysMs) {
          (s.items || []).forEach((i) => soldProductIdsLast15Days.add(i.productId));
        }
      });

      const stagnantProducts = activeProducts.filter(
        (p) => p.quantity >= 8 && !soldProductIdsLast15Days.has(p.id!),
      );
      if (stagnantProducts.length > 0) {
        const stag = stagnantProducts[0];
        const capitalTied = roundAmount(
          Number(stag.purchasePrice || 0) * Number(stag.quantity || 0),
        );
        alerts.push({
          id: `stagnant-product-${stag.id}`,
          importance: "recomendacao",
          category: "estoque",
          title: "📦 Mercadoria Parada no Stock",
          explanation: `O produto "${stag.name}" está há mais de 15 dias sem nenhuma venda, retendo ${formatCurrencyWithSymbol(capitalTied, countryCode)} de capital imobilizado (${stag.quantity} unidades). Considere uma promoção leve ou redução no preço para recuperar o dinheiro.`,
          actionLabel: "Ver Produto",
          actionTab: "estoque",
        });
      }
    }

    // -------------------------------------------------------------
    // 8. DÍVIDAS & FIADOS (Atrasos e Impacto na Caixa)
    // -------------------------------------------------------------
    if (permissions.canViewDebts) {
      const cat = analysis.categories;
      if (cat.debtRiskLevel === "critico" || cat.debtRiskLevel === "alto") {
        alerts.push({
          id: "debts-risk-stop-credit",
          importance: cat.debtRiskLevel === "critico" ? "urgente" : "atencao",
          category: "dividas",
          title:
            cat.debtRiskLevel === "critico"
              ? "🛑 Pare de vender fiado: risco de quebrar a banca"
              : "⚠️ Fiados muito altos: evite novos fiados",
          explanation: `Os clientes devem ${formatCurrencyWithSymbol(cat.clientDebtTotal, countryCode)}, cerca de ${Math.round(cat.debtRiskRatio * 100)}% do capital da banca (caixa + stock). Não aceite mais fiado até os clientes reduzirem o valor devido, senão faltará dinheiro para repor a mercadoria.`,
          actionLabel: "Cobrar Dívidas",
          actionTab: "dividas",
        });
      }
      if (cat.oldestDebtors.length > 0) {
        const list = cat.oldestDebtors
          .slice(0, 3)
          .map(
            (d) =>
              `${d.name} (${formatCurrencyWithSymbol(d.remaining, countryCode)}, há ${d.daysOpen} dia${d.daysOpen === 1 ? "" : "s"}${d.overdue ? ", vencida" : ""})`,
          )
          .join("; ");
        alerts.push({
          id: "debts-oldest-debtors",
          importance: "atencao",
          category: "dividas",
          title: "👀 Cuidado com clientes que não pagam há muito tempo",
          explanation: `Priorize a cobrança de: ${list}. Evite vender fiado a estas pessoas até pagarem.`,
          actionLabel: "Ver Dívidas",
          actionTab: "dividas",
        });
      }
      if (analysis.debtsOverdueAmount > 0) {
        alerts.push({
          id: "debts-overdue-alert",
          importance: "urgente",
          category: "dividas",
          title: "🔴 Dívidas em Atraso por Cobrar",
          explanation: `Existem ${formatCurrencyWithSymbol(analysis.debtsOverdueAmount, countryCode)} em fiados vencidos. Este valor está a fazer falta no saldo da caixa para reposição de mercadoria. Contacte os clientes para agendar o pagamento.`,
          actionLabel: "Cobrar Dívidas",
          actionTab: "dividas",
        });
      }

      if (analysis.debtsDueTodayAmount > 0) {
        alerts.push({
          id: "debts-due-today-alert",
          importance: "atencao",
          category: "dividas",
          title: "🔔 Dívidas com Vencimento Hoje",
          explanation: `Estão agendados para receber hoje ${formatCurrencyWithSymbol(analysis.debtsDueTodayAmount, countryCode)} de clientes fiadores. Acompanhe as cobranças para reforçar a caixa.`,
          actionLabel: "Ver Dívidas",
          actionTab: "dividas",
        });
      }
    }
  }

  // Ordenação por prioridade de urgência (urgente -> atencao -> recomendacao -> info -> bom)
  alerts.sort(
    (a, b) => IMPORTANCE_CONFIG[a.importance].priority - IMPORTANCE_CONFIG[b.importance].priority,
  );

  // Resumo de contagens
  let bomCount = 0;
  let infoCount = 0;
  let atencaoCount = 0;
  let recomendacaoCount = 0;
  let urgenteCount = 0;
  let unreadCount = 0;

  alerts.forEach((a) => {
    const isRead = readNotificationIds.has(a.id);
    a.read = isRead;
    if (!isRead) unreadCount += 1;

    if (a.importance === "bom") bomCount += 1;
    else if (a.importance === "info") infoCount += 1;
    else if (a.importance === "atencao") atencaoCount += 1;
    else if (a.importance === "recomendacao") recomendacaoCount += 1;
    else if (a.importance === "urgente") urgenteCount += 1;
  });

  return {
    alerts,
    summary: {
      total: alerts.length,
      unread: unreadCount,
      bomCount,
      infoCount,
      atencaoCount,
      recomendacaoCount,
      urgenteCount,
      hasEnoughData,
    },
    analysis,
  };
}
