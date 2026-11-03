import React, { useState, useEffect } from "react";
import {
  CloudLightning,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  ShieldCheck,
  Smartphone,
  Clock,
  Package,
  ShoppingBag,
  CreditCard,
  History,
  ChevronDown,
  ChevronUp,
  FileCheck,
  Info,
  Terminal,
  Layers,
  Check,
  AlertCircle,
} from "lucide-react";
import { safeFormatDateTime } from "../lib/dateUtils";
import {
  useLiveQuery,
  db as dexieDb,
  getPendingDeletions,
  recoverStaleInFlightOperations,
} from "../db/db";
import { performFullIntegrityCheck, VerificationReport } from "../services/integrityService";
import { executeSyncCycle, runSyncDiagnostics, SyncDiagnosticReport } from "../services/syncEngine";
import { detectDeviceOrigin, getRelativeTime } from "../lib/deviceUtils";
import { User, OutboxOperation } from "../types";
import { SyncDiagnosticsLogViewer } from "./SyncDiagnosticsLogViewer";

interface BackupAndRecoverySectionProps {
  user: User;
  onUserUpdate?: (updatedUser: User) => void;
}

export const BackupAndRecoverySection: React.FC<BackupAndRecoverySectionProps> = ({
  user,
  onUserUpdate,
}) => {
  const [isSyncingNow, setIsSyncingNow] = useState(false);
  const [isCheckingIntegrity, setIsCheckingIntegrity] = useState(false);
  const [report, setReport] = useState<VerificationReport | null>(null);
  const [diagReport, setDiagReport] = useState<SyncDiagnosticReport | null>(null);
  const [showReportDetails, setShowReportDetails] = useState(false);
  const [showQueueDetails, setShowQueueDetails] = useState(false);
  const [syncFeedback, setSyncFeedback] = useState<{
    message: string;
    type: "success" | "warning" | "error";
  } | null>(null);
  const [, setTicker] = useState(0);

  // Auto-refresh relative time every 5 seconds
  useEffect(() => {
    const interval = setInterval(() => {
      setTicker((t) => t + 1);
    }, 5000);
    return () => clearInterval(interval);
  }, []);

  // Reactive Live Query for Outbox Operations & State Breakdown
  const outboxItems = useLiveQuery(
    async () => {
      try {
        return await dexieDb.outbox.toArray();
      } catch (e) {
        return [];
      }
    },
    [],
    [] as OutboxOperation[],
  );

  // Reactive Live Query for Real-Time Pending Counts
  const pendingCounts = useLiveQuery(
    async () => {
      try {
        const [products, sales, debts, history, docs, outboxOps] = await Promise.all([
          dexieDb.products.toArray(),
          dexieDb.sales.toArray(),
          dexieDb.debts.toArray(),
          dexieDb.history.toArray(),
          dexieDb.documents.toArray(),
          dexieDb.outbox.toArray(),
        ]);

        const pendingOutbox = outboxOps.filter((o) => o.state !== "SYNCED");
        const outboxDocIds = new Set(pendingOutbox.map((o) => String(o.docId)));

        const pendingProds = Math.max(
          products.filter(
            (p) => (p as any).syncStatus === "pending" && outboxDocIds.has(String(p.id)),
          ).length,
          pendingOutbox.filter((o) => o.collection === "products").length,
        );
        const pendingSales = Math.max(
          sales.filter((s) => (s as any).syncStatus === "pending" && outboxDocIds.has(String(s.id)))
            .length,
          pendingOutbox.filter((o) => o.collection === "sales").length,
        );
        const pendingDebts = Math.max(
          debts.filter((d) => (d as any).syncStatus === "pending" && outboxDocIds.has(String(d.id)))
            .length,
          pendingOutbox.filter((o) => o.collection === "debts").length,
        );
        const pendingHist = Math.max(
          history.filter(
            (h) => (h as any).syncStatus === "pending" && outboxDocIds.has(String(h.id)),
          ).length,
          pendingOutbox.filter((o) => o.collection === "history").length,
        );
        const pendingDocs = Math.max(
          docs.filter((d) => (d as any).syncStatus === "pending" && outboxDocIds.has(String(d.id)))
            .length,
          pendingOutbox.filter((o) => o.collection === "documents").length,
        );
        const pendingDeletions = getPendingDeletions().length;

        const totalPending =
          pendingProds + pendingSales + pendingDebts + pendingHist + pendingDocs + pendingDeletions;

        return {
          products: pendingProds,
          sales: pendingSales,
          debts: pendingDebts,
          history: pendingHist,
          documents: pendingDocs,
          deletions: pendingDeletions,
          totalPending,
          totalProducts: products.length,
          totalSales: sales.length,
          totalDebts: debts.length,
          totalHistory: history.length,
        };
      } catch (e) {
        return {
          products: 0,
          sales: 0,
          debts: 0,
          history: 0,
          documents: 0,
          deletions: 0,
          totalPending: 0,
          totalProducts: 0,
          totalSales: 0,
          totalDebts: 0,
          totalHistory: 0,
        };
      }
    },
    [],
    {
      products: 0,
      sales: 0,
      debts: 0,
      history: 0,
      documents: 0,
      deletions: 0,
      totalPending: 0,
      totalProducts: 0,
      totalSales: 0,
      totalDebts: 0,
      totalHistory: 0,
    },
  );

  const lastSyncTimestamp = user.lastSyncAt || Date.now();
  const relativeTimeStr = getRelativeTime(lastSyncTimestamp);
  const formattedDateTimeStr = lastSyncTimestamp
    ? safeFormatDateTime(lastSyncTimestamp, "pt-PT") || "Nunca"
    : "Nunca";
  const deviceOriginStr = user.lastSyncDevice || detectDeviceOrigin();

  // Calculate Outbox Breakdown
  const outboxPending = outboxItems.filter((op) => !op.state || op.state === "PENDING").length;
  const outboxInFlight = outboxItems.filter((op) => op.state === "IN_FLIGHT").length;
  const outboxErrors = outboxItems.filter(
    (op) => op.state === "RETRYABLE_ERROR" || op.state === "FATAL_ERROR",
  ).length;
  const totalRealPending = Math.max(
    pendingCounts.totalPending,
    outboxPending + outboxInFlight + outboxErrors,
  );

  // Handler: Sincronizar Agora (Dedicated Sync Engine)
  const handleSyncNow = async () => {
    setIsSyncingNow(true);
    setSyncFeedback(null);
    try {
      const result = await executeSyncCycle(true);

      if (result.success) {
        setSyncFeedback({
          type: "success",
          message: `Sincronização concluída com sucesso! Enviados: ${result.pushedCount}, Recebidos: ${result.pulledCount} (${result.durationMs}ms)`,
        });
      } else if (result.remainingCount !== undefined && result.remainingCount > 0) {
        const isOffline = typeof navigator !== "undefined" && !navigator.onLine;
        const remainingMsg = isOffline
          ? `Sincronização processada (Enviados: ${result.pushedCount}). Dispositivo offline: ${result.remainingCount} operações salvas localmente aguardando reconexão.`
          : result.failedCount > 0
            ? `Sincronização parcial (Enviados: ${result.pushedCount}). Restam ${result.remainingCount} operações (${result.failedCount} com falha temporária aguardando retry).`
            : `Sincronização processada (Enviados: ${result.pushedCount}). Restam ${result.remainingCount} operações em processamento na fila outbox.`;
        setSyncFeedback({
          type: "warning",
          message: remainingMsg,
        });
      } else if (result.failedCount > 0) {
        setSyncFeedback({
          type: "warning",
          message: `Sincronização parcial. Enviados: ${result.pushedCount}, Falhas neste ciclo: ${result.failedCount}. ${result.errors[0] || ""}`,
        });
      } else {
        setSyncFeedback({
          type: "error",
          message: result.errors[0] || "Falha ao sincronizar com o servidor em nuvem.",
        });
      }

      // Also refresh verification report
      const resReport = await performFullIntegrityCheck(false);
      setReport(resReport);

      const updatedUser: User = {
        ...user,
        lastSyncAt: Date.now(),
        lastSyncDevice: detectDeviceOrigin(),
      };

      if (onUserUpdate) {
        onUserUpdate(updatedUser);
      }
    } catch (err: any) {
      console.error("Error during manual sync:", err);
      setSyncFeedback({
        type: "error",
        message: err.message || "Erro inesperado durante a sincronização.",
      });
    } finally {
      setIsSyncingNow(false);
    }
  };

  // Handler: Verificar Integridade & Diagnóstico
  const handleVerifyIntegrity = async () => {
    setIsCheckingIntegrity(true);
    setSyncFeedback(null);
    try {
      const [reportRes, diagRes] = await Promise.allSettled([
        performFullIntegrityCheck(false),
        runSyncDiagnostics(),
      ]);

      const resReport = reportRes.status === "fulfilled" ? reportRes.value : null;
      const resDiag = diagRes.status === "fulfilled" ? diagRes.value : null;

      if (resReport) setReport(resReport);
      if (resDiag) setDiagReport(resDiag);
      setShowReportDetails(true);

      if (resReport) {
        const updatedUser: User = {
          ...user,
          lastSyncAt: resReport.timestamp,
          lastSyncDevice: resReport.deviceOrigin,
        };

        if (onUserUpdate) {
          onUserUpdate(updatedUser);
        }
      } else {
        setSyncFeedback({
          type: "warning",
          message: "Verificação concluída parcialmente com dados locais.",
        });
      }
    } catch (err: any) {
      console.error("Error during integrity verification:", err);
      setSyncFeedback({
        type: "error",
        message: err.message || "Erro durante a verificação de integridade.",
      });
    } finally {
      setIsCheckingIntegrity(false);
    }
  };

  // Handler: Desbloquear / Recuperar Fila
  const handleRecoverQueue = async () => {
    const count = await recoverStaleInFlightOperations(0);
    setSyncFeedback({
      type: "success",
      message: `${count} operação(ões) recuperadas e prontas para nova tentativa.`,
    });
  };

  return (
    <div className="bg-white rounded-2xl border border-neutral-200 p-5 shadow-xs space-y-5">
      {/* Header */}
      <div className="border-b border-neutral-100 pb-3 flex justify-between items-start">
        <div>
          <h3 className="text-xs font-black text-neutral-800 uppercase tracking-wider flex items-center space-x-1.5">
            <CloudLightning className="w-4 h-4 text-blue-600" />
            <span>Motor de Sincronização e Cópia em Nuvem</span>
          </h3>
          <p className="text-[10px] text-neutral-500 mt-0.5">
            Comunicação bidirecional contínua entre computadores, telemóveis e nuvem
          </p>
        </div>
        <span
          className={`px-2.5 py-1 rounded-full text-[10px] font-black uppercase tracking-wider flex items-center space-x-1 ${
            totalRealPending === 0
              ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
              : "bg-amber-50 text-amber-700 border border-amber-200"
          }`}
        >
          {totalRealPending === 0 ? (
            <>
              <CheckCircle2 className="w-3 h-3 text-emerald-600" />
              <span>100% Sincronizado</span>
            </>
          ) : (
            <>
              <AlertTriangle className="w-3 h-3 text-amber-600" />
              <span>
                {totalRealPending} Pendente{totalRealPending > 1 ? "s" : ""}
              </span>
            </>
          )}
        </span>
      </div>

      {/* Sync Feedback Message */}
      {syncFeedback && (
        <div
          className={`p-3 rounded-xl text-xs font-medium border flex items-start space-x-2 animate-fade-in ${
            syncFeedback.type === "success"
              ? "bg-emerald-50 text-emerald-800 border-emerald-200"
              : syncFeedback.type === "warning"
                ? "bg-amber-50 text-amber-800 border-amber-200"
                : "bg-red-50 text-red-800 border-red-200"
          }`}
        >
          {syncFeedback.type === "success" ? (
            <Check className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
          ) : (
            <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          )}
          <span className="flex-1">{syncFeedback.message}</span>
        </div>
      )}

      {/* Sync Metadata Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {/* Sync Time & Relative Timer */}
        <div className="bg-blue-50/70 border border-blue-100 p-3.5 rounded-xl flex items-start space-x-3">
          <Clock className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
          <div className="min-w-0 flex-1">
            <p className="text-[10px] font-bold text-neutral-500 uppercase tracking-wider">
              Última Sincronização
            </p>
            <p className="text-xs font-black text-blue-950 mt-0.5 truncate">
              {relativeTimeStr}{" "}
              <span className="font-normal text-neutral-500 text-[10px]">
                ({formattedDateTimeStr})
              </span>
            </p>
          </div>
        </div>

        {/* Device Origin */}
        <div className="bg-indigo-50/70 border border-indigo-100 p-3.5 rounded-xl flex items-start space-x-3">
          <Smartphone className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
          <div className="min-w-0 flex-1">
            <p className="text-[10px] font-bold text-neutral-500 uppercase tracking-wider">
              Origem do Dispositivo
            </p>
            <p className="text-xs font-black text-indigo-950 mt-0.5 truncate">{deviceOriginStr}</p>
          </div>
        </div>
      </div>

      {/* Pending Items Real-Time Indicator */}
      <div className="bg-neutral-50 border border-neutral-200/80 rounded-xl p-3.5 space-y-2.5">
        <div className="flex justify-between items-center border-b border-neutral-200/60 pb-2">
          <span className="text-xs font-black text-neutral-800 flex items-center space-x-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-blue-600" />
            <span>Itens Pendentes por Categoria</span>
          </span>
          <div className="flex items-center space-x-2">
            <span className="text-[10px] font-bold text-neutral-500">Dados em Tempo Real</span>
            {outboxItems.length > 0 && (
              <button
                onClick={() => setShowQueueDetails(!showQueueDetails)}
                className="text-[10px] font-bold text-blue-600 hover:text-blue-800 flex items-center space-x-0.5 cursor-pointer underline"
              >
                <Layers className="w-3 h-3 mr-0.5" />
                <span>Ver Fila ({outboxItems.length})</span>
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <div className="bg-white p-2.5 rounded-lg border border-neutral-200 text-center">
            <div className="flex items-center justify-center space-x-1 text-neutral-600 mb-1">
              <Package className="w-3 h-3 text-blue-500" />
              <span className="text-[10px] font-bold">Produtos</span>
            </div>
            <p
              className={`text-sm font-black ${pendingCounts.products > 0 ? "text-amber-600" : "text-emerald-600"}`}
            >
              {pendingCounts.products}
            </p>
            <span className="text-[9px] text-neutral-400">pendentes</span>
          </div>

          <div className="bg-white p-2.5 rounded-lg border border-neutral-200 text-center">
            <div className="flex items-center justify-center space-x-1 text-neutral-600 mb-1">
              <ShoppingBag className="w-3 h-3 text-emerald-500" />
              <span className="text-[10px] font-bold">Vendas</span>
            </div>
            <p
              className={`text-sm font-black ${pendingCounts.sales > 0 ? "text-amber-600" : "text-emerald-600"}`}
            >
              {pendingCounts.sales}
            </p>
            <span className="text-[9px] text-neutral-400">pendentes</span>
          </div>

          <div className="bg-white p-2.5 rounded-lg border border-neutral-200 text-center">
            <div className="flex items-center justify-center space-x-1 text-neutral-600 mb-1">
              <CreditCard className="w-3 h-3 text-amber-500" />
              <span className="text-[10px] font-bold">Dívidas</span>
            </div>
            <p
              className={`text-sm font-black ${pendingCounts.debts > 0 ? "text-amber-600" : "text-emerald-600"}`}
            >
              {pendingCounts.debts}
            </p>
            <span className="text-[9px] text-neutral-400">pendentes</span>
          </div>

          <div className="bg-white p-2.5 rounded-lg border border-neutral-200 text-center">
            <div className="flex items-center justify-center space-x-1 text-neutral-600 mb-1">
              <History className="w-3 h-3 text-purple-500" />
              <span className="text-[10px] font-bold">Histórico</span>
            </div>
            <p
              className={`text-sm font-black ${pendingCounts.history > 0 ? "text-amber-600" : "text-emerald-600"}`}
            >
              {pendingCounts.history}
            </p>
            <span className="text-[9px] text-neutral-400">pendentes</span>
          </div>
        </div>
      </div>

      {/* Outbox Queue Drawer/Inspection */}
      {showQueueDetails && outboxItems.length > 0 && (
        <div className="bg-slate-900 text-slate-100 rounded-xl p-4 space-y-3 animate-fade-in text-xs font-mono">
          <div className="flex justify-between items-center border-b border-slate-800 pb-2">
            <div className="flex items-center space-x-1.5">
              <Terminal className="w-4 h-4 text-emerald-400" />
              <span className="font-bold text-white font-sans text-xs uppercase tracking-wider">
                Fila de Operações em Segundo Plano (Outbox)
              </span>
            </div>
            <div className="flex items-center space-x-2">
              <button
                onClick={handleRecoverQueue}
                className="px-2 py-1 bg-amber-600 hover:bg-amber-700 text-white rounded text-[10px] font-sans font-bold cursor-pointer"
              >
                Destravar Fila
              </button>
              <button
                onClick={() => setShowQueueDetails(false)}
                className="text-slate-400 hover:text-white font-sans text-[10px] cursor-pointer"
              >
                Fechar
              </button>
            </div>
          </div>

          <div className="space-y-1.5 max-h-48 overflow-y-auto">
            {outboxItems.map((op, idx) => (
              <div
                key={op.id || idx}
                className="bg-slate-800/80 p-2 rounded border border-slate-700/60 flex justify-between items-center"
              >
                <div>
                  <div className="flex items-center space-x-2">
                    <span
                      className={`px-1.5 py-0.5 rounded text-[9px] font-bold uppercase ${
                        op.state === "IN_FLIGHT"
                          ? "bg-blue-900/80 text-blue-300"
                          : op.state === "RETRYABLE_ERROR"
                            ? "bg-amber-900/80 text-amber-300"
                            : op.state === "FATAL_ERROR"
                              ? "bg-red-900/80 text-red-300"
                              : "bg-slate-700 text-slate-300"
                      }`}
                    >
                      {op.state || "PENDING"}
                    </span>
                    <span className="text-emerald-400">{op.collection}</span>
                    <span className="text-slate-400">ID: {op.docId}</span>
                    <span className="text-purple-400 uppercase text-[10px]">[{op.operation}]</span>
                  </div>
                  {op.lastError && (
                    <p className="text-[10px] text-red-400 mt-1 truncate max-w-xs">
                      {op.lastError}
                    </p>
                  )}
                </div>
                <div className="text-[10px] text-slate-400 text-right">
                  <span>Tentativas: {op.attempts || 0}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Action Buttons */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
        {/* Sync Now Button */}
        <button
          onClick={handleSyncNow}
          disabled={isSyncingNow || isCheckingIntegrity}
          className="w-full flex items-center justify-center space-x-2 py-3 bg-blue-600 hover:bg-blue-700 active:bg-blue-800 text-white text-xs font-black rounded-xl shadow-xs transition-all disabled:opacity-50 cursor-pointer"
        >
          <RefreshCw className={`w-4 h-4 ${isSyncingNow ? "animate-spin" : ""}`} />
          <span>{isSyncingNow ? "A Sincronizar..." : "Sincronizar Agora"}</span>
        </button>

        {/* Verify Integrity Button */}
        <button
          onClick={handleVerifyIntegrity}
          disabled={isSyncingNow || isCheckingIntegrity}
          className="w-full flex items-center justify-center space-x-2 py-3 bg-neutral-900 hover:bg-neutral-800 active:bg-black text-white text-xs font-black rounded-xl shadow-xs transition-all disabled:opacity-50 cursor-pointer"
        >
          <FileCheck className={`w-4 h-4 ${isCheckingIntegrity ? "animate-spin" : ""}`} />
          <span>{isCheckingIntegrity ? "A Diagnosticar..." : "Verificar Sincronização"}</span>
        </button>
      </div>

      {/* Verification Report Output */}
      {report && (
        <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3 animate-fade-in mt-3">
          <div className="flex justify-between items-center border-b border-slate-200 pb-2">
            <div className="flex items-center space-x-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              <span className="text-xs font-black text-slate-800 uppercase tracking-wider">
                Relatório de Integridade dos Dados
              </span>
            </div>
            <button
              onClick={() => setShowReportDetails(!showReportDetails)}
              className="text-[11px] font-bold text-blue-600 hover:text-blue-800 flex items-center space-x-1 cursor-pointer"
            >
              <span>{showReportDetails ? "Ocultar Detalhes" : "Ver Detalhes"}</span>
              {showReportDetails ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </button>
          </div>

          <div
            className={`p-3 rounded-lg text-xs font-medium border ${
              report.status === "error"
                ? "bg-red-50 text-red-700 border-red-200"
                : report.totalRepaired > 0
                  ? "bg-amber-50 text-amber-800 border-amber-200"
                  : "bg-emerald-50 text-emerald-800 border-emerald-200"
            }`}
          >
            {report.message}
          </div>

          {/* Table summary */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
            <div className="bg-white p-2 rounded border border-slate-200">
              <span className="text-slate-500 font-bold block">Produtos</span>
              <span className="font-black text-slate-800">
                {report.products.verifiedCount} verificados
              </span>
            </div>
            <div className="bg-white p-2 rounded border border-slate-200">
              <span className="text-slate-500 font-bold block">Vendas</span>
              <span className="font-black text-slate-800">
                {report.sales.verifiedCount} verificadas
              </span>
            </div>
            <div className="bg-white p-2 rounded border border-slate-200">
              <span className="text-slate-500 font-bold block">Dívidas</span>
              <span className="font-black text-slate-800">
                {report.debts.verifiedCount} verificadas
              </span>
            </div>
            <div className="bg-white p-2 rounded border border-slate-200">
              <span className="text-slate-500 font-bold block">Histórico</span>
              <span className="font-black text-slate-800">
                {report.history.verifiedCount} verificados
              </span>
            </div>
          </div>

          {/* Details list */}
          {showReportDetails && report.details.length > 0 && (
            <div className="bg-white border border-slate-200 rounded-lg p-3 space-y-1 max-h-40 overflow-y-auto text-[10px] font-mono text-slate-600">
              <p className="font-bold text-slate-800 mb-1 font-sans">
                Ações de Ajuste / Verificação:
              </p>
              {report.details.map((item, idx) => (
                <div
                  key={idx}
                  className="flex items-start space-x-1.5 border-b border-slate-100 last:border-none py-1"
                >
                  <Info className="w-3 h-3 text-blue-500 shrink-0 mt-0.5" />
                  <span>{item}</span>
                </div>
              ))}
            </div>
          )}

          {/* Diagnostic latency & auth info if available */}
          {diagReport && showReportDetails && (
            <div className="bg-neutral-100 rounded-lg p-3 text-[10px] space-y-1 text-neutral-600 font-mono">
              <div className="flex justify-between">
                <span>Latência Nuvem:</span>
                <span className="font-bold text-neutral-900">{diagReport.latencyMs}ms</span>
              </div>
              <div className="flex justify-between">
                <span>Estado Auth:</span>
                <span className="font-bold text-neutral-900">
                  {diagReport.authStatus.canonicalUid ? "Autenticado" : "Offline/Demo"}
                </span>
              </div>
              <div className="flex justify-between">
                <span>Saúde do Sync:</span>
                <span
                  className={`font-bold uppercase ${diagReport.health === "healthy" ? "text-emerald-600" : "text-amber-600"}`}
                >
                  {diagReport.health}
                </span>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Persistent IndexedDB Sync Diagnostic Logs */}
      <SyncDiagnosticsLogViewer
        targetUid={user.firebaseUid || (user.id ? String(user.id) : undefined)}
      />
    </div>
  );
};
