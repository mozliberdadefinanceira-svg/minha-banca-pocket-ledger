import React, { useState, useEffect, useRef } from "react";
import {
  X,
  Sparkles,
  ArrowRight,
  Upload,
  CheckCircle2,
  AlertCircle,
  Copy,
  Check,
  Receipt,
  Coins,
} from "lucide-react";
import { User, LilasPurchaseReceipt } from "../types";
import {
  getLilasPurchaseConfig,
  formatLilas,
  getUserLilasBalance,
  submitLilasPurchaseReceipt,
  approveLilasPurchaseReceipt,
  LilasPurchaseLimits,
} from "../services/lilasService";
import {
  getCheckoutConfig,
  CheckoutConfig,
  DEFAULT_CONFIGS,
} from "../services/checkoutConfigService";
import PortalModal from "./PortalModal";
import { triggerProcessing } from "../lib/processing";

interface BuyLilasModalProps {
  user: User;
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: (receipt: LilasPurchaseReceipt) => void;
}

export const BuyLilasModal: React.FC<BuyLilasModalProps> = ({
  user,
  isOpen,
  onClose,
  onSuccess,
}) => {
  const config: LilasPurchaseLimits = getLilasPurchaseConfig(user);
  const isBrasil = config.country === "BR";
  const currentBalance = getUserLilasBalance(user);

  // Steps: 'amount' -> 'payment' -> 'confirm' -> 'success'
  const [step, setStep] = useState<"amount" | "payment" | "success">("amount");

  // Bidirectional synced inputs
  const [amountStr, setAmountStr] = useState<string>(isBrasil ? "20" : "100");
  const [lilasStr, setLilasStr] = useState<string>(isBrasil ? "2.00" : "2.00");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Payment Method
  const [paymentMethod, setPaymentMethod] = useState<string>(isBrasil ? "pix" : "mpesa");

  // Proof / Receipt Upload
  const [receiptType, setReceiptType] = useState<"upload" | "sms">("upload");
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [receiptPreview, setReceiptPreview] = useState<string | null>(null);
  const [smsText, setSmsText] = useState<string>("");
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [copiedKey, setCopiedKey] = useState<boolean>(false);
  const [submittedReceipt, setSubmittedReceipt] = useState<LilasPurchaseReceipt | null>(null);

  // Official System Payment Configuration
  const [checkoutConfig, setCheckoutConfig] = useState<CheckoutConfig>(DEFAULT_CONFIGS);

  // Initialize or reset when modal opens
  useEffect(() => {
    if (isOpen) {
      setStep("amount");
      const defaultAmount = isBrasil ? "20" : "100";
      const defaultLilas = isBrasil ? "2.00" : "2.00";
      setAmountStr(defaultAmount);
      setLilasStr(defaultLilas);
      setErrorMsg(null);
      setReceiptFile(null);
      setReceiptPreview(null);
      setSmsText("");
      setIsSubmitting(false);
      setSubmittedReceipt(null);
      setPaymentMethod(isBrasil ? "pix" : "mpesa");

      // Fetch official system checkout payment config from single source
      getCheckoutConfig()
        .then((cfg) => {
          if (cfg) setCheckoutConfig(cfg);
        })
        .catch((err) => {
          console.warn("[BuyLilasModal] Error loading system payment config:", err);
        });
    }
  }, [isOpen, isBrasil]);

  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  // Handle ESC key and mobile hardware back button to reliably close
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onCloseRef.current();
      }
    };
    window.addEventListener("keydown", handleKeyDown);

    const stateId = `buy_lilas_modal_${Date.now()}`;
    let pushedState = false;
    try {
      window.history.pushState({ modal: stateId }, "");
      pushedState = true;
    } catch (_) {}

    const handlePopState = () => {
      pushedState = false;
      onCloseRef.current();
    };
    window.addEventListener("popstate", handlePopState);

    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("popstate", handlePopState);
      if (pushedState && window.history.state?.modal === stateId) {
        try {
          window.history.back();
        } catch (_) {}
      }
    };
  }, [isOpen]);

  // Handle amount change
  const handleAmountChange = (val: string) => {
    setAmountStr(val);
    const num = parseFloat(val);
    if (!isNaN(num) && num > 0) {
      const calculatedLilas = Number((num / config.rate).toFixed(4));
      setLilasStr(String(calculatedLilas));
      validateAmount(num);
    } else {
      setLilasStr("");
      setErrorMsg(null);
    }
  };

  // Handle Lilas change
  const handleLilasChange = (val: string) => {
    setLilasStr(val);
    const num = parseFloat(val);
    if (!isNaN(num) && num > 0) {
      const calculatedAmount = Number((num * config.rate).toFixed(2));
      setAmountStr(String(calculatedAmount));
      validateAmount(calculatedAmount);
    } else {
      setAmountStr("");
      setErrorMsg(null);
    }
  };

  const validateAmount = (num: number): boolean => {
    if (isNaN(num) || num <= 0) {
      setErrorMsg("Introduza um valor válido superior a zero.");
      return false;
    }
    if (num < config.minAmount) {
      setErrorMsg(`Valor abaixo do mínimo permitido (${config.minAmount} ${config.currency}).`);
      return false;
    }
    if (num > config.maxAmount) {
      setErrorMsg(`Valor acima do máximo permitido (${config.maxAmount} ${config.currency}).`);
      return false;
    }
    setErrorMsg(null);
    return true;
  };

  const handleProceedToPayment = () => {
    const num = parseFloat(amountStr);
    if (!validateAmount(num)) return;
    setStep("payment");
  };

  const currentAmountNum = parseFloat(amountStr) || 0;
  const currentLilasNum = parseFloat(lilasStr) || 0;
  const projectedBalance = Number((currentBalance + currentLilasNum).toFixed(4));

  // Extract official payment configuration details from single system source
  const mzPlan = checkoutConfig.MZ?.mensal || DEFAULT_CONFIGS.MZ.mensal;
  const officialMpesaPhone = mzPlan.mpesaPhone || "84 129 1074";
  const officialMpesaName = mzPlan.mpesaName || "DURCERTO";
  const officialMmolaPhone = mzPlan.mmolaPhone || "87 803 0659";
  const officialMmolaName = mzPlan.mmolaName || "DUCERTO ARLINDO";
  const officialBancoName = mzPlan.bancoName || "DUCERTO ARLINDO MUCHIUA";
  const officialBancoNumber = mzPlan.bancoNumber || "962933260";
  const officialPixKey =
    checkoutConfig.BR?.mensal?.pixKey || config.pixKey || "manotchiwassdam@gmail.com";

  const handleCopyPix = () => {
    if (officialPixKey) {
      navigator.clipboard.writeText(officialPixKey);
      setCopiedKey(true);
      setTimeout(() => setCopiedKey(false), 2500);
      triggerProcessing("Chave Pix copiada com sucesso!", 2000, "info");
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      setReceiptFile(file);
      const reader = new FileReader();
      reader.onload = (uploadEvent) => {
        setReceiptPreview(uploadEvent.target?.result as string);
      };
      reader.readAsDataURL(file);
    }
  };

  const handleSubmitProof = async () => {
    const numAmount = parseFloat(amountStr);
    const numLilas = parseFloat(lilasStr);
    if (!validateAmount(numAmount)) return;

    if (receiptType === "upload" && !receiptPreview && !receiptFile) {
      triggerProcessing("Selecione ou carregue o ficheiro do comprovativo.", 3000, "warning");
      return;
    }
    if (receiptType === "sms" && !smsText.trim()) {
      triggerProcessing("Cole o texto do SMS recebido da operadora ou banco.", 3000, "warning");
      return;
    }

    let targetDetails = "";
    if (isBrasil) {
      targetDetails = `Pix (${officialPixKey})`;
    } else if (paymentMethod === "mpesa") {
      targetDetails = `M-Pesa: ${officialMpesaPhone} (${officialMpesaName})`;
    } else if (paymentMethod === "emola") {
      targetDetails = `e-Mola: ${officialMmolaPhone} (${officialMmolaName})`;
    } else {
      targetDetails = `Banco: ${officialBancoName} (Conta/NIB: ${officialBancoNumber})`;
    }

    setIsSubmitting(true);
    try {
      // 1. Enviar para a IA de Auditoria Financeira do aplicativo (/api/verify-payment)
      let aiVerificationResult: any = null;
      let isAiApproved = false;

      try {
        const verifyRes = await fetch("/api/verify-payment", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            image: receiptType === "upload" ? receiptPreview || undefined : undefined,
            mimeType: receiptType === "upload" && receiptFile ? receiptFile.type : "image/jpeg",
            text: receiptType === "sms" ? smsText.trim() : undefined,
            expectedAmount: numAmount,
            expectedRecipient: targetDetails,
            expectedPlan: `Lilas (${numLilas} Lilas)`,
            planId: "lilas_purchase",
            planName: `Compra de Lilas (${numLilas} Lilas)`,
            country: config.country,
            currency: config.currency,
            paymentMethod,
            userId: user.firebaseUid || user.id?.toString(),
          }),
        });

        if (verifyRes.ok) {
          aiVerificationResult = await verifyRes.json();
          isAiApproved = Boolean(aiVerificationResult && aiVerificationResult.approved);
        }
      } catch (aiErr) {
        console.warn(
          "[BuyLilasModal] Verificação por IA indisponível ou falhou, mantendo fluxo pendente:",
          aiErr,
        );
      }

      // 2. Submeter recibo no Firestore
      const receipt = await submitLilasPurchaseReceipt({
        userUid: user.firebaseUid || user.id?.toString() || "anonymous",
        userName: user.fullName || user.ownerName || user.shopName || "Utilizador",
        userPhone: user.phone || "",
        userDucmaCode: user.ducmaCode || "",
        country: config.country,
        amount: numAmount,
        lilasAmount: numLilas,
        paymentMethod,
        targetDetails,
        receiptUrl: receiptPreview || undefined,
        receiptText: smsText.trim() || undefined,
        aiVerified: isAiApproved,
        aiVerificationResult,
      });

      // 3. Se a IA aprovou, aprovar e creditar Lilas automaticamente em tempo real!
      if (isAiApproved) {
        try {
          await approveLilasPurchaseReceipt(receipt.id, "system_ai");
          receipt.status = "confirmed";
          receipt.credited = true;
          triggerProcessing(
            `Aprovado pela IA! ${formatLilas(numLilas)} adicionadas ao seu saldo em tempo real.`,
            4500,
            "success",
          );
        } catch (approvalErr) {
          console.error("[BuyLilasModal] Erro ao creditar automaticamente:", approvalErr);
        }
      } else {
        triggerProcessing("Comprovativo submetido para validação manual da equipa.", 4000, "info");
      }

      setSubmittedReceipt(receipt);
      setStep("success");
      if (onSuccess) onSuccess(receipt);
    } catch (err: any) {
      console.error(err);
      triggerProcessing(
        err.message || "Erro ao enviar comprovativo. Tente novamente.",
        4000,
        "warning",
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!isOpen) return null;

  return (
    <PortalModal>
      <div
        className="fixed inset-0 z-[9999] bg-black/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
        onClick={(e) => {
          if (e.target === e.currentTarget) {
            e.stopPropagation();
            onClose();
          }
        }}
      >
        <div
          className="bg-white rounded-3xl max-w-lg w-full mx-auto shadow-2xl border border-neutral-100 overflow-hidden flex flex-col my-auto max-h-[92vh] relative"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Header */}
          <div className="bg-gradient-to-r from-purple-800 via-indigo-900 to-purple-900 text-white p-5 sm:p-6 shrink-0 relative pr-16 select-none">
            <button
              type="button"
              id="btn-close-buy-lilas-x"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                onClose();
              }}
              className="absolute top-3.5 right-3.5 w-11 h-11 flex items-center justify-center text-white/95 hover:text-white bg-white/15 hover:bg-white/25 active:bg-white/35 rounded-full transition-all cursor-pointer z-50 touch-manipulation shadow-xs"
              title="Fechar janela (X)"
              aria-label="Fechar janela"
            >
              <X className="w-5 h-5 stroke-[2.8]" />
            </button>

            <div className="flex items-center space-x-3">
              <div className="w-12 h-12 rounded-2xl bg-yellow-400 text-neutral-900 flex items-center justify-center font-black shadow-md shrink-0">
                <Sparkles className="w-6 h-6" />
              </div>
              <div>
                <div className="flex items-center space-x-2">
                  <h3 className="text-lg font-black text-white tracking-tight">Comprar Lilas</h3>
                  <span className="text-[10px] bg-yellow-400 text-neutral-900 font-extrabold px-2 py-0.5 rounded-full uppercase tracking-wider">
                    {config.country === "BR" ? "Brasil" : "Moçambique"}
                  </span>
                </div>
                <p className="text-xs text-purple-200 mt-0.5">
                  1 Lila ={" "}
                  <strong>
                    {config.rate} {config.currency}
                  </strong>{" "}
                  • Crédito interno operacional
                </p>
              </div>
            </div>

            {/* Negative balance alert if applicable */}
            {currentBalance < 0 && (
              <div className="mt-3.5 p-3 rounded-xl bg-red-500/20 border border-red-400/40 text-xs text-red-100 flex items-start space-x-2.5">
                <AlertCircle className="w-4 h-4 text-red-300 shrink-0 mt-0.5" />
                <div>
                  <strong className="block text-white font-bold">
                    Aviso de Saldo Negativo: {formatLilas(currentBalance)}
                  </strong>
                  <span>
                    Esta compra será utilizada prioritariamente para compensar o saldo negativo
                    decorrente de anulações.
                  </span>
                </div>
              </div>
            )}
          </div>

          {/* Modal Body */}
          <div className="p-5 sm:p-6 overflow-y-auto space-y-5">
            {/* STEP 1: AMOUNT SELECTION */}
            {step === "amount" && (
              <div className="space-y-5">
                {/* Guidelines banner */}
                <div className="p-3.5 bg-purple-50/80 border border-purple-200 rounded-2xl flex items-start space-x-3">
                  <Coins className="w-5 h-5 text-purple-600 shrink-0 mt-0.5" />
                  <div className="text-xs text-purple-900 space-y-1">
                    <p className="font-bold">{config.hint}</p>
                    <p className="text-[11px] text-purple-700/90 leading-relaxed">
                      Digite o valor que deseja pagar ou a quantidade de Lilas pretendida. O sistema
                      calcula a conversão automaticamente com base na taxa oficial.
                    </p>
                  </div>
                </div>

                {/* Synced Inputs */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {/* Field 1: Valor a pagar */}
                  <div className="space-y-1.5">
                    <label className="block text-xs font-black text-neutral-700 uppercase tracking-wider">
                      Valor a Pagar ({config.currency})
                    </label>
                    <div className="relative">
                      <input
                        type="number"
                        step={isBrasil ? "0.50" : "1"}
                        min={config.minAmount}
                        max={config.maxAmount}
                        value={amountStr}
                        onChange={(e) => handleAmountChange(e.target.value)}
                        placeholder={`Ex: ${isBrasil ? "20" : "100"}`}
                        className="w-full px-4 py-3.5 bg-neutral-50 border-2 border-neutral-200 rounded-2xl text-base font-black text-neutral-900 font-mono focus:bg-white focus:border-purple-600 focus:outline-none transition-all"
                      />
                      <span className="absolute right-3.5 top-1/2 -translate-y-1/2 text-xs font-bold text-neutral-400">
                        {config.currency}
                      </span>
                    </div>
                    <span className="text-[10px] text-neutral-400 block">
                      Mín: {config.minAmount} {config.currency} • Máx: {config.maxAmount}{" "}
                      {config.currency}
                    </span>
                  </div>

                  {/* Field 2: Quantidade de Lilas */}
                  <div className="space-y-1.5">
                    <label className="block text-xs font-black text-purple-900 uppercase tracking-wider">
                      Vai Receber (Lilas)
                    </label>
                    <div className="relative">
                      <input
                        type="number"
                        step="0.10"
                        min={config.minLilas}
                        max={config.maxLilas}
                        value={lilasStr}
                        onChange={(e) => handleLilasChange(e.target.value)}
                        placeholder="Ex: 2.00"
                        className="w-full px-4 py-3.5 bg-purple-50/60 border-2 border-purple-300 rounded-2xl text-base font-black text-purple-950 font-mono focus:bg-white focus:border-purple-600 focus:outline-none transition-all"
                      />
                      <span className="absolute right-3.5 top-1/2 -translate-y-1/2 text-xs font-bold text-purple-600">
                        Lilas
                      </span>
                    </div>
                    <span className="text-[10px] text-purple-600 font-medium block">
                      Mín: {formatLilas(config.minLilas)} • Máx: {formatLilas(config.maxLilas)}
                    </span>
                  </div>
                </div>

                {/* Validation Error Message */}
                {errorMsg && (
                  <div className="p-3 bg-red-50 border border-red-200 text-red-700 text-xs font-bold rounded-xl flex items-center space-x-2 animate-shake">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{errorMsg}</span>
                  </div>
                )}

                {/* Quick amount suggestions */}
                <div className="space-y-1.5">
                  <span className="text-[10px] font-bold text-neutral-400 uppercase tracking-wider block">
                    Sugestões Rápidas:
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {(isBrasil ? [5, 10, 20, 50, 100, 200] : [10, 20, 50, 100, 250, 500, 1000]).map(
                      (val) => {
                        const l = Number((val / config.rate).toFixed(2));
                        const isSelected = Math.abs(currentAmountNum - val) < 0.01;
                        return (
                          <button
                            key={val}
                            type="button"
                            onClick={() => {
                              handleAmountChange(String(val));
                            }}
                            className={`px-3 py-2 rounded-xl text-xs font-black transition-all cursor-pointer ${
                              isSelected
                                ? "bg-purple-700 text-white shadow-sm"
                                : "bg-neutral-100 hover:bg-neutral-200 text-neutral-700"
                            }`}
                          >
                            {val} {config.currency} ({formatLilas(l)})
                          </button>
                        );
                      },
                    )}
                  </div>
                </div>

                {/* Summary calculation card */}
                <div className="p-4 bg-neutral-900 text-white rounded-2xl space-y-2.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-neutral-400 font-medium">Saldo Atual de Lilas:</span>
                    <span className="font-mono font-bold text-white">
                      {formatLilas(currentBalance)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-neutral-400 font-medium">Créditos Desta Compra:</span>
                    <span className="font-mono font-bold text-yellow-300">
                      +{formatLilas(currentLilasNum)}
                    </span>
                  </div>
                  <div className="pt-2 border-t border-neutral-800 flex items-center justify-between text-sm">
                    <span className="font-bold text-neutral-200">Saldo Após Aprovação:</span>
                    <span className="font-mono font-black text-emerald-400 text-base">
                      {formatLilas(projectedBalance)}
                    </span>
                  </div>
                </div>

                {/* Continue button */}
                <button
                  type="button"
                  onClick={handleProceedToPayment}
                  disabled={!!errorMsg || currentAmountNum <= 0}
                  className="w-full py-4 bg-purple-700 hover:bg-purple-800 disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm font-black rounded-2xl transition-all shadow-md cursor-pointer flex items-center justify-center space-x-2"
                >
                  <span>
                    Continuar para Pagamento ({currentAmountNum} {config.currency})
                  </span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            )}

            {/* STEP 2: PAYMENT & PROOF SUBMISSION */}
            {step === "payment" && (
              <div className="space-y-5">
                {/* Back button & Summary */}
                <div className="flex items-center justify-between border-b border-neutral-100 pb-3">
                  <button
                    type="button"
                    onClick={() => setStep("amount")}
                    className="text-xs font-bold text-purple-700 hover:text-purple-900 cursor-pointer"
                  >
                    ← Alterar valor ({currentAmountNum} {config.currency})
                  </button>
                  <span className="text-xs font-bold text-neutral-500">
                    A receber:{" "}
                    <strong className="text-purple-900">{formatLilas(currentLilasNum)}</strong>
                  </span>
                </div>

                {/* Payment Method Selector */}
                {isBrasil ? (
                  /* BRASIL: EXCLUSIVELY VIA PIX TO manotchiwassdam@gmail.com */
                  <div className="p-4.5 bg-emerald-50/80 border-2 border-emerald-400/80 rounded-2xl space-y-3">
                    <div className="flex items-center space-x-2 text-emerald-950 font-black text-sm">
                      <Receipt className="w-4 h-4 text-emerald-600" />
                      <span>Transferência Bancária via Pix (Brasil)</span>
                    </div>

                    <p className="text-xs text-emerald-900 leading-relaxed font-medium">
                      Para o Brasil, o pagamento das Lilas é realizado exclusivamente por
                      transferência bancária via Pix. Utilize a chave Pix oficial indicada abaixo:
                    </p>

                    {/* Official Pix Key Display */}
                    <div className="p-3 bg-white border border-emerald-300 rounded-xl space-y-1">
                      <span className="text-[10px] font-black uppercase tracking-wider text-emerald-700 block">
                        Chave Pix Oficial (E-mail):
                      </span>
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-black font-mono text-neutral-900 select-all">
                          {officialPixKey}
                        </span>
                        <button
                          type="button"
                          onClick={handleCopyPix}
                          className="px-2.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-lg transition-all cursor-pointer flex items-center space-x-1"
                        >
                          {copiedKey ? (
                            <Check className="w-3.5 h-3.5" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                          <span>{copiedKey ? "Copiado!" : "Copiar"}</span>
                        </button>
                      </div>
                    </div>

                    <p className="text-[11px] text-emerald-800 font-bold">
                      Valor a transferir:{" "}
                      <strong className="text-neutral-900 text-xs">
                        R$ {currentAmountNum.toFixed(2)}
                      </strong>
                    </p>
                  </div>
                ) : (
                  /* MOÇAMBIQUE: M-PESA, E-MOLA, BANCO */
                  <div className="space-y-3">
                    <label className="block text-xs font-black text-neutral-700 uppercase tracking-wider">
                      Escolha a Forma de Envio (Moçambique):
                    </label>
                    <div className="grid grid-cols-3 gap-2">
                      <button
                        type="button"
                        onClick={() => setPaymentMethod("mpesa")}
                        className={`py-2.5 px-2 rounded-xl text-xs font-black uppercase transition-all cursor-pointer ${
                          paymentMethod === "mpesa"
                            ? "bg-red-600 text-white shadow-sm"
                            : "bg-neutral-100 text-neutral-600 hover:bg-neutral-200"
                        }`}
                      >
                        M-Pesa
                      </button>
                      <button
                        type="button"
                        onClick={() => setPaymentMethod("emola")}
                        className={`py-2.5 px-2 rounded-xl text-xs font-black uppercase transition-all cursor-pointer ${
                          paymentMethod === "emola"
                            ? "bg-orange-500 text-white shadow-sm"
                            : "bg-neutral-100 text-neutral-600 hover:bg-neutral-200"
                        }`}
                      >
                        e-Mola
                      </button>
                      <button
                        type="button"
                        onClick={() => setPaymentMethod("bank_transfer")}
                        className={`py-2.5 px-2 rounded-xl text-xs font-black uppercase transition-all cursor-pointer ${
                          paymentMethod === "bank_transfer"
                            ? "bg-blue-600 text-white shadow-sm"
                            : "bg-neutral-100 text-neutral-600 hover:bg-neutral-200"
                        }`}
                      >
                        Banco
                      </button>
                    </div>

                    {/* Operator Account Instructions */}
                    <div className="p-3.5 bg-neutral-50 border border-neutral-200 rounded-xl space-y-1.5 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-bold text-neutral-400 uppercase">
                          Titular da Conta:
                        </span>
                        <strong className="text-neutral-900">
                          {paymentMethod === "mpesa"
                            ? officialMpesaName
                            : paymentMethod === "emola"
                              ? officialMmolaName
                              : officialBancoName}
                        </strong>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-bold text-neutral-400 uppercase">
                          {paymentMethod === "bank_transfer"
                            ? "Conta Bancária / NIB:"
                            : "Número de Envio:"}
                        </span>
                        <strong className="text-neutral-900 font-mono text-sm">
                          {paymentMethod === "mpesa"
                            ? officialMpesaPhone
                            : paymentMethod === "emola"
                              ? officialMmolaPhone
                              : officialBancoNumber}
                        </strong>
                      </div>
                      <div className="pt-1.5 border-t border-neutral-200 flex items-center justify-between text-neutral-700">
                        <span>Valor Exato a Transferir:</span>
                        <strong className="text-purple-900 font-mono text-sm">
                          {currentAmountNum} MT
                        </strong>
                      </div>
                    </div>
                  </div>
                )}

                {/* Upload or SMS proof tabs */}
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-black text-neutral-700 uppercase tracking-wider">
                      Comprovativo do Pagamento:
                    </label>
                    <div className="flex items-center space-x-1 text-xs">
                      <button
                        type="button"
                        onClick={() => setReceiptType("upload")}
                        className={`px-2.5 py-1 rounded-lg font-bold transition-all cursor-pointer ${
                          receiptType === "upload"
                            ? "bg-purple-100 text-purple-900"
                            : "text-neutral-400 hover:text-neutral-700"
                        }`}
                      >
                        Imagem / PDF
                      </button>
                      <button
                        type="button"
                        onClick={() => setReceiptType("sms")}
                        className={`px-2.5 py-1 rounded-lg font-bold transition-all cursor-pointer ${
                          receiptType === "sms"
                            ? "bg-purple-100 text-purple-900"
                            : "text-neutral-400 hover:text-neutral-700"
                        }`}
                      >
                        Texto SMS
                      </button>
                    </div>
                  </div>

                  {receiptType === "upload" ? (
                    <div className="space-y-2">
                      <label className="flex flex-col items-center justify-center p-5 border-2 border-dashed border-neutral-300 hover:border-purple-500 rounded-2xl cursor-pointer bg-neutral-50/50 hover:bg-purple-50/30 transition-all text-center">
                        <Upload className="w-7 h-7 text-neutral-400 mb-1.5" />
                        <span className="text-xs font-bold text-neutral-700">
                          {receiptFile ? receiptFile.name : "Toque para selecionar imagem ou PDF"}
                        </span>
                        <span className="text-[10px] text-neutral-400 mt-0.5">
                          Tire uma captura de tela do comprovativo ou selecione da galeria
                        </span>
                        <input
                          type="file"
                          accept="image/*,application/pdf"
                          onChange={handleFileChange}
                          className="hidden"
                        />
                      </label>

                      {receiptPreview && (
                        <div className="relative rounded-xl overflow-hidden border border-neutral-200 max-h-40 bg-neutral-100 flex items-center justify-center">
                          <img
                            src={receiptPreview}
                            alt="Comprovativo"
                            className="max-h-40 object-contain"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              setReceiptFile(null);
                              setReceiptPreview(null);
                            }}
                            className="absolute top-2 right-2 p-1 bg-black/60 text-white rounded-full hover:bg-black"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      <textarea
                        rows={3}
                        value={smsText}
                        onChange={(e) => setSmsText(e.target.value)}
                        placeholder="Cole aqui a mensagem SMS completa recebida confirmando a transação..."
                        className="w-full p-3 bg-neutral-50 border border-neutral-200 rounded-xl text-xs text-neutral-800 focus:bg-white focus:border-purple-600 focus:outline-none"
                      />
                    </div>
                  )}
                </div>

                {/* Important notice */}
                <div className="p-3 bg-purple-50/80 border border-purple-200 rounded-xl text-[11px] text-purple-950 leading-relaxed space-y-1">
                  <div className="flex items-center space-x-1.5 font-black text-purple-900">
                    <Sparkles className="w-3.5 h-3.5 text-purple-600 shrink-0" />
                    <span>Auditoria Inteligente em Tempo Real</span>
                  </div>
                  <p>
                    O seu comprovativo será analisado instantaneamente pela IA do Minha Banca. Se os
                    dados forem validados, as Lilas serão{" "}
                    <strong>creditadas imediatamente no seu saldo</strong>.
                  </p>
                </div>

                {/* Submit button */}
                <button
                  type="button"
                  onClick={handleSubmitProof}
                  disabled={isSubmitting}
                  className="w-full py-4 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-sm font-black rounded-2xl transition-all shadow-md cursor-pointer flex items-center justify-center space-x-2"
                >
                  {isSubmitting ? (
                    <span className="flex items-center space-x-2">
                      <Sparkles className="w-4 h-4 animate-spin text-yellow-300" />
                      <span>A validar com Inteligência Artificial...</span>
                    </span>
                  ) : (
                    <>
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Submeter Comprovativo de Compra</span>
                    </>
                  )}
                </button>
              </div>
            )}

            {/* STEP 3: SUCCESS CONFIRMATION */}
            {step === "success" && (
              <div className="text-center py-6 space-y-4">
                <div
                  className={`w-16 h-16 rounded-full flex items-center justify-center mx-auto shadow-sm ${
                    submittedReceipt?.status === "confirmed" || submittedReceipt?.aiVerified
                      ? "bg-emerald-100 text-emerald-600"
                      : "bg-amber-100 text-amber-700"
                  }`}
                >
                  <CheckCircle2 className="w-8 h-8" />
                </div>

                <div className="space-y-1.5">
                  <h4 className="text-lg font-black text-neutral-900">
                    {submittedReceipt?.status === "confirmed" || submittedReceipt?.aiVerified
                      ? "Lilas Creditadas Instantaneamente!"
                      : "Comprovativo Submetido com Sucesso!"}
                  </h4>
                  <p className="text-xs text-neutral-600 max-w-sm mx-auto leading-relaxed">
                    {submittedReceipt?.status === "confirmed" || submittedReceipt?.aiVerified ? (
                      <>
                        O seu pagamento foi auditado e aprovado com sucesso pela Inteligência
                        Artificial. Foram adicionadas{" "}
                        <strong>{formatLilas(currentLilasNum)}</strong> ao seu saldo em tempo real!
                      </>
                    ) : (
                      <>
                        O seu pedido de compra de <strong>{formatLilas(currentLilasNum)}</strong> (
                        {currentAmountNum} {config.currency}) foi registado e está em validação pela
                        equipa.
                      </>
                    )}
                  </p>
                </div>

                <div className="p-4 bg-neutral-50 border border-neutral-200 rounded-2xl max-w-xs mx-auto text-left text-xs space-y-1.5">
                  <div className="flex justify-between">
                    <span className="text-neutral-500">ID do Pedido:</span>
                    <span className="font-mono font-bold text-neutral-800">
                      {submittedReceipt?.id.slice(-8)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-neutral-500">Quantidade:</span>
                    <span className="font-bold text-purple-900">
                      {formatLilas(currentLilasNum)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-neutral-500">Valor Pago:</span>
                    <span className="font-bold text-neutral-900">
                      {currentAmountNum} {config.currency}
                    </span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-neutral-500">Estado:</span>
                    {submittedReceipt?.status === "confirmed" || submittedReceipt?.aiVerified ? (
                      <span className="font-bold text-emerald-800 bg-emerald-100 px-2 py-0.5 rounded text-[10px] flex items-center space-x-1">
                        <span>🟢 Aprovado (IA)</span>
                      </span>
                    ) : (
                      <span className="font-bold text-amber-800 bg-amber-100 px-2 py-0.5 rounded text-[10px] flex items-center space-x-1">
                        <span>🟡 Em Análise Manual</span>
                      </span>
                    )}
                  </div>
                </div>

                {submittedReceipt?.status !== "confirmed" &&
                  submittedReceipt?.aiVerificationResult?.explanation && (
                    <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl max-w-xs mx-auto text-left text-[11px] text-amber-900 leading-snug">
                      <strong>Análise Inicial IA:</strong>{" "}
                      {submittedReceipt.aiVerificationResult.explanation}
                    </div>
                  )}

                <p className="text-[11px] text-neutral-500">
                  {submittedReceipt?.status === "confirmed" || submittedReceipt?.aiVerified
                    ? "As suas Lilas já estão prontas a ser utilizadas para todas as operações."
                    : "A nossa equipa verificará o comprovativo em breve. Poderá acompanhar o estado no seu histórico."}
                </p>

                <button
                  type="button"
                  onClick={onClose}
                  className="px-6 py-3 bg-neutral-900 hover:bg-neutral-800 text-white text-xs font-black rounded-xl transition-all cursor-pointer shadow-sm"
                >
                  Concluir e Fechar
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </PortalModal>
  );
};
