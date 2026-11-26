import { useState, useEffect, useMemo } from "react";
import { User, ReferralItem, RewardItem, WithdrawalItem, PartnerConversionItem } from "../types";
import { db, getDocsWithTimeout, ensureFirebaseAuth } from "../firebase";
import { collection, onSnapshot, addDoc } from "@/app/shims/firestore";
import {
  Clock,
  CheckCircle2,
  Search,
  Globe,
  Award,
  Copy,
  Check,
  Share2,
  XCircle,
  X as XIcon,
  Wallet,
  ShieldCheck,
  Users,
  ArrowUpRight,
  ArrowLeftRight,
  HelpCircle,
  Activity,
  FileText,
  UserCheck,
  ExternalLink,
  Eye,
} from "lucide-react";
import { safeFormatDate, safeFormatDateTime } from "../lib/dateUtils";
import {
  getGuaranteedPartnerCode,
  approvePartnerWithdrawal,
  rejectPartnerWithdrawal,
  computeAdminVaultMetrics,
} from "../services/partnerService";
import { deduplicateUsers } from "../lib/stringUtils";
import {
  platformWithdrawalMethods,
  platformWithdrawalPlaceholder,
} from "../lib/withdrawalMethods";
import PortalModal from "./PortalModal";

interface AdminPartnerProgramTabProps {
  user: User;
}

// OFFICIAL CUTOFF DATE FOR NEW CASH REGISTER ACCOUNTING
// Payments before this date belong to "Histórico Anterior" and DO NOT impact the new Caixa.
export const NEW_PROGRAM_START_DATE = "2026-09-14T00:00:00.000Z";

export function isNewProgramReceipt(receipt: any): boolean {
  if (!receipt) return false;
  if (receipt.isNewProgramMovement === true) return true;
  if (receipt.isHistorical === true) return false;

  const timestamp = receipt.timestamp || receipt.createdAt;
  if (!timestamp) return false;

  const recTime = new Date(timestamp).getTime();
  const startTime = new Date(NEW_PROGRAM_START_DATE).getTime();

  return !isNaN(recTime) && recTime >= startTime;
}

// Full phone number helper
function formatFullPhone(phone: string | undefined | null): string {
  if (!phone) return "Sem telefone";
  return String(phone).trim();
}

// Calculate financial metrics for NEW CASH REGISTER

export default function AdminPartnerProgramTab({ user }: AdminPartnerProgramTabProps) {
  const [loading, setLoading] = useState(true);

  // Data states
  const [allUsers, setAllUsers] = useState<User[]>([]);
  const [referrals, setReferrals] = useState<ReferralItem[]>([]);
  const [rewards, setRewards] = useState<RewardItem[]>([]);
  const [withdrawals, setWithdrawals] = useState<WithdrawalItem[]>([]);
  const [conversions, setConversions] = useState<PartnerConversionItem[]>([]);
  const [receipts, setReceipts] = useState<any[]>([]);

  // Filter & Navigation states
  const [platformWithdrawals, setPlatformWithdrawals] = useState<any[]>([]);
  const [pwOpen, setPwOpen] = useState(false);
  const [pwCurrency, setPwCurrency] = useState<"MZN" | "BRL">("MZN");
  const [pwAmount, setPwAmount] = useState("");
  const [pwMethod, setPwMethod] = useState("M-Pesa");
  const [pwDest, setPwDest] = useState("");
  const [pwHolder, setPwHolder] = useState("");
  const [pwBusy, setPwBusy] = useState(false);
  const [pwError, setPwError] = useState("");
  const [countryFilter, setCountryFilter] = useState<"ALL" | "MZ" | "BR">("ALL");
  const [activeTab, setActiveTab] = useState<
    | "partners"
    | "referrals"
    | "subscriptions"
    | "rewards"
    | "withdrawals"
    | "conversions"
    | "movements"
  >("partners");
  const [selectedPartnerUser, setSelectedPartnerUser] = useState<User | null>(null);
  const [partnerModalSubTab, setPartnerModalSubTab] = useState<
    "referrals" | "rewards" | "withdrawals"
  >("referrals");
  const [partnerSearch, setPartnerSearch] = useState("");

  // General Search
  const [searchTerm, setSearchTerm] = useState("");

  // Local state for copy/share
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedApp, setCopiedApp] = useState(false);

  // Dedicated withdrawal approval/rejection state
  const [withdrawalStatusFilter, setWithdrawalStatusFilter] = useState<
    "ALL" | "em_processamento" | "pago" | "rejeitado"
  >("ALL");
  const [confirmApproveWithdrawal, setConfirmApproveWithdrawal] = useState<WithdrawalItem | null>(
    null,
  );
  const [rejectWithdrawalModal, setRejectWithdrawalModal] = useState<WithdrawalItem | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [actionFeedback, setActionFeedback] = useState<{
    message: string;
    type: "success" | "error";
  } | null>(null);

  useEffect(() => {
    if (actionFeedback) {
      const timer = setTimeout(() => setActionFeedback(null), 5000);
      return () => clearTimeout(timer);
    }
  }, [actionFeedback]);

  useEffect(() => {
    let active = true;
    setLoading(true);

    const unsubs: (() => void)[] = [];

    async function loadData() {
      try {
        await ensureFirebaseAuth();
        if (!active) return;

        // Eager parallel fetch for immediate UI population on Cloudflare / web
        const [usersSnap, refsSnap, rewsSnap, withsSnap, recsSnap, convsSnap] = await Promise.all([
          getDocsWithTimeout(collection(db, "users"), 12000).catch(() => null),
          getDocsWithTimeout(collection(db, "referrals"), 12000).catch(() => null),
          getDocsWithTimeout(collection(db, "rewards"), 12000).catch(() => null),
          getDocsWithTimeout(collection(db, "withdrawals"), 12000).catch(() => null),
          getDocsWithTimeout(collection(db, "receipts"), 12000).catch(() => null),
          getDocsWithTimeout(collection(db, "partner_conversions"), 12000).catch(() => null),
        ]);

        if (active) {
          if (usersSnap && usersSnap.docs && usersSnap.docs.length > 0) {
            setAllUsers(
              deduplicateUsers(
                usersSnap.docs.map(
                  (d: any) => ({ ...d.data(), id: d.id, firebaseUid: d.id }) as unknown as User,
                ),
              ),
            );
          }
          if (refsSnap && refsSnap.docs && refsSnap.docs.length > 0) {
            setReferrals(refsSnap.docs.map((d: any) => d.data() as ReferralItem));
          }
          if (rewsSnap && rewsSnap.docs && rewsSnap.docs.length > 0) {
            setRewards(rewsSnap.docs.map((d: any) => d.data() as RewardItem));
          }
          if (withsSnap && withsSnap.docs) {
            setWithdrawals(
              withsSnap.docs.map((d: any) => ({ id: d.id, ...d.data() }) as WithdrawalItem),
            );
          }
          if (recsSnap && recsSnap.docs && recsSnap.docs.length > 0) {
            setReceipts(recsSnap.docs.map((d: any) => ({ id: d.id, ...d.data() })));
          }
          if (convsSnap && convsSnap.docs && convsSnap.docs.length > 0) {
            setConversions(
              convsSnap.docs.map((d: any) => ({ id: d.id, ...d.data() }) as PartnerConversionItem),
            );
          }
          setLoading(false);
        }

        if (!active) return;

        // Real-time subscriptions for ongoing updates
        const unsubUsers = onSnapshot(
          collection(db, "users"),
          (snap) => {
            if (!active) return;
            const usersData: User[] = [];
            snap.forEach((d: any) => {
              usersData.push({ ...d.data(), id: d.id, firebaseUid: d.id } as unknown as User);
            });
            if (usersData.length > 0) setAllUsers(deduplicateUsers(usersData));
            setLoading(false);
          },
          (err) => console.warn("Partner users snapshot error:", err),
        );
        unsubs.push(unsubUsers);

        const unsubReferrals = onSnapshot(
          collection(db, "referrals"),
          (snap) => {
            if (!active) return;
            const refs: ReferralItem[] = [];
            snap.forEach((d) => {
              refs.push(d.data() as ReferralItem);
            });
            setReferrals(refs);
          },
          (err) => console.warn("Partner referrals snapshot error:", err),
        );
        unsubs.push(unsubReferrals);

        const unsubRewards = onSnapshot(
          collection(db, "rewards"),
          (snap) => {
            if (!active) return;
            const rews: RewardItem[] = [];
            snap.forEach((d) => {
              rews.push(d.data() as RewardItem);
            });
            setRewards(rews);
          },
          (err) => console.warn("Partner rewards snapshot error:", err),
        );
        unsubs.push(unsubRewards);

        const unsubWithdrawals = onSnapshot(
          collection(db, "withdrawals"),
          (snap) => {
            if (!active) return;
            const withs: WithdrawalItem[] = [];
            snap.forEach((d) => {
              withs.push({ id: d.id, ...d.data() } as WithdrawalItem);
            });
            setWithdrawals(withs);
          },
          (err) => console.warn("Partner withdrawals snapshot error:", err),
        );
        unsubs.push(unsubWithdrawals);

        const unsubReceipts = onSnapshot(
          collection(db, "receipts"),
          (snap) => {
            if (!active) return;
            const recs: any[] = [];
            snap.forEach((d) => {
              recs.push({ id: d.id, ...d.data() });
            });
            setReceipts(recs);
          },
          (err) => console.warn("Partner receipts snapshot error:", err),
        );
        unsubs.push(unsubReceipts);

        const unsubConversions = onSnapshot(
          collection(db, "partner_conversions"),
          (snap) => {
            if (!active) return;
            const convs: PartnerConversionItem[] = [];
            snap.forEach((d) => {
              convs.push({ id: d.id, ...d.data() } as PartnerConversionItem);
            });
            if (convs.length > 0) setConversions(convs);
          },
          (err) => console.warn("Partner conversions snapshot error:", err),
        );
        unsubs.push(unsubConversions);

        const unsubPlatformW = onSnapshot(
          collection(db, "platform_withdrawals"),
          (snap) => {
            if (!active) return;
            const list: any[] = [];
            snap.forEach((d) => list.push({ id: d.id, ...d.data() }));
            list.sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")));
            setPlatformWithdrawals(list);
          },
          (err) => console.warn("Platform withdrawals snapshot error:", err),
        );
        unsubs.push(unsubPlatformW);
      } catch (err) {
        console.warn("Error during partner program admin init:", err);
        if (active) setLoading(false);
      }
    }

    loadData();

    return () => {
      active = false;
      unsubs.forEach((u) => {
        try {
          u();
        } catch (e) {}
      });
    };
  }, []);

  const adminPartnerCode = getGuaranteedPartnerCode(user);
  const baseUrl = typeof window !== "undefined" ? window.location.origin : "https://minhabanca.app";
  const adminPartnerLink = `${baseUrl}?ref=${adminPartnerCode}`;
  const officialAppLink = `${baseUrl}/register`;

  const handleCopyCode = () => {
    navigator.clipboard.writeText(adminPartnerCode);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 2000);
  };

  const handleCopyLink = () => {
    navigator.clipboard.writeText(adminPartnerLink);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  };

  const handleCopyApp = () => {
    navigator.clipboard.writeText(officialAppLink);
    setCopiedApp(true);
    setTimeout(() => setCopiedApp(false), 2000);
  };

  // Processing withdrawal
  const [processingId, setProcessingId] = useState<string | null>(null);

  const handleApproveWithdrawal = (wId: string) => {
    const targetW = withdrawals.find((w) => w.id === wId);
    if (!targetW) return;

    // Idempotency check: if already approved/paid, abort immediately
    if (targetW.status === "pago") {
      setActionFeedback({
        message: "Este saque já foi aprovado e pago anteriormente.",
        type: "error",
      });
      return;
    }

    setConfirmApproveWithdrawal(targetW);
  };

  const handleConfirmApproval = async () => {
    if (!confirmApproveWithdrawal) return;
    const targetW = confirmApproveWithdrawal;
    setProcessingId(targetW.id);
    try {
      const res = await approvePartnerWithdrawal(targetW.id, user);
      if (res.success) {
        setWithdrawals((prev) =>
          prev.map((w) =>
            w.id === targetW.id
              ? {
                  ...w,
                  status: "pago",
                  processedAt: new Date().toISOString(),
                  paidAt: new Date().toISOString(),
                }
              : w,
          ),
        );
        setActionFeedback({ message: res.message, type: "success" });
        setConfirmApproveWithdrawal(null);
      } else {
        setActionFeedback({ message: res.message, type: "error" });
      }
    } catch (err: any) {
      console.error(err);
      setActionFeedback({ message: err?.message || "Erro ao aprovar saque.", type: "error" });
    } finally {
      setProcessingId(null);
    }
  };

  const handleRejectWithdrawal = (wId: string) => {
    const targetW = withdrawals.find((w) => w.id === wId);
    if (!targetW) return;

    if (targetW.status === "pago") {
      setActionFeedback({
        message: "Este saque já foi pago e não pode ser rejeitado.",
        type: "error",
      });
      return;
    }

    setRejectReason("");
    setRejectWithdrawalModal(targetW);
  };

  const handleConfirmRejection = async () => {
    if (!rejectWithdrawalModal) return;
    const targetW = rejectWithdrawalModal;
    const reasonToUse =
      rejectReason.trim() || "Dados de pagamento inconsistentes ou rejeitado pelo administrador.";
    setProcessingId(targetW.id);
    try {
      const res = await rejectPartnerWithdrawal(targetW.id, reasonToUse, user);
      if (res.success) {
        setWithdrawals((prev) =>
          prev.map((w) =>
            w.id === targetW.id
              ? {
                  ...w,
                  status: "rejeitado",
                  notes: reasonToUse,
                  processedAt: new Date().toISOString(),
                }
              : w,
          ),
        );
        setActionFeedback({ message: res.message, type: "success" });
        setRejectWithdrawalModal(null);
        setRejectReason("");
      } else {
        setActionFeedback({ message: res.message, type: "error" });
      }
    } catch (err: any) {
      console.error(err);
      setActionFeedback({ message: err?.message || "Erro ao rejeitar saque.", type: "error" });
    } finally {
      setProcessingId(null);
    }
  };

  // Country filtering logic
  const isBRData = (type: string, item: any) => {
    if (!item) return false;
    if (type === "user") return item.country === "BR";
    if (type === "referral")
      return (
        item.referredCountry === "BR" ||
        item.paymentCurrency === "BRL" ||
        item.paymentCurrency === "R$"
      );
    if (type === "reward" || type === "withdrawal") {
      const code = (item.currencyCode || item.currency || "").toString().toUpperCase().trim();
      return (
        code === "BRL" ||
        code === "R$" ||
        code === "REAL" ||
        code === "REAIS" ||
        item.partnerCountry === "BR"
      );
    }
    return false;
  };

  const fUsers = allUsers.filter(
    (u: User) =>
      countryFilter === "ALL" ||
      (countryFilter === "BR" ? isBRData("user", u) : !isBRData("user", u)),
  );
  const fReferrals = referrals.filter(
    (r: ReferralItem) =>
      countryFilter === "ALL" ||
      (countryFilter === "BR" ? isBRData("referral", r) : !isBRData("referral", r)),
  );
  const fRewards = rewards.filter(
    (r: RewardItem) =>
      countryFilter === "ALL" ||
      (countryFilter === "BR" ? isBRData("reward", r) : !isBRData("reward", r)),
  );
  const fWithdrawals = withdrawals.filter(
    (w: WithdrawalItem) =>
      countryFilter === "ALL" ||
      (countryFilter === "BR" ? isBRData("withdrawal", w) : !isBRData("withdrawal", w)),
  );

  // Filter list of partners ONLY (users who explicitly accepted partner program OR generated referrals/rewards)
  const partnerUsers = useMemo(() => {
    return fUsers.filter((u) => {
      const hasAccepted = u.isPartner === true || Boolean(u.partnerActivatedAt);
      const userIds = new Set([u.firebaseUid, u.id, (u as any).uid].filter(Boolean).map(String));
      const hasActivity =
        fReferrals.some((r) =>
          userIds.has(String(r.partnerUid || (r as any).partnerId || (r as any).uid)),
        ) ||
        fRewards.some((r) =>
          userIds.has(String(r.partnerUid || (r as any).partnerId || (r as any).uid)),
        );
      return hasAccepted || hasActivity;
    });
  }, [fUsers, fReferrals, fRewards]);

  const filteredPartnersList = useMemo(() => {
    if (!partnerSearch.trim()) return partnerUsers;
    const q = partnerSearch.toLowerCase().trim();
    return partnerUsers.filter((p) => {
      const name = (p.fullName || p.shopName || (p as any).name || "").toLowerCase();
      const phone = (p.phone || "").toLowerCase();
      const code = (p.partnerCode || "").toLowerCase();
      return name.includes(q) || phone.includes(q) || code.includes(q);
    });
  }, [partnerUsers, partnerSearch]);

  const searchedRewards = useMemo(() => {
    if (!searchTerm.trim()) return fRewards;
    const q = searchTerm.toLowerCase().trim();
    return fRewards.filter(
      (r) =>
        (r.partnerCode || "").toLowerCase().includes(q) ||
        (r.referredName || "").toLowerCase().includes(q) ||
        ((r as any).partnerName || "").toLowerCase().includes(q),
    );
  }, [fRewards, searchTerm]);

  const searchedWithdrawals = useMemo(() => {
    let list = fWithdrawals;
    if (withdrawalStatusFilter === "em_processamento") {
      list = list.filter(
        (w) =>
          w.status === "em_processamento" || w.status === "pendente" || w.status === "solicitado",
      );
    } else if (withdrawalStatusFilter === "pago") {
      list = list.filter((w) => w.status === "pago");
    } else if (withdrawalStatusFilter === "rejeitado") {
      list = list.filter((w) => w.status === "rejeitado");
    }

    if (!searchTerm.trim()) return list;
    const q = searchTerm.toLowerCase().trim();
    return list.filter(
      (w) =>
        (w.partnerName || "").toLowerCase().includes(q) ||
        (w.partnerPhone || "").toLowerCase().includes(q) ||
        (w.partnerCode || "").toLowerCase().includes(q) ||
        (w.id || "").toLowerCase().includes(q),
    );
  }, [fWithdrawals, withdrawalStatusFilter, searchTerm]);

  const pendingWithdrawalsCount = useMemo(() => {
    return fWithdrawals.filter(
      (w) =>
        w.status === "em_processamento" || w.status === "pendente" || w.status === "solicitado",
    ).length;
  }, [fWithdrawals]);

  const paidWithdrawalsCount = useMemo(() => {
    return fWithdrawals.filter((w) => w.status === "pago").length;
  }, [fWithdrawals]);

  const rejectedWithdrawalsCount = useMemo(() => {
    return fWithdrawals.filter((w) => w.status === "rejeitado").length;
  }, [fWithdrawals]);

  // Operational stats
  const totalPartners = partnerUsers.length;
  const totalReferrals = fReferrals.length;

  // Compute financial metrics per country (Separate Vaults for MZN and BRL)
  const mzStats = computeAdminVaultMetrics("MZ", receipts, rewards, withdrawals, conversions, undefined, undefined, platformWithdrawals);
  const brStats = computeAdminVaultMetrics("BR", receipts, rewards, withdrawals, conversions, undefined, undefined, platformWithdrawals);
  const pwAvailable = pwCurrency === "MZN" ? mzStats.parteDaPlataforma : brStats.parteDaPlataforma;
  const pwMethods = platformWithdrawalMethods(pwCurrency);
  const submitPlatformWithdrawal = async () => {
    setPwError("");
    const val = Math.round(parseFloat(pwAmount.replace(",", ".")) * 100) / 100;
    if (!val || val <= 0) return setPwError("Indique um valor maior que zero.");
    if (val > pwAvailable) return setPwError("Valor superior à Parte da Plataforma disponível.");
    if (!pwDest.trim()) return setPwError("Indique os dados de destino.");
    setPwBusy(true);
    try {
      await addDoc(collection(db, "platform_withdrawals"), {
        amount: val,
        currency: pwCurrency,
        method: pwMethod,
        destination: pwDest.trim(),
        holderName: pwHolder.trim(),
        fee: 0,
        status: "pago",
        createdAt: new Date().toISOString(),
        adminUid: (user as any)?.firebaseUid || (user as any)?.uid || "",
      });
      setPwOpen(false);
      setPwAmount("");
      setPwDest("");
      setPwHolder("");
    } catch (e: any) {
      setPwError(e?.message || "Não foi possível registar o saque.");
    } finally {
      setPwBusy(false);
    }
  };

  // Currency rendering helper
  const renderAmount = (mzVal: number, brVal: number, filter: "ALL" | "MZ" | "BR") => {
    if (filter === "MZ") {
      return (
        <span className="font-mono font-black text-emerald-900">
          {mzVal.toLocaleString("pt-PT")} MT
        </span>
      );
    }
    if (filter === "BR") {
      return (
        <span className="font-mono font-black text-blue-900">
          R$ {brVal.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
        </span>
      );
    }
    return (
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="inline-flex items-center text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded-md text-xs font-black border border-emerald-200/80">
          🇲🇿 {mzVal.toLocaleString("pt-PT")} MT
        </span>
        <span className="inline-flex items-center text-blue-800 bg-blue-50 px-2 py-0.5 rounded-md text-xs font-black border border-blue-200/80">
          🇧🇷 R${" "}
          {brVal.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
        </span>
      </div>
    );
  };

  const renderHeroHeadline = (mzVal: number, brVal: number, filter: "ALL" | "MZ" | "BR") => {
    if (filter === "MZ") {
      return (
        <div className="text-3xl md:text-4xl font-black text-white tracking-tight font-mono">
          {mzVal.toLocaleString("pt-PT")}{" "}
          <span className="text-base font-bold text-neutral-400">MT</span>
        </div>
      );
    }
    if (filter === "BR") {
      return (
        <div className="text-3xl md:text-4xl font-black text-white tracking-tight font-mono">
          <span className="text-base font-bold text-neutral-400">R$</span>{" "}
          {brVal.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
        </div>
      );
    }
    return (
      <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4 font-mono">
        <div className="text-2xl md:text-3xl font-black text-emerald-400 bg-emerald-950/80 px-3 py-1.5 rounded-xl border border-emerald-500/30 inline-flex items-center space-x-2">
          <span className="text-sm">🇲🇿</span>
          <span>
            {mzVal.toLocaleString("pt-PT")} <span className="text-xs font-bold opacity-80">MT</span>
          </span>
        </div>
        <div className="text-2xl md:text-3xl font-black text-blue-400 bg-blue-950/80 px-3 py-1.5 rounded-xl border border-blue-500/30 inline-flex items-center space-x-2">
          <span className="text-sm">🇧🇷</span>
          <span>
            <span className="text-xs font-bold opacity-80">R$</span>{" "}
            {brVal.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </span>
        </div>
      </div>
    );
  };

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center p-12 text-neutral-400">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-[#F97316] mb-4"></div>
        <p className="text-sm">A carregar gestão geral do programa de parceiros...</p>
      </div>
    );
  }

  return (
    <div className="space-y-8 max-w-7xl mx-auto pb-20 animate-fade-in">
      {/* 1. SEÇÃO PRINCIPAL (TOPO): GESTÃO GERAL DA CAIXA */}
      <div className="bg-gradient-to-br from-neutral-900 via-neutral-900 to-neutral-800 rounded-3xl p-6 md:p-8 text-white shadow-xl relative overflow-hidden border border-neutral-800 space-y-6">
        <div className="relative z-10 space-y-6">
          {/* Header */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-6 border-b border-neutral-800 pb-6">
            <div className="space-y-2">
              <div className="inline-flex items-center space-x-2 px-3 py-1 rounded-full bg-orange-500/20 border border-orange-500/30 text-orange-300 text-xs font-black uppercase tracking-wider">
                <Award className="w-3.5 h-3.5" />
                <span>Gestão Geral da Caixa — Contabilidade em Tempo Real</span>
              </div>
              <h1 className="text-2xl md:text-3xl font-black tracking-tight leading-tight">
                Contabilidade da Caixa do{" "}
                <span className="text-[#F97316]">Programa de Parceiros</span>
              </h1>
              <p className="text-xs md:text-sm text-neutral-300 leading-relaxed max-w-3xl">
                Contabilidade financeira em tempo real da plataforma. Exibe os indicadores
                financeiros oficiais das novas assinaturas e renovações. Assinaturas anteriores a
                14/09/2026 pertencem ao histórico e não contaminam este caixa.
              </p>
            </div>

            {/* Country Selector Inside Caixa */}
            <div className="bg-neutral-800/90 p-3 rounded-2xl border border-neutral-700/80 shrink-0 space-y-2">
              <div className="text-[10px] font-bold text-neutral-400 uppercase tracking-wider flex items-center space-x-1.5">
                <Globe className="w-3.5 h-3.5 text-[#F97316]" />
                <span>Selecione a Moeda/País:</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <button
                  onClick={() => setCountryFilter("ALL")}
                  className={`px-3 py-1.5 text-xs font-bold rounded-xl transition-all cursor-pointer ${
                    countryFilter === "ALL"
                      ? "bg-[#F97316] text-white shadow-sm"
                      : "text-neutral-300 hover:bg-neutral-700/60"
                  }`}
                >
                  🌐 Todas
                </button>
                <button
                  onClick={() => setCountryFilter("MZ")}
                  className={`px-3 py-1.5 text-xs font-bold rounded-xl transition-all cursor-pointer ${
                    countryFilter === "MZ"
                      ? "bg-emerald-600 text-white shadow-sm"
                      : "text-neutral-300 hover:bg-neutral-700/60"
                  }`}
                >
                  🇲🇿 MT
                </button>
                <button
                  onClick={() => setCountryFilter("BR")}
                  className={`px-3 py-1.5 text-xs font-bold rounded-xl transition-all cursor-pointer ${
                    countryFilter === "BR"
                      ? "bg-blue-600 text-white shadow-sm"
                      : "text-neutral-300 hover:bg-neutral-700/60"
                  }`}
                >
                  🇧🇷 R$
                </button>
              </div>
            </div>
          </div>

          {/* Saldo da Caixa Headline Card */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* CARD 1: SALDO DA CAIXA */}
            <div className="lg:col-span-1 bg-neutral-800/90 border border-neutral-700/90 rounded-2xl p-6 space-y-4 relative overflow-hidden flex flex-col justify-between">
              <div className="space-y-2">
                <div className="flex items-center justify-between text-emerald-400">
                  <span className="text-xs font-black uppercase tracking-wider flex items-center space-x-1.5">
                    <Wallet className="w-4 h-4" />
                    <span>Saldo da Caixa</span>
                  </span>
                  <span className="text-[10px] font-mono bg-emerald-950/80 text-emerald-400 border border-emerald-500/30 px-2 py-0.5 rounded-full">
                    Entradas - Saques Pagos
                  </span>
                </div>
                <div className="pt-2">
                  {renderHeroHeadline(mzStats.saldoDaCaixa, brStats.saldoDaCaixa, countryFilter)}
                </div>
              </div>
              <p className="text-[11px] text-neutral-400 leading-relaxed pt-2 border-t border-neutral-700/60">
                Valor bruto arrecadado com as novas assinaturas e renovações do programa,
                descontando unicamente os saques já pagos.
              </p>
            </div>

            {/* CARD 2: PARTE DA PLATAFORMA */}
            <div className="bg-emerald-950/40 border border-emerald-500/40 rounded-2xl p-6 space-y-3 relative overflow-hidden flex flex-col justify-between">
              <div className="space-y-2">
                <div className="flex items-center justify-between text-emerald-400">
                  <span className="text-xs font-black uppercase tracking-wider flex items-center space-x-1.5">
                    <ShieldCheck className="w-4 h-4" />
                    <span>Parte da Plataforma</span>
                  </span>
                  <span className="text-[10px] font-mono bg-emerald-900/60 text-emerald-300 border border-emerald-500/30 px-2.5 py-0.5 rounded-full font-bold">
                    Lucro Líquido Real
                  </span>
                </div>
                <div className="text-2xl md:text-3xl font-black text-white pt-2">
                  {renderAmount(
                    mzStats.parteDaPlataforma,
                    brStats.parteDaPlataforma,
                    countryFilter,
                  )}
                </div>
              </div>
              <p className="text-[11px] text-emerald-200/70 leading-relaxed pt-2 border-t border-emerald-500/20">
                A receita líquida desimpedida pertencente à plataforma após reservar a provisão de
                todas as comissões dos parceiros.
              </p>
              <button
                type="button"
                onClick={() => {
                  setPwCurrency(countryFilter === "BR" ? "BRL" : "MZN");
                  setPwMethod(countryFilter === "BR" ? "PIX" : "M-Pesa");
                  setPwError("");
                  setPwOpen(true);
                }}
                className="w-full mt-2 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-sm font-black shadow-md active:scale-95 transition-all cursor-pointer"
              >
                Sacar lucro da plataforma
              </button>
              {platformWithdrawals.length > 0 && (
                <div className="mt-2 space-y-1 max-h-40 overflow-auto">
                  <p className="text-[10px] font-black uppercase text-emerald-300">Histórico de saques da plataforma</p>
                  {platformWithdrawals.slice(0, 20).map((w) => (
                    <div key={w.id} className="flex justify-between text-[11px] text-emerald-100/90 border-b border-emerald-500/10 py-1">
                      <span>{safeFormatDateTime(w.createdAt)} · {w.method}</span>
                      <span className="font-mono font-bold">{w.currency === "BRL" ? "R$" : "MT"} {Number(w.amount).toFixed(2)}</span>
                    </div>
                  ))}
                </div>
              )}
              {pwOpen && (
                <PortalModal>
                  <div className="fixed inset-0 z-[9999] bg-black/60 flex items-center justify-center p-4" onClick={() => setPwOpen(false)}>
                  <div onClick={(e) => e.stopPropagation()} className="bg-white text-neutral-900 rounded-2xl p-5 space-y-3 w-full max-w-md">
                    <h3 className="text-lg font-black">Saque do lucro da plataforma</h3>
                    <p className="text-xs text-neutral-500">Sem valor mínimo e sem taxas. Não afeta o valor dos parceiros.</p>
                    <div className="flex gap-2">
                      {(["MZN", "BRL"] as const).map((c) => (
                        <button key={c} type="button" onClick={() => { setPwCurrency(c); setPwMethod(c === "MZN" ? "M-Pesa" : "PIX"); }} className={`flex-1 py-2 rounded-lg text-xs font-black ${pwCurrency === c ? "bg-emerald-600 text-white" : "bg-neutral-100"}`}>
                          {c === "MZN" ? "🇲🇿 MT" : "🇧🇷 R$"}
                        </button>
                      ))}
                    </div>
                    <p className="text-xs">Disponível: <strong>{pwCurrency === "BRL" ? "R$" : "MT"} {pwAvailable.toFixed(2)}</strong></p>
                    <input inputMode="decimal" value={pwAmount} onChange={(e) => setPwAmount(e.target.value)} placeholder="Valor" className="w-full border rounded-lg px-3 py-2 text-sm" />
                    <button type="button" onClick={() => setPwAmount(String(pwAvailable))} className="text-xs font-bold text-emerald-700 underline">Usar valor total</button>
                    <select value={pwMethod} onChange={(e) => setPwMethod(e.target.value)} className="w-full border rounded-lg px-3 py-2 text-sm">
                      {pwMethods.map((m) => <option key={m}>{m}</option>)}
                    </select>
                    <input value={pwDest} onChange={(e) => setPwDest(e.target.value)} placeholder={platformWithdrawalPlaceholder(pwCurrency, pwMethod)} className="w-full border rounded-lg px-3 py-2 text-sm" />
                    <input value={pwHolder} onChange={(e) => setPwHolder(e.target.value)} placeholder="Nome do titular (opcional)" className="w-full border rounded-lg px-3 py-2 text-sm" />
                    {pwError && <p className="text-xs text-red-600 font-bold">{pwError}</p>}
                    <div className="flex gap-2">
                      <button type="button" onClick={() => setPwOpen(false)} className="flex-1 py-2.5 rounded-xl bg-neutral-100 text-sm font-bold">Cancelar</button>
                      <button type="button" disabled={pwBusy} onClick={submitPlatformWithdrawal} className="flex-1 py-2.5 rounded-xl bg-emerald-600 text-white text-sm font-black disabled:opacity-60">{pwBusy ? "A registar..." : "Confirmar saque"}</button>
                    </div>
                  </div>
                  </div>
                </PortalModal>
              )}
            </div>

            {/* CARD 3: PERTENCE AOS PARCEIROS */}
            <div className="bg-amber-950/40 border border-amber-500/40 rounded-2xl p-6 space-y-3 relative overflow-hidden flex flex-col justify-between">
              <div className="space-y-2">
                <div className="flex items-center justify-between text-amber-400">
                  <span className="text-xs font-black uppercase tracking-wider flex items-center space-x-1.5">
                    <Users className="w-4 h-4" />
                    <span>Pertence aos Parceiros</span>
                  </span>
                  <span className="text-[10px] font-mono bg-amber-900/60 text-amber-300 border border-amber-500/30 px-2.5 py-0.5 rounded-full font-bold">
                    Provisão Reservada
                  </span>
                </div>
                <div className="text-2xl md:text-3xl font-black text-white pt-2">
                  {renderAmount(
                    mzStats.pertenceAosParceiros,
                    brStats.pertenceAosParceiros,
                    countryFilter,
                  )}
                </div>
              </div>
              <p className="text-[11px] text-amber-200/70 leading-relaxed pt-2 border-t border-amber-500/20">
                Soma reservada das comissões pendentes (24h), saldos disponíveis para saque e
                solicitações em processamento.
              </p>
            </div>
          </div>

          {/* INDICADORES SECUNDÁRIOS DE CONTROLE */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 pt-2">
            {/* COMISSÕES PENDENTES 24H */}
            <div className="p-4 bg-amber-900/20 border border-amber-500/30 rounded-2xl space-y-1.5">
              <div className="flex items-center justify-between text-amber-300">
                <span className="text-[10px] font-black uppercase tracking-wider">
                  Comissões Pendentes (24h)
                </span>
                <Clock className="w-3.5 h-3.5 text-amber-400" />
              </div>
              <div className="text-lg font-black text-white">
                {renderAmount(mzStats.commPending24h, brStats.commPending24h, countryFilter)}
              </div>
              <p className="text-[10px] text-amber-200/60">
                Comissões em janela de retenção de segurança de 24h.
              </p>
            </div>

            {/* SALDO DISPONÍVEL DOS PARCEIROS */}
            <div className="p-4 bg-blue-900/20 border border-blue-500/30 rounded-2xl space-y-1.5">
              <div className="flex items-center justify-between text-blue-300">
                <span className="text-[10px] font-black uppercase tracking-wider">
                  Saldo Disponível dos Parceiros
                </span>
                <CheckCircle2 className="w-3.5 h-3.5 text-blue-400" />
              </div>
              <div className="text-lg font-black text-white">
                {renderAmount(
                  mzStats.saldoDisponivelParceiros,
                  brStats.saldoDisponivelParceiros,
                  countryFilter,
                )}
              </div>
              <p className="text-[10px] text-blue-200/60">
                Comissões liberadas acumuladas nas contas dos parceiros.
              </p>
            </div>

            {/* SAQUES EM PROCESSAMENTO 24H */}
            <div
              id="card-saques-em-processamento"
              onClick={() => {
                setActiveTab("withdrawals");
                setWithdrawalStatusFilter("em_processamento");
                setTimeout(() => {
                  const el = document.getElementById("admin-withdrawals-section");
                  if (el) el.scrollIntoView({ behavior: "smooth" });
                }, 100);
              }}
              className="p-4 bg-purple-900/20 border border-purple-500/30 hover:border-purple-400 rounded-2xl space-y-1.5 cursor-pointer transition-all hover:bg-purple-900/35 group"
              title="Clique para abrir directamente a lista de pedidos pendentes para pagamento"
            >
              <div className="flex items-center justify-between text-purple-300">
                <span className="text-[10px] font-black uppercase tracking-wider">
                  Saques em Processamento (24h)
                </span>
                <div className="p-1 rounded-lg bg-purple-500/20 group-hover:bg-purple-500/40 transition-colors">
                  <ArrowUpRight className="w-4 h-4 text-purple-300 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-transform" />
                </div>
              </div>
              <div className="text-lg font-black text-white">
                {renderAmount(
                  mzStats.saquesEmProcessamento,
                  brStats.saquesEmProcessamento,
                  countryFilter,
                )}
              </div>
              <div className="flex items-center justify-between text-[10px] text-purple-200/60 pt-0.5">
                <span>Total real pendente</span>
                <span className="text-purple-300 font-bold group-hover:underline">Processar →</span>
              </div>
            </div>

            {/* SAQUES EFECTIVAMENTE PAGOS */}
            <div className="p-4 bg-emerald-900/20 border border-emerald-500/30 rounded-2xl space-y-1.5">
              <div className="flex items-center justify-between text-emerald-300">
                <span className="text-[10px] font-black uppercase tracking-wider">
                  Saques Efectivamente Pagos
                </span>
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
              </div>
              <div className="text-lg font-black text-white">
                {renderAmount(
                  mzStats.paidWithdrawalsAmount,
                  brStats.paidWithdrawalsAmount,
                  countryFilter,
                )}
              </div>
              <p className="text-[10px] text-emerald-200/60">
                Total histórico transferido aos parceiros via M-Pesa, e-Mola ou Pix.
              </p>
            </div>
          </div>

          {/* GUARANTEE NOTICE */}
          <div className="p-4 bg-neutral-800/80 border border-neutral-700/80 rounded-2xl text-xs text-neutral-300 flex items-start space-x-3">
            <HelpCircle className="w-4 h-4 text-[#F97316] shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="font-bold text-white">Isolamento de Contabilidade do Novo Programa:</p>
              <p className="text-neutral-400 leading-relaxed">
                As assinaturas e pagamentos registados antes da implementação desta gestão do
                Programa de Parceiros constam integralmente no perfil e histórico das contas dos
                utilizadores, mas <strong className="text-neutral-200">NÃO contaminam</strong> a
                contabilidade desta nova Caixa. Apenas novas assinaturas e novas renovações
                movimentam esta nova estrutura financeira.
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* 2. SEÇÃO DE GESTÃO: ABAS DE CONTAS, PARCEIROS, INDICAÇÕES, ASSINATURAS, COMISSÕES, SAQUES E MOVIMENTAÇÕES */}
      <div className="space-y-4">
        {/* Navigation Tabs */}
        <div className="flex space-x-2 overflow-x-auto hide-scrollbar bg-orange-50/60 p-2 rounded-2xl border border-orange-200/80 shadow-2xs">
          {[
            {
              id: "partners",
              label: "Parceiros Registados",
              icon: UserCheck,
              count: totalPartners,
            },
            { id: "referrals", label: "Pessoas Convidadas", icon: Users, count: totalReferrals },
            {
              id: "subscriptions",
              label: "Assinaturas",
              icon: FileText,
              count: receipts.filter((r) => isNewProgramReceipt(r)).length,
            },
            { id: "rewards", label: "Comissões", icon: Award, count: fRewards.length },
            {
              id: "withdrawals",
              label: "Saques / Pedidos",
              icon: Wallet,
              count: fWithdrawals.length,
            },
            {
              id: "conversions",
              label: "Conversões de Moeda",
              icon: ArrowLeftRight,
              count: conversions.length,
            },
            { id: "movements", label: "Movimentações da Caixa", icon: Activity },
          ].map((t) => {
            const Icon = t.icon;
            const isActive = activeTab === t.id;
            return (
              <button
                key={t.id}
                onClick={() => setActiveTab(t.id as any)}
                className={`px-3.5 py-2.5 text-xs font-black rounded-xl transition-all cursor-pointer whitespace-nowrap flex items-center space-x-2 active:scale-95 ${
                  isActive
                    ? "bg-[#F97316] text-white border border-[#F97316] shadow-md"
                    : "bg-white text-neutral-700 border border-orange-200/85 hover:bg-orange-100/70 hover:text-[#F97316]"
                }`}
              >
                <Icon className={`w-3.5 h-3.5 ${isActive ? "text-white" : "text-[#F97316]"}`} />
                <span>{t.label}</span>
                {t.count !== undefined && (
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[9px] font-mono ${
                      isActive
                        ? "bg-white/25 text-white font-bold"
                        : "bg-orange-100 text-[#F97316] font-bold"
                    }`}
                  >
                    {t.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Tab Content Container */}
        <div className="bg-white rounded-2xl border border-neutral-200/80 shadow-sm min-h-[450px]">
          {/* ABA 1: PARCEIROS REGISTADOS */}
          {activeTab === "partners" && (
            <div className="p-6 space-y-6 animate-fade-in">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-neutral-100 pb-4">
                <div>
                  <h3 className="text-sm font-black text-neutral-800 uppercase tracking-wider flex items-center space-x-2">
                    <UserCheck className="w-4 h-4 text-[#F97316]" />
                    <span>Gestão de Parceiros Ativos</span>
                  </h3>
                  <p className="text-xs text-neutral-500 mt-1">
                    Lista exclusiva de utilizadores que ativaram o perfil de parceiro ou possuem
                    indicações/comissões no sistema.
                  </p>
                </div>

                <div className="relative max-w-xs w-full">
                  <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-3 top-3" />
                  <input
                    type="text"
                    placeholder="Buscar por parceiro, telefone ou código..."
                    value={partnerSearch}
                    onChange={(e) => setPartnerSearch(e.target.value)}
                    className="w-full pl-8 pr-3 py-2 text-xs bg-neutral-50 border border-neutral-200 rounded-xl focus:outline-none focus:ring-1 focus:ring-[#F97316]"
                  />
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-neutral-200 text-[10px] font-black uppercase text-neutral-400 tracking-wider">
                      <th className="pb-3 px-3">Parceiro</th>
                      <th className="pb-3 px-3">Código</th>
                      <th className="pb-3 px-3">País</th>
                      <th className="pb-3 px-3">Indicado Por</th>
                      <th className="pb-3 px-3 text-center">Indicações</th>
                      <th className="pb-3 px-3 text-right">Saldo Disponível</th>
                      <th className="pb-3 px-3 text-right">Comissões</th>
                      <th className="pb-3 px-3 text-right">Saques Pagos</th>
                      <th className="pb-3 px-3 text-center">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-100">
                    {filteredPartnersList.map((p: User, idx: number) => {
                      const pUid = p.firebaseUid || p.phone;
                      const pRefs = fReferrals.filter((r) => r.partnerUid === pUid);
                      const pRews = fRewards.filter(
                        (r) => r.partnerUid === pUid && r.status !== "cancelado",
                      );
                      const totalRew = pRews.reduce((sum, r) => sum + (r.rewardAmount || 0), 0);
                      const disp = pRews
                        .filter((r) => r.status === "disponivel")
                        .reduce((sum, r) => sum + (r.rewardAmount || 0), 0);
                      const paid = fWithdrawals
                        .filter((w) => w.partnerUid === pUid && w.status === "pago")
                        .reduce((sum, w) => sum + (w.amount || 0), 0);
                      const pCrr = p.country === "BR" ? "R$" : "MT";

                      // Find parent partner
                      const parentPartner = allUsers.find(
                        (u) =>
                          (p.referredByPartnerCode && u.partnerCode === p.referredByPartnerCode) ||
                          (p.referredByPartnerUid && u.firebaseUid === p.referredByPartnerUid) ||
                          referrals.some(
                            (r) =>
                              r.referredUid === p.firebaseUid && r.partnerUid === u.firebaseUid,
                          ),
                      );

                      return (
                        <tr
                          key={`partner-${p.firebaseUid || p.phone || idx}-${idx}`}
                          className="hover:bg-neutral-50/80 transition-colors"
                        >
                          <td className="py-3.5 px-3">
                            <div className="font-bold text-neutral-800">
                              {p.fullName || p.shopName || (p as any).name || "Parceiro"}
                            </div>
                            <div className="text-[10px] font-mono text-neutral-400">
                              {formatFullPhone(p.phone)}
                            </div>
                          </td>
                          <td className="py-3.5 px-3">
                            <span className="font-mono font-bold text-[#F97316] bg-orange-50 border border-orange-200 px-2 py-0.5 rounded-md text-[11px]">
                              {p.partnerCode || "Pendentes"}
                            </span>
                          </td>
                          <td className="py-3.5 px-3">
                            {p.country === "BR" ? "🇧🇷 Brasil" : "🇲🇿 Moçambique"}
                          </td>
                          <td className="py-3.5 px-3">
                            {parentPartner ? (
                              <div className="flex items-center space-x-1">
                                <div className="font-bold text-neutral-700 text-[11px]">
                                  {parentPartner.fullName || parentPartner.shopName}
                                </div>
                                <button
                                  onClick={() => setSelectedPartnerUser(parentPartner)}
                                  className="px-1.5 py-0.5 bg-orange-100 hover:bg-orange-200 text-[#F97316] font-bold text-[9px] rounded-md transition-all cursor-pointer flex items-center space-x-0.5"
                                  title="Ver perfil do parceiro indicador"
                                >
                                  <ExternalLink className="w-2.5 h-2.5" />
                                  <span>({parentPartner.partnerCode})</span>
                                </button>
                              </div>
                            ) : (
                              <span className="text-neutral-400 text-[11px]">Orgânico</span>
                            )}
                          </td>
                          <td className="py-3.5 px-3 text-center">
                            <span className="font-bold text-neutral-800 bg-neutral-100 px-2 py-0.5 rounded-full text-xs">
                              {pRefs.length}
                            </span>
                          </td>
                          <td className="py-3.5 px-3 text-right font-mono font-bold text-emerald-700">
                            {disp.toLocaleString()} {pCrr}
                          </td>
                          <td className="py-3.5 px-3 text-right font-mono font-bold text-blue-700">
                            {totalRew.toLocaleString()} {pCrr}
                          </td>
                          <td className="py-3.5 px-3 text-right font-mono font-bold text-purple-700">
                            {paid.toLocaleString()} {pCrr}
                          </td>
                          <td className="py-3.5 px-3 text-center">
                            <button
                              onClick={() => setSelectedPartnerUser(p)}
                              className="px-3 py-1.5 bg-neutral-900 hover:bg-black text-white font-bold text-[11px] rounded-xl shadow-xs transition-all cursor-pointer inline-flex items-center space-x-1"
                            >
                              <Eye className="w-3.5 h-3.5 text-[#F97316]" />
                              <span>Ver Gestão do Parceiro</span>
                            </button>
                          </td>
                        </tr>
                      );
                    })}

                    {filteredPartnersList.length === 0 && (
                      <tr>
                        <td colSpan={9} className="text-center py-8 text-neutral-400 text-xs">
                          Nenhum parceiro registado encontrado.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* ABA 3: PESSOAS CONVIDADAS (INDICAÇÕES) */}
          {activeTab === "referrals" && (
            <div className="p-6 space-y-4 animate-fade-in">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <h3 className="text-sm font-black text-neutral-800 uppercase tracking-wider">
                  Pessoas Convidadas (Indicações)
                </h3>
                <div className="relative max-w-xs w-full">
                  <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-3" />
                  <input
                    type="text"
                    placeholder="Buscar por convidado ou telefone..."
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    className="w-full pl-9 pr-4 py-2 text-xs bg-neutral-50 border border-neutral-200 rounded-xl focus:outline-none"
                  />
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-neutral-200 text-[10px] font-black uppercase text-neutral-400 tracking-wider">
                      <th className="pb-3 px-3">Convidado</th>
                      <th className="pb-3 px-3">Parceiro Indicador</th>
                      <th className="pb-3 px-3">Data do Convite</th>
                      <th className="pb-3 px-3 text-center">1ª Assinatura Paga</th>
                      <th className="pb-3 px-3">Elegibilidade</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-100">
                    {fReferrals
                      .filter(
                        (r) =>
                          !searchTerm ||
                          r.referredName?.toLowerCase().includes(searchTerm.toLowerCase()) ||
                          r.referredPhone?.includes(searchTerm),
                      )
                      .map((ref: ReferralItem, idx: number) => (
                        <tr
                          key={`ref-${ref.id || ref.referredUid || idx}-${idx}`}
                          className="hover:bg-neutral-50/80 transition-colors"
                        >
                          <td className="py-3 px-3">
                            <div className="font-bold text-neutral-800">
                              {ref.referredName || "Convidado"}
                            </div>
                            <div className="text-[10px] font-mono text-neutral-400">
                              {formatFullPhone(ref.referredPhone)}
                            </div>
                          </td>
                          <td className="py-3 px-3">
                            <span className="font-mono font-bold text-[#F97316]">
                              {ref.partnerCode}
                            </span>
                          </td>
                          <td className="py-3 px-3 text-neutral-500">
                            {safeFormatDate(ref.createdAt)}
                          </td>
                          <td className="py-3 px-3 text-center">
                            {ref.firstSubscriptionPaid ? (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[9px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                Sim (50% Gerado)
                              </span>
                            ) : (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[9px] font-bold bg-neutral-100 text-neutral-500">
                                Não
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-3">
                            {ref.isCrossBorder ? (
                              <span className="text-[10px] text-amber-700 font-bold bg-amber-50 px-2 py-0.5 rounded border border-amber-200">
                                Internacional (Sem comissão)
                              </span>
                            ) : (
                              <span className="text-[10px] text-emerald-700 font-bold bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                                Elegível (Nacional)
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}

                    {fReferrals.length === 0 && (
                      <tr>
                        <td colSpan={5} className="text-center py-8 text-neutral-400 text-xs">
                          Nenhuma indicação encontrada.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* ABA 4: ASSINATURAS & RECIBOS */}
          {activeTab === "subscriptions" && (
            <div className="p-6 space-y-4 animate-fade-in">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-black text-neutral-800 uppercase tracking-wider">
                  Histórico de Assinaturas e Pagamentos
                </h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-neutral-200 text-[10px] font-black uppercase text-neutral-400 tracking-wider">
                      <th className="pb-3 px-3">Utilizador</th>
                      <th className="pb-3 px-3">Plano</th>
                      <th className="pb-3 px-3">Valor</th>
                      <th className="pb-3 px-3">Data do Pagamento</th>
                      <th className="pb-3 px-3">Origem da Contabilidade</th>
                      <th className="pb-3 px-3 text-right">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-100">
                    {receipts
                      .filter(
                        (r) =>
                          countryFilter === "ALL" ||
                          (countryFilter === "BR"
                            ? r.currency === "BRL" || r.currency === "R$" || r.userCountry === "BR"
                            : r.currency === "MZN" ||
                              r.currency === "MT" ||
                              r.userCountry === "MZ" ||
                              !r.currency),
                      )
                      .slice(0, 50)
                      .map((r: any, idx: number) => {
                        const isNewCaixa = isNewProgramReceipt(r);
                        const isConfirmed =
                          r.status === "confirmed" ||
                          r.status === "approved" ||
                          r.iaResult?.approved === true;

                        return (
                          <tr
                            key={`receipt-${r.id || idx}-${idx}`}
                            className="hover:bg-neutral-50/80 transition-colors"
                          >
                            <td className="py-3 px-3">
                              <div className="font-bold text-neutral-800">
                                {r.userName || "Utilizador"}
                              </div>
                              <div className="text-[10px] font-mono text-neutral-400">
                                {formatFullPhone(r.userPhone)}
                              </div>
                            </td>
                            <td className="py-3 px-3 font-bold text-neutral-700">
                              {r.planName || r.planId || "Plano"}
                            </td>
                            <td className="py-3 px-3 font-mono font-bold text-neutral-900">
                              {r.amount} {r.currency || "MT"}
                            </td>
                            <td className="py-3 px-3 text-neutral-500">
                              {safeFormatDateTime(r.timestamp || r.createdAt)}
                            </td>
                            <td className="py-3 px-3">
                              {isNewCaixa ? (
                                <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[9px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200">
                                  🟢 Nova Caixa do Programa
                                </span>
                              ) : (
                                <span
                                  className="inline-flex items-center px-2 py-0.5 rounded-md text-[9px] font-bold bg-neutral-100 text-neutral-600 border border-neutral-200"
                                  title="Pagamento anterior a 14/09/2026. Pertence ao histórico anterior."
                                >
                                  ⚪ Histórico Anterior (Fora da Caixa)
                                </span>
                              )}
                            </td>
                            <td className="py-3 px-3 text-right">
                              {isConfirmed ? (
                                <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[9px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                  Confirmado
                                </span>
                              ) : (
                                <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[9px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
                                  Pendente
                                </span>
                              )}
                            </td>
                          </tr>
                        );
                      })}

                    {receipts.length === 0 && (
                      <tr>
                        <td colSpan={6} className="text-center py-8 text-neutral-400 text-xs">
                          Nenhum recibo de pagamento registado.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* ABA 5: COMISSÕES (RECOMPENSAS) */}
          {activeTab === "rewards" && (
            <div className="p-6 space-y-4 animate-fade-in">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <h3 className="text-sm font-black text-neutral-800 uppercase tracking-wider">
                  Gestão de Comissões de Parceiros
                </h3>
                <div className="relative max-w-xs w-full">
                  <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-3" />
                  <input
                    type="text"
                    placeholder="Buscar por convidado ou parceiro..."
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    className="w-full pl-9 pr-4 py-2 text-xs bg-neutral-50 border border-neutral-200 rounded-xl focus:outline-none"
                  />
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-neutral-200 text-[10px] font-black uppercase text-neutral-400 tracking-wider">
                      <th className="pb-3 px-3">Parceiro</th>
                      <th className="pb-3 px-3">Convidado</th>
                      <th className="pb-3 px-3">Tipo de Comissão</th>
                      <th className="pb-3 px-3 text-right">Valor da Comissão</th>
                      <th className="pb-3 px-3 text-right">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-100">
                    {searchedRewards.map((r: RewardItem, idx: number) => (
                      <tr
                        key={`reward-${r.id || idx}-${idx}`}
                        className="hover:bg-neutral-50/80 transition-colors"
                      >
                        <td className="py-3 px-3">
                          <span className="font-mono font-bold text-[#F97316]">
                            {r.partnerCode}
                          </span>
                        </td>
                        <td className="py-3 px-3">
                          <div className="font-bold text-neutral-800">{r.referredName}</div>
                        </td>
                        <td className="py-3 px-3">
                          {r.type === "primeira_assinatura" ? (
                            <span className="inline-flex px-2 py-0.5 rounded-md text-[9px] font-bold bg-blue-50 text-blue-700 border border-blue-200">
                              1ª Assinatura (50%)
                            </span>
                          ) : (
                            <span className="inline-flex px-2 py-0.5 rounded-md text-[9px] font-bold bg-purple-50 text-purple-700 border border-purple-200">
                              Renovação (20%)
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-3 text-right font-mono font-black text-neutral-800">
                          {r.rewardAmount?.toLocaleString()} {r.currency || "MT"}
                        </td>
                        <td className="py-3 px-3 text-right">
                          {r.status === "pendente" && (
                            <span className="inline-flex px-2 py-0.5 rounded-md text-[9px] font-bold bg-amber-50 text-amber-600 border border-amber-200">
                              Pendente (24h)
                            </span>
                          )}
                          {r.status === "disponivel" && (
                            <span className="inline-flex px-2 py-0.5 rounded-md text-[9px] font-bold bg-blue-50 text-blue-600 border border-blue-200">
                              Disponível
                            </span>
                          )}
                          {r.status === "pago" && (
                            <span className="inline-flex px-2 py-0.5 rounded-md text-[9px] font-bold bg-emerald-50 text-emerald-600 border border-emerald-200">
                              Pago
                            </span>
                          )}
                          {r.status === "cancelado" && (
                            <span className="inline-flex px-2 py-0.5 rounded-md text-[9px] font-bold bg-red-50 text-red-600 border border-red-200">
                              Cancelado
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}

                    {searchedRewards.length === 0 && (
                      <tr>
                        <td colSpan={5} className="text-center py-8 text-neutral-400 text-xs">
                          Nenhuma comissão registada.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* ABA 6: SAQUES E PEDIDOS */}
          {activeTab === "withdrawals" && (
            <div id="admin-withdrawals-section" className="p-6 space-y-4 animate-fade-in">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div>
                  <h3 className="text-sm font-black text-neutral-800 uppercase tracking-wider">
                    Gestão e Aprovação de Saques
                  </h3>
                  <p className="text-xs text-neutral-500 mt-0.5">
                    Controle de transferências manuais e liberação financeira das solicitações dos
                    parceiros.
                  </p>
                </div>
                <div className="relative max-w-xs w-full">
                  <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-3" />
                  <input
                    type="text"
                    placeholder="Buscar por parceiro, telefone ou ID..."
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    className="w-full pl-9 pr-4 py-2 text-xs bg-neutral-50 border border-neutral-200 rounded-xl focus:outline-none"
                  />
                </div>
              </div>

              {/* Status Filter Tabs */}
              <div className="flex flex-wrap items-center gap-2 pt-1 border-b border-neutral-100 pb-3">
                <button
                  type="button"
                  onClick={() => setWithdrawalStatusFilter("ALL")}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center space-x-1.5 ${
                    withdrawalStatusFilter === "ALL"
                      ? "bg-neutral-900 text-white shadow-xs"
                      : "bg-neutral-100 text-neutral-600 hover:bg-neutral-200"
                  }`}
                >
                  <span>Todos os Saques</span>
                  <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-white/20">
                    {fWithdrawals.length}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setWithdrawalStatusFilter("em_processamento")}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center space-x-1.5 ${
                    withdrawalStatusFilter === "em_processamento"
                      ? "bg-amber-600 text-white shadow-xs font-black"
                      : "bg-amber-50 text-amber-800 border border-amber-200/60 hover:bg-amber-100"
                  }`}
                >
                  <Clock className="w-3.5 h-3.5" />
                  <span>Pendentes de Pagamento</span>
                  <span
                    className={`px-1.5 py-0.2 rounded-full text-[10px] font-black ${
                      withdrawalStatusFilter === "em_processamento"
                        ? "bg-white text-amber-700"
                        : "bg-amber-200 text-amber-900"
                    }`}
                  >
                    {pendingWithdrawalsCount}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setWithdrawalStatusFilter("pago")}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center space-x-1.5 ${
                    withdrawalStatusFilter === "pago"
                      ? "bg-emerald-600 text-white shadow-xs font-black"
                      : "bg-emerald-50 text-emerald-800 border border-emerald-200/60 hover:bg-emerald-100"
                  }`}
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Pagos / Concluídos</span>
                  <span
                    className={`px-1.5 py-0.2 rounded-full text-[10px] ${
                      withdrawalStatusFilter === "pago"
                        ? "bg-white text-emerald-700"
                        : "bg-emerald-200 text-emerald-900"
                    }`}
                  >
                    {paidWithdrawalsCount}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setWithdrawalStatusFilter("rejeitado")}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center space-x-1.5 ${
                    withdrawalStatusFilter === "rejeitado"
                      ? "bg-red-600 text-white shadow-xs font-black"
                      : "bg-red-50 text-red-800 border border-red-200/60 hover:bg-red-100"
                  }`}
                >
                  <XCircle className="w-3.5 h-3.5" />
                  <span>Rejeitados</span>
                  <span
                    className={`px-1.5 py-0.2 rounded-full text-[10px] ${
                      withdrawalStatusFilter === "rejeitado"
                        ? "bg-white text-red-700"
                        : "bg-red-200 text-red-900"
                    }`}
                  >
                    {rejectedWithdrawalsCount}
                  </span>
                </button>
              </div>

              {actionFeedback && (
                <div
                  className={`p-3 rounded-xl border text-xs font-medium flex items-center space-x-2 animate-fade-in ${
                    actionFeedback.type === "success"
                      ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                      : "bg-red-50 border-red-200 text-red-800"
                  }`}
                >
                  {actionFeedback.type === "success" ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  ) : (
                    <XCircle className="w-4 h-4 text-red-600 shrink-0" />
                  )}
                  <span>{actionFeedback.message}</span>
                </div>
              )}

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-neutral-200 text-[10px] font-black uppercase text-neutral-400 tracking-wider">
                      <th className="pb-3 px-3">Parceiro & ID</th>
                      <th className="pb-3 px-3">Data / Hora</th>
                      <th className="pb-3 px-3">Valor</th>
                      <th className="pb-3 px-3">Método & Dados</th>
                      <th className="pb-3 px-3">Estado</th>
                      <th className="pb-3 px-3 text-right">Ações de Aprovação</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-100">
                    {searchedWithdrawals.map((w: WithdrawalItem, idx: number) => (
                      <tr
                        key={`withdrawal-${w.id || idx}-${idx}`}
                        className="hover:bg-neutral-50/80 transition-colors"
                      >
                        <td className="py-4 px-3">
                          <div className="font-bold text-neutral-800">
                            {w.partnerName || "Parceiro"}
                          </div>
                          <div className="text-[10px] font-mono text-neutral-400">
                            {formatFullPhone(w.partnerPhone)}
                          </div>
                          <div className="flex items-center gap-1.5 mt-0.5">
                            <span className="font-mono text-[9px] text-[#F97316] font-bold">
                              {w.partnerCode}
                            </span>
                            <span className="text-[9px] font-mono text-neutral-400">
                              #{w.id?.substring(0, 8)}
                            </span>
                          </div>
                        </td>
                        <td className="py-4 px-3 text-neutral-500 text-[11px]">
                          {safeFormatDateTime((w as any).createdAt || w.requestedAt)}
                        </td>
                        <td className="py-4 px-3 font-mono font-black text-neutral-900 text-sm">
                          {w.amount?.toLocaleString()} {w.currency || "MT"}
                        </td>
                        <td className="py-4 px-3">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span
                              className={`text-[10px] font-mono px-2 py-0.5 rounded font-black uppercase ${
                                w.paymentMethod === "pix"
                                  ? "bg-emerald-100 text-emerald-800 border border-emerald-200"
                                  : w.paymentMethod === "mpesa"
                                    ? "bg-red-100 text-red-800 border border-red-200"
                                    : "bg-orange-100 text-orange-800 border border-orange-200"
                              }`}
                            >
                              {w.paymentMethod === "pix"
                                ? `PIX • ${w.pixKeyType?.toUpperCase() || "CHAVE"}`
                                : w.paymentMethod}
                            </span>
                            {w.beneficiaryName && (
                              <span className="text-[11px] font-bold text-neutral-800">
                                {w.beneficiaryName}
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] font-mono text-neutral-700 font-semibold select-all bg-neutral-100 px-2 py-0.5 rounded-md inline-block mt-1">
                            {w.paymentDetails}
                          </div>
                        </td>
                        <td className="py-4 px-3">
                          {w.status === "solicitado" ||
                          w.status === "em_processamento" ||
                          w.status === "pendente" ? (
                            <div className="space-y-1">
                              <span className="inline-flex items-center px-2 py-1 rounded-md text-[10px] font-black bg-amber-50 text-amber-800 border border-amber-300">
                                <Clock className="w-3 h-3 mr-1 text-amber-600 shrink-0" />
                                Pendente de Pagamento
                              </span>
                              <div className="text-[9px] text-amber-700 font-medium">
                                Realize o pagamento manual e clique em "Pagar"
                              </div>
                            </div>
                          ) : w.status === "pago" ? (
                            <span className="inline-flex items-center px-2 py-1 rounded-md text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                              <CheckCircle2 className="w-3 h-3 mr-1 text-emerald-600 shrink-0" />{" "}
                              Pago / Concluído
                            </span>
                          ) : (
                            <span
                              className="inline-flex items-center px-2 py-1 rounded-md text-[10px] font-bold bg-red-50 text-red-700 border border-red-200"
                              title={w.notes}
                            >
                              <XCircle className="w-3 h-3 mr-1 text-red-600 shrink-0" /> Rejeitado
                            </span>
                          )}
                          {w.notes && (
                            <div
                              className="text-[9px] text-neutral-400 mt-1 max-w-[180px] truncate"
                              title={w.notes}
                            >
                              {w.notes}
                            </div>
                          )}
                        </td>
                        <td className="py-4 px-3 text-right">
                          {(w.status === "solicitado" ||
                            w.status === "em_processamento" ||
                            w.status === "pendente") && (
                            <div className="flex items-center justify-end space-x-2">
                              <button
                                onClick={() => handleApproveWithdrawal(w.id)}
                                disabled={processingId === w.id}
                                className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs rounded-xl transition-all cursor-pointer shadow-sm flex items-center space-x-1.5 active:scale-95 disabled:opacity-50"
                                title="Confirmar transferência manual efetuada e marcar saque como Pago"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>Pagar</span>
                              </button>
                              <button
                                onClick={() => handleRejectWithdrawal(w.id)}
                                disabled={processingId === w.id}
                                className="px-3 py-1.5 bg-red-50 hover:bg-red-100 text-red-700 font-bold text-xs rounded-xl border border-red-200 transition-all cursor-pointer flex items-center space-x-1 active:scale-95 disabled:opacity-50"
                                title="Rejeitar Saque e devolver valor ao saldo disponível do parceiro"
                              >
                                <XCircle className="w-3.5 h-3.5" />
                                <span>Rejeitar saque</span>
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}

                    {searchedWithdrawals.length === 0 && (
                      <tr>
                        <td colSpan={6} className="text-center py-8 text-neutral-400 text-xs">
                          Nenhum pedido de saque encontrado com o filtro atual.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* ABA 6.5: CONVERSÕES DE MOEDA DOS PARCEIROS (1 BRL = 10 MZN) */}
          {activeTab === "conversions" && (
            <div className="p-6 space-y-4 animate-fade-in">
              <div className="flex items-center justify-between border-b border-neutral-100 pb-4">
                <div>
                  <h3 className="text-sm font-black text-neutral-800 uppercase tracking-wider flex items-center space-x-2">
                    <ArrowLeftRight className="w-4 h-4 text-orange-600" />
                    <span>Histórico de Conversões Internas de Moeda</span>
                  </h3>
                  <p className="text-xs text-neutral-500 mt-1">
                    Histórico completo de conversões de saldo realizadas por parceiros entre
                    Meticais (MZN) e Reais (BRL) à taxa fixa de 1 BRL = 10 MZN.
                  </p>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-neutral-200 text-[10px] font-black uppercase text-neutral-400 tracking-wider">
                      <th className="pb-3 px-3">Data/Hora</th>
                      <th className="pb-3 px-3">Parceiro</th>
                      <th className="pb-3 px-3">País do Parceiro</th>
                      <th className="pb-3 px-3">Moeda de Origem</th>
                      <th className="pb-3 px-3">Valor de Origem</th>
                      <th className="pb-3 px-3">Taxa Fixa Aplicada</th>
                      <th className="pb-3 px-3 text-right">Valor Convertido (Destino)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-100">
                    {conversions.map((conv, idx) => (
                      <tr
                        key={`conv-${conv.id || idx}`}
                        className="hover:bg-neutral-50/80 transition-colors"
                      >
                        <td className="py-3.5 px-3 text-neutral-500 font-mono text-[11px]">
                          {safeFormatDateTime(conv.convertedAt || (conv as any).createdAt)}
                        </td>
                        <td className="py-3.5 px-3">
                          <div className="font-bold text-neutral-800">{conv.partnerName}</div>
                          <div className="text-[10px] text-neutral-400 font-mono">
                            {conv.partnerCode}
                          </div>
                        </td>
                        <td className="py-3.5 px-3">
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-neutral-100 text-neutral-700">
                            {conv.partnerCountry === "BR" ? "🇧🇷 Brasil" : "🇲🇿 Moçambique"}
                          </span>
                        </td>
                        <td className="py-3.5 px-3 font-mono font-bold text-neutral-700">
                          {conv.fromCurrency}
                        </td>
                        <td className="py-3.5 px-3 font-mono font-black text-neutral-900">
                          {conv.fromAmount.toLocaleString()}{" "}
                          {conv.fromCurrency === "BRL" ? "R$" : "MT"}
                        </td>
                        <td className="py-3.5 px-3">
                          <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-mono font-bold bg-orange-50 text-orange-800 border border-orange-200">
                            1 BRL = 10 MZN
                          </span>
                        </td>
                        <td className="py-3.5 px-3 text-right font-mono font-black text-emerald-700">
                          +{conv.toAmount.toLocaleString()}{" "}
                          {conv.toCurrency === "BRL" ? "R$" : "MT"}
                        </td>
                      </tr>
                    ))}

                    {conversions.length === 0 && (
                      <tr>
                        <td colSpan={7} className="text-center py-8 text-neutral-400 text-xs">
                          Nenhuma conversão interna de moeda realizada até ao momento.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* ABA 7: MOVIMENTAÇÕES FINANCEIRAS DA CAIXA */}
          {activeTab === "movements" && (
            <div className="p-6 space-y-4 animate-fade-in">
              <div className="flex items-center justify-between border-b border-neutral-100 pb-4">
                <div>
                  <h3 className="text-sm font-black text-neutral-800 uppercase tracking-wider flex items-center space-x-2">
                    <Activity className="w-4 h-4 text-blue-600" />
                    <span>Movimentações Financeiras da Nova Caixa</span>
                  </h3>
                  <p className="text-xs text-neutral-500 mt-1">
                    Log cronológico de todas as entradas de novas assinaturas/renovações e saídas de
                    saques aprovados na nova caixa.
                  </p>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-neutral-200 text-[10px] font-black uppercase text-neutral-400 tracking-wider">
                      <th className="pb-3 px-3">Data/Hora</th>
                      <th className="pb-3 px-3">Tipo de Movimento</th>
                      <th className="pb-3 px-3">Descrição / Origem</th>
                      <th className="pb-3 px-3 text-right">Valor do Fluxo</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-100">
                    {/* Combine new receipts and paid withdrawals into a timeline */}
                    {(() => {
                      const newReceiptsList = receipts
                        .filter(
                          (r) =>
                            isNewProgramReceipt(r) &&
                            (r.status === "confirmed" ||
                              r.status === "approved" ||
                              r.iaResult?.approved === true),
                        )
                        .map((r) => ({
                          id: r.id,
                          date: r.timestamp || r.createdAt,
                          type: "ENTRADA",
                          title: `Assinatura / Renovação (${r.planName || r.planId})`,
                          description: `Cliente: ${r.userName || "Cliente"} (${formatFullPhone(r.userPhone)})`,
                          amount: Number(r.amount) || 0,
                          currency: r.currency || (r.userCountry === "BR" ? "R$" : "MT"),
                        }));

                      const paidWithdrawalsList = withdrawals
                        .filter((w) => w.status === "pago")
                        .map((w) => ({
                          id: w.id,
                          date: w.processedAt || (w as any).createdAt || w.requestedAt,
                          type: "SAIDA",
                          title: `Saque Transferido para Parceiro`,
                          description: `Parceiro: ${w.partnerName} (${w.partnerCode}) via ${w.paymentMethod}`,
                          amount: Number(w.amount) || 0,
                          currency: w.currency || "MT",
                        }));

                      const timeline = [...newReceiptsList, ...paidWithdrawalsList].sort(
                        (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime(),
                      );

                      if (timeline.length === 0) {
                        return (
                          <tr>
                            <td colSpan={4} className="text-center py-8 text-neutral-400 text-xs">
                              Nenhuma movimentação registada na nova caixa até ao momento.
                            </td>
                          </tr>
                        );
                      }

                      return timeline.map((item, idx) => (
                        <tr
                          key={`timeline-${item.id || idx}-${idx}`}
                          className="hover:bg-neutral-50/80 transition-colors"
                        >
                          <td className="py-3.5 px-3 text-neutral-500 font-mono text-[11px]">
                            {safeFormatDateTime(item.date)}
                          </td>
                          <td className="py-3.5 px-3">
                            {item.type === "ENTRADA" ? (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                🟢 Entrada de Caixa
                              </span>
                            ) : (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold bg-purple-50 text-purple-700 border border-purple-200">
                                🟣 Saída de Saque Pago
                              </span>
                            )}
                          </td>
                          <td className="py-3.5 px-3">
                            <div className="font-bold text-neutral-800">{item.title}</div>
                            <div className="text-[10px] text-neutral-500">{item.description}</div>
                          </td>
                          <td className="py-3.5 px-3 text-right font-mono font-black text-sm">
                            {item.type === "ENTRADA" ? (
                              <span className="text-emerald-700">
                                +{item.amount.toLocaleString()} {item.currency}
                              </span>
                            ) : (
                              <span className="text-purple-700">
                                -{item.amount.toLocaleString()} {item.currency}
                              </span>
                            )}
                          </td>
                        </tr>
                      ));
                    })()}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* 3. SEÇÃO FINAL (FIM DA PÁGINA): LINKS DE CONVITE E CRIAÇÃO DE CONTA */}
      <div className="bg-white p-6 md:p-8 rounded-3xl border border-neutral-200/80 shadow-sm space-y-6 mt-12">
        <div className="border-b border-neutral-100 pb-4 space-y-1">
          <div className="inline-flex items-center space-x-2 text-[#F97316] text-xs font-black uppercase tracking-wider">
            <Share2 className="w-4 h-4" />
            <span>Ferramentas de Divulgação e Acesso do Administrador</span>
          </div>
          <h2 className="text-lg font-black text-neutral-900">
            Links Oficiais de Convite e Criação de Conta
          </h2>
          <p className="text-xs text-neutral-500 leading-relaxed">
            Estes links estão posicionados ao final da área administrativa. Utilize-os para enviar
            convites diretos a parceiros ou disponibilizar o endereço oficial do aplicativo para
            novos cadastros.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {/* CÓDIGO DE CONVITE */}
          <div className="p-5 bg-neutral-50 border border-neutral-200/90 rounded-2xl flex flex-col justify-between space-y-4">
            <div className="space-y-1">
              <span className="text-[10px] font-black uppercase tracking-wider text-neutral-400">
                1. Seu Código de Parceiro
              </span>
              <div className="text-lg font-black text-neutral-900 font-mono tracking-wider select-all pt-1">
                {adminPartnerCode}
              </div>
              <p className="text-[10px] text-neutral-500">
                Código oficial para associação direta de indicações.
              </p>
            </div>
            <button
              onClick={handleCopyCode}
              className="w-full py-2.5 px-3 bg-neutral-900 hover:bg-black text-white font-bold text-xs rounded-xl transition-all cursor-pointer flex items-center justify-center space-x-2 shadow-sm"
            >
              {copiedCode ? (
                <Check className="w-4 h-4 text-emerald-400" />
              ) : (
                <Copy className="w-4 h-4" />
              )}
              <span>{copiedCode ? "Código Copiado!" : "Copiar Código"}</span>
            </button>
          </div>

          {/* LINK DE CONVITE DIRETO */}
          <div className="p-5 bg-orange-50/50 border border-orange-200/90 rounded-2xl flex flex-col justify-between space-y-4">
            <div className="space-y-1">
              <span className="text-[10px] font-black uppercase tracking-wider text-[#F97316]">
                2. Link de Convite Direto
              </span>
              <div className="text-xs font-bold text-neutral-800 truncate select-all pt-1">
                {adminPartnerLink}
              </div>
              <p className="text-[10px] text-neutral-500">
                Link pré-configurado com o seu código de parceiro.
              </p>
            </div>
            <button
              onClick={handleCopyLink}
              className="w-full py-2.5 px-3 bg-[#F97316] hover:bg-[#EA580C] text-white font-bold text-xs rounded-xl transition-all cursor-pointer flex items-center justify-center space-x-2 shadow-sm"
            >
              {copiedLink ? <Check className="w-4 h-4 text-white" /> : <Copy className="w-4 h-4" />}
              <span>{copiedLink ? "Link Copiado!" : "Copiar Link de Convite"}</span>
            </button>
          </div>

          {/* LINK OFICIAL DO APLICATIVO PARA CRIAÇÃO DE CONTA */}
          <div className="p-5 bg-blue-50/50 border border-blue-200/90 rounded-2xl flex flex-col justify-between space-y-4">
            <div className="space-y-1">
              <span className="text-[10px] font-black uppercase tracking-wider text-blue-600">
                3. Link Oficial do App (Cadastro)
              </span>
              <div className="text-xs font-bold text-blue-950 truncate select-all pt-1">
                {officialAppLink}
              </div>
              <p className="text-[10px] text-blue-800/70">
                Endereço público do formulário de criação de conta.
              </p>
            </div>
            <div className="flex items-center space-x-2">
              <button
                onClick={handleCopyApp}
                className="flex-1 py-2.5 px-3 bg-blue-700 hover:bg-blue-800 text-white font-bold text-xs rounded-xl transition-all cursor-pointer flex items-center justify-center space-x-1.5 shadow-sm"
              >
                {copiedApp ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedApp ? "Copiado!" : "Copiar"}</span>
              </button>
              <a
                href={officialAppLink}
                target="_blank"
                rel="noreferrer"
                className="py-2.5 px-3 bg-white border border-blue-200 hover:bg-blue-50 text-blue-700 font-bold text-xs rounded-xl transition-all cursor-pointer flex items-center justify-center"
                title="Abrir no navegador"
              >
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
          </div>
        </div>
      </div>

      {/* MODAL DE GESTÃO INDIVIDUAL DO PARCEIRO */}
      {selectedPartnerUser && (
        <PortalModal>
          <div className="bg-white rounded-3xl max-w-4xl w-full max-h-[90vh] overflow-y-auto p-6 md:p-8 space-y-6 shadow-2xl relative animate-fade-in">
            {/* Close button */}
            <button
              onClick={() => setSelectedPartnerUser(null)}
              className="absolute top-5 right-5 p-2 bg-neutral-100 hover:bg-neutral-200 text-neutral-600 rounded-full transition-all cursor-pointer"
              title="Fechar janela"
            >
              <XIcon className="w-5 h-5" />
            </button>

            {/* Header */}
            <div className="space-y-3 border-b border-neutral-100 pb-5">
              <div className="flex items-center space-x-2">
                <span className="px-2.5 py-1 bg-orange-100 text-orange-800 text-[10px] font-black uppercase tracking-wider rounded-md border border-orange-200">
                  🟢 Gestão Individual do Parceiro
                </span>
                <span className="text-xs font-mono text-neutral-400">
                  {selectedPartnerUser.country === "BR" ? "🇧🇷 Brasil" : "🇲🇿 Moçambique"}
                </span>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pr-8">
                <div>
                  <h2 className="text-xl md:text-2xl font-black text-neutral-900">
                    {selectedPartnerUser.fullName ||
                      selectedPartnerUser.shopName ||
                      (selectedPartnerUser as any).name ||
                      "Parceiro"}
                  </h2>
                  <div className="text-xs text-neutral-500 font-mono mt-0.5 flex flex-wrap items-center gap-3">
                    <span>Telefone: {formatFullPhone(selectedPartnerUser.phone)}</span>
                    <span>•</span>
                    <span className="text-[#F97316] font-bold">
                      Código: {selectedPartnerUser.partnerCode || "Sem código"}
                    </span>
                  </div>
                </div>

                {/* Parent Partner Info inside Modal */}
                {(() => {
                  const parent = allUsers.find(
                    (u) =>
                      (selectedPartnerUser.referredByPartnerCode &&
                        u.partnerCode === selectedPartnerUser.referredByPartnerCode) ||
                      (selectedPartnerUser.referredByPartnerUid &&
                        u.firebaseUid === selectedPartnerUser.referredByPartnerUid) ||
                      referrals.some(
                        (r) =>
                          r.referredUid === selectedPartnerUser.firebaseUid &&
                          r.partnerUid === u.firebaseUid,
                      ),
                  );
                  if (!parent) {
                    return (
                      <div className="px-3 py-1.5 bg-neutral-100 rounded-xl text-xs text-neutral-500 font-medium whitespace-nowrap">
                        Indicador:{" "}
                        <span className="font-bold text-neutral-700">Orgânico (Sem indicador)</span>
                      </div>
                    );
                  }
                  return (
                    <div className="px-3.5 py-2 bg-orange-50 border border-orange-200 rounded-2xl flex items-center space-x-2 text-xs">
                      <div>
                        <div className="text-[10px] font-bold text-orange-800 uppercase">
                          Indicado por:
                        </div>
                        <div className="font-bold text-neutral-900">
                          {parent.fullName || parent.shopName} ({parent.partnerCode})
                        </div>
                      </div>
                      <button
                        onClick={() => setSelectedPartnerUser(parent)}
                        className="px-2.5 py-1 bg-[#F97316] text-white font-bold text-[10px] rounded-lg shadow-xs hover:bg-orange-600 cursor-pointer transition-all flex items-center space-x-1 whitespace-nowrap"
                        title="Ver perfil do parceiro que indicou este parceiro"
                      >
                        <span>Abrir perfil</span>
                        <ExternalLink className="w-3 h-3" />
                      </button>
                    </div>
                  );
                })()}
              </div>
            </div>

            {/* Partner Financial Metrics */}
            {(() => {
              const pUid = selectedPartnerUser.firebaseUid || selectedPartnerUser.phone;
              const pRews = rewards.filter(
                (r) => r.partnerUid === pUid && r.status !== "cancelado",
              );
              const pRefs = referrals.filter((r) => r.partnerUid === pUid);
              const pWits = withdrawals.filter((w) => w.partnerUid === pUid);

              const nowISO = new Date().toISOString();
              const pRewsUnlocked = pRews.map((r) => {
                if (r.status === "pendente" && r.unlockAt && r.unlockAt <= nowISO) {
                  return { ...r, status: "disponivel" } as RewardItem;
                }
                return r;
              });

              const totalEarnedUnlocked = pRewsUnlocked
                .filter((r) => r.status === "disponivel" || r.status === "pago")
                .reduce((sum, r) => sum + (r.rewardAmount || 0), 0);

              const totalWithdrawnOrPending = pWits
                .filter(
                  (w) =>
                    w.status === "solicitado" ||
                    w.status === "em_processamento" ||
                    w.status === "pago",
                )
                .reduce((sum, w) => sum + (w.amount || 0), 0);

              const disp = Math.max(0, totalEarnedUnlocked - totalWithdrawnOrPending);
              const pend = pRewsUnlocked
                .filter((r) => r.status === "pendente")
                .reduce((sum, r) => sum + (r.rewardAmount || 0), 0);
              const totalRew = pRewsUnlocked.reduce((sum, r) => sum + (r.rewardAmount || 0), 0);
              const paidW = pWits
                .filter((w) => w.status === "pago")
                .reduce((sum, w) => sum + (w.amount || 0), 0);
              const curr = selectedPartnerUser.country === "BR" ? "R$" : "MT";

              return (
                <div className="space-y-6">
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                    <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-2xl space-y-1">
                      <div className="text-[10px] font-black uppercase text-emerald-800">
                        Saldo Disponível
                      </div>
                      <div className="text-xl font-black text-emerald-950 font-mono">
                        {disp.toLocaleString()} {curr}
                      </div>
                    </div>

                    <div className="p-4 bg-amber-50 border border-amber-200 rounded-2xl space-y-1">
                      <div className="text-[10px] font-black uppercase text-amber-800">
                        Pendente (24h)
                      </div>
                      <div className="text-xl font-black text-amber-950 font-mono">
                        {pend.toLocaleString()} {curr}
                      </div>
                    </div>

                    <div className="p-4 bg-blue-50 border border-blue-200 rounded-2xl space-y-1">
                      <div className="text-[10px] font-black uppercase text-blue-800">
                        Total Ganho
                      </div>
                      <div className="text-xl font-black text-blue-950 font-mono">
                        {totalRew.toLocaleString()} {curr}
                      </div>
                    </div>

                    <div className="p-4 bg-purple-50 border border-purple-200 rounded-2xl space-y-1">
                      <div className="text-[10px] font-black uppercase text-purple-800">
                        Saques Pagos
                      </div>
                      <div className="text-xl font-black text-purple-950 font-mono">
                        {paidW.toLocaleString()} {curr}
                      </div>
                    </div>
                  </div>

                  {/* Sub-tabs inside Modal */}
                  <div className="flex border-b border-neutral-200 space-x-4">
                    <button
                      onClick={() => setPartnerModalSubTab("referrals")}
                      className={`pb-3 text-xs font-bold transition-all border-b-2 cursor-pointer ${
                        partnerModalSubTab === "referrals"
                          ? "border-[#F97316] text-[#F97316]"
                          : "border-transparent text-neutral-500 hover:text-neutral-800"
                      }`}
                    >
                      Minhas Indicações ({pRefs.length})
                    </button>
                    <button
                      onClick={() => setPartnerModalSubTab("rewards")}
                      className={`pb-3 text-xs font-bold transition-all border-b-2 cursor-pointer ${
                        partnerModalSubTab === "rewards"
                          ? "border-[#F97316] text-[#F97316]"
                          : "border-transparent text-neutral-500 hover:text-neutral-800"
                      }`}
                    >
                      Comissões Geradas ({pRews.length})
                    </button>
                    <button
                      onClick={() => setPartnerModalSubTab("withdrawals")}
                      className={`pb-3 text-xs font-bold transition-all border-b-2 cursor-pointer ${
                        partnerModalSubTab === "withdrawals"
                          ? "border-[#F97316] text-[#F97316]"
                          : "border-transparent text-neutral-500 hover:text-neutral-800"
                      }`}
                    >
                      Histórico de Saques ({pWits.length})
                    </button>
                  </div>

                  {/* Modal SubTab 1: Minhas Indicações */}
                  {partnerModalSubTab === "referrals" && (
                    <div className="space-y-3">
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs">
                          <thead>
                            <tr className="border-b border-neutral-200 text-[10px] font-black uppercase text-neutral-400">
                              <th className="pb-2 px-2">Pessoa Indicada</th>
                              <th className="pb-2 px-2">Telefone</th>
                              <th className="pb-2 px-2">Data do Convite</th>
                              <th className="pb-2 px-2">Estado da Assinatura</th>
                              <th className="pb-2 px-2">Comissão Gerada</th>
                              <th className="pb-2 px-2 text-right">Estatuto / Ação</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-neutral-100">
                            {pRefs.map((ref: ReferralItem, idx: number) => {
                              // Check if referred user is also an active partner
                              const referredUserObj = allUsers.find(
                                (u) =>
                                  (u.firebaseUid && u.firebaseUid === ref.referredUid) ||
                                  (u.phone && u.phone === ref.referredPhone),
                              );
                              const isReferredAlsoPartner = Boolean(
                                referredUserObj &&
                                (referredUserObj.isPartner === true ||
                                  Boolean(referredUserObj.partnerCode)),
                              );

                              // Find generated reward for this referral
                              const refReward = pRews.find(
                                (r) => r.referredUid === ref.referredUid,
                              );

                              return (
                                <tr
                                  key={`pref-${ref.id || ref.referredUid || idx}-${idx}`}
                                  className="hover:bg-neutral-50"
                                >
                                  <td className="py-2.5 px-2 font-bold text-neutral-800">
                                    {ref.referredName || "Convidado"}
                                  </td>
                                  <td className="py-2.5 px-2 font-mono text-neutral-500">
                                    {formatFullPhone(ref.referredPhone)}
                                  </td>
                                  <td className="py-2.5 px-2 text-neutral-500">
                                    {safeFormatDate(ref.createdAt)}
                                  </td>
                                  <td className="py-2.5 px-2">
                                    {ref.firstSubscriptionPaid ? (
                                      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[9px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                        🟢 1ª Assinatura Paga
                                      </span>
                                    ) : (
                                      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[9px] font-bold bg-neutral-100 text-neutral-500">
                                        ⚪ Sem assinatura
                                      </span>
                                    )}
                                  </td>
                                  <td className="py-2.5 px-2 font-mono font-bold text-neutral-800">
                                    {refReward ? `${refReward.rewardAmount} ${curr}` : `0 ${curr}`}
                                  </td>
                                  <td className="py-2.5 px-2 text-right">
                                    {isReferredAlsoPartner && referredUserObj ? (
                                      <button
                                        onClick={() => setSelectedPartnerUser(referredUserObj)}
                                        className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[10px] rounded-lg shadow-xs cursor-pointer transition-all inline-flex items-center space-x-1"
                                        title="Esta pessoa também é um parceiro ativo. Clique para abrir a gestão dela."
                                      >
                                        <span>🟢 Parceiro Ativo (Ver Gestão)</span>
                                        <ExternalLink className="w-3 h-3" />
                                      </button>
                                    ) : (
                                      <span className="text-neutral-400 text-[10px]">
                                        Utilizador Normal
                                      </span>
                                    )}
                                  </td>
                                </tr>
                              );
                            })}
                            {pRefs.length === 0 && (
                              <tr>
                                <td
                                  colSpan={6}
                                  className="text-center py-6 text-neutral-400 text-xs"
                                >
                                  Este parceiro ainda não possui nenhuma indicação registada.
                                </td>
                              </tr>
                            )}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  {/* Modal SubTab 2: Comissões Geradas */}
                  {partnerModalSubTab === "rewards" && (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead>
                          <tr className="border-b border-neutral-200 text-[10px] font-black uppercase text-neutral-400">
                            <th className="pb-2 px-2">Convidado</th>
                            <th className="pb-2 px-2">Tipo de Comissão</th>
                            <th className="pb-2 px-2">Valor Pago</th>
                            <th className="pb-2 px-2">Comissão (%)</th>
                            <th className="pb-2 px-2">Valor da Comissão</th>
                            <th className="pb-2 px-2">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-neutral-100">
                          {pRews.map((rew: RewardItem, idx: number) => (
                            <tr
                              key={`prew-${rew.id || idx}-${idx}`}
                              className="hover:bg-neutral-50"
                            >
                              <td className="py-2.5 px-2 font-bold text-neutral-800">
                                {rew.referredName || "Convidado"}
                              </td>
                              <td className="py-2.5 px-2">
                                {(rew as any).isRenewal || rew.type === "renovacao" ? (
                                  <span className="text-purple-600 font-bold">Renovação (20%)</span>
                                ) : (
                                  <span className="text-emerald-600 font-bold">
                                    1ª Assinatura (50%)
                                  </span>
                                )}
                              </td>
                              <td className="py-2.5 px-2 font-mono">
                                {(rew as any).subscriptionAmount || "-"} {curr}
                              </td>
                              <td className="py-2.5 px-2 font-bold">{rew.commissionRate}%</td>
                              <td className="py-2.5 px-2 font-mono font-black text-emerald-700">
                                {rew.rewardAmount} {curr}
                              </td>
                              <td className="py-2.5 px-2">
                                <span
                                  className={`px-2 py-0.5 rounded-full text-[9px] font-bold ${
                                    rew.status === "disponivel"
                                      ? "bg-emerald-100 text-emerald-800"
                                      : rew.status === "pago"
                                        ? "bg-[#F97316]/10 text-[#F97316]"
                                        : "bg-amber-100 text-amber-800"
                                  }`}
                                >
                                  {rew.status}
                                </span>
                              </td>
                            </tr>
                          ))}
                          {pRews.length === 0 && (
                            <tr>
                              <td colSpan={6} className="text-center py-6 text-neutral-400 text-xs">
                                Nenhuma comissão gerada até ao momento.
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {/* Modal SubTab 3: Saques do Parceiro */}
                  {partnerModalSubTab === "withdrawals" && (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead>
                          <tr className="border-b border-neutral-200 text-[10px] font-black uppercase text-neutral-400">
                            <th className="pb-2 px-2">Data da Solicitação</th>
                            <th className="pb-2 px-2">Método</th>
                            <th className="pb-2 px-2">Detalhes / Conta</th>
                            <th className="pb-2 px-2 text-right">Valor do Saque</th>
                            <th className="pb-2 px-2 text-right">Estado</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-neutral-100">
                          {pWits.map((wit: WithdrawalItem, idx: number) => (
                            <tr
                              key={`pwit-${wit.id || idx}-${idx}`}
                              className="hover:bg-neutral-50"
                            >
                              <td className="py-2.5 px-2 text-neutral-500 font-mono">
                                {safeFormatDateTime((wit as any).createdAt || wit.requestedAt)}
                              </td>
                              <td className="py-2.5 px-2 font-bold uppercase text-[#F97316]">
                                {wit.paymentMethod}
                              </td>
                              <td className="py-2.5 px-2 font-mono text-neutral-700">
                                {wit.paymentDetails}
                              </td>
                              <td className="py-2.5 px-2 text-right font-mono font-black text-neutral-900">
                                {wit.amount} {curr}
                              </td>
                              <td className="py-2.5 px-2 text-right">
                                <span
                                  className={`px-2 py-0.5 rounded-full text-[9px] font-bold ${
                                    wit.status === "pago"
                                      ? "bg-emerald-100 text-emerald-800"
                                      : wit.status === "rejeitado"
                                        ? "bg-red-100 text-red-800"
                                        : "bg-purple-100 text-purple-800"
                                  }`}
                                >
                                  {wit.status === "pago" ? "Concluído" : wit.status}
                                </span>
                              </td>
                            </tr>
                          ))}
                          {pWits.length === 0 && (
                            <tr>
                              <td colSpan={5} className="text-center py-6 text-neutral-400 text-xs">
                                Nenhum pedido de saque realizado.
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              );
            })()}
          </div>
        </PortalModal>
      )}

      {/* MODAL DE CONFIRMAÇÃO DE PAGAMENTO DE SAQUE (PAGAR) */}
      {confirmApproveWithdrawal && (
        <PortalModal>
          <div className="fixed inset-0 bg-neutral-900/60 backdrop-blur-xs flex items-center justify-center p-4 z-55 animate-fade-in">
            <div className="bg-white rounded-3xl p-6 shadow-2xl max-w-lg w-full space-y-5">
              <div className="flex items-center justify-between border-b border-neutral-100 pb-3">
                <div className="flex items-center space-x-2.5">
                  <div className="p-2 bg-emerald-50 text-emerald-600 rounded-xl">
                    <CheckCircle2 className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-black text-neutral-900 uppercase tracking-wider">
                      Confirmar Pagamento de Saque
                    </h3>
                    <p className="text-[11px] text-neutral-500">
                      Operação financeira manual de saída da Caixa
                    </p>
                  </div>
                </div>
                <button
                  onClick={() => setConfirmApproveWithdrawal(null)}
                  className="p-1 text-neutral-400 hover:text-neutral-700 rounded-lg cursor-pointer"
                >
                  <XIcon className="w-5 h-5" />
                </button>
              </div>

              <div className="bg-neutral-50 p-4 rounded-2xl border border-neutral-200/80 space-y-3 text-xs">
                <div className="flex justify-between items-center border-b border-neutral-200/60 pb-2">
                  <span className="text-neutral-500 font-semibold">Parceiro solicitante:</span>
                  <span className="font-bold text-neutral-900">
                    {confirmApproveWithdrawal.partnerName} ({confirmApproveWithdrawal.partnerPhone})
                  </span>
                </div>
                <div className="flex justify-between items-center border-b border-neutral-200/60 pb-2">
                  <span className="text-neutral-500 font-semibold">Código do Parceiro:</span>
                  <span className="font-mono font-bold text-[#F97316]">
                    {confirmApproveWithdrawal.partnerCode}
                  </span>
                </div>
                {confirmApproveWithdrawal.beneficiaryName && (
                  <div className="flex justify-between items-center border-b border-neutral-200/60 pb-2">
                    <span className="text-neutral-500 font-semibold">Beneficiário / Titular:</span>
                    <span className="font-bold text-neutral-900">
                      {confirmApproveWithdrawal.beneficiaryName}
                    </span>
                  </div>
                )}
                <div className="flex justify-between items-center border-b border-neutral-200/60 pb-2">
                  <span className="text-neutral-500 font-semibold">Método de Envio:</span>
                  <span className="font-bold uppercase text-neutral-900">
                    {confirmApproveWithdrawal.paymentMethod === "pix"
                      ? `PIX (${confirmApproveWithdrawal.pixKeyType?.toUpperCase() || "CHAVE"})`
                      : confirmApproveWithdrawal.paymentMethod}
                  </span>
                </div>
                <div className="flex justify-between items-start border-b border-neutral-200/60 pb-2">
                  <span className="text-neutral-500 font-semibold">Conta / Destino:</span>
                  <span className="font-mono font-black text-neutral-900 text-right select-all bg-white px-2 py-0.5 rounded border border-neutral-200">
                    {confirmApproveWithdrawal.paymentDetails}
                  </span>
                </div>
                <div className="flex justify-between items-center border-b border-neutral-200/60 pb-2">
                  <span className="text-neutral-500 font-semibold">Solicitado em:</span>
                  <span className="text-neutral-700">
                    {safeFormatDateTime(confirmApproveWithdrawal.requestedAt)}
                  </span>
                </div>
                <div className="flex justify-between items-center pt-1">
                  <span className="font-bold text-neutral-900">Valor a Transferir:</span>
                  <span className="font-mono font-black text-base text-emerald-700">
                    {confirmApproveWithdrawal.amount?.toLocaleString()}{" "}
                    {confirmApproveWithdrawal.currency}
                  </span>
                </div>
              </div>

              <div className="bg-amber-50 p-3.5 rounded-2xl border border-amber-200 text-xs text-amber-900 space-y-1">
                <p className="font-bold flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-amber-600 shrink-0" />
                  <span>Atenção: Ação Financeira Manual</span>
                </p>
                <p className="text-[11px] text-amber-800 leading-relaxed">
                  Ao clicar em <strong>Confirmar Pagamento</strong>, você atesta que já realizou
                  manualmente a transferência bancária/móvel deste valor. O saque será marcado como{" "}
                  <strong>Pago</strong>, sairá de <em>Saques em Processamento (24h)</em>, entrará em{" "}
                  <em>Saques Efectivamente Pagos</em> e o parceiro receberá a notificação real de
                  confirmação.
                </p>
              </div>

              <div className="flex items-center justify-end space-x-3 pt-2">
                <button
                  type="button"
                  onClick={() => setConfirmApproveWithdrawal(null)}
                  disabled={processingId !== null}
                  className="px-4 py-2.5 text-xs font-bold text-neutral-600 hover:text-neutral-800 bg-neutral-100 hover:bg-neutral-200 rounded-xl transition-all cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={handleConfirmApproval}
                  disabled={processingId !== null}
                  className="px-5 py-2.5 text-xs font-black text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl shadow-sm transition-all cursor-pointer flex items-center space-x-1.5 active:scale-95 disabled:opacity-50"
                >
                  {processingId === confirmApproveWithdrawal.id ? (
                    <>
                      <div className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin"></div>
                      <span>A Confirmar...</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Confirmar Pagamento Efetuado</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </PortalModal>
      )}

      {/* MODAL DE REJEIÇÃO DE SAQUE (DEVOLUÇÃO DE SALDO) */}
      {rejectWithdrawalModal && (
        <PortalModal>
          <div className="fixed inset-0 bg-neutral-900/60 backdrop-blur-xs flex items-center justify-center p-4 z-55 animate-fade-in">
            <div className="bg-white rounded-3xl p-6 shadow-2xl max-w-lg w-full space-y-5">
              <div className="flex items-center justify-between border-b border-neutral-100 pb-3">
                <div className="flex items-center space-x-2.5">
                  <div className="p-2 bg-red-50 text-red-600 rounded-xl">
                    <XCircle className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-black text-neutral-900 uppercase tracking-wider">
                      Rejeitar Solicitação de Saque
                    </h3>
                    <p className="text-[11px] text-neutral-500">
                      O valor retornará imediatamente ao saldo disponível do parceiro
                    </p>
                  </div>
                </div>
                <button
                  onClick={() => {
                    setRejectWithdrawalModal(null);
                    setRejectReason("");
                  }}
                  className="p-1 text-neutral-400 hover:text-neutral-700 rounded-lg cursor-pointer"
                >
                  <XIcon className="w-5 h-5" />
                </button>
              </div>

              <div className="bg-neutral-50 p-4 rounded-2xl border border-neutral-200/80 space-y-2 text-xs">
                <div className="flex justify-between items-center">
                  <span className="text-neutral-500 font-semibold">Parceiro:</span>
                  <span className="font-bold text-neutral-900">
                    {rejectWithdrawalModal.partnerName}
                  </span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-neutral-500 font-semibold">Valor do Saque:</span>
                  <span className="font-mono font-black text-red-600">
                    {rejectWithdrawalModal.amount?.toLocaleString()}{" "}
                    {rejectWithdrawalModal.currency}
                  </span>
                </div>
                {rejectWithdrawalModal.beneficiaryName && (
                  <div className="flex justify-between items-center">
                    <span className="text-neutral-500 font-semibold">Beneficiário:</span>
                    <span className="font-bold text-neutral-900">
                      {rejectWithdrawalModal.beneficiaryName}
                    </span>
                  </div>
                )}
                <div className="flex justify-between items-center">
                  <span className="text-neutral-500 font-semibold">Conta / Chave:</span>
                  <span className="font-mono font-bold text-neutral-800">
                    {rejectWithdrawalModal.paymentDetails}
                  </span>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-neutral-700 uppercase tracking-wider">
                  Motivo da Rejeição:
                </label>
                <textarea
                  rows={3}
                  value={rejectReason}
                  onChange={(e) => setRejectReason(e.target.value)}
                  placeholder="Ex: Número M-Pesa / e-Mola / PIX inválido ou titular divergente. Corrija os dados e solicite novamente."
                  className="w-full p-3 border border-neutral-200 rounded-xl text-xs bg-white text-neutral-800 focus:outline-none focus:ring-2 focus:ring-red-500"
                />
                <p className="text-[10px] text-neutral-400 italic">
                  Este motivo será enviado na notificação ao parceiro e registrado no histórico do
                  saque.
                </p>
              </div>

              <div className="bg-red-50 p-3.5 rounded-2xl border border-red-200 text-xs text-red-900 space-y-1">
                <p className="font-bold">Efeito da Rejeição:</p>
                <p className="text-[11px] text-red-800 leading-relaxed">
                  O pedido será marcado como <strong>Rejeitado</strong>. O valor de{" "}
                  <strong>
                    {rejectWithdrawalModal.amount} {rejectWithdrawalModal.currency}
                  </strong>{" "}
                  sairá de <em>Saques em processamento</em> e voltará{" "}
                  <strong>imediatamente para o saldo disponível</strong> do parceiro.
                </p>
              </div>

              <div className="flex items-center justify-end space-x-3 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setRejectWithdrawalModal(null);
                    setRejectReason("");
                  }}
                  disabled={processingId !== null}
                  className="px-4 py-2.5 text-xs font-bold text-neutral-600 hover:text-neutral-800 bg-neutral-100 hover:bg-neutral-200 rounded-xl transition-all cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={handleConfirmRejection}
                  disabled={processingId !== null}
                  className="px-5 py-2.5 text-xs font-black text-white bg-red-600 hover:bg-red-700 rounded-xl shadow-sm transition-all cursor-pointer flex items-center space-x-1.5 active:scale-95 disabled:opacity-50"
                >
                  {processingId === rejectWithdrawalModal.id ? (
                    <>
                      <div className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin"></div>
                      <span>A Rejeitar...</span>
                    </>
                  ) : (
                    <>
                      <XCircle className="w-4 h-4" />
                      <span>Confirmar Rejeição e Devolver Valor</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </PortalModal>
      )}
    </div>
  );
}
