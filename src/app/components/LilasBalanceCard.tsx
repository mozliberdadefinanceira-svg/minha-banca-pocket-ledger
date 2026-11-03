import React, { useState, useEffect } from "react";
import {
  Sparkles,
  Coins,
  HelpCircle,
  History,
  ArrowRight,
  Send,
  Copy,
  Share2,
  Check,
  ShieldCheck,
} from "lucide-react";
import { User } from "../types";
import {
  getUserLilasBalance,
  getLilasReferenceRate,
  formatLilas,
  ensureUserDucmaCode,
} from "../services/lilasService";
import { LilasOverviewModal } from "./LilasOverviewModal";
import { BuyLilasModal } from "./BuyLilasModal";
import { TransferLilasModal } from "./TransferLilasModal";
import { isAdmin } from "../firebase";

interface LilasBalanceCardProps {
  user: User;
  variant?: "full" | "compact" | "partner";
  className?: string;
}

export const LilasBalanceCard: React.FC<LilasBalanceCardProps> = ({
  user,
  variant = "full",
  className = "",
}) => {
  const isUserAdmin = isAdmin(user);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isBuyModalOpen, setIsBuyModalOpen] = useState(false);
  const [isTransferModalOpen, setIsTransferModalOpen] = useState(false);
  const [modalTab, setModalTab] = useState<"overview" | "history" | "rates">("overview");
  const [ducmaCode, setDucmaCode] = useState(user.ducmaCode || "");
  const [copiedCode, setCopiedCode] = useState(false);

  const [balance, setBalance] = useState<number>(() => getUserLilasBalance(user));
  const rateInfo = getLilasReferenceRate(user.country || "MZ");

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
    ensureUserDucmaCode(user).then((code) => setDucmaCode(code));
  }, [user]);

  const handleCopyCode = (e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    if (ducmaCode) {
      navigator.clipboard.writeText(ducmaCode);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2000);
    }
  };

  const handleShareCode = (e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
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

  const openWithTab = (tab: "overview" | "history" | "rates") => {
    setModalTab(tab);
    setIsModalOpen(true);
  };

  // Compact variant for cards or sidebars
  if (variant === "compact") {
    return (
      <>
        <div
          className={`p-3.5 bg-gradient-to-br from-purple-50 via-indigo-50/40 to-purple-100/50 border border-purple-200/80 rounded-2xl flex flex-col gap-2.5 shadow-xs ${className}`}
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center space-x-3">
              <div className="w-9 h-9 rounded-xl bg-purple-600 text-white flex items-center justify-center shrink-0 shadow-xs">
                <Sparkles className="w-4 h-4 text-yellow-300" />
              </div>
              <div>
                <span className="text-[10px] font-black uppercase tracking-wider text-purple-900 block">
                  Minhas Lilas
                </span>
                <span
                  className={`text-base font-black font-mono ${balance < 0 ? "text-red-600" : "text-neutral-900"}`}
                >
                  {formatLilas(balance)}
                </span>
              </div>
            </div>

            <div className="flex items-center space-x-1.5">
              <button
                type="button"
                onClick={() => setIsTransferModalOpen(true)}
                className="px-2.5 py-1.5 bg-purple-700 hover:bg-purple-800 text-white rounded-xl text-xs font-bold transition-all cursor-pointer shadow-xs active:scale-95 flex items-center space-x-1"
                title="Transferir Lilas"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Transferir</span>
              </button>
              {isUserAdmin ? (
                <button
                  type="button"
                  onClick={() => setIsModalOpen(true)}
                  className="px-2.5 py-1.5 bg-yellow-400 hover:bg-yellow-300 text-neutral-900 rounded-xl text-xs font-black transition-all cursor-pointer shadow-xs active:scale-95 flex items-center space-x-1"
                  title="Painel de Administração de Lilas"
                >
                  <ShieldCheck className="w-3.5 h-3.5 text-neutral-900" />
                  <span>Administração</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setIsBuyModalOpen(true)}
                  className="px-2.5 py-1.5 bg-yellow-400 hover:bg-yellow-300 text-neutral-900 rounded-xl text-xs font-black transition-all cursor-pointer shadow-xs active:scale-95 flex items-center space-x-1"
                  title="Comprar Lilas"
                >
                  <Sparkles className="w-3.5 h-3.5 text-neutral-900" />
                  <span>Comprar</span>
                </button>
              )}
            </div>
          </div>

          {/* DUCMA Code Badge */}
          <div className="p-2 bg-purple-900/10 border border-purple-200 rounded-xl flex items-center justify-between text-xs">
            <span className="text-[10px] font-bold text-purple-900 font-mono">
              Código DUCMA: <strong>{ducmaCode || "DUCMA-7K4P9X"}</strong>
            </span>
            <button
              type="button"
              onClick={handleCopyCode}
              className="text-[10px] font-bold text-purple-800 hover:text-purple-950 flex items-center space-x-1 cursor-pointer"
            >
              {copiedCode ? (
                <Check className="w-3 h-3 text-emerald-600" />
              ) : (
                <Copy className="w-3 h-3" />
              )}
              <span>{copiedCode ? "Copiado!" : "Copiar"}</span>
            </button>
          </div>
        </div>

        <LilasOverviewModal
          user={user}
          isOpen={isModalOpen}
          onClose={() => setIsModalOpen(false)}
          defaultTab={modalTab}
        />

        <BuyLilasModal
          user={user}
          isOpen={isBuyModalOpen}
          onClose={() => setIsBuyModalOpen(false)}
          onSuccess={(receipt) => {
            if (receipt?.lilasAmount) {
              setBalance((prev) => Number((prev + receipt.lilasAmount).toFixed(4)));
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
          }}
        />
      </>
    );
  }

  // Partner tab variant (clearly distinguishing from financial commissions)
  if (variant === "partner") {
    return (
      <>
        <div
          className={`bg-white p-4 rounded-xl border border-purple-200/90 shadow-sm flex flex-col justify-between hover:border-purple-300 transition-all space-y-2.5 ${className}`}
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center space-x-1.5">
              <span className="text-[10px] font-bold text-neutral-500 uppercase tracking-wider">
                Saldo de Lilas
              </span>
              <span className="text-[9px] bg-purple-100 text-purple-800 font-bold px-1.5 py-0.2 rounded">
                Membros
              </span>
            </div>
            <div className="p-1.5 bg-purple-50 text-purple-600 rounded-lg">
              <Coins className="w-4 h-4" />
            </div>
          </div>

          <div className="space-y-1">
            <div
              className={`text-lg font-black font-mono tracking-tight flex items-baseline space-x-1 ${balance < 0 ? "text-red-600" : "text-purple-950"}`}
            >
              <span>{formatLilas(balance)}</span>
            </div>
            <div className="text-[11px] font-bold text-neutral-500">
              Valor de referência:{" "}
              <span className="text-purple-700 font-mono">{rateInfo.label}</span>
            </div>
          </div>

          {/* DUCMA Code Box */}
          <div className="p-2 bg-purple-50 rounded-lg border border-purple-100 flex items-center justify-between text-[11px]">
            <span className="font-mono font-bold text-purple-900">
              DUCMA: <strong>{ducmaCode || "DUCMA-7K4P9X"}</strong>
            </span>
            <button
              type="button"
              onClick={handleCopyCode}
              className="text-purple-700 hover:text-purple-900 font-bold flex items-center space-x-1 cursor-pointer"
            >
              {copiedCode ? (
                <Check className="w-3 h-3 text-emerald-600" />
              ) : (
                <Copy className="w-3 h-3" />
              )}
              <span>{copiedCode ? "Copiado!" : "Copiar"}</span>
            </button>
          </div>

          <div className="pt-2 border-t border-neutral-100 flex items-center justify-between gap-1 flex-wrap">
            <button
              type="button"
              onClick={() => setIsTransferModalOpen(true)}
              className="text-[11px] font-bold text-purple-700 hover:text-purple-900 inline-flex items-center space-x-1 cursor-pointer"
            >
              <Send className="w-3 h-3 text-purple-600" />
              <span>Transferir Lilas</span>
            </button>
            {isUserAdmin ? (
              <button
                type="button"
                onClick={() => setIsModalOpen(true)}
                className="text-[11px] font-black text-amber-700 hover:text-amber-900 inline-flex items-center space-x-1 cursor-pointer"
              >
                <ShieldCheck className="w-3 h-3 text-amber-600" />
                <span>Administração</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setIsBuyModalOpen(true)}
                className="text-[11px] font-black text-amber-700 hover:text-amber-900 inline-flex items-center space-x-1 cursor-pointer"
              >
                <Sparkles className="w-3 h-3 text-amber-600" />
                <span>Comprar</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => openWithTab("overview")}
              className="text-[10px] font-bold text-neutral-500 hover:text-neutral-800 inline-flex items-center space-x-1 cursor-pointer"
            >
              <span>Detalhes</span>
              <ArrowRight className="w-3 h-3" />
            </button>
          </div>
        </div>

        <LilasOverviewModal
          user={user}
          isOpen={isModalOpen}
          onClose={() => setIsModalOpen(false)}
          defaultTab={modalTab}
        />

        <BuyLilasModal
          user={user}
          isOpen={isBuyModalOpen}
          onClose={() => setIsBuyModalOpen(false)}
          onSuccess={(receipt) => {
            if (receipt?.lilasAmount) {
              setBalance((prev) => Number((prev + receipt.lilasAmount).toFixed(4)));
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
          }}
        />
      </>
    );
  }

  // Full variant (ideal for ProfileTab)
  return (
    <>
      <div
        className={`bg-gradient-to-br from-purple-900 via-indigo-900 to-purple-950 text-white rounded-2xl p-5 sm:p-6 shadow-md border border-purple-800/80 relative overflow-hidden ${className}`}
      >
        {/* Ambient background glow */}
        <div className="absolute top-0 right-0 w-64 h-64 bg-purple-500/10 rounded-full blur-3xl pointer-events-none" />

        <div className="relative z-10 flex flex-col space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div className="space-y-2">
              <div className="flex items-center space-x-2">
                <span className="p-1.5 bg-white/10 rounded-lg text-yellow-300">
                  <Sparkles className="w-4 h-4" />
                </span>
                <h3 className="text-sm font-black uppercase tracking-wider text-purple-200">
                  Minhas Lilas
                </h3>
                <span className="text-[10px] bg-yellow-400 text-neutral-900 font-extrabold px-2 py-0.5 rounded-full uppercase tracking-wider">
                  Crédito Interno
                </span>
              </div>

              <div className="flex items-baseline space-x-2">
                <span
                  className={`text-3xl font-black font-mono tracking-tight ${balance < 0 ? "text-red-400" : "text-white"}`}
                >
                  {formatLilas(balance)}
                </span>
                {balance < 0 && (
                  <span className="text-xs bg-red-500/30 text-red-200 px-2 py-0.5 rounded-full font-bold border border-red-400/40">
                    Saldo Negativo
                  </span>
                )}
              </div>

              <p className="text-xs text-purple-200/80 leading-relaxed max-w-md">
                Valor de referência:{" "}
                <strong className="text-yellow-300 font-mono">{rateInfo.label}</strong> (
                {rateInfo.country === "BR" ? "Brasil" : "Moçambique"}). Utilizado por funcionários
                convidados em operações comerciais.
              </p>
            </div>

            <div className="flex items-center space-x-2 shrink-0 flex-wrap gap-y-2">
              <button
                type="button"
                onClick={() => setIsTransferModalOpen(true)}
                className="px-3.5 py-2 bg-purple-600 hover:bg-purple-500 text-white text-xs font-black rounded-xl transition-all cursor-pointer flex items-center space-x-1.5 shadow-sm active:scale-95"
              >
                <Send className="w-3.5 h-3.5 text-white" />
                <span>Transferir Lilas</span>
              </button>

              {isUserAdmin ? (
                <button
                  type="button"
                  onClick={() => setIsModalOpen(true)}
                  className="px-3.5 py-2 bg-yellow-400 hover:bg-yellow-300 text-neutral-900 text-xs font-black rounded-xl transition-all cursor-pointer flex items-center space-x-1.5 shadow-sm active:scale-95"
                  title="Aceder à Administração de Lilas"
                >
                  <ShieldCheck className="w-3.5 h-3.5 text-neutral-900" />
                  <span>Administração de Lilas</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setIsBuyModalOpen(true)}
                  className="px-3.5 py-2 bg-yellow-400 hover:bg-yellow-300 text-neutral-900 text-xs font-black rounded-xl transition-all cursor-pointer flex items-center space-x-1.5 shadow-sm active:scale-95"
                >
                  <Sparkles className="w-3.5 h-3.5 text-neutral-900" />
                  <span>Comprar Lilas</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => openWithTab("history")}
                className="px-3 py-2 bg-white/10 hover:bg-white/20 text-white text-xs font-bold rounded-xl transition-all cursor-pointer flex items-center space-x-1.5 border border-white/10 active:scale-95"
              >
                <History className="w-3.5 h-3.5 text-purple-200" />
                <span>Histórico</span>
              </button>

              <button
                type="button"
                onClick={() => openWithTab("overview")}
                className="px-3 py-2 bg-white/10 hover:bg-white/20 text-white text-xs font-bold rounded-xl transition-all cursor-pointer flex items-center space-x-1.5 border border-white/10 active:scale-95"
              >
                <HelpCircle className="w-3.5 h-3.5" />
                <span>Regras</span>
              </button>
            </div>
          </div>

          {/* DUCMA Code Identity Box */}
          <div className="p-3 bg-white/10 backdrop-blur-md rounded-xl border border-white/15 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <span className="text-[10px] font-bold uppercase text-purple-200 block">
                Meu Código de Transferência de Lilas
              </span>
              <span className="text-base font-mono font-black text-yellow-300 tracking-wider">
                {ducmaCode || "DUCMA-7K4P9X"}
              </span>
            </div>

            <div className="flex items-center space-x-2">
              <button
                type="button"
                onClick={handleCopyCode}
                className="px-3 py-1.5 bg-white/20 hover:bg-white/30 text-white rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center space-x-1"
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
                className="px-3 py-1.5 bg-white/20 hover:bg-white/30 text-white rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center space-x-1"
              >
                <Share2 className="w-3.5 h-3.5" />
                <span>Partilhar código</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      <LilasOverviewModal
        user={user}
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        defaultTab={modalTab}
      />

      <BuyLilasModal
        user={user}
        isOpen={isBuyModalOpen}
        onClose={() => setIsBuyModalOpen(false)}
        onSuccess={(receipt) => {
          if (receipt?.lilasAmount) {
            setBalance((prev) => Number((prev + receipt.lilasAmount).toFixed(4)));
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
        }}
      />
    </>
  );
};
