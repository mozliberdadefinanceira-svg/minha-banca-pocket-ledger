import RejectionWhatsAppButton from "./RejectionWhatsAppButton";
import { useState, useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { manualPaymentSchema, temporaryAccess } from "../lib/manualPayment";
import { PendingReviewBanner } from "./PendingReviewBanner";
import {
  Upload,
  Sparkles,
  AlertCircle,
  CheckCircle,
  X,
  Copy,
  MessageSquare,
  Clock,
  ArrowLeft,
  ChevronRight,
  ShieldAlert,
  Loader2,
  FileText,
} from "lucide-react";
import { doc, collection, onSnapshot, query, where } from "@/app/shims/firestore";
import { db as firestoreDb, auth, handleFirestoreError, OperationType, setDoc, ensureFirebaseAuth } from "../firebase";
import { canonicalizePhone } from "../lib/pinUtils";
import { signInWithEmailAndPassword } from "@/app/shims/auth";
import { motion, AnimatePresence } from "motion/react";
import Logo from "./Logo";
import {
  notifyAdminNewReceiptUploaded,
  notifyAdminIaApprovedReceipt,
  notifyAdminIaRejectedReceipt,
  notifyAdminPaymentConfirmedAndActivated,
} from "../services/systemNotificationService";
import { formatCurrencyWithSymbol, ADMIN_PHONE } from "../lib/country";
import { calculateRenewalExpiry } from "../services/subscriptionService";
import { processPartnerRewardForPayment } from "../services/partnerService";
import { getCheckoutConfig, DEFAULT_CONFIGS } from "../services/checkoutConfigService";
import {
  getPlanDetails,
  getSubscriptionDetails,
  getCountryPlans,
} from "../services/subscriptionUtils";

interface CheckoutScreenProps {
  user: any;
  onLogout: () => void;
  onSubscriptionActivated: (updatedUser: any) => void;
  /** Applies a new profile state without leaving the checkout (e.g. temporary access). */
  onUserUpdate?: (updatedUser: any) => void;
  onClose?: () => void;
}

export default function CheckoutScreen({
  user,
  onLogout,
  onSubscriptionActivated,
  onUserUpdate,
  onClose,
}: CheckoutScreenProps) {
  const isUserPending = user?.paymentStatus === "pending_review" || temporaryAccess(user);
  const [step, setStep] = useState<
    "select_plan" | "checkout" | "upload_receipt" | "pending_review" | "rejected" | "success"
  >(isUserPending ? "pending_review" : "select_plan");
  const [selectedPlan, setSelectedPlan] = useState<string | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<"pix" | "mpesa" | "mmola" | "banco">("mpesa");
  const [checkoutConfig, setCheckoutConfig] = useState<any>(DEFAULT_CONFIGS);

  useEffect(() => {
    getCheckoutConfig().then((cfg) => {
      if (cfg) setCheckoutConfig(cfg);
    });
  }, []);

  // Upload States
  const [dragActive, setDragActive] = useState(false);
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [receiptBase64, setReceiptBase64] = useState<string>("");
  const [receiptText, setReceiptText] = useState("");
  const [holderName, setHolderName] = useState(user?.fullName || user?.name || "");

  // Processing & Error States
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [successMsg, setSuccessMsg] = useState("");
  const [aiEvaluation, setAiEvaluation] = useState<any>(null);
  const [pendingActivatedUser, setPendingActivatedUser] = useState<any>(null);
  const [isAuthReady, setIsAuthReady] = useState(false);

  useEffect(() => {
    const unsubAuth = auth.onAuthStateChanged((firebaseUser) => {
      setIsAuthReady(!!firebaseUser);
    });
    return () => unsubAuth();
  }, []);

  const country = user.country || "MZ";

  // Fetch configs from Cloud & Local Cache immediately on mount
  useEffect(() => {
    getCheckoutConfig().then((cfg) => {
      if (cfg) setCheckoutConfig(cfg);
    });

    const configRef = doc(firestoreDb, "settings", "checkout");
    const unsub = onSnapshot(
      configRef,
      (docSnap) => {
        if (docSnap.exists()) {
          const cloudData = docSnap.data();
          setCheckoutConfig({
            BR: cloudData.BR || DEFAULT_CONFIGS.BR,
            MZ: cloudData.MZ || DEFAULT_CONFIGS.MZ,
            testCode: cloudData.testCode || DEFAULT_CONFIGS.testCode,
          });
        }
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.GET, "settings/checkout");
        } catch (e) {
          console.error("Config listener error:", e);
        }
      },
    );

    // Default payment method depending on country
    if (country === "BR") {
      setPaymentMethod("pix");
    } else {
      setPaymentMethod("mpesa");
    }

    return () => unsub();
  }, [country]);

  const getExpiryMs = (val: any): number => {
    if (!val) return 0;
    if (typeof val.toDate === "function") return val.toDate().getTime();
    if (val.seconds !== undefined) return val.seconds * 1000;
    const d = new Date(val);
    return isNaN(d.getTime()) ? 0 : d.getTime();
  };

  const initialSubState = useRef({
    isActive: getSubscriptionDetails(user).isActive,
    expiresAtMs: getExpiryMs(user.subscriptionExpiresAt),
    plan: user.subscriptionPlan || "",
  });

  const onSubActivatedRef = useRef(onSubscriptionActivated);
  useEffect(() => {
    onSubActivatedRef.current = onSubscriptionActivated;
  }, [onSubscriptionActivated]);

  // Monitor real-time status of user's subscriptions in case admin approves it or plan activates
  useEffect(() => {
    if (!user.phone || !isAuthReady) return;

    // Listen to ALL documents that match the user's phone to self-heal split-brain scenarios
    const usersRef = collection(firestoreDb, "users");
    const q = query(usersRef, where("phone", "==", user.phone));

    const unsub = onSnapshot(
      q,
      (snap) => {
        let activeDocData: any = null;
        let hasStateChanged = false;

        snap.forEach((docSnap) => {
          const uData = docSnap.data();
          const subDetails = getSubscriptionDetails(uData);
          if (subDetails.isActive) {
            activeDocData = uData;
            const uExpiryMs = getExpiryMs(uData.subscriptionExpiresAt);

            // Check if subscription was newly activated OR extended/updated since checkout was opened
            if (!initialSubState.current.isActive) {
              hasStateChanged = true;
            } else if (
              uExpiryMs > initialSubState.current.expiresAtMs ||
              (uData.subscriptionPlan !== initialSubState.current.plan &&
                uExpiryMs >= initialSubState.current.expiresAtMs)
            ) {
              hasStateChanged = true;
            }
          }
        });

        if (activeDocData && hasStateChanged && activeDocData.paymentStatus !== "pending_review") {
          // Activated or extended! Trigger callback with the valid active subscription data
          onSubActivatedRef.current({ ...user, ...activeDocData });
        }
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.GET, `users by phone ${user.phone}`);
        } catch (e) {
          console.error("User subscription snapshot listener error:", e);
        }
      },
    );
    return () => unsub();
  }, [user.phone, isAuthReady]);

  const handleOpenWhatsApp = (message: string) => {
    const cleanPhone = ADMIN_PHONE.replace("+", "");
    const encodedMsg = encodeURIComponent(message);
    window.open(`https://wa.me/${cleanPhone}?text=${encodedMsg}`, "_blank");
  };

  const handleSelectPlan = async (plan: string) => {
    setSelectedPlan(plan);
    setStep("checkout");
  };

  const handleDrag = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === "dragenter" || e.type === "dragover") {
      setDragActive(true);
    } else if (e.type === "dragleave") {
      setDragActive(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);

    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      processFile(e.dataTransfer.files[0]);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      processFile(e.target.files[0]);
    }
  };

  const compressImage = (file: File): Promise<string> => {
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = (event) => {
        const img = new Image();
        img.onload = () => {
          const canvas = document.createElement("canvas");
          let width = img.width;
          let height = img.height;
          const maxDim = 900;

          if (width > maxDim || height > maxDim) {
            if (width > height) {
              height = Math.round((height * maxDim) / width);
              width = maxDim;
            } else {
              width = Math.round((width * maxDim) / height);
              height = maxDim;
            }
          }

          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext("2d");
          if (ctx) {
            ctx.drawImage(img, 0, 0, width, height);
            // Export as JPEG with 0.75 quality for optimal readability and ultra-compact payload
            const compressedBase64 = canvas.toDataURL("image/jpeg", 0.75);
            resolve(compressedBase64);
          } else {
            resolve(event.target?.result as string);
          }
        };
        img.onerror = () => {
          resolve(event.target?.result as string);
        };
        img.src = event.target?.result as string;
      };
      reader.onerror = () => {
        resolve("");
      };
      reader.readAsDataURL(file);
    });
  };

  const processFile = async (file: File) => {
    if (
      !["image/jpeg", "image/png", "image/webp", "application/pdf"].includes(file.type) ||
      file.size > 5 * 1024 * 1024
    ) {
      setError("Envie JPG, PNG, WEBP ou PDF com até 5 MB.");
      return;
    }
    setError("");
    setReceiptFile(file);
    setReceiptBase64("");
    if (file.type.startsWith("image/")) {
      try {
        const compressed = await compressImage(file);
        setReceiptBase64(compressed);
      } catch (e) {
        console.error("Image compression failed, using original:", e);
        const reader = new FileReader();
        reader.onloadend = () => {
          setReceiptBase64(reader.result as string);
        };
        reader.readAsDataURL(file);
      }
    } else {
      const reader = new FileReader();
      reader.onloadend = () => {
        setReceiptBase64(reader.result as string);
      };
      reader.readAsDataURL(file);
    }
  };

  const [copied, setCopied] = useState(false);

  const handleCopyText = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 3000);
  };

  const handleAnalyzePayment = async () => {
    setError("");

    if (!holderName || !holderName.trim()) {
      setError("Por favor, preencha o nome completo do titular antes de enviar o comprovativo.");
      const inputEl = document.getElementById("receipt-holder");
      if (inputEl) {
        inputEl.focus();
        inputEl.scrollIntoView({ behavior: "smooth", block: "center" });
      }
      return;
    }

    if (!receiptBase64 && !receiptText.trim()) {
      setError("Por favor, anexe a imagem/ficheiro do comprovativo ou cole o texto/SMS da transação.");
      return;
    }

    const payload = manualPaymentSchema.safeParse({
      planId: selectedPlan,
      holderName: holderName.trim(),
      text: receiptText,
      image: receiptBase64 || null,
      mimeType: receiptBase64.startsWith("data:image/jpeg;")
        ? "image/jpeg"
        : receiptFile?.type || null,
      fileName: receiptFile?.name || "",
      paymentMethod,
    });

    if (!payload.success) {
      setError(payload.error.issues[0]?.message || "Verifique os dados do comprovativo.");
      return;
    }

    setLoading(true);

    let currentUser = auth.currentUser;
    // The receipt must be filed under the account on screen, never a leftover session.
    const last9 = (v: unknown) => String(v ?? "").replace(/\D/g, "").slice(-9);
    if (currentUser && user?.phone && last9(currentUser.email?.split("@")[0]) !== last9(user.phone)) {
      try {
        await auth.signOut();
      } catch (e) {}
      currentUser = null;
    }
    if (!currentUser) {
      try {
        await ensureFirebaseAuth(user);
        currentUser = auth.currentUser;
      } catch (e) {
        console.warn("[CheckoutScreen] ensureFirebaseAuth warning:", e);
      }
    }

    if (!currentUser && user?.phone) {
      try {
        const sRes = await fetch("/api/ensure-auth-session", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ phone: user.phone, pin: user.pin, uid: user.uid || user.id }),
        });
        if (sRes.ok) {
          const sData = await sRes.json();
          if (sData.success && sData.email && sData.password) {
            const cred = await signInWithEmailAndPassword(auth, sData.email, sData.password);
            currentUser = cred.user;
          }
        }
      } catch (fErr) {
        console.warn("[CheckoutScreen] Secondary re-auth failed:", fErr);
      }
    }

    if (!currentUser) {
      setLoading(false);
      setError("A sua sessão expirou. Saia da conta e entre novamente com o seu número e PIN.");
      return;
    }

    let token = "";
    if (currentUser) {
      try {
        token = await currentUser.getIdToken();
      } catch (tErr) {
        console.warn("[CheckoutScreen] getIdToken failed:", tErr);
      }
    }

    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    if (token) {
      headers["Authorization"] = `Bearer ${token}`;
    }

    try {
      const response = await fetch("/api/verify-payment", {
        method: "POST",
        headers,
        body: JSON.stringify(payload.data),
      });
      const result = await response.json();
      if (!response.ok || !result.success)
        throw new Error(
          result.error || "Não foi possível guardar o comprovativo. Tente novamente.",
        );
      const activated = { ...user, ...result.user };
      setPendingActivatedUser(activated);
      // Unlock the 24-hour temporary access right away, even before "Aceder ao Painel".
      onUserUpdate?.(activated);
      setStep("success");
      setSuccessMsg(result.aiVerified
        ? "Comprovativo verificado automaticamente: nome, número e valor conferem. Já tem acesso total ao plano escolhido enquanto aguarda a confirmação do administrador."
        : "Comprovativo recebido! Tem acesso temporário completo ao plano escolhido por 24 horas enquanto aguarda aprovação manual. O período contratado só começa após a aprovação. Se houver rejeição ou o prazo terminar, o acesso temporário termina, mas os seus dados são preservados.",
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível enviar. Tente novamente.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="min-h-screen w-full bg-[#F3EDE2] text-neutral-800 flex flex-col p-4 sm:p-6 md:p-10 pb-28 sm:pb-32 overflow-x-hidden overflow-y-auto"
      id="checkout-root"
    >
      {/* HEADER BAR */}
      <header className="max-w-4xl w-full mx-auto flex flex-wrap justify-between items-center gap-3 py-3 sm:py-4 border-b border-neutral-200/90 shrink-0">
        <div className="flex items-center space-x-3">
          <Logo size={40} />
          <div>
            <h1 className="text-base font-black text-neutral-800 tracking-tight leading-none">
              Minha <span className="text-[#F97316]">Banca</span>
            </h1>
            <span className="text-[10px] text-neutral-500 font-bold uppercase tracking-wider block mt-1">
              Plataforma de Checkout
            </span>
          </div>
        </div>
        <div className="flex items-center space-x-2">
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 bg-[#F97316] hover:bg-[#EA580C] text-white rounded-xl text-xs font-bold transition-all cursor-pointer shadow-xs active:scale-95 flex items-center gap-1.5"
            >
              <ArrowLeft className="w-3.5 h-3.5 stroke-[2.5]" />
              <span>Voltar ao Aplicativo</span>
            </button>
          )}
          <button
            type="button"
            onClick={onLogout}
            className="px-3.5 py-2 bg-neutral-200/80 hover:bg-neutral-300 text-neutral-700 rounded-xl text-xs font-bold transition-all cursor-pointer"
          >
            Sair da Conta
          </button>
        </div>
      </header>

      {/* FLOATING WHATSAPP BUTTON */}
      <button
        type="button"
        onClick={() =>
          handleOpenWhatsApp(
            `Olá Suporte, preciso de ajuda com o pagamento da minha conta Minha Banca (${user.phone})`,
          )
        }
        className="fixed bottom-6 right-6 bg-[#25D366] hover:bg-[#128C7E] text-white p-3.5 sm:p-4 rounded-full shadow-lg shadow-green-600/30 z-50 flex items-center justify-center cursor-pointer transition-all active:scale-95"
        title="Falar com o Suporte"
      >
        <MessageSquare className="w-6 h-6 stroke-[2.5]" />
      </button>

      {/* COPIED TOAST FEEDBACK */}
      {copied && (
        <div className="fixed top-20 right-6 bg-neutral-900 text-white px-4 py-2.5 rounded-xl text-xs font-bold shadow-xl z-50 animate-fade-in flex items-center space-x-2">
          <CheckCircle className="w-4 h-4 text-emerald-400" />
          <span>Copiado para a área de transferência!</span>
        </div>
      )}

      {/* MAIN CONTENT AREA */}
      <main className="flex-1 max-w-4xl w-full mx-auto flex flex-col justify-start py-6 sm:py-8 space-y-6">
        {user.lastCancellationReason && user.paymentStatus === "rejected" && (
          <div
            role="alert"
            className="mb-4 rounded-lg border border-destructive p-4 text-destructive"
          >
            Pagamento rejeitado: {user.lastCancellationReason}. O acesso temporário foi encerrado;
            os seus dados estão preservados.
            <div><RejectionWhatsAppButton user={user} /></div>
          </div>
        )}
        {user.paymentStatus === "pending_review" &&
          new Date(user.temporaryAccessExpiresAt || 0).getTime() <= Date.now() && (
            <div role="status" className="mb-4 rounded-lg border border-border p-4 text-foreground">
              As 24 horas de acesso temporário terminaram. O comprovativo continua em revisão manual
              e os seus dados estão preservados.
            </div>
          )}
        <AnimatePresence mode="wait">
          {/* STEP 1: SELECT PLAN */}
          {step === "select_plan" && (
            <motion.div
              key="step-select-plan"
              initial={{ opacity: 0, y: 15 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -15 }}
              className="space-y-6 w-full"
            >
              <div className="text-center space-y-2 max-w-2xl mx-auto px-2">
                <h2 className="text-2xl sm:text-3xl font-black text-neutral-900 tracking-tight">
                  Ative a Sua Conta
                </h2>
                <p className="text-xs sm:text-sm text-neutral-600 leading-relaxed">
                  Para aceder à gestão completa da sua banca em{" "}
                  {country === "BR" ? "Brasil 🇧🇷" : "Moçambique 🇲🇿"}, selecione o plano ideal para a
                  sua necessidade.
                </p>
              </div>

              {error && (
                <div className="p-3 bg-red-50 border border-red-100 text-[#DC2626] rounded-xl text-xs font-bold flex items-center space-x-2 max-w-2xl mx-auto">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              {successMsg && (
                <div className="p-3 bg-green-50 border border-green-100 text-[#16A34A] rounded-xl text-xs font-bold flex items-center space-x-2 animate-fade-in max-w-2xl mx-auto">
                  <CheckCircle className="w-4 h-4 shrink-0" />
                  <span>{successMsg}</span>
                </div>
              )}

              {/* Plans Grid: Responsive layout (1 card per line on mobile, 2 columns on desktop) */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6 max-w-4xl mx-auto w-full items-stretch">
                {getCountryPlans(country, checkoutConfig).map((plan) => {
                  const isHighlighted = plan.isRecommended || plan.isBestValue;
                  const borderClass = isHighlighted
                    ? "border-2 border-[#F97316] ring-1 ring-[#F97316]/20 shadow-md shadow-orange-500/10"
                    : "border border-neutral-200/90 shadow-sm";

                  const durationText = plan.durationDays
                    ? plan.durationLabel.includes(String(plan.durationDays))
                      ? plan.durationLabel
                      : `${plan.durationLabel} • ${plan.durationDays} dias`
                    : plan.durationLabel;

                  return (
                    <div
                      key={plan.id}
                      id={`checkout-card-${plan.id}`}
                      className={`w-full bg-white ${borderClass} rounded-2xl sm:rounded-3xl p-5 sm:p-7 flex flex-col justify-between transition-all`}
                    >
                      {/* Top content wrapper */}
                      <div className="flex-1 flex flex-col">
                        {/* Decorative Badge: in-flow tag at the very top */}
                        {plan.highlightBadge && (
                          <div className="mb-3">
                            <span
                              className={`inline-flex items-center text-[10px] sm:text-xs font-black uppercase tracking-wider px-3 py-1 rounded-full shadow-xs ${plan.highlightBadgeClass || "bg-[#F97316] text-white"}`}
                            >
                              <Sparkles className="w-3 h-3 mr-1.5 shrink-0" />
                              {plan.highlightBadge}
                            </span>
                          </div>
                        )}

                        {/* 1. Nome do plano */}
                        <h3 className="text-xl sm:text-2xl font-black text-neutral-900 tracking-tight leading-tight">
                          {plan.name}
                        </h3>

                        {/* 2. Duração e número de dias */}
                        <div className="mt-2 flex items-center">
                          <span className="inline-flex items-center px-2.5 py-1 bg-orange-50 text-[#EA580C] border border-orange-200/60 rounded-lg font-bold text-xs">
                            <Clock className="w-3.5 h-3.5 mr-1.5 shrink-0" />
                            {durationText}
                          </span>
                        </div>

                        {/* 3. Preço total, com a moeda correta */}
                        <div className="mt-4 pt-3.5 border-t border-neutral-100 flex flex-wrap items-baseline gap-2">
                          <span className="text-3xl sm:text-4xl font-black text-neutral-900 tracking-tight">
                            {formatCurrencyWithSymbol(plan.price, country)}
                          </span>
                          <span className="text-xs sm:text-sm text-neutral-500 font-semibold">
                            preço total ({plan.durationMonths}{" "}
                            {plan.durationMonths === 1 ? "mês" : "meses"})
                          </span>
                        </div>

                        {/* 4. Descrição curta */}
                        <p className="mt-3 text-xs sm:text-sm text-neutral-600 leading-relaxed font-normal">
                          {plan.description}
                        </p>

                        {/* 5. Lista completa das vantagens incluídas */}
                        <div className="mt-5 pt-4 border-t border-neutral-100 flex-1">
                          <span className="text-[10px] font-black uppercase tracking-wider text-neutral-400 block mb-3">
                            Vantagens Incluídas:
                          </span>
                          <ul className="space-y-3 text-xs sm:text-sm text-neutral-700">
                            {plan.features.map((feat, idx) => (
                              <li key={idx} className="flex items-start space-x-2.5">
                                <CheckCircle className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                                <span className="break-words font-medium leading-relaxed">
                                  {feat}
                                </span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      </div>

                      {/* 6. Botão “ESCOLHER ESTE PLANO” */}
                      <div className="mt-6 pt-4 border-t border-neutral-100 shrink-0">
                        <button
                          type="button"
                          id={`checkout-plan-${plan.id}-button`}
                          onClick={() => handleSelectPlan(plan.id)}
                          className={`w-full py-3.5 px-4 rounded-xl text-center text-xs sm:text-sm font-black uppercase tracking-wider transition-all cursor-pointer shadow-sm active:scale-[0.98] focus:outline-none focus:ring-2 focus:ring-offset-2 flex items-center justify-center space-x-2 ${
                            isHighlighted
                              ? "bg-[#F97316] hover:bg-[#EA580C] text-white shadow-orange-500/20 shadow-md focus:ring-[#F97316]"
                              : "bg-neutral-900 hover:bg-neutral-800 text-white focus:ring-neutral-900"
                          }`}
                        >
                          <span>
                            {user.subscriptionPlan === plan.id
                              ? "Continuar com este plano"
                              : "Escolher este plano"}
                          </span>
                          <ChevronRight className="w-4 h-4 shrink-0 stroke-[2.5]" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* LILAS PREVIEW BANNER IN CHECKOUT */}
              <div className="p-4 bg-gradient-to-r from-purple-50 via-indigo-50 to-purple-50 border border-purple-200/80 rounded-2xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs text-purple-900 max-w-4xl mx-auto shadow-xs">
                <div className="flex items-center space-x-3">
                  <div className="p-2 bg-purple-100 text-purple-600 rounded-xl shrink-0">
                    <Sparkles className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="flex items-center space-x-2">
                      <span className="font-bold text-sm text-purple-900">
                        Sistema Lilas (Ducma)
                      </span>
                    </div>
                    <p className="text-purple-700 mt-0.5 text-xs">
                      Lilas: Sistema de utilização e gestão de créditos do seu negócio.
                    </p>
                  </div>
                </div>
              </div>
            </motion.div>
          )}

          {/* STEP 2: CHECKOUT INSTRUCTIONS */}
          {step === "checkout" && (
            <motion.div
              key="step-checkout"
              initial={{ opacity: 0, y: 15 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -15 }}
              className="space-y-6"
            >
              <div className="flex items-center space-x-3 pb-3 border-b border-neutral-200">
                <Button
                  onClick={() => setStep("select_plan")}
                  className="p-2 hover:bg-neutral-200/60 bg-neutral-100 rounded-xl text-neutral-600 cursor-pointer transition-all flex items-center space-x-1 text-xs font-bold"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>Trocar Plano</span>
                </Button>
                <div>
                  <h3 className="text-base font-black text-neutral-800 uppercase tracking-wider">
                    Instruções de Pagamento — {getPlanDetails(selectedPlan).name}
                  </h3>
                  <p className="text-xs text-neutral-400 font-medium">
                    Efetue o pagamento utilizando as dados abaixo.
                  </p>
                </div>
              </div>

              {/* Desktop 2-column layout */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
                {/* Left Column: Payment Details */}
                <div className="lg:col-span-7 bg-white p-6 sm:p-8 rounded-3xl border border-neutral-200 shadow-sm space-y-6">
                  {country === "BR" ? (
                    /* BRAZIL: PIX */
                    (() => {
                      const activePlanKey = selectedPlan || "trimestral";
                      const directPlan =
                        checkoutConfig.BR?.[activePlanKey] ||
                        (activePlanKey === "dois_anos" ? checkoutConfig.BR?.bianual : null) ||
                        (activePlanKey === "bianual" ? checkoutConfig.BR?.dois_anos : null);
                      // Fallback para outros planos configurados
                      const fallbackBrPlan =
                        checkoutConfig.BR?.trimestral ||
                        checkoutConfig.BR?.anual ||
                        checkoutConfig.BR?.semestral ||
                        checkoutConfig.BR?.mensal;
                      const activePixKey =
                        directPlan?.pixKey ||
                        fallbackBrPlan?.pixKey ||
                        "financeiro@minhabanca.com.br";
                      const activeTitular =
                        directPlan?.titular || fallbackBrPlan?.titular || "Minha Banca Brasil";
                      const activePixType =
                        directPlan?.pixType ||
                        fallbackBrPlan?.pixType ||
                        "Chave Pix (E-mail/Aleatória)";
                      const activeQrCode = directPlan?.qrCode || fallbackBrPlan?.qrCode || "";

                      return (
                        <div className="space-y-5">
                          {/* Beneficiary and Key info */}
                          <div className="bg-orange-50/40 rounded-2xl p-4 border border-orange-200/80 space-y-3">
                            <div className="flex justify-between items-center pb-2 border-b border-orange-200/50">
                              <div>
                                <span className="text-[10px] text-neutral-400 font-black uppercase tracking-widest block">
                                  Beneficiário / Titular
                                </span>
                                <p className="text-sm font-black text-neutral-900 mt-0.5">
                                  {activeTitular}
                                </p>
                              </div>
                              <span className="text-[10px] font-bold text-orange-700 bg-orange-100 px-2 py-0.5 rounded-md">
                                {activePixType}
                              </span>
                            </div>

                            <div className="space-y-1 pt-1">
                              <span className="text-[10px] font-black text-neutral-400 uppercase tracking-widest block">
                                Código Pix Copia e Cola
                              </span>
                              <div className="flex items-center bg-white border border-orange-200 rounded-xl p-2.5">
                                <p className="flex-1 text-xs font-mono font-medium text-neutral-800 select-all overflow-hidden text-ellipsis whitespace-nowrap mr-2">
                                  {activePixKey}
                                </p>
                                <Button
                                  onClick={() => handleCopyText(activePixKey)}
                                  className="px-3 py-2 bg-[#F97316] hover:bg-[#EA580C] text-white rounded-lg cursor-pointer transition-all shrink-0 font-bold text-xs flex items-center space-x-1 shadow-sm"
                                  title="Copiar Código Pix"
                                >
                                  <Copy className="w-3.5 h-3.5" />
                                  <span>Copiar</span>
                                </Button>
                              </div>
                            </div>
                          </div>

                          {activeQrCode ? (
                            <div className="flex flex-col items-center justify-center p-5 border border-neutral-200 rounded-2xl bg-neutral-50 space-y-2">
                              <span className="text-[10px] font-black text-neutral-400 uppercase tracking-widest">
                                QR Code Pix
                              </span>
                              <img
                                src={activeQrCode}
                                alt="QR Code Pix"
                                className="w-56 h-56 object-contain rounded-xl shadow-sm bg-white p-2 border border-neutral-100"
                                referrerPolicy="no-referrer"
                              />
                              <span className="text-[10px] text-neutral-500 font-bold uppercase mt-1">
                                Aponte a câmera do aplicativo do seu banco
                              </span>
                            </div>
                          ) : null}
                        </div>
                      );
                    })()
                  ) : (
                    /* MOZAMBIQUE: M-PESA, M-MOLA, BANCO */
                    <div className="space-y-5">
                      {/* Payment Method Selector Tabs */}
                      <div>
                        <label className="text-[10px] font-black text-neutral-400 uppercase tracking-widest block mb-2">
                          Selecione a Forma de Envio
                        </label>
                        <div className="grid grid-cols-3 gap-2">
                          <Button
                            onClick={() => setPaymentMethod("mpesa")}
                            className={`py-3 rounded-2xl text-xs font-black uppercase tracking-wider transition-all border cursor-pointer ${
                              paymentMethod === "mpesa"
                                ? "bg-red-500 text-white border-red-500 shadow-md shadow-red-500/10"
                                : "bg-neutral-50 text-neutral-500 border-neutral-200 hover:border-neutral-400"
                            }`}
                          >
                            M-Pesa
                          </Button>
                          <Button
                            onClick={() => setPaymentMethod("mmola")}
                            className={`py-3 rounded-2xl text-xs font-black uppercase tracking-wider transition-all border cursor-pointer ${
                              paymentMethod === "mmola"
                                ? "bg-orange-500 text-white border-orange-500 shadow-md shadow-orange-500/10"
                                : "bg-neutral-50 text-neutral-500 border-neutral-200 hover:border-neutral-400"
                            }`}
                          >
                            M-Mola
                          </Button>
                          <Button
                            onClick={() => setPaymentMethod("banco")}
                            className={`py-3 rounded-2xl text-xs font-black uppercase tracking-wider transition-all border cursor-pointer ${
                              paymentMethod === "banco"
                                ? "bg-blue-600 text-white border-blue-600 shadow-md shadow-blue-500/10"
                                : "bg-neutral-50 text-neutral-500 border-neutral-200 hover:border-neutral-400"
                            }`}
                          >
                            Banco
                          </Button>
                        </div>
                      </div>

                      {/* Operator Instructions Box */}
                      <div className="bg-neutral-50 rounded-2xl p-5 border border-neutral-200 space-y-4">
                        <h4 className="text-xs font-black text-neutral-800 uppercase tracking-wider">
                          Dados da Conta (
                          {paymentMethod === "mpesa"
                            ? "M-Pesa"
                            : paymentMethod === "mmola"
                              ? "M-Mola"
                              : "Banco"}
                          ):
                        </h4>

                        <div className="space-y-3">
                          <div>
                            <span className="text-[10px] text-neutral-400 font-black uppercase tracking-widest block">
                              Titular da Conta
                            </span>
                            <p className="text-sm font-black text-neutral-800 mt-0.5">
                              {(() => {
                                const mzConfig =
                                  checkoutConfig.MZ?.[selectedPlan || "trimestral"] ||
                                  (selectedPlan === "dois_anos"
                                    ? checkoutConfig.MZ?.["bianual"]
                                    : checkoutConfig.MZ?.trimestral || checkoutConfig.MZ?.mensal);
                                if (paymentMethod === "mpesa")
                                  return (
                                    mzConfig?.mpesaName ||
                                    checkoutConfig.MZ?.trimestral?.mpesaName ||
                                    checkoutConfig.MZ?.mensal?.mpesaName ||
                                    "DURCERTO"
                                  );
                                if (paymentMethod === "mmola")
                                  return (
                                    mzConfig?.mmolaName ||
                                    checkoutConfig.MZ?.trimestral?.mmolaName ||
                                    checkoutConfig.MZ?.mensal?.mmolaName ||
                                    "DUCERTO ARLINDO"
                                  );
                                return (
                                  mzConfig?.bancoName ||
                                  checkoutConfig.MZ?.trimestral?.bancoName ||
                                  checkoutConfig.MZ?.mensal?.bancoName ||
                                  "DUCERTO ARLINDO MUCHIUA"
                                );
                              })()}
                            </p>
                          </div>

                          <div className="flex justify-between items-center bg-white p-3 rounded-xl border border-neutral-200">
                            <div>
                              <span className="text-[9px] text-neutral-400 font-black uppercase tracking-widest block">
                                {paymentMethod === "banco" ? "Número da Conta" : "Número Móvel"}
                              </span>
                              <p className="text-base font-mono font-black text-[#F97316]">
                                {(() => {
                                  const mzConfig =
                                    checkoutConfig.MZ?.[selectedPlan || "trimestral"] ||
                                    (selectedPlan === "dois_anos"
                                      ? checkoutConfig.MZ?.["bianual"]
                                      : checkoutConfig.MZ?.trimestral || checkoutConfig.MZ?.mensal);
                                  if (paymentMethod === "mpesa")
                                    return (
                                      mzConfig?.mpesaPhone ||
                                      checkoutConfig.MZ?.trimestral?.mpesaPhone ||
                                      checkoutConfig.MZ?.mensal?.mpesaPhone ||
                                      "841291074"
                                    );
                                  if (paymentMethod === "mmola")
                                    return (
                                      mzConfig?.mmolaPhone ||
                                      checkoutConfig.MZ?.trimestral?.mmolaPhone ||
                                      checkoutConfig.MZ?.mensal?.mmolaPhone ||
                                      "878030659"
                                    );
                                  return (
                                    mzConfig?.bancoNumber ||
                                    checkoutConfig.MZ?.trimestral?.bancoNumber ||
                                    checkoutConfig.MZ?.mensal?.bancoNumber ||
                                    "962933260"
                                  );
                                })()}
                              </p>
                            </div>
                            <Button
                              onClick={() => {
                                const mzConfig =
                                  checkoutConfig.MZ?.[selectedPlan || "trimestral"] ||
                                  (selectedPlan === "dois_anos"
                                    ? checkoutConfig.MZ?.["bianual"]
                                    : checkoutConfig.MZ?.trimestral || checkoutConfig.MZ?.mensal);
                                const textToCopy =
                                  paymentMethod === "mpesa"
                                    ? mzConfig?.mpesaPhone ||
                                      checkoutConfig.MZ?.trimestral?.mpesaPhone ||
                                      checkoutConfig.MZ?.mensal?.mpesaPhone ||
                                      "841291074"
                                    : paymentMethod === "mmola"
                                      ? mzConfig?.mmolaPhone ||
                                        checkoutConfig.MZ?.trimestral?.mmolaPhone ||
                                        checkoutConfig.MZ?.mensal?.mmolaPhone ||
                                        "878030659"
                                      : mzConfig?.bancoNumber ||
                                        checkoutConfig.MZ?.trimestral?.bancoNumber ||
                                        checkoutConfig.MZ?.mensal?.bancoNumber ||
                                        "962933260";
                                handleCopyText(textToCopy);
                              }}
                              className="px-3 py-2 bg-neutral-100 hover:bg-neutral-200 rounded-xl text-neutral-700 text-xs font-black uppercase transition-all cursor-pointer flex items-center space-x-1"
                            >
                              <Copy className="w-3.5 h-3.5" />
                              <span>Copiar</span>
                            </Button>
                          </div>
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                {/* Right Column: Order Summary & Next Action */}
                <div className="lg:col-span-5 bg-white p-6 sm:p-8 rounded-3xl border border-neutral-200 shadow-sm space-y-6">
                  <div className="space-y-3 pb-4 border-b border-neutral-100">
                    <span className="text-[10px] font-black text-neutral-400 uppercase tracking-widest block">
                      Resumo do Pedido
                    </span>
                    <div className="flex justify-between items-center">
                      <span className="text-sm font-bold text-neutral-700">Plano Selecionado:</span>
                      <span className="text-sm font-black text-neutral-900 uppercase">
                        {getPlanDetails(selectedPlan).name}
                      </span>
                    </div>
                    <div className="flex justify-between items-baseline pt-2">
                      <span className="text-xs font-bold text-neutral-500">Valor Total:</span>
                      <span className="text-2xl font-black text-[#F97316]">
                        {(() => {
                          const planDetails = getPlanDetails(selectedPlan);
                          const defaultPrice =
                            country === "BR" ? planDetails.priceBR : planDetails.priceMZ;
                          const customPrice =
                            checkoutConfig[country]?.[selectedPlan || "trimestral"]?.price ??
                            (selectedPlan === "dois_anos"
                              ? checkoutConfig[country]?.bianual?.price
                              : undefined);
                          const price =
                            customPrice !== undefined && customPrice > 0
                              ? customPrice
                              : defaultPrice;
                          return formatCurrencyWithSymbol(price, country);
                        })()}
                      </span>
                    </div>
                  </div>

                  <Button
                    onClick={() => setStep("upload_receipt")}
                    className="w-full py-4 bg-[#F97316] hover:bg-[#EA580C] text-white rounded-2xl text-xs font-black uppercase tracking-wider shadow-lg shadow-orange-500/20 transition-all flex items-center justify-center space-x-2 cursor-pointer active:scale-98"
                  >
                    <span>Já fiz o pagamento</span>
                    <ChevronRight className="w-4 h-4 stroke-[2.5]" />
                  </Button>

                  <p className="text-[10px] text-neutral-400 text-center leading-relaxed">
                    Ao clicar em "Já fiz o pagamento", você avançará para o envio do comprovante
                    para acesso temporário de 24 horas enquanto aguarda aprovação manual.
                  </p>
                </div>
              </div>
            </motion.div>
          )}

          {/* STEP 3: UPLOAD RECEIPT */}
          {step === "upload_receipt" && (
            <motion.div
              key="step-upload-receipt"
              initial={{ opacity: 0, y: 15 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -15 }}
              className="space-y-6"
            >
              <div className="flex items-center space-x-3 pb-3 border-b border-neutral-200">
                <Button
                  onClick={() => setStep("checkout")}
                  className="p-2 hover:bg-neutral-200/60 bg-neutral-100 rounded-xl text-neutral-600 cursor-pointer transition-all flex items-center space-x-1 text-xs font-bold"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>Voltar às Instruções</span>
                </Button>
                <div>
                  <h3 className="text-base font-black text-neutral-800 uppercase tracking-wider">
                    Enviar Comprovante de Pagamento
                  </h3>
                  <p className="text-xs text-neutral-400 font-medium">
                    Revisão manual pelo administrador.
                  </p>
                </div>
              </div>

              {error && (
                <div className="p-3 bg-red-50 border border-red-100 text-[#DC2626] rounded-xl text-xs font-bold flex items-center space-x-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              <div className="space-y-2">
                <label htmlFor="receipt-holder" className="text-sm font-bold text-foreground">
                  Nome do titular no comprovativo (obrigatório)
                </label>
                <input
                  id="receipt-holder"
                  required
                  maxLength={150}
                  value={holderName}
                  onChange={(e) => setHolderName(e.target.value)}
                  placeholder="Nome que consta no extrato, M-Pesa, e-Mola ou Pix"
                  className="w-full rounded-lg border border-input bg-background p-3 text-foreground"
                />
              </div>
              {user.lastCancellationReason && (
                <p role="alert" className="text-destructive">
                  Pagamento rejeitado: {user.lastCancellationReason}. Os seus dados foram
                  preservados.
                </p>
              )}
              {/* Desktop 2-Column Upload Form */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
                {/* Left: Drag & Drop File Upload */}
                <div className="lg:col-span-6 bg-white p-6 sm:p-8 rounded-3xl border border-neutral-200 shadow-sm space-y-4">
                  <span className="text-[10px] font-black text-neutral-400 uppercase tracking-widest block">
                    Opção 1: Ficheiro ou Imagem
                  </span>
                  <div
                    onDragEnter={handleDrag}
                    onDragOver={handleDrag}
                    onDragLeave={handleDrag}
                    onDrop={handleDrop}
                    className={`border-2 border-dashed rounded-2xl p-8 text-center transition-all flex flex-col items-center justify-center space-y-3 ${
                      dragActive
                        ? "border-[#D9C19E] bg-[#D9C19E]/10"
                        : "border-neutral-200 bg-neutral-50/60 hover:bg-neutral-50"
                    }`}
                  >
                    <div className="w-14 h-14 bg-[#F97316]/10 text-[#F97316] rounded-full flex items-center justify-center">
                      <Upload className="w-7 h-7" />
                    </div>
                    <div>
                      <p className="text-xs font-black text-neutral-700">
                        Arraste e solte o ficheiro do comprovante
                      </p>
                      <p className="text-[10px] text-neutral-400 mt-1">
                        Imagens (PNG, JPG) ou PDFs de transferência
                      </p>
                    </div>
                    <label className="px-4 py-2.5 bg-neutral-900 hover:bg-neutral-800 text-white rounded-xl text-[10px] font-black uppercase cursor-pointer tracking-wider transition-all shadow-xs">
                      Selecionar Ficheiro
                      <input
                        type="file"
                        accept="image/*,application/pdf"
                        className="hidden"
                        onChange={handleFileChange}
                      />
                    </label>

                    {receiptFile && (
                      <div className="mt-3 flex items-center space-x-2 bg-neutral-100 rounded-xl px-3 py-2 text-xs font-bold text-neutral-700 border border-neutral-200">
                        <FileText className="w-4 h-4 text-[#F97316]" />
                        <span className="truncate max-w-[200px]">{receiptFile.name}</span>
                        <Button
                          onClick={() => {
                            setReceiptFile(null);
                            setReceiptBase64("");
                          }}
                          className="text-red-500 hover:text-red-700 cursor-pointer ml-1"
                        >
                          <X className="w-3.5 h-3.5" />
                        </Button>
                      </div>
                    )}
                  </div>
                </div>

                {/* Right: Text / SMS Copy Paste */}
                <div className="lg:col-span-6 bg-white p-6 sm:p-8 rounded-3xl border border-neutral-200 shadow-sm space-y-4">
                  <span className="text-[10px] font-black text-neutral-400 uppercase tracking-widest block">
                    Opção 2: Texto / ID da transação
                  </span>
                  <textarea
                    placeholder={
                      country === "BR"
                        ? "Cole aqui a mensagem ou comprovante em texto da sua transferência Pix enviado pelo seu banco..."
                        : "Cole aqui a mensagem SMS completa recebida da operadora (M-Pesa/M-Mola/Banco) confirmando a transação..."
                    }
                    value={receiptText}
                    onChange={(e) => setReceiptText(e.target.value)}
                    rows={5}
                    maxLength={10000}
                    className="w-full bg-neutral-50/60 border border-neutral-200 p-3.5 rounded-2xl text-xs outline-none focus:ring-2 focus:ring-[#F97316] focus:border-transparent transition-all"
                  />

                  {/* SUBMIT BUTTON */}
                  <Button
                    onClick={handleAnalyzePayment}
                    disabled={loading}
                    className="w-full py-4 bg-[#F97316] hover:bg-[#EA580C] disabled:opacity-50 text-white rounded-2xl text-xs font-black uppercase tracking-wider shadow-lg shadow-orange-500/20 transition-all flex items-center justify-center space-x-2 cursor-pointer active:scale-98"
                  >
                    {loading ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>A enviar comprovativo...</span>
                      </>
                    ) : (
                      <>
                        <Sparkles className="w-4 h-4" />
                        <span>Enviar para Revisão Manual</span>
                      </>
                    )}
                  </Button>
                </div>
              </div>
            </motion.div>
          )}

          {/* STEP 4: PENDING REVIEW SCREEN */}
          {step === "pending_review" && (
            <motion.div
              key="step-pending-review"
              initial={{ opacity: 0, y: 15 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -15 }}
              className="max-w-xl mx-auto space-y-6 bg-white p-6 sm:p-8 rounded-3xl border border-amber-200 text-center flex flex-col items-center shadow-sm w-full"
            >
              <div className="w-full">
                <PendingReviewBanner user={user} />
              </div>

              <div className="space-y-2 pt-2">
                <h3 className="text-xl sm:text-2xl font-black text-neutral-900 tracking-tight">
                  Aguardando Aprovação do Administrador
                </h3>
                <p className="text-xs text-neutral-600 max-w-md mx-auto leading-relaxed">
                  O seu comprovativo foi recebido com sucesso e está registado para revisão manual.
                  Foi-lhe concedido acesso completo e ilimitado de 24 horas a todas as funcionalidades do sistema enquanto a verificação é realizada.
                </p>
              </div>

              {aiEvaluation && (
                <div className="bg-amber-50 border border-amber-200/80 rounded-2xl p-4 text-left text-xs text-neutral-700 max-w-md w-full space-y-1">
                  <span className="text-[9px] font-black text-amber-600 uppercase tracking-widest block">
                    Nota do Validador:
                  </span>
                  <p className="font-semibold">
                    {aiEvaluation.explanation ||
                      "O comprovativo está na fila de auditoria manual prioritária."}
                  </p>
                </div>
              )}

              <div className="pt-4 border-t border-neutral-100 w-full flex flex-col space-y-3">
                {onClose ? (
                  <Button
                    onClick={onClose}
                    className="w-full py-3.5 bg-[#F97316] hover:bg-[#EA580C] text-white rounded-xl text-xs font-black uppercase tracking-wider flex items-center justify-center space-x-2 cursor-pointer shadow-md shadow-orange-500/10 active:scale-98 transition-all"
                  >
                    <Sparkles className="w-4 h-4" />
                    <span>Ir para o Meu Painel Comercial</span>
                  </Button>
                ) : null}

                <Button
                  onClick={() =>
                    handleOpenWhatsApp(
                      `Olá Administrador, enviei o meu comprovante de pagamento para o plano ${selectedPlan || user?.temporaryPlan || "escolhido"} (${user.phone}) e aguardo ativação.`,
                    )
                  }
                  className="w-full py-3.5 bg-[#25D366] hover:bg-[#128C7E] text-white rounded-xl text-xs font-black uppercase tracking-wider flex items-center justify-center space-x-2 cursor-pointer shadow-md shadow-green-500/10"
                >
                  <MessageSquare className="w-4 h-4" />
                  <span>Acelerar Ativação pelo WhatsApp</span>
                </Button>
              </div>
            </motion.div>
          )}

          {/* STEP 5: REJECTED SCREEN */}
          {step === "rejected" && (
            <motion.div
              key="step-rejected"
              initial={{ opacity: 0, y: 15 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -15 }}
              className="max-w-xl mx-auto space-y-6 bg-white p-8 sm:p-10 rounded-3xl border border-red-200 text-center flex flex-col items-center shadow-sm"
            >
              <div className="w-16 h-16 bg-red-50 text-[#DC2626] rounded-full flex items-center justify-center">
                <ShieldAlert className="w-8 h-8 stroke-[2.5]" />
              </div>
              <div className="space-y-2">
                <h3 className="text-2xl font-black text-neutral-800 tracking-tight">
                  Comprovante Não Aprovado
                </h3>
                <p className="text-xs text-neutral-500 max-w-sm">
                  O administrador rejeitou o pagamento. Os seus dados estão preservados.
                </p>
              </div>

              {aiEvaluation && (
                <div className="bg-red-50/80 border border-red-200/60 rounded-2xl p-4 text-left text-xs text-red-900 max-w-sm w-full space-y-1.5 shadow-xs">
                  <span className="text-[10px] font-black text-red-600 uppercase tracking-widest block">
                    Motivo da Rejeição:
                  </span>
                  <p className="font-semibold leading-relaxed">
                    {aiEvaluation.explanation ||
                      "Os dados do comprovante não coincidem com o valor ou beneficiário do plano."}
                  </p>
                </div>
              )}

              <div className="pt-4 border-t border-neutral-100 w-full flex flex-col space-y-3">
                <Button
                  onClick={() => setStep("upload_receipt")}
                  className="w-full py-3.5 bg-[#F97316] hover:bg-[#EA580C] text-white rounded-xl text-xs font-black uppercase tracking-wider flex items-center justify-center space-x-2 cursor-pointer shadow-md shadow-orange-500/10"
                >
                  <Upload className="w-4 h-4" />
                  <span>Reenviar Comprovante Correto</span>
                </Button>

                <Button
                  onClick={() =>
                    handleOpenWhatsApp(
                      `Olá Suporte, o meu pagamento de assinatura do plano ${selectedPlan} (${user.phone}) apresentou a seguinte observação: "${aiEvaluation?.explanation || "Comprovante não aprovado"}". Preciso de ajuda.`,
                    )
                  }
                  className="w-full py-3.5 bg-[#25D366] hover:bg-[#128C7E] text-white rounded-xl text-xs font-black uppercase tracking-wider flex items-center justify-center space-x-2 cursor-pointer shadow-md shadow-green-500/10"
                >
                  <MessageSquare className="w-4 h-4" />
                  <span>Falar com o Suporte no WhatsApp</span>
                </Button>

                <Button
                  onClick={() => setStep("select_plan")}
                  className="text-xs text-neutral-400 hover:text-neutral-600 font-bold uppercase cursor-pointer py-1"
                >
                  Escolher Outro Plano
                </Button>
              </div>
            </motion.div>
          )}

          {/* STEP 6: SUCCESS SCREEN */}
          {step === "success" && (
            <motion.div
              key="step-success"
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="max-w-xl mx-auto space-y-6 bg-white p-8 sm:p-10 rounded-3xl border border-emerald-200 text-center flex flex-col items-center shadow-lg shadow-emerald-500/5"
            >
              <div className="w-20 h-20 bg-emerald-50 text-emerald-600 rounded-full flex items-center justify-center animate-bounce">
                <CheckCircle className="w-10 h-10 stroke-[2.5]" />
              </div>
              <div className="space-y-2">
                <span className="inline-flex items-center space-x-1.5 px-3 py-1 bg-emerald-100/80 text-emerald-800 rounded-full text-[10px] font-black uppercase tracking-wider">
                  <Sparkles className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Enviado • Acesso temporário de 24 horas</span>
                </span>
                <h3 className="text-2xl sm:text-3xl font-black text-neutral-800 tracking-tight">
                  Comprovativo Enviado!
                </h3>
                <p className="text-xs text-neutral-500 max-w-sm">
                  {successMsg ||
                    "O seu comprovante foi validado com sucesso e a sua conta está 100% desbloqueada."}
                </p>
              </div>

              {aiEvaluation && (
                <div className="bg-emerald-50/60 border border-emerald-100 rounded-2xl p-4 text-left text-xs text-emerald-950 max-w-sm w-full space-y-2">
                  <div className="flex justify-between items-center text-[10px] font-black uppercase tracking-wider text-emerald-700">
                    <span>Plano Ativado:</span>
                    <span>{getPlanDetails(selectedPlan).name}</span>
                  </div>
                  {aiEvaluation.amount && (
                    <div className="flex justify-between items-center text-[11px] font-semibold text-neutral-600">
                      <span>Valor Validado:</span>
                      <span className="font-bold text-neutral-800">
                        {aiEvaluation.amount} {country === "BR" ? "R$" : "MT"}
                      </span>
                    </div>
                  )}
                  {aiEvaluation.transactionId && (
                    <div className="flex justify-between items-center text-[11px] font-semibold text-neutral-600">
                      <span>Ref / ID:</span>
                      <span className="font-mono text-neutral-800">
                        {aiEvaluation.transactionId}
                      </span>
                    </div>
                  )}
                  <p className="pt-2 border-t border-emerald-100/80 text-[11px] text-emerald-800 italic">
                    "{aiEvaluation.explanation || "Comprovante autêntico validado com sucesso."}"
                  </p>
                </div>
              )}

              <div className="pt-4 border-t border-neutral-100 w-full">
                <Button
                  onClick={() => {
                    if (pendingActivatedUser) {
                      onSubscriptionActivated(pendingActivatedUser);
                    } else if (onClose) {
                      onClose();
                    } else {
                      setStep("select_plan");
                    }
                  }}
                  className="w-full py-4 bg-emerald-600 hover:bg-emerald-700 text-white rounded-2xl text-xs font-black uppercase tracking-wider flex items-center justify-center space-x-2 cursor-pointer shadow-lg shadow-emerald-600/20 active:scale-98 transition-all"
                >
                  <Sparkles className="w-4 h-4" />
                  <span>Aceder ao Meu Painel Agora</span>
                </Button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </main>

      {/* FOOTER SYSTEM VERSION */}
      <footer className="text-center py-4 text-[10px] text-neutral-400 font-bold uppercase tracking-wider select-none shrink-0">
        Minha Banca Checkout v1.4.0 — Todos os direitos reservados.
      </footer>
    </div>
  );
}
