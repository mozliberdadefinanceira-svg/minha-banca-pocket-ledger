import { useState, useEffect } from "react";
import {
  Users,
  Copy,
  Share2,
  Check,
  Award,
  DollarSign,
  Repeat,
  Search,
  Send,
  Clock,
  CheckCircle2,
  AlertCircle,
  XCircle,
  Sparkles,
  Wallet,
  RefreshCw,
  ArrowUpRight,
  ArrowLeftRight,
  Globe,
  ShieldCheck,
  X,
} from "lucide-react";
import { safeLocalStorage } from "../lib/safeStorage";
import { safeParseDate, safeFormatDate, safeFormatDateTime } from "../lib/dateUtils";
import {
  User,
  PartnerSummary,
  ReferralItem,
  RewardItem,
  WithdrawalItem,
  PartnerConversionItem,
  PartnerLevel,
} from "../types";
import {
  fetchPartnerData,
  requestPartnerWithdrawal,
  getOrGeneratePartnerCode,
  getGuaranteedPartnerCode,
  listenPartnerData,
  activatePartnerProgram,
  convertPartnerBalance,
  calculateConvertedAmount,
  formatPartnerCurrency,
  detectCountryFromPhoneOrData,
  savePartnerPayoutSettings,
} from "../services/partnerService";
import PortalModal from "./PortalModal";
import { LilasBalanceCard } from "./LilasBalanceCard";

function maskPhone(phone: string): string {
  if (!phone) return "";
  const clean = phone.replace(/[^0-9+]/g, "");
  if (clean.length < 8) return clean;

  const countryCodeMatch = clean.match(/^(\+\d{1,3})?\s?(\d{2})(\d+)(\d{3})$/);

  if (countryCodeMatch) {
    const cc = countryCodeMatch[1] ? `${countryCodeMatch[1]} ` : "";
    const prefix = countryCodeMatch[2];
    const middle = "*".repeat(countryCodeMatch[3].length);
    const suffix = countryCodeMatch[4];
    return `${cc}${prefix}${middle}${suffix}`;
  }

  return clean.substring(0, 4) + "*****" + clean.substring(clean.length - 3);
}

interface PartnerProgramTabProps {
  user: User;
  onUserUpdate?: (updatedUser: User) => void;
}

export default function PartnerProgramTab({ user, onUserUpdate }: PartnerProgramTabProps) {
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [isLilasModalOpen, setIsLilasModalOpen] = useState(false);
  const [activeSubTab, setActiveSubTab] = useState<
    "overview" | "referrals" | "rewards" | "convert" | "withdraw"
  >("overview");

  const [summary, setSummary] = useState<PartnerSummary | null>(null);
  const [referrals, setReferrals] = useState<ReferralItem[]>([]);
  const [rewards, setRewards] = useState<RewardItem[]>([]);
  const [withdrawals, setWithdrawals] = useState<WithdrawalItem[]>([]);
  const [conversions, setConversions] = useState<PartnerConversionItem[]>([]);

  // Search filter for referrals
  const [searchTerm, setSearchTerm] = useState("");
  const [activating, setActivating] = useState(false);
  const isAcceptedPartner = Boolean(
    user.isPartner === true ||
    user.partnerActivatedAt ||
    (user as any).role === "admin" ||
    user.isAdmin === true ||
    (user.partnerCode && user.isPartner !== false),
  );
  const isPartnerActive = isAcceptedPartner;

  const [isPartnerAcceptModalOpen, setIsPartnerAcceptModalOpen] = useState(false);
  const [pendingActionAfterAccept, setPendingActionAfterAccept] = useState<(() => void) | null>(
    null,
  );

  const checkPartnerAcceptedOrPrompt = (action: () => void) => {
    if (isAcceptedPartner) {
      action();
    } else {
      setPendingActionAfterAccept(() => action);
      setIsPartnerAcceptModalOpen(true);
    }
  };

  const handleActivatePartner = async () => {
    setActivating(true);
    try {
      const res = await activatePartnerProgram(user);
      if (onUserUpdate) {
        onUserUpdate(res.user);
      }
      await loadData(true);
    } catch (err) {
      console.error("Error activating partner program:", err);
    } finally {
      setActivating(false);
    }
  };

  const partnerCountry: "MZ" | "BR" = detectCountryFromPhoneOrData(user.phone, user.country);
  const isBR = partnerCountry === "BR";
  const uid = user.firebaseUid || user.phone;

  // Currency Conversion State (1 BRL = 10 MZN | 10 MZN = 1 BRL)
  const [convertFromCurrency, setConvertFromCurrency] = useState<"BRL" | "MZN">(
    isBR ? "MZN" : "BRL",
  );
  const convertToCurrency: "BRL" | "MZN" = convertFromCurrency === "BRL" ? "MZN" : "BRL";
  const [convertAmount, setConvertAmount] = useState("");
  const [convertSubmitting, setConvertSubmitting] = useState(false);
  const [convertError, setConvertError] = useState("");
  const [convertSuccess, setConvertSuccess] = useState("");
  const [pendingOperationId, setPendingOperationId] = useState<string>(
    () => `op_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`,
  );

  // Withdrawal form state — Strictly separated by country
  const withdrawCurrencyCode: "BRL" | "MZN" = isBR ? "BRL" : "MZN";
  const currency = isBR ? "R$" : "MT";
  const minWithdrawal = isBR ? 20 : 120;
  const [withdrawAmount, setWithdrawAmount] = useState("");
  const [withdrawSubmitting, setWithdrawSubmitting] = useState(false);
  const [withdrawError, setWithdrawError] = useState("");
  const [withdrawSuccess, setWithdrawSuccess] = useState("");

  // Persistent Pix Payout Configuration (for Brazil 🇧🇷)
  const initialPix =
    user.partnerPayoutPix ||
    (() => {
      try {
        const stored = safeLocalStorage.getItem(`partner_pix_${uid}`);
        return stored ? JSON.parse(stored) : null;
      } catch {
        return null;
      }
    })();

  const [pixBeneficiaryName, setPixBeneficiaryName] = useState(
    initialPix?.beneficiaryName || user.fullName || "",
  );
  const [pixKeyType, setPixKeyType] = useState<"cpf" | "cnpj" | "email" | "phone" | "random">(
    initialPix?.keyType || "cpf",
  );
  const [pixKey, setPixKey] = useState(initialPix?.key || "");
  const [isEditingPix, setIsEditingPix] = useState(
    !initialPix?.key || !initialPix?.beneficiaryName,
  );

  // Persistent Mozambican Payout Configuration (for Mozambique 🇲🇿)
  const initialMZ =
    user.partnerPayoutMZ ||
    (() => {
      try {
        const stored = safeLocalStorage.getItem(`partner_mz_${uid}`);
        return stored ? JSON.parse(stored) : null;
      } catch {
        return null;
      }
    })();

  const [mzBeneficiaryName, setMzBeneficiaryName] = useState(
    initialMZ?.beneficiaryName || user.fullName || "",
  );
  const [mzMethod, setMzMethod] = useState<"mpesa" | "emola">(initialMZ?.method || "mpesa");
  const [mzPhone, setMzPhone] = useState(
    initialMZ?.phone || (user.phone ? user.phone.replace(/^\+?258/, "").trim() : ""),
  );
  const [isEditingMZ, setIsEditingMZ] = useState(!initialMZ?.phone || !initialMZ?.beneficiaryName);

  const loadData = async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);

    const cacheKey = `minha_banca_partner_data_${uid}`;

    // 1. Try restoring from local cache immediately for instant offline render
    try {
      const cachedStr = safeLocalStorage.getItem(cacheKey);
      if (cachedStr) {
        const cached = JSON.parse(cachedStr);
        if (cached?.summary) {
          setSummary(cached.summary);
          setReferrals(cached.referrals || []);
          setRewards(cached.rewards || []);
          setWithdrawals(cached.withdrawals || []);
          setConversions(cached.conversions || []);
        }
      }
    } catch (e) {
      console.warn("Could not parse cached partner data:", e);
    }

    try {
      const timeoutPromise = new Promise((resolve) => setTimeout(resolve, 3500));
      await Promise.race([
        (async () => {
          // Ensure code exists and is permanently stored in Firestore user document & partner_codes
          const guaranteedCode = await getOrGeneratePartnerCode(user);
          const activeCode = guaranteedCode || getGuaranteedPartnerCode(user);
          const activeLink = `${window.location.origin}/?ref=${activeCode}`;

          let data;
          try {
            data = await fetchPartnerData(uid, user.country || "MZ");
          } catch (fetchErr) {
            console.warn(
              "Network fetch for partner data failed (likely offline). Using local offline fallback.",
              fetchErr,
            );
            data = {
              summary: {
                partnerCode: activeCode,
                partnerLink: activeLink,
                saldoDisponivel: 0,
                saldoPendente: 0,
                saquesPendentes: 0,
                totalGanho: 0,
                saldoDisponivelMZN: 0,
                saldoDisponivelBRL: 0,
                saldoPendenteMZN: 0,
                saldoPendenteBRL: 0,
                saquesPendentesMZN: 0,
                saquesPendentesBRL: 0,
                totalGanhoMZN: 0,
                totalGanhoBRL: 0,
                comissoesRenovacaoMZN: 0,
                comissoesRenovacaoBRL: 0,
                totalConvertidoDeMZN: 0,
                totalConvertidoParaMZN: 0,
                totalConvertidoDeBRL: 0,
                totalConvertidoParaBRL: 0,
                conversionsCount: 0,
                clientesCadastrados: 0,
                clientesAtivados: 0,
                clientesAtivos: 0,
                renovacoes: 0,
                comissoesRenovacao: 0,
                nivel: "Bronze" as PartnerLevel,
                proximoNivel: "Prata" as PartnerLevel,
                faltamParaProximoNivel: 5,
                progressoPercentual: 0,
                currency: user.country === "BR" ? "R$" : "MT",
              },
              referrals: [],
              rewards: [],
              withdrawals: [],
              conversions: [],
            };
          }

          if (data.summary) {
            data.summary.partnerCode = activeCode;
            data.summary.partnerLink = activeLink;
          }

          setSummary(data.summary);
          setReferrals(data.referrals || []);
          setRewards(data.rewards || []);
          setWithdrawals(data.withdrawals || []);
          setConversions(data.conversions || []);

          // Save to local cache for offline usage
          try {
            safeLocalStorage.setItem(cacheKey, JSON.stringify(data));
          } catch (e) {}

          if (guaranteedCode && user.partnerCode !== guaranteedCode) {
            const updatedUser = { ...user, partnerCode: guaranteedCode };
            safeLocalStorage.setItem("minha_banca_user", JSON.stringify(updatedUser));
            if (onUserUpdate) {
              onUserUpdate(updatedUser);
            }
          }
        })(),
        timeoutPromise,
      ]);
    } catch (err) {
      console.error("Error loading partner tab data:", err);
    } finally {
      // Fallback summary if loading completed without summary
      setSummary((prev) => {
        if (prev) return prev;
        const fallbackCode = getGuaranteedPartnerCode(user);
        return {
          partnerCode: fallbackCode,
          partnerLink: `${window.location.origin}/?ref=${fallbackCode}`,
          saldoDisponivel: 0,
          saldoPendente: 0,
          saquesPendentes: 0,
          totalGanho: 0,
          saldoDisponivelMZN: 0,
          saldoDisponivelBRL: 0,
          saldoPendenteMZN: 0,
          saldoPendenteBRL: 0,
          saquesPendentesMZN: 0,
          saquesPendentesBRL: 0,
          totalGanhoMZN: 0,
          totalGanhoBRL: 0,
          comissoesRenovacaoMZN: 0,
          comissoesRenovacaoBRL: 0,
          totalConvertidoDeMZN: 0,
          totalConvertidoParaMZN: 0,
          totalConvertidoDeBRL: 0,
          totalConvertidoParaBRL: 0,
          conversionsCount: 0,
          clientesCadastrados: 0,
          clientesAtivados: 0,
          clientesAtivos: 0,
          renovacoes: 0,
          comissoesRenovacao: 0,
          nivel: "Bronze" as PartnerLevel,
          proximoNivel: "Prata" as PartnerLevel,
          faltamParaProximoNivel: 5,
          progressoPercentual: 0,
          currency: user.country === "BR" ? "R$" : "MT",
        };
      });
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    let unsubscribe: (() => void) | undefined;

    const initAndListen = async () => {
      await loadData(); // Initial load and code generation

      const codeForListener = user.partnerCode || getGuaranteedPartnerCode(user);
      // Set up real-time listener with initial code to prevent flicker
      unsubscribe = listenPartnerData(
        uid,
        user.country || "MZ",
        (data) => {
          setSummary(data.summary);
          setReferrals(data.referrals);
          setRewards(data.rewards);
          setWithdrawals(data.withdrawals);
          setConversions(data.conversions || []);
        },
        codeForListener,
        user,
      );
    };

    initAndListen();

    return () => {
      if (unsubscribe) unsubscribe();
    };
  }, [uid]);

  const handleCopyLink = () => {
    checkPartnerAcceptedOrPrompt(() => {
      const linkToCopy =
        summary?.partnerLink || `${window.location.origin}/?ref=${getGuaranteedPartnerCode(user)}`;
      navigator.clipboard.writeText(linkToCopy);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2500);
    });
  };

  const handleCopyCode = () => {
    checkPartnerAcceptedOrPrompt(() => {
      const codeToCopy = summary?.partnerCode || getGuaranteedPartnerCode(user);
      navigator.clipboard.writeText(codeToCopy);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2500);
    });
  };

  const handleShareLink = async () => {
    checkPartnerAcceptedOrPrompt(async () => {
      const codeToShare = summary?.partnerCode || getGuaranteedPartnerCode(user);
      const linkToShare = summary?.partnerLink || `${window.location.origin}/?ref=${codeToShare}`;
      if (navigator.share) {
        try {
          await navigator.share({
            title: "Minha Banca - Gestão Inteligente de Negócios",
            text: `Crie a sua conta no aplicativo Minha Banca usando o meu código de parceiro ${codeToShare} e gira as suas vendas com facilidade:`,
            url: linkToShare,
          });
        } catch (e) {
          const linkToCopy =
            summary?.partnerLink ||
            `${window.location.origin}/?ref=${getGuaranteedPartnerCode(user)}`;
          navigator.clipboard.writeText(linkToCopy);
          setCopiedLink(true);
          setTimeout(() => setCopiedLink(false), 2500);
        }
      } else {
        const linkToCopy =
          summary?.partnerLink ||
          `${window.location.origin}/?ref=${getGuaranteedPartnerCode(user)}`;
        navigator.clipboard.writeText(linkToCopy);
        setCopiedLink(true);
        setTimeout(() => setCopiedLink(false), 2500);
      }
    });
  };

  const availableSourceForConversion =
    convertFromCurrency === "BRL"
      ? summary?.saldoDisponivelBRL || 0
      : summary?.saldoDisponivelMZN || 0;

  const pendingSourceForConversion =
    convertFromCurrency === "BRL" ? summary?.saldoPendenteBRL || 0 : summary?.saldoPendenteMZN || 0;

  const parsedConvertAmount = parseFloat(convertAmount);
  const conversionPreview = calculateConvertedAmount(
    !isNaN(parsedConvertAmount) && parsedConvertAmount > 0 ? parsedConvertAmount : 0,
    convertFromCurrency,
    convertToCurrency,
  );

  const handleConvertSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setConvertError("");
    setConvertSuccess("");

    const val = parseFloat(convertAmount);
    if (isNaN(val) || val <= 0 || !Number.isFinite(val)) {
      setConvertError("Insira um valor válido maior que zero para converter.");
      return;
    }

    if (val > availableSourceForConversion + 0.0001) {
      if (
        pendingSourceForConversion > 0 &&
        val <= availableSourceForConversion + pendingSourceForConversion
      ) {
        setConvertError(
          `A conversão só pode usar saldo que já esteja disponível (${formatPartnerCurrency(availableSourceForConversion, convertFromCurrency)}). Comissões pendentes (${formatPartnerCurrency(pendingSourceForConversion, convertFromCurrency)}) só ficam disponíveis após 24 horas.`,
        );
        return;
      }
      setConvertError(
        `Não é possível converter um valor maior do que o saldo disponível (${formatPartnerCurrency(availableSourceForConversion, convertFromCurrency)}).`,
      );
      return;
    }

    if (conversionPreview.toAmount <= 0) {
      setConvertError("O valor inserido é demasiado pequeno para conversão.");
      return;
    }

    setConvertSubmitting(true);

    // Forced safety timeout to prevent infinite spinner
    const safetyTimeout = setTimeout(() => {
      setConvertSubmitting(false);
      setConvertError(
        "A operação está a demorar mais do que o previsto. Por favor, verifique o seu histórico em alguns segundos.",
      );
    }, 25000);

    try {
      const res = await convertPartnerBalance({
        partnerUid: uid,
        partnerCode: summary?.partnerCode || getGuaranteedPartnerCode(user),
        partnerName: user.fullName || user.shopName || "Parceiro",
        partnerPhone: user.phone || "",
        partnerCountry: user.country === "BR" ? "BR" : "MZ",
        fromCurrency: convertFromCurrency,
        toCurrency: convertToCurrency,
        fromAmount: val,
        operationId: pendingOperationId,
      });

      if (res.success) {
        setConvertSuccess(res.message);
        setConvertAmount("");
        setPendingOperationId(`op_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`);

        // Non-blocking refresh
        loadData(true).catch(() => {});
      } else {
        setConvertError(res.message);
      }
    } catch (err: any) {
      setConvertError(err?.message || "Falha ao realizar a conversão de saldo.");
    } finally {
      clearTimeout(safetyTimeout);
      setConvertSubmitting(false);
    }
  };

  const availableForSelectedWithdrawal = isBR
    ? summary?.saldoDisponivelBRL || 0
    : summary?.saldoDisponivelMZN || 0;

  const handleSelectQuickAmount = (mode: "all" | "half") => {
    if (mode === "all") {
      setWithdrawAmount(availableForSelectedWithdrawal.toString());
    } else if (mode === "half") {
      const half = Math.floor((availableForSelectedWithdrawal / 2) * 100) / 100;
      setWithdrawAmount(half.toString());
    }
  };

  const handleWithdrawSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setWithdrawError("");
    setWithdrawSuccess("");

    const val = parseFloat(withdrawAmount);
    if (isNaN(val) || val <= 0) {
      setWithdrawError("Insira um valor válido para o levantamento.");
      return;
    }

    if (val < minWithdrawal) {
      setWithdrawError(
        `O valor mínimo para levantamento em ${withdrawCurrencyCode} é de ${minWithdrawal} ${currency}.`,
      );
      return;
    }

    if (!summary || val > availableForSelectedWithdrawal + 0.0001) {
      setWithdrawError(
        `Valor superior ao saldo disponível em ${withdrawCurrencyCode} (${formatPartnerCurrency(availableForSelectedWithdrawal, withdrawCurrencyCode)}).`,
      );
      return;
    }

    let targetMethod: "pix" | "mpesa" | "emola" = isBR ? "pix" : mzMethod;
    let targetDetails = "";
    let targetBeneficiary = "";

    if (isBR) {
      targetBeneficiary = pixBeneficiaryName.trim();
      if (!targetBeneficiary) {
        setWithdrawError("Informe o nome completo do titular beneficiário da chave Pix.");
        return;
      }
      const rawPix = pixKey.trim();
      if (!rawPix) {
        setWithdrawError("Informe a chave Pix para recebimento.");
        return;
      }
      targetDetails = `PIX (${pixKeyType.toUpperCase()}): ${rawPix} - ${targetBeneficiary}`;

      // Persist Pix configuration for future withdrawals
      savePartnerPayoutSettings(uid, "BR", {
        beneficiaryName: targetBeneficiary,
        pixKeyType,
        pixKey: rawPix,
      }).catch(console.warn);
      try {
        safeLocalStorage.setItem(
          `partner_pix_${uid}`,
          JSON.stringify({
            beneficiaryName: targetBeneficiary,
            keyType: pixKeyType,
            key: rawPix,
            updatedAt: new Date().toISOString(),
          }),
        );
      } catch (e) {}
      setIsEditingPix(false);
    } else {
      targetBeneficiary = mzBeneficiaryName.trim();
      if (!targetBeneficiary) {
        setWithdrawError("Informe o nome completo do beneficiário da conta.");
        return;
      }
      const rawPhone = mzPhone.replace(/\D/g, "").trim();
      if (rawPhone.length < 9) {
        setWithdrawError("Informe um número de telefone moçambicano válido (9 dígitos).");
        return;
      }
      const phoneDigits = rawPhone.slice(-9);
      if (mzMethod === "mpesa" && !phoneDigits.startsWith("84") && !phoneDigits.startsWith("85")) {
        setWithdrawError("Para M-Pesa (Vodacom), o número deve iniciar com 84 ou 85.");
        return;
      }
      if (mzMethod === "emola" && !phoneDigits.startsWith("86") && !phoneDigits.startsWith("87")) {
        setWithdrawError("Para e-Mola (Movitel), o número deve iniciar com 86 ou 87.");
        return;
      }
      targetDetails = `${mzMethod === "mpesa" ? "M-Pesa" : "e-Mola"} (+258 ${phoneDigits}) - ${targetBeneficiary}`;

      // Persist MZ configuration for future withdrawals
      savePartnerPayoutSettings(uid, "MZ", {
        beneficiaryName: targetBeneficiary,
        mzMethod,
        mzPhone: phoneDigits,
      }).catch(console.warn);
      try {
        safeLocalStorage.setItem(
          `partner_mz_${uid}`,
          JSON.stringify({
            beneficiaryName: targetBeneficiary,
            method: mzMethod,
            phone: phoneDigits,
            updatedAt: new Date().toISOString(),
          }),
        );
      } catch (e) {}
      setIsEditingMZ(false);
    }

    setWithdrawSubmitting(true);

    // Forced safety timeout to prevent infinite spinner
    const safetyTimeout = setTimeout(() => {
      setWithdrawSubmitting(false);
    }, 5000);

    try {
      const res = await requestPartnerWithdrawal({
        partnerUid: uid,
        partnerCode: summary.partnerCode,
        partnerName: user.fullName || user.shopName || "Parceiro",
        partnerPhone: user.phone || "",
        partnerCountry: isBR ? "BR" : "MZ",
        amount: val,
        currency: isBR ? "R$" : "MT",
        paymentMethod: targetMethod,
        paymentDetails: targetDetails,
        beneficiaryName: targetBeneficiary,
        pixKeyType: isBR ? pixKeyType : undefined,
        pixKey: isBR ? pixKey.trim() : undefined,
        knownAvailableBalance: availableForSelectedWithdrawal,
      });

      if (res.success) {
        setWithdrawSuccess(res.message);
        setWithdrawAmount("");

        // Optimistically update local withdrawals list for sub-second UI response
        if (res.withdrawal) {
          const createdItem = res.withdrawal;
          setWithdrawals((prev) => [createdItem, ...prev.filter((w) => w.id !== createdItem.id)]);
        }

        // Optimistically adjust summary balances
        setSummary((prev) => {
          if (!prev) return prev;
          const newDispMZN = isBR
            ? prev.saldoDisponivelMZN
            : Math.max(0, Math.round((prev.saldoDisponivelMZN - val) * 100) / 100);
          const newDispBRL = isBR
            ? Math.max(0, Math.round((prev.saldoDisponivelBRL - val) * 100) / 100)
            : prev.saldoDisponivelBRL;
          const newPendMZN = isBR
            ? prev.saquesPendentesMZN
            : Math.round((prev.saquesPendentesMZN + val) * 100) / 100;
          const newPendBRL = isBR
            ? Math.round((prev.saquesPendentesBRL + val) * 100) / 100
            : prev.saquesPendentesBRL;

          return {
            ...prev,
            saldoDisponivelMZN: newDispMZN,
            saldoDisponivelBRL: newDispBRL,
            saquesPendentesMZN: newPendMZN,
            saquesPendentesBRL: newPendBRL,
            saldoDisponivel: isBR ? newDispBRL : newDispMZN,
            saquesPendentes: isBR ? newPendBRL : newPendMZN,
          };
        });

        // Background sync to confirm Cloud Firestore state without blocking UI
        setTimeout(() => {
          loadData(true).catch(() => {});
        }, 1500);
      } else {
        setWithdrawError(res.message);
      }
    } catch (err: any) {
      setWithdrawError(err?.message || "Falha ao solicitar levantamento.");
    } finally {
      clearTimeout(safetyTimeout);
      setWithdrawSubmitting(false);
    }
  };

  // Filter referrals by search
  const filteredReferrals = referrals.filter(
    (r) =>
      (r.referredName || "").toLowerCase().includes(searchTerm.toLowerCase()) ||
      (r.referredShopName || "").toLowerCase().includes(searchTerm.toLowerCase()) ||
      (r.referredPhone || "").includes(searchTerm),
  );

  if (loading) {
    return (
      <div className="p-6 md:p-8 flex flex-col items-center justify-center min-h-[400px]">
        <div className="w-12 h-12 border-4 border-orange-100 border-t-[#F97316] rounded-full animate-spin mb-4"></div>
        <p className="text-xs font-bold text-neutral-500 animate-pulse">
          A carregar o Programa de Parceiros...
        </p>
      </div>
    );
  }

  if (!isPartnerActive) {
    return (
      <div className="p-4 md:p-8 max-w-4xl mx-auto space-y-8 animate-fade-in pb-24 md:pb-8">
        {/* Header Presentation Banner */}
        <div className="bg-gradient-to-r from-neutral-900 via-neutral-800 to-orange-950 rounded-3xl p-6 md:p-10 text-white shadow-xl relative overflow-hidden border border-neutral-800">
          <div className="absolute top-0 right-0 -mt-10 -mr-10 w-72 h-72 rounded-full bg-[#F97316]/10 blur-3xl pointer-events-none"></div>

          <div className="relative z-10 space-y-4 text-center md:text-left">
            <div className="inline-flex items-center space-x-2 px-3 py-1 rounded-full bg-orange-500/20 border border-orange-500/30 text-orange-300 text-xs font-black uppercase tracking-wider">
              <Sparkles className="w-3.5 h-3.5 text-[#F97316]" />
              <span>Torne-se Parceiro Minha Banca</span>
            </div>
            <h1 className="text-2xl md:text-4xl font-black tracking-tight leading-tight">
              Indique Comerciantes e Ganhe{" "}
              <span className="text-[#F97316]">Comissões Recorrentes</span>
            </h1>
            <p className="text-xs md:text-base text-neutral-300 leading-relaxed max-w-2xl">
              Transforme a sua rede de contactos e comerciantes numa fonte contínua de rendimentos.
              Recomende o Minha Banca e acompanhe todas as comissões no seu painel exclusivo.
            </p>
          </div>
        </div>

        {/* Benefits Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="bg-white p-6 rounded-2xl border border-neutral-100 shadow-sm space-y-3 hover:border-emerald-200 transition-all">
            <div className="w-12 h-12 bg-emerald-50 text-emerald-600 rounded-xl flex items-center justify-center font-black text-lg border border-emerald-100">
              50%
            </div>
            <h3 className="font-black text-neutral-800 text-sm">Comissão na 1ª Assinatura</h3>
            <p className="text-xs text-neutral-500 leading-relaxed">
              Receba <strong>50% do valor pago</strong> na primeira assinatura elegível de cada
              pessoa indicada com o seu código ou link.
            </p>
          </div>

          <div className="bg-white p-6 rounded-2xl border border-neutral-100 shadow-sm space-y-3 hover:border-purple-200 transition-all">
            <div className="w-12 h-12 bg-purple-50 text-purple-600 rounded-xl flex items-center justify-center font-black text-lg border border-purple-100">
              20%
            </div>
            <h3 className="font-black text-neutral-800 text-sm">Rendimento em Renovações</h3>
            <p className="text-xs text-neutral-500 leading-relaxed">
              Continue a ganhar <strong>20% de comissão recorrente</strong> em todas as renovações
              futuras feitas pelos seus convidados.
            </p>
          </div>

          <div className="bg-white p-6 rounded-2xl border border-neutral-100 shadow-sm space-y-3 hover:border-blue-200 transition-all">
            <div className="w-12 h-12 bg-blue-50 text-blue-600 rounded-xl flex items-center justify-center font-black text-base border border-blue-100">
              <Share2 className="w-5 h-5" />
            </div>
            <h3 className="font-black text-neutral-800 text-sm">Link e Código Exclusivos</h3>
            <p className="text-xs text-neutral-500 leading-relaxed">
              Ao ativar, receberá instantaneamente o seu código de convite e link personalizado para
              partilhar onde desejar.
            </p>
          </div>

          <div className="bg-white p-6 rounded-2xl border border-neutral-100 shadow-sm space-y-3 hover:border-amber-200 transition-all">
            <div className="w-12 h-12 bg-amber-50 text-amber-600 rounded-xl flex items-center justify-center font-black text-base border border-amber-100">
              <Wallet className="w-5 h-5" />
            </div>
            <h3 className="font-black text-neutral-800 text-sm">Saques para M-Pesa / Pix</h3>
            <p className="text-xs text-neutral-500 leading-relaxed">
              Solicite o levantamento dos seus saldos disponíveis diretamente para M-Pesa, e-Mola ou
              Pix com total segurança.
            </p>
          </div>
        </div>

        {/* CTA Confirmation Card */}
        <div className="bg-gradient-to-br from-orange-50 via-white to-amber-50 p-6 md:p-8 rounded-3xl border border-orange-200/80 shadow-md text-center space-y-4">
          <div className="w-14 h-14 bg-[#F97316]/10 text-[#F97316] rounded-2xl flex items-center justify-center mx-auto">
            <Award className="w-7 h-7" />
          </div>
          <div className="space-y-1">
            <h2 className="text-lg md:text-xl font-black text-neutral-900">
              Pronto para ativar a sua conta de parceiro?
            </h2>
            <p className="text-xs md:text-sm text-neutral-600 max-w-md mx-auto leading-relaxed">
              Ao confirmar, a sua conta terá acesso completo ao painel do parceiro, relatórios de
              indicações e gestão de saques.
            </p>
          </div>

          <div className="pt-2">
            <button
              onClick={handleActivatePartner}
              disabled={activating}
              className="w-full sm:w-auto px-8 py-4 bg-[#F97316] hover:bg-orange-600 text-white font-black text-sm rounded-2xl shadow-lg hover:shadow-orange-500/20 transition-all cursor-pointer active:scale-95 disabled:opacity-50 inline-flex items-center justify-center space-x-2"
            >
              {activating ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" />
                  <span>A ativar perfil de parceiro...</span>
                </>
              ) : (
                <>
                  <Award className="w-5 h-5" />
                  <span>Tornar-me parceiro</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="p-4 md:p-8 max-w-7xl mx-auto space-y-6 animate-fade-in pb-24 md:pb-8">
      {/* 1. TOP HEADER BANNER */}
      <div className="bg-gradient-to-r from-neutral-900 via-neutral-800 to-orange-950 rounded-2xl p-6 md:p-8 text-white shadow-xl relative overflow-hidden">
        {/* Ambient Decorative Graphic */}
        <div className="absolute top-0 right-0 -mt-8 -mr-8 w-64 h-64 rounded-full bg-[#F97316]/10 blur-3xl pointer-events-none"></div>

        <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-2 max-w-2xl">
            <div className="inline-flex items-center space-x-2 px-3 py-1 rounded-full bg-orange-500/20 border border-orange-500/30 text-orange-300 text-xs font-black uppercase tracking-wider">
              <Sparkles className="w-3.5 h-3.5" />
              <span>Programa de Parceiros</span>
            </div>
            <h1 className="text-2xl md:text-3xl font-black tracking-tight leading-tight">
              Indique Comerciantes e Ganhe{" "}
              <span className="text-[#F97316]">Comissões Recorrentes</span>
            </h1>
            <p className="text-xs md:text-sm text-neutral-300 leading-relaxed">
              Ganhe <strong className="text-white">50% de comissão</strong> na 1ª assinatura paga de{" "}
              <strong className="text-white">cada pessoa convidada</strong> e{" "}
              <strong className="text-white">20% recorrente em todas as renovações</strong> da mesma
              pessoa.
            </p>
          </div>

          <button
            onClick={() => loadData(true)}
            disabled={refreshing}
            className="self-start md:self-auto flex items-center space-x-2 px-4 py-2.5 bg-white/10 hover:bg-white/20 border border-white/20 rounded-xl text-xs font-bold text-white transition-all cursor-pointer active:scale-95 disabled:opacity-50"
          >
            <RefreshCw className={`w-4 h-4 ${refreshing ? "animate-spin text-[#F97316]" : ""}`} />
            <span>{refreshing ? "A atualizar..." : "Atualizar Dados"}</span>
          </button>
        </div>
      </div>

      {/* REGRA OFICIAL DE COMISSÕES (50% NA 1ª ASSINATURA DE CADA CONVIDADO + 20% EM RENOVAÇÕES) */}
      <div className="p-4 bg-gradient-to-r from-emerald-50 via-teal-50/60 to-emerald-50 border border-emerald-200 rounded-2xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs shadow-xs">
        <div className="flex items-center space-x-3">
          <div className="p-2.5 bg-emerald-600 text-white rounded-xl shrink-0 shadow-xs">
            <Sparkles className="w-5 h-5" />
          </div>
          <div>
            <div className="font-black text-emerald-950 text-sm flex items-center gap-2">
              <span>50% na 1ª Assinatura de Cada Convidado + 20% em Renovações</span>
            </div>
            <p className="text-emerald-800 text-[11px] leading-relaxed">
              Cada pessoa que você convidar gera{" "}
              <strong>50% de comissão na sua 1ª assinatura paga</strong> (sem limite de convidados).
              Quando esse mesmo convidado renovar, você continua recebendo{" "}
              <strong>20% de comissão recorrente</strong>.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 self-start sm:self-center shrink-0">
          <span className="px-2.5 py-1 bg-emerald-200 text-emerald-900 rounded-full font-black text-[10px] uppercase tracking-wider whitespace-nowrap">
            1ª Assinatura: 50%
          </span>
          <span className="px-2.5 py-1 bg-purple-100 text-purple-900 rounded-full font-black text-[10px] uppercase tracking-wider whitespace-nowrap">
            Renovação: 20%
          </span>
        </div>
      </div>

      {/* LILAS PREVIEW BANNER IN PARTNER PROGRAM */}
      <div className="bg-gradient-to-r from-purple-900 via-indigo-900 to-purple-950 text-white rounded-2xl p-4 md:p-5 border border-purple-700/50 shadow-md flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div className="flex items-center space-x-3.5">
          <div className="p-2.5 bg-purple-500/20 border border-purple-400/30 text-purple-300 rounded-xl shrink-0">
            <Sparkles className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center space-x-2">
              <h3 className="text-sm font-black text-white">Sistema Lilas (Ducma)</h3>
            </div>
            <p className="text-xs text-purple-200 mt-0.5">
              Lilas: Sistema de utilização e gestão da Ducma no seu painel de parceiro.
            </p>
          </div>
        </div>
        <button
          onClick={() => setIsLilasModalOpen(true)}
          className="px-4 py-2 bg-purple-600 hover:bg-purple-500 text-white text-xs font-bold rounded-xl transition-all shadow-xs cursor-pointer active:scale-95 shrink-0"
        >
          Saiba Mais
        </button>
      </div>

      {/* 2. METRICS CARDS GRID (Saldos Separados por Moeda: MZN e BRL) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        {/* Card 1: Saldo Disponível (MZN & BRL) */}
        <div className="bg-white p-4 rounded-xl border border-neutral-100 shadow-sm flex flex-col justify-between hover:border-emerald-200 transition-all space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold text-neutral-400 uppercase tracking-wider">
              Saldo Disponível
            </span>
            <div className="p-1.5 bg-emerald-50 text-emerald-600 rounded-lg">
              <Wallet className="w-4 h-4" />
            </div>
          </div>
          <div className="space-y-1">
            <div className="flex items-center justify-between text-sm font-black text-emerald-950 font-mono">
              <span>🇲🇿 {formatPartnerCurrency(summary?.saldoDisponivelMZN || 0, "MZN")}</span>
            </div>
            <div className="flex items-center justify-between text-sm font-black text-blue-950 font-mono">
              <span>🇧🇷 {formatPartnerCurrency(summary?.saldoDisponivelBRL || 0, "BRL")}</span>
            </div>
          </div>
          <div className="flex items-center justify-between pt-2 border-t border-neutral-100/60 mt-1">
            <button
              type="button"
              onClick={() => {
                setActiveSubTab("convert");
                setTimeout(() => {
                  const el = document.getElementById("partner-subtabs-section");
                  if (el) {
                    el.scrollIntoView({ behavior: "smooth", block: "start" });
                    el.classList.add("ring-2", "ring-purple-500", "ring-offset-2");
                    setTimeout(
                      () => el.classList.remove("ring-2", "ring-purple-500", "ring-offset-2"),
                      2000,
                    );
                  }
                }, 150);
              }}
              className="text-[11px] font-black text-purple-600 hover:text-purple-700 hover:underline inline-flex items-center space-x-1.5 cursor-pointer p-1.5 active:scale-95 bg-purple-50 rounded-lg transition-all z-10"
            >
              <ArrowLeftRight className="w-3.5 h-3.5 text-purple-600" />
              <span>Converter</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveSubTab("withdraw");
                setTimeout(() => {
                  const el = document.getElementById("partner-subtabs-section");
                  if (el) {
                    el.scrollIntoView({ behavior: "smooth", block: "start" });
                    el.classList.add("ring-2", "ring-emerald-500", "ring-offset-2");
                    setTimeout(
                      () => el.classList.remove("ring-2", "ring-emerald-500", "ring-offset-2"),
                      2000,
                    );
                  }
                }, 150);
              }}
              className="text-xs font-black text-white inline-flex items-center space-x-1.5 cursor-pointer px-3 py-2 active:scale-95 bg-emerald-600 hover:bg-emerald-700 rounded-lg shadow-md transition-all z-10 animate-pulse"
            >
              <span>Solicitar Saque</span>
              <ArrowUpRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Card 2: Saques em Processamento (Bloqueado para novo uso até aprovação do administrador) */}
        <div
          onClick={() => {
            setActiveSubTab("withdraw");
            setTimeout(() => {
              const el = document.getElementById("partner-subtabs-section");
              if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
            }, 100);
          }}
          className="bg-white p-4 rounded-xl border border-neutral-100 shadow-sm flex flex-col justify-between hover:border-amber-300 transition-all space-y-2 cursor-pointer group"
          title="Clique para ver o histórico e detalhes dos saques pendentes"
        >
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold text-neutral-400 uppercase tracking-wider group-hover:text-amber-600 transition-colors">
              Saques em Processamento
            </span>
            <div className="p-1.5 bg-amber-50 text-amber-600 rounded-lg group-hover:bg-amber-100 transition-colors">
              <Clock className="w-4 h-4" />
            </div>
          </div>
          <div className="space-y-1">
            <div className="flex items-center justify-between text-sm font-black text-amber-950 font-mono">
              <span>🇲🇿 {formatPartnerCurrency(summary?.saquesPendentesMZN || 0, "MZN")}</span>
            </div>
            <div className="flex items-center justify-between text-sm font-black text-amber-950 font-mono">
              <span>🇧🇷 {formatPartnerCurrency(summary?.saquesPendentesBRL || 0, "BRL")}</span>
            </div>
          </div>
          <div className="flex items-center justify-between pt-1 border-t border-neutral-100 text-[9px] font-medium text-amber-700">
            <span>Aguardando transferência</span>
            <ArrowUpRight className="w-3 h-3 text-amber-500" />
          </div>
        </div>

        {/* Card 3: Saldo Pendente de Comissões (24h) */}
        <div className="bg-white p-4 rounded-xl border border-neutral-100 shadow-sm flex flex-col justify-between hover:border-amber-200 transition-all space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold text-neutral-400 uppercase tracking-wider">
              Comissões (24h)
            </span>
            <div className="p-1.5 bg-amber-50 text-amber-600 rounded-lg">
              <Clock className="w-4 h-4" />
            </div>
          </div>
          <div className="space-y-1">
            <div className="flex items-center justify-between text-xs font-bold text-amber-900 font-mono">
              <span>🇲🇿 {formatPartnerCurrency(summary?.saldoPendenteMZN || 0, "MZN")}</span>
            </div>
            <div className="flex items-center justify-between text-xs font-bold text-amber-900 font-mono">
              <span>🇧🇷 {formatPartnerCurrency(summary?.saldoPendenteBRL || 0, "BRL")}</span>
            </div>
          </div>
          <span className="text-[9px] font-medium text-neutral-400 block pt-1 border-t border-neutral-100">
            Libera em 24h sem alterar moeda
          </span>
        </div>

        {/* Card 4: Total Ganho por Moeda */}
        <div className="bg-white p-4 rounded-xl border border-neutral-100 shadow-sm flex flex-col justify-between hover:border-blue-200 transition-all space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold text-neutral-400 uppercase tracking-wider">
              Total Ganho
            </span>
            <div className="p-1.5 bg-blue-50 text-blue-600 rounded-lg">
              <DollarSign className="w-4 h-4" />
            </div>
          </div>
          <div className="space-y-1">
            <div className="text-xs font-bold text-neutral-800 font-mono">
              🇲🇿 {formatPartnerCurrency(summary?.totalGanhoMZN || 0, "MZN")}
            </div>
            <div className="text-xs font-bold text-neutral-800 font-mono">
              🇧🇷 {formatPartnerCurrency(summary?.totalGanhoBRL || 0, "BRL")}
            </div>
          </div>
          <span className="text-[9px] font-medium text-neutral-400 block pt-1 border-t border-neutral-100">
            Total histórico de comissões
          </span>
        </div>

        {/* Card 5: Renovações Recorrentes */}
        <div className="bg-white p-4 rounded-xl border border-neutral-100 shadow-sm flex flex-col justify-between hover:border-purple-200 transition-all space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold text-neutral-400 uppercase tracking-wider">
              Renovações
            </span>
            <div className="p-1.5 bg-purple-50 text-purple-600 rounded-lg">
              <Repeat className="w-4 h-4" />
            </div>
          </div>
          <div>
            <div className="text-xl font-black text-neutral-800 tracking-tight">
              {summary?.renovacoes || 0}
            </div>
            <div className="text-[10px] font-medium text-neutral-500 mt-0.5 space-y-0.5 font-mono">
              <span>🇲🇿 +{formatPartnerCurrency(summary?.comissoesRenovacaoMZN || 0, "MZN")}</span>
              <span className="block">
                🇧🇷 +{formatPartnerCurrency(summary?.comissoesRenovacaoBRL || 0, "BRL")}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* 2.5 INTEGRACAO COM SISTEMA DE LILAS (SEPARADO DAS COMISSOES FINANCEIRAS) */}
      <LilasBalanceCard user={user} variant="partner" />

      {/* 3. PARTNER CODE & REFERRAL LINK SHARING BOX */}
      <div className="bg-white p-6 rounded-2xl border border-neutral-100 shadow-sm space-y-4">
        <h3 className="text-sm font-black text-neutral-800 uppercase tracking-wider flex items-center space-x-2">
          <Share2 className="w-4 h-4 text-[#F97316]" />
          <span>Seu Código e Link Único de Indicação</span>
        </h3>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Código de Parceiro Display */}
          <div className="p-4 bg-orange-50/50 border border-orange-200 rounded-xl flex items-center justify-between">
            <div>
              <span className="text-[10px] font-black uppercase tracking-wider text-neutral-400 block mb-0.5">
                Seu Código de Parceiro
              </span>
              <div className="text-xl font-black text-[#F97316] tracking-wider select-all font-mono">
                {summary?.partnerCode}
              </div>
            </div>

            <button
              onClick={handleCopyCode}
              className="px-3.5 py-2 bg-white hover:bg-orange-100 border border-orange-200 rounded-xl text-xs font-bold text-[#F97316] transition-all flex items-center space-x-1.5 cursor-pointer shadow-xs active:scale-95"
            >
              {copiedCode ? (
                <Check className="w-4 h-4 text-emerald-600" />
              ) : (
                <Copy className="w-4 h-4" />
              )}
              <span>{copiedCode ? "Copiado!" : "Copiar Código"}</span>
            </button>
          </div>

          {/* Link de Indicação Display */}
          <div className="p-4 bg-neutral-50 border border-neutral-200 rounded-xl flex items-center justify-between">
            <div className="min-w-0 pr-2">
              <span className="text-[10px] font-black uppercase tracking-wider text-neutral-400 block mb-0.5">
                Seu Link de Divulgação
              </span>
              <div className="text-xs font-bold text-neutral-700 truncate select-all">
                {summary?.partnerLink}
              </div>
            </div>

            <div className="flex items-center space-x-2 shrink-0">
              <button
                onClick={handleCopyLink}
                className="p-2 bg-white hover:bg-neutral-100 border border-neutral-200 rounded-xl text-neutral-700 transition-all cursor-pointer active:scale-95"
                title="Copiar Link"
              >
                {copiedLink ? (
                  <Check className="w-4 h-4 text-emerald-600" />
                ) : (
                  <Copy className="w-4 h-4" />
                )}
              </button>

              <button
                onClick={handleShareLink}
                className="px-3.5 py-2 bg-[#F97316] hover:bg-[#F97316]/90 text-white rounded-xl text-xs font-bold transition-all flex items-center space-x-1.5 cursor-pointer shadow-xs active:scale-95"
              >
                <Share2 className="w-4 h-4" />
                <span>Partilhar</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* 4. PARTNER LEVEL PROGRESS BAR */}
      <div className="bg-white p-6 rounded-2xl border border-neutral-100 shadow-sm space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center space-x-2">
            <Award className="w-5 h-5 text-amber-500" />
            <span className="text-xs font-black uppercase tracking-wider text-neutral-800">
              Nível do Parceiro:{" "}
              <span className="text-[#F97316] font-extrabold">{summary?.nivel}</span>
            </span>
          </div>

          <span className="text-xs font-bold text-neutral-500">
            {summary?.proximoNivel === "Máximo"
              ? "Nível Máximo Atingido! 🎉"
              : `${summary?.clientesAtivados || 0} de ${(summary?.clientesAtivados || 0) + (summary?.faltamParaProximoNivel || 0)} clientes para nível ${summary?.proximoNivel}`}
          </span>
        </div>

        {/* Progress Bar Track */}
        <div className="w-full bg-neutral-100 h-3 rounded-full overflow-hidden p-0.5">
          <div
            className="bg-gradient-to-r from-orange-400 to-[#F97316] h-full rounded-full transition-all duration-500"
            style={{ width: `${summary?.progressoPercentual || 0}%` }}
          ></div>
        </div>

        <div className="flex flex-wrap items-center justify-between text-[11px] text-neutral-400 pt-1">
          <span>Bronze (1-9)</span>
          <span>Prata (10-24)</span>
          <span>Ouro (25-49)</span>
          <span>Elite (50+)</span>
        </div>
      </div>

      {/* 5. SUB TABS NAVIGATION */}
      <div
        id="partner-subtabs-section"
        className="flex flex-wrap gap-2 bg-orange-50/60 p-2 rounded-2xl border border-orange-200/80 shadow-2xs"
      >
        <button
          onClick={() => setActiveSubTab("overview")}
          className={`px-4 py-2.5 rounded-xl text-xs font-black transition-all cursor-pointer active:scale-95 ${
            activeSubTab === "overview"
              ? "bg-[#F97316] text-white border border-[#F97316] shadow-sm"
              : "bg-white text-neutral-700 border border-orange-200/90 hover:bg-orange-100/70 hover:text-[#F97316]"
          }`}
        >
          Visão Geral & Como Funciona
        </button>

        <button
          onClick={() => setActiveSubTab("referrals")}
          className={`px-4 py-2.5 rounded-xl text-xs font-black transition-all cursor-pointer flex items-center space-x-1.5 active:scale-95 ${
            activeSubTab === "referrals"
              ? "bg-[#F97316] text-white border border-[#F97316] shadow-sm"
              : "bg-white text-neutral-700 border border-orange-200/90 hover:bg-orange-100/70 hover:text-[#F97316]"
          }`}
        >
          <span>Minhas Indicações</span>
          <span
            className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
              activeSubTab === "referrals"
                ? "bg-white/25 text-white"
                : "bg-orange-100 text-[#F97316]"
            }`}
          >
            {referrals.length}
          </span>
        </button>

        <button
          onClick={() => setActiveSubTab("rewards")}
          className={`px-4 py-2.5 rounded-xl text-xs font-black transition-all cursor-pointer flex items-center space-x-1.5 active:scale-95 ${
            activeSubTab === "rewards"
              ? "bg-[#F97316] text-white border border-[#F97316] shadow-sm"
              : "bg-white text-neutral-700 border border-orange-200/90 hover:bg-orange-100/70 hover:text-[#F97316]"
          }`}
        >
          <span>Histórico de Recompensas</span>
          <span
            className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
              activeSubTab === "rewards" ? "bg-white/25 text-white" : "bg-orange-100 text-[#F97316]"
            }`}
          >
            {rewards.length}
          </span>
        </button>

        <button
          onClick={() => setActiveSubTab("convert")}
          className={`px-4 py-2.5 rounded-xl text-xs font-black transition-all cursor-pointer flex items-center space-x-1.5 active:scale-95 ${
            activeSubTab === "convert"
              ? "bg-purple-600 text-white border border-purple-600 shadow-sm"
              : "bg-purple-50/90 text-purple-900 border border-purple-200 hover:bg-purple-100"
          }`}
        >
          <ArrowLeftRight className="w-3.5 h-3.5 text-purple-600" />
          <span>Conversão Interna (1 BRL = 10 MZN)</span>
          {conversions.length > 0 && (
            <span
              className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                activeSubTab === "convert"
                  ? "bg-white/25 text-white"
                  : "bg-purple-200 text-purple-900"
              }`}
            >
              {conversions.length}
            </span>
          )}
        </button>

        <button
          onClick={() => setActiveSubTab("withdraw")}
          className={`px-4 py-2.5 rounded-xl text-xs font-black transition-all cursor-pointer flex items-center space-x-1.5 active:scale-95 ${
            activeSubTab === "withdraw"
              ? "bg-emerald-600 text-white border-2 border-[#F97316] shadow-sm"
              : "bg-emerald-500 text-white border-2 border-emerald-700 shadow-md hover:bg-emerald-600 ring-2 ring-emerald-300"
          }`}
        >
          <Wallet className="w-4 h-4" />
          <span>💸 Levantamentos / Saques</span>
          {summary &&
            ((summary.saldoDisponivelMZN || 0) > 0 || (summary.saldoDisponivelBRL || 0) > 0) && (
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                  activeSubTab === "withdraw"
                    ? "bg-white/25 text-white"
                    : "bg-emerald-200 text-emerald-900"
                }`}
              >
                Disponível
              </span>
            )}
        </button>
      </div>

      {/* TAB CONTENT 1: OVERVIEW & COMO FUNCIONA */}
      {activeSubTab === "overview" && (
        <div className="space-y-6">
          <div className="bg-white p-6 rounded-2xl border border-neutral-100 shadow-sm space-y-6">
            <h3 className="text-base font-black text-neutral-800 tracking-tight">
              Como Funciona o Programa de Parceiros
            </h3>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {/* Step 1 */}
              <div className="p-5 bg-orange-50/40 border border-orange-100 rounded-2xl space-y-3">
                <div className="w-10 h-10 rounded-xl bg-[#F97316] text-white flex items-center justify-center font-black text-lg shadow-sm">
                  1
                </div>
                <h4 className="text-sm font-bold text-neutral-800">
                  Partilhe o seu Link ou Código
                </h4>
                <p className="text-xs text-neutral-500 leading-relaxed">
                  Envie o seu código ou link de indicação para comerciantes, amigos ou clientes da
                  sua rede.
                </p>
              </div>

              {/* Step 2 */}
              <div className="p-5 bg-orange-50/40 border border-orange-100 rounded-2xl space-y-3">
                <div className="w-10 h-10 rounded-xl bg-[#F97316] text-white flex items-center justify-center font-black text-lg shadow-sm">
                  2
                </div>
                <h4 className="text-sm font-bold text-neutral-800">O Convidado Cria a Conta</h4>
                <p className="text-xs text-neutral-500 leading-relaxed">
                  Ao abrir a conta com o seu link ou código, a pessoa é associada ao seu perfil e
                  surge imediatamente na sua lista de convidados.
                </p>
              </div>

              {/* Step 3 */}
              <div className="p-5 bg-orange-50/40 border border-orange-100 rounded-2xl space-y-3">
                <div className="w-10 h-10 rounded-xl bg-[#F97316] text-white flex items-center justify-center font-black text-lg shadow-sm">
                  3
                </div>
                <h4 className="text-sm font-bold text-neutral-800">Receba Comissões Recorrentes</h4>
                <p className="text-xs text-neutral-500 leading-relaxed">
                  Ganhe <strong>50% de comissão</strong> na 1ª assinatura paga de cada convidado e{" "}
                  <strong>20% recorrente</strong> em todas as renovações da mesma pessoa.
                </p>
              </div>
            </div>

            {/* Price reference info box */}
            <div className="bg-neutral-50 border border-neutral-200 p-4 rounded-xl text-xs space-y-2">
              <span className="font-bold text-neutral-800 block">
                Exemplo de Ganhos por Assinatura (
                {user.country === "BR" ? "Brasil 🇧🇷" : "Moçambique 🇲🇿"}):
              </span>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-[11px] text-neutral-600">
                {user.country === "BR" ? (
                  <>
                    <div className="p-2.5 bg-white rounded-lg border border-neutral-200">
                      <span className="font-bold text-neutral-800 block">3 Meses (R$ 49,90)</span>
                      <span className="text-emerald-700 font-bold block mt-1">
                        1ª Assinatura (50%): R$ 24,95
                      </span>
                      <span className="text-purple-700 font-medium block">
                        Renovações (20%): R$ 9,98
                      </span>
                    </div>

                    <div className="p-2.5 bg-white rounded-lg border border-neutral-200">
                      <span className="font-bold text-neutral-800 block">6 Meses (R$ 89,90)</span>
                      <span className="text-emerald-700 font-bold block mt-1">
                        1ª Assinatura (50%): R$ 44,95
                      </span>
                      <span className="text-purple-700 font-medium block">
                        Renovações (20%): R$ 17,98
                      </span>
                    </div>

                    <div className="p-2.5 bg-white rounded-lg border border-neutral-200">
                      <span className="font-bold text-neutral-800 block">1 Ano (R$ 159,90)</span>
                      <span className="text-emerald-700 font-bold block mt-1">
                        1ª Assinatura (50%): R$ 79,95
                      </span>
                      <span className="text-purple-700 font-medium block">
                        Renovações (20%): R$ 31,98
                      </span>
                    </div>

                    <div className="p-2.5 bg-white rounded-lg border border-neutral-200">
                      <span className="font-bold text-neutral-800 block">2 Anos (R$ 279,90)</span>
                      <span className="text-emerald-700 font-bold block mt-1">
                        1ª Assinatura (50%): R$ 139,95
                      </span>
                      <span className="text-purple-700 font-medium block">
                        Renovações (20%): R$ 55,98
                      </span>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="p-2.5 bg-white rounded-lg border border-neutral-200">
                      <span className="font-bold text-neutral-800 block">
                        Plano Trimestral (270 MT)
                      </span>
                      <span className="text-emerald-700 font-bold block mt-1">
                        1ª Assinatura (50%): 135 MT
                      </span>
                      <span className="text-purple-700 font-medium block">
                        Renovação (20%): 54 MT
                      </span>
                    </div>

                    <div className="p-2.5 bg-white rounded-lg border border-neutral-200">
                      <span className="font-bold text-neutral-800 block">
                        Plano Semestral (500 MT)
                      </span>
                      <span className="text-emerald-700 font-bold block mt-1">
                        1ª Assinatura (50%): 250 MT
                      </span>
                      <span className="text-purple-700 font-medium block">
                        Renovação (20%): 100 MT
                      </span>
                    </div>

                    <div className="p-2.5 bg-white rounded-lg border border-neutral-200">
                      <span className="font-bold text-neutral-800 block">Plano Anual (900 MT)</span>
                      <span className="text-emerald-700 font-bold block mt-1">
                        1ª Assinatura (50%): 450 MT
                      </span>
                      <span className="text-purple-700 font-medium block">
                        Renovação (20%): 180 MT
                      </span>
                    </div>

                    <div className="p-2.5 bg-white rounded-lg border border-neutral-200">
                      <span className="font-bold text-neutral-800 block">
                        Plano Bienal (1.500 MT)
                      </span>
                      <span className="text-emerald-700 font-bold block mt-1">
                        1ª Assinatura (50%): 750 MT
                      </span>
                      <span className="text-purple-700 font-medium block">
                        Renovação (20%): 300 MT
                      </span>
                    </div>
                  </>
                )}
              </div>
            </div>

            {/* REGRA OFICIAL PARA CONTAR A PRIMEIRA INDICAÇÃO */}
            <div className="p-5 bg-amber-50/50 border-2 border-amber-200/90 rounded-2xl space-y-4">
              <div className="flex items-center space-x-2 text-amber-900 font-black text-sm uppercase tracking-wide">
                <Sparkles className="w-4 h-4 text-amber-600 shrink-0" />
                <span>Regra Oficial de Convidados e Comissões</span>
              </div>

              <div className="bg-white p-4 rounded-xl border border-amber-200/80 shadow-xs space-y-2">
                <div className="text-xs font-black text-neutral-800 flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>Critério de Convidados e Ativação de Comissões:</span>
                </div>
                <p className="text-xs text-neutral-700 leading-relaxed">
                  Todas as pessoas que criam conta com o seu link ou código aparecem{" "}
                  <strong>imediatamente na sua lista de convidados</strong>. A comissão financeira
                  de <strong>50%</strong> é gerada na{" "}
                  <strong>primeira assinatura paga de cada convidado individualmente</strong> assim
                  que o pagamento é aprovado, e <strong>20%</strong> em todas as suas renovações
                  futuras.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                {/* STATUS DO CONVIDADO */}
                <div className="p-3.5 bg-neutral-50 border border-neutral-200 rounded-xl space-y-2">
                  <span className="font-bold text-neutral-900 flex items-center gap-1.5 text-[11px] uppercase tracking-wider">
                    <Users className="w-3.5 h-3.5 text-[#F97316] shrink-0" />
                    Fluxo de Cada Convidado:
                  </span>
                  <ul className="text-neutral-600 text-[11px] space-y-1.5 pl-1">
                    <li className="flex items-start gap-1.5">
                      <span className="w-1.5 h-1.5 rounded-full bg-amber-500 shrink-0 mt-1.5" />
                      <span>
                        <strong>Conta criada:</strong> Aparece na lista como Convidado (aguardando
                        1ª assinatura).
                      </span>
                    </li>
                    <li className="flex items-start gap-1.5">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0 mt-1.5" />
                      <span>
                        <strong>1ª Assinatura Paga:</strong> Pagamento aprovado gera{" "}
                        <strong>50% de comissão</strong>.
                      </span>
                    </li>
                    <li className="flex items-start gap-1.5">
                      <span className="w-1.5 h-1.5 rounded-full bg-purple-500 shrink-0 mt-1.5" />
                      <span>
                        <strong>Renovações Periódicas:</strong> Todas as renovações dessa mesma
                        pessoa geram <strong>20% de comissão</strong>.
                      </span>
                    </li>
                  </ul>
                </div>

                {/* A REGRA DOS 50% E 20% */}
                <div className="p-3.5 bg-emerald-50/60 border border-emerald-200 rounded-xl space-y-2">
                  <span className="font-bold text-emerald-900 flex items-center gap-1.5 text-[11px] uppercase tracking-wider">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    Regra das Comissões:
                  </span>
                  <div className="space-y-2 text-[11px] text-neutral-700">
                    <div className="p-2 bg-white rounded-lg border border-emerald-100">
                      <strong className="text-emerald-700 block font-bold">
                        1ª Assinatura de Cada Convidado = 50%
                      </strong>
                      <span>
                        A 1ª assinatura paga de{" "}
                        <strong>cada pessoa convidada individualmente</strong> gera{" "}
                        <strong>50%</strong> de comissão (sem limite de convidados que geram 50%).
                      </span>
                    </div>
                    <div className="p-2 bg-white rounded-lg border border-emerald-100">
                      <strong className="text-purple-700 block font-bold">
                        Renovações da Mesma Pessoa = 20%
                      </strong>
                      <span>
                        Todas as renovações periódicas e assinaturas posteriores do mesmo convidado
                        continuam gerando <strong>20%</strong> de comissão recorrente.
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* EXEMPLO PRÁTICO PASSO A PASSO */}
              <div className="p-4 bg-white rounded-xl border border-neutral-200 space-y-2.5 text-xs">
                <div className="font-bold text-neutral-800 flex items-center justify-between">
                  <span>Exemplo Prático de Aplicação da Regra:</span>
                  <span className="text-[10px] font-mono text-neutral-400">
                    Código: {summary?.partnerCode || "PARCEIRO"}
                  </span>
                </div>
                <div className="space-y-2 text-[11px]">
                  <div className="flex items-start gap-2 p-2 bg-neutral-50 rounded-lg">
                    <span className="w-5 h-5 rounded-full bg-neutral-200 text-neutral-700 flex items-center justify-center font-bold text-[10px] shrink-0 mt-0.5">
                      1
                    </span>
                    <p className="text-neutral-700">
                      Convida <strong>João</strong> → João cria a conta →{" "}
                      <strong className="text-amber-700">Aparece na sua lista de convidados</strong>{" "}
                      com estado "Aguardando 1ª assinatura" (comissão: 0).
                    </p>
                  </div>
                  <div className="flex items-start gap-2 p-2 bg-emerald-50/80 rounded-lg border border-emerald-100">
                    <span className="w-5 h-5 rounded-full bg-emerald-600 text-white flex items-center justify-center font-bold text-[10px] shrink-0 mt-0.5">
                      2
                    </span>
                    <p className="text-neutral-800">
                      <strong>João</strong> realiza a sua 1ª assinatura (
                      {user.country === "BR" ? "R$ 49,90" : "270 MT"}) com pagamento aprovado →{" "}
                      <strong className="text-emerald-700">
                        1ª assinatura do João → 50% de comissão ={" "}
                        {user.country === "BR" ? "R$ 24,95" : "135 MT"}
                      </strong>
                      .
                    </p>
                  </div>
                  <div className="flex items-start gap-2 p-2 bg-emerald-50/80 rounded-lg border border-emerald-100">
                    <span className="w-5 h-5 rounded-full bg-emerald-600 text-white flex items-center justify-center font-bold text-[10px] shrink-0 mt-0.5">
                      3
                    </span>
                    <p className="text-neutral-800">
                      Convida <strong>Maria</strong> → Maria cria a conta e realiza a sua 1ª
                      assinatura ({user.country === "BR" ? "R$ 49,90" : "270 MT"}) com pagamento
                      aprovado →{" "}
                      <strong className="text-emerald-700">
                        1ª assinatura da Maria → 50% de comissão ={" "}
                        {user.country === "BR" ? "R$ 24,95" : "135 MT"}
                      </strong>
                      .
                    </p>
                  </div>
                  <div className="flex items-start gap-2 p-2 bg-purple-50/80 rounded-lg border border-purple-100">
                    <span className="w-5 h-5 rounded-full bg-purple-600 text-white flex items-center justify-center font-bold text-[10px] shrink-0 mt-0.5">
                      4
                    </span>
                    <p className="text-neutral-800">
                      Mais tarde, <strong>João</strong> renova a sua assinatura →{" "}
                      <strong className="text-purple-700">
                        Renovação do João → 20% de comissão ={" "}
                        {user.country === "BR" ? "R$ 3,98" : "20 MT"}
                      </strong>
                      .
                    </p>
                  </div>
                  <div className="flex items-start gap-2 p-2 bg-purple-50/80 rounded-lg border border-purple-100">
                    <span className="w-5 h-5 rounded-full bg-purple-600 text-white flex items-center justify-center font-bold text-[10px] shrink-0 mt-0.5">
                      5
                    </span>
                    <p className="text-neutral-800">
                      Mais tarde, <strong>Maria</strong> renova a sua assinatura →{" "}
                      <strong className="text-purple-700">
                        Renovação da Maria → 20% de comissão ={" "}
                        {user.country === "BR" ? "R$ 3,98" : "20 MT"}
                      </strong>
                      .
                    </p>
                  </div>
                </div>
                <div className="pt-2 border-t border-neutral-100 flex items-center justify-between text-[10px] text-neutral-500">
                  <span>
                    🔒 Cada pessoa convidada possui o seu próprio ciclo: 50% na sua 1ª assinatura e
                    20% em todas as renovações seguintes.
                  </span>
                </div>
              </div>
            </div>

            {/* Cross-border rule note */}
            <div className="p-4 bg-gradient-to-r from-blue-50 to-indigo-50 rounded-xl border border-blue-200 flex items-start gap-3">
              <Globe className="w-5 h-5 text-blue-600 mt-0.5 flex-shrink-0" />
              <div className="text-xs text-blue-950 space-y-1">
                <span className="font-black text-blue-900 block uppercase tracking-wider text-[11px]">
                  🌐 Convites Internacionais & Comissões em Moeda Original (Moçambique 🇲🇿 ↔ Brasil
                  🇧🇷)
                </span>
                <p className="leading-relaxed">
                  Você pode convidar pessoas de Moçambique e do Brasil com o mesmo código. A moeda
                  da sua comissão é determinada pelo{" "}
                  <strong>pagamento confirmado da pessoa convidada</strong>:
                </p>
                <ul className="list-disc pl-4 space-y-0.5 text-[11px] font-medium text-blue-900">
                  <li>
                    Pagamento em <strong>Reais (R$)</strong> → Comissão entra no seu{" "}
                    <strong>Saldo em BRL</strong>.
                  </li>
                  <li>
                    Pagamento em <strong>Meticais (MT)</strong> → Comissão entra no seu{" "}
                    <strong>Saldo em MZN</strong>.
                  </li>
                </ul>
                <p className="text-[10px] text-blue-800 font-bold pt-1">
                  💡 Utilize a aba "Conversão Interna (1 BRL = 10 MZN)" para transformar seu saldo
                  entre BRL e MZN com taxa fixa sem taxas ocultas.
                </p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB CONTENT 2: MINHAS INDICAÇÕES */}
      {activeSubTab === "referrals" && (
        <div className="bg-white p-6 rounded-2xl border border-neutral-100 shadow-sm space-y-4">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <h3 className="text-base font-black text-neutral-800 tracking-tight">
              Minhas Indicações ({referrals.length}) •{" "}
              {referrals.filter((r) => r.paymentReviewStatus === "pending_review").length}{" "}
              aguardando aprovação manual
            </h3>

            {/* Search Input */}
            <div className="relative max-w-xs w-full">
              <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-3" />
              <input
                type="text"
                placeholder="Buscar por nome, loja ou telefone..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full pl-9 pr-3 py-2 border border-neutral-200 rounded-xl text-xs bg-neutral-50/50 focus:outline-none focus:ring-2 focus:ring-[#F97316]"
              />
            </div>
          </div>

          {/* Cross-border policy banner */}
          <div className="bg-blue-50/80 border border-blue-200 p-4 rounded-xl text-xs space-y-1 text-blue-950">
            <div className="flex items-center gap-1.5 font-black text-blue-900 uppercase tracking-wider text-[10px]">
              <Globe className="w-3.5 h-3.5 text-blue-600" />
              <span>Convites Internacionais entre Moçambique 🇲🇿 e Brasil 🇧🇷</span>
            </div>
            <p className="text-blue-900 leading-relaxed text-[11px]">
              As comissões entram diretamente no seu saldo na moeda do pagamento confirmado do
              convidado. Se a pessoa convidada pagar em <strong>Reais (R$)</strong>, a comissão
              entra no seu <strong>Saldo em BRL</strong>. Se pagar em <strong>Meticais (MT)</strong>
              , entra no seu <strong>Saldo em MZN</strong>.
            </p>
          </div>

          {filteredReferrals.length === 0 ? (
            <div className="text-center py-12 text-neutral-400 space-y-3 border-2 border-dashed border-neutral-100 rounded-2xl">
              <Users className="w-12 h-12 mx-auto text-neutral-300" />
              <p className="text-xs font-bold">Nenhuma indicação encontrada.</p>
              <p className="text-[11px] text-neutral-400 max-w-sm mx-auto">
                Partilhe o seu código <strong>{summary?.partnerCode}</strong> com comerciantes para
                ver os seus clientes indicados aqui.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-neutral-100 text-neutral-400 font-bold uppercase text-[10px] tracking-wider">
                    <th className="pb-3 px-3">Pessoa Convidada</th>
                    <th className="pb-3 px-3">Data de Registo</th>
                    <th className="pb-3 px-3">Estado</th>
                    <th className="pb-3 px-3">Plano</th>
                    <th className="pb-3 px-3 text-right">Comissão Gerada</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100">
                  {filteredReferrals.map((item, idx) => (
                    <tr
                      key={`pref-${item.id || item.referredUid || idx}-${idx}`}
                      className="hover:bg-neutral-50/50 transition-colors"
                    >
                      <td className="py-3.5 px-3">
                        <div className="flex items-center gap-1.5">
                          <span className="font-bold text-neutral-800">
                            {item.referredName || item.referredShopName || "Convidado"}
                          </span>
                          {item.referredCountry && (
                            <span
                              className="text-xs"
                              title={item.referredCountry === "BR" ? "Brasil 🇧🇷" : "Moçambique 🇲🇿"}
                            >
                              {item.referredCountry === "BR" ? "🇧🇷" : "🇲🇿"}
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] text-neutral-400 font-medium font-mono">
                          {maskPhone(item.referredPhone || "")}
                        </div>
                      </td>
                      <td className="py-3.5 px-3 text-neutral-500 font-medium">
                        {safeFormatDate(item.createdAt) || "-"}
                      </td>
                      <td className="py-3.5 px-3">
                        {item.paymentReviewStatus === "pending_review" ? (
                          <span className="font-bold text-foreground">
                            Pagamento enviado • Aguardando aprovação manual
                          </span>
                        ) : item.paymentReviewStatus === "rejected" ? (
                          <span className="font-bold text-destructive">
                            Pagamento rejeitado: {item.rejectionReason}. Sem comissão.
                          </span>
                        ) : item.firstSubscriptionPaid ? (
                          <div className="space-y-1">
                            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800">
                              <CheckCircle2 className="w-3 h-3 mr-1" />
                              1ª Assinatura Paga (50%)
                            </span>
                            {(item.totalRenewalsCount || 0) > 0 && (
                              <span className="block text-[9px] font-bold text-purple-700">
                                +{item.totalRenewalsCount} renovação(ões) (20%)
                              </span>
                            )}
                          </div>
                        ) : (
                          <div className="space-y-0.5">
                            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800">
                              <Clock className="w-3 h-3 mr-1" />
                              Aguardando 1ª Assinatura
                            </span>
                            <span className="block text-[9px] font-medium text-emerald-600">
                              Gera 50% na moeda do pagamento
                            </span>
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-3 text-neutral-600 font-medium">
                        {item.planName || "Sem plano"}
                      </td>
                      <td className="py-3.5 px-3 text-right font-black text-emerald-600 font-mono">
                        {item.paymentReviewStatus === "pending_review" &&
                        !item.firstSubscriptionPaid
                          ? "—"
                          : formatPartnerCurrency(
                              item.totalRewardsAmount || 0,
                              item.paymentCurrency ||
                                (item.referredCountry === "BR" ? "BRL" : "MZN"),
                            )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB CONTENT 3: HISTÓRICO DE RECOMPENSAS */}
      {activeSubTab === "rewards" && (
        <div className="bg-white p-6 rounded-2xl border border-neutral-100 shadow-sm space-y-4">
          <h3 className="text-base font-black text-neutral-800 tracking-tight">
            Histórico de Recompensas ({rewards.length})
          </h3>

          {rewards.length === 0 ? (
            <div className="text-center py-12 text-neutral-400 space-y-3 border-2 border-dashed border-neutral-100 rounded-2xl">
              <DollarSign className="w-12 h-12 mx-auto text-neutral-300" />
              <p className="text-xs font-bold">Ainda não recebeu nenhuma recompensa.</p>
              <p className="text-[11px] text-neutral-400 max-w-sm mx-auto">
                Após aprovação manual do administrador, a comissão fica em retenção por 24 horas
                antes de estar disponível.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-neutral-100 text-neutral-400 font-bold uppercase text-[10px] tracking-wider">
                    <th className="pb-3 px-3">Data</th>
                    <th className="pb-3 px-3">Tipo</th>
                    <th className="pb-3 px-3">Convidado</th>
                    <th className="pb-3 px-3">Plano / Valor Pago</th>
                    <th className="pb-3 px-3">Taxa</th>
                    <th className="pb-3 px-3 text-right">Sua Comissão</th>
                    <th className="pb-3 px-3 text-right">Estado</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100">
                  {rewards.map((r, idx) => {
                    const unlockDate = safeParseDate(r.unlockAt);
                    return (
                      <tr
                        key={`rew-${r.id || idx}-${idx}`}
                        className="hover:bg-neutral-50/50 transition-colors"
                      >
                        <td className="py-3.5 px-3 text-neutral-500 font-medium">
                          {safeFormatDate(r.createdAt) || "-"}
                        </td>
                        <td className="py-3.5 px-3">
                          {r.type === "primeira_assinatura" ? (
                            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-black bg-emerald-100 text-emerald-800 whitespace-nowrap">
                              🎯 1ª Assinatura (50%)
                            </span>
                          ) : (
                            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-black bg-purple-100 text-purple-800 whitespace-nowrap">
                              Renovação (20%)
                            </span>
                          )}
                        </td>
                        <td className="py-3.5 px-3">
                          <div className="font-bold text-neutral-800">
                            {r.referredName || r.referredShopName || "Convidado"}
                          </div>
                        </td>
                        <td className="py-3.5 px-3 text-neutral-600 font-medium">
                          {r.planName} ({r.paymentAmount} {r.currency || currency})
                        </td>
                        <td className="py-3.5 px-3 font-bold text-neutral-700">
                          {r.commissionRate * 100}%
                        </td>
                        <td className="py-3.5 px-3 text-right font-black text-emerald-600 text-sm">
                          +{r.rewardAmount} {r.currency || currency}
                        </td>
                        <td className="py-3.5 px-3 text-right">
                          {r.status === "cancelado" ? (
                            <div className="flex flex-col items-end">
                              <span className="text-[10px] font-bold text-red-700 bg-red-50 px-2 py-1 rounded-md border border-red-200">
                                Cancelada / Estornada
                              </span>
                              {r.cancellationReason && (
                                <span
                                  className="text-[9px] text-neutral-400 mt-1 max-w-[150px] truncate"
                                  title={r.cancellationReason}
                                >
                                  {r.cancellationReason}
                                </span>
                              )}
                            </div>
                          ) : r.status === "disponivel" || r.status === "pago" ? (
                            <span className="text-[10px] font-bold text-emerald-600 bg-emerald-50 px-2 py-1 rounded-md">
                              Liberada
                            </span>
                          ) : (
                            <div className="flex flex-col items-end">
                              <span className="text-[10px] font-bold text-amber-600 bg-amber-50 px-2 py-1 rounded-md">
                                Pendente (24h)
                              </span>
                              {unlockDate && (
                                <span className="text-[9px] text-neutral-400 mt-1 font-mono">
                                  Libera em:{" "}
                                  {Math.max(
                                    0,
                                    Math.floor(
                                      (unlockDate.getTime() - Date.now()) / (1000 * 60 * 60),
                                    ),
                                  )}
                                  h{" "}
                                  {Math.max(
                                    0,
                                    Math.floor(
                                      ((unlockDate.getTime() - Date.now()) % (1000 * 60 * 60)) /
                                        (1000 * 60),
                                    ),
                                  )}
                                  m
                                </span>
                              )}
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB CONTENT 4: CONVERSÃO INTERNA FIXA (1 BRL = 10 MZN) */}
      {activeSubTab === "convert" && (
        <div className="space-y-6 animate-fade-in">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Conversion Form */}
            <div className="lg:col-span-2 bg-white p-6 rounded-2xl border border-neutral-100 shadow-sm space-y-5">
              <div className="border-b border-neutral-100 pb-3 flex items-center justify-between">
                <div>
                  <h3 className="text-base font-black text-neutral-800 tracking-tight flex items-center space-x-2">
                    <ArrowLeftRight className="w-5 h-5 text-purple-600" />
                    <span>Conversão Interna Fixa</span>
                  </h3>
                  <p className="text-xs text-neutral-500 mt-0.5">
                    Converta seu saldo disponível entre Meticais (MZN) e Reais (BRL) usando a
                    cotação fixa sem taxas adicionais.
                  </p>
                </div>
                <span className="px-3 py-1 bg-purple-100 text-purple-900 text-xs font-black rounded-full font-mono">
                  Taxa Fixa: 1 BRL = 10 MZN
                </span>
              </div>

              {/* Currency Direction Switcher */}
              <div className="grid grid-cols-2 gap-3 bg-neutral-50 p-1.5 rounded-2xl border border-neutral-200">
                <button
                  type="button"
                  onClick={() => {
                    setConvertFromCurrency("BRL");
                    setConvertError("");
                    setConvertSuccess("");
                  }}
                  className={`p-3 rounded-xl text-xs font-bold transition-all cursor-pointer flex flex-col items-center justify-center space-y-1 ${
                    convertFromCurrency === "BRL"
                      ? "bg-purple-600 text-white shadow-sm"
                      : "bg-white text-neutral-700 hover:bg-neutral-100"
                  }`}
                >
                  <span className="font-black text-sm">🇧🇷 BRL (R$) ➔ 🇲🇿 MZN (MT)</span>
                  <span className="text-[10px] opacity-90">1 BRL gera 10 MZN</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setConvertFromCurrency("MZN");
                    setConvertError("");
                    setConvertSuccess("");
                  }}
                  className={`p-3 rounded-xl text-xs font-bold transition-all cursor-pointer flex flex-col items-center justify-center space-y-1 ${
                    convertFromCurrency === "MZN"
                      ? "bg-purple-600 text-white shadow-sm"
                      : "bg-white text-neutral-700 hover:bg-neutral-100"
                  }`}
                >
                  <span className="font-black text-sm">🇲🇿 MZN (MT) ➔ 🇧🇷 BRL (R$)</span>
                  <span className="text-[10px] opacity-90">10 MZN geram 1 BRL</span>
                </button>
              </div>

              {/* Status and Error Messages */}
              {convertError && (
                <div className="p-3.5 bg-red-50 border border-red-200 text-red-700 text-xs rounded-xl font-medium flex items-center space-x-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{convertError}</span>
                </div>
              )}

              {convertSuccess && (
                <div className="p-3.5 bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs rounded-xl font-medium flex items-center space-x-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{convertSuccess}</span>
                </div>
              )}

              {/* Conversion Form */}
              <form onSubmit={handleConvertSubmit} className="space-y-4">
                {/* Available vs Pending Indicator */}
                <div className="p-4 bg-purple-50/70 border border-purple-200/80 rounded-xl space-y-2 text-xs">
                  <div className="flex justify-between items-center text-purple-950 font-bold">
                    <span>Saldo Disponível em {convertFromCurrency}:</span>
                    <span className="text-base font-black font-mono">
                      {formatPartnerCurrency(availableSourceForConversion, convertFromCurrency)}
                    </span>
                  </div>
                  {pendingSourceForConversion > 0 && (
                    <div className="flex justify-between items-center text-amber-800 text-[11px] pt-1 border-t border-purple-200/60">
                      <span>Comissões Pendentes (24h):</span>
                      <span className="font-bold font-mono">
                        {formatPartnerCurrency(pendingSourceForConversion, convertFromCurrency)}{" "}
                        (aguardando liberação)
                      </span>
                    </div>
                  )}
                </div>

                {/* Amount Input */}
                <div>
                  <div className="flex justify-between items-center mb-1">
                    <label className="text-xs font-bold text-neutral-600 uppercase tracking-wider">
                      Valor a Converter ({convertFromCurrency === "BRL" ? "R$" : "MT"})
                    </label>
                    {availableSourceForConversion > 0 && (
                      <button
                        type="button"
                        onClick={() => setConvertAmount(availableSourceForConversion.toString())}
                        className="text-[11px] font-bold text-purple-700 hover:underline cursor-pointer"
                      >
                        Usar Saldo Total Disponível ({availableSourceForConversion})
                      </button>
                    )}
                  </div>
                  <input
                    type="number"
                    required
                    min="0.01"
                    step="any"
                    value={convertAmount}
                    onChange={(e) => setConvertAmount(e.target.value)}
                    placeholder={`Insira o valor em ${convertFromCurrency}`}
                    className="w-full p-3.5 border border-neutral-200 rounded-xl text-sm font-bold bg-white text-neutral-800 focus:outline-none focus:ring-2 focus:ring-purple-600 font-mono"
                  />
                </div>

                {/* Live Pre-Confirmation Preview */}
                {parsedConvertAmount > 0 && Number.isFinite(parsedConvertAmount) && (
                  <div className="p-4 bg-gradient-to-br from-purple-900 to-indigo-950 text-white rounded-2xl shadow-md space-y-3">
                    <div className="flex items-center justify-between border-b border-purple-700/60 pb-2">
                      <span className="text-xs font-black uppercase tracking-wider text-purple-200">
                        Resumo da Pré-Confirmação
                      </span>
                      <span className="text-[10px] font-mono bg-purple-500/30 text-purple-200 border border-purple-400/30 px-2 py-0.5 rounded-full">
                        Taxa Fixa Aplicada
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-3 text-xs font-mono">
                      <div>
                        <span className="text-[10px] text-purple-300 block uppercase">
                          Origem (Saída):
                        </span>
                        <span className="text-base font-black text-red-300">
                          -
                          {formatPartnerCurrency(conversionPreview.fromAmount, convertFromCurrency)}
                        </span>
                      </div>
                      <div>
                        <span className="text-[10px] text-purple-300 block uppercase">
                          Destino (Entrada):
                        </span>
                        <span className="text-base font-black text-emerald-300">
                          +{formatPartnerCurrency(conversionPreview.toAmount, convertToCurrency)}
                        </span>
                      </div>
                    </div>

                    <div className="pt-2 border-t border-purple-700/60 text-[11px] text-purple-200 font-medium flex items-center space-x-1.5">
                      <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                      <span>
                        Todas as taxas de conversão e saque já estão incluídas nesta cotação.
                      </span>
                    </div>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={
                    convertSubmitting ||
                    availableSourceForConversion <= 0 ||
                    !convertAmount ||
                    parsedConvertAmount <= 0 ||
                    parsedConvertAmount > availableSourceForConversion
                  }
                  className="w-full py-3.5 bg-purple-600 hover:bg-purple-700 text-white rounded-xl text-xs font-black shadow-md transition-all cursor-pointer disabled:opacity-50 active:scale-98 flex items-center justify-center space-x-2"
                >
                  {convertSubmitting ? (
                    <>
                      <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin"></div>
                      <span>A processar conversão...</span>
                    </>
                  ) : (
                    <>
                      <ArrowLeftRight className="w-4 h-4" />
                      <span>Confirmar Conversão de Saldo</span>
                    </>
                  )}
                </button>
              </form>
            </div>

            {/* Explanation Side Card */}
            <div className="bg-gradient-to-br from-neutral-900 to-purple-950 p-6 rounded-2xl text-white space-y-4 shadow-md flex flex-col justify-between">
              <div className="space-y-3">
                <div className="p-2.5 bg-purple-500/20 border border-purple-400/30 text-purple-300 rounded-xl w-fit">
                  <ArrowLeftRight className="w-5 h-5" />
                </div>
                <h4 className="text-base font-black tracking-tight text-white">
                  Regras Oficiais de Conversão
                </h4>
                <ul className="text-xs text-purple-200 space-y-2.5 leading-relaxed">
                  <li className="flex items-start space-x-2">
                    <span className="w-1.5 h-1.5 rounded-full bg-purple-400 mt-1.5 shrink-0" />
                    <span>
                      <strong>Taxa Fixa Garantida:</strong> 1 Real (BRL) equivale exatamente a 10
                      Meticais (MZN).
                    </span>
                  </li>
                  <li className="flex items-start space-x-2">
                    <span className="w-1.5 h-1.5 rounded-full bg-purple-400 mt-1.5 shrink-0" />
                    <span>
                      <strong>Apenas Saldo Disponível:</strong> A conversão só utiliza saldos
                      liberados após as 24 horas.
                    </span>
                  </li>
                  <li className="flex items-start space-x-2">
                    <span className="w-1.5 h-1.5 rounded-full bg-purple-400 mt-1.5 shrink-0" />
                    <span>
                      <strong>Sem Segunda Taxa no Saque:</strong> Valores convertidos não sofrem
                      nenhuma taxa adicional de saque.
                    </span>
                  </li>
                  <li className="flex items-start space-x-2">
                    <span className="w-1.5 h-1.5 rounded-full bg-purple-400 mt-1.5 shrink-0" />
                    <span>
                      <strong>Instantâneo:</strong> O valor entra no seu saldo disponível da moeda
                      de destino na hora.
                    </span>
                  </li>
                </ul>
              </div>

              <div className="p-3.5 bg-purple-900/40 border border-purple-700/50 rounded-xl text-[11px] text-purple-300 font-mono">
                Cotação Oficial: 1 BRL = 10 MZN | 10 MZN = 1 BRL
              </div>
            </div>
          </div>

          {/* Conversions History Table */}
          <div className="bg-white p-6 rounded-2xl border border-neutral-100 shadow-sm space-y-4">
            <h3 className="text-base font-black text-neutral-800 tracking-tight">
              Histórico de Conversões ({conversions.length})
            </h3>

            {conversions.length === 0 ? (
              <div className="text-center py-10 text-neutral-400 space-y-2 border-2 border-dashed border-neutral-100 rounded-2xl">
                <ArrowLeftRight className="w-10 h-10 mx-auto text-neutral-300" />
                <p className="text-xs font-bold">Nenhuma conversão realizada ainda.</p>
                <p className="text-[11px] text-neutral-400 max-w-sm mx-auto">
                  Quando converter o seu saldo entre Reais e Meticais, os registos detalhados
                  aparecerão aqui.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-neutral-100 text-neutral-400 font-bold uppercase text-[10px] tracking-wider">
                      <th className="pb-3 px-3">Data / Hora</th>
                      <th className="pb-3 px-3">Moeda de Origem</th>
                      <th className="pb-3 px-3">Valor Convertido</th>
                      <th className="pb-3 px-3">Moeda de Destino</th>
                      <th className="pb-3 px-3 text-right">Valor Recebido</th>
                      <th className="pb-3 px-3 text-right">Taxa Fixa Usada</th>
                      <th className="pb-3 px-3 text-right">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-100">
                    {conversions.map((c, idx) => (
                      <tr
                        key={`conv-${c.id || idx}-${idx}`}
                        className="hover:bg-neutral-50/50 transition-colors font-mono"
                      >
                        <td className="py-3 px-3 text-neutral-500 font-sans">
                          {safeFormatDateTime(c.createdAt)}
                        </td>
                        <td className="py-3 px-3 font-bold text-red-600">{c.fromCurrency}</td>
                        <td className="py-3 px-3 font-bold text-neutral-800">
                          {formatPartnerCurrency(c.fromAmount, c.fromCurrency)}
                        </td>
                        <td className="py-3 px-3 font-bold text-emerald-600">{c.toCurrency}</td>
                        <td className="py-3 px-3 text-right font-black text-emerald-600">
                          +{formatPartnerCurrency(c.toAmount, c.toCurrency)}
                        </td>
                        <td className="py-3 px-3 text-right text-neutral-500 text-[11px]">
                          {c.exchangeRateDisplay || "1 BRL = 10 MZN"}
                        </td>
                        <td className="py-3 px-3 text-right font-sans">
                          <span className="px-2 py-0.5 bg-emerald-100 text-emerald-800 font-bold rounded-full text-[10px]">
                            Concluída
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB CONTENT 5: ÁREA DE SAQUE / LEVANTAMENTO */}
      {activeSubTab === "withdraw" && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* Withdrawal Request Form */}
          <div className="bg-white p-6 rounded-2xl border border-neutral-100 shadow-sm space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-black text-neutral-800 tracking-tight flex items-center space-x-2">
                <Send className="w-5 h-5 text-[#F97316]" />
                <span>{isBR ? "Saque via Pix 🇧🇷" : "Solicitar Levantamento 🇲🇿"}</span>
              </h3>
              <span className="text-[10px] font-mono px-2 py-0.5 rounded-full font-bold bg-neutral-100 text-neutral-600">
                {isBR ? "Brasil • R$" : "Moçambique • MT"}
              </span>
            </div>

            {/* Available Balance Box */}
            <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl flex items-center justify-between">
              <div>
                <span className="text-xs font-bold text-emerald-900 block">Saldo Disponível:</span>
                <span className="text-[10px] text-emerald-700">
                  Liberado para transferência imediata
                </span>
              </div>
              <span className="text-xl font-black text-emerald-700 font-mono">
                {formatPartnerCurrency(availableForSelectedWithdrawal, withdrawCurrencyCode)}
              </span>
            </div>

            {withdrawError && (
              <div className="p-3 bg-red-50 border border-red-200 text-red-600 text-xs rounded-xl font-medium flex items-center space-x-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{withdrawError}</span>
              </div>
            )}

            {withdrawSuccess && (
              <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs rounded-xl font-medium flex items-center space-x-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{withdrawSuccess}</span>
              </div>
            )}

            <form onSubmit={handleWithdrawSubmit} className="space-y-4">
              {/* ============================================================ */}
              {/* CASO BRASIL 🇧🇷: SOMENTE PIX COM CONFIGURAÇÃO PERSISTENTE */}
              {/* ============================================================ */}
              {isBR ? (
                <div className="space-y-3">
                  {!isEditingPix && pixBeneficiaryName && pixKey ? (
                    // Persistent Saved Pix View
                    <div className="p-3.5 bg-neutral-50 border border-neutral-200 rounded-xl space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-black uppercase tracking-wider text-neutral-500 flex items-center gap-1.5">
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                          <span>Chave Pix Cadastrada</span>
                        </span>
                        <button
                          type="button"
                          onClick={() => setIsEditingPix(true)}
                          className="text-xs font-bold text-[#F97316] hover:underline cursor-pointer"
                        >
                          Alterar chave Pix
                        </button>
                      </div>
                      <div className="text-xs space-y-1">
                        <div>
                          <span className="text-neutral-500 text-[11px]">Beneficiário: </span>
                          <strong className="text-neutral-900 font-semibold">
                            {pixBeneficiaryName}
                          </strong>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="text-[10px] font-mono px-1.5 py-0.5 bg-neutral-200 text-neutral-700 font-bold rounded uppercase">
                            {pixKeyType}
                          </span>
                          <span className="font-mono text-neutral-800 font-bold select-all">
                            {pixKey}
                          </span>
                        </div>
                      </div>
                    </div>
                  ) : (
                    // Edit / Setup Pix Form
                    <div className="p-4 bg-orange-50/40 border border-orange-200/80 rounded-2xl space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-black uppercase text-neutral-800">
                          Dados de Recebimento Pix
                        </span>
                        {pixKey && (
                          <button
                            type="button"
                            onClick={() => setIsEditingPix(false)}
                            className="text-xs text-neutral-500 hover:text-neutral-800 cursor-pointer"
                          >
                            Cancelar edição
                          </button>
                        )}
                      </div>

                      {/* Nome Completo (Obrigatório) */}
                      <div>
                        <label className="block text-[11px] font-bold text-neutral-600 mb-1">
                          Nome Completo do Beneficiário <span className="text-red-500">*</span>
                        </label>
                        <input
                          type="text"
                          required
                          value={pixBeneficiaryName}
                          onChange={(e) => setPixBeneficiaryName(e.target.value)}
                          placeholder="Nome exatamente como na conta bancária"
                          className="w-full p-2.5 border border-neutral-200 rounded-xl text-xs bg-white text-neutral-800 focus:outline-none focus:ring-2 focus:ring-[#F97316]"
                        />
                      </div>

                      {/* Tipo de Chave Pix (Horizontal Pill Selector) */}
                      <div>
                        <label className="block text-[11px] font-bold text-neutral-600 mb-1.5">
                          Tipo de Chave Pix
                        </label>
                        <div className="grid grid-cols-3 sm:grid-cols-5 gap-1.5">
                          {[
                            { id: "cpf", label: "CPF" },
                            { id: "cnpj", label: "CNPJ" },
                            { id: "email", label: "E-mail" },
                            { id: "phone", label: "Telefone" },
                            { id: "random", label: "Aleatória" },
                          ].map((t) => (
                            <button
                              key={t.id}
                              type="button"
                              onClick={() => {
                                setPixKeyType(t.id as any);
                                setPixKey("");
                              }}
                              className={`py-2 px-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer text-center ${
                                pixKeyType === t.id
                                  ? "bg-[#F97316] text-white shadow-xs font-black"
                                  : "bg-white border border-neutral-200 text-neutral-600 hover:bg-neutral-50"
                              }`}
                            >
                              {t.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      {/* Campo Dinâmico Adaptado ao Tipo de Chave */}
                      <div>
                        <label className="block text-[11px] font-bold text-neutral-600 mb-1">
                          {pixKeyType === "cpf" && "Número do CPF (11 dígitos)"}
                          {pixKeyType === "cnpj" && "Número do CNPJ (14 dígitos)"}
                          {pixKeyType === "email" && "Endereço de E-mail"}
                          {pixKeyType === "phone" && "Número de Telefone Celular"}
                          {pixKeyType === "random" && "Chave Aleatória (EVP)"}
                        </label>
                        <input
                          type={
                            pixKeyType === "email"
                              ? "email"
                              : pixKeyType === "phone"
                                ? "tel"
                                : "text"
                          }
                          required
                          value={pixKey}
                          onChange={(e) => {
                            let val = e.target.value;
                            if (pixKeyType === "cpf") {
                              const digits = val.replace(/\D/g, "").slice(0, 11);
                              val = digits
                                .replace(/(\d{3})(\d)/, "$1.$2")
                                .replace(/(\d{3})(\d)/, "$1.$2")
                                .replace(/(\d{3})(\d{1,2})$/, "$1-$2");
                            } else if (pixKeyType === "cnpj") {
                              const digits = val.replace(/\D/g, "").slice(0, 14);
                              val = digits
                                .replace(/(\d{2})(\d)/, "$1.$2")
                                .replace(/(\d{3})(\d)/, "$1.$2")
                                .replace(/(\d{3})(\d)/, "$1/$2")
                                .replace(/(\d{4})(\d{1,2})$/, "$1-$2");
                            } else if (pixKeyType === "phone") {
                              const digits = val.replace(/\D/g, "").slice(0, 11);
                              if (digits.length <= 10) {
                                val = digits.replace(/(\d{2})(\d{4})(\d{0,4})/, "($1) $2-$3");
                              } else {
                                val = digits.replace(/(\d{2})(\d{5})(\d{0,4})/, "($1) $2-$3");
                              }
                            }
                            setPixKey(val);
                          }}
                          placeholder={
                            pixKeyType === "cpf"
                              ? "000.000.000-00"
                              : pixKeyType === "cnpj"
                                ? "00.000.000/0000-00"
                                : pixKeyType === "email"
                                  ? "seu-email@exemplo.com"
                                  : pixKeyType === "phone"
                                    ? "(11) 98765-4321"
                                    : "Ex: 123e4567-e89b-12d3-a456-426614174000"
                          }
                          className="w-full p-2.5 border border-neutral-200 rounded-xl text-xs bg-white text-neutral-800 font-mono focus:outline-none focus:ring-2 focus:ring-[#F97316]"
                        />
                        <p className="text-[10px] text-neutral-500 mt-1">
                          {pixKeyType === "phone" &&
                            "Informe o celular cadastrado como Pix no seu banco (não preenchido automaticamente)."}
                          {pixKeyType === "cpf" && "Informe os 11 dígitos do seu CPF."}
                          {pixKeyType === "cnpj" && "Informe os 14 dígitos do CNPJ."}
                          {pixKeyType === "email" && "Informe o e-mail cadastrado como Pix."}
                          {pixKeyType === "random" &&
                            "Copie e cole a chave aleatória gerada no seu banco."}
                        </p>
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                /* ============================================================ */
                /* CASO MOÇAMBIQUE 🇲🇿: SOMENTE M-PESA OU E-MOLA */
                /* ============================================================ */
                <div className="space-y-3">
                  {!isEditingMZ && mzBeneficiaryName && mzPhone ? (
                    // Persistent Saved MZ View
                    <div className="p-3.5 bg-neutral-50 border border-neutral-200 rounded-xl space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-black uppercase tracking-wider text-neutral-500 flex items-center gap-1.5">
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                          <span>Conta de Recebimento Cadastrada</span>
                        </span>
                        <button
                          type="button"
                          onClick={() => setIsEditingMZ(true)}
                          className="text-xs font-bold text-[#F97316] hover:underline cursor-pointer"
                        >
                          Alterar dados de recebimento
                        </button>
                      </div>
                      <div className="text-xs space-y-1">
                        <div>
                          <span className="text-neutral-500 text-[11px]">Beneficiário: </span>
                          <strong className="text-neutral-900 font-semibold">
                            {mzBeneficiaryName}
                          </strong>
                        </div>
                        <div className="flex items-center gap-2">
                          <span
                            className={`text-[10px] font-mono px-2 py-0.5 rounded font-black ${
                              mzMethod === "mpesa"
                                ? "bg-red-100 text-red-800"
                                : "bg-orange-100 text-orange-800"
                            }`}
                          >
                            {mzMethod === "mpesa" ? "M-Pesa (Vodacom)" : "e-Mola (Movitel)"}
                          </span>
                          <span className="font-mono text-neutral-800 font-bold">
                            +258 {mzPhone}
                          </span>
                        </div>
                      </div>
                    </div>
                  ) : (
                    // Edit / Setup MZ Form
                    <div className="p-4 bg-orange-50/40 border border-orange-200/80 rounded-2xl space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-black uppercase text-neutral-800">
                          Dados de Recebimento Moçambique
                        </span>
                        {mzPhone && (
                          <button
                            type="button"
                            onClick={() => setIsEditingMZ(false)}
                            className="text-xs text-neutral-500 hover:text-neutral-800 cursor-pointer"
                          >
                            Cancelar edição
                          </button>
                        )}
                      </div>

                      {/* Nome Completo do Beneficiário */}
                      <div>
                        <label className="block text-[11px] font-bold text-neutral-600 mb-1">
                          Nome Completo do Titular <span className="text-red-500">*</span>
                        </label>
                        <input
                          type="text"
                          required
                          value={mzBeneficiaryName}
                          onChange={(e) => setMzBeneficiaryName(e.target.value)}
                          placeholder="Nome registrado no M-Pesa / e-Mola"
                          className="w-full p-2.5 border border-neutral-200 rounded-xl text-xs bg-white text-neutral-800 focus:outline-none focus:ring-2 focus:ring-[#F97316]"
                        />
                      </div>

                      {/* Escolha do Método */}
                      <div>
                        <label className="block text-[11px] font-bold text-neutral-600 mb-1.5">
                          Método de Recepção
                        </label>
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => setMzMethod("mpesa")}
                            className={`p-2.5 rounded-xl border text-xs font-bold transition-all cursor-pointer flex items-center justify-center space-x-1.5 ${
                              mzMethod === "mpesa"
                                ? "border-red-600 bg-red-50 text-red-700 font-black"
                                : "border-neutral-200 bg-white text-neutral-600 hover:border-neutral-300"
                            }`}
                          >
                            <span>M-Pesa (Vodacom 🇲🇿)</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setMzMethod("emola")}
                            className={`p-2.5 rounded-xl border text-xs font-bold transition-all cursor-pointer flex items-center justify-center space-x-1.5 ${
                              mzMethod === "emola"
                                ? "border-[#F97316] bg-orange-50 text-[#F97316] font-black"
                                : "border-neutral-200 bg-white text-neutral-600 hover:border-neutral-300"
                            }`}
                          >
                            <span>e-Mola (Movitel 🇲🇿)</span>
                          </button>
                        </div>
                      </div>

                      {/* Telefone Moçambicano (+258 fixo) */}
                      <div>
                        <label className="block text-[11px] font-bold text-neutral-600 mb-1">
                          Número de Telefone ({mzMethod === "mpesa" ? "84 ou 85" : "86 ou 87"}){" "}
                          <span className="text-red-500">*</span>
                        </label>
                        <div className="relative">
                          <span className="absolute left-3 top-2.5 text-xs font-mono font-bold text-neutral-400 select-none">
                            +258
                          </span>
                          <input
                            type="tel"
                            required
                            maxLength={9}
                            value={mzPhone}
                            onChange={(e) =>
                              setMzPhone(e.target.value.replace(/\D/g, "").slice(0, 9))
                            }
                            placeholder={mzMethod === "mpesa" ? "841234567" : "861234567"}
                            className="w-full pl-14 pr-3 py-2.5 border border-neutral-200 rounded-xl text-xs bg-white text-neutral-800 font-mono font-bold focus:outline-none focus:ring-2 focus:ring-[#F97316]"
                          />
                        </div>
                        <p className="text-[10px] text-neutral-500 mt-1">
                          {mzMethod === "mpesa"
                            ? "Vodacom: número de 9 dígitos iniciado em 84 ou 85."
                            : "Movitel: número de 9 dígitos iniciado em 86 ou 87."}
                        </p>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* OPÇÕES MODERNAS DE VALOR DO SAQUE */}
              <div className="space-y-2 pt-1">
                <label className="block text-xs font-bold text-neutral-700 uppercase tracking-wider">
                  Valor do Saque ({currency})
                </label>

                {/* Opções Rápidas: Sacar tudo / Sacar 50% */}
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={availableForSelectedWithdrawal < minWithdrawal}
                    onClick={() => handleSelectQuickAmount("all")}
                    className="p-2.5 rounded-xl border border-neutral-200 bg-neutral-50 hover:bg-neutral-100 text-neutral-800 text-xs font-bold transition-all cursor-pointer disabled:opacity-40 flex flex-col items-center"
                  >
                    <span className="text-[11px] text-neutral-500">Sacar tudo</span>
                    <span className="font-mono font-black text-emerald-700">
                      {formatPartnerCurrency(availableForSelectedWithdrawal, withdrawCurrencyCode)}
                    </span>
                  </button>

                  <button
                    type="button"
                    disabled={availableForSelectedWithdrawal < minWithdrawal * 2}
                    onClick={() => handleSelectQuickAmount("half")}
                    className="p-2.5 rounded-xl border border-neutral-200 bg-neutral-50 hover:bg-neutral-100 text-neutral-800 text-xs font-bold transition-all cursor-pointer disabled:opacity-40 flex flex-col items-center"
                  >
                    <span className="text-[11px] text-neutral-500">Sacar 50%</span>
                    <span className="font-mono font-black text-blue-700">
                      {formatPartnerCurrency(
                        Math.floor((availableForSelectedWithdrawal / 2) * 100) / 100,
                        withdrawCurrencyCode,
                      )}
                    </span>
                  </button>
                </div>

                {/* Digitar Valor */}
                <div>
                  <div className="relative">
                    <span className="absolute left-3 top-3 text-xs font-bold text-neutral-400 select-none">
                      {currency}
                    </span>
                    <input
                      type="number"
                      required
                      min={minWithdrawal}
                      step="any"
                      value={withdrawAmount}
                      onChange={(e) => setWithdrawAmount(e.target.value)}
                      placeholder={`Escolher valor (mínimo ${minWithdrawal} ${currency})`}
                      className="w-full pl-10 pr-4 py-3 border border-neutral-200 rounded-xl text-xs bg-white text-neutral-900 font-mono font-black focus:outline-none focus:ring-2 focus:ring-[#F97316]"
                    />
                  </div>
                  <div className="flex justify-between items-center text-[10px] text-neutral-400 mt-1">
                    <span>
                      Mínimo: {minWithdrawal} {currency}
                    </span>
                    <span className="text-emerald-600 font-bold">
                      Sem taxa de saque ({currency === "R$" ? "R$0,00" : "0 MT"})
                    </span>
                  </div>
                </div>
              </div>

              {/* Resumo do Pedido */}
              {withdrawAmount &&
                parseFloat(withdrawAmount) >= minWithdrawal &&
                parseFloat(withdrawAmount) <= availableForSelectedWithdrawal && (
                  <div className="bg-neutral-50 p-4 rounded-xl border border-neutral-200 space-y-2 text-xs">
                    <div className="flex justify-between items-center text-neutral-600">
                      <span>Valor solicitado:</span>
                      <span className="font-bold font-mono">
                        {formatPartnerCurrency(parseFloat(withdrawAmount), withdrawCurrencyCode)}
                      </span>
                    </div>
                    <div className="flex justify-between items-center text-neutral-600">
                      <span>Taxa de saque:</span>
                      <span className="font-bold text-emerald-600">
                        {currency === "R$" ? "R$0,00 (Sem taxa)" : "0 MT (Sem taxa)"}
                      </span>
                    </div>
                    <div className="pt-2 mt-2 border-t border-neutral-200 flex justify-between items-center">
                      <span className="font-black text-neutral-800">Total a receber na conta:</span>
                      <span className="font-black text-lg text-emerald-700 font-mono">
                        {formatPartnerCurrency(parseFloat(withdrawAmount), withdrawCurrencyCode)}
                      </span>
                    </div>
                    <p className="text-[10px] text-neutral-500 italic mt-1">
                      Transferência manual executada pelo administrador em até 24 horas.
                    </p>
                  </div>
                )}

              <button
                type="submit"
                disabled={
                  withdrawSubmitting ||
                  !summary ||
                  availableForSelectedWithdrawal < minWithdrawal ||
                  !withdrawAmount ||
                  parseFloat(withdrawAmount) < minWithdrawal ||
                  parseFloat(withdrawAmount) > availableForSelectedWithdrawal ||
                  (isBR && (!pixBeneficiaryName.trim() || !pixKey.trim())) ||
                  (!isBR && (!mzBeneficiaryName.trim() || mzPhone.length < 9))
                }
                className="w-full py-3.5 bg-[#F97316] hover:bg-[#F97316]/90 text-white rounded-xl text-xs font-bold shadow-sm transition-all cursor-pointer disabled:opacity-50 active:scale-98 flex items-center justify-center space-x-2"
              >
                {withdrawSubmitting ? (
                  <>
                    <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin"></div>
                    <span>A Processar em poucos segundos...</span>
                  </>
                ) : (
                  <>
                    <Wallet className="w-4 h-4" />
                    <span>{isBR ? "Solicitar Saque via Pix" : "Solicitar Levantamento"}</span>
                  </>
                )}
              </button>
            </form>
          </div>

          {/* Previous Withdrawals List */}
          <div className="bg-white p-6 rounded-2xl border border-neutral-100 shadow-sm space-y-4">
            <h3 className="text-base font-black text-neutral-800 tracking-tight">
              Histórico de Levantamentos ({withdrawals.length})
            </h3>

            {withdrawals.length === 0 ? (
              <div className="text-center py-12 text-neutral-400 space-y-3 border-2 border-dashed border-neutral-100 rounded-2xl">
                <Clock className="w-10 h-10 mx-auto text-neutral-300" />
                <p className="text-xs font-bold">Nenhuma solicitação realizada.</p>
              </div>
            ) : (
              <div className="space-y-3 max-h-[400px] overflow-y-auto pr-1">
                {withdrawals.map((w, idx) => {
                  const reqDate = safeParseDate(w.requestedAt);
                  return (
                    <div
                      key={`wit-${w.id || idx}-${idx}`}
                      className="p-3.5 bg-neutral-50 rounded-xl border border-neutral-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center space-x-2">
                          <span className="text-sm font-black text-neutral-900 font-mono">
                            {w.amount} {w.currency}
                          </span>
                          <span className="text-[10px] uppercase font-bold px-2 py-0.5 bg-neutral-200/70 text-neutral-700 rounded-md">
                            {w.paymentMethod?.toUpperCase()}
                          </span>
                          <span className="text-[10px] font-mono text-neutral-400">
                            #{w.id?.substring(0, 8)}
                          </span>
                        </div>
                        <div className="text-[11px] text-neutral-600 font-medium">
                          Destino:{" "}
                          <span className="font-mono font-bold text-neutral-800">
                            {w.paymentDetails}
                          </span>
                        </div>
                        <div className="text-[10px] text-neutral-400">
                          Solicitado em:{" "}
                          {safeFormatDateTime(w.requestedAt) || "Data não disponível"}
                        </div>
                        {(w.status === "solicitado" ||
                          w.status === "em_processamento" ||
                          w.status === "pendente") &&
                          reqDate &&
                          (() => {
                            const remainingMs =
                              reqDate.getTime() + 24 * 60 * 60 * 1000 - Date.now();
                            if (remainingMs > 0) {
                              const hours = Math.floor(remainingMs / (1000 * 60 * 60));
                              const mins = Math.floor(
                                (remainingMs % (1000 * 60 * 60)) / (1000 * 60),
                              );
                              return (
                                <div className="text-[10px] text-amber-600 font-mono flex items-center gap-1 font-semibold">
                                  <Clock className="w-3 h-3 text-amber-500 shrink-0" />
                                  <span>
                                    Em processamento (prazo até 24h): restam {hours}h {mins}m
                                  </span>
                                </div>
                              );
                            } else {
                              return (
                                <div className="text-[10px] text-purple-600 font-mono flex items-center gap-1 font-bold">
                                  <Clock className="w-3 h-3 text-purple-500 shrink-0" />
                                  <span>
                                    Prazo de 24h atingido • Aguardando transferência manual do
                                    administrador
                                  </span>
                                </div>
                              );
                            }
                          })()}
                        {w.status === "rejeitado" && (
                          <div className="text-[11px] text-red-600 bg-red-50 p-2 rounded-lg border border-red-100 font-medium">
                            <strong>Rejeitado:</strong>{" "}
                            {w.notes || "Dados de pagamento inconsistentes."}
                            <span className="block text-[10px] text-red-500 font-semibold mt-0.5">
                              ✓ O valor de {w.amount} {w.currency} retornou imediatamente ao seu
                              saldo disponível.
                            </span>
                          </div>
                        )}
                        {w.status === "pago" && (
                          <div className="text-[10px] text-emerald-700 font-semibold flex items-center gap-1">
                            <CheckCircle2 className="w-3 h-3 text-emerald-600 shrink-0" />
                            <span>Valor transferido com sucesso para a sua conta.</span>
                          </div>
                        )}
                      </div>

                      <div className="shrink-0 self-start sm:self-center">
                        {w.status === "pago" ? (
                          <span className="px-2.5 py-1 rounded-full text-[10px] font-black bg-emerald-100 text-emerald-800 border border-emerald-200 flex items-center gap-1">
                            <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                            <span>Pago / Concluído</span>
                          </span>
                        ) : w.status === "rejeitado" ? (
                          <span
                            className="px-2.5 py-1 rounded-full text-[10px] font-black bg-red-100 text-red-800 border border-red-200 flex items-center gap-1"
                            title={w.notes}
                          >
                            <XCircle className="w-3 h-3 text-red-600" />
                            <span>Rejeitado</span>
                          </span>
                        ) : (
                          <span className="px-2.5 py-1 rounded-full text-[10px] font-black bg-amber-100 text-amber-800 border border-amber-200 flex items-center gap-1">
                            <Clock className="w-3 h-3 text-amber-600" />
                            <span>Pendente / Em Processamento</span>
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* LILAS INFO MODAL */}
      {isLilasModalOpen && (
        <PortalModal>
          <div
            className="fixed inset-0 bg-neutral-900/60 backdrop-blur-xs flex items-center justify-center p-4 z-[60]"
            onClick={(e) => {
              if (e.target === e.currentTarget) {
                e.stopPropagation();
                setIsLilasModalOpen(false);
              }
            }}
          >
            <div
              className="bg-white rounded-3xl p-6 shadow-2xl max-w-md w-full space-y-4"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between border-b border-neutral-100 pb-3">
                <div className="flex items-center space-x-2.5">
                  <div className="p-2 bg-purple-50 text-purple-600 rounded-xl">
                    <Sparkles className="w-5 h-5" />
                  </div>
                  <h3 className="text-sm font-black text-neutral-900 uppercase tracking-wider">
                    Futuro Sistema Lilas (Ducma)
                  </h3>
                </div>
                <button
                  onClick={() => setIsLilasModalOpen(false)}
                  className="p-1 text-neutral-400 hover:text-neutral-700 rounded-lg cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="space-y-4 text-xs text-neutral-600 leading-relaxed">
                <div className="p-3 bg-purple-50 border border-purple-100 rounded-xl text-purple-900 flex items-center space-x-2">
                  <Sparkles className="w-5 h-5 text-purple-600 shrink-0" />
                  <span className="font-bold">Sistema Lilas disponível no Minha Banca.</span>
                </div>
                <p>
                  O <strong>Lilas</strong> é o ecossistema e unidade de utilização da{" "}
                  <strong>Ducma</strong>, que integra ferramentas avançadas de inteligência
                  comercial, automação de bancas e programas de incentivo.
                </p>
                <div className="space-y-2 bg-neutral-50 p-3.5 rounded-xl border border-neutral-200">
                  <h4 className="font-bold text-neutral-800">Avisos Importantes:</h4>
                  <ul className="list-disc pl-4 space-y-1.5 text-neutral-600">
                    <li>
                      <strong>Sem Cobrança Atual:</strong> No momento, NENHUMA funcionalidade
                      realiza qualquer cobrança ou desconto de Lilas.
                    </li>
                    <li>
                      <strong>Assinatura Garantida:</strong> O seu plano ativo garante 100% dos
                      recursos do aplicativo Minha Banca.
                    </li>
                    <li>
                      <strong>Acesso Antecipado:</strong> Quando o sistema for liberado, os
                      parceiros ativos receberão informações e benefícios em primeira mão.
                    </li>
                  </ul>
                </div>
                <div className="pt-2 flex justify-end">
                  <button
                    onClick={() => setIsLilasModalOpen(false)}
                    className="px-4 py-2 bg-neutral-900 hover:bg-neutral-800 text-white font-bold rounded-xl text-xs cursor-pointer active:scale-95 transition-all"
                  >
                    Entendido
                  </button>
                </div>
              </div>
            </div>
          </div>
        </PortalModal>
      )}

      {/* PARTNER ACCEPTANCE CONFIRMATION MODAL */}
      {isPartnerAcceptModalOpen && (
        <PortalModal>
          <div
            className="fixed inset-0 bg-neutral-900/70 backdrop-blur-xs flex items-center justify-center p-4 z-[70]"
            onClick={(e) => {
              if (e.target === e.currentTarget) {
                e.stopPropagation();
                setIsPartnerAcceptModalOpen(false);
              }
            }}
          >
            <div
              className="bg-white rounded-3xl p-6 sm:p-7 shadow-2xl max-w-lg w-full space-y-5 border border-neutral-100"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center space-x-3">
                <div className="p-3 bg-purple-100 text-purple-700 rounded-2xl">
                  <Award className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="text-lg font-black text-neutral-900 tracking-tight">
                    Seja parceiro do Minha Banca!
                  </h3>
                  <p className="text-xs text-purple-700 font-semibold">
                    Programa oficial de comissões e indicações
                  </p>
                </div>
              </div>

              <div className="space-y-3 text-xs text-neutral-600 leading-relaxed max-h-[50vh] overflow-y-auto pr-1">
                <p>
                  Conhece pessoas que têm bancas, lojas ou pequenos negócios e que ainda não
                  conseguem controlar bem as suas vendas, despesas e lucros?
                </p>
                <p className="font-medium text-neutral-800">
                  Ajude essas pessoas a conhecer o Minha Banca e a organizar melhor os seus
                  negócios.
                </p>

                <div className="p-3.5 bg-purple-50/70 border border-purple-200 rounded-2xl space-y-2 text-purple-950">
                  <p className="font-bold uppercase tracking-wider text-[10px] text-purple-800">
                    Ao tornar-se parceiro:
                  </p>
                  <ul className="space-y-1.5 pl-4 list-disc">
                    <li>
                      <strong>50% de comissão</strong> sobre a primeira subscrição paga de cada
                      pessoa que indicar.
                    </li>
                    <li>
                      <strong>20% de comissão</strong> sobre as subscrições seguintes da mesma
                      pessoa, de acordo com as regras atuais do programa.
                    </li>
                    <li>Pode continuar a indicar pessoas ao longo do tempo.</li>
                    <li>
                      Não precisa de trazer novos clientes imediatamente para continuar a ser
                      parceiro.
                    </li>
                  </ul>
                </div>

                <p className="text-[11px] text-neutral-500 italic">
                  <strong>Importante:</strong> a comissão só é gerada quando uma indicação válida
                  resulta numa subscrição paga, respeitando as regras atuais do programa.
                </p>
              </div>

              <div className="flex items-center justify-end space-x-3 pt-3 border-t border-neutral-100">
                <button
                  type="button"
                  onClick={() => setIsPartnerAcceptModalOpen(false)}
                  className="px-4 py-2.5 bg-neutral-100 hover:bg-neutral-200 text-neutral-700 text-xs font-bold rounded-xl transition-all cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={activating}
                  onClick={async () => {
                    setActivating(true);
                    try {
                      const res = await activatePartnerProgram(user);
                      if (onUserUpdate) {
                        onUserUpdate(res.user);
                      }
                      setIsPartnerAcceptModalOpen(false);
                      if (pendingActionAfterAccept) {
                        pendingActionAfterAccept();
                        setPendingActionAfterAccept(null);
                      }
                      await loadData(true);
                    } catch (err) {
                      console.error("Error activating partner program:", err);
                    } finally {
                      setActivating(false);
                    }
                  }}
                  className="px-5 py-2.5 bg-purple-600 hover:bg-purple-700 text-white text-xs font-black rounded-xl transition-all shadow-md cursor-pointer flex items-center space-x-2 active:scale-95"
                >
                  {activating ? (
                    <RefreshCw className="w-4 h-4 animate-spin" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4" />
                  )}
                  <span>Aceitar e tornar-me parceiro</span>
                </button>
              </div>
            </div>
          </div>
        </PortalModal>
      )}
    </div>
  );
}
