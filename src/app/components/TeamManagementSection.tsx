import React, { useState, useEffect, useMemo } from "react";
import { doc, getDoc } from "@/app/shims/firestore";
import { db as firestoreDb } from "../firebase";
import { db as dexieDb, useLiveQuery } from "../db/db";
import { sameBanca } from "../lib/bancaIdentity";
import { safeFormatDate, safeFormatDateTime } from "../lib/dateUtils";
import {
  Users,
  UserPlus,
  Check,
  X,
  Store,
  Trash2,
  Edit,
  ShieldCheck,
  CheckCircle2,
  Clock,
  MapPin,
  FileText,
  ChevronRight,
  MessageCircle,
  RotateCcw,
  Pause,
} from "lucide-react";
import { User, BancaMembership, BancaInvitation, MemberPermissions } from "../types";
import { useActiveBanca } from "../hooks/useActiveBanca";
import {
  DEFAULT_MANAGER_PERMISSIONS,
  DEFAULT_EMPLOYEE_PERMISSIONS,
  sanitizePermissions,
  subscribeToBancaMembers,
  subscribeToSentInvitationsForBanca,
  inviteMember,
  lookupUserByPhone,
  updateMemberPermissions,
  updateMemberRole,
  removeMember,
  leaveBanca,
  cancelInvitation,
  resendInvitation,
  suspendMember,
  isInvitationPending,
  getInvitationWhatsAppUrl,
} from "../services/teamService";
import { getCountryConfig, CountryCode, formatCurrencyWithSymbol } from "../lib/country";
import { triggerProcessing } from "../lib/processing";
import { getPlanLimits } from "../services/subscriptionUtils";
import PortalModal from "./PortalModal";

interface TeamManagementSectionProps {
  user: User;
  onUserUpdate?: (updatedUser: any) => void;
  isDesktop?: boolean;
  onViewPlans?: () => void;
}

const PERMISSION_CONFIG: Array<{ key: keyof MemberPermissions; label: string; desc: string }> = [
  {
    key: "canSell",
    label: "Realizar Vendas (PDV)",
    desc: "Pode abrir o caixa e lançar novas vendas",
  },
  {
    key: "canViewStock",
    label: "Ver Estoque",
    desc: "Pode visualizar o estoque e quantidades de produtos",
  },
  {
    key: "canChangeStock",
    label: "Repor e Ajustar Estoque",
    desc: "Pode adicionar entradas ou abater saídas de estoque",
  },
  {
    key: "canAddProduct",
    label: "Cadastrar Novos Produtos",
    desc: "Pode cadastrar novos produtos no catálogo",
  },
  {
    key: "canEditProduct",
    label: "Editar Produtos e Preços",
    desc: "Pode alterar preços de venda, custo e detalhes",
  },
  {
    key: "canDeleteProduct",
    label: "Apagar Produtos",
    desc: "Pode remover produtos do catálogo e mover para a lixeira",
  },
  {
    key: "canViewDebts",
    label: "Ver Dívidas / Fiados",
    desc: "Pode visualizar lista de clientes devedores",
  },
  {
    key: "canCreateDebt",
    label: "Registrar Fiados / Dívidas",
    desc: "Pode registrar vendas a prazo e clientes devedores",
  },
  {
    key: "canReceiveDebtPayment",
    label: "Receber Pagamento de Dívidas",
    desc: "Pode registrar recebimentos e liquidar fiados",
  },
  {
    key: "canViewProfit",
    label: "Visualizar Lucro Realizado",
    desc: "Acesso aos relatórios de lucros e margens apurados em vendas",
  },
  {
    key: "canViewPotentialProfit",
    label: "Visualizar Lucro Potencial do Estoque",
    desc: "Previsão de lucros baseada no estoque existente",
  },
  {
    key: "canWithdrawDeposit",
    label: "Movimentações de Caixa",
    desc: "Pode lançar saques, depósitos e fecho de caixa",
  },
  {
    key: "canEditSettings",
    label: "Editar Dados da Banca",
    desc: "Pode alterar dados comerciais e recibos da banca",
  },
  { key: "canViewHistory", label: "Ver Histórico e Vendas", desc: "Pode consultar vendas e histórico desta banca" },
  {
    key: "canManageMembers",
    label: "Gerenciar Equipa e Convites",
    desc: "Pode convidar novos membros e ajustar permissões",
  },
];

function togglePermissionState(
  current: MemberPermissions,
  key: keyof MemberPermissions,
): MemberPermissions {
  const newValue = !current[key];
  const updated: MemberPermissions = { ...current, [key]: newValue };

  if (!newValue) {
    if (key === "canViewStock") {
      updated.canAddProduct = false;
      updated.canEditProduct = false;
      updated.canDeleteProduct = false;
      updated.canChangeStock = false;
      updated.canReplenishStock = false;
      updated.canAdjustStock = false;
      updated.canViewPotentialProfit = false;
    }
    if (key === "canViewDebts") {
      updated.canManageDebts = false;
      updated.canCreateDebt = false;
      updated.canReceiveDebtPayment = false;
    }
    if (key === "canWithdrawDeposit") {
      updated.canWithdraw = false;
      updated.canDeposit = false;
    }
  } else {
    if (
      [
        "canAddProduct",
        "canEditProduct",
        "canDeleteProduct",
        "canChangeStock",
        "canReplenishStock",
        "canAdjustStock",
      ].includes(key)
    ) {
      updated.canViewStock = true;
    }
    if (["canManageDebts", "canCreateDebt", "canReceiveDebtPayment"].includes(key)) {
      updated.canViewDebts = true;
    }
    if (key === "canViewPotentialProfit") {
      updated.canViewStock = true;
    }
  }

  return sanitizePermissions(updated);
}

export default function TeamManagementSection({ user, onViewPlans }: TeamManagementSectionProps) {
  // Use the unified Active Banca hook for 100% consistency across the entire app
  const {
    activeBanca,
    ownedBancas,
    memberBancas,
    allBancas,
    currentMembership,
    effectivePermissions,
    isOwner,
    switchBanca,
    createBanca,
  } = useActiveBanca(user);

  // Members & Invitations for the active banca
  const [bancaMembers, setBancaMembers] = useState<BancaMembership[]>([]);
  const invitedMembers = bancaMembers.filter((member) => member.role !== "owner" && member.userUid !== activeBanca.ownerUid);
  const [sentInvitations, setSentInvitations] = useState<BancaInvitation[]>([]);

  // Country settings for active banca/user
  const activeCountryCode = (activeBanca.country || user.country || "MZ") as CountryCode;
  const countryConfig = useMemo(() => getCountryConfig(activeCountryCode), [activeCountryCode]);
  const memberActivity = useLiveQuery(async () => {
    const [sales, debts, history] = await Promise.all([
      dexieDb.sales.toArray(),
      dexieDb.debts.toArray(),
      dexieDb.history.toArray(),
    ]);
    const totals: Record<string, { sales: number; salesTotal: number; debts: number; actions: number }> = {};
    const entry = (uid?: string) => {
      if (!uid) return null;
      return (totals[uid] ||= { sales: 0, salesTotal: 0, debts: 0, actions: 0 });
    };
    sales.filter((s) => sameBanca(s.bancaId, activeBanca.id) && !s.deleted).forEach((sale) => {
      const item = entry(sale.operatorUid);
      if (item) { item.sales += 1; item.salesTotal += Number(sale.totalValue) || 0; }
    });
    debts.filter((d) => sameBanca(d.bancaId, activeBanca.id) && !d.deleted).forEach((debt) => {
      const item = entry(debt.operatorUid);
      if (item) item.debts += 1;
    });
    history.filter((h) => sameBanca(h.bancaId, activeBanca.id)).forEach((log) => {
      const item = entry(log.operatorUid);
      if (item) item.actions += 1;
    });
    return totals;
  }, [activeBanca.id], {});

  // Modals state
  const [isCreateBancaOpen, setIsCreateBancaOpen] = useState(false);
  const [isInviteOpen, setIsInviteOpen] = useState(false);
  const [inviteBancaId, setInviteBancaId] = useState("");
  const [lastInvitation, setLastInvitation] = useState<BancaInvitation | null>(null);
  const [editingMember, setEditingMember] = useState<BancaMembership | null>(null);
  const [confirmRemoveMember, setConfirmRemoveMember] = useState<BancaMembership | null>(null);

  // New Banca Form
  const [newBancaName, setNewBancaName] = useState("");
  const [newBancaColor, setNewBancaColor] = useState("#2563EB");
  const [newBancaAddress, setNewBancaAddress] = useState("");
  const [newBancaTaxId, setNewBancaTaxId] = useState("");
  const [isCreatingBanca, setIsCreatingBanca] = useState(false);

  // Invite Form
  const [inviteNationalPhone, setInviteNationalPhone] = useState("");
  const [inviteRole, setInviteRole] = useState<"employee" | "manager">("employee");
  const [invitePermissions, setInvitePermissions] = useState<MemberPermissions>({
    ...DEFAULT_EMPLOYEE_PERMISSIONS,
  });
  const [isInviting, setIsInviting] = useState(false);
  const [lookedUpName, setLookedUpName] = useState<string | null>(null);
  const [isLookingUpPhone, setIsLookingUpPhone] = useState(false);

  // Edit Member Permissions Form
  const [editPermissionsState, setEditPermissionsState] = useState<MemberPermissions>({
    ...DEFAULT_EMPLOYEE_PERMISSIONS,
  });
  const [editRoleState, setEditRoleState] = useState<"employee" | "manager">("employee");
  const [isSavingPermissions, setIsSavingPermissions] = useState(false);

  // Subscribe to members and invitations for the current active banca in real time
  useEffect(() => {
    if (!activeBanca?.id) return;
    const unsubMembers = subscribeToBancaMembers(activeBanca.id, (members) => {
      setBancaMembers(members);
    });
    const unsubInvites = subscribeToSentInvitationsForBanca(activeBanca.id, (invites) => {
      setSentInvitations(invites);
    });
    return () => {
      unsubMembers();
      unsubInvites();
    };
  }, [activeBanca?.id]);

  // Map of member photos resolved asynchronously by userUid
  const [memberPhotosMap, setMemberPhotosMap] = useState<Record<string, string>>({});

  useEffect(() => {
    const uidsToResolve = new Set<string>();
    if (activeBanca?.ownerUid) uidsToResolve.add(activeBanca.ownerUid);
    bancaMembers.forEach((m) => {
      if (m.userUid) uidsToResolve.add(m.userUid);
    });

    if (uidsToResolve.size === 0) return;

    let cancelled = false;

    const resolvePhotos = async () => {
      const updatedMap: Record<string, string> = { ...memberPhotosMap };
      let updated = false;

      for (const uid of Array.from(uidsToResolve)) {
        if (cancelled) break;

        // If it's current user, use user.avatarPhoto
        if (uid === user.firebaseUid && user.avatarPhoto) {
          if (updatedMap[uid] !== user.avatarPhoto) {
            updatedMap[uid] = user.avatarPhoto;
            updated = true;
          }
          continue;
        }

        // If member object already has userPhotoUrl
        const mem = bancaMembers.find((m) => m.userUid === uid);
        if (mem?.userPhotoUrl) {
          if (updatedMap[uid] !== mem.userPhotoUrl) {
            updatedMap[uid] = mem.userPhotoUrl;
            updated = true;
          }
          continue;
        }

        // Check local Dexie
        try {
          const dexieUser = await dexieDb.users.where("firebaseUid").equals(uid).first();
          if (dexieUser?.avatarPhoto) {
            if (updatedMap[uid] !== dexieUser.avatarPhoto) {
              updatedMap[uid] = dexieUser.avatarPhoto;
              updated = true;
            }
            continue;
          }
        } catch (e) {}

        // Check Firestore users collection
        try {
          const uDoc = await getDoc(doc(firestoreDb, "users", uid));
          if (uDoc.exists() && uDoc.data()?.avatarPhoto) {
            const photo = uDoc.data().avatarPhoto;
            if (updatedMap[uid] !== photo) {
              updatedMap[uid] = photo;
              updated = true;
            }
          }
        } catch (e) {}
      }

      if (updated && !cancelled) {
        setMemberPhotosMap(updatedMap);
      }
    };

    resolvePhotos();

    return () => {
      cancelled = true;
    };
  }, [activeBanca?.ownerUid, bancaMembers, user.firebaseUid, user.avatarPhoto]);

  // Handle switching banca
  const handleSelectBanca = (bancaId: string) => {
    if (bancaId !== activeBanca.id) {
      switchBanca(bancaId);
      triggerProcessing("Banca selecionada com sucesso.", 1500, "success");
    }
  };

  // Handle Create Banca Submit
  const handleCreateBancaSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newBancaName.trim()) return;

    setIsCreatingBanca(true);
    try {
      const created = await createBanca(newBancaName.trim(), {
        identityColor: newBancaColor,
        address: newBancaAddress.trim() || "",
        taxId: newBancaTaxId.trim() || "",
        country: user.country || "MZ",
      });

      setIsCreateBancaOpen(false);
      setNewBancaName("");
      setNewBancaAddress("");
      setNewBancaTaxId("");
      triggerProcessing(`Banca "${created.name}" criada com sucesso!`, 2500, "success");
    } catch (err: any) {
      console.error("Failed to create banca:", err);
      const msg = err.message || "Não foi possível criar a banca.";
      triggerProcessing(msg, 4000, "info");
      if (
        onViewPlans &&
        (msg.toLowerCase().includes("plano") || msg.toLowerCase().includes("banca"))
      ) {
        setTimeout(() => onViewPlans(), 500);
      }
    } finally {
      setIsCreatingBanca(false);
    }
  };

  // Real-time phone lookup when typing invite phone number
  const handlePhoneInputChange = (raw: string) => {
    // Only allow digits
    const digits = raw.replace(/\D/g, "").slice(0, countryConfig.phoneLength);
    setInviteNationalPhone(digits);
    setLookedUpName(null);

    if (digits.length >= countryConfig.phoneLength) {
      const fullPhone = `${countryConfig.phonePrefix}${digits}`;
      setIsLookingUpPhone(true);
      lookupUserByPhone(fullPhone)
        .then((res) => {
          if (res.fullName) {
            setLookedUpName(res.fullName);
          } else {
            setLookedUpName(null);
          }
        })
        .catch(() => setLookedUpName(null))
        .finally(() => setIsLookingUpPhone(false));
    }
  };

  // Handle Role preset change in invite form
  const handleInviteRoleChange = (role: "employee" | "manager") => {
    setInviteRole(role);
    if (role === "manager") {
      setInvitePermissions({ ...DEFAULT_MANAGER_PERMISSIONS });
    } else {
      setInvitePermissions({ ...DEFAULT_EMPLOYEE_PERMISSIONS });
    }
  };

  // Validate phone
  const isPhoneValid = useMemo(() => {
    if (inviteNationalPhone.length !== countryConfig.phoneLength) return false;
    if (activeCountryCode === "MZ") {
      const prefix = inviteNationalPhone.substring(0, 2);
      return ["82", "83", "84", "85", "86", "87", "89"].includes(prefix);
    }
    if (activeCountryCode === "BR") {
      return inviteNationalPhone.length === 11 && inviteNationalPhone[2] === "9";
    }
    return true;
  }, [inviteNationalPhone, countryConfig.phoneLength, activeCountryCode]);

  // Handle Invite Member Submit
  const handleInviteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isPhoneValid) {
      alert(
        `Por favor insira um número válido (${countryConfig.phoneLength} dígitos para ${countryConfig.name}).`,
      );
      return;
    }

    const fullPhone = `${countryConfig.phonePrefix}${inviteNationalPhone}`;
    const destination = ownedBancas.find((banca) => banca.id === inviteBancaId) || activeBanca;
    setIsInviting(true);
    try {
      const invitation = await inviteMember(
        user,
        destination,
        fullPhone,
        inviteRole,
        invitePermissions,
        lookedUpName || undefined,
      );

      setIsInviteOpen(false);
      setInviteNationalPhone("");
      setLookedUpName(null);
      setInviteRole("employee");
      setInvitePermissions({ ...DEFAULT_EMPLOYEE_PERMISSIONS });
      setLastInvitation(invitation);
      triggerProcessing("Convite enviado com sucesso! Válido por 7 dias.", 2500, "success");
    } catch (err: any) {
      console.error("Failed to invite member:", err);
      const msg = err.message || "Não foi possível convidar o membro.";
      triggerProcessing(msg, 4000, "info");
      if (
        onViewPlans &&
        (msg.toLowerCase().includes("plano") ||
          msg.toLowerCase().includes("membro") ||
          msg.toLowerCase().includes("trimestral"))
      ) {
        setTimeout(() => onViewPlans(), 500);
      }
    } finally {
      setIsInviting(false);
    }
  };

  // Open Edit Member Modal
  const handleOpenEditMember = (member: BancaMembership) => {
    setEditingMember(member);
    setEditRoleState(member.role === "owner" ? "manager" : member.role);
    setEditPermissionsState({ ...member.permissions });
  };

  // Save Member Permissions
  const handleSaveMemberPermissions = async () => {
    if (!editingMember) return;
    setIsSavingPermissions(true);
    try {
      if (editingMember.role !== editRoleState) {
        await updateMemberRole(
          activeBanca.id,
          editingMember.userUid,
          editRoleState,
          editPermissionsState,
          user,
          editingMember.id,
          editingMember.userPhone,
        );
      } else {
        await updateMemberPermissions(
          activeBanca.id,
          editingMember.userUid,
          editPermissionsState,
          user,
          editingMember.id,
          editingMember.userPhone,
        );
      }
      setEditingMember(null);
      triggerProcessing("Permissões atualizadas com sucesso!", 2000, "success");
    } catch (err: any) {
      console.error("Failed to update permissions:", err);
      alert("Erro ao atualizar permissões.");
    } finally {
      setIsSavingPermissions(false);
    }
  };

  // Remove Member
  const handleExecuteRemoveMember = async () => {
    if (!confirmRemoveMember) return;
    try {
      await removeMember(
        activeBanca.id,
        confirmRemoveMember.userUid,
        user,
        confirmRemoveMember.id,
        confirmRemoveMember.userPhone,
      );
      setConfirmRemoveMember(null);
      triggerProcessing("Membro removido da equipa.", 2000, "success");
    } catch (err: any) {
      console.error("Failed to remove member:", err);
      alert("Erro ao remover membro.");
    }
  };

  const handleResendInvitation = async (invitationId: string) => {
    try {
      const updated = await resendInvitation(invitationId);
      setLastInvitation(updated);
      triggerProcessing("Convite reenviado com mais 7 dias de validade.", 2500, "success");
    } catch (err: any) {
      triggerProcessing(err.message || "Não foi possível reenviar o convite.", 3500, "info");
    }
  };

  const handleSuspendMember = async (member: BancaMembership) => {
    if (!confirm(`Suspender o acesso de ${member.userName}? As vendas e o histórico ficam guardados.`)) return;
    try {
      await suspendMember(activeBanca.id, member.userUid, user);
      triggerProcessing("Membro suspenso. O acesso terminou na hora.", 2500, "success");
    } catch (err: any) {
      triggerProcessing(err.message || "Não foi possível suspender o membro.", 3500, "info");
    }
  };

  // Cancel Pending Invitation
  const handleCancelInvitation = async (invitationId: string) => {
    try {
      await cancelInvitation(invitationId, activeBanca.id, user);
      triggerProcessing("Convite cancelado.", 2000, "info");
    } catch (err: any) {
      console.error("Failed to cancel invite:", err);
    }
  };

  // Leave Banca (for employees)
  const handleLeaveBanca = async () => {
    if (!confirm(`Tem certeza de que deseja sair da banca "${activeBanca.name}"?`)) return;
    try {
      await leaveBanca(user, activeBanca.id);
      triggerProcessing("Você saiu da banca com sucesso.", 2000, "success");
    } catch (err: any) {
      console.error("Failed to leave banca:", err);
      alert("Erro ao sair da banca.");
    }
  };

  return (
    <div className="bg-white rounded-2xl border border-neutral-200 p-5 md:p-6 shadow-xs space-y-6">
      {/* 1. Header with Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-neutral-100 pb-4">
        <div className="flex items-center space-x-3">
          <div className="p-2.5 bg-orange-50 text-[#F97316] rounded-xl shrink-0">
            <Store className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm font-black text-neutral-900 uppercase tracking-wider">
              Gestão de Equipa e Bancas
            </h3>
            <p className="text-xs text-neutral-500">
              Gerencie seus negócios comerciais, funcionários e permissões de acesso
            </p>
          </div>
        </div>

        <div className="flex items-center space-x-2">
          <button
            onClick={() => {
              const limits = getPlanLimits(user);
              if (ownedBancas.length >= limits.maxBancas) {
                triggerProcessing(
                  limits.maxBancas === 1
                    ? "O seu plano permite 1 banca. Para criar outra banca, escolha um plano superior."
                    : `O seu plano permite até ${limits.maxBancas} bancas. Para criar outra banca, escolha um plano superior.`,
                  4000,
                  "info",
                );
                if (onViewPlans) onViewPlans();
                return;
              }
              setIsCreateBancaOpen(true);
            }}
            className="px-3.5 py-2 bg-neutral-100 hover:bg-neutral-200 text-neutral-800 text-xs font-bold rounded-xl transition-all flex items-center space-x-1.5 cursor-pointer active:scale-95"
          >
            <Store className="w-4 h-4 text-[#F97316]" />
            <span>+ Nova Banca</span>
          </button>

          {effectivePermissions.canManageMembers && (
            <button
              onClick={() => {
                const limits = getPlanLimits(user);
                if (limits.maxMembers === 0) {
                  triggerProcessing(
                    "Para convidar membros para gerir a sua banca, é necessário ter pelo menos o plano trimestral.",
                    4000,
                    "info",
                  );
                  if (onViewPlans) onViewPlans();
                  return;
                }

                const currentNonOwnerCount = bancaMembers.filter(
                  (m) => m.role !== "owner" && m.status === "active",
                ).length;
                const pendingCount = sentInvitations.filter((i) => i.status === "pending").length;

                if (currentNonOwnerCount + pendingCount >= limits.maxMembers) {
                  triggerProcessing(
                    `O seu plano permite até ${limits.maxMembers} ${limits.maxMembers === 1 ? "membro" : "membros"}. Para convidar mais pessoas, escolha um plano superior.`,
                    4000,
                    "info",
                  );
                  if (onViewPlans) onViewPlans();
                  return;
                }

                setInviteNationalPhone("");
                setLookedUpName(null);
                setInviteRole("employee");
                setInvitePermissions({ ...DEFAULT_EMPLOYEE_PERMISSIONS });
                setInviteBancaId(activeBanca.id);
                setIsInviteOpen(true);
              }}
              className="px-3.5 py-2 bg-[#F97316] hover:bg-[#EA580C] text-white text-xs font-black rounded-xl transition-all shadow-md shadow-orange-100 flex items-center space-x-1.5 cursor-pointer active:scale-95"
            >
              <UserPlus className="w-4 h-4" />
              <span>Convidar Membro</span>
            </button>
          )}
        </div>
      </div>

      {/* 2. Minhas Bancas (List of Bancas) */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h4 className="text-xs font-black text-neutral-700 uppercase tracking-wider flex items-center space-x-1.5">
            <Store className="w-4 h-4 text-[#F97316]" />
            <span>Minhas Bancas ({allBancas.length})</span>
          </h4>
          <span className="text-[10px] text-neutral-400 font-bold">
            Clique para selecionar e gerenciar
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {/* Owned Bancas */}
          {ownedBancas.map((banca, idx) => {
            const isSelected = banca.id === activeBanca.id;
            const isPrincipalBanca = idx === 0;
            const logo =
              banca.logoUrl || (banca.ownerUid === user.firebaseUid ? user.avatarPhoto : undefined);

            return (
              <div
                key={banca.id}
                onClick={() => handleSelectBanca(banca.id)}
                className={`p-3.5 rounded-2xl border transition-all cursor-pointer flex flex-col justify-between space-y-2.5 ${
                  isSelected
                    ? "border-[#F97316] bg-orange-50/40 ring-2 ring-orange-200 shadow-xs"
                    : "border-neutral-200 bg-white hover:border-neutral-300 hover:bg-neutral-50/60 shadow-2xs"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center space-x-2.5 min-w-0">
                    {logo ? (
                      <img
                        src={logo}
                        alt={banca.name}
                        className="w-9 h-9 rounded-xl object-cover shrink-0 border border-neutral-200/80"
                      />
                    ) : (
                      <div
                        className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                          isSelected ? "bg-[#F97316] text-white" : "bg-neutral-100 text-neutral-700"
                        }`}
                      >
                        <Store className="w-4.5 h-4.5" />
                      </div>
                    )}
                    <div className="min-w-0">
                      <h5 className="text-xs font-black text-neutral-900 truncate">{banca.name}</h5>
                      <span className="text-[10px] text-neutral-500 font-medium block">
                        {isPrincipalBanca ? "Banca Principal" : "Banca adicional"}
                      </span>
                    </div>
                  </div>

                  {isSelected && (
                    <span className="px-2 py-0.5 bg-orange-500 text-white text-[9px] font-black uppercase tracking-wider rounded-md shrink-0">
                      Ativa
                    </span>
                  )}
                </div>

                <div className="flex items-center justify-between text-[11px] pt-1.5 border-t border-neutral-200/60">
                  <span className="text-neutral-500 font-bold">
                    {banca.address
                      ? banca.address
                      : banca.country === "BR"
                        ? "Brasil"
                        : "Moçambique"}
                  </span>
                  <span
                    className={`font-black flex items-center space-x-1 ${isSelected ? "text-[#F97316]" : "text-neutral-600"}`}
                  >
                    <span>{isSelected ? "Gerenciando" : "Abrir"}</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </span>
                </div>
              </div>
            );
          })}

          {/* Member Bancas */}
          {memberBancas.map((mb) => {
            const isSelected = mb.bancaId === activeBanca.id;
            const logo = (mb as any).logoUrl || (mb as any).bancaLogoUrl;
            return (
              <div
                key={mb.bancaId}
                onClick={() => handleSelectBanca(mb.bancaId)}
                className={`p-3.5 rounded-2xl border transition-all cursor-pointer flex flex-col justify-between space-y-2.5 ${
                  isSelected
                    ? "border-blue-500 bg-blue-50/40 ring-2 ring-blue-200 shadow-xs"
                    : "border-neutral-200 bg-white hover:border-neutral-300 hover:bg-neutral-50/60 shadow-2xs"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center space-x-2.5 min-w-0">
                    {logo ? (
                      <img
                        src={logo}
                        alt={mb.bancaName}
                        className="w-9 h-9 rounded-xl object-cover shrink-0 border border-neutral-200/80"
                      />
                    ) : (
                      <div
                        className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                          isSelected ? "bg-blue-600 text-white" : "bg-neutral-100 text-neutral-700"
                        }`}
                      >
                        <Users className="w-4.5 h-4.5" />
                      </div>
                    )}
                    <div className="min-w-0">
                      <h5 className="text-xs font-black text-neutral-900 truncate">
                        {mb.bancaName}
                      </h5>
                      <span className="text-[10px] text-blue-700 font-bold block">
                        Equipa • {mb.role === "manager" ? "Gerente" : "Funcionário"}
                      </span>
                    </div>
                  </div>

                  {isSelected && (
                    <span className="px-2 py-0.5 bg-blue-600 text-white text-[9px] font-black uppercase tracking-wider rounded-md shrink-0">
                      Ativa
                    </span>
                  )}
                </div>

                <div className="flex items-center justify-between text-[11px] pt-1.5 border-t border-neutral-200/60">
                  <span className="text-neutral-400 font-medium">
                    Por {mb.addedByName || "Proprietário"}
                  </span>
                  <span
                    className={`font-black flex items-center space-x-1 ${isSelected ? "text-blue-600" : "text-neutral-600"}`}
                  >
                    <span>{isSelected ? "Em Uso" : "Entrar"}</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* 3. Banca Ativa Context Card */}
      <div className="bg-neutral-50/90 border border-neutral-200 rounded-2xl p-4.5 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <span className="text-[10px] font-black uppercase tracking-wider text-neutral-400 block mb-0.5">
              Banca Selecionada
            </span>
            <div className="flex items-center space-x-2.5">
              <h4 className="text-base font-black text-neutral-900">{activeBanca.name}</h4>
              <span
                className={`px-2 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider ${
                  isOwner ? "bg-orange-100 text-orange-800" : "bg-blue-100 text-blue-800"
                }`}
              >
                {isOwner
                  ? "Proprietário"
                  : currentMembership?.role === "manager"
                    ? "Gerente"
                    : "Funcionário"}
              </span>
            </div>
          </div>

          {!isOwner && currentMembership && (
            <button
              onClick={handleLeaveBanca}
              className="text-xs font-bold text-red-600 hover:text-red-700 hover:underline cursor-pointer self-start sm:self-auto"
            >
              Sair desta banca
            </button>
          )}
        </div>

        {/* Banca details */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-3 border-t border-neutral-200/70 text-xs">
          <div>
            <span className="text-[10px] text-neutral-400 font-bold block">Proprietário</span>
            <span className="font-bold text-neutral-800 truncate block">
              {activeBanca.ownerName || user.fullName}
            </span>
          </div>
          <div>
            <span className="text-[10px] text-neutral-400 font-bold block">País / Moeda</span>
            <span className="font-bold text-neutral-800">
              {activeCountryCode === "BR" ? "Brasil (R$)" : "Moçambique (MT)"}
            </span>
          </div>
          <div>
            <span className="text-[10px] text-neutral-400 font-bold block">Membros na Equipa</span>
            <span className="font-bold text-neutral-800">{invitedMembers.length + 1} pessoa(s)</span>
          </div>
          <div>
            <span className="text-[10px] text-neutral-400 font-bold block">
              Permissão de Acesso
            </span>
            <span className="font-bold text-[#F97316]">
              {isOwner
                ? "Acesso Total (100%)"
                : currentMembership?.role === "manager"
                  ? "Acesso Gerencial"
                  : "Acesso Operacional"}
            </span>
          </div>
        </div>
      </div>

      {/* 4. Membros da Banca */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h4 className="text-xs font-black text-neutral-700 uppercase tracking-wider flex items-center space-x-1.5">
            <ShieldCheck className="w-4 h-4 text-emerald-600" />
            <span>Membros da Banca ({invitedMembers.length + 1})</span>
          </h4>
          <span className="text-[10px] text-neutral-400 font-bold">
            Identificação de Operador Ativa
          </span>
        </div>

        <div className="space-y-2">
          {/* 4.1 Owner Card */}
          {(() => {
            const ownerUid = activeBanca.ownerUid || user.firebaseUid;
            const isSelfOwner = ownerUid === user.firebaseUid;
            const ownerMember = bancaMembers.find(
              (m) => m.userUid === ownerUid || m.role === "owner",
            );
            const ownerPhoto =
              (isSelfOwner ? user.avatarPhoto : undefined) ||
              ownerMember?.userPhotoUrl ||
              (ownerUid ? memberPhotosMap[ownerUid] : undefined);

            return (
              <div className="p-3.5 rounded-xl border border-orange-200 bg-orange-50/40 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center space-x-3 min-w-0">
                    {ownerPhoto ? (
                      <img
                        src={ownerPhoto}
                        alt={activeBanca.ownerName || user.fullName}
                        className="w-10 h-10 rounded-xl object-cover shrink-0 shadow-xs border border-orange-200"
                      />
                    ) : (
                      <div className="w-10 h-10 rounded-xl bg-orange-500 text-white font-black text-xs flex items-center justify-center shrink-0 shadow-xs">
                        {activeBanca.ownerName?.charAt(0).toUpperCase() ||
                          user.fullName?.charAt(0).toUpperCase() ||
                          "P"}
                      </div>
                    )}
                    <div className="min-w-0">
                      <div className="flex items-center space-x-1.5 flex-wrap gap-y-0.5">
                        <span className="text-xs font-black text-neutral-900 truncate">
                          {activeBanca.ownerName || user.fullName}
                        </span>
                        <span className="px-1.5 py-0.5 bg-orange-200 text-orange-800 text-[9px] font-black rounded-md uppercase shrink-0">
                          Proprietário
                        </span>
                        {isSelfOwner && (
                          <span className="text-[10px] text-neutral-400 font-bold shrink-0">
                            (Você)
                          </span>
                        )}
                      </div>
                      <span className="text-[11px] text-neutral-500 font-medium block truncate mt-0.5">
                        {activeBanca.ownerPhone || user.phone} • Acesso total
                      </span>
                    </div>
                  </div>
                  <div className="text-[10px] font-black text-emerald-700 bg-emerald-100/90 px-2 py-0.5 rounded-md shrink-0 flex items-center space-x-1">
                    <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                    <span>Ativo</span>
                  </div>
                </div>
              </div>
            );
          })()}

          {/* 4.2 Member List */}
          {invitedMembers.map((member) => {
            const isSelf = member.userUid === user.firebaseUid;
            const activePermCount = Object.values(member.permissions || {}).filter(Boolean).length;
            const stats = memberActivity[member.userUid];
            const memberPhoto =
              (isSelf ? user.avatarPhoto : undefined) ||
              member.userPhotoUrl ||
              (member as any).userAvatarPhoto ||
              (member as any).avatarPhoto ||
              (member.userUid ? memberPhotosMap[member.userUid] : undefined);

            return (
              <div
                key={member.id}
                className="p-3.5 rounded-xl border border-neutral-200 bg-white hover:bg-neutral-50/60 transition-all shadow-xs space-y-2.5"
              >
                {/* Member Header */}
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center space-x-3 min-w-0">
                    {memberPhoto ? (
                      <img
                        src={memberPhoto}
                        alt={member.userName}
                        className="w-10 h-10 rounded-xl object-cover shrink-0 border border-neutral-200"
                      />
                    ) : (
                      <div className="w-10 h-10 rounded-xl bg-neutral-800 text-white font-black text-xs flex items-center justify-center shrink-0">
                        {member.userName?.charAt(0).toUpperCase() || "M"}
                      </div>
                    )}
                    <div className="min-w-0">
                      <div className="flex items-center space-x-1.5 flex-wrap gap-y-0.5">
                        <span className="text-xs font-black text-neutral-900 truncate">
                          {member.userName}
                        </span>
                        <span
                          className={`px-1.5 py-0.5 text-[9px] font-black rounded-md uppercase shrink-0 ${
                            member.role === "manager"
                              ? "bg-purple-100 text-purple-700"
                              : "bg-blue-100 text-blue-700"
                          }`}
                        >
                          {member.role === "manager" ? "Gerente" : "Funcionário"}
                        </span>
                        {isSelf && (
                          <span className="text-[10px] text-neutral-400 font-bold shrink-0">
                            (Você)
                          </span>
                        )}
                      </div>
                      <span className="text-[11px] font-medium text-neutral-500 block truncate mt-0.5">
                        {member.userPhone}
                      </span>
                    </div>
                  </div>

                  <div className={`text-[10px] font-black px-2 py-0.5 rounded-md shrink-0 border ${member.status === "active" ? "text-emerald-700 bg-emerald-50 border-emerald-200" : "text-red-700 bg-red-50 border-red-200"}`}>
                    {member.status === "active" ? "Ativo" : member.status === "suspended" ? "Suspenso" : "Removido"}
                  </div>
                </div>

                {/* Info Bar */}
                <div className="flex items-center justify-between flex-wrap gap-1.5 pt-2 border-t border-neutral-100 text-[10.5px] text-neutral-500">
                  <span className="font-bold text-neutral-600 bg-neutral-100 px-2 py-0.5 rounded-md">
                    {activePermCount} permissões
                  </span>
                  <span className="text-neutral-400 font-medium">
                    Vinculado em {safeFormatDate(member.createdAt, "pt-PT") || "Recente"}
                  </span>
                </div>
                <div className="text-[10.5px] text-neutral-600 bg-neutral-50 rounded-lg px-2.5 py-1.5" data-testid={`member-activity-${member.userUid}`}>
                  <strong>{stats?.sales || 0} vendas</strong> • {formatCurrencyWithSymbol(stats?.salesTotal || 0, activeCountryCode)} • {stats?.debts || 0} dívidas • {stats?.actions || 0} ações
                </div>

                {/* Action Buttons */}
                {effectivePermissions.canManageMembers && !isSelf && member.role !== "owner" && (
                  <div className="flex items-center space-x-2 pt-1 border-t border-neutral-100">
                    <button
                      type="button"
                      onClick={() => handleOpenEditMember(member)}
                      className="flex-1 px-3 py-2 bg-orange-50 hover:bg-orange-100 text-[#F97316] border border-orange-200/80 text-xs font-bold rounded-xl transition-all cursor-pointer flex items-center justify-center space-x-1.5 active:scale-[0.98] min-h-[38px]"
                    >
                      <Edit className="w-3.5 h-3.5" />
                      <span>Gerir Permissões</span>
                    </button>
                    {member.status === "active" && (
                      <button
                        type="button"
                        onClick={() => handleSuspendMember(member)}
                        className="px-3 py-2 bg-amber-50 hover:bg-amber-100 text-amber-700 border border-amber-200 text-xs font-bold rounded-xl transition-all cursor-pointer flex items-center justify-center space-x-1.5 min-h-[38px]"
                        title="Suspender acesso"
                      >
                        <Pause className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">Suspender</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setConfirmRemoveMember(member)}
                      className="px-3 py-2 bg-red-50 hover:bg-red-100 text-red-600 border border-red-200/80 text-xs font-bold rounded-xl transition-all cursor-pointer flex items-center justify-center space-x-1.5 active:scale-[0.98] min-h-[38px]"
                      title="Remover da Equipa"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">Remover</span>
                    </button>
                  </div>
                )}

                {isSelf && !isOwner && (
                  <div className="pt-1 border-t border-neutral-100">
                    <span className="text-[10px] text-neutral-400 font-bold px-2 py-0.5 bg-neutral-100 rounded-md inline-block">
                      Sua Conta
                    </span>
                  </div>
                )}
              </div>
            );
          })}

          {invitedMembers.length === 0 && (
            <div className="text-center py-7 border border-dashed border-neutral-200 rounded-xl bg-neutral-50/40">
              <Users className="w-8 h-8 text-neutral-300 mx-auto mb-2" />
              <p className="text-xs font-bold text-neutral-600">
                Nenhum funcionário vinculado a esta banca
              </p>
              <p className="text-[11px] text-neutral-400 mt-0.5">
                Clique em <strong>Convidar Membro</strong> para adicionar funcionários à banca{" "}
                <strong>{activeBanca.name}</strong>.
              </p>
            </div>
          )}
        </div>
      </div>

      {/* 5. Convites Pendentes */}
      {sentInvitations.filter((inv) => inv.status === "pending" || inv.status === "expired").length > 0 &&
        effectivePermissions.canManageMembers && (
          <div className="space-y-2 pt-3 border-t border-neutral-100">
            <h4 className="text-xs font-black text-amber-800 uppercase tracking-wider flex items-center space-x-1.5">
              <Clock className="w-4 h-4 text-amber-500" />
              <span>
                Convites Enviados Pendentes (
                {sentInvitations.filter((inv) => inv.status === "pending" || inv.status === "expired").length})
              </span>
            </h4>

            <div className="space-y-2">
              {sentInvitations
                .filter((inv) => inv.status === "pending")
                .map((inv) => (
                  <div
                    key={inv.id}
                    className="flex flex-col sm:flex-row sm:items-center justify-between p-3.5 rounded-xl border border-amber-200 bg-amber-50/40 gap-2"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center space-x-2 flex-wrap gap-y-0.5">
                        <span className="text-xs font-black text-neutral-900 truncate">
                          {inv.targetName ? `${inv.targetName}` : inv.targetPhone}
                        </span>
                        <span className={`px-1.5 py-0.5 text-[9px] font-black rounded-md uppercase ${isInvitationPending(inv) ? "bg-amber-200 text-amber-900" : "bg-red-100 text-red-800"}`}>
                          {isInvitationPending(inv) ? "Pendente" : "Expirado"}
                        </span>
                        <span className="text-[10px] text-neutral-500 font-medium">
                          • {inv.role === "manager" ? "Gerente" : "Funcionário"}
                        </span>
                      </div>
                      <span className="text-[10px] text-neutral-500 block truncate">
                        {inv.targetPhone} • {isInvitationPending(inv) ? "Expira em" : "Expirou em"}{" "}
                        {safeFormatDateTime(inv.expiresAt, "pt-PT") || "7 dias após o envio"}
                      </span>
                    </div>

                    <div className="flex flex-wrap gap-1.5 self-start sm:self-auto">
                      <a
                        href={getInvitationWhatsAppUrl(inv)}
                        target="_blank"
                        rel="noreferrer"
                        className="px-3 py-1.5 text-xs font-bold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg flex items-center gap-1 min-h-[36px]"
                      >
                        <MessageCircle className="w-3.5 h-3.5" /> WhatsApp
                      </a>
                      {!isInvitationPending(inv) && (
                        <button
                          type="button"
                          onClick={() => handleResendInvitation(inv.id)}
                          className="px-3 py-1.5 text-xs font-bold text-orange-700 bg-orange-50 border border-orange-200 rounded-lg flex items-center gap-1 min-h-[36px]"
                        >
                          <RotateCcw className="w-3.5 h-3.5" /> Reenviar
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleCancelInvitation(inv.id)}
                        className="px-3 py-1.5 text-xs font-bold text-red-600 hover:bg-red-100 border border-red-200/80 rounded-lg min-h-[36px]"
                      >
                        Cancelar
                      </button>
                    </div>
                  </div>
                ))}
            </div>
          </div>
        )}

      {/* ========================================================================= */}
      {/* MODAL 1: CRIAR NOVA BANCA (Strictly Name, Address, TaxId - Belongs to User) */}
      {/* ========================================================================= */}
      {isCreateBancaOpen && (
        <PortalModal>
          <div className="fixed inset-0 bg-neutral-900/60 backdrop-blur-xs flex items-center justify-center p-4 z-55">
            <div className="bg-white w-full max-w-md rounded-3xl p-6 shadow-2xl space-y-5">
              <div className="flex items-center justify-between border-b border-neutral-100 pb-3">
                <div className="flex items-center space-x-2">
                  <div className="p-2 bg-orange-50 text-[#F97316] rounded-xl">
                    <Store className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-black text-neutral-900 uppercase tracking-wider">
                      Criar Nova Banca
                    </h3>
                    <p className="text-[11px] text-neutral-500 font-medium">
                      Adicionar um novo espaço comercial à sua conta
                    </p>
                  </div>
                </div>
                <button
                  onClick={() => setIsCreateBancaOpen(false)}
                  className="p-1 text-neutral-400 hover:text-neutral-700 rounded-lg"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleCreateBancaSubmit} className="space-y-4">
                <div>
                  <label className="block text-[11px] font-bold text-neutral-600 uppercase tracking-wider mb-1">
                    Nome da Banca *
                  </label>
                  <input
                    type="text"
                    required
                    autoFocus
                    placeholder="Ex: Loja de Roupas, Mercearia Central..."
                    value={newBancaName}
                    onChange={(e) => setNewBancaName(e.target.value)}
                    className="w-full px-3.5 py-2.5 border border-neutral-200 rounded-xl text-xs font-medium text-neutral-800 focus:outline-none focus:ring-2 focus:ring-[#F97316]"
                  />
                  <span className="text-[10px] text-neutral-400 mt-1 block">
                    A nova banca pertencerá à sua conta e começará com estoque e vendas próprios.
                  </span>
                </div>
                <div>
                  <label htmlFor="new-banca-color" className="block text-xs font-bold">Cor da banca no topo</label>
                  <input id="new-banca-color" type="color" value={newBancaColor} onChange={(event) => setNewBancaColor(event.target.value)} className="mt-2 h-10 w-16 cursor-pointer" />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-neutral-600 uppercase tracking-wider mb-1 flex items-center space-x-1">
                    <MapPin className="w-3.5 h-3.5 text-neutral-400" />
                    <span>Endereço (Opcional)</span>
                  </label>
                  <input
                    type="text"
                    placeholder="Ex: Mercado Central, Loja 14"
                    value={newBancaAddress}
                    onChange={(e) => setNewBancaAddress(e.target.value)}
                    className="w-full px-3.5 py-2.5 border border-neutral-200 rounded-xl text-xs font-medium text-neutral-800 focus:outline-none focus:ring-2 focus:ring-[#F97316]"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-neutral-600 uppercase tracking-wider mb-1 flex items-center space-x-1">
                    <FileText className="w-3.5 h-3.5 text-neutral-400" />
                    <span>
                      {user.country === "BR" ? "CPF / CNPJ (Opcional)" : "NUIT (Opcional)"}
                    </span>
                  </label>
                  <input
                    type="text"
                    placeholder={user.country === "BR" ? "Digite CPF ou CNPJ" : "Digite NUIT"}
                    value={newBancaTaxId}
                    onChange={(e) => setNewBancaTaxId(e.target.value)}
                    className="w-full px-3.5 py-2.5 border border-neutral-200 rounded-xl text-xs font-medium text-neutral-800 focus:outline-none focus:ring-2 focus:ring-[#F97316]"
                  />
                </div>

                <div className="pt-2 flex items-center space-x-2">
                  <button
                    type="button"
                    onClick={() => setIsCreateBancaOpen(false)}
                    className="flex-1 py-2.5 bg-neutral-100 hover:bg-neutral-200 text-neutral-700 text-xs font-black rounded-xl transition-all cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={isCreatingBanca || !newBancaName.trim()}
                    className="flex-1 py-2.5 bg-[#F97316] hover:bg-[#EA580C] text-white text-xs font-black rounded-xl transition-all shadow-md shadow-orange-100 flex items-center justify-center space-x-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <Check className="w-4 h-4" />
                    <span>{isCreatingBanca ? "Criando..." : "Criar Banca"}</span>
                  </button>
                </div>
              </form>
            </div>
          </div>
        </PortalModal>
      )}

      {/* ========================================================================= */}
      {/* MODAL 2: CONVIDAR MEMBRO (Explicit Banca, Auto Name, Auto Prefix, Checkboxes) */}
      {/* ========================================================================= */}
      {isInviteOpen && (
        <PortalModal>
          <div className="fixed inset-0 bg-neutral-900/60 backdrop-blur-xs flex items-center justify-center p-4 z-55">
            <div className="bg-white w-full max-w-lg rounded-3xl p-6 shadow-2xl space-y-5 max-h-[90vh] overflow-y-auto">
              {/* Header with explicit Banca destination */}
              <div className="flex items-center justify-between border-b border-neutral-100 pb-3">
                <div className="flex items-center space-x-2.5">
                  <div className="p-2 bg-orange-50 text-[#F97316] rounded-xl">
                    <UserPlus className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-black text-neutral-900 uppercase tracking-wider">
                      Convidar Membro
                    </h3>
                    <p className="text-xs text-neutral-600 font-bold">
                      Convidar membro para:{" "}
                      <span className="text-[#F97316]">{ownedBancas.find((banca) => banca.id === inviteBancaId)?.name || activeBanca.name}</span>
                    </p>
                  </div>
                </div>
                <button
                  onClick={() => setIsInviteOpen(false)}
                  className="p-1 text-neutral-400 hover:text-neutral-700 rounded-lg"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleInviteSubmit} className="space-y-4">
                <div>
                  <label htmlFor="invite-banca" className="block text-[11px] font-bold text-neutral-600 uppercase tracking-wider mb-1.5">
                    Banca que o membro vai gerir *
                  </label>
                  <select
                    id="invite-banca"
                    value={inviteBancaId}
                    onChange={(event) => setInviteBancaId(event.target.value)}
                    className="w-full px-3.5 py-2.5 border border-orange-200 bg-orange-50/40 rounded-xl text-xs font-bold text-neutral-800"
                    required
                  >
                    {ownedBancas.map((banca) => (
                      <option key={banca.id} value={banca.id}>{banca.name}</option>
                    ))}
                  </select>
                  <p className="text-[10px] text-neutral-500 mt-1">O membro só terá acesso à banca escolhida e às permissões abaixo.</p>
                </div>

                {/* Role selection */}
                <div>
                  <label className="block text-[11px] font-bold text-neutral-600 uppercase tracking-wider mb-1.5">
                    Função do Membro
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => handleInviteRoleChange("employee")}
                      className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                        inviteRole === "employee"
                          ? "border-[#F97316] bg-orange-50/60 ring-2 ring-orange-200"
                          : "border-neutral-200 bg-white hover:bg-neutral-50"
                      }`}
                    >
                      <span className="text-xs font-black text-neutral-900 block">Funcionário</span>
                      <span className="text-[10px] text-neutral-500 block mt-0.5">
                        Operações de venda e estoque básico
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleInviteRoleChange("manager")}
                      className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                        inviteRole === "manager"
                          ? "border-purple-600 bg-purple-50/60 ring-2 ring-purple-200"
                          : "border-neutral-200 bg-white hover:bg-neutral-50"
                      }`}
                    >
                      <span className="text-xs font-black text-neutral-900 block">Gerente</span>
                      <span className="text-[10px] text-neutral-500 block mt-0.5">
                        Gestão ampla de estoque e relatórios
                      </span>
                    </button>
                  </div>
                </div>

                {/* Country prefix & Phone input (No manual Name field) */}
                <div>
                  <label className="block text-[11px] font-bold text-neutral-600 uppercase tracking-wider mb-1">
                    Número de Celular do Membro *
                  </label>
                  <div className="flex items-center border border-neutral-200 rounded-xl overflow-hidden focus-within:ring-2 focus-within:ring-[#F97316] bg-white">
                    <div className="px-3.5 py-2.5 bg-neutral-100 border-r border-neutral-200 flex items-center space-x-1.5 shrink-0 select-none">
                      <span className="text-sm">{countryConfig.flag}</span>
                      <span className="text-xs font-bold text-neutral-700">
                        {countryConfig.phonePrefix}
                      </span>
                    </div>
                    <input
                      type="tel"
                      required
                      placeholder={activeCountryCode === "BR" ? "11 99999-9999" : "84 000 0000"}
                      value={inviteNationalPhone}
                      onChange={(e) => handlePhoneInputChange(e.target.value)}
                      className="w-full px-3.5 py-2.5 text-xs font-medium text-neutral-800 focus:outline-none bg-transparent"
                    />
                  </div>

                  {/* Auto Name Feedback or Lookup Status */}
                  <div className="mt-1.5">
                    {isLookingUpPhone ? (
                      <span className="text-[11px] text-neutral-400 font-medium">
                        Buscando titular da conta...
                      </span>
                    ) : lookedUpName ? (
                      <div className="flex items-center space-x-1.5 text-[11px] text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-lg border border-emerald-200">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                        <span>
                          Conta identificada: <strong>{lookedUpName}</strong>
                        </span>
                      </div>
                    ) : inviteNationalPhone.length >= countryConfig.phoneLength ? (
                      <span className="text-[11px] text-neutral-500">
                        O convite será enviado para este número. O nome será obtido automaticamente
                        na aceitação.
                      </span>
                    ) : null}
                  </div>
                </div>

                {/* Granular Permissions Checkboxes */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="block text-[11px] font-bold text-neutral-600 uppercase tracking-wider">
                      Permissões de Acesso
                    </label>
                    <span className="text-[10px] text-neutral-400 font-bold">
                      {Object.values(invitePermissions).filter(Boolean).length} de{" "}
                      {PERMISSION_CONFIG.length} permitidas
                    </span>
                  </div>

                  <div className="space-y-1.5 max-h-60 overflow-y-auto pr-1 border border-neutral-100 rounded-xl p-2 bg-neutral-50/40">
                    {PERMISSION_CONFIG.map(({ key, label, desc }) => {
                      const isAllowed = !!invitePermissions[key];
                      return (
                        <div
                          key={key}
                          onClick={() =>
                            setInvitePermissions(togglePermissionState(invitePermissions, key))
                          }
                          className={`flex items-center justify-between p-2.5 rounded-xl border transition-all cursor-pointer ${
                            isAllowed
                              ? "border-emerald-200 bg-emerald-50/40 text-neutral-900"
                              : "border-neutral-200/80 bg-white text-neutral-500"
                          }`}
                        >
                          <div className="pr-2">
                            <span className="text-xs font-bold block">{label}</span>
                            <span className="text-[10px] text-neutral-400 block">{desc}</span>
                          </div>

                          <div className="flex items-center space-x-2 shrink-0">
                            <span
                              className={`text-[10px] font-black px-2 py-0.5 rounded-md ${
                                isAllowed
                                  ? "bg-emerald-100 text-emerald-800"
                                  : "bg-neutral-100 text-neutral-500"
                              }`}
                            >
                              {isAllowed ? "☑ Permitido" : "☐ Não permitido"}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Submit & Cancel */}
                <div className="pt-2 flex items-center space-x-2">
                  <button
                    type="button"
                    onClick={() => setIsInviteOpen(false)}
                    className="flex-1 py-2.5 bg-neutral-100 hover:bg-neutral-200 text-neutral-700 text-xs font-black rounded-xl transition-all cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={isInviting || !isPhoneValid}
                    className="flex-1 py-2.5 bg-[#F97316] hover:bg-[#EA580C] text-white text-xs font-black rounded-xl transition-all shadow-md shadow-orange-100 flex items-center justify-center space-x-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <UserPlus className="w-4 h-4" />
                    <span>{isInviting ? "Enviando..." : "Enviar Convite"}</span>
                  </button>
                </div>
              </form>
            </div>
          </div>
        </PortalModal>
      )}

      {/* ========================================================================= */}
      {/* MODAL 3: EDITAR PERMISSÕES DE MEMBRO */}
      {/* ========================================================================= */}
      {editingMember && (
        <PortalModal>
          <div className="fixed inset-0 bg-neutral-900/60 backdrop-blur-xs flex items-center justify-center p-4 z-55">
            <div className="bg-white w-full max-w-lg rounded-3xl p-6 shadow-2xl space-y-5 max-h-[90vh] overflow-y-auto">
              <div className="flex items-center justify-between border-b border-neutral-100 pb-3">
                <div>
                  <h3 className="text-sm font-black text-neutral-900 uppercase tracking-wider">
                    Editar Permissões
                  </h3>
                  <p className="text-xs text-neutral-500 font-medium">
                    {editingMember.userName} • {editingMember.userPhone}
                  </p>
                </div>
                <button
                  onClick={() => setEditingMember(null)}
                  className="p-1 text-neutral-400 hover:text-neutral-700 rounded-lg"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="space-y-4">
                {/* Role Switcher */}
                <div>
                  <label className="block text-[11px] font-bold text-neutral-600 uppercase tracking-wider mb-1.5">
                    Função do Membro
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setEditRoleState("employee")}
                      className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                        editRoleState === "employee"
                          ? "border-[#F97316] bg-orange-50 ring-2 ring-orange-200"
                          : "border-neutral-200 bg-white"
                      }`}
                    >
                      <span className="text-xs font-black text-neutral-900 block">Funcionário</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setEditRoleState("manager")}
                      className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                        editRoleState === "manager"
                          ? "border-purple-600 bg-purple-50 ring-2 ring-purple-200"
                          : "border-neutral-200 bg-white"
                      }`}
                    >
                      <span className="text-xs font-black text-neutral-900 block">Gerente</span>
                    </button>
                  </div>
                </div>

                {/* Permissions List Checkboxes */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="block text-[11px] font-bold text-neutral-600 uppercase tracking-wider">
                      Permissões Concedidas
                    </label>
                    <span className="text-[10px] text-neutral-400 font-bold">
                      {Object.values(editPermissionsState).filter(Boolean).length} de{" "}
                      {PERMISSION_CONFIG.length} permitidas
                    </span>
                  </div>

                  <div className="space-y-1.5 max-h-60 overflow-y-auto pr-1 border border-neutral-100 rounded-xl p-2 bg-neutral-50/40">
                    {PERMISSION_CONFIG.map(({ key, label, desc }) => {
                      const isAllowed = !!editPermissionsState[key];
                      return (
                        <div
                          key={key}
                          onClick={() =>
                            setEditPermissionsState(
                              togglePermissionState(editPermissionsState, key),
                            )
                          }
                          className={`flex items-center justify-between p-2.5 rounded-xl border transition-all cursor-pointer ${
                            isAllowed
                              ? "border-emerald-200 bg-emerald-50/40 text-neutral-900"
                              : "border-neutral-200/80 bg-white text-neutral-500"
                          }`}
                        >
                          <div className="pr-2">
                            <span className="text-xs font-bold block">{label}</span>
                            <span className="text-[10px] text-neutral-400 block">{desc}</span>
                          </div>

                          <div className="flex items-center space-x-2 shrink-0">
                            <span
                              className={`text-[10px] font-black px-2 py-0.5 rounded-md ${
                                isAllowed
                                  ? "bg-emerald-100 text-emerald-800"
                                  : "bg-neutral-100 text-neutral-500"
                              }`}
                            >
                              {isAllowed ? "☑ Permitido" : "☐ Não permitido"}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="pt-2 flex items-center space-x-2">
                  <button
                    type="button"
                    onClick={() => setEditingMember(null)}
                    className="flex-1 py-2.5 bg-neutral-100 hover:bg-neutral-200 text-neutral-700 text-xs font-black rounded-xl transition-all cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    disabled={isSavingPermissions}
                    onClick={handleSaveMemberPermissions}
                    className="flex-1 py-2.5 bg-neutral-900 hover:bg-neutral-800 text-white text-xs font-black rounded-xl transition-all shadow-md flex items-center justify-center space-x-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <Check className="w-4 h-4 text-[#F97316]" />
                    <span>{isSavingPermissions ? "Salvando..." : "Salvar Alterações"}</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </PortalModal>
      )}

      {/* ========================================================================= */}
      {/* MODAL 4: CONFIRMAR REMOÇÃO DE MEMBRO */}
      {/* ========================================================================= */}
      {confirmRemoveMember && (
        <PortalModal>
          <div className="fixed inset-0 bg-neutral-900/60 backdrop-blur-xs flex items-center justify-center p-4 z-55">
            <div className="bg-white w-full max-w-sm rounded-3xl p-6 shadow-2xl space-y-4 text-center">
              <div className="w-12 h-12 rounded-full bg-red-100 text-red-600 flex items-center justify-center mx-auto">
                <Trash2 className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-sm font-black text-neutral-900">Remover Membro da Equipa?</h3>
                <p className="text-xs text-neutral-500 mt-1">
                  Tem certeza de que deseja remover <strong>{confirmRemoveMember.userName}</strong>{" "}
                  ({confirmRemoveMember.userPhone}) da banca <strong>{activeBanca.name}</strong>?
                </p>
              </div>

              <div className="flex items-center space-x-2 pt-2">
                <button
                  onClick={() => setConfirmRemoveMember(null)}
                  className="flex-1 py-2.5 bg-neutral-100 hover:bg-neutral-200 text-neutral-700 text-xs font-black rounded-xl transition-all cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  onClick={handleExecuteRemoveMember}
                  className="flex-1 py-2.5 bg-red-600 hover:bg-red-700 text-white text-xs font-black rounded-xl transition-all shadow-md shadow-red-100 cursor-pointer"
                >
                  Sim, Remover
                </button>
              </div>
            </div>
          </div>
        </PortalModal>
      )}

      {lastInvitation && (
        <PortalModal>
          <div className="fixed inset-0 bg-neutral-900/60 backdrop-blur-xs flex items-center justify-center p-4 z-55">
            <div className="bg-white w-full max-w-sm rounded-3xl p-6 shadow-2xl space-y-4 text-center">
              <div className="w-12 h-12 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center mx-auto">
                <MessageCircle className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-sm font-black text-neutral-900">Convite pronto</h3>
                <p className="text-xs text-neutral-500 mt-1">
                  <strong>{lastInvitation.targetName || lastInvitation.targetPhone}</strong> tem 7 dias para entrar na banca <strong>{lastInvitation.bancaName}</strong>.
                </p>
              </div>
              <a
                href={getInvitationWhatsAppUrl(lastInvitation)}
                target="_blank"
                rel="noreferrer"
                className="w-full py-3 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black rounded-xl flex items-center justify-center gap-2"
              >
                <MessageCircle className="w-4 h-4" /> Enviar convite pelo WhatsApp
              </a>
              <button
                type="button"
                onClick={() => setLastInvitation(null)}
                className="w-full py-2.5 bg-neutral-100 text-neutral-700 text-xs font-black rounded-xl"
              >
                Fechar
              </button>
            </div>
          </div>
        </PortalModal>
      )}

    </div>
  );
}
