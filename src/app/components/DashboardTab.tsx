import {
  getLocaleConfig,
  formatCurrency,
  formatCurrencyWithSymbol,
  roundAmount,
  formatQty,
  getCountryDate,
} from "../services/localeService";
import { safeParseDate, safeFormatTime } from "../lib/dateUtils";
import { useState, FormEvent, useMemo } from "react";
import { motion, AnimatePresence } from "motion/react";
import {
  TrendingUp,
  DollarSign,
  Calendar,
  Printer,
  Plus,
  Minus,
  X,
  Clock,
  Briefcase,
  RotateCcw,
  Package,
  Receipt,
  History,
  AlertTriangle,
} from "lucide-react";
import { db, useLiveQuery } from "../db/db";
import { FinancialLog, Sale } from "../types";
import { undoSaleItems } from "../services/financialService";
import { triggerProcessing } from "../lib/processing";
import { usePrintStore } from "../lib/printService";
import { getCancellationNotice, checkPlanHasActiveSubscription } from "../services/accessControl";
import { isAdmin } from "../services/subscriptionService";
import SmartAlerts from "./SmartAlerts";
import QuickSale from "./QuickSale";
import PortalModal from "./PortalModal";
import { useActiveBanca } from "../hooks/useActiveBanca";

interface DashboardTabProps {
  user: any;
  isSubscribed?: boolean;
  onViewPlans?: () => void;
  onNavigateTab?: (tab: string) => void;
}

export default function DashboardTab({
  user,
  isSubscribed = true,
  onViewPlans,
  onNavigateTab,
}: DashboardTabProps) {
  const {
    activeBanca,
    effectivePermissions,
    operator,
    filterByBanca,
    isOwner,
    isBancaSubscribed,
    currentMembership,
    ownerHasActivePlan,
  } = useActiveBanca(user);
  const ownerActive = checkPlanHasActiveSubscription(user, ownerHasActivePlan, isOwner);
  const effectiveSubscribed = isOwner
    ? ownerActive
    : isBancaSubscribed ||
      isSubscribed ||
      (currentMembership?.status === "active" && ownerHasActivePlan !== false);
  const canOperateBanca = effectiveSubscribed;
  const [showDepositModal, setShowDepositModal] = useState(false);
  const [showWithdrawModal, setShowWithdrawModal] = useState(false);

  const rawSales = useLiveQuery(() => db.sales.toArray(), [], [] as Sale[]);
  const rawLogs = useLiveQuery(() => db.history.toArray(), [], [] as FinancialLog[]);
  const rawDebts = useLiveQuery(() => db.debts.toArray(), [], []);

  const sales = useMemo(
    () => filterByBanca(rawSales).filter((s) => !s.deleted),
    [rawSales, filterByBanca],
  );
  const logs = useMemo(
    () => filterByBanca(rawLogs).filter((l: any) => !l.deleted),
    [rawLogs, filterByBanca],
  );
  const debts = useMemo(
    () => filterByBanca(rawDebts).filter((d) => !d.deleted),
    [rawDebts, filterByBanca],
  );

  const generateDashboardReport = (type: string) => {
    let targetSales = sales;
    let targetLogs = logs;
    let period = "Hoje";
    const now = new Date();

    if (type === "relatorio_diario") {
      targetSales = sales.filter(
        (s) => new Date(s.timestamp).toDateString() === now.toDateString(),
      );
      targetLogs = logs.filter((l) => new Date(l.timestamp).toDateString() === now.toDateString());
    } else {
      period = "Este Mês";
      targetSales = sales.filter(
        (s) =>
          new Date(s.timestamp).getMonth() === now.getMonth() &&
          new Date(s.timestamp).getFullYear() === now.getFullYear(),
      );
      targetLogs = logs.filter(
        (l) =>
          new Date(l.timestamp).getMonth() === now.getMonth() &&
          new Date(l.timestamp).getFullYear() === now.getFullYear(),
      );
    }

    const debtPaymentLogs = targetLogs.filter((l) => l.type === "pagamento_divida");
    const debtsPaid = roundAmount(
      debtPaymentLogs.reduce((acc, l) => acc + (Number(l.amount) || 0), 0),
    );
    const debtProfit = roundAmount(
      debtPaymentLogs.reduce((acc, l) => acc + (Number(l.profitImpact) || 0), 0),
    );

    // Calculate upfront cash realized for sales in targetSales
    const initialSalesReceived = targetSales.reduce((acc, s) => {
      if (s.status === "full_debt") return acc;
      const matchingDebt = debts.find((d) => d.saleId === s.id);
      const initialPaid = matchingDebt
        ? Math.max(0, s.totalValue - matchingDebt.totalAmount)
        : s.amountPaid || 0;
      return acc + initialPaid;
    }, 0);

    const initialSalesProfit = targetSales.reduce((acc, s) => {
      if (s.status === "full_debt") return acc;
      const matchingDebt = debts.find((d) => d.saleId === s.id);
      const initialPaid = matchingDebt
        ? Math.max(0, s.totalValue - matchingDebt.totalAmount)
        : s.amountPaid || 0;
      if (s.totalValue > 0 && s.items && s.items.length > 0) {
        const potential =
          s.items.reduce(
            (sum, item) => sum + item.quantity * (item.sellingPrice - item.purchasePrice),
            0,
          ) - (s.discount || 0);
        return acc + roundAmount(potential * (initialPaid / s.totalValue));
      }
      return acc + (s.profitAllocated || 0);
    }, 0);

    const totalSales = roundAmount(initialSalesReceived + debtsPaid);
    const totalReceived = roundAmount(initialSalesReceived + debtsPaid);
    const totalProfit = roundAmount(initialSalesProfit + debtProfit);
    const itemsSold = targetSales.reduce(
      (acc, s) => acc + (s.items || []).reduce((sum, i) => sum + i.quantity, 0),
      0,
    );

    // Sort products by qty
    const productMap: Record<string, number> = {};
    targetSales.forEach((s) =>
      (s.items || []).forEach((i) => {
        productMap[i.name] = (productMap[i.name] || 0) + i.quantity;
      }),
    );
    debtPaymentLogs.forEach((l) =>
      (l.items || []).forEach((i) => {
        productMap[i.name] = (productMap[i.name] || 0) + i.quantity;
      }),
    );
    const topProducts = Object.entries(productMap)
      .map(([name, qty]) => ({ name, qty }))
      .sort((a, b) => b.qty - a.qty)
      .slice(0, 5);

    const doc = {
      type: type,
      number: `REL${Date.now().toString().slice(-6)}`,
      timestamp: new Date(),
      period,
      data: {
        shop: {
          name: user?.shopName,
          owner: user?.ownerName,
          taxId: user?.bancaTaxId,
          address: user?.bancaAddress,
          phone: user?.bancaPhone || user?.phone,
          message: user?.receiptMessage,
        },
        summary: {
          totalSales,
          totalReceived,
          totalProfit,
          debtsCreated: targetSales.reduce((acc, s) => acc + s.amountOwed, 0),
          debtsPaid,
          itemsSold,
        },
        topProducts,
        operator: user?.fullName,
      },
    };
    usePrintStore.getState().openPrintModal(doc);
  };

  const localeConfig = getLocaleConfig(user?.country);

  // Deposit modal states
  const [depositStep, setDepositStep] = useState<1 | 2>(1);
  const [depositType, setDepositType] = useState<"balance" | "profit" | null>(null);
  const [depositAmount, setDepositAmount] = useState("");

  // Withdrawal modal states
  const [withdrawStep, setWithdrawStep] = useState<1 | 2 | 3>(1);
  const [withdrawType, setWithdrawType] = useState<"stock" | "profit" | "total" | null>(null);
  const [withdrawAmount, setWithdrawAmount] = useState("");
  const [selectedQuickReason, setSelectedQuickReason] = useState<string>("");
  const [customReason, setCustomReason] = useState("");

  const openDepositModal = () => {
    if (!effectivePermissions.canDeposit) {
      alert("Você não tem permissão para realizar depósitos nesta banca.");
      return;
    }
    setDepositStep(1);
    setDepositType(null);
    setDepositAmount("");
    setShowDepositModal(true);
  };

  const openWithdrawModal = () => {
    if (!effectivePermissions.canWithdraw) {
      alert("Você não tem permissão para realizar levantamentos/saques nesta banca.");
      return;
    }
    setWithdrawStep(1);
    setWithdrawType(null);
    setWithdrawAmount("");
    setSelectedQuickReason("");
    setCustomReason("");
    setShowWithdrawModal(true);
  };

  // Interactive Chart state
  const [chartFilter, setChartFilter] = useState<"diario" | "semanal" | "mensal">("diario");
  const [hoveredBar, setHoveredBar] = useState<any | null>(null);

  // Undo sale state
  const [undoingSale, setUndoingSale] = useState<Sale | null>(null);
  const [undoQuantities, setUndoQuantities] = useState<Record<number, number>>({});

  const handleOpenUndoModal = (sale: Sale) => {
    setUndoingSale(sale);
    const initialQtys: Record<number, number> = {};
    (sale.items || []).forEach((item) => {
      initialQtys[item.productId] = item.quantity;
    });
    setUndoQuantities(initialQtys);
  };

  // Custom responsive currency card rendering
  const renderCardCurrency = (
    amount: number,
    colorClass: string = "text-neutral-900",
    sizeClass: string = "text-lg min-[360px]:text-xl sm:text-2xl md:text-3xl",
  ) => {
    const config = getLocaleConfig(user?.country);
    const num = isNaN(amount) ? 0 : amount;
    const formatted = formatCurrency(num, user?.country);
    return (
      <span
        className={`font-mono font-black tracking-tight ${colorClass} flex items-baseline leading-none truncate whitespace-nowrap`}
      >
        {config.symbolPosition === "prefix" ? (
          <>
            <span className="text-[0.6em] font-sans font-bold uppercase tracking-wider mr-1 text-neutral-400 shrink-0">
              {config.currencySymbol}
            </span>
            <span className={sizeClass}>{formatted}</span>
          </>
        ) : (
          <>
            <span className={sizeClass}>{formatted}</span>
            <span className="text-[0.6em] font-sans font-bold uppercase tracking-wider ml-1 text-neutral-400 shrink-0">
              {config.currencySymbol}
            </span>
          </>
        )}
      </span>
    );
  };

  // Custom row currency rendering for performance reports
  const renderRowCurrency = (amount: number, colorClass: string = "text-neutral-700") => {
    const config = getLocaleConfig(user?.country);
    const num = isNaN(amount) ? 0 : amount;
    const formatted = formatCurrency(num, user?.country);
    return (
      <span
        className={`font-mono ${colorClass} flex items-baseline leading-none whitespace-nowrap`}
      >
        {config.symbolPosition === "prefix" ? (
          <>
            <span className="text-[0.7em] font-sans font-semibold mr-0.5 opacity-60 shrink-0">
              {config.currencySymbol}
            </span>
            <span>{formatted}</span>
          </>
        ) : (
          <>
            <span>{formatted}</span>
            <span className="text-[0.7em] font-sans font-semibold ml-0.5 opacity-60 shrink-0">
              {config.currencySymbol}
            </span>
          </>
        )}
      </span>
    );
  };

  // Robust formatting function to safely format currencies avoiding NaN, null, or undefined
  const formatCurrencyValue = (val: any): string => {
    if (val === null || val === undefined) return `0,00 ${localeConfig.currencySymbol}`;
    const num = typeof val === "number" ? val : parseFloat(val);
    if (isNaN(num) || !isFinite(num)) return `0,00 ${localeConfig.currencySymbol}`;
    return formatCurrencyWithSymbol(num, user?.country);
  };

  // Load latest moves of the active banca

  const visibleLatestMoves = useMemo(() => {
    const recentSales = sales.map((s) => ({ ...s, _moveType: "sale" as const }));

    const recentPayments = logs
      .filter((l) => l.type === "pagamento_divida")
      .map((l) => ({ ...l, _moveType: "payment" as const }));

    return [...recentSales, ...recentPayments]
      .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
      .slice(0, 6);
  }, [sales, logs]);

  // Calculate live financial balances safely for the active banca
  const { availableBalance, totalProfit, workingCapital } = useMemo(() => {
    let bal = 0;
    let prof = 0;
    logs.forEach((l) => {
      const bImp =
        typeof l.balanceImpact === "number"
          ? l.balanceImpact
          : parseFloat(l.balanceImpact as any) || 0;
      const pImp =
        typeof l.profitImpact === "number"
          ? l.profitImpact
          : parseFloat(l.profitImpact as any) || 0;
      bal += bImp;
      prof += pImp;
    });

    const roundedBal = roundAmount(bal);
    const roundedProf = roundAmount(prof);
    return {
      availableBalance: roundedBal,
      totalProfit: roundedProf,
      workingCapital: roundAmount(Math.max(0, roundedBal - roundedProf)),
    };
  }, [logs]);

  // PERIOD COMPARISONS LOGIC - Timezone Adjusted to User's Country
  const countryNow = getCountryDate(new Date(), user?.country);

  // Helper to set start/end of a date
  const getStartOfDay = (d: Date) =>
    new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0);
  const getEndOfDay = (d: Date) =>
    new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999);

  const startOfToday = getStartOfDay(countryNow);
  const endOfToday = getEndOfDay(countryNow);

  const yesterdayDate = new Date(
    countryNow.getFullYear(),
    countryNow.getMonth(),
    countryNow.getDate() - 1,
  );
  const startOfYesterday = getStartOfDay(yesterdayDate);
  const endOfYesterday = getEndOfDay(yesterdayDate);

  // Current Week (Sunday as first day)
  const dayOfWeek = countryNow.getDay();
  const startOfThisWeek = new Date(
    countryNow.getFullYear(),
    countryNow.getMonth(),
    countryNow.getDate() - dayOfWeek,
    0,
    0,
    0,
    0,
  );

  // Last Week (Sunday to Saturday)
  const startOfLastWeek = new Date(
    startOfThisWeek.getFullYear(),
    startOfThisWeek.getMonth(),
    startOfThisWeek.getDate() - 7,
    0,
    0,
    0,
    0,
  );
  const endOfLastWeek = new Date(
    startOfThisWeek.getFullYear(),
    startOfThisWeek.getMonth(),
    startOfThisWeek.getDate() - 1,
    23,
    59,
    59,
    999,
  );

  // Current Month
  const startOfThisMonth = new Date(countryNow.getFullYear(), countryNow.getMonth(), 1, 0, 0, 0, 0);

  // Last Month
  const startOfLastMonth = new Date(
    countryNow.getFullYear(),
    countryNow.getMonth() - 1,
    1,
    0,
    0,
    0,
    0,
  );
  const endOfLastMonth = new Date(
    countryNow.getFullYear(),
    countryNow.getMonth(),
    0,
    23,
    59,
    59,
    999,
  );

  // Helper to sum sales and profit in a given date range
  // The authoritative source for sales volume is the sales collection (totalValue of all sales: cash, partial, debt)
  // Profit and received funds are computed consistently across sales and logs
  const getStatsForRange = (start: Date, end: Date) => {
    let salesValue = 0;
    let profitValue = 0;
    let receivedValue = 0;
    let salesCount = 0;

    // 1. Authoritative sales aggregation from sales collection
    sales.forEach((sale) => {
      const saleDate = getCountryDate(sale.timestamp, user?.country);
      if (!isNaN(saleDate.getTime()) && saleDate >= start && saleDate <= end) {
        const rawVal =
          sale.totalValue !== undefined && sale.totalValue !== null
            ? sale.totalValue
            : ((sale as any).total ?? (sale as any).amountPaid ?? 0);
        const val = typeof rawVal === "number" ? rawVal : parseFloat(rawVal as any) || 0;

        // Compute initial upfront/cash paid at the time of sale creation
        let initialPaid = 0;
        if (sale.initialPaid !== undefined) {
          initialPaid = Math.min(val, Math.max(0, Number(sale.initialPaid) || 0));
        } else if (sale.status === "full_debt") {
          initialPaid = 0;
        } else {
          const matchingDebt = debts.find(
            (d) =>
              d.saleId === sale.id || ((sale as any).docId && d.saleId === (sale as any).docId),
          );
          if (matchingDebt) {
            initialPaid = Math.max(0, roundAmount(val - (Number(matchingDebt.totalAmount) || 0)));
          } else {
            initialPaid =
              sale.status === "fully_paid" ? val : Math.min(val, Number(sale.amountPaid) || 0);
          }
        }

        // Compute initial profit allocated at the time of sale creation
        let initialProfit = 0;
        if (sale.initialProfit !== undefined) {
          initialProfit = Math.max(0, Number(sale.initialProfit) || 0);
        } else if (val > 0 && (sale as any).items && (sale as any).items.length > 0) {
          const totalPotentialProfit = roundAmount(
            (sale.items || []).reduce(
              (sum, item) =>
                sum + roundAmount(item.quantity * (item.sellingPrice - item.purchasePrice)),
              0,
            ) - (sale.discount || 0),
          );
          initialProfit = roundAmount(totalPotentialProfit * (initialPaid / val));
        } else {
          initialProfit =
            typeof sale.profitAllocated === "number"
              ? sale.profitAllocated
              : parseFloat(sale.profitAllocated as any) || 0;
        }

        if (initialPaid > 0) {
          salesCount++;
        }
        salesValue += initialPaid;
        receivedValue += initialPaid;
        profitValue += initialProfit;
      }
    });

    // 2. Also account for subsequent debt repayments in this period
    logs.forEach((log) => {
      const logDate = getCountryDate(log.timestamp, user?.country);
      if (!isNaN(logDate.getTime()) && logDate >= start && logDate <= end) {
        if (log.type === "pagamento_divida") {
          salesCount++;
          const rawAmt =
            typeof log.amount === "number" ? log.amount : parseFloat(log.amount as any) || 0;
          salesValue += rawAmt;
          receivedValue += rawAmt;
          const rawPImpact =
            typeof log.profitImpact === "number"
              ? log.profitImpact
              : parseFloat(log.profitImpact as any) || 0;
          profitValue += rawPImpact;
        }
      }
    });

    const finalSales = isNaN(salesValue) ? 0 : roundAmount(salesValue);
    const finalProfit = isNaN(profitValue) ? 0 : roundAmount(profitValue);
    const finalReceived = isNaN(receivedValue) ? 0 : roundAmount(receivedValue);

    return {
      sales: Math.max(0, finalSales),
      salesCount,
      profit: Math.max(0, finalProfit),
      received: Math.max(0, finalReceived),
    };
  };

  const hojeStats = getStatsForRange(startOfToday, endOfToday);
  const ontemStats = getStatsForRange(startOfYesterday, endOfYesterday);
  const estaSemanaStats = getStatsForRange(startOfThisWeek, countryNow);
  const semanaPassadaStats = getStatsForRange(startOfLastWeek, endOfLastWeek);
  const esteMesStats = getStatsForRange(startOfThisMonth, countryNow);
  const mesPassadoStats = getStatsForRange(startOfLastMonth, endOfLastMonth);

  // INTERACTIVE CHART DATA GENERATION
  const getChartData = () => {
    if (chartFilter === "diario") {
      // Last 7 days
      const result = [];
      const weekdayNames = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
      for (let i = 6; i >= 0; i--) {
        const d = new Date(countryNow.getTime() - i * 24 * 60 * 60 * 1000);
        const start = getStartOfDay(d);
        const end = getEndOfDay(d);
        const stats = getStatsForRange(start, end);
        result.push({
          label: weekdayNames[d.getDay()],
          dateLabel: d.toLocaleDateString(user?.country === "BR" ? "pt-BR" : "pt-MZ", {
            day: "2-digit",
            month: "2-digit",
          }),
          vendas: stats.sales,
          lucro: stats.profit,
        });
      }
      return result;
    } else if (chartFilter === "semanal") {
      // Last 4 weeks (Sunday as first day)
      const result = [];
      const currentDayOfWeek = countryNow.getDay(); // 0 is Sunday, 1 is Monday, etc.
      const startOfCurrentWeekSunday = getStartOfDay(
        new Date(countryNow.getTime() - currentDayOfWeek * 24 * 60 * 60 * 1000),
      );

      for (let i = 3; i >= 0; i--) {
        const start = getStartOfDay(
          new Date(startOfCurrentWeekSunday.getTime() - i * 7 * 24 * 60 * 60 * 1000),
        );
        const end = getEndOfDay(new Date(start.getTime() + 6 * 24 * 60 * 60 * 1000));
        const stats = getStatsForRange(start, end);
        result.push({
          label: i === 0 ? "Esta Sem." : `Sem. -${i}`,
          dateLabel: `${start.getDate()}/${start.getMonth() + 1} - ${end.getDate()}/${end.getMonth() + 1}`,
          vendas: stats.sales,
          lucro: stats.profit,
        });
      }
      return result;
    } else {
      // Last 6 months
      const result = [];
      const monthNames = [
        "Jan",
        "Fev",
        "Mar",
        "Abr",
        "Mai",
        "Jun",
        "Jul",
        "Ago",
        "Set",
        "Out",
        "Nov",
        "Dez",
      ];
      for (let i = 5; i >= 0; i--) {
        const d = new Date(countryNow.getFullYear(), countryNow.getMonth() - i, 1);
        const start = new Date(d.getFullYear(), d.getMonth(), 1, 0, 0, 0, 0);
        const end = new Date(d.getFullYear(), d.getMonth() + 1, 0, 23, 59, 59, 999);
        const stats = getStatsForRange(start, end);
        result.push({
          label: monthNames[d.getMonth()],
          dateLabel: d.toLocaleDateString(user?.country === "BR" ? "pt-BR" : "pt-MZ", {
            month: "long",
            year: "numeric",
          }),
          vendas: stats.sales,
          lucro: stats.profit,
        });
      }
      return result;
    }
  };

  const chartData = getChartData();

  // ACTION: DEPOSIT
  const handleDepositSubmit = async (e?: FormEvent) => {
    if (e) e.preventDefault();
    if (!effectivePermissions.canDeposit) {
      alert("Você não tem permissão para realizar depósitos nesta banca.");
      return;
    }
    const amountNum = roundAmount(parseFloat(depositAmount));
    if (isNaN(amountNum) || amountNum <= 0 || !depositType) return;

    const logEntry: FinancialLog = {
      timestamp: new Date(),
      type: "deposito",
      title: depositType === "balance" ? "Depósito no Saldo Disponível" : "Depósito no Lucro",
      description:
        depositType === "balance"
          ? "Reforço de capital de giro (Saldo disponível)"
          : "Reforço manual diretamente no lucro",
      amount: amountNum,
      balanceImpact: amountNum,
      profitImpact: depositType === "profit" ? amountNum : 0,
      bancaId: activeBanca.id,
      operatorUid: operator.operatorUid,
      operatorName: operator.operatorName,
      operatorPhone: operator.operatorPhone,
      operatorRole: operator.operatorRole,
    };

    await db.history.add(logEntry);
    setDepositAmount("");
    setShowDepositModal(false);
  };

  // ACTION: WITHDRAWAL
  const handleWithdrawalSubmit = async (overrideReason?: string) => {
    if (!effectivePermissions.canWithdraw) {
      alert("Você não tem permissão para realizar levantamentos/saques nesta banca.");
      return;
    }
    const amountNum = roundAmount(parseFloat(withdrawAmount));
    if (isNaN(amountNum) || amountNum <= 0 || !withdrawType) return;

    let balanceImpact = roundAmount(-amountNum);
    let profitImpact = 0;
    let logType: "saque" = "saque";
    let title = "";
    let defaultReason = "";

    if (withdrawType === "stock") {
      title = "Saque do Saldo Disponível";
      defaultReason = "Retirada do saldo disponível";
      profitImpact = 0; // Does not touch profit
    } else if (withdrawType === "profit") {
      title = "Saque do Lucro";
      defaultReason = "Retirada de lucro";
      profitImpact = roundAmount(-amountNum); // Lowers profit
    } else {
      title = "Saque Total";
      defaultReason = "Retirada total de fundos";
      profitImpact = roundAmount(-Math.min(amountNum, Math.max(0, totalProfit)));
    }

    let finalReason =
      overrideReason !== undefined
        ? overrideReason
        : selectedQuickReason === "Outro"
          ? customReason.trim() || defaultReason
          : selectedQuickReason || defaultReason;

    const logEntry: FinancialLog = {
      timestamp: new Date(),
      type: logType,
      title,
      description: finalReason,
      amount: roundAmount(-amountNum),
      balanceImpact,
      profitImpact,
      bancaId: activeBanca.id,
      operatorUid: operator.operatorUid,
      operatorName: operator.operatorName,
      operatorPhone: operator.operatorPhone,
      operatorRole: operator.operatorRole,
    };

    await db.history.add(logEntry);
    setWithdrawAmount("");
    setSelectedQuickReason("");
    setCustomReason("");
    setShowWithdrawModal(false);
  };

  return (
    <div id="dashboard-tab" className="space-y-6 pb-24">
      {/* Cancellation Notice Banner (Requirement 3) */}
      {!isAdmin(user) &&
        (() => {
          const cancelNotice = getCancellationNotice(user);
          if (!cancelNotice.isCancelled) return null;
          return (
            <div
              id="dashboard-cancellation-banner"
              className="bg-red-50 border-2 border-red-500 rounded-2xl p-4 sm:p-5 shadow-sm space-y-3 animate-fade-in"
            >
              <div className="flex items-start space-x-3">
                <div className="p-2 bg-red-600 text-white rounded-xl shrink-0 mt-0.5 shadow-xs">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div className="space-y-1 min-w-0 flex-1">
                  <h3 className="font-black text-sm text-red-900 uppercase tracking-wide">
                    O seu plano foi cancelado
                  </h3>
                  <p className="text-xs text-red-700 leading-relaxed font-medium">
                    O administrador identificou um problema no comprovativo de pagamento e cancelou
                    esta assinatura.
                  </p>
                  <div className="mt-2 p-3 bg-white/90 rounded-xl border border-red-200 text-xs text-neutral-800 space-y-1">
                    <span className="font-black uppercase text-[10px] text-red-600 block tracking-wider">
                      Motivo registado pelo administrador:
                    </span>
                    <p className="font-bold text-neutral-900 leading-relaxed">
                      {cancelNotice.reason ||
                        "Comprovativo de pagamento rejeitado pelo administrador."}
                    </p>
                  </div>
                  {cancelNotice.cancelledAt && (
                    <p className="text-[10px] text-neutral-500 font-mono pt-1">
                      Cancelado em: {new Date(cancelNotice.cancelledAt).toLocaleString("pt-PT")}
                    </p>
                  )}
                </div>
              </div>
              {onViewPlans && (
                <div className="flex justify-end pt-1">
                  <button
                    type="button"
                    onClick={onViewPlans}
                    className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white rounded-xl text-xs font-black uppercase tracking-wider shadow-sm transition-all cursor-pointer"
                  >
                    Contratar Novo Plano
                  </button>
                </div>
              )}
            </div>
          );
        })()}

      <QuickSale user={user} isSubscribed={canOperateBanca} onViewPlans={onViewPlans} />
      {/* THREE MAIN BALANCE CARDS - Responsive Grid */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 sm:gap-4" id="stats-cards-grid">
        {/* Card 1: Saldo Disponível */}
        <div
          id="card-available-balance"
          className="bg-gradient-to-br from-white to-[#F97316]/5 rounded-2xl p-4 sm:p-5 shadow-xs border border-neutral-200 relative overflow-hidden flex flex-col justify-between"
        >
          <div className="absolute right-0 bottom-0 translate-x-3 translate-y-3 opacity-10 text-[#F97316] pointer-events-none">
            <DollarSign className="w-20 h-20 sm:w-24 sm:h-24" />
          </div>
          <div>
            <span className="text-[10px] sm:text-[11px] font-bold text-neutral-500 uppercase tracking-wider block">
              Saldo Disponível
            </span>
            <div className="mt-1.5 sm:mt-2">
              {renderCardCurrency(
                availableBalance,
                "text-neutral-900",
                "text-base min-[360px]:text-lg sm:text-2xl md:text-3xl",
              )}
            </div>
          </div>

          <p className="text-[9px] sm:text-[10px] text-[#16A34A] font-semibold mt-2.5 sm:mt-3 leading-snug flex items-center">
            <span className="w-1.5 h-1.5 bg-[#16A34A] rounded-full mr-1.5 shrink-0 animate-pulse"></span>
            <span className="truncate">Caixa da {localeConfig.businessLabel}</span>
          </p>
        </div>

        {/* Card 2: Lucro Total */}
        <div
          id="card-total-profit"
          className="bg-white rounded-2xl p-4 sm:p-5 shadow-xs border-y border-r border-neutral-200 border-l-4 border-l-[#16A34A] relative overflow-hidden flex flex-col justify-between"
        >
          <div className="absolute right-0 bottom-0 translate-x-3 translate-y-3 opacity-10 text-[#16A34A] pointer-events-none">
            <TrendingUp className="w-20 h-20 sm:w-24 sm:h-24" />
          </div>
          <div>
            <span className="text-[10px] sm:text-[11px] font-bold text-neutral-500 uppercase tracking-wider block">
              Lucro Total
            </span>
            <div className="mt-1.5 sm:mt-2">
              {effectivePermissions.canViewProfit ? (
                renderCardCurrency(
                  totalProfit,
                  "text-[#16A34A]",
                  "text-base min-[360px]:text-lg sm:text-2xl md:text-3xl",
                )
              ) : (
                <div className="flex items-center space-x-1.5 text-neutral-400 py-1">
                  <span className="font-mono text-base font-black tracking-widest">••••••</span>
                  <span className="text-[9px] font-bold bg-neutral-100 px-1.5 py-0.5 rounded text-neutral-500">
                    Restrito
                  </span>
                </div>
              )}
            </div>
          </div>
          <p className="text-[9px] sm:text-[10px] text-neutral-400 mt-2.5 sm:mt-3 uppercase tracking-wider font-semibold leading-none truncate">
            {effectivePermissions.canViewProfit ? "Apenas Líquido" : "Sem permissão"}
          </p>
        </div>

        {/* Card 3: Saldo sem Lucro (Visible on mobile and desktop) */}
        <div
          id="card-working-capital"
          className="bg-white rounded-2xl p-4 sm:p-5 shadow-xs border border-neutral-200 relative overflow-hidden col-span-2 md:col-span-1 flex flex-col justify-between"
        >
          <div className="absolute right-0 bottom-0 translate-x-3 translate-y-3 opacity-5 text-neutral-500 pointer-events-none">
            <Briefcase className="w-20 h-20 sm:w-24 sm:h-24" />
          </div>
          <div>
            <span className="text-[10px] sm:text-[11px] font-bold text-neutral-500 uppercase tracking-wider block">
              Saldo sem Lucro
            </span>
            <div className="mt-1.5 sm:mt-2">
              {renderCardCurrency(
                workingCapital,
                "text-neutral-500",
                "text-base min-[360px]:text-lg sm:text-2xl md:text-3xl",
              )}
            </div>
          </div>
          <p className="text-[9px] sm:text-[10px] text-neutral-400 mt-2.5 sm:mt-3 uppercase tracking-wider font-semibold leading-none">
            Capital de Giro
          </p>
        </div>

        {/* Desktop Quick Actions Area - Next to Lucro Total */}
        {(effectivePermissions.canDeposit || effectivePermissions.canWithdraw) && (
          <div
            id="desktop-actions-panel"
            className="hidden md:flex flex-col justify-center space-y-2.5 h-full bg-white border border-neutral-200/90 rounded-2xl p-4 shadow-xs"
          >
            <span className="text-[10px] font-bold text-neutral-400 uppercase tracking-wider block text-center mb-0.5">
              Gestão de Caixa
            </span>
            {effectivePermissions.canDeposit && (
              <button
                id="btn-deposit-trigger-desktop"
                onClick={openDepositModal}
                className="w-full bg-[#F97316] hover:bg-[#EA580C] text-white py-2 px-3 rounded-xl shadow-xs transition-all cursor-pointer font-bold text-xs flex items-center justify-center space-x-1.5 active:scale-95"
              >
                <Plus className="w-3.5 h-3.5 stroke-[3]" />
                <span>Depositar</span>
              </button>
            )}
            {effectivePermissions.canWithdraw && (
              <button
                id="btn-withdraw-trigger-desktop"
                onClick={openWithdrawModal}
                className="w-full bg-red-600 hover:bg-red-700 text-white py-2 px-3 rounded-xl shadow-xs transition-all cursor-pointer font-bold text-xs flex items-center justify-center space-x-1.5 active:scale-95"
              >
                <Minus className="w-3.5 h-3.5 stroke-[3]" />
                <span>{user?.country === "BR" ? "Sacar" : "Levantar"}</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* MOBILE QUICK FINANCIAL ACTIONS (Depositar, Levantar, Ver Estoque - Adapted to width, NO horizontal scroll) */}
      <div id="dashboard-mobile-actions" className="md:hidden grid grid-cols-3 gap-2.5 w-full">
        {effectivePermissions.canDeposit && (
          <button
            type="button"
            id="mobile-action-deposit"
            onClick={openDepositModal}
            className="flex flex-col items-center justify-center py-2.5 px-2 rounded-xl bg-[#F97316] hover:bg-[#EA580C] text-white text-xs font-black transition-all cursor-pointer border border-orange-400/50 active:scale-95 shadow-xs"
          >
            <Plus className="w-4 h-4 stroke-[3] mb-1" />
            <span className="truncate">Depositar</span>
          </button>
        )}

        {effectivePermissions.canWithdraw && (
          <button
            type="button"
            id="mobile-action-withdraw"
            onClick={openWithdrawModal}
            className="flex flex-col items-center justify-center py-2.5 px-2 rounded-xl bg-red-50 hover:bg-red-100 text-red-700 text-xs font-black transition-all cursor-pointer border border-red-300 active:scale-95 shadow-2xs"
          >
            <Minus className="w-4 h-4 stroke-[3] mb-1 text-red-600" />
            <span className="truncate">{user?.country === "BR" ? "Sacar" : "Levantar"}</span>
          </button>
        )}

        <button
          type="button"
          id="mobile-action-stock"
          onClick={() => onNavigateTab?.("estoque")}
          className="flex flex-col items-center justify-center py-2.5 px-2 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 text-xs font-black transition-all cursor-pointer border border-amber-300 active:scale-95 shadow-2xs"
        >
          <Package className="w-4 h-4 text-amber-600 mb-1 stroke-[2.3]" />
          <span className="truncate">Ver Estoque</span>
        </button>
      </div>

      {/* DESKTOP ONLY QUICK SHORTCUTS ROW - Clean, fast and accessible */}
      <div
        id="dashboard-quick-shortcuts"
        className="hidden md:flex bg-white border border-neutral-200/80 rounded-2xl p-3 shadow-xs items-center justify-between gap-2"
      >
        <span className="text-[11px] font-black text-neutral-600 uppercase tracking-wider pl-1 shrink-0">
          Ações Rápidas:
        </span>
        <div className="flex items-center space-x-2.5">
          <button
            type="button"
            onClick={() => onNavigateTab?.("estoque")}
            className="flex items-center space-x-1.5 px-3.5 py-2 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 text-xs font-bold transition-all cursor-pointer shrink-0 border border-amber-300/90 shadow-2xs active:scale-95"
          >
            <Package className="w-4 h-4 text-amber-600 stroke-[2.3]" />
            <span>Ver Estoque</span>
          </button>

          <button
            type="button"
            onClick={() => onNavigateTab?.("dividas")}
            className="flex items-center space-x-1.5 px-3.5 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold transition-all cursor-pointer shrink-0 border border-rose-300/90 shadow-2xs active:scale-95"
          >
            <Receipt className="w-4 h-4 text-rose-600 stroke-[2.3]" />
            <span>Ver Dívidas</span>
          </button>

          <button
            type="button"
            onClick={() => onNavigateTab?.("historico")}
            className="flex items-center space-x-1.5 px-3.5 py-2 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-bold transition-all cursor-pointer shrink-0 border border-blue-300/90 shadow-2xs active:scale-95"
          >
            <History className="w-4 h-4 text-blue-600 stroke-[2.3]" />
            <span>Extrato</span>
          </button>
        </div>
      </div>

      {/* PERFORMANCE & RECENT SALES GRID (STACKED ON MOBILE, SIDE-BY-SIDE ON DESKTOP) */}
      <div
        className="grid grid-cols-1 lg:grid-cols-12 gap-6 animate-fade-in"
        id="performance-sales-grid"
      >
        {/* Left column: Comparative Reports (relatórios de desempenho) */}
        <div
          id="comparative-reports-container"
          className="lg:col-span-8 bg-white border border-neutral-200 rounded-3xl p-5 shadow-xs"
        >
          <div className="flex items-center space-x-2 mb-4">
            <Calendar className="w-5 h-5 text-[#F97316]" />
            <h3 className="text-sm font-bold text-neutral-800">Relatórios de Desempenho</h3>
          </div>
          <div className="flex space-x-2 mb-4">
            <button
              onClick={() => generateDashboardReport("relatorio_diario")}
              className="flex-1 p-2 bg-blue-50 text-blue-600 rounded-lg text-xs font-bold flex items-center justify-center space-x-1 hover:bg-blue-100 transition-colors"
            >
              <Printer className="w-3.5 h-3.5" /> <span>Diário</span>
            </button>
            <button
              onClick={() => generateDashboardReport("relatorio_mensal")}
              className="flex-1 p-2 bg-blue-50 text-blue-600 rounded-lg text-xs font-bold flex items-center justify-center space-x-1 hover:bg-blue-100 transition-colors"
            >
              <Printer className="w-3.5 h-3.5" /> <span>Mensal</span>
            </button>
          </div>

          <div className="space-y-2.5">
            {/* Header row */}
            <div className="grid grid-cols-3 text-[10px] font-black text-neutral-400 uppercase tracking-wider pb-2 border-b border-neutral-100 px-3">
              <span className="text-left">Período</span>
              <span className="text-center">Vendas</span>
              <span className="text-right">Lucro</span>
            </div>
            {/* Periods rendering with beautiful internal cards and custom soft borders/dividers */}
            {[
              {
                label: "Hoje",
                stats: hojeStats,
                cardStyle: "bg-orange-50/25 border-l-4 border-l-[#F97316] border-neutral-100",
              },
              {
                label: "Ontem",
                stats: ontemStats,
                cardStyle: "bg-neutral-50/40 border-l-4 border-l-neutral-300 border-neutral-100",
              },
              {
                label: "Esta Semana",
                stats: estaSemanaStats,
                cardStyle: "bg-emerald-50/25 border-l-4 border-l-emerald-500 border-neutral-100",
              },
              {
                label: "Sem. Pass.",
                stats: semanaPassadaStats,
                cardStyle: "bg-neutral-50/40 border-l-4 border-l-neutral-300 border-neutral-100",
              },
              {
                label: "Este Mês",
                stats: esteMesStats,
                cardStyle: "bg-blue-50/25 border-l-4 border-l-blue-400 border-neutral-100",
              },
              {
                label: "Mês Pass.",
                stats: mesPassadoStats,
                cardStyle: "bg-neutral-50/40 border-l-4 border-l-neutral-300 border-neutral-100",
              },
            ].map((row, idx) => (
              <div
                key={idx}
                className={`grid grid-cols-3 items-center text-[11px] sm:text-xs p-3 rounded-xl border shadow-2xs ${row.cardStyle} transition-all hover:translate-x-0.5 duration-150`}
              >
                <span className="font-bold text-neutral-800 truncate pr-1 text-left">
                  {row.label}
                </span>
                <div className="flex justify-center">
                  {renderRowCurrency(row.stats.sales, "text-neutral-800 font-bold")}
                </div>
                <div className="flex justify-end">
                  {effectivePermissions.canViewProfit ? (
                    renderRowCurrency(row.stats.profit, "text-emerald-600 font-extrabold")
                  ) : (
                    <span className="text-neutral-400 font-mono">••••</span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Right column: Últimas Movimentações */}
        <div
          id="recent-sales-container"
          className="lg:col-span-4 bg-white border border-neutral-200 rounded-3xl p-5 shadow-xs flex flex-col justify-between"
        >
          <div>
            <div className="flex items-center space-x-2 mb-4">
              <Clock className="w-5 h-5 text-[#F97316]" />
              <h3 className="text-sm font-bold text-neutral-800">Últimas Movimentações</h3>
            </div>

            {visibleLatestMoves && visibleLatestMoves.length > 0 ? (
              <div className="space-y-3 max-h-[365px] overflow-y-auto pr-1">
                {visibleLatestMoves.map((move: any) => {
                  const moveDate = safeParseDate(move.timestamp);

                  if (move._moveType === "sale") {
                    const canUndo =
                      (effectivePermissions.canManageDebts ||
                        operator.operatorRole === "owner" ||
                        operator.operatorRole === "manager") &&
                      Date.now() - (moveDate ? moveDate.getTime() : 0) < 24 * 60 * 60 * 1000;
                    return (
                      <div
                        key={`sale-${move.id}`}
                        className="p-3 bg-neutral-50/60 hover:bg-neutral-50 border border-neutral-100 rounded-2xl transition-all flex flex-col space-y-1.5"
                      >
                        <div className="flex justify-between items-start">
                          <div className="text-[11px] font-bold text-neutral-800 flex flex-col space-y-0.5 max-w-[70%]">
                            {move.items?.map((it: any, i: number) => (
                              <span key={i} className="truncate text-neutral-600 font-medium">
                                <strong className="text-neutral-800 font-bold">
                                  {formatQty(it.quantity, user?.country)}x
                                </strong>{" "}
                                {it.name}
                              </span>
                            ))}
                          </div>
                          <div className="flex items-center space-x-1 shrink-0">
                            <span className="text-[9px] text-neutral-400 font-bold font-mono">
                              {safeFormatTime(move.timestamp, "pt-MZ", {
                                hour: "2-digit",
                                minute: "2-digit",
                              })}
                            </span>
                            {canUndo && (
                              <button
                                onClick={() => handleOpenUndoModal(move)}
                                title="Desfazer esta venda"
                                className="p-1 rounded-md hover:bg-red-50 text-neutral-400 hover:text-red-500 transition-colors cursor-pointer"
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>

                        <div className="flex justify-between items-center text-[11px] border-t border-neutral-200/40 pt-1.5 mt-1">
                          <div className="text-neutral-500 font-medium">
                            Total:{" "}
                            <span className="font-bold font-mono text-neutral-800">
                              {formatCurrencyValue(move.totalValue)}
                            </span>
                          </div>
                          <div className="text-[#16A34A] font-bold flex items-center space-x-0.5">
                            <span className="text-[9px] uppercase tracking-wider text-neutral-400 font-bold">
                              Lucro:
                            </span>
                            <span className="font-mono font-extrabold">
                              {effectivePermissions.canViewProfit
                                ? formatCurrencyValue(move.profitAllocated)
                                : "••••"}
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  } else {
                    // Payment type
                    return (
                      <div
                        key={`pay-${move.id || Math.random()}`}
                        className="p-3 bg-blue-50/40 hover:bg-blue-50/60 border border-blue-100 rounded-2xl transition-all flex flex-col space-y-1.5"
                      >
                        <div className="flex justify-between items-start">
                          <div className="text-[11px] font-bold text-blue-900 flex flex-col space-y-0.5 max-w-[70%]">
                            <span>{move.title}</span>
                            <span className="truncate text-blue-600/70 font-medium text-[10px]">
                              {move.description}
                            </span>
                          </div>
                          <div className="flex items-center space-x-1 shrink-0">
                            <span className="text-[9px] text-blue-400 font-bold font-mono">
                              {safeFormatTime(move.timestamp, "pt-MZ", {
                                hour: "2-digit",
                                minute: "2-digit",
                              })}
                            </span>
                          </div>
                        </div>

                        <div className="flex justify-between items-center text-[11px] border-t border-blue-200/40 pt-1.5 mt-1">
                          <div className="text-blue-600 font-medium">
                            Recebido:{" "}
                            <span className="font-bold font-mono text-blue-700">
                              {formatCurrencyValue(move.amount)}
                            </span>
                          </div>
                          {effectivePermissions.canViewProfit &&
                            move.profitImpact !== undefined &&
                            move.profitImpact !== 0 && (
                              <div className="text-[#16A34A] font-bold flex items-center space-x-0.5">
                                <span className="text-[9px] uppercase tracking-wider text-neutral-400 font-bold">
                                  Lucro:
                                </span>
                                <span className="font-mono font-extrabold">
                                  +{formatCurrencyValue(move.profitImpact)}
                                </span>
                              </div>
                            )}
                        </div>
                      </div>
                    );
                  }
                })}
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center py-12 text-center text-neutral-400">
                <span className="text-2xl mb-1">📋</span>
                <p className="text-[11px] font-bold">Nenhuma movimentação hoje</p>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* INTERACTIVE SALES EVOLUTION CHART (REORGANIZED - NOW SECOND) */}
      <div
        id="sales-chart-container"
        className="bg-white border border-neutral-200 rounded-2xl p-5 shadow-xs w-full"
      >
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 mb-6">
          <div className="flex items-center space-x-3 flex-wrap gap-y-2">
            <div className="flex items-center space-x-2">
              <TrendingUp className="w-5 h-5 text-[#F97316]" />
              <h3 className="text-sm font-bold text-neutral-800">Evolução das Vendas</h3>
            </div>
            {/* Visual Legend */}
            <div className="flex items-center space-x-3 text-xs font-semibold text-neutral-500 pl-2 sm:border-l border-neutral-200">
              <div className="flex items-center space-x-1.5">
                <span
                  className="w-3 h-3 rounded-full"
                  style={{ backgroundColor: "var(--chart-sales-stroke, var(--app-primary))" }}
                ></span>
                <span>Vendas Totais</span>
              </div>
              <div className="flex items-center space-x-1.5">
                <span
                  className="w-3 h-3 rounded-full"
                  style={{ backgroundColor: "var(--chart-profit-stroke, #16A34A)" }}
                ></span>
                <span>Lucro Líquido</span>
              </div>
            </div>
          </div>

          <div className="flex bg-orange-50/70 p-1 rounded-xl border border-orange-200/80 text-xs font-bold self-end sm:self-auto space-x-1">
            {(["diario", "semanal", "mensal"] as const).map((filter) => (
              <button
                key={filter}
                id={`chart-filter-${filter}`}
                onClick={() => setChartFilter(filter)}
                className={`px-3 py-1.5 rounded-lg transition-all capitalize cursor-pointer active:scale-95 ${
                  chartFilter === filter
                    ? "bg-[#F97316] text-white font-black shadow-xs"
                    : "bg-white text-neutral-700 border border-orange-200/70 hover:bg-orange-100/70 hover:text-[#F97316]"
                }`}
              >
                {filter}
              </button>
            ))}
          </div>
        </div>

        {/* Modern SVG Line & Area Chart (100% Fluid Width) */}
        <div
          className="h-64 sm:h-72 md:h-80 relative w-full pt-2 pb-2 animate-fade-in"
          id="modern-chart-visual"
        >
          {(() => {
            const maxVal = Math.max(...chartData.map((d: any) => Math.max(d.vendas, d.lucro)), 100);
            const paddingLeft = 70;
            const paddingRight = 20;
            const paddingTop = 25;
            const paddingBottom = 45;
            const width = 1000;
            const height = 300;
            const plotWidth = width - paddingLeft - paddingRight;
            const plotHeight = height - paddingTop - paddingBottom;

            const pointsVendas = chartData.map((data: any, idx: number) => {
              const x =
                paddingLeft +
                (chartData.length > 1 ? (idx / (chartData.length - 1)) * plotWidth : plotWidth / 2);
              const y = paddingTop + plotHeight - (data.vendas / maxVal) * plotHeight;
              return { x, y, data };
            });

            const pointsLucro = chartData.map((data: any, idx: number) => {
              const x =
                paddingLeft +
                (chartData.length > 1 ? (idx / (chartData.length - 1)) * plotWidth : plotWidth / 2);
              const y = paddingTop + plotHeight - (data.lucro / maxVal) * plotHeight;
              return { x, y, data };
            });

            const getSmoothPath = (pts: { x: number; y: number }[]) => {
              if (pts.length === 0) return "";
              let path = `M ${pts[0].x} ${pts[0].y}`;
              for (let i = 0; i < pts.length - 1; i++) {
                const p1 = pts[i];
                const p2 = pts[i + 1];
                const cp1x = p1.x + (p2.x - p1.x) / 3;
                const cp1y = p1.y;
                const cp2x = p1.x + (2 * (p2.x - p1.x)) / 3;
                const cp2y = p2.y;
                path += ` C ${cp1x} ${cp1y}, ${cp2x} ${cp2y}, ${p2.x} ${p2.y}`;
              }
              return path;
            };

            const getAreaPath = (pts: { x: number; y: number }[]) => {
              if (pts.length === 0) return "";
              const linePath = getSmoothPath(pts);
              const bottomY = paddingTop + plotHeight;
              return `${linePath} L ${pts[pts.length - 1].x} ${bottomY} L ${pts[0].x} ${bottomY} Z`;
            };

            const pathVendas = getSmoothPath(pointsVendas);
            const areaVendas = getAreaPath(pointsVendas);

            const pathLucro = getSmoothPath(pointsLucro);
            const areaLucro = getAreaPath(pointsLucro);

            return (
              <div className="w-full h-full relative">
                <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-full overflow-visible">
                  <defs>
                    <linearGradient id="gradientVendas" x1="0" y1="0" x2="0" y2="1">
                      <stop
                        offset="0%"
                        stopColor="var(--chart-sales-stroke, var(--app-primary))"
                        stopOpacity="0.3"
                      />
                      <stop
                        offset="100%"
                        stopColor="var(--chart-sales-stroke, var(--app-primary))"
                        stopOpacity="0.0"
                      />
                    </linearGradient>
                    <linearGradient id="gradientLucro" x1="0" y1="0" x2="0" y2="1">
                      <stop
                        offset="0%"
                        stopColor="var(--chart-profit-stroke, #16A34A)"
                        stopOpacity="0.28"
                      />
                      <stop
                        offset="100%"
                        stopColor="var(--chart-profit-stroke, #16A34A)"
                        stopOpacity="0.0"
                      />
                    </linearGradient>
                  </defs>

                  {/* Horizontal Grid Lines */}
                  {[0, 0.5, 1].map((ratio, index) => {
                    const y = paddingTop + ratio * plotHeight;
                    const value = maxVal * (1 - ratio);
                    return (
                      <g key={index} className="opacity-60">
                        <line
                          x1={paddingLeft}
                          y1={y}
                          x2={width - paddingRight}
                          y2={y}
                          stroke="var(--chart-grid-stroke, #E5E7EB)"
                          strokeWidth="1.5"
                          strokeDasharray="4,4"
                        />
                        <text
                          x={paddingLeft - 10}
                          y={y + 4}
                          textAnchor="end"
                          className="text-[10px] font-mono font-medium fill-neutral-400"
                        >
                          {formatCurrencyValue(value)}
                        </text>
                      </g>
                    );
                  })}

                  {/* Shaded Areas */}
                  <path d={areaVendas} fill="url(#gradientVendas)" />
                  <path d={areaLucro} fill="url(#gradientLucro)" />

                  {/* Smooth Lines */}
                  <path
                    d={pathVendas}
                    fill="none"
                    stroke="var(--chart-sales-stroke, var(--app-primary))"
                    strokeWidth="3"
                    strokeLinecap="round"
                    className="transition-all duration-300"
                  />
                  <path
                    d={pathLucro}
                    fill="none"
                    stroke="var(--chart-profit-stroke, #16A34A)"
                    strokeWidth="3"
                    strokeLinecap="round"
                    className="transition-all duration-300"
                  />

                  {/* Interactive Vertical Line Hover Indicator */}
                  {hoveredBar && pointsVendas[hoveredBar.index] && (
                    <line
                      x1={pointsVendas[hoveredBar.index].x}
                      y1={paddingTop}
                      x2={pointsVendas[hoveredBar.index].x}
                      y2={paddingTop + plotHeight}
                      stroke="var(--chart-grid-stroke, #A3A3A3)"
                      strokeWidth="1.5"
                      strokeDasharray="3,3"
                    />
                  )}

                  {/* Highlighted Dots on the Curves */}
                  {pointsVendas.map((p, idx) => {
                    const isHovered = hoveredBar && hoveredBar.index === idx;
                    return (
                      <g key={`dots-vendas-${idx}`}>
                        {isHovered && (
                          <circle
                            cx={p.x}
                            cy={p.y}
                            r="10"
                            fill="var(--chart-sales-stroke, var(--app-primary))"
                            fillOpacity="0.28"
                            className="transition-all duration-150"
                          />
                        )}
                        <circle
                          cx={p.x}
                          cy={p.y}
                          r={isHovered ? "6" : "4.5"}
                          fill="var(--chart-sales-stroke, var(--app-primary))"
                          stroke="var(--chart-dot-stroke, #FFFFFF)"
                          strokeWidth="2"
                          className="transition-all duration-150 shadow-xs cursor-pointer"
                        />
                      </g>
                    );
                  })}

                  {pointsLucro.map((p, idx) => {
                    const isHovered = hoveredBar && hoveredBar.index === idx;
                    return (
                      <g key={`dots-lucro-${idx}`}>
                        {isHovered && (
                          <circle
                            cx={p.x}
                            cy={p.y}
                            r="10"
                            fill="var(--chart-profit-stroke, #16A34A)"
                            fillOpacity="0.28"
                            className="transition-all duration-150"
                          />
                        )}
                        <circle
                          cx={p.x}
                          cy={p.y}
                          r={isHovered ? "6" : "4.5"}
                          fill="var(--chart-profit-stroke, #16A34A)"
                          stroke="var(--chart-dot-stroke, #FFFFFF)"
                          strokeWidth="2"
                          className="transition-all duration-150 shadow-xs cursor-pointer"
                        />
                      </g>
                    );
                  })}

                  {/* X Axis Labels underneath points */}
                  {pointsVendas.map((p, idx) => (
                    <text
                      key={`label-${idx}`}
                      x={p.x}
                      y={height - 10}
                      textAnchor="middle"
                      className={`text-[11px] font-bold fill-neutral-400 select-none transition-all ${
                        hoveredBar && hoveredBar.index === idx ? "fill-neutral-800 text-[12px]" : ""
                      }`}
                    >
                      {p.data.label}
                    </text>
                  ))}
                </svg>

                {/* Interactive Invisible Overlay Columns for Hovering */}
                <div
                  className="absolute inset-y-0 animate-fade-in"
                  style={{ left: "7%", right: "2%" }}
                >
                  <div className="flex h-full w-full">
                    {chartData.map((data: any, idx: number) => (
                      <div
                        key={`overlay-${idx}`}
                        className="flex-1 h-full cursor-pointer bg-transparent hover:bg-black/[0.02] transition-colors"
                        onMouseEnter={() => setHoveredBar({ ...data, index: idx })}
                        onMouseLeave={() => setHoveredBar(null)}
                      />
                    ))}
                  </div>
                </div>
              </div>
            );
          })()}

          {/* Absolute Dynamic Tooltip on Hover */}
          <AnimatePresence>
            {hoveredBar && (
              <motion.div
                initial={{ opacity: 0, y: 10, scale: 0.95 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 5 }}
                transition={{ duration: 0.12 }}
                className="absolute top-0 left-1/2 -translate-x-1/2 bg-neutral-900/95 backdrop-blur-xs text-white rounded-xl p-3 shadow-md border border-neutral-800 text-xs text-left z-20 space-y-1 min-w-[145px]"
              >
                <div className="font-bold border-b border-neutral-800 pb-1 text-neutral-300 text-[10px] uppercase flex justify-between items-center">
                  <span>{hoveredBar.dateLabel}</span>
                </div>
                <div className="pt-1 flex justify-between space-x-4">
                  <span className="text-neutral-400">Vendas:</span>
                  <span className="font-bold text-[#F97316]">
                    {formatCurrencyValue(hoveredBar.vendas)}
                  </span>
                </div>
                <div className="flex justify-between space-x-4 border-t border-neutral-800/50 pt-1">
                  <span className="text-neutral-400">Lucro:</span>
                  <span className="font-bold text-[#16A34A]">
                    {formatCurrencyValue(hoveredBar.lucro)}
                  </span>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        <div className="flex justify-center items-center space-x-4 mt-2 text-[10px] font-bold text-neutral-400 border-t border-neutral-100 pt-3">
          <div className="flex items-center space-x-1.5">
            <div className="w-2.5 h-2.5 bg-[#F97316] rounded-xs"></div>
            <span>Valor de Vendas</span>
          </div>
          <div className="flex items-center space-x-1.5">
            <div className="w-2.5 h-2.5 bg-[#16A34A] rounded-xs"></div>
            <span>Lucro Líquido</span>
          </div>
        </div>
      </div>

      {/* SMART ALERTS PANEL - PLACED BELOW SALES EVOLUTION CHART */}
      <SmartAlerts user={user} onViewPlans={onViewPlans} onNavigateTab={onNavigateTab} />

      {/* DEPOSIT MODAL */}
      <AnimatePresence>
        {showDepositModal && (
          <PortalModal>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50"
            >
              {/* Click outside backdrop close helper */}
              <div className="absolute inset-0" onClick={() => setShowDepositModal(false)}></div>

              <motion.div
                initial={{ scale: 0.95, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ scale: 0.95, opacity: 0 }}
                id="deposit-modal"
                className="bg-white rounded-3xl p-6 w-full max-w-sm relative z-10 shadow-xl border border-neutral-100"
              >
                <div className="flex items-center justify-between border-b border-neutral-100 pb-3 mb-4">
                  <h3 className="text-md font-bold text-neutral-800 flex items-center space-x-2">
                    <Plus className="w-5 h-5 text-[#F97316]" />
                    <span>Realizar Depósito</span>
                  </h3>
                  <button
                    onClick={() => setShowDepositModal(false)}
                    className="p-1 rounded-full hover:bg-neutral-100 text-neutral-400 hover:text-neutral-600 cursor-pointer"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                {/* STEP 1: Escolher onde depositar */}
                {depositStep === 1 && (
                  <div className="space-y-4">
                    <p className="text-xs font-bold text-neutral-500">
                      Onde deseja realizar o depósito?
                    </p>

                    <div className="space-y-2.5">
                      <button
                        type="button"
                        id="dep-opt-balance"
                        onClick={() => {
                          setDepositType("balance");
                          setDepositStep(2);
                        }}
                        className="w-full text-left p-4 rounded-2xl border-2 border-neutral-100 hover:border-[#F97316] bg-neutral-50/50 hover:bg-orange-50/30 transition-all cursor-pointer group flex items-start space-x-3.5"
                      >
                        <div className="p-2.5 rounded-xl bg-orange-100 text-[#F97316] group-hover:scale-105 transition-transform shrink-0 mt-0.5">
                          <DollarSign className="w-5 h-5" />
                        </div>
                        <div className="flex-1">
                          <div className="text-xs font-black text-neutral-800 group-hover:text-[#F97316] transition-colors">
                            Depositar no Saldo Disponível
                          </div>
                          <div className="text-[11px] text-neutral-400 font-medium leading-relaxed mt-0.5">
                            Adiciona capital de giro para caixa de vendas e compra de estoque.
                          </div>
                        </div>
                      </button>

                      <button
                        type="button"
                        id="dep-opt-profit"
                        onClick={() => {
                          setDepositType("profit");
                          setDepositStep(2);
                        }}
                        className="w-full text-left p-4 rounded-2xl border-2 border-neutral-100 hover:border-emerald-500 bg-neutral-50/50 hover:bg-emerald-50/30 transition-all cursor-pointer group flex items-start space-x-3.5"
                      >
                        <div className="p-2.5 rounded-xl bg-emerald-100 text-[#16A34A] group-hover:scale-105 transition-transform shrink-0 mt-0.5">
                          <TrendingUp className="w-5 h-5" />
                        </div>
                        <div className="flex-1">
                          <div className="text-xs font-black text-neutral-800 group-hover:text-[#16A34A] transition-colors">
                            Depositar apenas no Lucro
                          </div>
                          <div className="text-[11px] text-neutral-400 font-medium leading-relaxed mt-0.5">
                            Reforça diretamente o indicador de lucro acumulado da banca.
                          </div>
                        </div>
                      </button>
                    </div>
                  </div>
                )}

                {/* STEP 2: Informar valor */}
                {depositStep === 2 && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      handleDepositSubmit();
                    }}
                    className="space-y-4"
                  >
                    <div className="flex items-center justify-between bg-neutral-50 p-2.5 rounded-xl border border-neutral-100">
                      <div className="flex items-center space-x-2">
                        <span className="text-[10px] font-bold text-neutral-400 uppercase tracking-wider">
                          Destino:
                        </span>
                        <span className="text-xs font-black text-neutral-800">
                          {depositType === "balance" ? "Saldo Disponível" : "Lucro Acumulado"}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setDepositStep(1)}
                        className="text-[10px] font-bold text-[#F97316] hover:underline cursor-pointer"
                      >
                        Mudar
                      </button>
                    </div>

                    <div>
                      <label
                        htmlFor="dep-amount"
                        className="block text-xs font-bold text-neutral-400 uppercase tracking-wider mb-1"
                      >
                        Valor a Depositar ({localeConfig.currencySymbol})
                      </label>
                      <div className="relative rounded-xl shadow-xs">
                        <input
                          id="dep-amount"
                          type="number"
                          step="any"
                          required
                          min="0.1"
                          autoFocus
                          inputMode="decimal"
                          placeholder="0.00"
                          value={depositAmount}
                          onChange={(e) => setDepositAmount(e.target.value)}
                          className="block w-full px-4 py-3.5 border border-neutral-200 rounded-xl text-neutral-800 placeholder-neutral-400 focus:outline-none focus:ring-2 focus:ring-[#F97316] focus:border-transparent text-base font-black font-mono"
                        />
                      </div>
                    </div>

                    <div className="flex space-x-2 pt-2">
                      <button
                        type="button"
                        onClick={() => setDepositStep(1)}
                        className="flex-1 bg-neutral-100 hover:bg-neutral-200 text-neutral-600 font-bold py-3 rounded-xl transition-all cursor-pointer text-xs"
                      >
                        Voltar
                      </button>
                      <button
                        type="submit"
                        id="dep-confirm-btn"
                        className="flex-2 bg-[#F97316] text-white font-bold py-3 rounded-xl shadow-sm hover:bg-[#F97316]/90 transition-all cursor-pointer text-xs"
                      >
                        Confirmar Depósito
                      </button>
                    </div>
                  </form>
                )}
              </motion.div>
            </motion.div>
          </PortalModal>
        )}
      </AnimatePresence>

      {/* WITHDRAWAL MODAL */}
      <AnimatePresence>
        {showWithdrawModal && (
          <PortalModal>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50"
            >
              {/* Click outside backdrop close helper */}
              <div className="absolute inset-0" onClick={() => setShowWithdrawModal(false)}></div>

              <motion.div
                initial={{ scale: 0.95, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ scale: 0.95, opacity: 0 }}
                id="withdraw-modal"
                className="bg-white rounded-3xl p-6 w-full max-w-sm relative z-10 shadow-xl border border-neutral-100"
              >
                <div className="flex items-center justify-between border-b border-neutral-100 pb-3 mb-4">
                  <h3 className="text-md font-bold text-neutral-800 flex items-center space-x-2">
                    <Minus className="w-5 h-5 text-[#DC2626]" />
                    <span>Realizar Saque / Retirada</span>
                  </h3>
                  <button
                    onClick={() => setShowWithdrawModal(false)}
                    className="p-1 rounded-full hover:bg-neutral-100 text-neutral-400 hover:text-neutral-600 cursor-pointer"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                {/* STEP 1: Escolher Origem do Saque ou Sacar Tudo */}
                {withdrawStep === 1 && (
                  <div className="space-y-3.5">
                    {/* Botão Destaque: Sacar Tudo */}
                    <button
                      type="button"
                      id="wit-opt-sacar-tudo"
                      onClick={() => {
                        setWithdrawType("total");
                        setWithdrawAmount(availableBalance > 0 ? availableBalance.toString() : "0");
                        setWithdrawStep(3); // Go straight to Motivo
                      }}
                      className="w-full text-left p-3.5 rounded-2xl bg-gradient-to-r from-red-600 to-red-700 text-white shadow-md hover:shadow-lg transition-all cursor-pointer group flex items-center justify-between"
                    >
                      <div className="flex items-center space-x-3">
                        <div className="p-2 rounded-xl bg-white/20 text-white font-black text-xs">
                          ⚡
                        </div>
                        <div>
                          <div className="text-xs font-black uppercase tracking-wider">
                            Sacar Tudo (Retirada Total)
                          </div>
                          <div className="text-[11px] text-red-100 font-semibold mt-0.5">
                            Retira todo o saldo disponível (
                            {formatCurrencyWithSymbol(availableBalance, user?.country)})
                          </div>
                        </div>
                      </div>
                      <span className="text-xs font-black underline bg-white/10 px-2.5 py-1 rounded-lg shrink-0 ml-2">
                        Sacar Tudo
                      </span>
                    </button>

                    <div className="text-[11px] font-bold text-neutral-400 uppercase tracking-wider pt-1">
                      Ou escolha o tipo de saque específico:
                    </div>

                    <div className="space-y-2">
                      <button
                        type="button"
                        id="wit-opt-balance"
                        onClick={() => {
                          setWithdrawType("stock");
                          setWithdrawStep(2);
                        }}
                        className="w-full text-left p-3.5 rounded-2xl border-2 border-neutral-100 hover:border-[#F97316] bg-neutral-50/50 hover:bg-orange-50/20 transition-all cursor-pointer group flex items-start space-x-3"
                      >
                        <div className="p-2 rounded-xl bg-orange-100 text-[#F97316] shrink-0 mt-0.5">
                          <DollarSign className="w-4 h-4" />
                        </div>
                        <div>
                          <div className="text-xs font-black text-neutral-800 group-hover:text-[#F97316] transition-colors">
                            Sacar do Saldo Disponível
                          </div>
                          <div className="text-[11px] text-neutral-400 font-medium leading-tight mt-0.5">
                            Retira fundos mantendo o indicador de lucro intacto.
                          </div>
                        </div>
                      </button>

                      <button
                        type="button"
                        id="wit-opt-profit"
                        onClick={() => {
                          setWithdrawType("profit");
                          setWithdrawStep(2);
                        }}
                        className="w-full text-left p-3.5 rounded-2xl border-2 border-neutral-100 hover:border-emerald-500 bg-neutral-50/50 hover:bg-emerald-50/20 transition-all cursor-pointer group flex items-start space-x-3"
                      >
                        <div className="p-2 rounded-xl bg-emerald-100 text-[#16A34A] shrink-0 mt-0.5">
                          <TrendingUp className="w-4 h-4" />
                        </div>
                        <div>
                          <div className="text-xs font-black text-neutral-800 group-hover:text-[#16A34A] transition-colors">
                            Sacar do Lucro
                          </div>
                          <div className="text-[11px] text-neutral-400 font-medium leading-tight mt-0.5">
                            Retira do lucro acumulado pessoal (
                            {formatCurrencyWithSymbol(totalProfit, user?.country)}).
                          </div>
                        </div>
                      </button>

                      <button
                        type="button"
                        id="wit-opt-total"
                        onClick={() => {
                          setWithdrawType("total");
                          setWithdrawStep(2);
                        }}
                        className="w-full text-left p-3.5 rounded-2xl border-2 border-neutral-100 hover:border-neutral-800 bg-neutral-50/50 hover:bg-neutral-100/50 transition-all cursor-pointer group flex items-start space-x-3"
                      >
                        <div className="p-2 rounded-xl bg-neutral-200 text-neutral-800 shrink-0 mt-0.5">
                          <Minus className="w-4 h-4" />
                        </div>
                        <div>
                          <div className="text-xs font-black text-neutral-800 group-hover:text-black transition-colors">
                            Saque Total
                          </div>
                          <div className="text-[11px] text-neutral-400 font-medium leading-tight mt-0.5">
                            Reduz proporcionalmente tanto o saldo quanto o lucro.
                          </div>
                        </div>
                      </button>
                    </div>
                  </div>
                )}

                {/* STEP 2: Informar valor do saque */}
                {withdrawStep === 2 && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const val = parseFloat(withdrawAmount);
                      if (!isNaN(val) && val > 0) {
                        setWithdrawStep(3);
                      }
                    }}
                    className="space-y-4"
                  >
                    <div className="flex items-center justify-between bg-neutral-50 p-2.5 rounded-xl border border-neutral-100">
                      <div className="flex items-center space-x-2">
                        <span className="text-[10px] font-bold text-neutral-400 uppercase tracking-wider">
                          Origem:
                        </span>
                        <span className="text-xs font-black text-neutral-800">
                          {withdrawType === "stock"
                            ? "Saldo Disponível"
                            : withdrawType === "profit"
                              ? "Lucro"
                              : "Saque Total"}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setWithdrawStep(1)}
                        className="text-[10px] font-bold text-[#DC2626] hover:underline cursor-pointer"
                      >
                        Mudar
                      </button>
                    </div>

                    <div>
                      <div className="flex justify-between items-center mb-1">
                        <label
                          htmlFor="wit-amount"
                          className="block text-xs font-bold text-neutral-400 uppercase tracking-wider"
                        >
                          Valor do Saque ({localeConfig.currencySymbol})
                        </label>
                        <button
                          type="button"
                          onClick={() =>
                            setWithdrawAmount(
                              availableBalance > 0 ? availableBalance.toString() : "0",
                            )
                          }
                          className="text-[10px] font-extrabold text-red-600 hover:underline cursor-pointer"
                        >
                          Usar saldo total
                        </button>
                      </div>
                      <div className="relative rounded-xl shadow-xs">
                        <input
                          id="wit-amount"
                          type="number"
                          step="any"
                          required
                          min="0.1"
                          autoFocus
                          inputMode="decimal"
                          placeholder="0.00"
                          value={withdrawAmount}
                          onChange={(e) => setWithdrawAmount(e.target.value)}
                          className="block w-full px-4 py-3.5 border border-neutral-200 rounded-xl text-neutral-800 placeholder-neutral-400 focus:outline-none focus:ring-2 focus:ring-[#DC2626] focus:border-transparent text-base font-black font-mono"
                        />
                      </div>
                    </div>

                    <div className="flex space-x-2 pt-2">
                      <button
                        type="button"
                        onClick={() => setWithdrawStep(1)}
                        className="flex-1 bg-neutral-100 hover:bg-neutral-200 text-neutral-600 font-bold py-3 rounded-xl transition-all cursor-pointer text-xs"
                      >
                        Voltar
                      </button>
                      <button
                        type="submit"
                        id="wit-next-step-btn"
                        className="flex-2 bg-[#DC2626] text-white font-bold py-3 rounded-xl shadow-sm hover:bg-[#DC2626]/90 transition-all cursor-pointer text-xs"
                      >
                        Avançar (Motivo)
                      </button>
                    </div>
                  </form>
                )}

                {/* STEP 3: Motivo rápido ou personalizado */}
                {withdrawStep === 3 && (
                  <div className="space-y-4">
                    <div className="bg-red-50/60 p-3 rounded-2xl border border-red-100 flex items-center justify-between text-xs">
                      <div>
                        <span className="text-[10px] text-red-400 font-bold uppercase tracking-wider block">
                          Valor do Saque
                        </span>
                        <span className="font-mono font-black text-red-700 text-sm">
                          {formatCurrencyWithSymbol(parseFloat(withdrawAmount) || 0, user?.country)}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setWithdrawStep(2)}
                        className="text-[10px] font-bold text-red-600 hover:underline cursor-pointer"
                      >
                        Alterar Valor
                      </button>
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-neutral-500 uppercase tracking-wider mb-2">
                        Motivo da Retirada (Opcional)
                      </label>

                      <div className="grid grid-cols-2 gap-2 mb-3">
                        {[
                          { id: "Uso Pessoal", label: "👤 Uso Pessoal" },
                          { id: "Reposição de Estoque", label: "🛍️ Reposição de Estoque" },
                          { id: "Despesas da Banca", label: "💸 Despesas da Banca" },
                          { id: "Transporte", label: "🚚 Transporte / Frete" },
                          { id: "Aluguer", label: "🏠 Aluguer / Renda" },
                          { id: "Salário", label: "💼 Salário / Comissão" },
                          { id: "Emergência", label: "🚨 Emergência" },
                          { id: "Outro", label: "✍️ Outro Motivo" },
                        ].map((item) => (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => setSelectedQuickReason(item.id)}
                            className={`p-2.5 rounded-xl border text-xs font-bold transition-all text-left cursor-pointer ${
                              selectedQuickReason === item.id
                                ? "border-red-600 bg-red-50 text-red-700"
                                : "border-neutral-200 text-neutral-600 hover:bg-neutral-50"
                            }`}
                          >
                            {item.label}
                          </button>
                        ))}
                      </div>

                      {selectedQuickReason === "Outro" && (
                        <motion.div initial={{ opacity: 0, y: -5 }} animate={{ opacity: 1, y: 0 }}>
                          <input
                            type="text"
                            placeholder="Escreva o motivo manualmente..."
                            value={customReason}
                            autoFocus
                            onChange={(e) => setCustomReason(e.target.value)}
                            className="block w-full px-3.5 py-2.5 border border-neutral-200 rounded-xl text-xs text-neutral-800 placeholder-neutral-400 focus:outline-none focus:ring-2 focus:ring-red-600"
                          />
                        </motion.div>
                      )}
                    </div>

                    <div className="space-y-2 pt-1">
                      <button
                        type="button"
                        id="wit-confirm-final-btn"
                        onClick={() => handleWithdrawalSubmit()}
                        className="w-full bg-[#DC2626] text-white font-bold py-3.5 rounded-xl shadow-sm hover:bg-[#DC2626]/90 transition-all cursor-pointer text-xs"
                      >
                        Confirmar Saque
                      </button>

                      <button
                        type="button"
                        id="wit-skip-btn"
                        onClick={() =>
                          handleWithdrawalSubmit("Saque de fundos sem motivo especificado")
                        }
                        className="w-full bg-neutral-100 hover:bg-neutral-200 text-neutral-500 font-bold py-2.5 rounded-xl transition-all cursor-pointer text-[11px]"
                      >
                        Saltar Motivo e Concluir
                      </button>
                    </div>
                  </div>
                )}
              </motion.div>
            </motion.div>
          </PortalModal>
        )}
      </AnimatePresence>

      {/* UNDO SALE INTERACTIVE MODAL */}
      <AnimatePresence>
        {undoingSale && (
          <PortalModal>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50"
            >
              <div className="absolute inset-0" onClick={() => setUndoingSale(null)}></div>

              <motion.div
                initial={{ scale: 0.95, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ scale: 0.95, opacity: 0 }}
                className="bg-white rounded-3xl p-6 w-full max-w-md relative z-10 shadow-xl border border-neutral-100 max-h-[90vh] flex flex-col"
              >
                <div className="flex items-center justify-between border-b border-neutral-100 pb-3 mb-4 shrink-0">
                  <h3 className="text-md font-bold text-neutral-800 flex items-center space-x-2">
                    <RotateCcw className="w-5 h-5 text-red-500" />
                    <span>Desfazer Venda #{undoingSale.id}</span>
                  </h3>
                  <button
                    onClick={() => setUndoingSale(null)}
                    className="p-1 rounded-full hover:bg-neutral-100 text-neutral-400 hover:text-neutral-600 cursor-pointer"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                <div className="text-xs text-neutral-500 mb-4 shrink-0">
                  Escolha quais produtos e qual quantidade você deseja devolver ao estoque e
                  desfazer desta venda.
                </div>

                {/* Products list with scroll */}
                <div className="space-y-3 overflow-y-auto pr-1 flex-1 mb-6">
                  {(undoingSale.items || []).map((item) => {
                    const maxQty = item.quantity;
                    const currentUndoQty = undoQuantities[item.productId] ?? 0;

                    return (
                      <div
                        key={item.productId}
                        className="p-3 bg-neutral-50 rounded-2xl border border-neutral-100 space-y-2"
                      >
                        <div className="flex justify-between items-start">
                          <span className="font-bold text-neutral-800 text-xs truncate max-w-[70%]">
                            {item.name}
                          </span>
                          <span className="text-[10px] font-bold text-neutral-400 font-mono">
                            Vendido: {formatQty(maxQty, user?.country)} {item.unit}
                          </span>
                        </div>

                        <div className="flex justify-between items-center">
                          <span className="text-[10px] text-neutral-400 font-bold">
                            Quantidade a desfazer:
                          </span>
                          <div className="flex items-center border border-neutral-200 rounded-lg overflow-hidden h-7 bg-white shadow-3xs">
                            <button
                              type="button"
                              onClick={() => {
                                setUndoQuantities((prev) => ({
                                  ...prev,
                                  [item.productId]: Math.max(0, roundAmount(currentUndoQty - 1)),
                                }));
                              }}
                              className="px-2 bg-neutral-50 hover:bg-neutral-100 text-neutral-500 font-bold text-xs h-full cursor-pointer transition-colors"
                            >
                              -
                            </button>
                            <input
                              type="text"
                              value={currentUndoQty.toString()}
                              onChange={(e) => {
                                const text = e.target.value.replace(",", ".");
                                if (text === "") {
                                  setUndoQuantities((prev) => ({ ...prev, [item.productId]: 0 }));
                                  return;
                                }
                                const val = parseFloat(text);
                                if (!isNaN(val) && val >= 0) {
                                  setUndoQuantities((prev) => ({
                                    ...prev,
                                    [item.productId]: Math.min(maxQty, roundAmount(val)),
                                  }));
                                }
                              }}
                              className="w-12 text-center text-xs font-bold font-mono text-neutral-800 border-none outline-none p-0 focus:ring-0"
                            />
                            <button
                              type="button"
                              onClick={() => {
                                setUndoQuantities((prev) => ({
                                  ...prev,
                                  [item.productId]: Math.min(
                                    maxQty,
                                    roundAmount(currentUndoQty + 1),
                                  ),
                                }));
                              }}
                              className="px-2 bg-neutral-50 hover:bg-neutral-100 text-neutral-500 font-bold text-xs h-full cursor-pointer transition-colors"
                            >
                              +
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Confirm / Action Buttons */}
                <div className="space-y-2 shrink-0">
                  <button
                    onClick={async () => {
                      const itemsToUndo = Object.entries(undoQuantities)
                        .map(([pId, qty]) => ({
                          productId: parseInt(pId),
                          quantity: qty as number,
                        }))
                        .filter((x) => x.quantity > 0);

                      if (itemsToUndo.length === 0) {
                        alert(
                          "Selecione pelo menos um produto com quantidade maior que zero para desfazer.",
                        );
                        return;
                      }

                      try {
                        await undoSaleItems(undoingSale.id!, itemsToUndo);
                        setUndoingSale(null);
                        triggerProcessing(
                          "Venda desfeita com sucesso e estoque atualizado.",
                          2500,
                          "success",
                        );
                      } catch (err: any) {
                        console.error(err);
                        alert(err.message || "Erro ao desfazer itens da venda.");
                      }
                    }}
                    className="w-full bg-red-600 hover:bg-red-700 text-white font-bold py-3.5 rounded-xl shadow-xs transition-colors cursor-pointer text-xs text-center"
                  >
                    Confirmar Desfazer Selecionados
                  </button>
                  <button
                    onClick={() => setUndoingSale(null)}
                    className="w-full bg-neutral-100 hover:bg-neutral-200 text-neutral-600 font-bold py-3 rounded-xl transition-colors cursor-pointer text-xs"
                  >
                    Cancelar
                  </button>
                </div>
              </motion.div>
            </motion.div>
          </PortalModal>
        )}
      </AnimatePresence>
    </div>
  );
}
