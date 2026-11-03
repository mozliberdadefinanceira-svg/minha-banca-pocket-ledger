import { formatCurrencyWithSymbol, formatQty } from "../services/localeService";
import { usePrintStore } from "../lib/printService";
import { roundAmount } from "../lib/country";
import { useState, useMemo } from "react";

function formatDecimalsInText(text: string, country?: string): string {
  if (!text) return "";
  // Clean up any decimal number with 3 or more decimal places
  return text.replace(/\b(\d+)[.,](\d{3,})\b/g, (match) => {
    const cleanMatch = match.replace(",", ".");
    const num = parseFloat(cleanMatch);
    return isNaN(num) ? match : formatQty(num, country);
  });
}
import {
  History,
  Printer,
  Search,
  ArrowUpRight,
  ArrowDownRight,
  ShoppingCart,
  Receipt,
  HelpCircle,
  Minus,
  ChevronLeft,
  ChevronRight,
  Filter,
  PackageCheck,
  ChevronDown,
  ChevronUp,
  Package,
  User,
} from "lucide-react";
import { db, useLiveQuery } from "../db/db";
import { FinancialLog, Sale, Debt } from "../types";
import { useActiveBanca } from "../hooks/useActiveBanca";

export default function HistoryTab({ user }: { user: import("../types").User }) {
  const { effectivePermissions, filterByBanca } = useActiveBanca(user);
  const [pageSize, setPageSize] = useState<20 | 50 | 100>(20);
  const [currentPage, setCurrentPage] = useState(1);

  const handlePrintCash = () => {
    // Generate summary data
    const totalSales = filteredLogs
      .filter((l) => l.type === "venda" || l.type === "venda_parcial")
      .reduce((acc, l) => acc + l.amount, 0);
    const totalDeposits = filteredLogs
      .filter(
        (l) =>
          l.type === "deposito" || l.type === "pagamento_divida" || l.type === "reposicao_estoque",
      )
      .reduce((acc, l) => acc + l.amount, 0);
    const totalWithdrawals = filteredLogs
      .filter((l) => l.type === "saque" || l.type === "troco_pago")
      .reduce((acc, l) => acc + l.amount, 0);
    const salesCount = filteredLogs.filter(
      (l) => l.type === "venda" || l.type === "venda_parcial",
    ).length;

    // We don't have declared cash here (like in fecho de caixa), so we just show the report of movements

    const cashDoc = {
      type: "extrato_movimentacoes",
      number: `CX${Date.now().toString().slice(-6)}`,
      timestamp: new Date(),
      data: {
        shop: {
          name: user?.shopName,
          owner: user?.ownerName,
          taxId: user?.bancaTaxId,
          address: user?.bancaAddress,
          phone: user?.bancaPhone || user?.phone,
          message: user?.receiptMessage,
        },
        logs: filteredLogs,
        summary: {
          totalSales,
          totalDeposits,
          totalWithdrawals,
          salesCount,
        },
        operator: user?.fullName,
      },
    };
    usePrintStore.getState().openPrintModal(cashDoc);
  };

  const handlePrintLogReceipt = (log: FinancialLog, sId?: number) => {
    // 1. Sale / Sale Partial
    if (log.type === "venda" || log.type === "venda_parcial") {
      const existingSale = sId ? salesById.get(sId) : undefined;
      const saleData = existingSale || {
        id: sId || Date.now(),
        items: log.items || [],
        totalValue: log.amount,
        amountPaid: log.amount,
        amountOwed: 0,
        trocoOwed: 0,
        discount: 0,
        customerName: log.description?.includes("Cliente:")
          ? log.description.split("Cliente:")[1]?.trim()
          : "",
      };

      const doc = {
        type: "recibo_venda",
        number: `VD${(log.id || Date.now()).toString().slice(-6)}`,
        timestamp: log.timestamp,
        data: {
          shop: {
            name: user?.shopName,
            owner: user?.ownerName,
            taxId: user?.bancaTaxId,
            address: user?.bancaAddress,
            phone: user?.bancaPhone || user?.phone,
            message: user?.receiptMessage,
          },
          sale: saleData,
          operator: user?.fullName,
        },
      };
      usePrintStore.getState().openPrintModal(doc);
      return;
    }

    // 2. Debt Payment
    if (log.type === "pagamento_divida") {
      let matchedSale: Sale | undefined;
      if (log.saleId) {
        matchedSale = salesById.get(log.saleId);
      }
      let matchedDebt = log.debtId ? debtsById.get(log.debtId) : undefined;
      if (!matchedDebt && log.saleId) {
        matchedDebt = debts.find((d) => d.saleId === log.saleId);
      }

      let customerName = log.customerName || matchedDebt?.customerName || "Cliente";
      if (customerName === "Cliente") {
        if (log.description?.includes("Pagamento de ")) {
          customerName = log.description.replace("Pagamento de ", "").split("(")[0]?.trim();
        } else if (log.title.includes("—")) {
          customerName = log.title.split("—")[1]?.trim();
        } else {
          customerName =
            log.title
              .replace("Recebimento de Fiado:", "")
              .replace("Recebimento:", "")
              .replace("Pagamento de Dívida", "")
              .trim() || "Cliente";
        }
      }

      const debtItems =
        log.items && log.items.length > 0
          ? log.items
          : matchedDebt?.items || matchedSale?.items || [];
      const originalSaleValue = matchedSale?.totalValue || matchedDebt?.totalAmount || log.amount;
      const debtTotalBefore = matchedDebt
        ? roundAmount(matchedDebt.totalAmount - (matchedDebt.amountPaid - log.amount))
        : log.amount;
      const remaining = matchedDebt
        ? Math.max(0, roundAmount(matchedDebt.totalAmount - matchedDebt.amountPaid))
        : 0;
      const isSettled = matchedDebt ? matchedDebt.status === "paid" || remaining <= 0 : true;

      const doc = {
        type: "recibo_pagamento",
        number: `PG${(log.id || Date.now()).toString().slice(-6)}`,
        timestamp: log.timestamp,
        data: {
          shop: {
            name: user?.shopName,
            owner: user?.ownerName,
            taxId: user?.bancaTaxId,
            address: user?.bancaAddress,
            phone: user?.bancaPhone || user?.phone,
            message: user?.receiptMessage,
          },
          payment: {
            customerName: customerName,
            customerPhone: matchedDebt?.customerPhone,
            items: debtItems,
            originalSaleValue: originalSaleValue,
            debtTotalBefore: debtTotalBefore,
            amountPaid: log.amount,
            remaining: remaining,
            isSettled: isSettled,
            profitAllocated: log.profitImpact || 0,
            reason: matchedDebt?.reason || log.description,
            debtCreatedAt: log.debtCreatedAt || matchedDebt?.timestamp,
          },
          operator: user?.fullName,
        },
      };
      usePrintStore.getState().openPrintModal(doc);
      return;
    }

    // 3. Other logs (General cash movement proof)
    const doc = {
      type: "extrato_movimentacoes",
      number: `MV${(log.id || Date.now()).toString().slice(-6)}`,
      timestamp: log.timestamp,
      data: {
        shop: {
          name: user?.shopName,
          owner: user?.ownerName,
          taxId: user?.bancaTaxId,
          address: user?.bancaAddress,
          phone: user?.bancaPhone || user?.phone,
          message: user?.receiptMessage,
        },
        logs: [log],
        summary: {
          totalSales: (log.type as string) === "venda" ? log.amount : 0,
          totalDeposits: log.amount > 0 ? log.amount : 0,
          totalWithdrawals: log.amount < 0 ? Math.abs(log.amount) : 0,
          salesCount: 1,
        },
        operator: user?.fullName,
      },
    };
    usePrintStore.getState().openPrintModal(doc);
  };

  const [searchQuery, setSearchQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState<string>("todos");
  const [expandedLogIds, setExpandedLogIds] = useState<Record<number, boolean>>({});

  // Query logs and sales from Dexie live
  const rawLogs = useLiveQuery(() => db.history.toArray(), [], [] as FinancialLog[]);
  const rawSales = useLiveQuery(() => db.sales.toArray(), [], [] as Sale[]);
  const rawDebts = useLiveQuery(() => db.debts.toArray(), [], [] as Debt[]);

  const logs = useMemo(() => filterByBanca(rawLogs), [rawLogs, filterByBanca]);
  const sales = useMemo(() => filterByBanca(rawSales), [rawSales, filterByBanca]);
  const debts = useMemo(() => filterByBanca(rawDebts), [rawDebts, filterByBanca]);

  // Map sales by ID for fallback lookup
  const salesById = useMemo(() => {
    const map = new Map<number, Sale>();
    sales.forEach((s) => {
      if (s.id) map.set(s.id, s);
    });
    return map;
  }, [sales]);

  // Map debts by ID for fallback lookup
  const debtsById = useMemo(() => {
    const map = new Map<number, Debt>();
    debts.forEach((d) => {
      if (d.id) map.set(d.id, d);
    });
    return map;
  }, [debts]);

  // Toggle log expansion
  const toggleExpand = (id: number) => {
    setExpandedLogIds((prev) => ({
      ...prev,
      [id]: !prev[id],
    }));
  };

  // Filter logs
  const filteredLogs = useMemo(() => {
    let result = [...logs];

    // Filter by type
    if (typeFilter !== "todos") {
      result = result.filter((log) => log.type === typeFilter);
    }

    // Filter by search query
    if (searchQuery.trim()) {
      result = result.filter(
        (log) =>
          log.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
          log.description.toLowerCase().includes(searchQuery.toLowerCase()),
      );
    }

    // Sort by timestamp descending (newest first)
    return result.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
  }, [logs, typeFilter, searchQuery]);

  // Pagination calculation
  const totalRecords = filteredLogs.length;
  const totalPages = Math.max(1, Math.ceil(totalRecords / pageSize));

  // Adjust page if it exceeds total pages
  const validatedPage = useMemo(() => {
    return Math.min(currentPage, totalPages);
  }, [currentPage, totalPages]);

  const paginatedLogs = useMemo(() => {
    const start = (validatedPage - 1) * pageSize;
    return filteredLogs.slice(start, start + pageSize);
  }, [filteredLogs, validatedPage, pageSize]);

  // Helpers to get icon & color for each log type
  const getLogMeta = (type: string, amount: number) => {
    switch (type) {
      case "venda":
        return {
          icon: ShoppingCart,
          bgColor: "bg-emerald-50 text-emerald-600",
          amountColor: "text-[#16A34A] font-bold",
          prefix: "+",
        };
      case "venda_parcial":
        return {
          icon: ShoppingCart,
          bgColor: "bg-amber-50 text-amber-600",
          amountColor: "text-amber-600 font-bold",
          prefix: "+",
        };
      case "reposicao_estoque":
        return {
          icon: PackageCheck,
          bgColor: "bg-orange-50 text-[#F97316]",
          amountColor: "text-[#F97316] font-bold",
          prefix: "+",
        };
      case "pagamento_divida":
        return {
          icon: Receipt,
          bgColor: "bg-green-50 text-emerald-600",
          amountColor: "text-[#16A34A] font-bold",
          prefix: "+",
        };
      case "deposito":
        return {
          icon: ArrowUpRight,
          bgColor: "bg-blue-50 text-blue-600",
          amountColor: "text-blue-600 font-bold",
          prefix: "+",
        };
      case "saque":
        return {
          icon: ArrowDownRight,
          bgColor: "bg-red-50 text-red-600",
          amountColor: "text-[#DC2626] font-bold",
          prefix: "",
        };
      case "troco_pago":
        return {
          icon: Minus,
          bgColor: "bg-purple-50 text-purple-600",
          amountColor: "text-purple-600 font-bold",
          prefix: "",
        };
      case "ajuste":
      default:
        return {
          icon: HelpCircle,
          bgColor: "bg-neutral-100 text-neutral-600",
          amountColor:
            amount === 0 ? "text-neutral-500" : amount > 0 ? "text-green-600" : "text-red-600",
          prefix: amount > 0 ? "+" : "",
        };
    }
  };

  if (!effectivePermissions.canViewHistory) {
    return (
      <div id="history-tab" className="space-y-6 pb-24">
        <div className="flex flex-col items-center justify-center p-12 bg-white border border-neutral-200 rounded-3xl text-center shadow-xs">
          <div className="w-16 h-16 bg-amber-50 text-amber-500 rounded-2xl flex items-center justify-center mb-4">
            <History className="w-8 h-8" />
          </div>
          <h3 className="text-lg font-bold text-neutral-800">Acesso Restrito ao Histórico</h3>
          <p className="text-xs text-neutral-500 max-w-sm mt-2 leading-relaxed">
            As suas permissões nesta banca não autorizam a consulta da auditoria e histórico de
            movimentos de caixa.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div id="history-tab" className="space-y-6 pb-24">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <span className="text-xs font-bold text-neutral-400 uppercase tracking-widest">
            Auditoria de Caixa
          </span>
          <h2 className="text-2xl font-black text-neutral-800 leading-tight">
            Histórico de Atividade
          </h2>
        </div>
        <button
          onClick={handlePrintCash}
          className="p-3 bg-blue-50 hover:bg-blue-100 text-blue-600 rounded-xl transition-all cursor-pointer active:scale-95 flex items-center space-x-2"
          title="Imprimir/Exportar Caixa"
        >
          <Printer className="w-5 h-5" />
          <span className="text-xs font-bold hidden sm:inline">Relatório</span>
        </button>
      </div>

      {/* FILTER & SEARCH CRITERIA */}
      <div className="space-y-3">
        {/* Search */}
        <div className="relative rounded-xl shadow-xs">
          <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
            <Search className="h-4 w-4 text-neutral-400" />
          </div>
          <input
            id="history-search-input"
            type="text"
            placeholder="Pesquisar registros por título ou detalhes..."
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setCurrentPage(1);
            }}
            className="block w-full pl-9 pr-3 py-2.5 border border-neutral-200 bg-white rounded-xl text-neutral-800 placeholder-neutral-400 focus:outline-none focus:ring-2 focus:ring-[#F97316] text-xs"
          />
        </div>

        {/* Type & Page Size select block */}
        <div className="grid grid-cols-2 gap-2" id="history-audit-filters">
          {/* Type Filter dropdown */}
          <div className="relative flex items-center">
            <div className="absolute left-3 text-neutral-400 pointer-events-none">
              <Filter className="w-3.5 h-3.5" />
            </div>
            <select
              id="history-type-filter"
              value={typeFilter}
              onChange={(e) => {
                setTypeFilter(e.target.value);
                setCurrentPage(1);
              }}
              className="block w-full pl-9 pr-2 py-2.5 border border-neutral-200 rounded-xl text-xs font-bold text-neutral-600 bg-white focus:outline-none focus:ring-2 focus:ring-[#F97316]"
            >
              <option value="todos">Todos Eventos</option>
              <option value="venda">Vendas Completas</option>
              <option value="venda_parcial">Vendas Parciais (Fiado)</option>
              <option value="reposicao_estoque">Reposições de Estoque</option>
              <option value="pagamento_divida">Recebimentos de Fiados</option>
              <option value="deposito">Depósitos</option>
              <option value="saque">Saques / Retiradas</option>
              <option value="troco_pago">Trocos Entregues</option>
              <option value="ajuste">Ajustes / Cadastros</option>
            </select>
          </div>

          {/* Records per page size dropdown */}
          <select
            id="history-page-size"
            value={pageSize}
            onChange={(e) => {
              setPageSize(parseInt(e.target.value) as any);
              setCurrentPage(1);
            }}
            className="block w-full px-3 py-2.5 border border-neutral-200 rounded-xl text-xs font-bold text-neutral-600 bg-white focus:outline-none focus:ring-2 focus:ring-[#F97316]"
          >
            <option value={20}>Mostrar 20 Registros</option>
            <option value={50}>Mostrar 50 Registros</option>
            <option value={100}>Mostrar 100 Registros</option>
          </select>
        </div>
      </div>

      {/* HISTORIC LOG LIST */}
      <div className="bg-white border border-neutral-200 rounded-2xl overflow-hidden shadow-xs">
        {paginatedLogs.length === 0 ? (
          <div
            className="p-12 text-center flex flex-col items-center justify-center space-y-3"
            id="empty-history-state"
          >
            <div className="w-14 h-14 bg-neutral-100 rounded-full flex items-center justify-center text-neutral-400">
              <History className="w-8 h-8" />
            </div>
            <h3 className="text-md font-bold text-neutral-700">Sem histórico</h3>
            <p className="text-xs text-neutral-400 max-w-xs leading-relaxed">
              Não existem registros financeiros nesta seleção ou pesquisa para auditar.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-neutral-100" id="history-items-table">
            {paginatedLogs.map((log) => {
              const meta = getLogMeta(log.type, log.balanceImpact);
              const IconComp = meta.icon;
              const dateObj = new Date(log.timestamp);

              // Formatted date
              const formattedDate = dateObj.toLocaleDateString("pt-MZ", {
                day: "2-digit",
                month: "short",
              });
              const formattedTime = dateObj.toLocaleTimeString("pt-MZ", {
                hour: "2-digit",
                minute: "2-digit",
                second: "2-digit",
              });

              // Check if sale or debt payment has items
              let sId = log.saleId;
              if (!sId) {
                const match = (log.title || "").match(/#(\d+)/);
                if (match) sId = parseInt(match[1]);
              }
              let saleItems = log.items;
              if (!saleItems || saleItems.length === 0) {
                if (sId && salesById.has(sId)) {
                  saleItems = salesById.get(sId)?.items;
                }
                if (
                  (!saleItems || saleItems.length === 0) &&
                  log.debtId &&
                  debtsById.has(log.debtId)
                ) {
                  saleItems = debtsById.get(log.debtId)?.items;
                }
              }

              const isSale =
                (log.type === "venda" || log.type === "venda_parcial") &&
                saleItems &&
                saleItems.length > 0;
              const isDebtPayment =
                log.type === "pagamento_divida" && saleItems && saleItems.length > 0;
              const hasItems = isSale || isDebtPayment;
              const isReplenish = log.type === "reposicao_estoque" && log.replenishmentDetails;
              const isExpanded = log.id ? !!expandedLogIds[log.id] : true; // Default expanded for detail clarity

              const linkedSale = sId ? salesById.get(sId) : undefined;
              const linkedDebt = log.debtId
                ? debtsById.get(log.debtId)
                : sId
                  ? debts.find((d) => d.saleId === sId)
                  : undefined;
              const detectedCustomer =
                log.customerName || linkedDebt?.customerName || linkedSale?.customerName;

              return (
                <div
                  key={log.id || `${log.timestamp}-${log.title}`}
                  className="p-4 hover:bg-neutral-50/50 transition-colors space-y-3"
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center space-x-3 min-w-0 pr-4">
                      {/* Circle icon with contextual color */}
                      <div
                        className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${meta.bgColor}`}
                      >
                        <IconComp className="w-5 h-5" />
                      </div>

                      <div className="min-w-0">
                        <h4 className="text-xs font-bold text-neutral-800 truncate">
                          {formatDecimalsInText(log.title, user?.country)}
                        </h4>
                        <p className="text-[10px] text-neutral-400 truncate mt-0.5">
                          {formatDecimalsInText(log.description, user?.country)}
                        </p>

                        <div className="mt-1 flex items-center space-x-2 text-[9px] font-bold text-neutral-400 uppercase tracking-wider flex-wrap gap-y-1">
                          <span>{formattedDate}</span>
                          <span>•</span>
                          <span>{formattedTime}</span>
                          {detectedCustomer && (
                            <>
                              <span>•</span>
                              <span className="inline-flex items-center space-x-1 px-1.5 py-0.2 bg-blue-50 text-blue-700 rounded text-[9px] font-bold">
                                <User className="w-2.5 h-2.5" />
                                <span>{detectedCustomer}</span>
                              </span>
                            </>
                          )}
                          {(log.operatorName || linkedSale?.operatorName) && (
                            <>
                              <span>•</span>
                              <span className="inline-flex items-center space-x-1 px-1.5 py-0.5 bg-neutral-100 text-neutral-700 rounded text-[9px] font-bold">
                                <User className="w-2.5 h-2.5 text-neutral-500" />
                                <span>Op: {log.operatorName || linkedSale?.operatorName}</span>
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Balance Impact Cash Out/Inflow text */}
                    <div className="text-right shrink-0">
                      {log.amount !== 0 ? (
                        <span className={`text-xs font-black font-mono ${meta.amountColor}`}>
                          {meta.prefix}
                          {formatCurrencyWithSymbol(log.amount, user?.country)}
                        </span>
                      ) : (
                        <span className="text-[10px] text-neutral-400 font-bold">
                          Sem fluxo caixa
                        </span>
                      )}

                      {effectivePermissions.canViewProfit && log.profitImpact !== 0 && (
                        <span className="text-[9px] text-[#16A34A] font-bold block font-mono">
                          {log.profitImpact > 0 ? "+" : ""}
                          {formatCurrencyWithSymbol(log.profitImpact, user?.country)} Lucro
                        </span>
                      )}

                      <div className="flex items-center space-x-2 mt-1 justify-end">
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            handlePrintLogReceipt(log, sId);
                          }}
                          className="text-[10px] text-blue-600 hover:text-blue-800 font-bold flex items-center space-x-1 cursor-pointer bg-blue-50/80 px-2 py-0.5 rounded-md"
                          title="Gerar / Imprimir Recibo"
                        >
                          <Printer className="w-3 h-3" />
                          <span>Recibo</span>
                        </button>

                        {hasItems && log.id && (
                          <button
                            onClick={() => toggleExpand(log.id!)}
                            className="flex items-center space-x-0.5 text-[10px] text-[#F97316] font-bold hover:underline cursor-pointer bg-orange-50/80 px-2 py-0.5 rounded-md"
                          >
                            <span>{isExpanded ? "Ocultar" : "Itens"}</span>
                            {isExpanded ? (
                              <ChevronUp className="w-3 h-3" />
                            ) : (
                              <ChevronDown className="w-3 h-3" />
                            )}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* SALE OR DEBT PAYMENT DETAILED ITEMS BREAKDOWN */}
                  {hasItems && isExpanded && (
                    <div className="mt-2 pt-2 border-t border-neutral-100 bg-neutral-50/70 p-3 rounded-xl space-y-2">
                      <div className="flex items-center justify-between text-[10px] font-black text-neutral-400 uppercase tracking-wider border-b border-neutral-200/60 pb-1">
                        <span>{isDebtPayment ? "Produtos da Dívida" : "Produtos Vendidos"}</span>
                        <span>Qtd × Unit. = Total</span>
                      </div>
                      <div className="space-y-1.5">
                        {saleItems!.map((item, idx) => {
                          const itemTotal = item.quantity * item.sellingPrice;
                          return (
                            <div key={idx} className="flex items-center justify-between text-xs">
                              <div className="flex items-center space-x-2 min-w-0 pr-2">
                                <Package className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
                                <span className="font-bold text-neutral-800 truncate">
                                  {item.name}
                                </span>
                              </div>
                              <div className="text-right font-mono text-[11px] shrink-0">
                                <span className="text-neutral-500 font-semibold">
                                  {formatQty(item.quantity, user?.country)} {item.unit} ×{" "}
                                  {formatCurrencyWithSymbol(item.sellingPrice, user?.country)}
                                </span>
                                <span className="text-neutral-900 font-bold ml-2">
                                  = {formatCurrencyWithSymbol(itemTotal, user?.country)}
                                </span>
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      <div className="pt-2 border-t border-neutral-200/60 flex items-center justify-between text-xs font-black text-neutral-800">
                        <span>{isDebtPayment ? "Valor Pago Agora:" : "Valor Total da Venda:"}</span>
                        <span className="font-mono text-[#16A34A] text-sm">
                          {formatCurrencyWithSymbol(log.amount, user?.country)}
                        </span>
                      </div>

                      {isDebtPayment &&
                        effectivePermissions.canViewProfit &&
                        log.profitImpact !== undefined &&
                        log.profitImpact !== 0 && (
                          <div className="flex items-center justify-between text-xs font-bold text-neutral-600">
                            <span>Lucro Realizado Neste Pagamento:</span>
                            <span className="font-mono text-[#16A34A] text-xs">
                              +{formatCurrencyWithSymbol(log.profitImpact, user?.country)}
                            </span>
                          </div>
                        )}

                      {isDebtPayment && (log.debtCreatedAt || log.paidAt) && (
                        <div className="flex items-center justify-between text-[10px] text-neutral-400 pt-1 border-t border-neutral-200/40">
                          {log.debtCreatedAt && (
                            <span>
                              Dívida de:{" "}
                              {new Date(log.debtCreatedAt).toLocaleDateString("pt-MZ", {
                                day: "2-digit",
                                month: "short",
                                year: "numeric",
                              })}
                            </span>
                          )}
                          <span>
                            Pago em:{" "}
                            {new Date(log.timestamp).toLocaleDateString("pt-MZ", {
                              day: "2-digit",
                              month: "short",
                              year: "numeric",
                            })}
                          </span>
                        </div>
                      )}

                      {/* Receipt Action Button */}
                      <div className="mt-2.5 pt-2 border-t border-neutral-200/60 flex items-center justify-between">
                        <span className="text-[10px] font-bold text-neutral-400 font-mono">
                          ID: #{sId || (log.id || "").toString().slice(-6)}
                        </span>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            handlePrintLogReceipt(log, sId);
                          }}
                          className="flex items-center space-x-1.5 text-[10px] font-bold uppercase tracking-wider text-blue-600 bg-blue-50 hover:bg-blue-100 py-1.5 px-3 rounded-lg transition-colors cursor-pointer"
                          title="Ver / Imprimir Recibo ou Comprovativo"
                        >
                          <Printer className="w-3.5 h-3.5" />
                          <span>
                            {log.type === "venda" || log.type === "venda_parcial"
                              ? "Recibo / PDF"
                              : "Comprovativo"}
                          </span>
                        </button>
                      </div>
                    </div>
                  )}

                  {/* REPLENISHMENT DETAILS */}
                  {isReplenish && (
                    <div className="mt-2 pt-2 border-t border-neutral-100 bg-orange-50/50 p-2.5 rounded-xl text-xs flex items-center justify-between">
                      <div className="flex items-center space-x-2">
                        <PackageCheck className="w-4 h-4 text-[#F97316]" />
                        <span className="font-bold text-neutral-800">
                          {log.replenishmentDetails!.productName}
                        </span>
                      </div>
                      <div className="font-mono font-bold text-[#F97316]">
                        +{formatQty(log.replenishmentDetails!.quantityAdded, user?.country)}{" "}
                        {log.replenishmentDetails!.unit}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* PAGINATION FOOTER */}
      {totalRecords > 0 && (
        <div
          className="flex items-center justify-between mt-4 bg-neutral-50 border border-neutral-100 rounded-2xl px-4 py-3"
          id="history-pagination-panel"
        >
          <button
            id="btn-page-prev"
            disabled={validatedPage === 1}
            onClick={() => setCurrentPage(validatedPage - 1)}
            className="p-2 bg-white border border-neutral-200 rounded-xl hover:bg-neutral-100 disabled:opacity-40 disabled:hover:bg-white transition-all text-neutral-600 disabled:cursor-not-allowed cursor-pointer flex items-center justify-center"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>

          <span className="text-xs font-bold text-neutral-500">
            Pág. <span className="text-neutral-800">{validatedPage}</span> de {totalPages}{" "}
            <span className="text-neutral-400">({totalRecords} logs)</span>
          </span>

          <button
            id="btn-page-next"
            disabled={validatedPage === totalPages}
            onClick={() => setCurrentPage(validatedPage + 1)}
            className="p-2 bg-white border border-neutral-200 rounded-xl hover:bg-neutral-100 disabled:opacity-40 disabled:hover:bg-white transition-all text-neutral-600 disabled:cursor-not-allowed cursor-pointer flex items-center justify-center"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      )}
    </div>
  );
}
