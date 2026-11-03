import React, { useState, useEffect, useMemo } from "react";
import {
  Sparkles,
  Coins,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Search,
  ArrowUpRight,
  ArrowDownLeft,
  Clock,
  User as UserIcon,
  X,
  Undo2,
  Check,
  ShieldCheck,
  Eye,
  Send,
  RefreshCw,
} from "lucide-react";
import { User, LilasMovement, LilasPurchaseReceipt } from "../types";
import {
  formatLilas,
  getUserLilasBalance,
  getUserLilasDebt,
  getUserEligibleOpsCount,
  approveLilasPurchaseReceipt,
  confirmLilasPurchaseReceipt,
  rejectLilasPurchaseReceipt,
  getUserLilasMovements,
  adminAssignLilasToUser,
  AdminAssignLilasResult,
} from "../services/lilasService";
import { triggerProcessing } from "../lib/processing";
import { safeFormatDateTime } from "../lib/dateUtils";
import { deduplicateUsers } from "../lib/stringUtils";
import PortalModal from "./PortalModal";
import { collection, onSnapshot, query, where, orderBy, limit } from "@/app/shims/firestore";
import { db as firestoreDb, auth, getAllUsersFromCloud } from "../firebase";

export interface AdminLilasManagementProps {
  users?: User[];
  currentAdminUid?: string;
  onClose?: () => void;
  isModalMode?: boolean;
}

export const AdminLilasManagement: React.FC<AdminLilasManagementProps> = ({
  users: propUsers,
  currentAdminUid: propAdminUid,
  onClose,
  isModalMode = false,
}) => {
  const [activeTab, setActiveTab] = useState<"users" | "receipts" | "movements">("users");
  const [receiptFilter, setReceiptFilter] = useState<
    "all" | "pending" | "ai_approved" | "confirmed" | "rejected"
  >("all");
  const [countryFilter, setCountryFilter] = useState<"all" | "MZ" | "BR">("all");
  const [searchQuery, setSearchQuery] = useState("");

  // Real-time user accounts loaded directly from Firebase
  const [cloudUsers, setCloudUsers] = useState<User[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(false);

  // Real-time receipts
  const [lilasReceipts, setLilasReceipts] = useState<LilasPurchaseReceipt[]>([]);
  const [loadingReceipts, setLoadingReceipts] = useState(false);
  const [allMovements, setAllMovements] = useState<LilasMovement[]>([]);

  // Modals for actions
  const [rejectModalReceipt, setRejectModalReceipt] = useState<LilasPurchaseReceipt | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [actionLoading, setActionLoading] = useState(false);

  // Image preview modal (zoom receipt)
  const [previewImage, setPreviewImage] = useState<string | null>(null);

  // User details history modal
  const [viewingUserMovements, setViewingUserMovements] = useState<User | null>(null);
  const [userMovementsList, setUserMovementsList] = useState<LilasMovement[]>([]);
  const [loadingUserMovements, setLoadingUserMovements] = useState(false);

  // Predefined reasons required by specification
  const ASSIGN_REASONS = [
    "Bonificação",
    "Compensação",
    "Suporte",
    "Oferta Comercial",
    "Ajuste Administrativo",
  ] as const;

  // --- ATRIBUIÇÃO DIRETA DE LILAS (SECTIONS 3, 4 e 5) ---
  const [assignModalUser, setAssignModalUser] = useState<User | null>(null);
  const [assignStep, setAssignStep] = useState<"input" | "confirm">("input");
  const [assignAmountInput, setAssignAmountInput] = useState<string>("10");
  const [assignReasonCategory, setAssignReasonCategory] = useState<string>("Bonificação");
  const [assignNotesInput, setAssignNotesInput] = useState<string>("");
  const [isAssigning, setIsAssigning] = useState<boolean>(false);
  const [isQuickSelectUserModalOpen, setIsQuickSelectUserModalOpen] = useState(false);

  // Real-time bancas mapping (ownerUid -> bancaName)
  const [bancasMap, setBancasMap] = useState<Record<string, string>>({});

  // Query error diagnostics
  const [usersError, setUsersError] = useState<string | null>(null);
  const [receiptsError, setReceiptsError] = useState<string | null>(null);
  const [movementsError, setMovementsError] = useState<string | null>(null);

  const currentAdminUid = propAdminUid || auth.currentUser?.uid;

  // 1. Load and Listen to User accounts in Real-time from Firebase
  useEffect(() => {
    setLoadingUsers(true);
    setUsersError(null);

    // Initial load from cloud
    getAllUsersFromCloud()
      .then((usersList) => {
        if (usersList && usersList.length > 0) {
          setCloudUsers(deduplicateUsers(usersList));
        }
      })
      .catch((err) => {
        console.warn("[AdminLilas] getAllUsersFromCloud fallback notice:", err);
      })
      .finally(() => {
        setLoadingUsers(false);
      });

    // Real-time subscription to users collection
    const unsub = onSnapshot(
      collection(firestoreDb, "users"),
      (snap) => {
        const list: User[] = [];
        snap.forEach((d) => {
          const docData = d.data() as User;
          list.push({
            ...docData,
            firebaseUid: d.id,
            id: typeof docData.id === "number" ? docData.id : undefined,
          });
        });
        if (list.length > 0) {
          setCloudUsers(deduplicateUsers(list));
        }
        setUsersError(null);
        setLoadingUsers(false);
      },
      (err) => {
        console.warn("[AdminLilas] Erro no listener de utilizadores:", err);
        setUsersError(err.message || "Falha ao sincronizar contas de utilizadores com o Firebase.");
        setLoadingUsers(false);
      },
    );

    // Real-time subscription to bancas collection to populate real bank names
    const unsubBancas = onSnapshot(
      collection(firestoreDb, "bancas"),
      (snap) => {
        const map: Record<string, string> = {};
        snap.forEach((d) => {
          const data = d.data() as any;
          if (data.ownerUid && data.name) {
            map[data.ownerUid] = data.name;
          }
        });
        setBancasMap(map);
      },
      (bErr) => {
        console.warn("[AdminLilas] Aviso ao escutar coleção bancas:", bErr);
      },
    );

    return () => {
      unsub();
      unsubBancas();
    };
  }, []);

  // Merge propUsers and cloudUsers
  const mergedUsers = useMemo(() => {
    const map = new Map<string, User>();
    (propUsers || []).forEach((u) => {
      const key = u.firebaseUid || String(u.id);
      if (key) map.set(key, u);
    });
    cloudUsers.forEach((u) => {
      const key = u.firebaseUid || String(u.id);
      if (key) map.set(key, u);
    });
    return Array.from(map.values());
  }, [propUsers, cloudUsers]);

  // Current Admin User
  const adminAccount = useMemo(() => {
    if (!currentAdminUid) return mergedUsers[0] || null;
    return (
      mergedUsers.find(
        (u) => u.firebaseUid === currentAdminUid || String(u.id) === currentAdminUid,
      ) || null
    );
  }, [mergedUsers, currentAdminUid]);

  const adminBalance = useMemo(() => {
    return getUserLilasBalance(adminAccount);
  }, [adminAccount]);

  // 2. Listen to lilas_purchase receipts
  useEffect(() => {
    setLoadingReceipts(true);
    setReceiptsError(null);
    // Use flexible query to prevent composite index crashes
    const q = query(
      collection(firestoreDb, "receipts"),
      where("type", "==", "lilas_purchase"),
      limit(250),
    );

    const unsub = onSnapshot(
      q,
      (snap) => {
        const list: LilasPurchaseReceipt[] = [];
        snap.forEach((d) => {
          const item = d.data() as LilasPurchaseReceipt;
          list.push({ ...item, id: d.id || item.id });
        });
        // Sort in memory by timestamp descending
        list.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
        setLilasReceipts(list);
        setReceiptsError(null);
        setLoadingReceipts(false);
      },
      (err) => {
        console.warn("[AdminLilas] Aviso no listener de recibos:", err);
        setReceiptsError(err.message || "Falha ao carregar comprovativos de compras do Firebase.");
        setLoadingReceipts(false);
      },
    );

    return () => unsub();
  }, []);

  // 3. Listen to recent lilas_movements
  useEffect(() => {
    setMovementsError(null);
    const q = query(
      collection(firestoreDb, "lilas_movements"),
      orderBy("timestamp", "desc"),
      limit(250),
    );

    const unsub = onSnapshot(
      q,
      (snap) => {
        const list: LilasMovement[] = [];
        snap.forEach((d) => list.push(d.data() as LilasMovement));
        setAllMovements(list);
        setMovementsError(null);
      },
      (err) => {
        console.warn("[AdminLilas] Aviso no listener de movimentações:", err);
        setMovementsError(err.message || "Falha ao carregar histórico de movimentações.");
      },
    );

    return () => unsub();
  }, []);

  // Filtered Users List (Never hides users with 0 balance!)
  const filteredUsers = useMemo(() => {
    return mergedUsers
      .filter((u) => {
        // 1. Country filter
        if (countryFilter !== "all") {
          const isBR = u.country === "BR" || (u.phone && u.phone.startsWith("+55"));
          if (countryFilter === "BR" && !isBR) return false;
          if (countryFilter === "MZ" && isBR) return false;
        }

        // 2. Search query (name, phone, DUCMA code, ID)
        if (searchQuery.trim()) {
          const q = searchQuery.toLowerCase().trim();
          const matchesName = (u.fullName || u.shopName || u.ownerName || "")
            .toLowerCase()
            .includes(q);
          const matchesPhone = (u.phone || "").toLowerCase().includes(q);
          const matchesDucma = (u.ducmaCode || "").toLowerCase().includes(q);
          const matchesId = (u.firebaseUid || String(u.id) || "").toLowerCase().includes(q);
          return matchesName || matchesPhone || matchesDucma || matchesId;
        }

        return true;
      })
      .sort((a, b) => {
        // Prioritize negative balance (debts), then highest balance
        const balA = getUserLilasBalance(a);
        const balB = getUserLilasBalance(b);
        const debtA = getUserLilasDebt(a);
        const debtB = getUserLilasDebt(b);

        if (debtA > 0 && debtB === 0) return -1;
        if (debtB > 0 && debtA === 0) return 1;
        return balB - balA;
      });
  }, [mergedUsers, countryFilter, searchQuery]);

  // Filtered Receipts
  const filteredReceipts = useMemo(() => {
    return lilasReceipts.filter((r) => {
      // 1. Country filter
      if (countryFilter !== "all") {
        const isBR =
          r.userCountry === "BR" ||
          r.currency === "R$" ||
          (r.userPhone && r.userPhone.startsWith("+55"));
        if (countryFilter === "BR" && !isBR) return false;
        if (countryFilter === "MZ" && isBR) return false;
      }

      // 2. Status filter
      if (receiptFilter === "pending") {
        if (r.status !== "pending") return false;
      } else if (receiptFilter === "ai_approved") {
        if (!r.aiVerified || r.status !== "confirmed") return false;
      } else if (receiptFilter === "confirmed") {
        if (r.status !== "confirmed") return false;
      } else if (receiptFilter === "rejected") {
        if (r.status !== "rejected" && r.status !== "cancelled") return false;
      }

      // 3. Search query
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const matchesName = r.userName?.toLowerCase().includes(q);
        const matchesPhone = r.userPhone?.toLowerCase().includes(q);
        const matchesId = r.id?.toLowerCase().includes(q);
        const matchesDucma = r.userDucmaCode?.toLowerCase().includes(q);
        return matchesName || matchesPhone || matchesId || matchesDucma;
      }

      return true;
    });
  }, [lilasReceipts, receiptFilter, countryFilter, searchQuery]);

  // Filtered Movements
  const filteredMovements = useMemo(() => {
    return allMovements.filter((m) => {
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchesDesc = m.description?.toLowerCase().includes(q);
        const matchesUid = m.userUid?.toLowerCase().includes(q);
        const matchesBanca = m.bancaName?.toLowerCase().includes(q);
        return matchesDesc || matchesUid || matchesBanca;
      }
      return true;
    });
  }, [allMovements, searchQuery]);

  // Global KPIs (computed according to country filter)
  const kpis = useMemo(() => {
    let totalPurchasedLilas = 0;
    let totalPurchasedAmountMZ = 0;
    let totalPurchasedAmountBR = 0;
    let pendingCount = 0;
    let aiApprovedReviewCount = 0;

    lilasReceipts.forEach((r) => {
      const isBR =
        r.userCountry === "BR" ||
        r.currency === "R$" ||
        (r.userPhone && r.userPhone.startsWith("+55"));
      if (countryFilter === "BR" && !isBR) return;
      if (countryFilter === "MZ" && isBR) return;

      if (r.status === "confirmed") {
        totalPurchasedLilas += r.lilasAmount || 0;
        if (isBR) {
          totalPurchasedAmountBR += r.amount || 0;
        } else {
          totalPurchasedAmountMZ += r.amount || 0;
        }
        if (r.aiVerified && !r.adminConfirmed) {
          aiApprovedReviewCount++;
        }
      } else if (r.status === "pending") {
        pendingCount++;
      }
    });

    let totalCirculatingLilas = 0;
    let totalConsumedLilas = 0;
    let totalAssignedByAdmin = 0;
    let usersWithLilasCount = 0;
    let negativeBalanceUsersCount = 0;
    let totalDebtLilas = 0;

    mergedUsers.forEach((u) => {
      const isBR = u.country === "BR" || (u.phone && u.phone.startsWith("+55"));
      if (countryFilter === "BR" && !isBR) return;
      if (countryFilter === "MZ" && isBR) return;

      const bal = getUserLilasBalance(u);
      const debt = getUserLilasDebt(u);

      if (bal !== 0 || (u.lilasTotalEarned && u.lilasTotalEarned > 0)) {
        usersWithLilasCount++;
      }
      if (bal > 0) {
        totalCirculatingLilas += bal;
      }
      if (debt > 0) {
        negativeBalanceUsersCount++;
        totalDebtLilas += debt;
      }
      totalConsumedLilas += u.lilasTotalSpent || 0;
      totalAssignedByAdmin += u.lilasAdminAssignedTotal || 0;
    });

    return {
      totalPurchasedLilas: Number(totalPurchasedLilas.toFixed(4)),
      totalPurchasedAmountMZ: Number(totalPurchasedAmountMZ.toFixed(2)),
      totalPurchasedAmountBR: Number(totalPurchasedAmountBR.toFixed(2)),
      totalCirculatingLilas: Number(totalCirculatingLilas.toFixed(4)),
      totalConsumedLilas: Number(totalConsumedLilas.toFixed(4)),
      totalAssignedByAdmin: Number(totalAssignedByAdmin.toFixed(4)),
      usersWithLilasCount,
      negativeBalanceUsersCount,
      totalDebtLilas: Number(totalDebtLilas.toFixed(4)),
      pendingCount,
      aiApprovedReviewCount,
    };
  }, [lilasReceipts, mergedUsers, countryFilter]);

  // --- ACTIONS ---

  // Handle Approve Purchase (for pending receipt)
  const handleApprove = async (receipt: LilasPurchaseReceipt) => {
    setActionLoading(true);
    try {
      const res = await approveLilasPurchaseReceipt(receipt.id, currentAdminUid);
      triggerProcessing(
        `Compra de ${formatLilas(res.creditedAmount)} aprovada! Saldo do cliente: ${formatLilas(res.newBalance)}.`,
        3500,
        "success",
      );
    } catch (err: any) {
      console.error(err);
      triggerProcessing(err.message || "Erro ao aprovar comprovativo de Lilas.", 4000, "warning");
    } finally {
      setActionLoading(false);
    }
  };

  // Handle Manual Confirm (for already AI-approved receipt without duplicating credits)
  const handleManualConfirm = async (receipt: LilasPurchaseReceipt) => {
    setActionLoading(true);
    try {
      await confirmLilasPurchaseReceipt(receipt.id, currentAdminUid);
      triggerProcessing(
        "Compra validada e confirmada manualmente pelo administrador. Sem duplicação de saldo.",
        3500,
        "success",
      );
    } catch (err: any) {
      console.error(err);
      triggerProcessing(err.message || "Erro ao confirmar compra.", 4000, "warning");
    } finally {
      setActionLoading(false);
    }
  };

  // Handle Reject Purchase (reverts credits, generates debt for consumed Lilas, notifies buyer)
  const handleExecuteReject = async () => {
    if (!rejectModalReceipt) return;
    if (!rejectReason.trim()) {
      triggerProcessing("Indique o motivo da rejeição.", 3000, "warning");
      return;
    }

    setActionLoading(true);
    try {
      const res = await rejectLilasPurchaseReceipt(
        rejectModalReceipt.id,
        rejectReason.trim(),
        currentAdminUid,
      );
      if (res.revertedAmount > 0) {
        triggerProcessing(
          `Compra rejeitada! ${formatLilas(res.revertedAmount)} Lilas revertidas.${res.debtCreated > 0 ? ` Dívida criada: ${formatLilas(res.debtCreated)} Lilas.` : ""} Saldo atual: ${formatLilas(res.newBalance)}.`,
          4500,
          "warning",
        );
      } else {
        triggerProcessing("Comprovativo de Lilas rejeitado.", 3000, "info");
      }
      setRejectModalReceipt(null);
      setRejectReason("");
    } catch (err: any) {
      console.error(err);
      triggerProcessing(err.message || "Erro ao rejeitar comprovativo.", 4000, "warning");
    } finally {
      setActionLoading(false);
    }
  };

  // Handle Open User Movements
  const handleOpenUserMovements = (u: User) => {
    setViewingUserMovements(u);
    const targetUid = u.firebaseUid || String(u.id);
    if (targetUid) {
      setLoadingUserMovements(true);
      getUserLilasMovements(targetUid)
        .then(setUserMovementsList)
        .finally(() => setLoadingUserMovements(false));
    }
  };

  // Handle Open Direct Assign Modal
  const handleOpenAssignModal = (u: User) => {
    setAssignModalUser(u);
    setAssignStep("input");
    setAssignAmountInput("10");
    setAssignReasonCategory("Bonificação");
    setAssignNotesInput("");
  };

  // Calculations for Direct Assign Modal
  const assignDetails = useMemo(() => {
    if (!assignModalUser) return null;
    const isBR =
      assignModalUser.country === "BR" ||
      (assignModalUser.phone && assignModalUser.phone.startsWith("+55"));
    const currency: "MT" | "R$" = isBR ? "R$" : "MT";
    const ratePerLila = isBR ? 10 : 50;

    const numLilas = parseFloat(assignAmountInput) || 0;
    const monetaryEquivalent = Number((numLilas * ratePerLila).toFixed(2));

    const currentBalance = getUserLilasBalance(assignModalUser);
    const currentDebt = getUserLilasDebt(assignModalUser);

    let debtCompensated = 0;
    let netAvailableAdded = numLilas;
    let remainingDebt = 0;

    if (currentDebt > 0 && numLilas > 0) {
      debtCompensated = Number(Math.min(currentDebt, numLilas).toFixed(4));
      netAvailableAdded = Number((numLilas - debtCompensated).toFixed(4));
      remainingDebt = Number((currentDebt - debtCompensated).toFixed(4));
    }

    const projectedBalance = Number((currentBalance + numLilas).toFixed(4));

    return {
      numLilas,
      monetaryEquivalent,
      currency,
      ratePerLila,
      currentBalance,
      currentDebt,
      debtCompensated,
      netAvailableAdded,
      remainingDebt,
      projectedBalance,
      isBR,
    };
  }, [assignModalUser, assignAmountInput]);

  // Execute Direct Assign
  const handleExecuteAssignLilas = async () => {
    if (!assignModalUser || !assignDetails) return;
    const targetUid = assignModalUser.firebaseUid || String(assignModalUser.id);
    if (!targetUid) {
      triggerProcessing("Conta de utilizador sem identificador.", 3000, "warning");
      return;
    }

    if (assignDetails.numLilas <= 0) {
      triggerProcessing(
        "Informe uma quantidade de Lilas válida (maior que zero).",
        3000,
        "warning",
      );
      return;
    }

    setIsAssigning(true);
    try {
      const res: AdminAssignLilasResult = await adminAssignLilasToUser({
        targetUserUid: targetUid,
        lilasAmount: assignDetails.numLilas,
        reason: assignReasonCategory,
        adminNotes: assignNotesInput.trim(),
        adminUid: currentAdminUid,
        adminName: adminAccount?.fullName || adminAccount?.shopName || "Administrador",
      });

      triggerProcessing(
        `Atribuição de ${formatLilas(res.assignedAmount)} Lilas confirmada com sucesso! ${res.debtCompensated > 0 ? `(${formatLilas(res.debtCompensated)} amortizadas de dívida). ` : ""}Novo saldo: ${formatLilas(res.balanceAfter)}.`,
        4500,
        "success",
      );

      setAssignModalUser(null);
      setAssignStep("input");
    } catch (err: any) {
      console.error(err);
      triggerProcessing(
        err.message || "Erro ao executar atribuição administrativa.",
        4000,
        "warning",
      );
    } finally {
      setIsAssigning(false);
    }
  };

  return (
    <div className={`space-y-5 ${isModalMode ? "p-1" : ""}`}>
      {/* 1. Header & Admin Identity Bar */}
      <div className="bg-gradient-to-r from-purple-900 via-indigo-900 to-purple-950 text-white rounded-3xl p-5 sm:p-6 shadow-xl relative overflow-hidden">
        {/* Close button if modal */}
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="absolute top-4 right-4 p-2 bg-white/10 hover:bg-white/20 rounded-full text-white/80 hover:text-white transition-all cursor-pointer"
            title="Fechar Gestão Administrativa"
          >
            <X className="w-5 h-5" />
          </button>
        )}

        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div className="flex items-center space-x-3.5">
            <div className="w-12 h-12 rounded-2xl bg-yellow-400 text-neutral-900 flex items-center justify-center font-black shadow-md shrink-0">
              <Sparkles className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center space-x-2">
                <h1 className="text-xl sm:text-2xl font-black tracking-tight text-white">
                  Administração de Lilas
                </h1>
                <span className="text-[10px] bg-yellow-400 text-neutral-900 font-black px-2.5 py-0.5 rounded-full uppercase tracking-wider">
                  Área Exclusiva do Administrador
                </span>
              </div>
              <p className="text-xs text-purple-200 mt-1 max-w-xl">
                Atribuição direta de créditos, consulta de saldos e dívidas, auditoria de compras e
                gestão em tempo real.
              </p>
            </div>
          </div>

          {/* Admin's Own Balance Box & Direct Self-Assign Button (Section 1 & 5) */}
          <div className="flex items-center space-x-3 bg-white/10 backdrop-blur-md p-3.5 rounded-2xl border border-white/15 self-start md:self-auto">
            <div>
              <span className="text-[10px] font-bold uppercase text-purple-200 block">
                Saldo de Lilas do Administrador
              </span>
              <span className="text-xl sm:text-2xl font-black text-white font-mono">
                {formatLilas(adminBalance)}
              </span>
            </div>

            <div className="flex items-center space-x-2 flex-wrap gap-y-2">
              {adminAccount && (
                <button
                  type="button"
                  onClick={() => handleOpenAssignModal(adminAccount)}
                  className="px-3 py-2 bg-yellow-400 hover:bg-yellow-300 text-neutral-900 font-black text-xs rounded-xl shadow-md transition-all active:scale-95 cursor-pointer flex items-center space-x-1.5 shrink-0"
                  title="Atribuir Lilas diretamente à sua própria conta de administrador"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Atribuir à Minha Conta</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setIsQuickSelectUserModalOpen(true)}
                className="px-3 py-2 bg-white/20 hover:bg-white/30 text-white font-black text-xs rounded-xl shadow-sm transition-all active:scale-95 cursor-pointer flex items-center space-x-1.5 shrink-0"
                title="Atribuir Lilas a qualquer utilizador registado"
              >
                <UserIcon className="w-3.5 h-3.5 text-yellow-300" />
                <span>Atribuir a Utilizador</span>
              </button>
            </div>
          </div>
        </div>

        {/* Filters and Country Selector Bar */}
        <div className="mt-5 pt-4 border-t border-white/15 flex flex-wrap items-center justify-between gap-3">
          {/* Country Filter Buttons */}
          <div className="flex items-center space-x-1.5 text-xs">
            <span className="text-[11px] font-bold text-purple-200 mr-1 hidden sm:inline">
              Filtrar País:
            </span>
            {[
              { id: "all", label: "🌐 Todos os Países" },
              { id: "MZ", label: "🇲🇿 Moçambique (50 MT)" },
              { id: "BR", label: "🇧🇷 Brasil (R$ 10)" },
            ].map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setCountryFilter(c.id as any)}
                className={`px-3 py-1.5 rounded-xl font-bold transition-all cursor-pointer text-xs ${
                  countryFilter === c.id
                    ? "bg-white text-purple-950 shadow-sm font-black"
                    : "bg-white/10 hover:bg-white/20 text-purple-200"
                }`}
              >
                {c.label}
              </button>
            ))}
          </div>

          {/* Pending Alerts Badge */}
          <div className="flex items-center space-x-2 text-xs">
            {kpis.pendingCount > 0 && (
              <span className="px-2.5 py-1 bg-amber-400 text-neutral-900 font-black rounded-lg flex items-center space-x-1 animate-pulse">
                <Clock className="w-3.5 h-3.5" />
                <span>{kpis.pendingCount} compra(s) pendentes</span>
              </span>
            )}
            {kpis.aiApprovedReviewCount > 0 && (
              <span className="px-2.5 py-1 bg-emerald-400 text-neutral-950 font-black rounded-lg flex items-center space-x-1">
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>{kpis.aiApprovedReviewCount} aprovações IA para revisão</span>
              </span>
            )}
          </div>
        </div>
      </div>

      {/* 2. Global KPIs Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {/* Card 1: Compras */}
        <div className="p-4 bg-white rounded-2xl border border-neutral-200 shadow-2xs space-y-1">
          <span className="text-[10px] font-black text-neutral-400 uppercase tracking-wider block">
            Compras de Lilas
          </span>
          <div className="text-xl font-black text-purple-950 font-mono">
            {formatLilas(kpis.totalPurchasedLilas)}
          </div>
          <span className="text-[10px] text-neutral-500 block">
            {kpis.totalPurchasedAmountMZ > 0 &&
              `${kpis.totalPurchasedAmountMZ.toLocaleString()} MT`}
            {kpis.totalPurchasedAmountMZ > 0 && kpis.totalPurchasedAmountBR > 0 && " • "}
            {kpis.totalPurchasedAmountBR > 0 && `R$ ${kpis.totalPurchasedAmountBR.toFixed(2)}`}
            {kpis.totalPurchasedAmountMZ === 0 &&
              kpis.totalPurchasedAmountBR === 0 &&
              "Nenhuma compra"}
          </span>
        </div>

        {/* Card 2: Em Circulação */}
        <div className="p-4 bg-white rounded-2xl border border-neutral-200 shadow-2xs space-y-1">
          <span className="text-[10px] font-black text-neutral-400 uppercase tracking-wider block">
            Saldos em Circulação
          </span>
          <div className="text-xl font-black text-emerald-700 font-mono">
            {formatLilas(kpis.totalCirculatingLilas)}
          </div>
          <span className="text-[10px] text-neutral-500 block">
            {kpis.usersWithLilasCount} utilizador(es) com atividade
          </span>
        </div>

        {/* Card 3: Atribuído pelo Admin */}
        <div className="p-4 bg-white rounded-2xl border border-neutral-200 shadow-2xs space-y-1">
          <span className="text-[10px] font-black text-neutral-400 uppercase tracking-wider block">
            Atribuído por Administração
          </span>
          <div className="text-xl font-black text-indigo-700 font-mono">
            {formatLilas(kpis.totalAssignedByAdmin)}
          </div>
          <span className="text-[10px] text-neutral-500 block">
            Lilas disponibilizadas diretamente
          </span>
        </div>

        {/* Card 4: Dívidas / Saldos Negativos */}
        <div
          className={`p-4 rounded-2xl border shadow-2xs space-y-1 ${
            kpis.negativeBalanceUsersCount > 0
              ? "bg-red-50/80 border-red-300 text-red-900"
              : "bg-white border-neutral-200 text-neutral-800"
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-black uppercase tracking-wider block">
              Dívidas de Lilas
            </span>
            {kpis.negativeBalanceUsersCount > 0 && (
              <span className="text-[9px] bg-red-600 text-white font-black px-1.5 py-0.2 rounded">
                {kpis.negativeBalanceUsersCount} conta(s)
              </span>
            )}
          </div>
          <div className="text-xl font-black font-mono">{formatLilas(kpis.totalDebtLilas)}</div>
          <span className="text-[10px] opacity-80 block">
            {kpis.totalDebtLilas > 0
              ? "Compensação automática em novas recargas"
              : "Nenhuma dívida pendente"}
          </span>
        </div>
      </div>

      {/* 3. Sub-tabs Navigation & Global Search */}
      <div className="flex items-center justify-between border-b border-neutral-200 pb-3 flex-wrap gap-2">
        <div className="flex items-center space-x-2">
          {/* Tab: Users */}
          <button
            type="button"
            onClick={() => setActiveTab("users")}
            className={`px-3.5 py-2 rounded-xl text-xs font-black transition-all cursor-pointer flex items-center space-x-1.5 ${
              activeTab === "users"
                ? "bg-purple-700 text-white shadow-sm"
                : "bg-neutral-100 hover:bg-neutral-200 text-neutral-700"
            }`}
          >
            <UserIcon className="w-3.5 h-3.5" />
            <span>Contas de Utilizadores ({filteredUsers.length})</span>
          </button>

          {/* Tab: Receipts */}
          <button
            type="button"
            onClick={() => setActiveTab("receipts")}
            className={`px-3.5 py-2 rounded-xl text-xs font-black transition-all cursor-pointer flex items-center space-x-1.5 ${
              activeTab === "receipts"
                ? "bg-purple-700 text-white shadow-sm"
                : "bg-neutral-100 hover:bg-neutral-200 text-neutral-700"
            }`}
          >
            <Coins className="w-3.5 h-3.5" />
            <span>Compras & Comprovantes ({filteredReceipts.length})</span>
            {kpis.pendingCount > 0 && (
              <span className="bg-amber-400 text-neutral-900 text-[9px] font-extrabold px-1.5 py-0.2 rounded-full">
                {kpis.pendingCount}
              </span>
            )}
          </button>

          {/* Tab: Movements */}
          <button
            type="button"
            onClick={() => setActiveTab("movements")}
            className={`px-3.5 py-2 rounded-xl text-xs font-black transition-all cursor-pointer flex items-center space-x-1.5 ${
              activeTab === "movements"
                ? "bg-purple-700 text-white shadow-sm"
                : "bg-neutral-100 hover:bg-neutral-200 text-neutral-700"
            }`}
          >
            <Clock className="w-3.5 h-3.5" />
            <span>Movimentações Globais ({allMovements.length})</span>
          </button>
        </div>

        {/* Search Input */}
        <div className="relative min-w-[240px]">
          <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Pesquisar nome, telefone, DUCMA..."
            className="w-full pl-8 pr-3 py-2 text-xs bg-white border border-neutral-200 rounded-xl focus:outline-none focus:border-purple-600 shadow-2xs"
          />
        </div>
      </div>

      {/* 4. TAB 1: LISTA DE CONTAS E SALDOS (SECTION 2 & 3) */}
      {activeTab === "users" && (
        <div className="bg-white rounded-3xl border border-neutral-200 overflow-hidden shadow-2xs">
          <div className="p-3.5 bg-neutral-50/80 border-b border-neutral-200 flex items-center justify-between text-xs text-neutral-600">
            <span className="font-bold">
              Todas as Contas Registadas • Dados em Tempo Real do Firebase
            </span>
            <span className="text-[11px] text-neutral-400">
              {filteredUsers.length} conta(s) encontrada(s)
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-neutral-50 border-b border-neutral-200 text-neutral-500 font-black uppercase text-[10px] tracking-wider">
                <tr>
                  <th className="py-3 px-4">Utilizador / Contacto</th>
                  <th className="py-3 px-4">Banco Principal</th>
                  <th className="py-3 px-4">País & Moeda</th>
                  <th className="py-3 px-4">Saldo Atual</th>
                  <th className="py-3 px-4">Compras</th>
                  <th className="py-3 px-4">Atribuído Admin</th>
                  <th className="py-3 px-4">Utilizadas</th>
                  <th className="py-3 px-4">Dívida de Lilas</th>
                  <th className="py-3 px-4 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100">
                {usersError ? (
                  <tr>
                    <td colSpan={9} className="py-8 text-center px-4">
                      <div className="p-4 bg-red-50 border border-red-200 rounded-2xl max-w-lg mx-auto text-red-900 text-xs space-y-2">
                        <div className="flex items-center justify-center space-x-2 font-bold text-red-700">
                          <AlertTriangle className="w-4 h-4" />
                          <span>Erro ao consultar contas no Firebase</span>
                        </div>
                        <p className="text-[11px] font-mono text-red-800">{usersError}</p>
                        <button
                          type="button"
                          onClick={() => {
                            setLoadingUsers(true);
                            setUsersError(null);
                            getAllUsersFromCloud()
                              .then((l) => {
                                if (l && l.length > 0) setCloudUsers(l);
                              })
                              .catch((e) => setUsersError(e.message))
                              .finally(() => setLoadingUsers(false));
                          }}
                          className="px-3 py-1.5 bg-red-700 text-white rounded-xl font-bold cursor-pointer hover:bg-red-800 inline-flex items-center space-x-1"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          <span>Tentar Novamente</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                ) : loadingUsers && filteredUsers.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="py-8 text-center text-neutral-400">
                      A carregar contas em tempo real do Firebase...
                    </td>
                  </tr>
                ) : filteredUsers.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="py-8 text-center text-neutral-400">
                      Nenhuma conta encontrada com os filtros selecionados.
                    </td>
                  </tr>
                ) : (
                  filteredUsers.map((u) => {
                    const uUid = u.firebaseUid || String(u.id);
                    const bal = getUserLilasBalance(u);
                    const debt = getUserLilasDebt(u);
                    const isBR = u.country === "BR" || (u.phone && u.phone.startsWith("+55"));
                    const isCurrentUser =
                      u.firebaseUid === currentAdminUid || String(u.id) === currentAdminUid;

                    // Calculations from movements as fallback if summary fields are 0
                    const userMovs = allMovements.filter((m) => m.userUid === uUid);
                    const movsPurchased = userMovs
                      .filter((m) => m.operationType === "purchase" || m.type === "credit")
                      .reduce((sum, m) => sum + m.amount, 0);
                    const movsAssigned = userMovs
                      .filter((m) => m.operationType === "admin_assignment")
                      .reduce((sum, m) => sum + m.amount, 0);
                    const movsSpent = userMovs
                      .filter((m) => m.type === "debit")
                      .reduce((sum, m) => sum + m.amount, 0);

                    const totalPurchased =
                      u.lilasTotalPurchased ||
                      (u as any).lilasPurchasedTotal ||
                      u.lilasTotalEarned ||
                      movsPurchased ||
                      0;
                    const totalAdminAssigned = u.lilasAdminAssignedTotal || movsAssigned || 0;
                    const totalSpent = u.lilasTotalSpent || movsSpent || 0;

                    const bancaName =
                      u.primaryBancaName ||
                      (uUid ? bancasMap[uUid] : "") ||
                      u.shopName ||
                      "Banca Principal";

                    return (
                      <tr
                        key={u.firebaseUid || u.id}
                        className="hover:bg-neutral-50/80 transition-colors"
                      >
                        {/* 1. Nome do Utilizador */}
                        <td className="py-3.5 px-4">
                          <div className="flex items-center space-x-2">
                            <div>
                              <span className="font-black text-neutral-900 block truncate max-w-[170px]">
                                {u.fullName || u.shopName || u.ownerName || "Sem nome"}
                              </span>
                              <span className="text-[10px] text-neutral-400 font-mono block">
                                {u.phone || "Sem telefone"}
                                {u.ducmaCode ? ` • ${u.ducmaCode}` : ""}
                              </span>
                            </div>
                            {isCurrentUser && (
                              <span className="text-[9px] bg-purple-100 text-purple-900 font-extrabold px-1.5 py-0.2 rounded">
                                Você (Admin)
                              </span>
                            )}
                          </div>
                        </td>

                        {/* 2. Banco Principal */}
                        <td className="py-3.5 px-4">
                          <span className="text-neutral-800 font-medium truncate block max-w-[130px]">
                            {bancaName}
                          </span>
                        </td>

                        {/* 3. País e Moeda */}
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-lg bg-neutral-100 text-neutral-800 inline-flex items-center space-x-1">
                            <span>{isBR ? "🇧🇷 Brasil" : "🇲🇿 Moçambique"}</span>
                            <span className="text-neutral-400 font-mono">
                              • {isBR ? "R$" : "MT"}
                            </span>
                          </span>
                        </td>

                        {/* 4. Saldo Atual */}
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <span
                            className={`font-mono font-black text-sm ${bal < 0 ? "text-red-600" : "text-purple-950"}`}
                          >
                            {formatLilas(bal)}
                          </span>
                        </td>

                        {/* 5. Compras */}
                        <td className="py-3.5 px-4 font-mono text-neutral-600 whitespace-nowrap">
                          {formatLilas(totalPurchased)}
                        </td>

                        {/* 6. Atribuído Admin */}
                        <td className="py-3.5 px-4 font-mono text-indigo-700 font-bold whitespace-nowrap">
                          {formatLilas(totalAdminAssigned)}
                        </td>

                        {/* 7. Utilizadas */}
                        <td className="py-3.5 px-4 font-mono text-neutral-600 whitespace-nowrap">
                          {formatLilas(totalSpent)}
                        </td>

                        {/* 8. Dívida de Lilas */}
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          {debt > 0 ? (
                            <span className="px-2 py-0.5 bg-red-100 text-red-800 font-mono font-black text-[11px] rounded-lg border border-red-200 inline-block">
                              {formatLilas(debt)} dívida
                            </span>
                          ) : (
                            <span className="text-neutral-400 font-mono text-[11px]">0</span>
                          )}
                        </td>

                        {/* 9. Ações: BOTÃO ATRIBUIR LILAS & VER HISTÓRICO */}
                        <td className="py-3.5 px-4 text-right whitespace-nowrap">
                          <div className="flex items-center justify-end space-x-2">
                            {/* BOTÃO ATRIBUIR LILAS */}
                            <button
                              type="button"
                              onClick={() => handleOpenAssignModal(u)}
                              className="px-3 py-1.5 bg-purple-700 hover:bg-purple-800 text-white font-black text-xs rounded-xl shadow-xs transition-all active:scale-95 cursor-pointer flex items-center space-x-1"
                              title="Atribuir Lilas diretamente a esta conta"
                            >
                              <Send className="w-3.5 h-3.5 text-yellow-300" />
                              <span>Atribuir Lilas</span>
                            </button>

                            {/* VER HISTÓRICO */}
                            <button
                              type="button"
                              onClick={() => handleOpenUserMovements(u)}
                              className="px-2.5 py-1.5 bg-neutral-100 hover:bg-neutral-200 text-neutral-700 font-bold text-xs rounded-xl transition-all cursor-pointer"
                              title="Ver histórico de movimentações desta conta"
                            >
                              Histórico
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 5. TAB 2: COMPRAS E COMPROVANTES (SECTION 6) */}
      {activeTab === "receipts" && (
        <div className="space-y-4">
          {/* Status Filter */}
          <div className="flex items-center space-x-1.5 overflow-x-auto pb-1 text-xs">
            {[
              { id: "all", label: "Todos os Comprovativos" },
              { id: "pending", label: "🟡 Pendentes de Aprovação" },
              { id: "ai_approved", label: "🤖 Aprovados por IA" },
              { id: "confirmed", label: "🟢 Confirmados" },
              { id: "rejected", label: "🔴 Rejeitados / Anulados" },
            ].map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setReceiptFilter(f.id as any)}
                className={`px-3 py-1.5 rounded-xl font-bold transition-all cursor-pointer whitespace-nowrap ${
                  receiptFilter === f.id
                    ? "bg-neutral-900 text-white shadow-xs font-black"
                    : "bg-neutral-100 hover:bg-neutral-200 text-neutral-600"
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          {receiptsError ? (
            <div className="p-6 bg-red-50 border border-red-200 rounded-2xl text-center max-w-lg mx-auto text-red-900 text-xs space-y-2">
              <div className="flex items-center justify-center space-x-2 font-bold text-red-700">
                <AlertTriangle className="w-4 h-4" />
                <span>Erro ao carregar comprovativos</span>
              </div>
              <p className="text-[11px] font-mono text-red-800">{receiptsError}</p>
            </div>
          ) : loadingReceipts && filteredReceipts.length === 0 ? (
            <div className="p-8 text-center bg-white rounded-2xl border border-neutral-200 text-neutral-400 text-xs">
              A carregar comprovativos...
            </div>
          ) : filteredReceipts.length === 0 ? (
            <div className="p-8 text-center bg-white rounded-2xl border border-neutral-200 text-neutral-400 text-xs">
              Nenhum comprovativo de compra de Lilas encontrado para este filtro.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {filteredReceipts.map((rcpt) => {
                const isPending = rcpt.status === "pending";
                const isConfirmed = rcpt.status === "confirmed";
                const isCancelled = rcpt.status === "cancelled";
                const isRejected = rcpt.status === "rejected";
                const isAiApproved = Boolean(rcpt.aiVerified && isConfirmed);

                return (
                  <div
                    key={rcpt.id}
                    className="p-4 bg-white rounded-2xl border border-neutral-200 hover:border-purple-300 transition-all shadow-2xs space-y-3 flex flex-col justify-between"
                  >
                    <div className="space-y-2.5">
                      {/* Top Header */}
                      <div className="flex items-center justify-between">
                        <div className="flex items-center space-x-2">
                          <span
                            className={`px-2 py-0.5 text-[9px] font-black uppercase rounded ${
                              isPending
                                ? "bg-amber-100 text-amber-900"
                                : isAiApproved && !rcpt.adminConfirmed
                                  ? "bg-purple-100 text-purple-900"
                                  : isConfirmed
                                    ? "bg-emerald-100 text-emerald-900"
                                    : isCancelled
                                      ? "bg-neutral-200 text-neutral-800"
                                      : "bg-red-100 text-red-900"
                            }`}
                          >
                            {isPending
                              ? "🟡 Pendente"
                              : isAiApproved && !rcpt.adminConfirmed
                                ? "🤖 Aprovado IA (Revisão)"
                                : isConfirmed
                                  ? "🟢 Aprovado / Confirmado"
                                  : isCancelled
                                    ? "⚪ Anulado"
                                    : "🔴 Rejeitado"}
                          </span>
                          <span className="text-[10px] text-neutral-400 font-mono">
                            {rcpt.id.slice(-8)}
                          </span>
                        </div>
                        <span className="text-[10px] text-neutral-400 font-medium">
                          {safeFormatDateTime(rcpt.createdAt, "pt-PT") || "Recente"}
                        </span>
                      </div>

                      {/* User & Values */}
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <h4 className="text-sm font-black text-neutral-900">{rcpt.userName}</h4>
                          <span className="text-[11px] text-neutral-500 font-mono block">
                            {rcpt.userPhone || rcpt.userId.slice(0, 12)}
                            {rcpt.userDucmaCode ? ` • ${rcpt.userDucmaCode}` : ""}
                          </span>
                          {rcpt.targetDetails && (
                            <span className="text-[10px] text-purple-700 font-semibold block mt-0.5">
                              Destino: {rcpt.targetDetails}
                            </span>
                          )}
                        </div>

                        <div className="text-right">
                          <span className="text-base font-black text-purple-900 font-mono block">
                            +{formatLilas(rcpt.lilasAmount)}
                          </span>
                          <span className="text-xs font-bold text-neutral-600 block">
                            {rcpt.amount} {rcpt.currency} •{" "}
                            {(rcpt.paymentMethod || "").toUpperCase()}
                          </span>
                        </div>
                      </div>

                      {/* Receipt Image / Text Preview */}
                      {rcpt.receiptUrl && (
                        <div
                          className="rounded-xl overflow-hidden border border-neutral-200 bg-neutral-50 max-h-32 flex items-center justify-center cursor-pointer group relative"
                          onClick={() => setPreviewImage(rcpt.receiptUrl || null)}
                        >
                          <img
                            src={rcpt.receiptUrl}
                            alt="Comprovativo"
                            className="max-h-32 object-contain"
                          />
                          <div className="absolute inset-0 bg-black/30 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white text-xs font-bold">
                            <Eye className="w-4 h-4 mr-1" />
                            <span>Ampliar Comprovativo</span>
                          </div>
                        </div>
                      )}
                      {rcpt.receiptText && (
                        <div className="p-2.5 bg-neutral-50 border border-neutral-200 rounded-xl text-[10px] font-mono text-neutral-700 max-h-20 overflow-y-auto">
                          {rcpt.receiptText}
                        </div>
                      )}

                      {/* AI Verification Diagnostic */}
                      {rcpt.aiVerificationResult && (
                        <div
                          className={`p-2.5 rounded-xl border text-[10px] space-y-1 ${
                            rcpt.aiVerified
                              ? "bg-emerald-50/80 border-emerald-200 text-emerald-950"
                              : "bg-amber-50/80 border-amber-200 text-amber-950"
                          }`}
                        >
                          <div className="flex items-center justify-between font-bold">
                            <span className="flex items-center space-x-1">
                              <Sparkles className="w-3 h-3 text-purple-600 shrink-0" />
                              <span>
                                Auditoria IA:{" "}
                                {rcpt.aiVerified ? "Aprovado Automático" : "Análise Manual"}
                              </span>
                            </span>
                            {rcpt.aiVerificationResult.transactionId && (
                              <span className="font-mono text-[9px] opacity-80">
                                ID: {rcpt.aiVerificationResult.transactionId}
                              </span>
                            )}
                          </div>
                          {rcpt.aiVerificationResult.explanation && (
                            <p className="text-[10px] leading-snug opacity-90">
                              {rcpt.aiVerificationResult.explanation}
                            </p>
                          )}
                        </div>
                      )}

                      {/* Admin Confirmation Badge */}
                      {rcpt.adminConfirmed && (
                        <div className="p-2 bg-emerald-50 border border-emerald-200 rounded-xl text-[10px] text-emerald-800 font-bold flex items-center space-x-1.5">
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                          <span>Verificado e Confirmado Manualmente pelo Administrador</span>
                        </div>
                      )}

                      {/* Rejection / Cancellation Notes */}
                      {rcpt.rejectedReason && (
                        <p className="text-[10px] text-red-600 bg-red-50 p-2 rounded-lg font-medium">
                          <strong>Motivo da Rejeição:</strong> {rcpt.rejectedReason}
                        </p>
                      )}
                      {rcpt.cancelledReason && (
                        <p className="text-[10px] text-neutral-700 bg-neutral-100 p-2 rounded-lg font-medium">
                          <strong>Motivo da Anulação:</strong> {rcpt.cancelledReason}
                        </p>
                      )}
                    </div>

                    {/* Action buttons (Section 6) */}
                    <div className="pt-2 border-t border-neutral-100 flex items-center justify-between gap-2">
                      {/* PENDING: APPROVE OR REJECT */}
                      {isPending && (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              setRejectModalReceipt(rcpt);
                              setRejectReason("");
                            }}
                            disabled={actionLoading}
                            className="flex-1 py-2 bg-red-50 hover:bg-red-100 text-red-700 text-xs font-bold rounded-xl transition-all cursor-pointer flex items-center justify-center space-x-1"
                          >
                            <XCircle className="w-3.5 h-3.5" />
                            <span>Rejeitar</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleApprove(rcpt)}
                            disabled={actionLoading}
                            className="flex-1 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black rounded-xl transition-all cursor-pointer shadow-xs flex items-center justify-center space-x-1"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Aprovar Compra</span>
                          </button>
                        </>
                      )}

                      {/* CONFIRMED / AI-APPROVED: CONFIRM OR REJECT */}
                      {isConfirmed && (
                        <div className="flex items-center justify-between w-full gap-2">
                          {!rcpt.adminConfirmed ? (
                            <button
                              type="button"
                              onClick={() => handleManualConfirm(rcpt)}
                              disabled={actionLoading}
                              className="flex-1 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black rounded-xl transition-all cursor-pointer shadow-xs flex items-center justify-center space-x-1"
                              title="Confirmar manualmente esta compra já aprovada pela IA (sem duplicar créditos)"
                            >
                              <Check className="w-3.5 h-3.5" />
                              <span>Confirmar Compra</span>
                            </button>
                          ) : (
                            <span className="text-[10px] text-emerald-700 font-bold flex items-center space-x-1">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>Créditos validados</span>
                            </span>
                          )}

                          <button
                            type="button"
                            onClick={() => {
                              setRejectModalReceipt(rcpt);
                              setRejectReason("");
                            }}
                            disabled={actionLoading}
                            className="px-3 py-2 bg-red-50 hover:bg-red-100 text-red-700 text-xs font-bold rounded-xl transition-all cursor-pointer flex items-center space-x-1"
                            title="Rejeitar esta compra e reverter créditos (converte créditos utilizados em dívida)"
                          >
                            <Undo2 className="w-3.5 h-3.5" />
                            <span>Rejeitar / Anular</span>
                          </button>
                        </div>
                      )}

                      {(isCancelled || isRejected) && (
                        <span className="text-[10px] text-neutral-400 font-medium">
                          Processamento finalizado
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* 6. TAB 3: MOVIMENTAÇÕES GLOBAIS */}
      {activeTab === "movements" && (
        <div className="bg-white rounded-3xl border border-neutral-200 overflow-hidden shadow-2xs">
          <div className="p-3.5 bg-neutral-50/80 border-b border-neutral-200 text-xs text-neutral-600 font-bold">
            Histórico Global de Movimentações de Lilas (Tempo Real)
          </div>

          <div className="divide-y divide-neutral-100 max-h-[550px] overflow-y-auto">
            {movementsError ? (
              <div className="p-6 bg-red-50 border border-red-200 rounded-2xl text-center max-w-lg mx-auto text-red-900 text-xs space-y-2 m-4">
                <div className="flex items-center justify-center space-x-2 font-bold text-red-700">
                  <AlertTriangle className="w-4 h-4" />
                  <span>Erro ao carregar movimentações</span>
                </div>
                <p className="text-[11px] font-mono text-red-800">{movementsError}</p>
              </div>
            ) : filteredMovements.length === 0 ? (
              <div className="p-8 text-center text-neutral-400 text-xs">
                Nenhuma movimentação de Lilas encontrada.
              </div>
            ) : (
              filteredMovements.map((mov) => {
                const isDebit = mov.type === "debit";
                const isAdjustment = mov.type === "adjustment";

                return (
                  <div
                    key={mov.id}
                    className="p-3.5 flex items-center justify-between hover:bg-neutral-50 transition-colors text-xs"
                  >
                    <div className="flex items-center space-x-3 min-w-0">
                      <div
                        className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                          isDebit
                            ? "bg-red-50 text-red-600"
                            : isAdjustment
                              ? "bg-amber-50 text-amber-600"
                              : "bg-emerald-50 text-emerald-600"
                        }`}
                      >
                        {isDebit ? (
                          <ArrowUpRight className="w-4 h-4" />
                        ) : (
                          <ArrowDownLeft className="w-4 h-4" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <span className="font-bold text-neutral-900 block truncate">
                          {mov.description || "Movimentação de Lilas"}
                        </span>
                        <div className="flex items-center space-x-2 text-[10px] text-neutral-400 mt-0.5">
                          <span className="font-mono">{mov.userUid?.slice(0, 10)}</span>
                          <span>•</span>
                          <span>{safeFormatDateTime(mov.createdAt, "pt-PT") || "Recente"}</span>
                          {mov.bancaName && (
                            <>
                              <span>•</span>
                              <span className="text-neutral-600 truncate">{mov.bancaName}</span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <span
                        className={`font-black font-mono block ${
                          isDebit
                            ? "text-red-600"
                            : isAdjustment
                              ? "text-amber-700"
                              : "text-emerald-600"
                        }`}
                      >
                        {isDebit ? "-" : "+"}
                        {formatLilas(mov.amount)}
                      </span>
                      <span className="text-[10px] text-neutral-400 font-mono block">
                        Saldo: {formatLilas(mov.balanceAfter)}
                      </span>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* ============================================================== */}
      {/* MODAL: ATRIBUIR LILAS (SECTION 3 & 4) */}
      {/* ============================================================== */}
      {assignModalUser && assignDetails && (
        <PortalModal>
          <div
            className="fixed inset-0 z-[70] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
            onClick={(e) => {
              if (e.target === e.currentTarget && !isAssigning) setAssignModalUser(null);
            }}
          >
            <div
              className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl space-y-4 border border-neutral-100"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Header */}
              <div className="flex items-center justify-between border-b border-neutral-100 pb-3">
                <div className="flex items-center space-x-2.5">
                  <div className="p-2 bg-purple-100 text-purple-900 rounded-xl">
                    <Send className="w-5 h-5 text-purple-700" />
                  </div>
                  <div>
                    <h3 className="font-black text-base text-neutral-900">Atribuir Lilas</h3>
                    <span className="text-[11px] text-neutral-500 font-medium">
                      Atribuição direta pelo administrador sem necessidade de DUCMA
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={isAssigning}
                  onClick={() => setAssignModalUser(null)}
                  className="p-1.5 text-neutral-400 hover:text-neutral-700 rounded-full cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* STAGE 1: FORMULÁRIO DE ENTRADA */}
              {assignStep === "input" && (
                <div className="space-y-4">
                  {/* Informações da Conta Destinatária */}
                  <div className="p-3.5 bg-purple-50/70 border border-purple-200/80 rounded-2xl space-y-2">
                    <div className="flex items-center justify-between">
                      <div>
                        <span className="text-[10px] font-bold text-purple-700 uppercase block">
                          Conta Destinatária:
                        </span>
                        <strong className="text-sm font-black text-purple-950 block">
                          {assignModalUser.fullName ||
                            assignModalUser.shopName ||
                            assignModalUser.ownerName ||
                            "Utilizador"}
                        </strong>
                        <span className="text-[11px] text-neutral-500 font-mono">
                          {assignModalUser.phone || "Sem contacto"}
                          {assignModalUser.primaryBancaName
                            ? ` • ${assignModalUser.primaryBancaName}`
                            : ""}
                        </span>
                      </div>
                      <div className="text-right">
                        <span className="text-[10px] font-bold text-neutral-500 uppercase block">
                          País & Moeda:
                        </span>
                        <span className="text-xs font-black text-neutral-800">
                          {assignDetails.isBR ? "🇧🇷 Brasil (R$)" : "🇲🇿 Moçambique (MT)"}
                        </span>
                      </div>
                    </div>

                    <div className="pt-2 border-t border-purple-100 flex items-center justify-between text-xs">
                      <div>
                        <span className="text-neutral-500">Saldo Atual: </span>
                        <strong className="font-mono text-purple-950">
                          {formatLilas(assignDetails.currentBalance)}
                        </strong>
                      </div>
                      {assignDetails.currentDebt > 0 && (
                        <div>
                          <span className="text-red-600 font-bold">⚠️ Dívida Existente: </span>
                          <strong className="font-mono text-red-700">
                            {formatLilas(assignDetails.currentDebt)} Lilas
                          </strong>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Alerta de Dívida se houver */}
                  {assignDetails.currentDebt > 0 && (
                    <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-900 space-y-1">
                      <p className="font-bold flex items-center space-x-1">
                        <AlertTriangle className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                        <span>Regra de Compensação de Dívida Ativa:</span>
                      </p>
                      <p className="text-[11px] leading-relaxed">
                        Esta conta possui uma dívida de{" "}
                        <strong>{formatLilas(assignDetails.currentDebt)} Lilas</strong>. A
                        atribuição amortizará a dívida primeiro e disponibilizará apenas o saldo
                        restante.
                      </p>
                    </div>
                  )}

                  {/* Campo de Quantidade e Cálculo Automático do Valor Equivalente */}
                  <div className="space-y-1.5">
                    <label className="block text-xs font-black text-neutral-800 uppercase tracking-wide">
                      Quantidade de Lilas a Atribuir:
                    </label>
                    <div className="relative">
                      <input
                        type="number"
                        min="0.01"
                        step="1"
                        value={assignAmountInput}
                        onChange={(e) => setAssignAmountInput(e.target.value)}
                        placeholder="Ex: 10"
                        className="w-full p-3.5 bg-neutral-50 border-2 border-purple-200 rounded-2xl text-lg font-black font-mono text-purple-950 focus:outline-none focus:border-purple-600 pr-16"
                      />
                      <span className="absolute right-4 top-1/2 -translate-y-1/2 text-xs font-black text-purple-700 uppercase">
                        Lilas
                      </span>
                    </div>

                    {/* Atalhos de Quantidades */}
                    <div className="flex items-center space-x-2 pt-1">
                      {[5, 10, 20, 50, 100].map((val) => (
                        <button
                          key={val}
                          type="button"
                          onClick={() => setAssignAmountInput(String(val))}
                          className="px-2.5 py-1 bg-neutral-100 hover:bg-purple-100 hover:text-purple-900 rounded-lg text-xs font-bold text-neutral-700 transition-colors cursor-pointer"
                        >
                          +{val}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Valor Monetário Equivalente (Cálculo Automático) */}
                  <div className="p-4 bg-gradient-to-br from-neutral-50 to-purple-50/40 rounded-2xl border border-purple-100 flex items-center justify-between">
                    <div>
                      <span className="text-[10px] font-black text-neutral-500 uppercase tracking-wider block">
                        Valor Monetário Equivalente (
                        {assignDetails.isBR
                          ? "Regra Brasil: 1 Lila = R$ 10"
                          : "Regra Moçambique: 1 Lila = 50 MT"}
                        )
                      </span>
                      <div className="text-xl font-black text-neutral-900 font-mono mt-0.5">
                        {assignDetails.monetaryEquivalent.toLocaleString()} {assignDetails.currency}
                      </div>
                    </div>
                    <div className="text-right">
                      <span className="text-[10px] font-bold text-purple-700 block">
                        Quantidade
                      </span>
                      <span className="text-base font-black text-purple-950 font-mono">
                        {formatLilas(assignDetails.numLilas)}
                      </span>
                    </div>
                  </div>

                  {/* Motivo da Atribuição (Predefinido obrigatório + Notas adicionais) */}
                  <div className="space-y-2">
                    <label className="block text-xs font-black text-neutral-800 uppercase tracking-wide">
                      Motivo da Atribuição:
                    </label>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                      {ASSIGN_REASONS.map((r) => (
                        <button
                          key={r}
                          type="button"
                          onClick={() => setAssignReasonCategory(r)}
                          className={`py-2 px-2.5 rounded-xl text-xs font-bold transition-all cursor-pointer border text-center truncate ${
                            assignReasonCategory === r
                              ? "bg-purple-700 text-white border-purple-700 shadow-xs font-black"
                              : "bg-neutral-50 hover:bg-neutral-100 text-neutral-700 border-neutral-200"
                          }`}
                        >
                          {r}
                        </button>
                      ))}
                    </div>

                    <div className="pt-1">
                      <label className="block text-[11px] font-bold text-neutral-600 mb-1">
                        Notas / Observações do Administrador (Opcional):
                      </label>
                      <textarea
                        rows={2}
                        value={assignNotesInput}
                        onChange={(e) => setAssignNotesInput(e.target.value)}
                        placeholder="Ex: Bonificação de apoio à banca, campanha de crescimento, suporte direto..."
                        className="w-full p-2.5 bg-neutral-50 border border-neutral-200 rounded-xl text-xs text-neutral-900 focus:outline-none focus:border-purple-600"
                      />
                    </div>
                  </div>

                  {/* Botões */}
                  <div className="flex items-center space-x-2 pt-2">
                    <button
                      type="button"
                      onClick={() => setAssignModalUser(null)}
                      className="flex-1 py-3 bg-neutral-100 hover:bg-neutral-200 text-neutral-700 text-xs font-bold rounded-xl transition-all cursor-pointer"
                    >
                      Cancelar
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (assignDetails.numLilas <= 0) {
                          triggerProcessing(
                            "Informe uma quantidade de Lilas válida.",
                            3000,
                            "warning",
                          );
                          return;
                        }
                        setAssignStep("confirm");
                      }}
                      disabled={assignDetails.numLilas <= 0}
                      className="flex-1 py-3 bg-purple-700 hover:bg-purple-800 disabled:opacity-50 text-white text-xs font-black rounded-xl transition-all cursor-pointer shadow-md flex items-center justify-center space-x-1.5"
                    >
                      <span>Rever e Confirmar</span>
                    </button>
                  </div>
                </div>
              )}

              {/* STAGE 2: RESUMO E CONFIRMAÇÃO (SECTION 4) */}
              {assignStep === "confirm" && (
                <div className="space-y-4">
                  <div className="p-3 bg-blue-50 border border-blue-200 rounded-2xl text-xs text-blue-900">
                    <p className="font-bold">Confirmação da Atribuição Administrativa</p>
                    <p className="text-[11px] leading-relaxed mt-0.5">
                      Reveja o resumo antes de executar a gravação no backend/Firebase. A conta
                      receberá as Lilas automaticamente.
                    </p>
                  </div>

                  {/* Tabela de Resumo */}
                  <div className="bg-neutral-50 rounded-2xl p-4 border border-neutral-200 text-xs space-y-2.5">
                    <div className="flex items-center justify-between pb-2 border-b border-neutral-200">
                      <span className="text-neutral-500">Conta Destinatária:</span>
                      <strong className="text-neutral-900 font-bold">
                        {assignModalUser.fullName ||
                          assignModalUser.shopName ||
                          assignModalUser.ownerName}
                      </strong>
                    </div>

                    <div className="flex items-center justify-between pb-2 border-b border-neutral-200">
                      <span className="text-neutral-500">Quantidade de Lilas:</span>
                      <strong className="text-purple-950 font-mono font-black text-sm">
                        {formatLilas(assignDetails.numLilas)}
                      </strong>
                    </div>

                    <div className="flex items-center justify-between pb-2 border-b border-neutral-200">
                      <span className="text-neutral-500">Valor Equivalente:</span>
                      <strong className="text-neutral-900 font-mono font-bold">
                        {assignDetails.monetaryEquivalent.toLocaleString()} {assignDetails.currency}
                      </strong>
                    </div>

                    <div className="flex items-center justify-between pb-2 border-b border-neutral-200">
                      <span className="text-neutral-500">Saldo Atual:</span>
                      <span className="font-mono text-neutral-800">
                        {formatLilas(assignDetails.currentBalance)}
                      </span>
                    </div>

                    {assignDetails.debtCompensated > 0 && (
                      <div className="flex items-center justify-between pb-2 border-b border-neutral-200 text-amber-900 bg-amber-50/80 p-2 rounded-lg">
                        <span className="font-bold">Dívida Compensada:</span>
                        <strong className="font-mono text-amber-950">
                          -{formatLilas(assignDetails.debtCompensated)} Lilas
                        </strong>
                      </div>
                    )}

                    <div className="flex items-center justify-between pb-2 border-b border-neutral-200">
                      <span className="text-neutral-500">Lilas Efetivamente Disponibilizadas:</span>
                      <strong className="font-mono text-emerald-700 font-black">
                        +{formatLilas(assignDetails.netAvailableAdded)}
                      </strong>
                    </div>

                    {assignDetails.remainingDebt > 0 && (
                      <div className="flex items-center justify-between pb-2 border-b border-neutral-200 text-red-700">
                        <span>Dívida Restante:</span>
                        <strong className="font-mono">
                          {formatLilas(assignDetails.remainingDebt)}
                        </strong>
                      </div>
                    )}

                    <div className="flex items-center justify-between pt-1">
                      <span className="text-neutral-900 font-bold">
                        Saldo Previsto Após Operação:
                      </span>
                      <strong className="font-mono text-purple-950 font-black text-base">
                        {formatLilas(assignDetails.projectedBalance)}
                      </strong>
                    </div>
                  </div>

                  <div className="p-3 bg-neutral-100 rounded-2xl text-xs space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="text-neutral-500 font-medium">Motivo:</span>
                      <strong className="text-purple-900 font-bold">{assignReasonCategory}</strong>
                    </div>
                    {assignNotesInput.trim() && (
                      <div className="pt-1 border-t border-neutral-200/80 text-[11px] text-neutral-700">
                        <span className="font-medium text-neutral-500">Notas: </span>
                        <span>{assignNotesInput.trim()}</span>
                      </div>
                    )}
                  </div>

                  {/* Botões de Ação */}
                  <div className="flex items-center space-x-2 pt-2">
                    <button
                      type="button"
                      disabled={isAssigning}
                      onClick={() => setAssignStep("input")}
                      className="flex-1 py-3 bg-neutral-100 hover:bg-neutral-200 text-neutral-700 text-xs font-bold rounded-xl transition-all cursor-pointer"
                    >
                      Voltar / Corrigir
                    </button>
                    <button
                      type="button"
                      disabled={isAssigning}
                      onClick={handleExecuteAssignLilas}
                      className="flex-1 py-3 bg-purple-700 hover:bg-purple-800 disabled:opacity-50 text-white text-xs font-black rounded-xl transition-all cursor-pointer shadow-md flex items-center justify-center space-x-2"
                    >
                      {isAssigning ? (
                        <>
                          <RefreshCw className="w-4 h-4 animate-spin text-yellow-300" />
                          <span>A executar no Firebase...</span>
                        </>
                      ) : (
                        <>
                          <Check className="w-4 h-4 text-yellow-300" />
                          <span>Confirmar Atribuição</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </PortalModal>
      )}

      {/* ============================================================== */}
      {/* MODAL: REJEITAR OU ANULAR COMPRA (SECTION 6) */}
      {/* ============================================================== */}
      {rejectModalReceipt && (
        <PortalModal>
          <div
            className="fixed inset-0 z-[70] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
            onClick={(e) => {
              if (e.target === e.currentTarget && !actionLoading) setRejectModalReceipt(null);
            }}
          >
            <div
              className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl space-y-4"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between border-b border-neutral-100 pb-3">
                <div className="flex items-center space-x-2 text-red-600">
                  <XCircle className="w-5 h-5" />
                  <h3 className="font-black text-sm text-neutral-900 uppercase">
                    {rejectModalReceipt.credited
                      ? "Anular / Rejeitar Compra Creditada"
                      : "Rejeitar Comprovativo de Lilas"}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setRejectModalReceipt(null)}
                  className="p-1 text-neutral-400 hover:text-neutral-700 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {rejectModalReceipt.credited ? (
                <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-900 space-y-1.5">
                  <p className="font-bold">⚠️ Atenção: Compra já Aprovada anteriormente</p>
                  <p className="text-[11px] leading-relaxed">
                    Serão revertidas <strong>{formatLilas(rejectModalReceipt.lilasAmount)}</strong>{" "}
                    da conta de <strong>{rejectModalReceipt.userName}</strong>. Se o cliente já
                    tiver consumido parte ou todas essas Lilas, o sistema registará o montante
                    utilizado como <strong>dívida de Lilas</strong> e o comprador receberá uma
                    notificação explicativa.
                  </p>
                </div>
              ) : (
                <p className="text-xs text-neutral-600 leading-relaxed">
                  Indique o motivo pelo qual este comprovativo de compra de{" "}
                  <strong>{formatLilas(rejectModalReceipt.lilasAmount)}</strong> está a ser
                  rejeitado. O comprador receberá uma notificação.
                </p>
              )}

              <div>
                <label className="block text-[11px] font-black text-neutral-700 uppercase mb-1">
                  Motivo da Rejeição (Obrigatório):
                </label>
                <textarea
                  rows={3}
                  value={rejectReason}
                  onChange={(e) => setRejectReason(e.target.value)}
                  placeholder="Ex: Comprovativo falso, pagamento não localizado, valor divergente, transação duplicada..."
                  className="w-full p-3 bg-neutral-50 border border-neutral-200 rounded-xl text-xs text-neutral-900 focus:outline-none focus:border-red-500"
                />
              </div>

              <div className="flex items-center space-x-2 pt-2">
                <button
                  type="button"
                  onClick={() => setRejectModalReceipt(null)}
                  disabled={actionLoading}
                  className="flex-1 py-2.5 bg-neutral-100 hover:bg-neutral-200 text-neutral-700 text-xs font-bold rounded-xl transition-all cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={handleExecuteReject}
                  disabled={actionLoading || !rejectReason.trim()}
                  className="flex-1 py-2.5 bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white text-xs font-black rounded-xl transition-all cursor-pointer shadow-sm"
                >
                  {actionLoading ? "A processar..." : "Confirmar Rejeição"}
                </button>
              </div>
            </div>
          </div>
        </PortalModal>
      )}

      {/* ============================================================== */}
      {/* MODAL: HISTÓRICO DE MOVIMENTAÇÕES DO UTILIZADOR */}
      {/* ============================================================== */}
      {viewingUserMovements && (
        <PortalModal>
          <div
            className="fixed inset-0 z-[70] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
            onClick={(e) => {
              if (e.target === e.currentTarget) setViewingUserMovements(null);
            }}
          >
            <div
              className="bg-white rounded-3xl max-w-lg w-full mx-auto shadow-2xl border border-neutral-100 overflow-hidden flex flex-col max-h-[85vh]"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="p-5 bg-gradient-to-r from-purple-800 to-indigo-900 text-white relative shrink-0">
                <button
                  onClick={() => setViewingUserMovements(null)}
                  className="absolute top-4 right-4 p-1.5 text-white/70 hover:text-white rounded-full cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
                <h3 className="text-base font-black truncate text-white">
                  Histórico de Lilas •{" "}
                  {viewingUserMovements.fullName || viewingUserMovements.ownerName || "Utilizador"}
                </h3>
                <div className="flex items-center space-x-3 mt-2 text-xs">
                  <span>
                    Saldo Atual:{" "}
                    <strong>{formatLilas(getUserLilasBalance(viewingUserMovements))}</strong>
                  </span>
                  <span>•</span>
                  <span>
                    Dívida: <strong>{formatLilas(getUserLilasDebt(viewingUserMovements))}</strong>
                  </span>
                  <span>•</span>
                  <span>
                    Ciclo: <strong>{getUserEligibleOpsCount(viewingUserMovements)}/5 ops</strong>
                  </span>
                </div>
              </div>

              <div className="p-4 overflow-y-auto space-y-2 flex-1">
                {loadingUserMovements ? (
                  <div className="text-center py-8 text-neutral-400 text-xs">
                    A carregar movimentações...
                  </div>
                ) : userMovementsList.length === 0 ? (
                  <div className="text-center py-8 text-neutral-400 text-xs">
                    Nenhuma movimentação registada para este utilizador.
                  </div>
                ) : (
                  userMovementsList.map((m) => (
                    <div
                      key={m.id}
                      className="p-3 bg-neutral-50 rounded-xl flex items-center justify-between text-xs"
                    >
                      <div className="min-w-0 pr-2">
                        <span className="font-bold text-neutral-900 block truncate">
                          {m.description}
                        </span>
                        <span className="text-[10px] text-neutral-400 block mt-0.5">
                          {safeFormatDateTime(m.createdAt, "pt-PT")}
                        </span>
                      </div>
                      <div className="text-right shrink-0">
                        <span
                          className={`font-mono font-black ${m.type === "debit" ? "text-red-600" : "text-emerald-600"}`}
                        >
                          {m.type === "debit" ? "-" : "+"}
                          {formatLilas(m.amount)}
                        </span>
                        <span className="text-[10px] text-neutral-400 block font-mono">
                          Saldo: {formatLilas(m.balanceAfter)}
                        </span>
                      </div>
                    </div>
                  ))
                )}
              </div>

              <div className="p-4 bg-neutral-50 border-t border-neutral-100 flex justify-between items-center">
                <button
                  type="button"
                  onClick={() => {
                    const u = viewingUserMovements;
                    setViewingUserMovements(null);
                    handleOpenAssignModal(u);
                  }}
                  className="px-4 py-2 bg-purple-700 hover:bg-purple-800 text-white text-xs font-black rounded-xl cursor-pointer"
                >
                  Atribuir Lilas a esta Conta
                </button>
                <button
                  type="button"
                  onClick={() => setViewingUserMovements(null)}
                  className="px-4 py-2 bg-neutral-800 text-white text-xs font-bold rounded-xl cursor-pointer"
                >
                  Fechar
                </button>
              </div>
            </div>
          </div>
        </PortalModal>
      )}

      {/* ============================================================== */}
      {/* MODAL: SELECIONAR CONTA PARA ATRIBUIÇÃO RÁPIDA */}
      {/* ============================================================== */}
      {isQuickSelectUserModalOpen && (
        <PortalModal>
          <div
            className="fixed inset-0 z-[70] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
            onClick={(e) => {
              if (e.target === e.currentTarget) setIsQuickSelectUserModalOpen(false);
            }}
          >
            <div
              className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl space-y-4 border border-neutral-100 flex flex-col max-h-[85vh]"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between border-b border-neutral-100 pb-3">
                <div className="flex items-center space-x-2.5">
                  <div className="p-2 bg-purple-100 text-purple-900 rounded-xl">
                    <UserIcon className="w-5 h-5 text-purple-700" />
                  </div>
                  <div>
                    <h3 className="font-black text-base text-neutral-900">
                      Selecionar Conta de Destino
                    </h3>
                    <span className="text-[11px] text-neutral-500 font-medium">
                      Escolha qualquer utilizador registado para atribuir Lilas
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setIsQuickSelectUserModalOpen(false)}
                  className="p-1.5 text-neutral-400 hover:text-neutral-700 rounded-full cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Search */}
              <div className="relative">
                <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Pesquisar por nome, telefone ou código DUCMA..."
                  className="w-full pl-9 pr-3 py-2.5 text-xs bg-neutral-50 border border-neutral-200 rounded-xl focus:outline-none focus:border-purple-600"
                  autoFocus
                />
              </div>

              {/* Users list */}
              <div className="overflow-y-auto space-y-2 flex-1 max-h-[400px] pr-1">
                {filteredUsers.length === 0 ? (
                  <div className="text-center py-8 text-neutral-400 text-xs">
                    Nenhum utilizador encontrado.
                  </div>
                ) : (
                  filteredUsers.map((u) => {
                    const uUid = u.firebaseUid || String(u.id);
                    const bal = getUserLilasBalance(u);
                    const debt = getUserLilasDebt(u);
                    const isBR = u.country === "BR" || (u.phone && u.phone.startsWith("+55"));
                    const bancaName =
                      u.primaryBancaName ||
                      (uUid ? bancasMap[uUid] : "") ||
                      u.shopName ||
                      "Banca Principal";

                    return (
                      <div
                        key={uUid}
                        className="p-3 bg-neutral-50 hover:bg-purple-50/70 border border-neutral-200/80 hover:border-purple-300 rounded-2xl flex items-center justify-between transition-colors text-xs"
                      >
                        <div className="min-w-0 pr-2">
                          <span className="font-black text-neutral-900 block truncate">
                            {u.fullName || u.shopName || u.ownerName || "Sem nome"}
                          </span>
                          <span className="text-[10px] text-neutral-500 font-mono block truncate">
                            {bancaName} • {u.phone || "Sem telefone"} • {isBR ? "🇧🇷 R$" : "🇲🇿 MT"}
                          </span>
                          <div className="flex items-center space-x-2 mt-1">
                            <span className="text-[10px] text-purple-900 font-bold font-mono">
                              Saldo: {formatLilas(bal)}
                            </span>
                            {debt > 0 && (
                              <span className="text-[9px] bg-red-100 text-red-800 font-bold px-1.5 py-0.2 rounded font-mono">
                                Dívida: {formatLilas(debt)}
                              </span>
                            )}
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => {
                            setIsQuickSelectUserModalOpen(false);
                            handleOpenAssignModal(u);
                          }}
                          className="px-3 py-1.5 bg-purple-700 hover:bg-purple-800 text-white font-black text-xs rounded-xl shadow-xs transition-all cursor-pointer shrink-0 flex items-center space-x-1"
                        >
                          <Send className="w-3.5 h-3.5 text-yellow-300" />
                          <span>Atribuir</span>
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        </PortalModal>
      )}

      {/* ============================================================== */}
      {/* LIGHTBOX DE COMPROVATIVO */}
      {/* ============================================================== */}
      {previewImage && (
        <PortalModal>
          <div
            className="fixed inset-0 z-[80] bg-black/80 backdrop-blur-md flex items-center justify-center p-4 cursor-pointer"
            onClick={() => setPreviewImage(null)}
          >
            <div className="relative max-w-2xl max-h-[90vh] bg-neutral-900 rounded-3xl overflow-hidden p-2">
              <button
                onClick={() => setPreviewImage(null)}
                className="absolute top-4 right-4 p-2 bg-black/60 text-white rounded-full hover:bg-black"
              >
                <X className="w-5 h-5" />
              </button>
              <img
                src={previewImage}
                alt="Comprovativo ampliado"
                className="max-h-[85vh] w-auto mx-auto object-contain rounded-2xl"
              />
            </div>
          </div>
        </PortalModal>
      )}
    </div>
  );
};
