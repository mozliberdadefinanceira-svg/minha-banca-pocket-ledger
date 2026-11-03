import React, { useState } from "react";
import {
  Activity,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Server,
  HardDrive,
  Copy,
  Check,
  Trash2,
  Filter,
  Download,
  ChevronDown,
  ChevronUp,
  Radio,
} from "lucide-react";
import { useLiveQuery, db as dexieDb } from "../db/db";
import { safeFormatDateTime } from "../lib/dateUtils";
import {
  clearSyncLogs,
  generateDiagnosticExportText,
  exportSyncLogsAsJson,
} from "../services/syncLogService";
import { SyncLogEntry, SyncLogCategory, SyncLogStatus } from "../types";

interface SyncDiagnosticsLogViewerProps {
  targetUid?: string;
}

export const SyncDiagnosticsLogViewer: React.FC<SyncDiagnosticsLogViewerProps> = ({
  targetUid,
}) => {
  const [filterCategory, setFilterCategory] = useState<"all" | SyncLogCategory>("all");
  const [filterStatus, setFilterStatus] = useState<"all" | SyncLogStatus>("all");
  const [isCopied, setIsCopied] = useState(false);
  const [isClearing, setIsClearing] = useState(false);
  const [expandedLogId, setExpandedLogId] = useState<number | null>(null);

  // Live Query from IndexedDB (Dexie)
  const logs = useLiveQuery(
    async () => {
      try {
        if (!dexieDb.syncLogs) return [];
        return await dexieDb.syncLogs.orderBy("timestamp").reverse().limit(150).toArray();
      } catch (e) {
        console.warn("Failed to query syncLogs:", e);
        return [];
      }
    },
    [],
    [] as SyncLogEntry[],
  );

  // Filter logs locally for instantaneous UI responsiveness
  const filteredLogs = logs.filter((log) => {
    if (filterCategory !== "all" && log.category !== filterCategory) return false;
    if (filterStatus !== "all" && log.status !== filterStatus) return false;
    return true;
  });

  // Calculate live stats
  const totalLogs = logs.length;
  const errorLogs = logs.filter((l) => l.status === "error").length;
  const serverSnapshots = logs.filter(
    (l) => l.category === "snapshot" && l.origin === "server",
  ).length;
  const cacheSnapshots = logs.filter(
    (l) => l.category === "snapshot" && l.origin === "cache",
  ).length;
  const syncedOutbox = logs.filter((l) => l.outboxState === "SYNCED").length;
  const pendingOutbox = logs.filter(
    (l) => l.outboxState === "PENDING" || l.outboxState === "IN_FLIGHT",
  ).length;

  const handleCopyReport = async () => {
    try {
      const text = await generateDiagnosticExportText(targetUid);
      if (navigator.clipboard) {
        await navigator.clipboard.writeText(text);
        setIsCopied(true);
        setTimeout(() => setIsCopied(false), 2500);
      }
    } catch (err) {
      console.error("Failed to copy report:", err);
    }
  };

  const handleDownloadJson = async () => {
    try {
      const json = await exportSyncLogsAsJson();
      const blob = new Blob([json], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `minhabanca-synclogs-${Date.now()}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      console.error("Failed to export JSON:", err);
    }
  };

  const handleClear = async () => {
    if (
      window.confirm("Tem certeza que deseja limpar o histórico local de logs de sincronização?")
    ) {
      setIsClearing(true);
      await clearSyncLogs();
      setIsClearing(false);
    }
  };

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4 shadow-sm">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
        <div className="flex items-center space-x-2.5">
          <div className="p-2 bg-indigo-50 text-indigo-600 rounded-lg">
            <Activity className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-slate-800">
              Diagnóstico de Sincronização em Tempo Real (IndexedDB)
            </h3>
            <p className="text-xs text-slate-500">
              Registros persistentes da Outbox local e respostas do Firestore (Cache vs Nuvem)
            </p>
          </div>
        </div>

        {/* Diagnostic Actions */}
        <div className="flex items-center space-x-2">
          <button
            onClick={handleCopyReport}
            className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-semibold flex items-center space-x-1.5 transition-colors cursor-pointer"
            title="Copiar relatório comparativo para envio ou diagnóstico"
          >
            {isCopied ? (
              <Check className="w-3.5 h-3.5 text-emerald-600" />
            ) : (
              <Copy className="w-3.5 h-3.5" />
            )}
            <span>{isCopied ? "Copiado!" : "Copiar Relatório"}</span>
          </button>
          <button
            onClick={handleDownloadJson}
            className="p-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs transition-colors cursor-pointer"
            title="Descarregar logs em formato JSON"
          >
            <Download className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={handleClear}
            disabled={isClearing || totalLogs === 0}
            className="p-1.5 bg-slate-100 hover:bg-red-50 hover:text-red-600 text-slate-500 rounded-lg text-xs transition-colors disabled:opacity-40 cursor-pointer"
            title="Limpar logs locais"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Summary Stat Badges */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
        <div className="p-2.5 bg-slate-50 rounded-lg border border-slate-100">
          <span className="text-[11px] text-slate-500 font-medium block">Origem Snapshots</span>
          <div className="flex items-center space-x-2 mt-1">
            <span className="inline-flex items-center text-emerald-700 font-bold">
              <Server className="w-3 h-3 mr-1" />
              {serverSnapshots} Nuvem
            </span>
            <span className="text-slate-300">|</span>
            <span className="inline-flex items-center text-amber-700 font-semibold">
              <HardDrive className="w-3 h-3 mr-1" />
              {cacheSnapshots} Cache
            </span>
          </div>
        </div>

        <div className="p-2.5 bg-slate-50 rounded-lg border border-slate-100">
          <span className="text-[11px] text-slate-500 font-medium block">Fila Outbox Local</span>
          <div className="flex items-center space-x-2 mt-1">
            <span className="text-emerald-700 font-bold">{syncedOutbox} Enviadas</span>
            {pendingOutbox > 0 && (
              <>
                <span className="text-slate-300">|</span>
                <span className="text-blue-600 font-bold animate-pulse">{pendingOutbox} Fila</span>
              </>
            )}
          </div>
        </div>

        <div className="p-2.5 bg-slate-50 rounded-lg border border-slate-100">
          <span className="text-[11px] text-slate-500 font-medium block">Falhas / Conflitos</span>
          <div className="mt-1">
            <span className={`font-bold ${errorLogs > 0 ? "text-red-600" : "text-slate-700"}`}>
              {errorLogs} {errorLogs === 1 ? "erro registrado" : "erros registrados"}
            </span>
          </div>
        </div>

        <div className="p-2.5 bg-slate-50 rounded-lg border border-slate-100">
          <span className="text-[11px] text-slate-500 font-medium block">Eventos Registados</span>
          <div className="mt-1 font-bold text-slate-800">{totalLogs} no IndexedDB</div>
        </div>
      </div>

      {/* Filter Chips */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-semibold text-slate-400 mr-1 flex items-center">
            <Filter className="w-3 h-3 mr-1" /> Categoria:
          </span>
          {(["all", "outbox", "write", "snapshot", "pull"] as const).map((cat) => (
            <button
              key={cat}
              onClick={() => setFilterCategory(cat)}
              className={`px-2 py-0.5 rounded text-[11px] font-medium transition-colors cursor-pointer ${
                filterCategory === cat
                  ? "bg-indigo-600 text-white shadow-xs"
                  : "bg-slate-100 text-slate-600 hover:bg-slate-200"
              }`}
            >
              {cat === "all"
                ? "Todas"
                : cat === "outbox"
                  ? "Outbox"
                  : cat === "write"
                    ? "Escritas Nuvem"
                    : cat === "snapshot"
                      ? "Snapshots"
                      : "Pulls"}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5">
          <span className="text-[11px] font-semibold text-slate-400 mr-1">Status:</span>
          {(["all", "success", "error", "info"] as const).map((st) => (
            <button
              key={st}
              onClick={() => setFilterStatus(st)}
              className={`px-2 py-0.5 rounded text-[11px] font-medium transition-colors cursor-pointer ${
                filterStatus === st
                  ? "bg-slate-800 text-white"
                  : "bg-slate-100 text-slate-600 hover:bg-slate-200"
              }`}
            >
              {st === "all"
                ? "Todos"
                : st === "success"
                  ? "Sucesso"
                  : st === "error"
                    ? "Erros"
                    : "Info"}
            </button>
          ))}
        </div>
      </div>

      {/* Logs Feed */}
      <div className="border border-slate-200 rounded-lg overflow-hidden bg-slate-50/50">
        {filteredLogs.length === 0 ? (
          <div className="p-8 text-center text-slate-400 text-xs">
            Nenhum evento registrado com os filtros selecionados.
          </div>
        ) : (
          <div className="divide-y divide-slate-200 max-h-80 overflow-y-auto font-mono text-[11px]">
            {filteredLogs.map((log) => {
              const isExpanded = expandedLogId === log.id;
              const dateStr =
                safeFormatDateTime(log.timestamp, "pt-PT") ||
                new Date(log.timestamp).toLocaleTimeString();

              return (
                <div
                  key={log.id || `${log.timestamp}-${log.docId}`}
                  className={`p-2.5 hover:bg-white transition-colors cursor-pointer ${
                    log.status === "error" ? "bg-red-50/40" : ""
                  }`}
                  onClick={() => setExpandedLogId(isExpanded ? null : log.id || 0)}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start space-x-2">
                      {/* Status Icon */}
                      <span className="shrink-0 mt-0.5">
                        {log.status === "success" && (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                        )}
                        {log.status === "error" && <XCircle className="w-3.5 h-3.5 text-red-600" />}
                        {log.status === "warning" && (
                          <AlertTriangle className="w-3.5 h-3.5 text-amber-500" />
                        )}
                        {log.status === "info" && <Radio className="w-3.5 h-3.5 text-blue-500" />}
                      </span>

                      {/* Origin Badge */}
                      {log.origin && (
                        <span
                          className={`px-1.5 py-0.2 rounded text-[9px] font-bold uppercase tracking-wider shrink-0 ${
                            log.origin === "server"
                              ? "bg-emerald-100 text-emerald-800"
                              : log.origin === "cache"
                                ? "bg-amber-100 text-amber-800"
                                : "bg-slate-200 text-slate-700"
                          }`}
                        >
                          {log.origin}
                        </span>
                      )}

                      {/* Outbox State Badge if present */}
                      {log.outboxState && (
                        <span
                          className={`px-1.5 py-0.2 rounded text-[9px] font-bold uppercase shrink-0 ${
                            log.outboxState === "SYNCED"
                              ? "bg-emerald-100 text-emerald-800"
                              : log.outboxState === "PENDING" || log.outboxState === "IN_FLIGHT"
                                ? "bg-blue-100 text-blue-800"
                                : "bg-red-100 text-red-800"
                          }`}
                        >
                          {log.outboxState}
                        </span>
                      )}

                      {/* Collection & ID Tag */}
                      {log.collectionName && (
                        <span className="text-slate-600 font-bold shrink-0">
                          [{log.collectionName}
                          {log.docId ? `/${log.docId}` : ""}]
                        </span>
                      )}

                      {/* Summary Message */}
                      <span className="text-slate-800 font-sans break-all line-clamp-1">
                        {log.details || log.error}
                      </span>
                    </div>

                    {/* Timestamp & Latency */}
                    <div className="flex items-center space-x-1.5 text-[10px] text-slate-400 shrink-0">
                      {log.durationMs !== undefined && (
                        <span className="text-slate-500 font-bold">{log.durationMs}ms</span>
                      )}
                      <span>{dateStr.split(" ")[1] || dateStr}</span>
                      {isExpanded ? (
                        <ChevronUp className="w-3 h-3" />
                      ) : (
                        <ChevronDown className="w-3 h-3" />
                      )}
                    </div>
                  </div>

                  {/* Expanded Detail Panel */}
                  {isExpanded && (
                    <div className="mt-2.5 pt-2 border-t border-slate-200/70 text-[10px] space-y-1 text-slate-600 bg-white/60 p-2 rounded">
                      <div className="grid grid-cols-2 gap-x-4 gap-y-1">
                        <div>
                          <strong className="text-slate-700">Timestamp:</strong> {dateStr}
                        </div>
                        <div>
                          <strong className="text-slate-700">Tipo de Evento:</strong> {log.type}
                        </div>
                        {log.operation && (
                          <div>
                            <strong className="text-slate-700">Operação:</strong> {log.operation}
                          </div>
                        )}
                        {log.hasPendingWrites !== undefined && (
                          <div>
                            <strong className="text-slate-700">Escritas Pendentes:</strong>{" "}
                            <span
                              className={
                                log.hasPendingWrites ? "text-amber-600 font-bold" : "text-slate-600"
                              }
                            >
                              {log.hasPendingWrites ? "Sim (SDK Firestore local)" : "Não"}
                            </span>
                          </div>
                        )}
                        {log.itemCount !== undefined && (
                          <div>
                            <strong className="text-slate-700">Quantidade Docs:</strong>{" "}
                            {log.itemCount}
                          </div>
                        )}
                        {log.targetUid && (
                          <div>
                            <strong className="text-slate-700">Target UID:</strong> {log.targetUid}
                          </div>
                        )}
                        {log.bancaId && (
                          <div>
                            <strong className="text-slate-700">Banca:</strong> {log.bancaId}
                          </div>
                        )}
                      </div>

                      {log.error && (
                        <div className="mt-1 p-1.5 bg-red-50 text-red-700 rounded border border-red-100 font-mono break-all">
                          <strong>Erro:</strong> {log.error}{" "}
                          {log.errorCode ? `(${log.errorCode})` : ""}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Footer Info */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between text-[11px] text-slate-500 gap-2">
        <span>
          💡 <strong>Dica de Diagnóstico:</strong> Compare os relatórios entre dois dispositivos
          para verificar se ambos estão a ler do <code>[SERVER]</code> e a enviar com sucesso (
          <code>SYNCED</code>).
        </span>
        <span className="text-slate-400 shrink-0">Limite: últimos 150 eventos</span>
      </div>
    </div>
  );
};
