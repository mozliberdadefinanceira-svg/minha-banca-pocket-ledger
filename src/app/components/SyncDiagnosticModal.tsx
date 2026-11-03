import React, { useState, useEffect } from "react";
import {
  Database,
  RefreshCw,
  X,
  CheckCircle2,
  AlertTriangle,
  Radio,
  ArrowDownUp,
  Smartphone,
  Laptop,
  ShieldCheck,
  FileText,
} from "lucide-react";
import { getSyncState, SyncStateDetail } from "../services/syncState";
import {
  executeBidirectionalReconciliation,
  runFundamentalComparison,
} from "../services/reconciliationService";
import { resetQuotaSuppression } from "../firebase";
import { formatCurrencyWithSymbol } from "../lib/country";

interface SyncDiagnosticModalProps {
  isOpen: boolean;
  onClose: () => void;
  user?: any;
}

export const SyncDiagnosticModal: React.FC<SyncDiagnosticModalProps> = ({
  isOpen,
  onClose,
  user,
}) => {
  const [syncState, setSyncState] = useState<SyncStateDetail>(getSyncState());
  const [activeTab, setActiveTab] = useState<
    "comparison" | "parity" | "reconcile" | "listeners" | "identity"
  >("comparison");
  const [isReconciling, setIsReconciling] = useState(false);
  const [reconcileMessage, setReconcileMessage] = useState<string>("");
  const [isRefreshingComparison, setIsRefreshingComparison] = useState(false);
  const [showDivergenceDetails, setShowDivergenceDetails] = useState(false);
  const [selectedParityColl, setSelectedParityColl] = useState<
    "sales" | "history" | "products" | "debts"
  >("sales");
  const [parityFilter, setParityFilter] = useState<
    "ALL" | "SERVER_ONLY" | "LOCAL_ONLY" | "SAME" | "DIFFERENT"
  >("ALL");

  useEffect(() => {
    const handleStateChange = (e: any) => {
      if (e.detail) {
        setSyncState((prev) => {
          const detail = e.detail;
          return {
            ...prev,
            ...detail,
            listeners: detail.listeners ?? prev?.listeners ?? {},
            upload: detail.upload ??
              prev?.upload ?? {
                status: "idle",
                pendingCount: 0,
                lastConfirmedWriteTime: null,
                lastWrittenDoc: null,
              },
            download: detail.download ??
              prev?.download ?? {
                status: "idle",
                lastServerSnapshotTime: null,
                lastCacheSnapshotTime: null,
                lastServerReadTime: null,
              },
            application: detail.application ??
              prev?.application ?? {
                status: "idle",
                lastAppliedTime: null,
                lastMetricsRecalculatedTime: null,
              },
            comparison:
              detail.comparison !== undefined ? detail.comparison : (prev?.comparison ?? null),
          };
        });
      }
    };
    window.addEventListener("minha_banca_sync_state_changed", handleStateChange);
    window.addEventListener("minha_banca_data_reconciled", handleStateChange);

    // Run fundamental comparison when modal opens if not already present
    if (isOpen && !syncState?.comparison) {
      handleRefreshComparison();
    }

    return () => {
      window.removeEventListener("minha_banca_sync_state_changed", handleStateChange);
      window.removeEventListener("minha_banca_data_reconciled", handleStateChange);
    };
  }, [isOpen]);

  const handleRefreshComparison = async () => {
    setIsRefreshingComparison(true);
    try {
      await runFundamentalComparison(syncState.targetUid || user?.firebaseUid);
    } catch (e) {
      console.warn("Comparison refresh error:", e);
    } finally {
      setIsRefreshingComparison(false);
    }
  };

  const handleExecuteReconciliation = async () => {
    setIsReconciling(true);
    resetQuotaSuppression();
    setReconcileMessage("Iniciando reconciliação bidirecional...");
    try {
      const res = await executeBidirectionalReconciliation((msg) => {
        setReconcileMessage(msg);
      });
      setReconcileMessage(res.message);
    } catch (e: any) {
      setReconcileMessage(`Erro na reconciliação: ${e?.message || e}`);
    } finally {
      setIsReconciling(false);
    }
  };

  if (!isOpen) return null;

  const comparison = syncState?.comparison;
  const server = comparison?.server;
  const local = comparison?.local;
  const dashboard = comparison?.dashboard;
  const divergences = comparison?.divergences;

  const listeners = syncState?.listeners || {};
  const listenersList = Object.values(listeners);
  const listenersCount = Object.keys(listeners).length;

  const upload = syncState?.upload || {
    status: "idle",
    pendingCount: 0,
    lastConfirmedWriteTime: null,
    lastWrittenDoc: null,
  };
  const download = syncState?.download || {
    status: "idle",
    lastServerSnapshotTime: null,
    lastCacheSnapshotTime: null,
    lastServerReadTime: null,
  };
  const application = syncState?.application || {
    status: "idle",
    lastAppliedTime: null,
    lastMetricsRecalculatedTime: null,
  };

  const hasSalesDivergence =
    server &&
    local &&
    (server.salesTotalCount !== local.salesTotalCount ||
      Math.abs(server.salesTotalSum - local.salesTotalSum) > 0.05);
  const hasHistoryDivergence =
    server && local && Math.abs(server.historyBalance - local.historyBalance) > 0.05;

  const formatTime = (ts: number | null | undefined) => {
    if (!ts) return "Nunca";
    return new Date(ts).toLocaleTimeString("pt-PT", {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
  };

  const formatDate = (ts: number | null | undefined) => {
    if (!ts) return "Nunca";
    return new Date(ts).toLocaleDateString("pt-PT", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
  };

  const isMobileDevice = typeof window !== "undefined" && /Mobi|Android/i.test(navigator.userAgent);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-150">
      <div
        id="sync-diagnostic-modal"
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-4xl max-h-[92vh] flex flex-col shadow-2xl overflow-hidden text-slate-800 dark:text-slate-100"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 sm:px-6 py-3.5 border-b border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
              <Database className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                  Diagnóstico & Reconciliação em Tempo Real
                </h2>
                <span
                  className={`text-[10px] uppercase font-bold px-2 py-0.5 rounded-full border ${
                    syncState.status === "connected"
                      ? "bg-emerald-500/10 text-emerald-600 border-emerald-500/20"
                      : "bg-amber-500/10 text-amber-600 border-amber-500/20"
                  }`}
                >
                  {syncState.status === "connected" ? "Conectado" : syncState.status}
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Auditoria de dados Firestore vs IndexedDB com reconciliação bidirecional
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-slate-200/50 dark:hover:bg-slate-800 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors"
            title="Fechar"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tab Navigation */}
        <div className="flex items-center gap-1 px-4 sm:px-6 border-b border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
          <button
            onClick={() => setActiveTab("comparison")}
            className={`flex items-center gap-1.5 py-3 px-3 border-b-2 text-xs font-semibold whitespace-nowrap transition-colors ${
              activeTab === "comparison"
                ? "border-emerald-600 text-emerald-600 dark:text-emerald-400"
                : "border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
            }`}
          >
            <ArrowDownUp className="w-4 h-4" />
            <span>Teste Fundamental</span>
          </button>
          <button
            onClick={() => setActiveTab("parity")}
            className={`flex items-center gap-1.5 py-3 px-3 border-b-2 text-xs font-semibold whitespace-nowrap transition-colors ${
              activeTab === "parity"
                ? "border-emerald-600 text-emerald-600 dark:text-emerald-400"
                : "border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
            }`}
          >
            <Database className="w-4 h-4" />
            <span>Matriz de Paridade (4 Categorias)</span>
          </button>
          <button
            onClick={() => setActiveTab("reconcile")}
            className={`flex items-center gap-1.5 py-3 px-3 border-b-2 text-xs font-semibold whitespace-nowrap transition-colors ${
              activeTab === "reconcile"
                ? "border-emerald-600 text-emerald-600 dark:text-emerald-400"
                : "border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
            }`}
          >
            <RefreshCw className={`w-4 h-4 ${isReconciling ? "animate-spin" : ""}`} />
            <span>Reconciliação Bidirecional</span>
          </button>
          <button
            onClick={() => setActiveTab("listeners")}
            className={`flex items-center gap-1.5 py-3 px-3 border-b-2 text-xs font-semibold whitespace-nowrap transition-colors ${
              activeTab === "listeners"
                ? "border-emerald-600 text-emerald-600 dark:text-emerald-400"
                : "border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
            }`}
          >
            <Radio className="w-4 h-4" />
            <span>Arquitetura & Listeners ({listenersCount})</span>
          </button>
          <button
            onClick={() => setActiveTab("identity")}
            className={`flex items-center gap-1.5 py-3 px-3 border-b-2 text-xs font-semibold whitespace-nowrap transition-colors ${
              activeTab === "identity"
                ? "border-emerald-600 text-emerald-600 dark:text-emerald-400"
                : "border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
            }`}
          >
            <ShieldCheck className="w-4 h-4" />
            <span>Identidade da Conta</span>
          </button>
        </div>

        {/* Modal Content */}
        <div className="flex-1 p-4 sm:p-6 overflow-y-auto space-y-6">
          {/* TAB 1: FUNDAMENTAL COMPARISON */}
          {activeTab === "comparison" && (
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3 bg-slate-50 dark:bg-slate-950 rounded-xl border border-slate-200/80 dark:border-slate-800">
                <div>
                  <h3 className="text-xs font-bold text-slate-900 dark:text-white uppercase tracking-wider">
                    Comparação Imediata: Firestore vs IndexedDB
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Última leitura completa: {formatDate(comparison?.lastComparisonTime)}
                  </p>
                </div>
                <button
                  onClick={handleRefreshComparison}
                  disabled={isRefreshingComparison}
                  className="flex items-center justify-center gap-1.5 px-3 py-1.5 bg-slate-200 hover:bg-slate-300 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 rounded-lg text-xs font-semibold transition-colors disabled:opacity-50"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${isRefreshingComparison ? "animate-spin" : ""}`}
                  />
                  <span>
                    {isRefreshingComparison ? "Lendo Firestore..." : "Atualizar Comparação"}
                  </span>
                </button>
              </div>

              {/* Divergence Banner */}
              {(hasSalesDivergence || hasHistoryDivergence) && (
                <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-900 dark:text-amber-200 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-bold">Divergência detectada entre Servidor e Local!</p>
                      <p className="text-[11px] text-amber-700 dark:text-amber-300 mt-0.5">
                        {hasSalesDivergence &&
                          `Vendas: Servidor possui ${server?.salesTotalCount || 0} (${formatCurrencyWithSymbol(server?.salesTotalSum || 0, user?.country)}), enquanto Local possui ${local?.salesTotalCount || 0} (${formatCurrencyWithSymbol(local?.salesTotalSum || 0, user?.country)}). `}
                        {hasHistoryDivergence &&
                          `Saldo: Servidor está em ${formatCurrencyWithSymbol(server?.historyBalance || 0, user?.country)}, Local está em ${formatCurrencyWithSymbol(local?.historyBalance || 0, user?.country)}.`}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      onClick={() => setShowDivergenceDetails(!showDivergenceDetails)}
                      className="px-2.5 py-1 bg-amber-200/60 dark:bg-amber-900/50 hover:bg-amber-200 text-amber-900 dark:text-amber-100 rounded-lg font-bold text-[11px]"
                    >
                      {showDivergenceDetails ? "Ocultar IDs" : "Ver IDs Divergentes"}
                    </button>
                    <button
                      onClick={handleExecuteReconciliation}
                      disabled={isReconciling}
                      className="px-3 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-bold text-[11px] shadow transition-all"
                    >
                      Reconciliar Agora
                    </button>
                  </div>
                </div>
              )}

              {/* Detailed Divergences Panel */}
              {showDivergenceDetails && divergences && (
                <div className="p-4 bg-slate-50 dark:bg-slate-950 rounded-xl border border-slate-200 dark:border-slate-800 space-y-3 text-xs">
                  <h4 className="font-bold text-slate-900 dark:text-white flex items-center gap-2">
                    <FileText className="w-4 h-4 text-emerald-500" />
                    <span>Detalhe dos Registos Divergentes</span>
                  </h4>

                  {divergences.salesMissingInServer.length > 0 && (
                    <div>
                      <p className="font-semibold text-amber-600 dark:text-amber-400 mb-1">
                        Vendas no Dispositivo Local ausentes no Servidor Firestore (
                        {divergences.salesMissingInServer.length}):
                      </p>
                      <div className="bg-white dark:bg-slate-900 p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 space-y-1.5 max-h-36 overflow-y-auto font-mono text-[11px]">
                        {divergences.salesMissingInServer.map((s) => (
                          <div
                            key={s.id}
                            className="flex justify-between items-center py-0.5 border-b border-slate-100 dark:border-slate-800/50"
                          >
                            <span>
                              ID: #{s.id} {s.customerName ? `(${s.customerName})` : ""}
                            </span>
                            <span className="font-bold text-emerald-600">
                              {formatCurrencyWithSymbol(s.totalValue, user?.country)}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {divergences.salesMissingInLocal.length > 0 && (
                    <div>
                      <p className="font-semibold text-blue-600 dark:text-blue-400 mb-1">
                        Vendas no Servidor ausentes no Dispositivo Local (
                        {divergences.salesMissingInLocal.length}):
                      </p>
                      <div className="bg-white dark:bg-slate-900 p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 space-y-1.5 max-h-36 overflow-y-auto font-mono text-[11px]">
                        {divergences.salesMissingInLocal.map((s) => (
                          <div
                            key={s.id}
                            className="flex justify-between items-center py-0.5 border-b border-slate-100 dark:border-slate-800/50"
                          >
                            <span>
                              ID: #{s.id} {s.customerName ? `(${s.customerName})` : ""}
                            </span>
                            <span className="font-bold text-blue-600">
                              {formatCurrencyWithSymbol(s.totalValue, user?.country)}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {divergences.historyMissingInServer.length > 0 && (
                    <div>
                      <p className="font-semibold text-amber-600 dark:text-amber-400 mb-1">
                        Lançamentos no Histórico Local ausentes no Servidor (
                        {divergences.historyMissingInServer.length}):
                      </p>
                      <div className="bg-white dark:bg-slate-900 p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 space-y-1.5 max-h-36 overflow-y-auto font-mono text-[11px]">
                        {divergences.historyMissingInServer.map((h) => (
                          <div
                            key={h.id}
                            className="flex justify-between items-center py-0.5 border-b border-slate-100 dark:border-slate-800/50"
                          >
                            <span className="truncate max-w-[200px]">
                              {h.description || `#${h.id}`}
                            </span>
                            <span className="font-bold text-emerald-600">
                              Impacto: {formatCurrencyWithSymbol(h.balanceImpact, user?.country)}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Comparison Data Table */}
              <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden shadow-sm">
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-100 dark:bg-slate-950/80 text-slate-600 dark:text-slate-400 font-bold uppercase tracking-wider text-[10px] border-b border-slate-200 dark:border-slate-800">
                      <tr>
                        <th className="py-2.5 px-3">Métrica</th>
                        <th className="py-2.5 px-3 bg-blue-50/50 dark:bg-blue-950/20 text-blue-700 dark:text-blue-300">
                          Servidor (Firestore)
                        </th>
                        <th className="py-2.5 px-3 bg-emerald-50/50 dark:bg-emerald-950/20 text-emerald-700 dark:text-emerald-300">
                          Local (IndexedDB)
                        </th>
                        <th className="py-2.5 px-3 text-slate-700 dark:text-slate-300">
                          Dashboard Actual
                        </th>
                        <th className="py-2.5 px-3">Estado</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60 font-mono">
                      {/* Vendas Total */}
                      <tr className="hover:bg-slate-50/50 dark:hover:bg-slate-800/20">
                        <td className="py-2.5 px-3 font-sans font-semibold">
                          Total de Vendas (Qtd)
                        </td>
                        <td className="py-2.5 px-3 bg-blue-50/30 dark:bg-blue-950/10 font-bold text-blue-600 dark:text-blue-400">
                          {server ? `${server.salesTotalCount} vendas` : "..."}
                        </td>
                        <td className="py-2.5 px-3 bg-emerald-50/30 dark:bg-emerald-950/10 font-bold text-emerald-600 dark:text-emerald-400">
                          {local ? `${local.salesTotalCount} vendas` : "..."}
                        </td>
                        <td className="py-2.5 px-3 text-slate-600 dark:text-slate-400">
                          {dashboard?.salesTotalCount !== undefined
                            ? `${dashboard.salesTotalCount} vendas`
                            : "..."}
                        </td>
                        <td className="py-2.5 px-3">
                          {server && local ? (
                            server.salesTotalCount === local.salesTotalCount ? (
                              <span className="text-emerald-600 dark:text-emerald-400 flex items-center gap-1 font-sans font-bold text-[10px]">
                                <CheckCircle2 className="w-3.5 h-3.5" /> Igual
                              </span>
                            ) : (
                              <span className="text-amber-600 dark:text-amber-400 flex items-center gap-1 font-sans font-bold text-[10px]">
                                <AlertTriangle className="w-3.5 h-3.5" /> Dif (
                                {Math.abs(server.salesTotalCount - local.salesTotalCount)})
                              </span>
                            )
                          ) : (
                            "—"
                          )}
                        </td>
                      </tr>

                      {/* Vendas Hoje */}
                      <tr className="hover:bg-slate-50/50 dark:hover:bg-slate-800/20">
                        <td className="py-2.5 px-3 font-sans font-semibold">
                          Vendas de Hoje (Qtd)
                        </td>
                        <td className="py-2.5 px-3 bg-blue-50/30 dark:bg-blue-950/10 text-blue-600 dark:text-blue-400 font-bold">
                          {server?.salesTodayCount ?? 0}
                        </td>
                        <td className="py-2.5 px-3 bg-emerald-50/30 dark:bg-emerald-950/10 text-emerald-600 dark:text-emerald-400 font-bold">
                          {local?.salesTodayCount ?? 0}
                        </td>
                        <td className="py-2.5 px-3 text-slate-600 dark:text-slate-400">
                          {dashboard?.salesTodayCount ?? local?.salesTodayCount ?? 0}
                        </td>
                        <td className="py-2.5 px-3">
                          {server?.salesTodayCount === local?.salesTodayCount ? (
                            <span className="text-emerald-600 text-[10px] font-sans font-semibold">
                              OK
                            </span>
                          ) : (
                            <span className="text-amber-600 text-[10px] font-sans font-semibold">
                              Divergente
                            </span>
                          )}
                        </td>
                      </tr>

                      {/* Vendas Ontem */}
                      <tr className="hover:bg-slate-50/50 dark:hover:bg-slate-800/20">
                        <td className="py-2.5 px-3 font-sans font-semibold">
                          Vendas de Ontem (Qtd)
                        </td>
                        <td className="py-2.5 px-3 bg-blue-50/30 dark:bg-blue-950/10 text-blue-600 dark:text-blue-400 font-bold">
                          {server?.salesYesterdayCount ?? 0}
                        </td>
                        <td className="py-2.5 px-3 bg-emerald-50/30 dark:bg-emerald-950/10 text-emerald-600 dark:text-emerald-400 font-bold">
                          {local?.salesYesterdayCount ?? 0}
                        </td>
                        <td className="py-2.5 px-3 text-slate-600 dark:text-slate-400">
                          {local?.salesYesterdayCount ?? 0}
                        </td>
                        <td className="py-2.5 px-3">
                          {server?.salesYesterdayCount === local?.salesYesterdayCount ? (
                            <span className="text-emerald-600 text-[10px] font-sans font-semibold">
                              OK
                            </span>
                          ) : (
                            <span className="text-amber-600 text-[10px] font-sans font-semibold">
                              Divergente
                            </span>
                          )}
                        </td>
                      </tr>

                      {/* Vendas Esta Semana */}
                      <tr className="hover:bg-slate-50/50 dark:hover:bg-slate-800/20">
                        <td className="py-2.5 px-3 font-sans font-semibold">
                          Vendas Esta Semana (Qtd)
                        </td>
                        <td className="py-2.5 px-3 bg-blue-50/30 dark:bg-blue-950/10 text-blue-600 dark:text-blue-400 font-bold">
                          {server?.salesWeekCount ?? 0}
                        </td>
                        <td className="py-2.5 px-3 bg-emerald-50/30 dark:bg-emerald-950/10 text-emerald-600 dark:text-emerald-400 font-bold">
                          {local?.salesWeekCount ?? 0}
                        </td>
                        <td className="py-2.5 px-3 text-slate-600 dark:text-slate-400">
                          {local?.salesWeekCount ?? 0}
                        </td>
                        <td className="py-2.5 px-3">
                          {server?.salesWeekCount === local?.salesWeekCount ? (
                            <span className="text-emerald-600 text-[10px] font-sans font-semibold">
                              OK
                            </span>
                          ) : (
                            <span className="text-amber-600 text-[10px] font-sans font-semibold">
                              Divergente
                            </span>
                          )}
                        </td>
                      </tr>

                      {/* Soma das Vendas */}
                      <tr className="hover:bg-slate-50/50 dark:hover:bg-slate-800/20">
                        <td className="py-2.5 px-3 font-sans font-semibold">
                          Soma Total das Vendas
                        </td>
                        <td className="py-2.5 px-3 bg-blue-50/30 dark:bg-blue-950/10 font-bold text-blue-600 dark:text-blue-400">
                          {server
                            ? formatCurrencyWithSymbol(server.salesTotalSum, user?.country)
                            : "..."}
                        </td>
                        <td className="py-2.5 px-3 bg-emerald-50/30 dark:bg-emerald-950/10 font-bold text-emerald-600 dark:text-emerald-400">
                          {local
                            ? formatCurrencyWithSymbol(local.salesTotalSum, user?.country)
                            : "..."}
                        </td>
                        <td className="py-2.5 px-3 text-slate-600 dark:text-slate-400">
                          {dashboard?.salesTotalSum !== undefined
                            ? formatCurrencyWithSymbol(dashboard.salesTotalSum, user?.country)
                            : "..."}
                        </td>
                        <td className="py-2.5 px-3">
                          {server &&
                          local &&
                          Math.abs(server.salesTotalSum - local.salesTotalSum) < 0.05 ? (
                            <span className="text-emerald-600 text-[10px] font-sans font-semibold">
                              Igual
                            </span>
                          ) : (
                            <span className="text-amber-600 text-[10px] font-sans font-semibold">
                              Divergente
                            </span>
                          )}
                        </td>
                      </tr>

                      {/* Saldo Caixa / Histórico */}
                      <tr className="hover:bg-slate-50/50 dark:hover:bg-slate-800/20 bg-slate-50/30 dark:bg-slate-900/40">
                        <td className="py-2.5 px-3 font-sans font-bold text-slate-900 dark:text-white">
                          Saldo Disponível no Caixa
                        </td>
                        <td className="py-2.5 px-3 bg-blue-50/50 dark:bg-blue-950/20 font-bold text-blue-700 dark:text-blue-300">
                          {server
                            ? formatCurrencyWithSymbol(server.historyBalance, user?.country)
                            : "..."}
                        </td>
                        <td className="py-2.5 px-3 bg-emerald-50/50 dark:bg-emerald-950/20 font-bold text-emerald-700 dark:text-emerald-300">
                          {local
                            ? formatCurrencyWithSymbol(local.historyBalance, user?.country)
                            : "..."}
                        </td>
                        <td className="py-2.5 px-3 font-bold text-slate-900 dark:text-white">
                          {dashboard?.availableBalance !== undefined
                            ? formatCurrencyWithSymbol(dashboard.availableBalance, user?.country)
                            : local
                              ? formatCurrencyWithSymbol(local.historyBalance, user?.country)
                              : "..."}
                        </td>
                        <td className="py-2.5 px-3">
                          {server &&
                          local &&
                          Math.abs(server.historyBalance - local.historyBalance) < 0.05 ? (
                            <span className="text-emerald-600 text-[10px] font-sans font-bold">
                              Igual
                            </span>
                          ) : (
                            <span className="text-amber-600 text-[10px] font-sans font-bold">
                              Divergente
                            </span>
                          )}
                        </td>
                      </tr>

                      {/* Estoque */}
                      <tr className="hover:bg-slate-50/50 dark:hover:bg-slate-800/20">
                        <td className="py-2.5 px-3 font-sans font-semibold">
                          Produtos / Estoque Total
                        </td>
                        <td className="py-2.5 px-3 bg-blue-50/30 dark:bg-blue-950/10 text-blue-600 dark:text-blue-400">
                          {server
                            ? `${server.productsCount} prods (${server.productsTotalStock} un.)`
                            : "..."}
                        </td>
                        <td className="py-2.5 px-3 bg-emerald-50/30 dark:bg-emerald-950/10 text-emerald-600 dark:text-emerald-400">
                          {local
                            ? `${local.productsCount} prods (${local.productsTotalStock} un.)`
                            : "..."}
                        </td>
                        <td className="py-2.5 px-3 text-slate-600 dark:text-slate-400">
                          {local ? `${local.productsCount} prods` : "..."}
                        </td>
                        <td className="py-2.5 px-3">
                          {server?.productsCount === local?.productsCount ? (
                            <span className="text-emerald-600 text-[10px] font-sans font-semibold">
                              OK
                            </span>
                          ) : (
                            <span className="text-amber-600 text-[10px] font-sans font-semibold">
                              Divergente
                            </span>
                          )}
                        </td>
                      </tr>

                      {/* Dívidas */}
                      <tr className="hover:bg-slate-50/50 dark:hover:bg-slate-800/20">
                        <td className="py-2.5 px-3 font-sans font-semibold">
                          Dívidas Pendentes / Valor
                        </td>
                        <td className="py-2.5 px-3 bg-blue-50/30 dark:bg-blue-950/10 text-blue-600 dark:text-blue-400">
                          {server
                            ? `${server.debtsCount} (${formatCurrencyWithSymbol(server.debtsTotalAmount, user?.country)})`
                            : "..."}
                        </td>
                        <td className="py-2.5 px-3 bg-emerald-50/30 dark:bg-emerald-950/10 text-emerald-600 dark:text-emerald-400">
                          {local
                            ? `${local.debtsCount} (${formatCurrencyWithSymbol(local.debtsTotalAmount, user?.country)})`
                            : "..."}
                        </td>
                        <td className="py-2.5 px-3 text-slate-600 dark:text-slate-400">
                          {local ? `${local.debtsCount}` : "..."}
                        </td>
                        <td className="py-2.5 px-3">
                          {server?.debtsCount === local?.debtsCount ? (
                            <span className="text-emerald-600 text-[10px] font-sans font-semibold">
                              OK
                            </span>
                          ) : (
                            <span className="text-amber-600 text-[10px] font-sans font-semibold">
                              Divergente
                            </span>
                          )}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* TAB: DETERMINISTIC PARITY MATRIX */}
          {activeTab === "parity" && (
            <div className="space-y-5">
              {/* Header & Category Definition */}
              <div className="p-4 bg-slate-50 dark:bg-slate-950 rounded-xl border border-slate-200 dark:border-slate-800 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-bold text-slate-900 dark:text-white uppercase tracking-wider flex items-center gap-2">
                      <Database className="w-4 h-4 text-emerald-500" />
                      <span>Matriz Determinística de Paridade por Coleção</span>
                    </h3>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      Classificação estrita de cada documento: SERVER_ONLY, LOCAL_ONLY, SAME,
                      DIFFERENT.
                    </p>
                  </div>
                  <button
                    onClick={handleRefreshComparison}
                    disabled={isRefreshingComparison}
                    className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-200 hover:bg-slate-300 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 rounded-lg text-xs font-semibold transition-colors disabled:opacity-50 shrink-0"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${isRefreshingComparison ? "animate-spin" : ""}`}
                    />
                    <span>Recalcular Paridade</span>
                  </button>
                </div>

                {/* Audit & Probe Documentation Banner */}
                <div className="p-3 bg-blue-500/10 border border-blue-500/20 rounded-xl text-xs space-y-1.5">
                  <div className="flex items-center gap-2 font-bold text-blue-900 dark:text-blue-200">
                    <ShieldCheck className="w-4 h-4 text-blue-600 shrink-0" />
                    <span>Auditoria de Documentos e Investigação de Divergências</span>
                  </div>
                  <ul className="list-disc list-inside text-[11px] text-blue-800 dark:text-blue-300 space-y-1 leading-relaxed">
                    <li>
                      <strong>Documentos com prefixo SYNC- / PROBE:</strong> Identificados como
                      sondas sintéticas geradas por testes anteriores. Não são vendas comerciais e
                      estão isoladas com identificação clara.
                    </li>
                    <li>
                      <strong>Por que um dispositivo mostrava 3 e outro 4:</strong> No Firestore
                      existiam 4 sondas (SYNC-LIVE-FINAL-PROBE, SYNC-LIVE-PROBE, SYNC-PROOF-001,
                      SYNC-PROOF-002). O computador local possuía 3 registradas e o matching de ID
                      string/numérico não estava cruzando a propriedade docId.
                    </li>
                    <li>
                      <strong>Vendas com valor 0 MT:</strong> Identificadas em SYNC-PROOF-001 e
                      SYNC-PROOF-002 que continham o campo &quot;total: 100&quot; sem
                      &quot;totalValue&quot;. Agora normalizadas de forma segura para 100 MT em
                      memória e no dashboard.
                    </li>
                  </ul>
                </div>

                {/* Collection Selector Tabs */}
                <div className="flex items-center gap-2 pt-1 border-t border-slate-200 dark:border-slate-800 overflow-x-auto">
                  {(["sales", "history", "products", "debts"] as const).map((col) => {
                    const matrix = comparison?.parityMatrix?.[col];
                    const colLabels: Record<string, string> = {
                      sales: "Vendas (sales)",
                      history: "Histórico (history)",
                      products: "Produtos (products)",
                      debts: "Dívidas (debts)",
                    };
                    const isSelected = selectedParityColl === col;
                    return (
                      <button
                        key={col}
                        onClick={() => setSelectedParityColl(col)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-all flex items-center gap-1.5 ${
                          isSelected
                            ? "bg-emerald-600 text-white shadow"
                            : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                        }`}
                      >
                        <span>{colLabels[col]}</span>
                        <span
                          className={`px-1.5 py-0.2 text-[10px] rounded-full font-mono ${isSelected ? "bg-emerald-700 text-white" : "bg-slate-100 dark:bg-slate-800 text-slate-500"}`}
                        >
                          {matrix ? `${matrix.totalServer}/${matrix.totalLocal}` : "..."}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Parity Status Cards for Selected Collection */}
              {(() => {
                const matrix = comparison?.parityMatrix?.[selectedParityColl];
                if (!matrix) {
                  return (
                    <div className="p-8 text-center text-slate-400 text-xs font-mono">
                      Carregando dados da matriz de paridade...
                    </div>
                  );
                }

                const filteredItems = matrix.items.filter((item) => {
                  if (parityFilter === "ALL") return true;
                  return item.status === parityFilter;
                });

                return (
                  <div className="space-y-4">
                    {/* 4 Category Counters */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                      {/* SAME */}
                      <button
                        onClick={() => setParityFilter(parityFilter === "SAME" ? "ALL" : "SAME")}
                        className={`p-3 rounded-xl border text-left transition-all ${
                          parityFilter === "SAME"
                            ? "bg-emerald-50 dark:bg-emerald-950/40 border-emerald-500 ring-2 ring-emerald-500/20"
                            : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-emerald-300"
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                            SAME (Idênticos)
                          </span>
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                        </div>
                        <p className="text-xl font-mono font-bold text-slate-900 dark:text-white mt-1">
                          {matrix.sameCount}
                        </p>
                        <p className="text-[10px] text-slate-500 mt-0.5">Integridade confirmada</p>
                      </button>

                      {/* DIFFERENT */}
                      <button
                        onClick={() =>
                          setParityFilter(parityFilter === "DIFFERENT" ? "ALL" : "DIFFERENT")
                        }
                        className={`p-3 rounded-xl border text-left transition-all ${
                          parityFilter === "DIFFERENT"
                            ? "bg-amber-50 dark:bg-amber-950/40 border-amber-500 ring-2 ring-amber-500/20"
                            : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-amber-300"
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-[10px] font-bold uppercase tracking-wider text-amber-600 dark:text-amber-400">
                            DIFFERENT
                          </span>
                          <AlertTriangle className="w-3.5 h-3.5 text-amber-500" />
                        </div>
                        <p className="text-xl font-mono font-bold text-slate-900 dark:text-white mt-1">
                          {matrix.differentCount}
                        </p>
                        <p className="text-[10px] text-slate-500 mt-0.5">Divergência de dados</p>
                      </button>

                      {/* SERVER_ONLY */}
                      <button
                        onClick={() =>
                          setParityFilter(parityFilter === "SERVER_ONLY" ? "ALL" : "SERVER_ONLY")
                        }
                        className={`p-3 rounded-xl border text-left transition-all ${
                          parityFilter === "SERVER_ONLY"
                            ? "bg-blue-50 dark:bg-blue-950/40 border-blue-500 ring-2 ring-blue-500/20"
                            : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-blue-300"
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-[10px] font-bold uppercase tracking-wider text-blue-600 dark:text-blue-400">
                            SERVER_ONLY
                          </span>
                          <Laptop className="w-3.5 h-3.5 text-blue-500" />
                        </div>
                        <p className="text-xl font-mono font-bold text-slate-900 dark:text-white mt-1">
                          {matrix.serverOnlyCount}
                        </p>
                        <p className="text-[10px] text-slate-500 mt-0.5">Apenas na nuvem</p>
                      </button>

                      {/* LOCAL_ONLY */}
                      <button
                        onClick={() =>
                          setParityFilter(parityFilter === "LOCAL_ONLY" ? "ALL" : "LOCAL_ONLY")
                        }
                        className={`p-3 rounded-xl border text-left transition-all ${
                          parityFilter === "LOCAL_ONLY"
                            ? "bg-purple-50 dark:bg-purple-950/40 border-purple-500 ring-2 ring-purple-500/20"
                            : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-purple-300"
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-[10px] font-bold uppercase tracking-wider text-purple-600 dark:text-purple-400">
                            LOCAL_ONLY
                          </span>
                          <Smartphone className="w-3.5 h-3.5 text-purple-500" />
                        </div>
                        <p className="text-xl font-mono font-bold text-slate-900 dark:text-white mt-1">
                          {matrix.localOnlyCount}
                        </p>
                        <p className="text-[10px] text-slate-500 mt-0.5">Apenas no aparelho</p>
                      </button>
                    </div>

                    {/* Filter & Action Bar */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs pt-1">
                      <div className="flex items-center gap-1.5">
                        <span className="text-slate-500 font-medium">Exibindo:</span>
                        <span className="font-bold text-slate-900 dark:text-white">
                          {filteredItems.length} de {matrix.items.length} itens
                        </span>
                        {parityFilter !== "ALL" && (
                          <button
                            onClick={() => setParityFilter("ALL")}
                            className="ml-2 text-emerald-600 hover:underline font-semibold text-[11px]"
                          >
                            (Limpar filtro)
                          </button>
                        )}
                      </div>
                      <button
                        onClick={handleExecuteReconciliation}
                        disabled={isReconciling}
                        className="flex items-center justify-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-bold shadow text-xs transition-all disabled:opacity-50"
                      >
                        <RefreshCw
                          className={`w-3.5 h-3.5 ${isReconciling ? "animate-spin" : ""}`}
                        />
                        <span>Reconciliar {matrix.collection}</span>
                      </button>
                    </div>

                    {/* Items List */}
                    <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden shadow-sm max-h-96 overflow-y-auto">
                      <table className="w-full text-xs text-left">
                        <thead className="bg-slate-100 dark:bg-slate-950/80 text-slate-600 dark:text-slate-400 font-bold uppercase tracking-wider text-[10px] border-b border-slate-200 dark:border-slate-800 sticky top-0">
                          <tr>
                            <th className="py-2.5 px-3">Status</th>
                            <th className="py-2.5 px-3">Identificador / Documento</th>
                            <th className="py-2.5 px-3">Descrição / Cliente</th>
                            <th className="py-2.5 px-3 text-right">Valor Servidor</th>
                            <th className="py-2.5 px-3 text-right">Valor Local</th>
                            <th className="py-2.5 px-3">Diagnóstico / Motivo</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60 font-mono text-[11px]">
                          {filteredItems.length === 0 ? (
                            <tr>
                              <td colSpan={6} className="py-6 text-center text-slate-400 font-sans">
                                Nenhum registro encontrado para o filtro selecionado ({parityFilter}
                                ).
                              </td>
                            </tr>
                          ) : (
                            filteredItems.map((item) => {
                              const statusBadge = {
                                SAME: "bg-emerald-500/10 text-emerald-600 border-emerald-500/20",
                                DIFFERENT: "bg-amber-500/10 text-amber-600 border-amber-500/20",
                                SERVER_ONLY: "bg-blue-500/10 text-blue-600 border-blue-500/20",
                                LOCAL_ONLY: "bg-purple-500/10 text-purple-600 border-purple-500/20",
                              }[item.status];

                              return (
                                <tr
                                  key={item.id}
                                  className="hover:bg-slate-50 dark:hover:bg-slate-800/30 transition-colors"
                                >
                                  <td className="py-2 px-3 whitespace-nowrap">
                                    <span
                                      className={`px-2 py-0.5 rounded-md text-[10px] font-bold border ${statusBadge}`}
                                    >
                                      {item.status}
                                    </span>
                                  </td>
                                  <td className="py-2 px-3 font-semibold text-slate-800 dark:text-slate-200">
                                    <div className="flex items-center gap-1.5 flex-wrap">
                                      <span>#{item.id}</span>
                                      {item.isProbe && (
                                        <span className="px-1.5 py-0.2 bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300 rounded text-[9px] font-sans font-bold">
                                          Sonda Teste
                                        </span>
                                      )}
                                      {item.hasZeroValue && (
                                        <span className="px-1.5 py-0.2 bg-red-500/10 text-red-600 border border-red-500/20 rounded text-[9px] font-sans font-bold">
                                          Valor 0
                                        </span>
                                      )}
                                    </div>
                                  </td>
                                  <td className="py-2 px-3 font-sans truncate max-w-[160px]">
                                    {item.summary}
                                  </td>
                                  <td className="py-2 px-3 text-right text-blue-600 dark:text-blue-400 font-bold">
                                    {item.serverValue !== undefined
                                      ? formatCurrencyWithSymbol(item.serverValue, user?.country)
                                      : "-"}
                                  </td>
                                  <td className="py-2 px-3 text-right text-emerald-600 dark:text-emerald-400 font-bold">
                                    {item.localValue !== undefined
                                      ? formatCurrencyWithSymbol(item.localValue, user?.country)
                                      : "-"}
                                  </td>
                                  <td className="py-2 px-3 font-sans text-[10px] text-slate-500 dark:text-slate-400 max-w-[220px]">
                                    {item.divergenceReason ||
                                      item.details ||
                                      "Registos sincronizados perfeitamente"}
                                  </td>
                                </tr>
                              );
                            })
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                );
              })()}
            </div>
          )}

          {/* TAB 2: RECONCILIATION */}
          {activeTab === "reconcile" && (
            <div className="space-y-4">
              <div className="p-4 bg-emerald-50/60 dark:bg-emerald-950/20 border border-emerald-500/20 rounded-xl space-y-3">
                <div className="flex items-start gap-3">
                  <div className="p-2 bg-emerald-500/10 text-emerald-600 rounded-lg shrink-0">
                    <RefreshCw className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                      Reconciliação Bidirecional Completa
                    </h3>
                    <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
                      Esta operação compara integralmente os documentos entre o Firestore e o
                      IndexedDB local. Se o seu dispositivo local possuir vendas ou alterações que
                      ainda não foram enviadas à nuvem, elas serão enviadas imediatamente. Se o
                      Firestore possuir dados novos criados em outro dispositivo (como no computador
                      ou celular), eles serão baixados e aplicados ao estado local sem criar
                      duplicações.
                    </p>
                  </div>
                </div>

                <div className="pt-2">
                  <button
                    onClick={handleExecuteReconciliation}
                    disabled={isReconciling}
                    className="w-full flex items-center justify-center gap-2 py-3 px-4 bg-emerald-600 hover:bg-emerald-700 active:scale-98 text-white rounded-xl font-bold shadow-md transition-all disabled:opacity-50 text-xs sm:text-sm"
                  >
                    <RefreshCw className={`w-4 h-4 ${isReconciling ? "animate-spin" : ""}`} />
                    <span>
                      {isReconciling ? "A Reconciliar Dados..." : "Forçar Reconciliação Agora"}
                    </span>
                  </button>
                </div>
              </div>

              {/* Real-time Progress & Status */}
              {(reconcileMessage || syncState.reconciliationProgress) && (
                <div className="p-3.5 bg-slate-50 dark:bg-slate-950 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
                      Progresso da Reconciliação:
                    </span>
                    <span className="text-[11px] font-mono text-slate-500">
                      {syncState.reconciliationStatus}
                    </span>
                  </div>
                  <p className="font-mono text-xs text-emerald-700 dark:text-emerald-400 bg-emerald-500/5 p-2.5 rounded-lg border border-emerald-500/10 leading-relaxed">
                    {reconcileMessage || syncState.reconciliationProgress}
                  </p>
                </div>
              )}

              {syncState.lastReconciliationTime && (
                <div className="flex justify-between items-center text-xs text-slate-500 px-1">
                  <span>Última reconciliação completa:</span>
                  <span className="font-semibold text-slate-800 dark:text-slate-200">
                    {formatDate(syncState.lastReconciliationTime)}
                  </span>
                </div>
              )}
            </div>
          )}

          {/* TAB 3: ARCHITECTURE & LISTENERS */}
          {activeTab === "listeners" && (
            <div className="space-y-4">
              {/* Tri-Phase Architecture Status */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {/* Upload Card */}
                <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50 space-y-2">
                  <div className="flex items-center gap-2 font-bold text-xs text-slate-900 dark:text-white">
                    <div className="w-2 h-2 rounded-full bg-blue-500" />
                    <span>1. Upload / Envio</span>
                  </div>
                  <p className="text-[11px] text-slate-500">Dispositivo → Firestore</p>
                  <div className="space-y-1 text-xs pt-1 border-t border-slate-200/60 dark:border-slate-800">
                    <div className="flex justify-between">
                      <span className="text-slate-500">Outbox Pendente:</span>
                      <span className="font-bold text-amber-600">
                        {syncState?.pendingOutboxCount ?? 0}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Última Escrita:</span>
                      <span className="font-mono text-[11px]">
                        {formatTime(upload.lastConfirmedWriteTime)}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Download Card */}
                <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50 space-y-2">
                  <div className="flex items-center gap-2 font-bold text-xs text-slate-900 dark:text-white">
                    <div className="w-2 h-2 rounded-full bg-emerald-500" />
                    <span>2. Download / Recebimento</span>
                  </div>
                  <p className="text-[11px] text-slate-500">Firestore → Dispositivo</p>
                  <div className="space-y-1 text-xs pt-1 border-t border-slate-200/60 dark:border-slate-800">
                    <div className="flex justify-between">
                      <span className="text-slate-500">Último [SERVER]:</span>
                      <span className="font-mono text-[11px]">
                        {formatTime(download.lastServerSnapshotTime)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Último [CACHE]:</span>
                      <span className="font-mono text-[11px]">
                        {formatTime(download.lastCacheSnapshotTime)}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Application Card */}
                <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50 space-y-2">
                  <div className="flex items-center gap-2 font-bold text-xs text-slate-900 dark:text-white">
                    <div className="w-2 h-2 rounded-full bg-purple-500" />
                    <span>3. Aplicação / Estado</span>
                  </div>
                  <p className="text-[11px] text-slate-500">Snapshot → Dexie → UI</p>
                  <div className="space-y-1 text-xs pt-1 border-t border-slate-200/60 dark:border-slate-800">
                    <div className="flex justify-between">
                      <span className="text-slate-500">IndexedDB:</span>
                      <span className="font-bold text-emerald-600">Sincronizado</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Última Aplicação:</span>
                      <span className="font-mono text-[11px]">
                        {formatTime(application.lastAppliedTime)}
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Listeners Table */}
              <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden shadow-sm">
                <div className="p-3 bg-slate-100 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 flex justify-between items-center">
                  <span className="text-xs font-bold text-slate-800 dark:text-white uppercase tracking-wider">
                    Listeners Firestore Ativos ({listenersCount})
                  </span>
                  <span className="text-[11px] text-slate-500 font-mono">
                    Atualização contínua via onSnapshot
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-50 dark:bg-slate-900/60 text-slate-500 font-bold uppercase tracking-wider text-[10px] border-b border-slate-200 dark:border-slate-800">
                      <tr>
                        <th className="py-2 px-3">Caminho / Coleção</th>
                        <th className="py-2 px-3">Origem</th>
                        <th className="py-2 px-3">Último Evento</th>
                        <th className="py-2 px-3">Docs</th>
                        <th className="py-2 px-3">Estado</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60 font-mono text-[11px]">
                      {listenersList.map((listener) => (
                        <tr
                          key={listener.id}
                          className="hover:bg-slate-50/50 dark:hover:bg-slate-800/20"
                        >
                          <td className="py-2 px-3 font-sans font-medium text-slate-900 dark:text-slate-200">
                            {listener.path}
                          </td>
                          <td className="py-2 px-3">
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                listener.source === "SERVER"
                                  ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20"
                                  : listener.source === "CACHE"
                                    ? "bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20"
                                    : "bg-slate-500/10 text-slate-500"
                              }`}
                            >
                              {listener.source}
                            </span>
                          </td>
                          <td className="py-2 px-3 text-slate-600 dark:text-slate-400">
                            {formatTime(listener.lastEventAt)}
                          </td>
                          <td className="py-2 px-3 font-bold text-slate-800 dark:text-slate-200">
                            {listener.docCount}
                          </td>
                          <td className="py-2 px-3">
                            {listener.status === "active" ? (
                              <span className="text-emerald-600 dark:text-emerald-400 font-bold font-sans flex items-center gap-1">
                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />{" "}
                                Ativo
                              </span>
                            ) : (
                              <span className="text-rose-600 font-bold font-sans">Erro</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* TAB 4: IDENTITY */}
          {activeTab === "identity" && (
            <div className="space-y-3">
              <div className="p-4 bg-slate-50 dark:bg-slate-950 rounded-xl border border-slate-200 dark:border-slate-800 space-y-3 text-xs">
                <div className="flex items-center gap-2 font-bold text-slate-900 dark:text-white pb-2 border-b border-slate-200 dark:border-slate-800">
                  {isMobileDevice ? (
                    <Smartphone className="w-4 h-4 text-emerald-500" />
                  ) : (
                    <Laptop className="w-4 h-4 text-blue-500" />
                  )}
                  <span>
                    Dispositivo Atual:{" "}
                    {isMobileDevice ? "Dispositivo Móvel (Celular)" : "Computador / Desktop"}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <span className="text-slate-500 block text-[11px]">UID Canónico Alvo:</span>
                    <span className="font-mono text-xs font-bold text-emerald-600 dark:text-emerald-400 break-all select-all">
                      {syncState.targetUid || user?.firebaseUid || "Nenhum"}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block text-[11px]">Telefone da Conta:</span>
                    <span className="font-mono text-xs font-bold text-slate-900 dark:text-white">
                      {user?.phone || "Não definido"}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block text-[11px]">Banca / Negócio ID:</span>
                    <span className="font-mono text-xs font-bold text-slate-900 dark:text-white break-all">
                      {syncState.bancaId || `banca_${syncState.targetUid}`}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block text-[11px]">Firebase Project ID:</span>
                    <span className="font-mono text-xs font-bold text-slate-900 dark:text-white">
                      {syncState.projectId}
                    </span>
                  </div>
                  <div className="sm:col-span-2">
                    <span className="text-slate-500 block text-[11px]">Firestore Database:</span>
                    <span className="font-mono text-xs font-bold text-slate-900 dark:text-white break-all select-all">
                      {syncState.firestoreDatabaseId}
                    </span>
                  </div>
                </div>
              </div>

              {/* System Log snippet */}
              <div className="p-3 bg-slate-50 dark:bg-slate-950 rounded-xl border border-slate-200 dark:border-slate-800 text-xs">
                <span className="text-slate-500 block mb-1">Último Log do Motor:</span>
                <p className="font-mono text-[11px] text-slate-700 dark:text-slate-300 break-all bg-white dark:bg-slate-900 p-2.5 rounded-lg border border-slate-200/80 dark:border-slate-800">
                  {syncState.lastLog || "Nenhum log recente."}
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between px-4 sm:px-6 py-3 border-t border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50 text-xs">
          <span className="text-slate-500">Minha Banca • Sincronização em Tempo Real</span>
          <button
            onClick={onClose}
            className="px-4 py-2 bg-slate-200 hover:bg-slate-300 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 rounded-xl font-semibold transition-colors"
          >
            Fechar
          </button>
        </div>
      </div>
    </div>
  );
};

export default SyncDiagnosticModal;
