import { useMemo, useState } from "react";
import { motion, AnimatePresence } from "motion/react";
import {
  Bot,
  CheckCircle2,
  ChevronRight,
  Sparkles,
  ShieldCheck,
  TrendingUp,
  ChevronDown,
  ChevronUp,
  Info,
  Layers,
} from "lucide-react";
import { db, useLiveQuery } from "../db/db";
import { User } from "../types";
import { useActiveBanca } from "../hooks/useActiveBanca";
import { generateSmartAlerts, IMPORTANCE_CONFIG } from "../services/smartAlertsService";
import { formatCurrencyWithSymbol } from "../lib/country";

export default function SmartAlerts({
  user,
  onViewPlans,
  onNavigateTab,
}: {
  user?: User;
  onViewPlans?: () => void;
  onNavigateTab?: (tab: string) => void;
}) {
  const { filterByBanca, activeBanca, effectivePermissions } = useActiveBanca(user || null);
  const countryCode = user?.country || "MZ";
  const [showStrategicPanel, setShowStrategicPanel] = useState(false);

  const rawProducts = useLiveQuery(
    () => db.products.filter((p) => !(p as any).deleted).toArray(),
    [],
    undefined,
  );
  const rawSales = useLiveQuery(
    () => db.sales.filter((s) => !(s as any).deleted).toArray(),
    [],
    undefined,
  );
  const rawDebts = useLiveQuery(
    () => db.debts.filter((d) => !(d as any).deleted && d.status === "pending").toArray(),
    [],
    undefined,
  );
  const rawLogs = useLiveQuery(() => db.history.toArray(), [], undefined);

  const products = useMemo(
    () => (rawProducts ? filterByBanca(rawProducts) : []),
    [rawProducts, filterByBanca],
  );
  const sales = useMemo(() => (rawSales ? filterByBanca(rawSales) : []), [rawSales, filterByBanca]);
  const debts = useMemo(() => (rawDebts ? filterByBanca(rawDebts) : []), [rawDebts, filterByBanca]);
  const logs = useMemo(() => (rawLogs ? filterByBanca(rawLogs) : []), [rawLogs, filterByBanca]);

  const isLoading =
    rawProducts === undefined ||
    rawSales === undefined ||
    rawDebts === undefined ||
    rawLogs === undefined;

  const readNotificationIds = useMemo(() => new Set<string>(), []);

  const { alerts, summary, analysis } = useMemo(() => {
    if (isLoading) {
      return {
        alerts: [],
        summary: {
          total: 0,
          unread: 0,
          bomCount: 0,
          infoCount: 0,
          atencaoCount: 0,
          recomendacaoCount: 0,
          urgenteCount: 0,
          hasEnoughData: false,
        },
        analysis: undefined,
      };
    }

    return generateSmartAlerts({
      products,
      sales,
      debts,
      logs,
      user,
      permissions: effectivePermissions,
      activeBanca,
      readNotificationIds,
    });
  }, [
    isLoading,
    products,
    sales,
    debts,
    logs,
    user,
    effectivePermissions,
    activeBanca,
    readNotificationIds,
  ]);

  const handleAction = (tab?: string) => {
    if (tab === "configuracoes" && onViewPlans) {
      onViewPlans();
    } else if (tab && onNavigateTab) {
      onNavigateTab(tab);
    }
  };

  return (
    <div className="space-y-3 my-6" id="smart-alerts-panel">
      {/* HEADER DA IA ASSISTENTE */}
      <div className="flex items-center justify-between border-b border-neutral-100 pb-2">
        <div className="flex items-center space-x-2">
          <div className="p-1.5 rounded-lg bg-orange-100 text-[#F97316]">
            <Bot className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-xs font-black text-neutral-800 uppercase tracking-wider flex items-center space-x-1.5">
              <span>Assistente Inteligente da Banca</span>
              <Sparkles className="w-3 h-3 text-[#F97316]" />
            </h3>
            <p className="text-[10px] text-neutral-400 font-medium flex items-center space-x-1">
              <span>Análise contínua em tempo real</span>
              {analysis && (
                <>
                  <span>•</span>
                  <span className="text-[#F97316] font-bold">{analysis.maturity.levelLabel}</span>
                </>
              )}
            </p>
          </div>
        </div>

        {isLoading ? (
          <span className="text-[10px] text-neutral-400 font-bold animate-pulse">
            A analisar...
          </span>
        ) : summary.total > 0 ? (
          <span className="text-[10px] bg-orange-50 text-[#F97316] border border-orange-200/60 px-2.5 py-1 rounded-full font-extrabold">
            {summary.total} alert{summary.total > 1 ? "as" : "a"} ativo
            {summary.total > 1 ? "s" : ""}
          </span>
        ) : (
          <span className="text-[10px] text-emerald-600 font-bold flex items-center space-x-1 bg-emerald-50 px-2.5 py-1 rounded-full border border-emerald-100">
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>Tudo Em Ordem</span>
          </span>
        )}
      </div>

      {/* PAINEL DIDÁTICO: ESTRATÉGIA DAS 3 CATEGORIAS DE DINHEIRO */}
      {analysis && summary.hasEnoughData && (
        <div className="bg-white border border-neutral-200/80 rounded-2xl p-3 sm:p-4 shadow-2xs space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center space-x-2">
              <div className="p-1 rounded-md bg-neutral-100 text-neutral-700">
                <Layers className="w-3.5 h-3.5" />
              </div>
              <div>
                <h4 className="text-xs font-extrabold text-neutral-900 leading-tight">
                  Estratégia do Dinheiro da Caixa
                </h4>
                <p className="text-[10px] text-neutral-500">
                  Nunca misture vendas com lucro. Proteja primeiro a reposição.
                </p>
              </div>
            </div>

            <button
              onClick={() => setShowStrategicPanel((prev) => !prev)}
              className="text-[11px] font-bold text-[#F97316] hover:text-[#ea580c] flex items-center space-x-1 cursor-pointer"
            >
              <span>{showStrategicPanel ? "Ocultar" : "Como Separar"}</span>
              {showStrategicPanel ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </button>
          </div>

          {/* 3 CATEGORIAS EM CARTÕES COMPACTOS */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
            {/* Categoria 1: Reposição */}
            <div className="p-2.5 rounded-xl bg-orange-50/60 border border-orange-100/80 space-y-1">
              <div className="flex items-center justify-between text-[10px] font-bold text-orange-900">
                <span className="flex items-center space-x-1">
                  <span>📦 1. Reposição</span>
                </span>
                <span className="text-[9px] bg-orange-200/60 text-orange-800 px-1.5 py-0.2 rounded font-black">
                  INTOCÁVEL
                </span>
              </div>
              <div className="text-sm font-black text-orange-950">
                {formatCurrencyWithSymbol(analysis.categories.replacementCapital, countryCode)}
              </div>
              <p className="text-[9.5px] text-orange-800/80 leading-tight">
                Valor investido no stock ativo (preço de custo).
              </p>
            </div>

            {/* Categoria 2: Reserva e Dívidas */}
            <div className="p-2.5 rounded-xl bg-amber-50/60 border border-amber-100/80 space-y-1">
              <div className="flex items-center justify-between text-[10px] font-bold text-amber-900">
                <span className="flex items-center space-x-1">
                  <ShieldCheck className="w-3 h-3 text-amber-600" />
                  <span>2. Reserva & Fiados</span>
                </span>
                <span className="text-[9px] bg-amber-200/60 text-amber-800 px-1.5 py-0.2 rounded font-black">
                  SEGURANÇA
                </span>
              </div>
              <div className="text-sm font-black text-amber-950">
                {formatCurrencyWithSymbol(analysis.categories.pendingDebts, countryCode)}
              </div>
              <p className="text-[9.5px] text-amber-800/80 leading-tight">
                Valores de fiados pendentes por receber.
              </p>
            </div>

            {/* Categoria 3: Lucro Real Disponível */}
            <div className="p-2.5 rounded-xl bg-emerald-50/60 border border-emerald-100/80 space-y-1">
              <div className="flex items-center justify-between text-[10px] font-bold text-emerald-900">
                <span className="flex items-center space-x-1">
                  <TrendingUp className="w-3 h-3 text-emerald-600" />
                  <span>3. Lucro Real</span>
                </span>
                <span className="text-[9px] bg-emerald-200/60 text-emerald-800 px-1.5 py-0.2 rounded font-black">
                  DISPONÍVEL
                </span>
              </div>
              <div className="text-sm font-black text-emerald-950">
                {formatCurrencyWithSymbol(analysis.categories.availableProfit, countryCode)}
              </div>
              <p className="text-[9.5px] text-emerald-800/80 leading-tight">
                Lucro realizado ainda não retirado.
              </p>
            </div>
          </div>

          {/* RISCO DE FIADOS */}
          {(analysis.categories.debtRiskLevel === "alto" ||
            analysis.categories.debtRiskLevel === "critico") && (
            <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 text-[11px] text-red-800 leading-snug">
              <strong>
                {analysis.categories.debtRiskLevel === "critico" ? "🛑 Risco crítico: " : "⚠️ Risco alto: "}
              </strong>
              fiados equivalem a {Math.round(analysis.categories.debtRiskRatio * 100)}% do capital da
              banca. Não aceite mais fiado até os clientes reduzirem a dívida.
            </div>
          )}
          {analysis.categories.oldestDebtors.length > 0 && (
            <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-[11px] text-amber-900 space-y-1">
              <p className="font-bold">👀 Clientes há mais tempo sem pagar (cobre primeiro):</p>
              <ul className="space-y-0.5">
                {analysis.categories.oldestDebtors.map((d, i) => (
                  <li key={i} className="flex justify-between gap-2">
                    <span className="truncate">
                      {d.name} · {d.daysOpen} dia{d.daysOpen === 1 ? "" : "s"}
                      {d.overdue ? " · vencida" : ""}
                    </span>
                    <span className="font-bold shrink-0">
                      {formatCurrencyWithSymbol(d.remaining, countryCode)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* CONSELHO DE LUCRO */}
          <div className="p-2.5 rounded-xl bg-neutral-50 border border-neutral-200 text-[11px] text-neutral-700 space-y-1">
            <p className="font-bold text-neutral-900">
              {analysis.categories.trend === "crescer"
                ? "📈 A banca está a crescer"
                : analysis.categories.trend === "cair"
                  ? "📉 A banca está a cair"
                  : analysis.categories.trend === "estavel"
                    ? "➖ A banca está estável"
                    : "📊 Pouco histórico para tendência"}
              {" · "}Reinvestir {analysis.categories.reinvestPct}% / Retirar até{" "}
              {analysis.categories.withdrawPct}%
            </p>
            <p>{analysis.categories.reinvestmentGuidance}</p>
            {analysis.categories.trendReasons.length > 0 && (
              <ul className="list-disc pl-4 space-y-0.5 text-neutral-600">
                {analysis.categories.trendReasons.map((r, i) => (
                  <li key={i}>{r}</li>
                ))}
              </ul>
            )}
          </div>

          {/* DETALHAMENTO EXPANSÍVEL DA ESTRATÉGIA */}
          <AnimatePresence>
            {showStrategicPanel && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: "auto" }}
                exit={{ opacity: 0, height: 0 }}
                className="pt-2 border-t border-neutral-100 space-y-2 text-xs overflow-hidden"
              >
                <div className="bg-neutral-50 rounded-xl p-3 space-y-2 border border-neutral-100">
                  <div className="flex items-start space-x-2">
                    <Info className="w-4 h-4 text-[#F97316] shrink-0 mt-0.5" />
                    <div className="space-y-1 text-[11px] text-neutral-700">
                      <p className="font-bold text-neutral-900">
                        Como fazer o seu negócio crescer de forma sustentável:
                      </p>
                      <p>
                        <strong>1. Proteja o Capital de Reposição:</strong> Nunca use o valor de
                        custo dos produtos para despesas pessoais. Se retirar o dinheiro da
                        reposição, a banca ficará sem produtos para vender amanhã.
                      </p>
                      <p>
                        <strong>2. Reserva de Caixa:</strong> Mantenha uma reserva para cobrir dias
                        fracos e imprevistos antes de fazer grandes levantamentos.
                      </p>
                      <p>
                        <strong>
                          3. Reinvestimento do Lucro (
                          {analysis.reinvestmentRate
                            ? `${Math.round(analysis.reinvestmentRate * 100)}%`
                            : "Prudente"}
                          ):
                        </strong>{" "}
                        {analysis.categories.reinvestmentGuidance}
                      </p>
                    </div>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      )}

      {/* LISTA DE ALERTAS E RECOMENDAÇÕES */}
      {isLoading ? (
        <div className="h-12 bg-neutral-100/70 rounded-xl animate-pulse border border-neutral-100"></div>
      ) : alerts.length > 0 ? (
        <div className="space-y-2">
          {alerts.map((alert) => {
            const config = IMPORTANCE_CONFIG[alert.importance];
            return (
              <motion.div
                initial={{ opacity: 0, y: 3 }}
                animate={{ opacity: 1, y: 0 }}
                key={alert.id}
                className={`p-3 rounded-xl border ${config.borderColor} transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-2 relative overflow-hidden`}
              >
                <div className="flex items-start space-x-2.5 min-w-0 flex-1">
                  <span
                    className={`text-[9px] font-black uppercase tracking-wider px-1.5 py-0.5 rounded border shrink-0 mt-0.5 ${config.badgeBg} ${config.badgeText}`}
                  >
                    {config.label}
                  </span>
                  <div className="min-w-0 flex-1">
                    <h4 className="text-xs font-bold text-neutral-900 leading-snug">
                      {alert.title}
                    </h4>
                    <p className="text-[11px] text-neutral-600 leading-snug mt-0.5">
                      {alert.explanation}
                    </p>
                  </div>
                </div>

                {alert.actionTab && (
                  <button
                    onClick={() => handleAction(alert.actionTab)}
                    className="self-end sm:self-center shrink-0 px-2.5 py-1 bg-white hover:bg-neutral-50 text-[11px] font-bold text-[#F97316] hover:text-[#ea580c] border border-orange-200/80 rounded-lg flex items-center space-x-1 cursor-pointer transition-all shadow-2xs active:scale-95"
                  >
                    <span>{alert.actionLabel || "Ver Detalhes"}</span>
                    <ChevronRight className="w-3 h-3" />
                  </button>
                )}
              </motion.div>
            );
          })}
        </div>
      ) : (
        <div className="bg-emerald-50/50 border border-emerald-100 rounded-xl p-3 flex items-center space-x-2.5 text-emerald-800 text-xs font-bold">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <div className="flex-1 min-w-0">
            <span className="font-extrabold text-xs">Situação Normal: </span>
            <span className="text-[11px] font-medium text-emerald-700/80">
              Nenhum alerta crítico ou pendência detetada na sua banca.
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
