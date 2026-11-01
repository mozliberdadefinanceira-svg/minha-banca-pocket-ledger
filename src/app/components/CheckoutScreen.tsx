import { useState, useEffect, useRef } from "react";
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
  FileText
} from "lucide-react";
import { doc, collection, onSnapshot, query, where } from "@/app/shims/firestore";
import { db as firestoreDb, auth, handleFirestoreError, OperationType, setDoc } from "../firebase";
import { motion, AnimatePresence } from "motion/react";
import Logo from "./Logo";
import { 
  notifyAdminNewReceiptUploaded, 
  notifyAdminIaApprovedReceipt, 
  notifyAdminIaRejectedReceipt, 
  notifyAdminPaymentConfirmedAndActivated 
} from "../services/systemNotificationService";
import { formatCurrencyWithSymbol, ADMIN_PHONE } from "../lib/country";
import { calculateRenewalExpiry } from "../services/subscriptionService";
import { processPartnerRewardForPayment } from "../services/partnerService";
import { getCheckoutConfig, DEFAULT_CONFIGS } from "../services/checkoutConfigService";
import { getPlanDetails, getSubscriptionDetails, getCountryPlans } from "../services/subscriptionUtils";

interface CheckoutScreenProps {
  user: any;
  onLogout: () => void;
  onSubscriptionActivated: (updatedUser: any) => void;
  onClose?: () => void;
}


export default function CheckoutScreen({ user, onLogout, onSubscriptionActivated, onClose }: CheckoutScreenProps) {
  const [step, setStep] = useState<"select_plan" | "checkout" | "upload_receipt" | "pending_review" | "rejected" | "success">("select_plan");
  const [selectedPlan, setSelectedPlan] = useState<string | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<"pix" | "mpesa" | "mmola" | "banco">("mpesa");
  const [checkoutConfig, setCheckoutConfig] = useState<any>(DEFAULT_CONFIGS);

  useEffect(() => {
    getCheckoutConfig().then(cfg => {
        if (cfg) setCheckoutConfig(cfg);
    });
  }, []);
  
  // Upload States
  const [dragActive, setDragActive] = useState(false);
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [receiptBase64, setReceiptBase64] = useState<string>("");
  const [receiptText, setReceiptText] = useState("");
  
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
    getCheckoutConfig().then(cfg => {
      if (cfg) setCheckoutConfig(cfg);
    });

    const configRef = doc(firestoreDb, "settings", "checkout");
    const unsub = onSnapshot(configRef, (docSnap) => {
      if (docSnap.exists()) {
        const cloudData = docSnap.data();
        setCheckoutConfig({
          BR: cloudData.BR || DEFAULT_CONFIGS.BR,
          MZ: cloudData.MZ || DEFAULT_CONFIGS.MZ,
          testCode: cloudData.testCode || DEFAULT_CONFIGS.testCode
        });
      }
    }, (err) => {
      try {
        handleFirestoreError(err, OperationType.GET, "settings/checkout");
      } catch (e) {
        console.error("Config listener error:", e);
      }
    });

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
    if (typeof val.toDate === 'function') return val.toDate().getTime();
    if (val.seconds !== undefined) return val.seconds * 1000;
    const d = new Date(val);
    return isNaN(d.getTime()) ? 0 : d.getTime();
  };

  const initialSubState = useRef({
    isActive: getSubscriptionDetails(user).isActive,
    expiresAtMs: getExpiryMs(user.subscriptionExpiresAt),
    plan: user.subscriptionPlan || ''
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

    const unsub = onSnapshot(q, (snap) => {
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
            (uData.subscriptionPlan !== initialSubState.current.plan && uExpiryMs >= initialSubState.current.expiresAtMs)
          ) {
            hasStateChanged = true;
          }
        }
      });

      if (activeDocData && hasStateChanged) {
        // Activated or extended! Trigger callback with the valid active subscription data
        onSubActivatedRef.current({ ...user, ...activeDocData });
      }
    }, (err) => {
      try {
        handleFirestoreError(err, OperationType.GET, `users by phone ${user.phone}`);
      } catch (e) {
        console.error("User subscription snapshot listener error:", e);
      }
    });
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
    
    try {
      const planDetails = getPlanDetails(plan);
      const defaultPrice = country === "BR" ? planDetails.priceBR : planDetails.priceMZ;
      const customPrice = checkoutConfig[country]?.[plan]?.price ?? 
                          (plan === "dois_anos" ? checkoutConfig[country]?.bianual?.price : undefined);
      const planPrice = (customPrice !== undefined && customPrice > 0) ? customPrice : defaultPrice;
      const planName = planDetails.name;
      const durationText = planDetails.durationDays 
        ? `${planDetails.durationDays} dias` 
        : `${planDetails.durationMonths} meses`;

      const isRenewal = Boolean(
        user.subscriptionExpiresAt || 
        user.subscriptionPlan || 
        user.subscriptionStartedAt || 
        user.usedTestCode || 
        (user.subscriptionStatus && user.subscriptionStatus !== 'new')
      );
      const opType = isRenewal ? "renovacao" : "nova_ativacao";
      const opLabel = isRenewal ? "Renovação de Plano" : "Nova Ativação";

      const effectiveUid = user?.firebaseUid || (user as any)?.uid || user?.id || auth.currentUser?.uid || user?.phone || "usuario_minhabanca";

      // Update user document
      const userRef = doc(firestoreDb, "users", effectiveUid);
      await setDoc(userRef, {
        chosenPlan: plan,
        chosenPlanAt: new Date().toISOString(),
        paymentStatus: "pending",
        updatedAt: Date.now()
      }, { merge: true });

      // Create or update a receipts record representing the "pending payment" state
      const receiptId = `receipt_${effectiveUid}_${plan}_${Date.now()}`;
      await setDoc(doc(firestoreDb, "receipts", receiptId), {
        id: receiptId,
        userId: effectiveUid,
        userName: user.fullName || user.shopName || "Sem titular",
        userPhone: user.phone || "",
        accountNumber: user.phone || effectiveUid,
        userCountry: country,
        operationType: opType,
        operationTypeLabel: opLabel,
        planId: plan,
        planName: planName,
        amount: planPrice,
        expectedAmount: planPrice,
        extractedAmount: 0,
        paidAmount: 0,
        duration: durationText,
        timestamp: new Date().toISOString(),
        fileData: "", // No file yet
        fileName: "",
        fileType: "",
        textContent: "",
        iaResult: { approved: false, explanation: `O utilizador iniciou a ${opLabel.toLowerCase()} para o ${planName}. Aguardando envio de comprovante.` },
        status: "pending_payment", // Awaiting payment
        timeline: [
          {
            timestamp: new Date().toISOString(),
            action: "escolha_plano",
            message: `${opLabel}: Utilizador escolheu o plano ${planName}. Aguardando envio de comprovante.`,
            actor: "utilizador"
          }
        ],
        adminNotes: "",
        adminViewed: false
      });
    } catch (err) {
      console.error("Error storing plan selection in Firestore:", err);
    }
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
          const canvas = document.createElement('canvas');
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
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.drawImage(img, 0, 0, width, height);
            // Export as JPEG with 0.75 quality for optimal readability and ultra-compact payload
            const compressedBase64 = canvas.toDataURL('image/jpeg', 0.75);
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
    setReceiptFile(file);
    if (file.type.startsWith('image/')) {
      try {
        const compressed = await compressImage(file);
        setReceiptBase64(compressed);
      } catch (e) {
        console.error('Image compression failed, using original:', e);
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
    setLoading(true);

    if (!receiptFile && !receiptText.trim()) {
      setError("Por favor, faça upload de um ficheiro de comprovante ou cole a confirmação de texto do SMS.");
      setLoading(false);
      return;
    }

    const planDetails = getPlanDetails(selectedPlan);
    const defaultPrice = country === "BR" ? planDetails.priceBR : planDetails.priceMZ;
    const currentPlanConfig = checkoutConfig[country]?.[selectedPlan || "trimestral"] || (selectedPlan === "dois_anos" ? checkoutConfig[country]?.["bianual"] : undefined);
    const planPrice = defaultPrice;
    
    const planName = planDetails.name;
    const durationText = planDetails.durationDays 
      ? `${planDetails.durationDays} dias` 
      : `${planDetails.durationMonths} meses`;

    const isRenewal = Boolean(
      user.subscriptionExpiresAt || 
      user.subscriptionPlan || 
      user.subscriptionStartedAt || 
      user.usedTestCode || 
      (user.subscriptionStatus && user.subscriptionStatus !== 'new')
    );
    const opType = isRenewal ? "renovacao" : "nova_ativacao";
    const opLabel = isRenewal ? "Renovação de Plano" : "Nova Ativação";

    let expectedRecipient = "";
    if (country === "BR") {
      expectedRecipient = currentPlanConfig?.pixKey || "financeiro@minhabanca.com.br";
    } else {
      if (paymentMethod === "mpesa") {
        expectedRecipient = `${currentPlanConfig?.mpesaName || "DURCERTO / Alisma"} / ${currentPlanConfig?.mpesaPhone || "841291074"}`;
      } else if (paymentMethod === "mmola") {
        expectedRecipient = `${currentPlanConfig?.mmolaName || "DUCERTO ARLINDO MUCHIUA"} / ${currentPlanConfig?.mmolaPhone || "878030659"}`;
      } else {
        expectedRecipient = `${currentPlanConfig?.bancoName || "DUCERTO ARLINDO MUCHIUA"} / ${currentPlanConfig?.bancoNumber || "962933260"}`;
      }
    }

    const effectiveUid = user?.firebaseUid || (user as any)?.uid || user?.id || auth.currentUser?.uid || user?.phone || "usuario_minhabanca";

    try {
      // 1. Call server API to perform server-side Gemini receipt analysis
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 20000); // 20 seconds timeout for fetch
      
      let res;
      try {
        res = await fetch("/api/verify-payment", {
          method: "POST",
          signal: controller.signal,
          headers: {
            "Content-Type": "application/json"
          },
          body: JSON.stringify({
            image: receiptBase64 || null,
            mimeType: receiptFile?.type || null,
            text: receiptText,
            expectedAmount: planPrice,
            expectedRecipient,
            expectedPlan: selectedPlan === "teste" ? "TESTE_7_DIAS" : selectedPlan,
            planId: selectedPlan || "trimestral",
            planName: planName,
            duration: durationText,
            country,
            currency: country === "BR" ? "BRL" : "MT",
            paymentMethod,
            userId: effectiveUid,
            operationType: opType
          })
        });
      } finally {
        clearTimeout(timeoutId);
      }

      // Check if response is valid JSON
      const contentType = res.headers.get("content-type");
      let evaluation;
      if (!contentType || !contentType.includes("application/json")) {
        const text = await res.text();
        console.error("Non-JSON response:", res.status, text.slice(0, 200));
        
        if (res.status === 413) {
          throw new Error("O ficheiro enviado é demasiado grande. Por favor, envie uma imagem menor (limite: 1MB).");
        }
        
        if (res.status === 503 || res.status === 502 || res.status === 504) {
          throw new Error("AI_UNAVAILABLE");
        }
        
        throw new Error("Não foi possível processar a validação automática neste momento.");
      } else {
        evaluation = (await res.json()) as any;
      }

      if (!res.ok) {
        throw new Error(evaluation.error || "Falha ao comunicar com o servidor de validação inteligente.");
      }

      setAiEvaluation(evaluation);

      // Create Receipt document in Firestore for audit trail
      const receiptId = `receipt_${effectiveUid}_${selectedPlan || "trimestral"}_${Date.now()}`;
      const extractedAmountNum = Number(evaluation.amount) || 0;
      const receiptStatus = evaluation.approved 
        ? "approved_ia" 
        : (evaluation.status === "pending_review" ? "pending_review" : (evaluation.status === "error" ? "error" : "rejected_ia"));

      const receiptData = {
        id: receiptId,
        userId: effectiveUid,
        userName: user.fullName || user.shopName || "Sem Titular",
        userPhone: user.phone || "",
        accountNumber: user.phone || effectiveUid,
        userCountry: country,
        operationType: opType,
        operationTypeLabel: opLabel,
        planId: selectedPlan || "trimestral",
        planName: planName,
        amount: planPrice,
        expectedAmount: planPrice,
        extractedAmount: extractedAmountNum,
        paidAmount: extractedAmountNum,
        transactionId: evaluation.transactionId || "",
        duration: durationText,
        timestamp: new Date().toISOString(),
        fileData: receiptBase64 && receiptBase64.length > 100000 ? receiptBase64.slice(0, 100000) : (receiptBase64 || ""),
        fileName: receiptFile?.name || "",
        fileType: receiptFile?.type || "",
        textContent: receiptText,
        iaResult: evaluation,
        status: receiptStatus,
        adminViewed: false,
        timeline: [
          {
            timestamp: new Date().toISOString(),
            action: "escolha_plano",
            message: `${opLabel}: O utilizador escolheu o plano ${planName} (${planPrice} ${country === 'BR' ? 'R$' : 'MT'}).`,
            actor: "utilizador"
          },
          {
            timestamp: new Date().toISOString(),
            action: "envio_comprovante",
            message: `Comprovante enviado pelo cliente (${receiptFile?.name || "texto SMS"}).`,
            actor: "utilizador"
          },
          evaluation.approved ? {
            timestamp: new Date().toISOString(),
            action: "ia_analise",
            message: `A IA validou e aprovou a ${opLabel.toLowerCase()} automaticamente de forma inteligente.`,
            actor: "ia"
          } : {
            timestamp: new Date().toISOString(),
            action: "ia_rejeicao",
            message: `A IA recusou a ${opLabel.toLowerCase()} automaticamente. Motivo: ${evaluation.explanation}`,
            actor: "ia"
          },
          ...(evaluation.approved ? [{
            timestamp: new Date().toISOString(),
            action: "ativacao",
            message: `Assinatura (${opLabel}) ativada automaticamente pelo sistema.`,
            actor: "sistema"
          }] : [])
        ],
        adminNotes: ""
      };

      try {
        await Promise.race([
          setDoc(doc(firestoreDb, "receipts", receiptId), receiptData),
          new Promise((_, reject) => setTimeout(() => reject(new Error("Timeout saving receipt")), 5000))
        ]);

        // Dispatch background admin notifications
        notifyAdminNewReceiptUploaded({
          id: receiptId,
          userName: user.fullName || user.shopName,
          userPhone: user.phone,
          amount: planPrice,
          currency: country === 'BR' ? 'BRL' : 'MT',
          planName
        });

        if (evaluation.approved) {
          notifyAdminIaApprovedReceipt({
            id: receiptId,
            userName: user.fullName || user.shopName,
            userPhone: user.phone,
            amount: planPrice,
            currency: country === 'BR' ? 'BRL' : 'MT',
            autoActivated: true
          });
          notifyAdminPaymentConfirmedAndActivated(receiptId, user);
        } else {
          notifyAdminIaRejectedReceipt({
            id: receiptId,
            userName: user.fullName || user.shopName,
            userPhone: user.phone,
            amount: planPrice,
            currency: country === 'BR' ? 'BRL' : 'MT',
          }, evaluation.explanation || evaluation.reason || evaluation.error || 'Comprovativo não corresponde aos critérios exigidos');
        }
      } catch (receiptErr) {
        console.warn("Não foi possível salvar registro de comprovante no Firestore:", receiptErr);
      }

      if (evaluation.approved) {
        // Automatically activate/renew subscription & unlock user account!
        // CORE RENEWAL RULE: CURRENT_EXPIRY + DURATION (or NOW + DURATION if expired)
        const { newExpiryDate, isRenewal: wasActiveRenewal } = calculateRenewalExpiry(
          user.subscriptionExpiresAt,
          selectedPlan || 'trimestral'
        );
        const expiresAtISO = newExpiryDate.toISOString();
        const startedAtISO = wasActiveRenewal && user.subscriptionStartedAt ? user.subscriptionStartedAt : new Date().toISOString();
        const userRef = doc(firestoreDb, "users", effectiveUid);

        const nowMs = Date.now();
        const updatePayload = {
          subscriptionPlan: selectedPlan,
          subscriptionStatus: selectedPlan === "teste" ? "trial" : "active",
          subscriptionExpiresAt: expiresAtISO,
          subscriptionStartedAt: startedAtISO,
          usedTestCode: selectedPlan === "teste" ? true : (user.usedTestCode || false),
          blocked: false,
          blockedReason: null,
          blockedAt: null,
          updatedAt: nowMs
        };

        // Use setDoc with merge to be completely safe for new accounts as well as renewals
        try {
          await Promise.race([
            setDoc(userRef, updatePayload, { merge: true }),
            new Promise((_, reject) => setTimeout(() => reject(new Error("Client setDoc delayed")), 3000))
          ]);
        } catch (uErr) {
          console.warn("Client-side user setDoc timed out or skipped (backend server already handles activation):", uErr);
        }

        // Process partner reward if user was referred by a partner
        processPartnerRewardForPayment({
          referredUid: effectiveUid,
          paymentId: evaluation.transactionId || receiptId,
          paymentAmount: planPrice,
          planId: selectedPlan || 'trimestral',
          planName,
          currency: country === 'BR' ? 'BRL' : 'MT'
        }).catch(pErr => console.warn('Could not process partner reward:', pErr));
        
        // Trigger push notification to user
        fetch('/api/notify-event', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            eventName: 'PLAN_ACTIVATED',
            uid: effectiveUid,
            data: { planName: planName, operationType: opType }
          })
        }).catch(e => console.error('Subscription active push failed:', e));

        // Notify Admin of receipt approval
        fetch('/api/notify-event', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            eventName: 'RECEIPT_APPROVED_IA',
            uid: effectiveUid,
            data: {
              userName: user.fullName || user.shopName || "Cliente",
              planName: planName,
              amount: planPrice,
              currency: country === 'BR' ? 'BRL' : 'MZN',
              operationType: opType
            }
          })
        }).catch(e => console.error('Receipt approved push failed:', e));

        const updatedUserObj = { ...user, ...updatePayload };
        setPendingActivatedUser(updatedUserObj);
        setStep("success");
        setSuccessMsg(
          isRenewal 
            ? "A renovação do seu plano foi aprovada de forma inteligente e a validade foi estendida com sucesso!" 
            : "O seu pagamento foi aprovado de forma inteligente e instantânea! O seu plano já está ativo."
        );

        // Auto-navigate to unlocked dashboard after a brief delay if user doesn't click
        setTimeout(() => {
          onSubscriptionActivated(updatedUserObj);
        }, 3200);
      } else {
        // Notify Admin of receipt submission
        fetch('/api/notify-event', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            eventName: 'RECEIPT_SUBMITTED',
            uid: effectiveUid,
            data: {
              userName: user.fullName || user.shopName || "Cliente",
              planName: planName,
              amount: planPrice,
              currency: country === 'BR' ? 'BRL' : 'MZN',
              operationType: opType
            }
          })
        }).catch(e => console.error('Receipt submitted push failed:', e));

        // Notify user about IA automatic rejection
        fetch('/api/notify-event', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            eventName: 'RECEIPT_REJECTED_IA',
            uid: effectiveUid,
            data: { reason: evaluation.explanation || "Divergência de valores ou beneficiário." }
          })
        }).catch(e => console.error('Receipt IA rejected push failed:', e));

        if (evaluation.status === "pending_review") {
          setStep("pending_review");
        } else {
          setStep("rejected");
        }
      }

    } catch (err: any) {
      console.error("Payment analysis exception:", err);
      
      const errorMsg = err?.message && !err.message.includes("Object") 
        ? err.message 
        : "Não foi possível validar o seu comprovante automaticamente. Não se preocupe, registamos a sua solicitação e ela foi enviada para análise e auditoria manual da nossa equipa.";
      setError(errorMsg);
      
      // Fallback: save persistent record in receipts for audit trail with error details
      try {
        const receiptId = `receipt_${effectiveUid}_${selectedPlan || "trimestral"}_${Date.now()}`;
        const fallbackReceiptData = {
          id: receiptId,
          userId: effectiveUid,
          userName: user.fullName || user.shopName || "Sem Titular",
          userPhone: user.phone || "",
          accountNumber: user.phone || effectiveUid,
          userCountry: country,
          operationType: opType,
          operationTypeLabel: opLabel,
          planId: selectedPlan || "trimestral",
          planName: planName,
          amount: planPrice,
          expectedAmount: planPrice,
          extractedAmount: 0,
          paidAmount: 0,
          transactionId: "N/D",
          duration: durationText,
          timestamp: new Date().toISOString(),
          fileData: receiptBase64 && receiptBase64.length > 100000 ? receiptBase64.slice(0, 100000) : (receiptBase64 || ""),
          fileName: receiptFile?.name || "",
          fileType: receiptFile?.type || "",
          textContent: receiptText,
          iaResult: { 
            approved: false, 
            explanation: `Erro técnico na análise (${err?.message || "Falha de comunicação/servidor"}). Comprovante armazenado para auditoria manual do administrador.`,
            amount: 0,
            amountMatches: false,
            recipientName: "N/D",
            recipientMatches: false,
            transactionId: "N/D",
            transactionDate: "N/D",
            potentialFraud: false
          },
          status: "error",
          adminViewed: false,
          timeline: [
            {
              timestamp: new Date().toISOString(),
              action: "escolha_plano",
              message: `${opLabel}: O utilizador escolheu o plano ${planName}.`,
              actor: "utilizador"
            },
            {
              timestamp: new Date().toISOString(),
              action: "envio_comprovante",
              message: `Comprovante enviado pelo cliente (${receiptFile?.name || "texto SMS"}).`,
              actor: "utilizador"
            },
            {
              timestamp: new Date().toISOString(),
              action: "ia_erro",
              message: `Erro na análise automática (${err?.message || "Falha no servidor"}). Comprovante guardado para auditoria administrativa.`,
              actor: "sistema"
            }
          ],
          adminNotes: ""
        };
        await Promise.race([
          setDoc(doc(firestoreDb, "receipts", receiptId), fallbackReceiptData),
          new Promise((_, reject) => setTimeout(() => reject(new Error("Timeout saving fallback receipt")), 5000))
        ]);

        // Notify Admin of receipt submission
        fetch('/api/notify-event', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            eventName: 'RECEIPT_SUBMITTED',
            uid: user.firebaseUid,
            data: {
              userName: user.fullName || user.shopName || "Cliente",
              planName: planName,
              amount: planPrice,
              currency: country === 'BR' ? 'BRL' : 'MZN',
              operationType: opType
            }
          })
        }).catch(e => console.error('Fallback receipt submitted push failed:', e));

        setStep("pending_review");
      } catch (saveErr) {
        console.error("Failed fallback receipt save:", saveErr);
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen w-full bg-[#F3EDE2] text-neutral-800 flex flex-col justify-between p-4 sm:p-6 md:p-10 overflow-y-auto" id="checkout-root">
      {/* HEADER BAR */}
      <header className="max-w-5xl w-full mx-auto flex justify-between items-center py-4 border-b border-neutral-200 shrink-0">
        <div className="flex items-center space-x-3">
          <Logo size={44} />
          <div>
            <h1 className="text-base font-black text-neutral-800 tracking-tight leading-none">
              Minha <span className="text-[#F97316]">Banca</span>
            </h1>
            <span className="text-[10px] text-neutral-400 font-bold uppercase tracking-wider block mt-1">
              Plataforma de Checkout
            </span>
          </div>
        </div>
        <div className="flex items-center space-x-2">
          {onClose && (
            <button 
              onClick={onClose}
              className="px-4 py-2 bg-[#F97316] hover:bg-[#EA580C] text-white rounded-xl text-xs font-bold transition-all cursor-pointer mr-2 shadow-xs active:scale-95 flex items-center gap-1.5"
            >
              <ArrowLeft className="w-3.5 h-3.5 stroke-[2.5]" />
              <span>Voltar ao Aplicativo</span>
            </button>
          )}
          <button 
            onClick={onLogout}
            className="px-4 py-2 bg-neutral-100 hover:bg-neutral-200 text-neutral-600 rounded-xl text-xs font-bold transition-all cursor-pointer"
          >
            Sair da Conta
          </button>
        </div>
      </header>

      {/* FLOATING WHATSAPP BUTTON */}
      <button
        onClick={() => handleOpenWhatsApp(`Olá Suporte, preciso de ajuda com o pagamento da minha conta Minha Banca (${user.phone})`)}
        className="fixed bottom-6 right-6 bg-[#25D366] hover:bg-[#128C7E] text-white p-4 rounded-full shadow-lg shadow-green-200 z-50 flex items-center justify-center cursor-pointer transition-all active:scale-95"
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
      <main className="flex-1 max-w-5xl w-full mx-auto flex flex-col justify-start py-6 sm:py-8">
        <AnimatePresence mode="wait">
          {/* STEP 1: SELECT PLAN */}
          {step === "select_plan" && (
            <motion.div
              key="step-select-plan"
              initial={{ opacity: 0, y: 15 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -15 }}
              className="space-y-6"
            >
              <div className="text-center space-y-2 max-w-2xl mx-auto">
                <h2 className="text-2xl sm:text-3xl font-black text-neutral-800 tracking-tight">Ative a Sua Conta</h2>
                <p className="text-xs sm:text-sm text-neutral-500">
                  Para aceder à gestão completa da sua banca em {country === "BR" ? "Brasil 🇧🇷" : "Moçambique 🇲🇿"}, selecione o plano ideal para a sua necessidade.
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

              {/* Plans Grid: Responsive layout */}
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-2 max-w-3xl mx-auto gap-5">
                {getCountryPlans(country, checkoutConfig).map((plan) => {
                  const isHighlighted = plan.isRecommended || plan.isBestValue;
                  const borderClass = plan.cardBorderClass || (isHighlighted ? "border-2 border-[#F97316]" : "border border-neutral-200");
                  const btnClass = plan.buttonClass || "bg-[#F97316] text-white";

                  return (
                    <button
                      key={plan.id}
                      id={`checkout-plan-${plan.id}-button`}
                      onClick={() => handleSelectPlan(plan.id)}
                      className={`w-full text-left relative bg-white ${borderClass} rounded-3xl p-6 hover:shadow-xl transition-all cursor-pointer flex flex-col justify-between shadow-xs group`}
                    >
                      {plan.highlightBadge && (
                        <div className={`absolute -top-3.5 right-4 ${plan.highlightBadgeClass || 'bg-[#F97316] text-white'} text-[10px] font-black uppercase tracking-wider px-3 py-1 rounded-full shadow-xs`}>
                          {plan.highlightBadge}
                        </div>
                      )}
                      <div>
                        <div className="flex items-center justify-between mb-2">
                          <h3 className="text-xl font-black text-neutral-800">{plan.name}</h3>
                          <span className="p-2 bg-orange-50 text-[#F97316] rounded-xl font-bold text-xs">
                            {plan.durationLabel}
                          </span>
                        </div>
                        <p className="text-xs text-neutral-500 mb-4">{plan.description}</p>
                        
                        <div className="my-4 pt-4 border-t border-neutral-100">
                          <div className="flex items-baseline">
                            <span className="text-3xl font-black text-neutral-900">
                              {formatCurrencyWithSymbol(plan.price, country)}
                            </span>
                            <span className="text-xs text-neutral-400 font-bold ml-1.5">
                              / {plan.durationMonths} meses
                            </span>
                          </div>
                        </div>

                        <ul className="space-y-2 text-xs text-neutral-600">
                          {plan.features.map((feat, idx) => (
                            <li key={idx} className="flex items-center space-x-2">
                              <CheckCircle className="w-4 h-4 text-[#F97316] shrink-0" />
                              <span>{feat}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                      <div className={`mt-6 w-full py-3 ${btnClass} rounded-xl text-center text-xs font-black uppercase tracking-wider transition-all`}>
                        {user.subscriptionPlan === plan.id ? 'Continuar com este plano' : 'Escolher este plano'}
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* LILAS PREVIEW BANNER IN CHECKOUT */}
              <div className="p-4 bg-gradient-to-r from-purple-50 via-indigo-50 to-purple-50 border border-purple-200/80 rounded-2xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs text-purple-900 max-w-3xl mx-auto shadow-xs">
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
                <button
                  onClick={() => setStep("select_plan")}
                  className="p-2 hover:bg-neutral-200/60 bg-neutral-100 rounded-xl text-neutral-600 cursor-pointer transition-all flex items-center space-x-1 text-xs font-bold"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>Trocar Plano</span>
                </button>
                <div>
                  <h3 className="text-base font-black text-neutral-800 uppercase tracking-wider">
                    Instruções de Pagamento — {getPlanDetails(selectedPlan).name}
                  </h3>
                  <p className="text-xs text-neutral-400 font-medium">Efetue o pagamento utilizando as dados abaixo.</p>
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
                      const directPlan = checkoutConfig.BR?.[activePlanKey] || 
                                         (activePlanKey === "dois_anos" ? checkoutConfig.BR?.bianual : null) || 
                                         (activePlanKey === "bianual" ? checkoutConfig.BR?.dois_anos : null);
                      // Fallback para outros planos configurados
                      const fallbackBrPlan = checkoutConfig.BR?.trimestral || 
                                             checkoutConfig.BR?.anual || 
                                             checkoutConfig.BR?.semestral || 
                                             checkoutConfig.BR?.mensal;
                      const activePixKey = directPlan?.pixKey || fallbackBrPlan?.pixKey || "financeiro@minhabanca.com.br";
                      const activeTitular = directPlan?.titular || fallbackBrPlan?.titular || "Minha Banca Brasil";
                      const activePixType = directPlan?.pixType || fallbackBrPlan?.pixType || "Chave Pix (E-mail/Aleatória)";
                      const activeQrCode = directPlan?.qrCode || fallbackBrPlan?.qrCode || "";

                      return (
                        <div className="space-y-5">
                          {/* Beneficiary and Key info */}
                          <div className="bg-orange-50/40 rounded-2xl p-4 border border-orange-200/80 space-y-3">
                            <div className="flex justify-between items-center pb-2 border-b border-orange-200/50">
                              <div>
                                <span className="text-[10px] text-neutral-400 font-black uppercase tracking-widest block">Beneficiário / Titular</span>
                                <p className="text-sm font-black text-neutral-900 mt-0.5">{activeTitular}</p>
                              </div>
                              <span className="text-[10px] font-bold text-orange-700 bg-orange-100 px-2 py-0.5 rounded-md">{activePixType}</span>
                            </div>

                            <div className="space-y-1 pt-1">
                              <span className="text-[10px] font-black text-neutral-400 uppercase tracking-widest block">Código Pix Copia e Cola</span>
                              <div className="flex items-center bg-white border border-orange-200 rounded-xl p-2.5">
                                <p className="flex-1 text-xs font-mono font-medium text-neutral-800 select-all overflow-hidden text-ellipsis whitespace-nowrap mr-2">
                                  {activePixKey}
                                </p>
                                <button
                                  onClick={() => handleCopyText(activePixKey)}
                                  className="px-3 py-2 bg-[#F97316] hover:bg-[#EA580C] text-white rounded-lg cursor-pointer transition-all shrink-0 font-bold text-xs flex items-center space-x-1 shadow-sm"
                                  title="Copiar Código Pix"
                                >
                                  <Copy className="w-3.5 h-3.5" />
                                  <span>Copiar</span>
                                </button>
                              </div>
                            </div>
                          </div>

                          {activeQrCode ? (
                            <div className="flex flex-col items-center justify-center p-5 border border-neutral-200 rounded-2xl bg-neutral-50 space-y-2">
                              <span className="text-[10px] font-black text-neutral-400 uppercase tracking-widest">QR Code Pix</span>
                              <img 
                                src={activeQrCode} 
                                alt="QR Code Pix" 
                                className="w-56 h-56 object-contain rounded-xl shadow-sm bg-white p-2 border border-neutral-100"
                                referrerPolicy="no-referrer"
                              />
                              <span className="text-[10px] text-neutral-500 font-bold uppercase mt-1">Aponte a câmera do aplicativo do seu banco</span>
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
                        <label className="text-[10px] font-black text-neutral-400 uppercase tracking-widest block mb-2">Selecione a Forma de Envio</label>
                        <div className="grid grid-cols-3 gap-2">
                          <button
                            onClick={() => setPaymentMethod("mpesa")}
                            className={`py-3 rounded-2xl text-xs font-black uppercase tracking-wider transition-all border cursor-pointer ${
                              paymentMethod === "mpesa"
                                ? "bg-red-500 text-white border-red-500 shadow-md shadow-red-500/10"
                                : "bg-neutral-50 text-neutral-500 border-neutral-200 hover:border-neutral-400"
                            }`}
                          >
                            M-Pesa
                          </button>
                          <button
                            onClick={() => setPaymentMethod("mmola")}
                            className={`py-3 rounded-2xl text-xs font-black uppercase tracking-wider transition-all border cursor-pointer ${
                              paymentMethod === "mmola"
                                ? "bg-orange-500 text-white border-orange-500 shadow-md shadow-orange-500/10"
                                : "bg-neutral-50 text-neutral-500 border-neutral-200 hover:border-neutral-400"
                            }`}
                          >
                            M-Mola
                          </button>
                          <button
                            onClick={() => setPaymentMethod("banco")}
                            className={`py-3 rounded-2xl text-xs font-black uppercase tracking-wider transition-all border cursor-pointer ${
                              paymentMethod === "banco"
                                ? "bg-blue-600 text-white border-blue-600 shadow-md shadow-blue-500/10"
                                : "bg-neutral-50 text-neutral-500 border-neutral-200 hover:border-neutral-400"
                            }`}
                          >
                            Banco
                          </button>
                        </div>
                      </div>

                      {/* Operator Instructions Box */}
                      <div className="bg-neutral-50 rounded-2xl p-5 border border-neutral-200 space-y-4">
                        <h4 className="text-xs font-black text-neutral-800 uppercase tracking-wider">
                          Dados da Conta ({paymentMethod === "mpesa" ? "M-Pesa" : paymentMethod === "mmola" ? "M-Mola" : "Banco"}):
                        </h4>
                        
                        <div className="space-y-3">
                          <div>
                            <span className="text-[10px] text-neutral-400 font-black uppercase tracking-widest block">Titular da Conta</span>
                            <p className="text-sm font-black text-neutral-800 mt-0.5">
                              {(() => {
                                const mzConfig = checkoutConfig.MZ?.[selectedPlan || "trimestral"] || (selectedPlan === "dois_anos" ? checkoutConfig.MZ?.["bianual"] : checkoutConfig.MZ?.trimestral || checkoutConfig.MZ?.mensal);
                                if (paymentMethod === "mpesa") return mzConfig?.mpesaName || checkoutConfig.MZ?.trimestral?.mpesaName || checkoutConfig.MZ?.mensal?.mpesaName || "DURCERTO";
                                if (paymentMethod === "mmola") return mzConfig?.mmolaName || checkoutConfig.MZ?.trimestral?.mmolaName || checkoutConfig.MZ?.mensal?.mmolaName || "DUCERTO ARLINDO";
                                return mzConfig?.bancoName || checkoutConfig.MZ?.trimestral?.bancoName || checkoutConfig.MZ?.mensal?.bancoName || "DUCERTO ARLINDO MUCHIUA";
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
                                  const mzConfig = checkoutConfig.MZ?.[selectedPlan || "trimestral"] || (selectedPlan === "dois_anos" ? checkoutConfig.MZ?.["bianual"] : checkoutConfig.MZ?.trimestral || checkoutConfig.MZ?.mensal);
                                  if (paymentMethod === "mpesa") return mzConfig?.mpesaPhone || checkoutConfig.MZ?.trimestral?.mpesaPhone || checkoutConfig.MZ?.mensal?.mpesaPhone || "841291074";
                                  if (paymentMethod === "mmola") return mzConfig?.mmolaPhone || checkoutConfig.MZ?.trimestral?.mmolaPhone || checkoutConfig.MZ?.mensal?.mmolaPhone || "878030659";
                                  return mzConfig?.bancoNumber || checkoutConfig.MZ?.trimestral?.bancoNumber || checkoutConfig.MZ?.mensal?.bancoNumber || "962933260";
                                })()}
                              </p>
                            </div>
                            <button
                              onClick={() => {
                                const mzConfig = checkoutConfig.MZ?.[selectedPlan || "trimestral"] || (selectedPlan === "dois_anos" ? checkoutConfig.MZ?.["bianual"] : checkoutConfig.MZ?.trimestral || checkoutConfig.MZ?.mensal);
                                const textToCopy = paymentMethod === "mpesa" 
                                  ? (mzConfig?.mpesaPhone || checkoutConfig.MZ?.trimestral?.mpesaPhone || checkoutConfig.MZ?.mensal?.mpesaPhone || "841291074")
                                  : paymentMethod === "mmola"
                                    ? (mzConfig?.mmolaPhone || checkoutConfig.MZ?.trimestral?.mmolaPhone || checkoutConfig.MZ?.mensal?.mmolaPhone || "878030659")
                                    : (mzConfig?.bancoNumber || checkoutConfig.MZ?.trimestral?.bancoNumber || checkoutConfig.MZ?.mensal?.bancoNumber || "962933260");
                                handleCopyText(textToCopy);
                              }}
                              className="px-3 py-2 bg-neutral-100 hover:bg-neutral-200 rounded-xl text-neutral-700 text-xs font-black uppercase transition-all cursor-pointer flex items-center space-x-1"
                            >
                              <Copy className="w-3.5 h-3.5" />
                              <span>Copiar</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                {/* Right Column: Order Summary & Next Action */}
                <div className="lg:col-span-5 bg-white p-6 sm:p-8 rounded-3xl border border-neutral-200 shadow-sm space-y-6">
                  <div className="space-y-3 pb-4 border-b border-neutral-100">
                    <span className="text-[10px] font-black text-neutral-400 uppercase tracking-widest block">Resumo do Pedido</span>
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
                          const defaultPrice = country === "BR" ? planDetails.priceBR : planDetails.priceMZ;
                          const customPrice = checkoutConfig[country]?.[selectedPlan || "trimestral"]?.price ?? 
                                              (selectedPlan === "dois_anos" ? checkoutConfig[country]?.bianual?.price : undefined);
                          const price = (customPrice !== undefined && customPrice > 0) ? customPrice : defaultPrice;
                          return formatCurrencyWithSymbol(price, country);
                        })()}
                      </span>
                    </div>
                  </div>

                  <button
                    onClick={() => setStep("upload_receipt")}
                    className="w-full py-4 bg-[#F97316] hover:bg-[#EA580C] text-white rounded-2xl text-xs font-black uppercase tracking-wider shadow-lg shadow-orange-500/20 transition-all flex items-center justify-center space-x-2 cursor-pointer active:scale-98"
                  >
                    <span>Já fiz o pagamento</span>
                    <ChevronRight className="w-4 h-4 stroke-[2.5]" />
                  </button>

                  <p className="text-[10px] text-neutral-400 text-center leading-relaxed">
                    Ao clicar em "Já fiz o pagamento", você avançará para o envio do comprovante para liberação instantânea da sua conta.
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
                <button
                  onClick={() => setStep("checkout")}
                  className="p-2 hover:bg-neutral-200/60 bg-neutral-100 rounded-xl text-neutral-600 cursor-pointer transition-all flex items-center space-x-1 text-xs font-bold"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>Voltar às Instruções</span>
                </button>
                <div>
                  <h3 className="text-base font-black text-neutral-800 uppercase tracking-wider">
                    Enviar Comprovante de Pagamento
                  </h3>
                  <p className="text-xs text-neutral-400 font-medium">Validação automática por Inteligência Artificial.</p>
                </div>
              </div>

              {error && (
                <div className="p-3 bg-red-50 border border-red-100 text-[#DC2626] rounded-xl text-xs font-bold flex items-center space-x-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{error}</span>
                </div>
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
                      dragActive ? "border-[#D9C19E] bg-[#D9C19E]/10" : "border-neutral-200 bg-neutral-50/60 hover:bg-neutral-50"
                    }`}
                  >
                    <div className="w-14 h-14 bg-[#F97316]/10 text-[#F97316] rounded-full flex items-center justify-center">
                      <Upload className="w-7 h-7" />
                    </div>
                    <div>
                      <p className="text-xs font-black text-neutral-700">Arraste e solte o ficheiro do comprovante</p>
                      <p className="text-[10px] text-neutral-400 mt-1">Imagens (PNG, JPG) ou PDFs de transferência</p>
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
                        <button onClick={() => { setReceiptFile(null); setReceiptBase64(""); }} className="text-red-500 hover:text-red-700 cursor-pointer ml-1">
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {/* Right: Text / SMS Copy Paste */}
                <div className="lg:col-span-6 bg-white p-6 sm:p-8 rounded-3xl border border-neutral-200 shadow-sm space-y-4">
                  <span className="text-[10px] font-black text-neutral-400 uppercase tracking-widest block">
                    Opção 2: {country === "BR" ? "Comprovante em Texto / Pix" : "SMS Copiado"}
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
                    className="w-full bg-neutral-50/60 border border-neutral-200 p-3.5 rounded-2xl text-xs outline-none focus:ring-2 focus:ring-[#F97316] focus:border-transparent transition-all"
                  />

                  {/* SUBMIT BUTTON */}
                  <button
                    onClick={handleAnalyzePayment}
                    disabled={loading || (!receiptFile && !receiptText.trim())}
                    className="w-full py-4 bg-[#F97316] hover:bg-[#EA580C] disabled:opacity-50 text-white rounded-2xl text-xs font-black uppercase tracking-wider shadow-lg shadow-orange-500/20 transition-all flex items-center justify-center space-x-2 cursor-pointer active:scale-98"
                  >
                    {loading ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>IA Analisando Comprovante...</span>
                      </>
                    ) : (
                      <>
                        <Sparkles className="w-4 h-4" />
                        <span>Analisar e Ativar Conta</span>
                      </>
                    )}
                  </button>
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
              className="max-w-xl mx-auto space-y-6 bg-white p-8 sm:p-10 rounded-3xl border border-neutral-200 text-center flex flex-col items-center shadow-sm"
            >
              <div className="w-16 h-16 bg-amber-50 text-amber-500 rounded-full flex items-center justify-center animate-pulse">
                <Clock className="w-8 h-8 stroke-[2.5]" />
              </div>
              <div className="space-y-2">
                <h3 className="text-2xl font-black text-neutral-800 tracking-tight">Sob Análise Manual</h3>
                <p className="text-xs text-neutral-500 max-w-sm">
                  O seu comprovante foi guardado e está a ser verificado de forma manual pela nossa equipe de administração.
                </p>
              </div>

              {aiEvaluation && (
                <div className="bg-amber-50 border border-amber-100 rounded-2xl p-4 text-left text-xs text-neutral-600 max-w-sm w-full space-y-1">
                  <span className="text-[9px] font-black text-amber-500 uppercase tracking-widest block">Nota do Validador</span>
                  <p>{aiEvaluation.explanation || "O sistema registou o seu comprovante para auditoria manual rápida."}</p>
                </div>
              )}

              <div className="pt-4 border-t border-neutral-100 w-full flex flex-col space-y-3">
                <button
                  onClick={() => handleOpenWhatsApp(`Olá Administrador, enviei o meu comprovante de pagamento para o plano ${selectedPlan} (${user.phone}) e aguardo ativação.`)}
                  className="w-full py-3.5 bg-[#25D366] hover:bg-[#128C7E] text-white rounded-xl text-xs font-black uppercase tracking-wider flex items-center justify-center space-x-2 cursor-pointer shadow-md shadow-green-500/10"
                >
                  <MessageSquare className="w-4 h-4" />
                  <span>Acelerar pelo WhatsApp</span>
                </button>
                <button
                  onClick={() => setStep("select_plan")}
                  className="text-xs text-neutral-400 hover:text-neutral-600 font-bold uppercase cursor-pointer py-1"
                >
                  Voltar ao Início
                </button>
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
                <h3 className="text-2xl font-black text-neutral-800 tracking-tight">Comprovante Não Aprovado</h3>
                <p className="text-xs text-neutral-500 max-w-sm">
                  A validação automática identificou uma inconsistência no comprovante enviado.
                </p>
              </div>

              {aiEvaluation && (
                <div className="bg-red-50/80 border border-red-200/60 rounded-2xl p-4 text-left text-xs text-red-900 max-w-sm w-full space-y-1.5 shadow-xs">
                  <span className="text-[10px] font-black text-red-600 uppercase tracking-widest block">Motivo da Rejeição:</span>
                  <p className="font-semibold leading-relaxed">{aiEvaluation.explanation || "Os dados do comprovante não coincidem com o valor ou beneficiário do plano."}</p>
                </div>
              )}

              <div className="pt-4 border-t border-neutral-100 w-full flex flex-col space-y-3">
                <button
                  onClick={() => setStep("upload_receipt")}
                  className="w-full py-3.5 bg-[#F97316] hover:bg-[#EA580C] text-white rounded-xl text-xs font-black uppercase tracking-wider flex items-center justify-center space-x-2 cursor-pointer shadow-md shadow-orange-500/10"
                >
                  <Upload className="w-4 h-4" />
                  <span>Reenviar Comprovante Correto</span>
                </button>

                <button
                  onClick={() => handleOpenWhatsApp(`Olá Suporte, o meu pagamento de assinatura do plano ${selectedPlan} (${user.phone}) apresentou a seguinte observação: "${aiEvaluation?.explanation || 'Comprovante não aprovado'}". Preciso de ajuda.`)}
                  className="w-full py-3.5 bg-[#25D366] hover:bg-[#128C7E] text-white rounded-xl text-xs font-black uppercase tracking-wider flex items-center justify-center space-x-2 cursor-pointer shadow-md shadow-green-500/10"
                >
                  <MessageSquare className="w-4 h-4" />
                  <span>Falar com o Suporte no WhatsApp</span>
                </button>

                <button
                  onClick={() => setStep("select_plan")}
                  className="text-xs text-neutral-400 hover:text-neutral-600 font-bold uppercase cursor-pointer py-1"
                >
                  Escolher Outro Plano
                </button>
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
                  <span>Aprovado Instantaneamente pela IA</span>
                </span>
                <h3 className="text-2xl sm:text-3xl font-black text-neutral-800 tracking-tight">Pagamento Confirmado!</h3>
                <p className="text-xs text-neutral-500 max-w-sm">
                  {successMsg || "O seu comprovante foi validado com sucesso e a sua conta está 100% desbloqueada."}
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
                      <span className="font-bold text-neutral-800">{aiEvaluation.amount} {country === 'BR' ? 'R$' : 'MT'}</span>
                    </div>
                  )}
                  {aiEvaluation.transactionId && (
                    <div className="flex justify-between items-center text-[11px] font-semibold text-neutral-600">
                      <span>Ref / ID:</span>
                      <span className="font-mono text-neutral-800">{aiEvaluation.transactionId}</span>
                    </div>
                  )}
                  <p className="pt-2 border-t border-emerald-100/80 text-[11px] text-emerald-800 italic">
                    "{aiEvaluation.explanation || "Comprovante autêntico validado com sucesso."}"
                  </p>
                </div>
              )}

              <div className="pt-4 border-t border-neutral-100 w-full">
                <button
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
                </button>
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
