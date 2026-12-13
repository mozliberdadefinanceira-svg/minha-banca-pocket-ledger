import React, { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { executeBidirectionalReconciliation } from "../services/reconciliationService";
import { getSyncState, SyncStateDetail } from "../services/syncState";
import { resetQuotaSuppression } from "../firebase";

export const SyncStatusBadge: React.FC = () => {
  const [syncState, setSyncState] = useState<SyncStateDetail>(getSyncState());
  const [isSyncing, setIsSyncing] = useState(false);
  const [feedback, setFeedback] = useState("Sincronizar agora");

  useEffect(() => {
    const handleStateChange = (event: Event) => {
      const detail = (event as CustomEvent<Partial<SyncStateDetail>>).detail;
      if (detail) setSyncState((previous) => ({ ...previous, ...detail }));
    };
    window.addEventListener("minha_banca_sync_state_changed", handleStateChange);
    window.addEventListener("minha_banca_data_reconciled", handleStateChange);
    return () => {
      window.removeEventListener("minha_banca_sync_state_changed", handleStateChange);
      window.removeEventListener("minha_banca_data_reconciled", handleStateChange);
    };
  }, []);

  const handleManualReconciliation = async () => {
    if (isSyncing) return;
    setIsSyncing(true);
    setFeedback("A sincronizar...");
    resetQuotaSuppression();
    try {
      const result = await executeBidirectionalReconciliation((message) => setFeedback(message));
      setFeedback(result.message);
    } catch (error: any) {
      setFeedback(`Erro: ${error?.message || error}`);
    } finally {
      setIsSyncing(false);
    }
  };

  const statusStyle = ({
    connected: "bg-emerald-500/10 text-emerald-600 border-emerald-500/20",
    connecting: "bg-amber-500/10 text-amber-600 border-amber-500/20",
    quota_blocked: "bg-rose-500/10 text-rose-600 border-rose-500/20",
    offline: "bg-slate-500/10 text-slate-600 border-slate-500/20",
    error: "bg-rose-500/10 text-rose-600 border-rose-500/20",
  } as Record<string, string>)[syncState.status] || "bg-blue-500/10 text-blue-600 border-blue-500/20";

  const statusLabel = ({
    connected: "Sync activo",
    connecting: "A ligar...",
    waiting_auth: "Aguardando auth",
    waiting_business: "Aguardando banca",
    quota_blocked: "Quota temporária",
    offline: "Offline",
    error: "Erro no sync",
  } as Record<string, string>)[syncState.status] || "A inicializar";

  return (
    <button
      type="button"
      onClick={handleManualReconciliation}
      disabled={isSyncing}
      className={`flex items-center gap-2 rounded-full border px-2.5 py-1 text-xs font-medium transition-all hover:scale-105 active:scale-95 disabled:opacity-70 ${statusStyle}`}
      title={feedback}
      aria-label={`${statusLabel}. ${feedback}`}
    >
      <RefreshCw className={`h-3 w-3 ${isSyncing ? "animate-spin" : ""}`} />
      <span className="hidden sm:inline">{isSyncing ? "A sincronizar..." : statusLabel}</span>
    </button>
  );
};

export default SyncStatusBadge;
