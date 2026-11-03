import React, { useState, useEffect } from "react";
import { RefreshCw, Database, ArrowDownUp } from "lucide-react";
import { getSyncState, SyncStateDetail } from "../services/syncState";
import { executeBidirectionalReconciliation } from "../services/reconciliationService";
import { resetQuotaSuppression } from "../firebase";
import { SyncDiagnosticModal } from "./SyncDiagnosticModal";

interface SyncStatusBadgeProps {
  user?: any;
}

export const SyncStatusBadge: React.FC<SyncStatusBadgeProps> = ({ user }) => {
  const [syncState, setSyncState] = useState<SyncStateDetail>(getSyncState());
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [reconcileResult, setReconcileResult] = useState<string | null>(null);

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
          };
        });
      }
    };
    window.addEventListener("minha_banca_sync_state_changed", handleStateChange);
    window.addEventListener("minha_banca_data_reconciled", handleStateChange);
    return () => {
      window.removeEventListener("minha_banca_sync_state_changed", handleStateChange);
      window.removeEventListener("minha_banca_data_reconciled", handleStateChange);
    };
  }, []);

  const handleManualReconciliation = async () => {
    setIsSyncing(true);
    setReconcileResult("A verificar dados atuais...");
    resetQuotaSuppression();
    try {
      const res = await executeBidirectionalReconciliation((msg) => {
        setReconcileResult(msg);
      });
      setReconcileResult(res.message);
    } catch (e: any) {
      setReconcileResult(`Erro: ${e?.message || e}`);
    } finally {
      setIsSyncing(false);
    }
  };

  const getStatusColor = () => {
    switch (syncState.status) {
      case "connected":
        return "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20";
      case "connecting":
        return "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20";
      case "quota_blocked":
        return "bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20";
      case "offline":
        return "bg-slate-500/10 text-slate-600 dark:text-slate-400 border-slate-500/20";
      case "error":
        return "bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20";
      default:
        return "bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/20";
    }
  };

  const getStatusDot = () => {
    switch (syncState.status) {
      case "connected":
        return "bg-emerald-500 animate-pulse";
      case "connecting":
        return "bg-amber-500 animate-ping";
      case "quota_blocked":
        return "bg-rose-500";
      case "offline":
        return "bg-slate-400";
      case "error":
        return "bg-rose-500";
      default:
        return "bg-blue-500";
    }
  };

  const getStatusLabel = () => {
    switch (syncState.status) {
      case "connected":
        return "Sync activo";
      case "connecting":
        return "A ligar...";
      case "waiting_auth":
        return "Aguardando auth";
      case "waiting_business":
        return "Aguardando banca";
      case "quota_blocked":
        return "Quota temporária";
      case "offline":
        return "Offline";
      case "error":
        return "Erro no sync";
      default:
        return "A inicializar";
    }
  };

  return (
    <>
      <div className="relative inline-block text-xs font-medium">
        <button
          onClick={() => setIsDropdownOpen(!isDropdownOpen)}
          className={`flex items-center gap-2 px-2.5 py-1 rounded-full border transition-all hover:scale-105 active:scale-95 ${getStatusColor()}`}
          title="Clique para ver o estado técnico do Sync em tempo real"
        >
          <span className={`w-2 h-2 rounded-full ${getStatusDot()}`} />
          <span className="hidden sm:inline">{getStatusLabel()}</span>
          <RefreshCw className={`w-3 h-3 ${isSyncing ? "animate-spin" : ""}`} />
        </button>

        {isDropdownOpen && (
          <div className="absolute right-0 top-9 z-50 w-84 p-4 bg-white dark:bg-slate-900 rounded-xl shadow-2xl border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200 text-xs">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800 mb-3">
              <div className="flex items-center gap-2 font-bold text-slate-900 dark:text-white">
                <Database className="w-4 h-4 text-emerald-500" />
                <span>Diagnóstico de Sincronização</span>
              </div>
              <button
                onClick={() => setIsDropdownOpen(false)}
                className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 text-base leading-none"
              >
                ×
              </button>
            </div>

            <div className="space-y-2 mb-4">
              <div className="flex justify-between items-center py-1 border-b border-slate-50 dark:border-slate-800/50">
                <span className="text-slate-500">Estado:</span>
                <span className="font-semibold uppercase tracking-wider">{syncState.status}</span>
              </div>
              <div className="flex justify-between items-center py-1 border-b border-slate-50 dark:border-slate-800/50">
                <span className="text-slate-500">UID Canónico:</span>
                <span
                  className="font-mono text-[10px] text-emerald-600 dark:text-emerald-400 truncate max-w-[170px]"
                  title={syncState.targetUid}
                >
                  {syncState.targetUid || user?.firebaseUid || "Nenhum"}
                </span>
              </div>
              <div className="flex justify-between items-center py-1 border-b border-slate-50 dark:border-slate-800/50">
                <span className="text-slate-500">Listeners Ativos:</span>
                <span className="font-bold text-slate-900 dark:text-white">
                  {syncState.activeListenersCount} coleções
                </span>
              </div>
              <div className="flex justify-between items-center py-1 border-b border-slate-50 dark:border-slate-800/50">
                <span className="text-slate-500">Outbox Pendente:</span>
                <span className="font-bold text-amber-600 dark:text-amber-400">
                  {syncState.pendingOutboxCount} itens
                </span>
              </div>
              {reconcileResult && (
                <div className="py-1">
                  <span className="text-slate-500 block mb-1">Resultado da Reconciliação:</span>
                  <p className="bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 p-2 rounded text-[11px] font-mono leading-relaxed max-h-20 overflow-y-auto">
                    {reconcileResult}
                  </p>
                </div>
              )}
            </div>

            <div className="space-y-2">
              <button
                onClick={handleManualReconciliation}
                disabled={isSyncing}
                className="w-full flex items-center justify-center gap-2 py-2 px-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-semibold shadow transition-all active:scale-98 disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? "animate-spin" : ""}`} />
                <span>
                  {isSyncing ? "A Reconciliar..." : "Forçar Sincronização / Reconciliação"}
                </span>
              </button>

              <button
                onClick={() => {
                  setIsDropdownOpen(false);
                  setIsModalOpen(true);
                }}
                className="w-full flex items-center justify-center gap-2 py-2 px-3 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 rounded-lg font-semibold transition-colors"
              >
                <ArrowDownUp className="w-3.5 h-3.5 text-blue-500" />
                <span>Abrir Diagnóstico Completo (Teste Fundamental)</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Full Diagnostic Modal */}
      <SyncDiagnosticModal isOpen={isModalOpen} onClose={() => setIsModalOpen(false)} user={user} />
    </>
  );
};

export default SyncStatusBadge;
