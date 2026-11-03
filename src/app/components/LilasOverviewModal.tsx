import React, { useState, useEffect } from "react";
import {
  Sparkles,
  Clock,
  CheckCircle2,
  Info,
  ArrowUpRight,
  ArrowDownLeft,
  X,
  Building,
  Coins,
  Send,
  Copy,
  Share2,
  Check,
} from "lucide-react";
import { User, LilasMovement, LilasPurchaseReceipt } from "../types";
import {
  getLilasReferenceRate,
  getUserLilasBalance,
  formatLilas,
  LILAS_OPERATIONS_CATALOG,
  LILAS_OFFICIAL_RATES,
  getUserLilasMovements,
  getLilasPurchases,
  ensureUserDucmaCode,
} from "../services/lilasService";
import PortalModal from "./PortalModal";
import { safeFormatDateTime } from "../lib/dateUtils";
import { BuyLilasModal } from "./BuyLilasModal";
import { TransferLilasModal } from "./TransferLilasModal";
import { isAdmin } from "../services/subscriptionService";
import { AdminLilasManagement } from "./AdminLilasManagement";

interface LilasOverviewModalProps {
  user: User;
  isOpen: boolean;
  onClose: () => void;
  defaultTab?: "overview" | "history" | "rates";
}

export const LilasOverviewModal: React.FC<LilasOverviewModalProps> = ({
  user,
  isOpen,
  onClose,
  defaultTab = "overview",
}) => {
  const [activeTab, setActiveTab] = useState<"overview" | "history" | "rates">(defaultTab);
  const [movements, setMovements] = useState<LilasMovement[]>([]);
  const [purchases, setPurchases] = useState<LilasPurchaseReceipt[]>([]);
  const [loadingMovements, setLoadingMovements] = useState(false);
  const [isBuyModalOpen, setIsBuyModalOpen] = useState(false);
  const [isTransferModalOpen, setIsTransferModalOpen] = useState(false);
  const [ducmaCode, setDucmaCode] = useState(user.ducmaCode || "");
  const [copiedCode, setCopiedCode] = useState(false);

  const [balance, setBalance] = useState<number>(() => getUserLilasBalance(user));
  const referenceRate = getLilasReferenceRate(user);

  useEffect(() => {
    setBalance(getUserLilasBalance(user));
  }, [user]);

  useEffect(() => {
    const handleLilasUpdated = (e: any) => {
      if (typeof e.detail?.newBalance === "number") {
        setBalance(e.detail.newBalance);
      }
    };
    window.addEventListener("lilas-balance-updated", handleLilasUpdated as any);
    return () => window.removeEventListener("lilas-balance-updated", handleLilasUpdated as any);
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (isOpen) {
      setActiveTab(defaultTab);
      ensureUserDucmaCode(user).then(setDucmaCode);
      const effectiveUid = user.firebaseUid || user.id?.toString();
      if (effectiveUid) {
        setLoadingMovements(true);
        Promise.all([getUserLilasMovements(effectiveUid), getLilasPurchases(effectiveUid)])
          .then(([movList, purchList]) => {
            setMovements(movList || []);
            setPurchases(purchList || []);
          })
          .catch((err) => {
            console.warn("[LilasOverviewModal] Error fetching history:", err);
          })
          .finally(() => setLoadingMovements(false));
      }
    }
  }, [isOpen, user, defaultTab]);

  const handleCopyCode = () => {
    if (ducmaCode) {
      navigator.clipboard.writeText(ducmaCode);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2000);
    }
  };

  const handleShareCode = () => {
    const textToShare = `O meu Código DUCMA para transferência de Lilas é: ${ducmaCode}`;
    if (navigator.share) {
      navigator
        .share({
          title: "Código DUCMA - Transferência de Lilas",
          text: textToShare,
        })
        .catch(() => {});
    } else {
      navigator.clipboard.writeText(ducmaCode);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2000);
    }
  };

  if (!isOpen) return null;

  const isUserAdmin = isAdmin(user);

  if (isUserAdmin) {
    return (
      <PortalModal>
        <div
          className="fixed inset-0 bg-neutral-950/70 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 z-[60] overflow-y-auto"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              e.stopPropagation();
              onClose();
            }
          }}
        >
          <div
            className="bg-neutral-50 rounded-3xl max-w-5xl w-full mx-auto shadow-2xl border border-neutral-200 overflow-hidden flex flex-col max-h-[94vh]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="overflow-y-auto p-3 sm:p-5">
              <AdminLilasManagement
                currentAdminUid={user.firebaseUid || String(user.id)}
                onClose={onClose}
                isModalMode={true}
              />
            </div>
          </div>
        </div>
      </PortalModal>
    );
  }

  return (
    <PortalModal>
      <div
        className="fixed inset-0 bg-neutral-900/60 backdrop-blur-xs flex items-center justify-center p-4 z-[60]"
        onClick={(e) => {
          if (e.target === e.currentTarget) {
            e.stopPropagation();
            onClose();
          }
        }}
      >
        <div
          className="bg-white rounded-2xl max-w-2xl w-full mx-auto shadow-2xl border border-neutral-100 overflow-hidden flex flex-col max-h-[90vh]"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Header */}
          <div className="bg-gradient-to-r from-purple-700 via-indigo-700 to-purple-800 text-white p-5 sm:p-6 shrink-0 relative">
            <button
              onClick={onClose}
              className="absolute top-4 right-4 p-2 text-white/80 hover:text-white hover:bg-white/10 rounded-full transition-all cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="flex items-center space-x-3 mb-2">
              <div className="p-2.5 bg-white/20 backdrop-blur-md rounded-xl text-yellow-300">
                <Sparkles className="w-6 h-6" />
              </div>
              <div>
                <h2 className="text-xl font-black tracking-tight text-white flex items-center space-x-2">
                  <span>Sistema de Lilas</span>
                  <span className="text-xs bg-yellow-400 text-neutral-900 font-extrabold px-2 py-0.5 rounded-full uppercase tracking-wider">
                    Crédito Interno
                  </span>
                </h2>
                <p className="text-xs text-purple-200">
                  Créditos operacionais para funcionários e membros convidados
                </p>
              </div>
            </div>

            {/* Quick Balance Hero */}
            <div className="mt-4 p-3.5 bg-white/10 backdrop-blur-md rounded-xl border border-white/15 flex items-center justify-between flex-wrap gap-2">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-purple-200 block">
                  O Seu Saldo de Lilas
                </span>
                <span className="text-2xl font-black tracking-tight text-white font-mono">
                  {formatLilas(balance)}
                </span>
              </div>
              <div className="flex items-center space-x-2">
                <div className="text-right hidden sm:block">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-purple-200 block">
                    Valor de Referência ({referenceRate.country === "BR" ? "Brasil" : "Moçambique"})
                  </span>
                  <span className="text-sm font-bold text-yellow-300 font-mono">
                    {referenceRate.label}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => setIsTransferModalOpen(true)}
                  className="px-3.5 py-2 bg-purple-500 hover:bg-purple-400 text-white font-black text-xs rounded-xl shadow-sm transition-all cursor-pointer flex items-center space-x-1.5 active:scale-95 shrink-0"
                >
                  <Send className="w-3.5 h-3.5 text-white" />
                  <span>Transferir Lilas</span>
                </button>

                <button
                  type="button"
                  onClick={() => setIsBuyModalOpen(true)}
                  className="px-3.5 py-2 bg-yellow-400 hover:bg-yellow-300 text-neutral-900 font-black text-xs rounded-xl shadow-sm transition-all cursor-pointer flex items-center space-x-1.5 active:scale-95 shrink-0"
                >
                  <Sparkles className="w-3.5 h-3.5 text-neutral-900" />
                  <span>Comprar Lilas</span>
                </button>
              </div>
            </div>

            {/* DUCMA Code Identity Box */}
            <div className="mt-2.5 p-3 bg-white/10 backdrop-blur-md rounded-xl border border-white/15 flex items-center justify-between text-xs">
              <div>
                <span className="text-[10px] font-bold uppercase text-purple-200 block">
                  Meu Código DUCMA de Transferência
                </span>
                <span className="font-mono font-black text-yellow-300 tracking-wider">
                  {ducmaCode || "DUCMA-7K4P9X"}
                </span>
              </div>

              <div className="flex items-center space-x-1.5">
                <button
                  type="button"
                  onClick={handleCopyCode}
                  className="px-2.5 py-1 bg-white/20 hover:bg-white/30 text-white rounded-lg text-[11px] font-bold transition-all cursor-pointer flex items-center space-x-1"
                >
                  {copiedCode ? (
                    <Check className="w-3.5 h-3.5 text-emerald-300" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>{copiedCode ? "Copiado!" : "Copiar código"}</span>
                </button>

                <button
                  type="button"
                  onClick={handleShareCode}
                  className="px-2.5 py-1 bg-white/20 hover:bg-white/30 text-white rounded-lg text-[11px] font-bold transition-all cursor-pointer flex items-center space-x-1"
                >
                  <Share2 className="w-3.5 h-3.5" />
                  <span>Partilhar</span>
                </button>
              </div>
            </div>

            {/* Navigation Tabs */}
            <div className="flex items-center space-x-2 mt-4 pt-3 border-t border-white/15 overflow-x-auto scrollbar-none">
              <button
                onClick={() => setActiveTab("overview")}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                  activeTab === "overview"
                    ? "bg-white text-purple-900 shadow-sm"
                    : "text-purple-200 hover:bg-white/10"
                }`}
              >
                Regras e Utilização
              </button>
              <button
                onClick={() => setActiveTab("rates")}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                  activeTab === "rates"
                    ? "bg-white text-purple-900 shadow-sm"
                    : "text-purple-200 hover:bg-white/10"
                }`}
              >
                Tabela de Valores
              </button>
              <button
                onClick={() => setActiveTab("history")}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                  activeTab === "history"
                    ? "bg-white text-purple-900 shadow-sm"
                    : "text-purple-200 hover:bg-white/10"
                }`}
              >
                Histórico ({movements.length})
              </button>
            </div>
          </div>

          {/* Modal Body */}
          <div className="p-5 sm:p-6 overflow-y-auto space-y-5">
            {/* TAB 1: REGRAS E UTILIZAÇÃO */}
            {activeTab === "overview" && (
              <div className="space-y-5">
                {/* Promoção de Lançamento Banner */}
                <div className="p-4 bg-gradient-to-br from-amber-500 via-orange-500 to-amber-600 text-white rounded-2xl shadow-lg border border-amber-400 space-y-3 relative overflow-hidden">
                  <div className="absolute -right-4 -bottom-4 text-white/10 text-7xl font-black select-none pointer-events-none">
                    🎉
                  </div>
                  <div className="flex items-center space-x-2">
                    <span className="text-xl">🎉</span>
                    <h3 className="text-sm sm:text-base font-black tracking-tight text-white uppercase">
                      Promoção de Lançamento! Aproveite o Minha Banca sem gastar Lilas!
                    </h3>
                  </div>
                  <p className="text-xs sm:text-sm text-amber-50 leading-relaxed font-medium">
                    Até <strong>23 de janeiro de 2027</strong>, todas as funcionalidades que
                    normalmente exigem Lilas estarão disponíveis{" "}
                    <strong>sem cobrança de Lilas</strong>.
                  </p>
                  <div className="bg-white/15 backdrop-blur-md rounded-xl p-3 space-y-2 text-xs text-amber-50 border border-white/20">
                    <p>
                      • <strong>Para quem é válida?</strong> Para todos os utilizadores, incluindo
                      proprietários de bancas e funcionários.
                    </p>
                    <p>
                      • <strong>Planos de Subscrição:</strong> Os planos continuam a funcionar
                      normalmente. Esta promoção não altera os preços, os prazos nem as condições
                      dos planos.
                    </p>
                    <p>
                      • <strong>Retoma do Consumo:</strong> O consumo normal de Lilas está previsto
                      para ser retomado em <strong>24 de janeiro de 2027</strong>.
                    </p>
                  </div>
                </div>

                {/* Explicação de Funcionamento das Lilas */}
                <div className="p-4 bg-purple-50 border border-purple-200 rounded-xl space-y-3 text-purple-950 text-xs">
                  <h4 className="font-bold text-sm text-purple-900 flex items-center space-x-2">
                    <Sparkles className="w-4 h-4 text-purple-600" />
                    <span>Como funcionam as Lilas no Minha Banca?</span>
                  </h4>
                  <div className="space-y-2 text-neutral-700 leading-relaxed">
                    <p>
                      <strong>O que são Lilas?</strong> São créditos internos utilizados para
                      permitir determinadas operações no Minha Banca.
                    </p>
                    <p>
                      <strong>Quando são utilizadas?</strong> Normalmente, o consumo de Lilas está
                      associado a operações concluídas, como: registar uma venda, registar uma nova
                      dívida (fiado) ou registar o pagamento de uma dívida. Outras operações
                      permanecem gratuitas.
                    </p>
                    <p>
                      <strong>Precisa de Lilas agora?</strong> Não! Durante esta promoção de
                      lançamento, nenhum utilizador precisa de possuir Lilas para realizar as
                      operações do aplicativo.
                    </p>
                  </div>
                </div>

                {/* Notice of Current Phase */}
                <div className="p-3.5 bg-blue-50 border border-blue-200 rounded-xl flex items-start space-x-3 text-blue-900">
                  <Info className="w-5 h-5 text-blue-600 shrink-0 mt-0.5" />
                  <div className="text-xs space-y-1">
                    <p className="font-bold text-blue-950">
                      Promoção Ativa até 23 de Janeiro de 2027
                    </p>
                    <p className="text-blue-800 leading-relaxed">
                      Durante o período promocional, o consumo de Lilas está{" "}
                      <strong>totalmente suspenso</strong> para todos os utilizadores. A cobrança
                      normal será retomada a partir de 24 de janeiro de 2027.
                    </p>
                  </div>
                </div>

                {/* Roles Breakdown */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="p-4 rounded-xl border border-neutral-200 bg-neutral-50/50 space-y-2">
                    <div className="flex items-center space-x-2 text-neutral-900 font-bold text-xs uppercase tracking-wider">
                      <Building className="w-4 h-4 text-orange-600" />
                      <span>Proprietário da Banca</span>
                    </div>
                    <ul className="text-xs text-neutral-600 space-y-1.5 pl-4 list-disc">
                      <li>Utiliza a sua própria assinatura ativa.</li>
                      <li>
                        <strong>Nunca precisa de Lilas</strong> para trabalhar.
                      </li>
                      <li>Pode gerir produtos, vendas e dívidas livremente.</li>
                      <li>Não gasta Lilas em nenhuma das suas bancas.</li>
                    </ul>
                  </div>

                  <div className="p-4 rounded-xl border border-purple-200 bg-purple-50/30 space-y-2">
                    <div className="flex items-center space-x-2 text-purple-950 font-bold text-xs uppercase tracking-wider">
                      <Coins className="w-4 h-4 text-purple-600" />
                      <span>Membro Convidado / Funcionário</span>
                    </div>
                    <ul className="text-xs text-neutral-600 space-y-1.5 pl-4 list-disc">
                      <li>
                        Acesso à banca <strong>100% gratuito</strong> com convite.
                      </li>
                      <li>Não precisa de assinatura própria para trabalhar.</li>
                      <li>
                        O saldo de Lilas <strong>acompanha o funcionário</strong>.
                      </li>
                      <li>Operações de vendas e fiados integradas ao sistema Lilas.</li>
                    </ul>
                  </div>
                </div>

                {/* Matrix of Operations */}
                <div>
                  <h3 className="text-xs font-black uppercase tracking-wider text-neutral-500 mb-2.5">
                    Tabela de Operações e Requisitos de Lilas
                  </h3>
                  <div className="border border-neutral-200 rounded-xl overflow-hidden shadow-xs">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead className="bg-neutral-100 text-neutral-600 font-black text-[10px] uppercase tracking-wider">
                        <tr>
                          <th className="p-2.5">Operação</th>
                          <th className="p-2.5">Proprietário</th>
                          <th className="p-2.5">Funcionário Convidado</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-neutral-200 text-neutral-700">
                        {Object.values(LILAS_OPERATIONS_CATALOG).map((op) => (
                          <tr
                            key={op.operation}
                            className="hover:bg-neutral-50/80 transition-colors"
                          >
                            <td className="p-2.5 font-bold text-neutral-900">{op.label}</td>
                            <td className="p-2.5 text-neutral-600">
                              <span className="inline-flex items-center space-x-1 text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded text-[10.5px] font-semibold">
                                <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                                <span>{op.ownerRule}</span>
                              </span>
                            </td>
                            <td className="p-2.5">
                              {op.countsForLilasConsumption ? (
                                <span className="inline-flex items-center space-x-1 text-purple-700 bg-purple-50 border border-purple-200 px-2 py-0.5 rounded text-[10.5px] font-bold">
                                  <Sparkles className="w-3 h-3 text-purple-600" />
                                  <span>{op.employeeRule}</span>
                                </span>
                              ) : (
                                <span className="inline-flex items-center space-x-1 text-blue-700 bg-blue-50 px-2 py-0.5 rounded text-[10.5px] font-semibold">
                                  <CheckCircle2 className="w-3 h-3 text-blue-600" />
                                  <span>{op.employeeRule}</span>
                                </span>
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

            {/* TAB 2: TABELA OFICIAL DE VALORES */}
            {activeTab === "rates" && (
              <div className="space-y-4">
                <div className="text-xs text-neutral-600 leading-relaxed">
                  A tabela oficial de valores das Lilas estabelece o valor nominal de referência em
                  cada mercado nacional. Os valores são independentes e não são convertidos entre si
                  através de taxas cambiais.
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {/* Moçambique */}
                  <div
                    className={`p-4 rounded-xl border-2 transition-all ${
                      referenceRate.country === "MZ"
                        ? "border-purple-600 bg-purple-50/20 shadow-sm"
                        : "border-neutral-200 bg-white"
                    }`}
                  >
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-2xl">🇲🇿</span>
                      <span className="text-[10px] font-black text-neutral-400 uppercase tracking-widest">
                        Moçambique
                      </span>
                    </div>
                    <h4 className="text-sm font-black text-neutral-900">Mercado Moçambicano</h4>
                    <div className="mt-3 p-3 bg-neutral-50 rounded-lg border border-neutral-100 flex items-center justify-between">
                      <span className="text-xs text-neutral-500 font-medium">1 Lila</span>
                      <span className="text-lg font-black text-purple-900 font-mono">
                        {LILAS_OFFICIAL_RATES.MZ.formattedRate}
                      </span>
                    </div>
                    <p className="text-[10px] text-neutral-400 mt-2">
                      Moeda oficial: Metical (MT / MZN)
                    </p>
                  </div>

                  {/* Brasil */}
                  <div
                    className={`p-4 rounded-xl border-2 transition-all ${
                      referenceRate.country === "BR"
                        ? "border-purple-600 bg-purple-50/20 shadow-sm"
                        : "border-neutral-200 bg-white"
                    }`}
                  >
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-2xl">🇧🇷</span>
                      <span className="text-[10px] font-black text-neutral-400 uppercase tracking-widest">
                        Brasil
                      </span>
                    </div>
                    <h4 className="text-sm font-black text-neutral-900">Mercado Brasileiro</h4>
                    <div className="mt-3 p-3 bg-neutral-50 rounded-lg border border-neutral-100 flex items-center justify-between">
                      <span className="text-xs text-neutral-500 font-medium">1 Lila</span>
                      <span className="text-lg font-black text-purple-900 font-mono">
                        {LILAS_OFFICIAL_RATES.BR.formattedRate}
                      </span>
                    </div>
                    <p className="text-[10px] text-neutral-400 mt-2">
                      Moeda oficial: Real Brasileiro (R$ / BRL)
                    </p>
                  </div>
                </div>

                <div className="p-3 bg-neutral-50 rounded-xl border border-neutral-200 text-xs text-neutral-500 space-y-1">
                  <p className="font-bold text-neutral-700">Nota Informativa:</p>
                  <p>
                    Nesta atualização, os valores representam uma tabela de referência informativa.
                    As operações de compra, recarga ou transferência de Lilas serão anunciadas na
                    fase seguinte.
                  </p>
                </div>
              </div>
            )}

            {/* TAB 3: HISTÓRICO DE MOVIMENTAÇÕES E COMPRAS */}
            {activeTab === "history" && (
              <div className="space-y-4">
                {loadingMovements && (
                  <div className="text-center py-8 text-xs text-neutral-400">
                    A carregar histórico...
                  </div>
                )}

                {/* Seção 1: Pedidos de Compra de Lilas */}
                {purchases.length > 0 && (
                  <div className="space-y-2">
                    <h4 className="text-[11px] font-black uppercase text-neutral-500 tracking-wider">
                      Pedidos de Compra de Lilas ({purchases.length})
                    </h4>
                    <div className="space-y-2">
                      {purchases.map((rcpt) => (
                        <div
                          key={rcpt.id}
                          className="p-3 rounded-xl border border-neutral-200 bg-white hover:bg-neutral-50/60 transition-all space-y-1.5 text-xs"
                        >
                          <div className="flex items-center justify-between">
                            <div className="flex items-center space-x-2">
                              <span
                                className={`px-2 py-0.5 text-[9px] font-black uppercase rounded ${
                                  rcpt.status === "pending"
                                    ? "bg-amber-100 text-amber-900"
                                    : rcpt.status === "confirmed"
                                      ? "bg-emerald-100 text-emerald-900"
                                      : rcpt.status === "cancelled"
                                        ? "bg-neutral-200 text-neutral-800"
                                        : "bg-red-100 text-red-900"
                                }`}
                              >
                                {rcpt.status === "pending"
                                  ? "🟡 Aguardando aprovação"
                                  : rcpt.status === "confirmed"
                                    ? "🟢 Aprovado"
                                    : rcpt.status === "cancelled"
                                      ? "⚪ Anulado"
                                      : "🔴 Rejeitado"}
                              </span>
                              <span className="text-[10px] text-neutral-400 font-mono">
                                {safeFormatDateTime(rcpt.createdAt, "pt-PT")}
                              </span>
                            </div>
                            <span className="font-mono font-black text-purple-900 text-sm">
                              +{formatLilas(rcpt.lilasAmount)}
                            </span>
                          </div>

                          <div className="flex items-center justify-between text-neutral-600 text-[11px]">
                            <span>
                              Valor:{" "}
                              <strong>
                                {rcpt.amount} {rcpt.currency}
                              </strong>{" "}
                              ({rcpt.paymentMethod.toUpperCase()})
                            </span>
                            {rcpt.targetDetails && (
                              <span className="text-[10px] text-neutral-400">
                                {rcpt.targetDetails}
                              </span>
                            )}
                          </div>

                          {rcpt.status === "rejected" && rcpt.rejectedReason && (
                            <div className="p-2 bg-red-50 border border-red-100 rounded-lg text-[10px] text-red-700 font-medium">
                              <strong>O pagamento não foi aprovado. Motivo:</strong>{" "}
                              {rcpt.rejectedReason}
                            </div>
                          )}
                          {rcpt.status === "confirmed" && (
                            <div className="text-[10px] text-emerald-700 font-bold">
                              ✓ Pagamento aprovado. As suas Lilas foram adicionadas ao saldo.
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Seção 2: Movimentações Operacionais */}
                {!loadingMovements && movements.length === 0 && purchases.length === 0 && (
                  <div className="text-center py-10 border border-dashed border-neutral-200 rounded-xl bg-neutral-50/50 space-y-2">
                    <div className="w-10 h-10 mx-auto rounded-full bg-purple-100 text-purple-600 flex items-center justify-center">
                      <Clock className="w-5 h-5" />
                    </div>
                    <p className="text-xs font-bold text-neutral-700">
                      Nenhuma movimentação de Lilas registada ainda
                    </p>
                    <p className="text-[11px] text-neutral-400 max-w-xs mx-auto">
                      O saldo inicial de 0 Lilas está pronto. As movimentações futuras aparecerão
                      aqui em tempo real.
                    </p>
                  </div>
                )}

                {movements.length > 0 && (
                  <div className="space-y-2">
                    <h4 className="text-[11px] font-black uppercase text-neutral-500 tracking-wider">
                      Movimentações e Consumos ({movements.length})
                    </h4>
                    <div className="space-y-2">
                      {movements.map((mov) => (
                        <div
                          key={mov.id}
                          className="p-3 rounded-xl border border-neutral-200 bg-white hover:bg-neutral-50/60 transition-all flex items-center justify-between gap-3 text-xs"
                        >
                          <div className="flex items-center space-x-3 min-w-0">
                            <div
                              className={`p-2 rounded-lg shrink-0 ${
                                mov.type === "debit"
                                  ? "bg-rose-100 text-rose-700"
                                  : "bg-emerald-100 text-emerald-700"
                              }`}
                            >
                              {mov.type === "debit" ? (
                                <ArrowUpRight className="w-4 h-4" />
                              ) : (
                                <ArrowDownLeft className="w-4 h-4" />
                              )}
                            </div>
                            <div className="min-w-0">
                              <p className="font-bold text-neutral-900 truncate">
                                {mov.description ||
                                  (mov.type === "debit"
                                    ? "Operação de Membro"
                                    : "Crédito de Lilas")}
                              </p>
                              <span className="text-[10px] text-neutral-400 block">
                                {safeFormatDateTime(mov.createdAt, "pt-PT")}
                                {mov.bancaName ? ` • ${mov.bancaName}` : ""}
                              </span>
                            </div>
                          </div>

                          <div className="text-right shrink-0 font-mono">
                            <span
                              className={`font-bold block ${
                                mov.type === "debit" ? "text-rose-600" : "text-emerald-600"
                              }`}
                            >
                              {mov.type === "debit" ? "-" : "+"}
                              {formatLilas(mov.amount)}
                            </span>
                            <span className="text-[10px] text-neutral-400">
                              Saldo: {formatLilas(mov.balanceAfter)}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="p-4 bg-neutral-50 border-t border-neutral-100 flex items-center justify-between shrink-0">
            <span className="text-[11px] text-neutral-400 font-medium">
              Minha Banca • Sistema de Lilas v1.0
            </span>
            <button
              onClick={onClose}
              className="px-4 py-2 bg-neutral-800 hover:bg-neutral-900 text-white text-xs font-bold rounded-xl transition-all cursor-pointer"
            >
              Entendido
            </button>
          </div>
        </div>
      </div>

      <BuyLilasModal
        user={user}
        isOpen={isBuyModalOpen}
        onClose={() => setIsBuyModalOpen(false)}
        onSuccess={(receipt) => {
          if (receipt?.lilasAmount) {
            setBalance((prev) => Number((prev + receipt.lilasAmount).toFixed(4)));
          }
          const effectiveUid = user.firebaseUid || user.id?.toString();
          if (effectiveUid) {
            getUserLilasMovements(effectiveUid).then(setMovements);
            getLilasPurchases(effectiveUid).then(setPurchases);
          }
        }}
      />

      <TransferLilasModal
        user={user}
        isOpen={isTransferModalOpen}
        onClose={() => setIsTransferModalOpen(false)}
        onSuccess={(newBal) => {
          if (typeof newBal === "number") {
            setBalance(newBal);
          }
          const effectiveUid = user.firebaseUid || user.id?.toString();
          if (effectiveUid) {
            getUserLilasMovements(effectiveUid).then(setMovements);
          }
        }}
      />
    </PortalModal>
  );
};
