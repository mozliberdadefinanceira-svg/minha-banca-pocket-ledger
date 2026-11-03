import { User } from "../types";
import {
  getSubscriptionDetails,
  getCountryPlans,
  getPlanDetails,
} from "../services/subscriptionUtils";
import { isAdmin } from "../services/subscriptionService";
import { getCancellationNotice } from "../services/accessControl";
import { formatCurrencyWithSymbol } from "../lib/country";
import { safeParseDate, safeFormatDate } from "../lib/dateUtils";
import { temporaryAccess } from "../lib/manualPayment";
import { PendingReviewBanner, formatCountdownTime } from "./PendingReviewBanner";
import {
  CheckCircle,
  Clock,
  Store,
  Users,
  Sparkles,
  ArrowRight,
  AlertTriangle,
} from "lucide-react";

interface PlanSubscriptionSectionProps {
  user: User;
  onSelectPlan: (planId: string) => void;
  compact?: boolean;
}

export default function PlanSubscriptionSection({
  user,
  onSelectPlan,
}: PlanSubscriptionSectionProps) {
  const country = user.country || "MZ";
  const isPendingReview = user.paymentStatus === "pending_review" || temporaryAccess(user);
  const subDetails = getSubscriptionDetails(user);
  const isActive = subDetails.isActive;

  const expDate = isPendingReview
    ? safeParseDate(user.temporaryAccessExpiresAt)
    : safeParseDate(user.subscriptionExpiresAt);
  const startDate = safeParseDate(
    user.subscriptionStartedAt || user.temporaryAccessStartedAt,
  );
  const daysRemaining = expDate
    ? Math.ceil((expDate.getTime() - Date.now()) / (1000 * 60 * 60 * 24))
    : 0;
  const hasEverHadPlan = Boolean(
    user.subscriptionExpiresAt || user.subscriptionPlan || user.temporaryPlan,
  );

  const availablePlans = getCountryPlans(country);
  const currentPlanId = isPendingReview
    ? user.temporaryPlan || user.subscriptionPlan
    : user.subscriptionPlan;

  return (
    <div className="space-y-6 animate-fade-in">
      {/* 1. CURRENT PLAN & STATUS CARD */}
      <div className="bg-white border border-neutral-200 rounded-2xl p-5 shadow-xs relative overflow-hidden">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-neutral-100">
          <div>
            <span className="text-[10px] font-black uppercase tracking-wider text-neutral-400 block mb-1">
              Plano e Assinatura Atual
            </span>
            <div className="flex flex-wrap items-center gap-2.5">
              <h3 className="text-lg font-black text-neutral-900">
                {currentPlanId
                  ? getPlanDetails(currentPlanId).name
                  : isAdmin(user)
                    ? "Administrador"
                    : "Nenhum Plano Ativo"}
              </h3>

              {isPendingReview ? (
                <span className="px-2.5 py-0.5 bg-amber-100 text-amber-900 text-[10px] font-black uppercase rounded-full border border-amber-300 flex items-center gap-1.5 animate-pulse">
                  <Clock className="w-3 h-3 text-amber-600 shrink-0" />
                  Aguardando aprovação do administrador
                </span>
              ) : !isAdmin(user) && getCancellationNotice(user).isCancelled ? (
                <span className="px-2.5 py-0.5 bg-red-100 text-red-800 text-[10px] font-black uppercase rounded-full border border-red-200 flex items-center gap-1 font-bold">
                  <span className="w-1.5 h-1.5 rounded-full bg-red-600"></span>
                  Cancelada
                </span>
              ) : isActive || isAdmin(user) ? (
                <span className="px-2.5 py-0.5 bg-emerald-100 text-emerald-800 text-[10px] font-black uppercase rounded-full border border-emerald-200 flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-600 animate-pulse"></span>
                  Ativo
                </span>
              ) : hasEverHadPlan ? (
                <span className="px-2.5 py-0.5 bg-red-100 text-red-800 text-[10px] font-black uppercase rounded-full border border-red-200">
                  Expirado
                </span>
              ) : (
                <span className="px-2.5 py-0.5 bg-neutral-100 text-neutral-600 text-[10px] font-black uppercase rounded-full border border-neutral-200">
                  Nenhum plano activo
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center space-x-2">
            <button
              type="button"
              onClick={() => onSelectPlan(currentPlanId || "anual")}
              className={`px-4 py-2 rounded-xl text-xs font-black uppercase transition-all shadow-sm active:scale-95 flex items-center space-x-1.5 cursor-pointer ${
                isPendingReview
                  ? "bg-amber-500 hover:bg-amber-600 text-white"
                  : "bg-[#F97316] hover:bg-[#EA580C] text-white shadow-orange-500/20"
              }`}
            >
              <Sparkles className="w-3.5 h-3.5 text-amber-100" />
              <span>
                {isPendingReview
                  ? "Ver Status do Comprovativo"
                  : isActive
                    ? "Renovar / Upgrade"
                    : "Ativar Plano Agora"}
              </span>
            </button>
          </div>
        </div>

        {/* DETAILS GRID */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-4 text-xs">
          <div>
            <span className="text-[10px] text-neutral-400 font-bold uppercase block mb-0.5">
              Início da Assinatura
            </span>
            <span className="font-bold text-neutral-800">
              {safeFormatDate(startDate, "pt-PT") || "--"}
            </span>
          </div>
          <div>
            <span className="text-[10px] text-neutral-400 font-bold uppercase block mb-0.5">
              {isPendingReview ? "Expiração Temporária" : "Data de Expiração"}
            </span>
            <span className="font-bold text-neutral-800">
              {safeFormatDate(expDate, "pt-PT") || "--"}
            </span>
          </div>
          <div>
            <span className="text-[10px] text-neutral-400 font-bold uppercase block mb-0.5">
              Estado do Acesso
            </span>
            <span
              className={`font-black ${
                isPendingReview
                  ? "text-amber-700"
                  : isActive
                    ? "text-emerald-700"
                    : "text-neutral-500"
              }`}
            >
              {isPendingReview
                ? "Acesso Temporário de 24h (Em revisão)"
                : isActive && expDate
                  ? `Ativo até ${safeFormatDate(expDate, "pt-PT")}`
                  : hasEverHadPlan
                    ? "Acesso suspenso"
                    : "Sem plano ativo"}
            </span>
          </div>
          <div>
            <span className="text-[10px] text-neutral-400 font-bold uppercase block mb-0.5">
              {isPendingReview ? "Tempo Restante" : "Dias Restantes"}
            </span>
            <span
              className={`font-black uppercase ${
                isPendingReview
                  ? "text-amber-600 font-mono"
                  : daysRemaining > 0 && daysRemaining <= 7
                    ? "text-red-600"
                    : daysRemaining > 7
                      ? "text-orange-600"
                      : "text-neutral-400"
              }`}
            >
              {isPendingReview
                ? formatCountdownTime(user.temporaryAccessExpiresAt)
                : daysRemaining > 0
                  ? `${daysRemaining} dia${daysRemaining !== 1 ? "s" : ""}`
                  : "--"}
            </span>
          </div>
        </div>

        {/* PENDING REVIEW BANNER */}
        {isPendingReview && (
          <div className="mt-4">
            <PendingReviewBanner
              user={user}
              onViewPlans={() => onSelectPlan(currentPlanId || "anual")}
            />
          </div>
        )}

        {/* SMART WARNING BANNER FOR EXPIRING / NO PLAN */}
        {!isPendingReview && isActive && daysRemaining > 0 && daysRemaining <= 15 && (
          <div className="mt-4 p-3 bg-amber-50 border border-amber-200 rounded-xl flex items-center space-x-3 text-amber-900 text-xs">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            <div className="flex-1">
              <p className="font-bold">
                Seu plano termina em {daysRemaining} dia{daysRemaining !== 1 ? "s" : ""}. Renove
                agora para continuar a utilizar todas as funções sem interrupções.
              </p>
            </div>
            <button
              onClick={() => onSelectPlan(currentPlanId || "anual")}
              className="px-3 py-1 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-[10px] font-black uppercase cursor-pointer shrink-0"
            >
              Renovar
            </button>
          </div>
        )}

        {/* CANCELLATION NOTICE BANNER */}
        {!isPendingReview && !isAdmin(user) && getCancellationNotice(user).isCancelled && (
          <div className="mt-4 p-4 bg-red-50 border border-red-200 rounded-2xl text-red-900 text-xs space-y-2.5">
            <div className="flex items-center space-x-2 font-black text-red-700">
              <AlertTriangle className="w-4 h-4 shrink-0 text-red-600" />
              <span>A sua assinatura foi cancelada pelo administrador.</span>
            </div>
            <div className="bg-white/90 p-3 rounded-xl border border-red-100 text-neutral-800 space-y-1">
              <strong className="text-[10px] uppercase font-bold text-neutral-400 block">
                Motivo:
              </strong>
              <p className="font-semibold text-xs leading-relaxed">
                {getCancellationNotice(user).reason ||
                  user.lastCancellationReason ||
                  "Não foi possível confirmar o recebimento do pagamento correspondente a esta assinatura. Por esse motivo, a assinatura foi cancelada."}
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-neutral-500">
              {user.lastCancelledAt && (
                <span className="font-mono text-[10px]">
                  Data: {safeFormatDate(user.lastCancelledAt, "pt-PT")}
                </span>
              )}
              <button
                onClick={() => onSelectPlan(currentPlanId || "anual")}
                className="px-4 py-2 bg-[#F97316] hover:bg-[#EA580C] text-white rounded-xl text-xs font-black uppercase tracking-wider cursor-pointer transition-all shadow-sm"
              >
                Contratar Novo Plano
              </button>
            </div>
          </div>
        )}

        {!isPendingReview &&
          !isActive &&
          !isAdmin(user) &&
          !hasEverHadPlan &&
          !getCancellationNotice(user).isCancelled && (
            <div className="mt-4 p-3 bg-blue-50 border border-blue-200 rounded-xl flex items-center space-x-3 text-blue-900 text-xs">
              <Clock className="w-4 h-4 text-blue-600 shrink-0" />
              <p className="font-medium">
                Sua conta não possui plano activo. Active um plano para utilizar todas as funções
                comerciais e gerir as suas bancas.
              </p>
            </div>
          )}
      </div>

      {/* 2. AVAILABLE PLANS AREA */}
      <div>
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h4 className="text-base font-black text-neutral-900">
              Planos e Assinaturas Disponíveis ({country === "BR" ? "Brasil 🇧🇷" : "Moçambique 🇲🇿"})
            </h4>
            <p className="text-xs text-neutral-500 mt-0.5">
              Escolha a duração ideal para a sua banca. Todos os planos dão acesso completo ao
              sistema.
            </p>
          </div>
        </div>

        {isPendingReview && (
          <div className="mb-4 p-4 bg-amber-50 border border-amber-200/80 rounded-2xl text-amber-900 text-xs flex items-center space-x-3">
            <Clock className="w-5 h-5 text-amber-600 shrink-0 animate-pulse" />
            <div>
              <p className="font-bold">Comprovativo enviado e aguardando aprovação</p>
              <p className="text-amber-800 text-[11px] mt-0.5">
                Não é necessário selecionar outro plano. O seu comprovativo já está registado e a ser verificado pelo administrador.
              </p>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {availablePlans.map((plan) => {
            const isCurrent = currentPlanId === plan.id;
            const isHighlighted = plan.isRecommended || plan.isBestValue;

            return (
              <div
                key={plan.id}
                className={`bg-white rounded-2xl p-5 border transition-all flex flex-col justify-between relative shadow-xs hover:shadow-md ${
                  isHighlighted
                    ? "border-2 border-[#F97316] ring-1 ring-[#F97316]/20"
                    : isCurrent
                      ? "border-2 border-amber-500 bg-amber-50/20"
                      : "border-neutral-200 hover:border-neutral-300"
                }`}
              >
                {plan.highlightBadge && (
                  <div
                    className={`absolute -top-3 right-4 ${plan.highlightBadgeClass || "bg-[#F97316] text-white"} text-[9px] font-black uppercase tracking-wider px-2.5 py-0.5 rounded-full shadow-xs`}
                  >
                    {plan.highlightBadge}
                  </div>
                )}

                {isCurrent && (
                  <div className="absolute -top-3 left-4 bg-amber-600 text-white text-[9px] font-black uppercase tracking-wider px-2.5 py-0.5 rounded-full shadow-xs flex items-center gap-1">
                    <Clock className="w-3 h-3" />
                    {isPendingReview ? "Plano Enviado para Análise" : "Plano Atual"}
                  </div>
                )}

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <h5 className="text-base font-black text-neutral-900">{plan.name}</h5>
                    <span className="px-2 py-0.5 bg-neutral-100 text-neutral-700 text-[10px] font-bold rounded-lg">
                      {plan.durationLabel}
                    </span>
                  </div>

                  <p className="text-xs text-neutral-500 mb-3">{plan.description}</p>

                  <div className="my-3 py-3 border-y border-neutral-100">
                    <div className="flex items-baseline space-x-1">
                      <span className="text-2xl font-black text-neutral-900">
                        {formatCurrencyWithSymbol(plan.price, country)}
                      </span>
                      <span className="text-[11px] text-neutral-400 font-bold">
                        / {plan.durationMonths} meses
                      </span>
                    </div>
                  </div>

                  <ul className="space-y-2 my-3 text-xs text-neutral-700">
                    <li className="flex items-center space-x-2 font-medium">
                      <Store className="w-3.5 h-3.5 text-[#F97316] shrink-0" />
                      <span>
                        {plan.maxBancas === 1
                          ? "1 Banca de Vendas"
                          : `Até ${plan.maxBancas} Bancas de Vendas`}
                      </span>
                    </li>
                    <li className="flex items-center space-x-2 font-medium">
                      <Users className="w-3.5 h-3.5 text-[#F97316] shrink-0" />
                      <span>
                        {plan.maxMembers === 0
                          ? "Sem membros adicionais"
                          : `Até ${plan.maxMembers} membros na equipe`}
                      </span>
                    </li>
                    {plan.features.slice(2).map((feat, idx) => (
                      <li key={idx} className="flex items-center space-x-2 text-neutral-600">
                        <CheckCircle className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                        <span>{feat}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="mt-4 pt-3 border-t border-neutral-100">
                  <button
                    type="button"
                    onClick={() => onSelectPlan(plan.id)}
                    disabled={isPendingReview}
                    className={`w-full py-2.5 px-4 rounded-xl text-xs font-black uppercase tracking-wider transition-all flex items-center justify-center space-x-2 ${
                      isPendingReview
                        ? "bg-neutral-200 text-neutral-500 cursor-not-allowed"
                        : isCurrent
                          ? "bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm cursor-pointer active:scale-98"
                          : isHighlighted
                            ? "bg-[#F97316] hover:bg-[#EA580C] text-white shadow-sm cursor-pointer active:scale-98"
                            : "bg-neutral-900 hover:bg-neutral-800 text-white cursor-pointer active:scale-98"
                    }`}
                  >
                    <span>
                      {isPendingReview
                        ? "Comprovativo em Análise"
                        : isCurrent
                          ? "Continuar com este plano"
                          : "Escolher este plano"}
                    </span>
                    {!isPendingReview && <ArrowRight className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* LILAS PREVIEW INFO BOX IN PLAN SECTION */}
      <div className="p-4 bg-gradient-to-r from-purple-50 via-indigo-50 to-purple-50 border border-purple-200/80 rounded-2xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs text-purple-900 shadow-xs">
        <div className="flex items-center space-x-3">
          <div className="p-2 bg-purple-100 text-purple-600 rounded-xl shrink-0">
            <Sparkles className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center space-x-2">
              <span className="font-bold text-sm text-purple-900">Sistema Lilas (Ducma)</span>
            </div>
            <p className="text-purple-700 mt-0.5 text-xs">
              Lilas: Sistema de utilização e gestão de créditos do seu negócio.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
