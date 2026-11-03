import React, { useState, useEffect } from "react";
import {
  Send,
  X,
  CheckCircle2,
  AlertCircle,
  Search,
  ArrowRight,
  ShieldCheck,
  User as UserIcon,
  Building2,
  Copy,
  Check,
} from "lucide-react";
import { User } from "../types";
import {
  getUserLilasBalance,
  formatLilas,
  lookupDucmaRecipient,
  transferLilasByDucmaCode,
  DucmaRecipientInfo,
  ensureUserDucmaCode,
} from "../services/lilasService";
import PortalModal from "./PortalModal";

interface TransferLilasModalProps {
  user: User;
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: (newBalance: number) => void;
}

export const TransferLilasModal: React.FC<TransferLilasModalProps> = ({
  user,
  isOpen,
  onClose,
  onSuccess,
}) => {
  const [ducmaInput, setDucmaInput] = useState("");
  const [recipient, setRecipient] = useState<DucmaRecipientInfo | null>(null);
  const [searching, setSearching] = useState(false);
  const [amountInput, setAmountInput] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [step, setStep] = useState<"search" | "confirm" | "success">("search");
  const [processing, setProcessing] = useState(false);
  const [myDucmaCode, setMyDucmaCode] = useState(user.ducmaCode || "");
  const [copiedMyCode, setCopiedMyCode] = useState(false);
  const [successDetails, setSuccessDetails] = useState<{
    recipientName: string;
    amount: number;
    newBalance: number;
  } | null>(null);

  const availableBalance = getUserLilasBalance(user);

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
      setDucmaInput("");
      setRecipient(null);
      setSearching(false);
      setAmountInput("");
      setErrorMessage("");
      setStep("search");
      setProcessing(false);
      setSuccessDetails(null);

      // Garantir que o utilizador tem o seu próprio código DUCMA
      ensureUserDucmaCode(user).then((code) => setMyDucmaCode(code));
    }
  }, [isOpen, user]);

  if (!isOpen) return null;

  const handleCopyMyCode = () => {
    if (myDucmaCode) {
      navigator.clipboard.writeText(myDucmaCode);
      setCopiedMyCode(true);
      setTimeout(() => setCopiedMyCode(false), 2000);
    }
  };

  const handleSearchRecipient = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setErrorMessage("");
    setRecipient(null);

    if (!ducmaInput.trim()) {
      setErrorMessage("Por favor, informe o Código DUCMA do destinatário.");
      return;
    }

    setSearching(true);
    try {
      const result = await lookupDucmaRecipient(ducmaInput);

      // Impedir pesquisar a si próprio
      const senderUid = user.firebaseUid || String(user.id);
      if (result.firebaseUid === senderUid) {
        setErrorMessage("Não é possível transferir Lilas para o seu próprio Código DUCMA.");
        setSearching(false);
        return;
      }

      setRecipient(result);
    } catch (err: any) {
      setErrorMessage(err.message || "Código DUCMA não encontrado.");
    } finally {
      setSearching(false);
    }
  };

  const handleProceedToConfirm = () => {
    setErrorMessage("");
    const numAmount = parseFloat(amountInput.replace(",", "."));

    if (isNaN(numAmount) || numAmount <= 0) {
      setErrorMessage("Informe uma quantidade válida de Lilas maior que zero.");
      return;
    }

    if (numAmount > availableBalance) {
      setErrorMessage(
        `Saldo insuficiente. O seu saldo disponível é de ${formatLilas(availableBalance)}.`,
      );
      return;
    }

    if (!recipient) {
      setErrorMessage("Valide o destinatário antes de continuar.");
      return;
    }

    setStep("confirm");
  };

  const handleExecuteTransfer = async () => {
    if (!recipient) return;
    const numAmount = parseFloat(amountInput.replace(",", "."));

    setProcessing(true);
    setErrorMessage("");

    try {
      const result = await transferLilasByDucmaCode({
        sender: user,
        recipientDucmaCode: recipient.ducmaCode,
        amount: numAmount,
      });

      setSuccessDetails({
        recipientName: result.recipientName,
        amount: result.amountTransferred,
        newBalance: result.senderNewBalance,
      });
      setStep("success");

      if (onSuccess) {
        onSuccess(result.senderNewBalance);
      }
    } catch (err: any) {
      setErrorMessage(err.message || "Erro ao processar a transferência.");
      setStep("search");
    } finally {
      setProcessing(false);
    }
  };

  return (
    <PortalModal>
      <div
        className="fixed inset-0 bg-neutral-900/60 backdrop-blur-xs flex items-center justify-center p-4 z-[70] animate-fade-in"
        onClick={(e) => {
          if (e.target === e.currentTarget) {
            e.stopPropagation();
            onClose();
          }
        }}
      >
        <div
          className="bg-white rounded-3xl max-w-lg w-full shadow-2xl border border-neutral-100 overflow-hidden flex flex-col max-h-[90vh]"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Header */}
          <div className="bg-gradient-to-r from-purple-800 via-indigo-800 to-purple-900 text-white p-5 sm:p-6 shrink-0 relative">
            <button
              onClick={onClose}
              className="absolute top-4 right-4 p-2 text-white/80 hover:text-white hover:bg-white/10 rounded-full transition-all cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="flex items-center space-x-3">
              <div className="p-2.5 bg-yellow-400 text-neutral-900 rounded-2xl font-black shadow-sm">
                <Send className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-lg font-black tracking-tight text-white flex items-center gap-2">
                  <span>Transferir Lilas</span>
                  <span className="text-[10px] bg-purple-500/30 text-purple-200 border border-purple-400/30 px-2 py-0.5 rounded-full font-mono font-bold">
                    DUCMA
                  </span>
                </h2>
                <p className="text-xs text-purple-200">
                  Transferência oficial e instantânea por Código DUCMA
                </p>
              </div>
            </div>

            {/* Sub-bar showing sender's DUCMA code */}
            <div className="mt-4 p-3 bg-white/10 backdrop-blur-md rounded-xl border border-white/15 flex items-center justify-between text-xs">
              <div>
                <span className="text-[10px] uppercase font-bold text-purple-200 block">
                  Meu Código de Transferência
                </span>
                <span className="font-mono font-black text-yellow-300 tracking-wider">
                  {myDucmaCode || "DUCMA-7K4P9X"}
                </span>
              </div>
              <button
                type="button"
                onClick={handleCopyMyCode}
                className="px-2.5 py-1 bg-white/20 hover:bg-white/30 text-white rounded-lg text-[11px] font-bold transition-all cursor-pointer flex items-center space-x-1"
              >
                {copiedMyCode ? (
                  <Check className="w-3.5 h-3.5 text-emerald-300" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                <span>{copiedMyCode ? "Copiado!" : "Copiar"}</span>
              </button>
            </div>
          </div>

          {/* Body */}
          <div className="p-5 sm:p-6 overflow-y-auto space-y-4">
            {errorMessage && (
              <div className="p-3 bg-red-50 border border-red-200 text-red-700 text-xs rounded-xl font-medium flex items-center space-x-2">
                <AlertCircle className="w-4 h-4 shrink-0 text-red-600" />
                <span>{errorMessage}</span>
              </div>
            )}

            {/* STEP 1: SEARCH RECIPIENT & ENTER AMOUNT */}
            {step === "search" && (
              <div className="space-y-4">
                {/* Available Balance Display */}
                <div className="p-3.5 bg-purple-50 border border-purple-200/80 rounded-2xl flex items-center justify-between">
                  <div>
                    <span className="text-[11px] font-bold text-purple-900 block uppercase tracking-wider">
                      Saldo Disponível de Lilas
                    </span>
                    <span className="text-[10px] text-purple-700">
                      Pronto para transferência instantânea
                    </span>
                  </div>
                  <span className="text-xl font-black text-purple-950 font-mono">
                    {formatLilas(availableBalance)}
                  </span>
                </div>

                {/* Form Search Recipient */}
                <form onSubmit={handleSearchRecipient} className="space-y-2">
                  <label className="block text-xs font-bold text-neutral-700">
                    Código DUCMA do Destinatário <span className="text-red-500">*</span>
                  </label>
                  <div className="flex gap-2">
                    <div className="relative flex-1">
                      <input
                        type="text"
                        value={ducmaInput}
                        onChange={(e) => {
                          let val = e.target.value.toUpperCase();
                          setDucmaInput(val);
                          setRecipient(null);
                        }}
                        placeholder="Ex: DUCMA-7K4P9X"
                        className="w-full p-3 border border-neutral-200 rounded-xl text-xs font-mono font-black uppercase text-neutral-900 bg-white focus:outline-none focus:ring-2 focus:ring-purple-600 tracking-wider"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={searching || !ducmaInput.trim()}
                      className="px-4 py-3 bg-purple-700 hover:bg-purple-800 disabled:opacity-50 text-white rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center space-x-1.5 shrink-0"
                    >
                      {searching ? (
                        <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                      ) : (
                        <Search className="w-4 h-4" />
                      )}
                      <span>Buscar</span>
                    </button>
                  </div>
                  <p className="text-[10px] text-neutral-400">
                    Insira o identificador público no formato <strong>DUCMA-XXXXXX</strong>.
                  </p>
                </form>

                {/* Recipient Details Card */}
                {recipient && (
                  <div className="p-4 bg-emerald-50/60 border border-emerald-200 rounded-2xl space-y-2 animate-fade-in">
                    <div className="flex items-center justify-between border-b border-emerald-200/60 pb-2">
                      <span className="text-[10px] font-black uppercase text-emerald-800 flex items-center gap-1">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                        <span>Destinatário Confirmado</span>
                      </span>
                      <span className="text-[10px] font-mono font-bold bg-emerald-200/60 text-emerald-900 px-2 py-0.5 rounded">
                        {recipient.ducmaCode}
                      </span>
                    </div>

                    <div className="space-y-1.5 text-xs">
                      <div className="flex items-center space-x-2">
                        <UserIcon className="w-4 h-4 text-emerald-700 shrink-0" />
                        <span className="text-neutral-500">Nome:</span>
                        <strong className="text-neutral-900 font-bold">{recipient.name}</strong>
                      </div>
                      <div className="flex items-center space-x-2">
                        <Building2 className="w-4 h-4 text-emerald-700 shrink-0" />
                        <span className="text-neutral-500">Banca principal:</span>
                        <strong className="text-neutral-900 font-bold">
                          {recipient.primaryBancaName}
                        </strong>
                      </div>
                    </div>
                  </div>
                )}

                {/* Amount Input Section (Visible when recipient is validated) */}
                {recipient && (
                  <div className="space-y-2 pt-2 border-t border-neutral-100">
                    <label className="block text-xs font-bold text-neutral-700">
                      Quantidade de Lilas a Transferir <span className="text-red-500">*</span>
                    </label>

                    {/* Quick Amount Selector */}
                    <div className="grid grid-cols-4 gap-1.5">
                      {[1, 2, 5].map((amt) => (
                        <button
                          key={amt}
                          type="button"
                          disabled={availableBalance < amt}
                          onClick={() => setAmountInput(String(amt))}
                          className="py-1.5 px-2 bg-neutral-100 hover:bg-neutral-200 text-neutral-800 rounded-lg text-xs font-bold font-mono transition-all disabled:opacity-40"
                        >
                          {amt} Lilas
                        </button>
                      ))}
                      <button
                        type="button"
                        disabled={availableBalance <= 0}
                        onClick={() => setAmountInput(String(availableBalance))}
                        className="py-1.5 px-2 bg-purple-100 hover:bg-purple-200 text-purple-900 rounded-lg text-xs font-bold font-mono transition-all disabled:opacity-40"
                      >
                        Tudo
                      </button>
                    </div>

                    <div className="relative">
                      <input
                        type="text"
                        value={amountInput}
                        onChange={(e) => setAmountInput(e.target.value)}
                        placeholder="Ex: 2,00"
                        className="w-full p-3 border border-neutral-200 rounded-xl text-sm font-mono font-black text-neutral-900 bg-white focus:outline-none focus:ring-2 focus:ring-purple-600"
                      />
                      <span className="absolute right-3 top-3.5 text-xs font-bold text-neutral-400">
                        Lilas
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={handleProceedToConfirm}
                      className="w-full mt-3 py-3.5 bg-yellow-400 hover:bg-yellow-300 text-neutral-900 font-black text-xs rounded-xl shadow-sm transition-all cursor-pointer flex items-center justify-center space-x-2 active:scale-98"
                    >
                      <span>Avançar para Confirmação</span>
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* STEP 2: CONFIRMATION */}
            {step === "confirm" && recipient && (
              <div className="space-y-4">
                <div className="p-4 bg-purple-50 border border-purple-200 rounded-2xl space-y-3">
                  <h3 className="text-xs font-black text-purple-950 uppercase tracking-wider flex items-center gap-1.5 border-b border-purple-200/80 pb-2">
                    <ShieldCheck className="w-4 h-4 text-purple-700" />
                    <span>Confirmar Transferência de Lilas</span>
                  </h3>

                  <div className="text-xs space-y-2">
                    <div className="flex justify-between items-center py-1 border-b border-neutral-200/50">
                      <span className="text-neutral-500">Destinatário:</span>
                      <strong className="text-neutral-900 font-bold">{recipient.name}</strong>
                    </div>

                    <div className="flex justify-between items-center py-1 border-b border-neutral-200/50">
                      <span className="text-neutral-500">Banca Principal:</span>
                      <span className="text-neutral-800 font-semibold">
                        {recipient.primaryBancaName}
                      </span>
                    </div>

                    <div className="flex justify-between items-center py-1 border-b border-neutral-200/50">
                      <span className="text-neutral-500">Código DUCMA:</span>
                      <span className="font-mono font-bold text-purple-900">
                        {recipient.ducmaCode}
                      </span>
                    </div>

                    <div className="flex justify-between items-center py-1">
                      <span className="text-neutral-500 font-bold">Quantidade a Enviar:</span>
                      <span className="font-mono font-black text-base text-purple-900">
                        {formatLilas(parseFloat(amountInput.replace(",", ".")))}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-[11px] text-amber-900 leading-relaxed">
                  Confirma a transferência de{" "}
                  <strong>{formatLilas(parseFloat(amountInput.replace(",", ".")))}</strong> para{" "}
                  <strong>{recipient.name}</strong>? Esta ação é definitiva e sincronizada em tempo
                  real.
                </div>

                <div className="flex gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setStep("search")}
                    disabled={processing}
                    className="flex-1 py-3 bg-neutral-100 hover:bg-neutral-200 text-neutral-700 text-xs font-bold rounded-xl transition-all cursor-pointer"
                  >
                    Voltar / Alterar
                  </button>

                  <button
                    type="button"
                    onClick={handleExecuteTransfer}
                    disabled={processing}
                    className="flex-1 py-3 bg-purple-800 hover:bg-purple-900 text-white text-xs font-black rounded-xl transition-all cursor-pointer flex items-center justify-center space-x-1.5 shadow-sm active:scale-98 disabled:opacity-50"
                  >
                    {processing ? (
                      <>
                        <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                        <span>Transferindo...</span>
                      </>
                    ) : (
                      <>
                        <Send className="w-4 h-4" />
                        <span>Confirmar Transferência</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            )}

            {/* STEP 3: SUCCESS */}
            {step === "success" && successDetails && (
              <div className="text-center py-6 space-y-4 animate-fade-in">
                <div className="w-16 h-16 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center mx-auto shadow-sm">
                  <CheckCircle2 className="w-10 h-10" />
                </div>

                <div>
                  <h3 className="text-lg font-black text-neutral-900">Transferência Concluída!</h3>
                  <p className="text-xs text-neutral-500 mt-1">
                    As Lilas foram creditadas instantaneamente na conta do destinatário.
                  </p>
                </div>

                <div className="p-4 bg-neutral-50 border border-neutral-200 rounded-2xl text-xs space-y-2 max-w-sm mx-auto text-left">
                  <div className="flex justify-between">
                    <span className="text-neutral-500">Destinatário:</span>
                    <strong className="text-neutral-900 font-bold">
                      {successDetails.recipientName}
                    </strong>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-neutral-500">Valor Enviado:</span>
                    <span className="font-mono font-bold text-emerald-600">
                      +{formatLilas(successDetails.amount)}
                    </span>
                  </div>
                  <div className="flex justify-between border-t border-neutral-200 pt-2">
                    <span className="text-neutral-600 font-bold">Novo Saldo Disponível:</span>
                    <span className="font-mono font-black text-neutral-900">
                      {formatLilas(successDetails.newBalance)}
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={onClose}
                  className="w-full py-3.5 bg-neutral-900 hover:bg-neutral-800 text-white text-xs font-bold rounded-xl transition-all cursor-pointer shadow-sm"
                >
                  Concluir
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </PortalModal>
  );
};
