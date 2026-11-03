import { useState } from "react";
import {
  LayoutDashboard,
  PlusCircle,
  Package,
  Receipt,
  History,
  SlidersHorizontal,
  Gift,
  FileText,
  MessageSquare,
  User as UserIcon,
  Settings,
  Shield,
  Plus,
  X,
  ChevronRight,
  Store,
  Check,
  LogOut,
  Sparkles,
} from "lucide-react";
import { motion, AnimatePresence } from "motion/react";
import { User } from "../types";
import { useActiveBanca } from "../hooks/useActiveBanca";
import { triggerProcessing } from "../lib/processing";
import { getPlanLimits } from "../services/subscriptionUtils";
import PortalModal from "./PortalModal";
import CreateBancaModal from "./CreateBancaModal";
import SyncStatusBadge from "./SyncStatusBadge";
import { LilasOverviewModal } from "./LilasOverviewModal";

interface MobileTopNavProps {
  activeTab: string;
  onTabChange: (tab: string) => void;
  onNewSaleClick: () => void;
  onOpenSupport: () => void;
  supportUnreadCount: number;
  isAdminUser: boolean;
  user: User | null;
  onViewPlans?: () => void;
  isDemoMode?: boolean;
  onExitDemo?: () => void;
}

export default function MobileTopNav({
  activeTab,
  onTabChange,
  onNewSaleClick,
  onOpenSupport,
  supportUnreadCount,
  isAdminUser,
  user,
  onViewPlans,
  isDemoMode,
  onExitDemo,
}: MobileTopNavProps) {
  const [isOptionsOpen, setIsOptionsOpen] = useState(false);
  const [isLilasOverviewOpen, setIsLilasOverviewOpen] = useState(false);
  const [isCreateBancaOpen, setIsCreateBancaOpen] = useState(false);
  const [isBancaSwitcherExpanded, setIsBancaSwitcherExpanded] = useState(false);

  const { activeBanca, allBancas, isPrincipal, isOwner, currentMembership, switchBanca } =
    useActiveBanca(user);

  const limits = getPlanLimits(user);
  const ownedBancas = allBancas.filter((b) => b.type === "principal" || b.type === "additional");

  const activeBancaLogo =
    activeBanca?.logoUrl ||
    currentMembership?.bancaLogoUrl ||
    (isOwner ? user?.avatarPhoto : undefined);

  const roleBadge = isPrincipal
    ? "Principal"
    : isOwner
      ? "Proprietário"
      : currentMembership?.role === "manager"
        ? "Gerente"
        : "Funcionário";

  const handleSelectBanca = (targetId: string) => {
    if (targetId === activeBanca?.id) {
      setIsBancaSwitcherExpanded(false);
      return;
    }

    const selected = allBancas.find((b) => b.id === targetId);
    if (selected && (selected.type === "principal" || selected.type === "additional")) {
      const ownedIndex = ownedBancas.findIndex((b) => b.id === targetId);
      if (ownedIndex >= limits.maxBancas) {
        triggerProcessing(
          `Banca bloqueada pelo limite do seu plano (${limits.maxBancas} banca).`,
          3000,
          "warning",
        );
        return;
      }
    }

    switchBanca(targetId);
    setIsBancaSwitcherExpanded(false);
    triggerProcessing("Banca alternada com sucesso!", 1500, "success");
  };

  // The 6 Top Tabs with distinct section colors for both inactive and active states
  const navTabs = [
    {
      id: "painel",
      label: "Início",
      icon: LayoutDashboard,
      isActive: activeTab === "painel",
      action: () => onTabChange("painel"),
      inactiveClass:
        "bg-orange-50/90 text-[#F97316] border border-orange-200/90 hover:bg-orange-100",
      activeClass: "bg-[#F97316] text-white border-2 border-[#F97316] shadow-sm",
      iconInactive: "text-[#F97316] stroke-[2.2]",
      iconActive: "text-white stroke-[2.5]",
    },
    {
      id: "nova_venda",
      label: "Nova Venda",
      icon: PlusCircle,
      isActive: false,
      action: () => onNewSaleClick(),
      isHighlight: true,
      inactiveClass:
        "bg-gradient-to-b from-[#F97316] to-[#EA580C] text-white border border-orange-400/50 shadow-xs hover:brightness-105",
      activeClass:
        "bg-gradient-to-b from-[#F97316] to-[#EA580C] text-white border border-orange-400/50 shadow-sm",
      iconInactive: "text-white stroke-[2.5]",
      iconActive: "text-white stroke-[2.5]",
    },
    {
      id: "estoque",
      label: "Estoque",
      icon: Package,
      isActive: activeTab === "estoque",
      action: () => onTabChange("estoque"),
      inactiveClass: "bg-amber-50/95 text-amber-800 border border-amber-300/90 hover:bg-amber-100",
      activeClass: "bg-amber-500 text-white border-2 border-[#F97316] shadow-sm",
      iconInactive: "text-amber-700 stroke-[2.2]",
      iconActive: "text-white stroke-[2.5]",
    },
    {
      id: "dividas",
      label: "Dívida",
      icon: Receipt,
      isActive: activeTab === "dividas",
      action: () => onTabChange("dividas"),
      inactiveClass: "bg-rose-50/95 text-rose-700 border border-rose-300/90 hover:bg-rose-100",
      activeClass: "bg-rose-600 text-white border-2 border-[#F97316] shadow-sm",
      iconInactive: "text-rose-600 stroke-[2.2]",
      iconActive: "text-white stroke-[2.5]",
    },
    {
      id: "historico",
      label: "Histórico",
      icon: History,
      isActive: activeTab === "historico",
      action: () => onTabChange("historico"),
      inactiveClass: "bg-blue-50/95 text-blue-700 border border-blue-300/90 hover:bg-blue-100",
      activeClass: "bg-blue-600 text-white border-2 border-[#F97316] shadow-sm",
      iconInactive: "text-blue-600 stroke-[2.2]",
      iconActive: "text-white stroke-[2.5]",
    },
    {
      id: "opcoes",
      label: "Opções",
      icon: SlidersHorizontal,
      isActive:
        isOptionsOpen ||
        ["parceiros", "documentos", "perfil", "configuracoes", "administracao"].includes(activeTab),
      action: () => setIsOptionsOpen(true),
      hasBadge: supportUnreadCount > 0,
      inactiveClass:
        "bg-indigo-50/95 text-indigo-700 border border-indigo-300/90 hover:bg-indigo-100",
      activeClass: "bg-[#F97316] text-white border-2 border-[#F97316] shadow-sm",
      iconInactive: "text-indigo-600 stroke-[2.2]",
      iconActive: "text-white stroke-[2.5]",
    },
  ];

  return (
    <>
      {/* 1. TOP 6-TAB FIXED/STICKY NAVIGATION BAR */}
      <nav
        id="mobile-top-six-tab-bar"
        className="w-full bg-white/95 backdrop-blur-md border-b-2 border-orange-200/90 shadow-[0_2px_8px_rgba(0,0,0,0.04)] select-none z-30 py-1 px-1"
      >
        <div className="grid grid-cols-6 gap-1 h-[52px] items-stretch w-full max-w-lg mx-auto">
          {navTabs.map((tab) => {
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                type="button"
                id={`mobile-tab-${tab.id}`}
                onClick={tab.action}
                className={`flex flex-col items-center justify-center py-1 px-0.5 rounded-xl transition-all duration-150 relative cursor-pointer active:scale-95 ${
                  tab.isActive ? tab.activeClass : tab.inactiveClass
                }`}
              >
                {/* ÍCONE (CENTRALIZADO EM CIMA) */}
                <div className="relative flex items-center justify-center mb-0.5">
                  <Icon
                    className={`w-4.5 h-4.5 transition-transform ${
                      tab.isActive ? `${tab.iconActive} scale-105` : tab.iconInactive
                    }`}
                  />
                  {tab.hasBadge && (
                    <span className="absolute -top-1 -right-1 w-2 h-2 rounded-full bg-emerald-500 ring-2 ring-white animate-pulse" />
                  )}
                </div>

                {/* NOME (CENTRALIZADO POR BAIXO DO ÍCONE) */}
                <span
                  className={`text-[9px] min-[360px]:text-[9.5px] min-[390px]:text-[10px] tracking-tight leading-tight text-center truncate max-w-full ${
                    tab.isActive || tab.isHighlight ? "font-black" : "font-bold"
                  }`}
                >
                  {tab.label}
                </span>

                {/* INDICADOR INFERIOR DE ABA ATIVA */}
                {tab.isActive && (
                  <span className="absolute -bottom-0.5 left-1/2 -translate-x-1/2 w-5 h-1 bg-[#F97316] rounded-full shadow-2xs" />
                )}
              </button>
            );
          })}
        </div>
      </nav>

      {/* 2. OPÇÕES SHEET / MODAL */}
      <AnimatePresence>
        {isOptionsOpen && (
          <PortalModal>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setIsOptionsOpen(false)}
              className="fixed inset-0 bg-neutral-950/60 backdrop-blur-xs z-50 flex items-end sm:items-center justify-center p-0 sm:p-4"
            >
              <motion.div
                initial={{ y: "100%" }}
                animate={{ y: 0 }}
                exit={{ y: "100%" }}
                transition={{ type: "spring", damping: 25, stiffness: 280 }}
                onClick={(e) => e.stopPropagation()}
                className="bg-white w-full max-w-lg rounded-t-3xl sm:rounded-3xl shadow-2xl border-2 border-orange-200 border-t-4 border-t-[#F97316] overflow-hidden max-h-[90vh] flex flex-col pb-[calc(1rem+env(safe-area-inset-bottom,0px))]"
              >
                {/* Drag Handle & Header */}
                <div className="pt-3 pb-2 px-5 border-b border-neutral-100 flex items-center justify-between shrink-0">
                  <div className="flex items-center space-x-2">
                    <div className="p-2 rounded-xl bg-orange-50 text-[#F97316] border border-orange-200">
                      <SlidersHorizontal className="w-4 h-4" />
                    </div>
                    <div>
                      <h3 className="text-sm font-black text-neutral-900 uppercase tracking-tight">
                        Opções e Ferramentas
                      </h3>
                      <p className="text-[10px] text-neutral-500 font-medium">
                        Minha Banca • Recursos complementares
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center space-x-2">
                    <SyncStatusBadge user={user} />
                    <button
                      type="button"
                      onClick={() => setIsOptionsOpen(false)}
                      className="p-1.5 text-neutral-500 hover:text-neutral-800 rounded-full bg-neutral-100 hover:bg-neutral-200 transition-colors cursor-pointer"
                    >
                      <X className="w-5 h-5" />
                    </button>
                  </div>
                </div>

                {/* Scrollable Options Body */}
                <div className="overflow-y-auto px-4 py-3 space-y-3 overscroll-contain">
                  {/* PRIMEIRA ÁREA DO MENU OPÇÕES: ÁREA DE PERFIL E BANCA ATIVA */}
                  <div className="bg-neutral-900 text-white rounded-2xl p-4 shadow-sm border border-neutral-800">
                    <div className="flex items-center space-x-3.5">
                      {/* PRIMEIRO: FOTO REAL DO PERFIL */}
                      <div className="relative shrink-0">
                        {user?.avatarPhoto || activeBancaLogo ? (
                          <img
                            src={user?.avatarPhoto || activeBancaLogo}
                            alt={activeBanca?.name || "Perfil"}
                            referrerPolicy="no-referrer"
                            className="w-12 h-12 rounded-full object-cover border-2 border-[#F97316] shadow-2xs"
                          />
                        ) : (
                          <div className="w-12 h-12 rounded-full bg-gradient-to-tr from-amber-600 to-[#F97316] text-white flex items-center justify-center font-black text-base border-2 border-orange-400 shadow-2xs uppercase">
                            {user?.fullName
                              ? user.fullName.charAt(0)
                              : activeBanca?.name
                                ? activeBanca.name.charAt(0)
                                : "B"}
                          </div>
                        )}
                        <span
                          className="absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full bg-emerald-500 border-2 border-neutral-900"
                          title="Ativa"
                        />
                      </div>

                      {/* SEGUNDO E TERCEIRO: NOME DA BANCA ATIVA & PROPRIETÁRIO DA CONTA */}
                      <div className="min-w-0 flex-1">
                        {/* SEGUNDO: NOME DA BANCA ATIVA */}
                        <div className="flex items-center space-x-1.5 leading-tight">
                          <h4 className="text-sm font-black text-white truncate tracking-tight">
                            {activeBanca?.name || "Minha Banca Principal"}
                          </h4>
                          <span className="text-[9px] font-black uppercase px-1.5 py-0.2 rounded-full bg-[#F97316] text-white shrink-0">
                            {roleBadge}
                          </span>
                        </div>

                        {/* TERCEIRO: NOME COMPLETO DO PROPRIETÁRIO DA CONTA */}
                        <p className="text-xs font-medium text-neutral-300 truncate mt-1">
                          {user?.fullName ||
                            user?.ownerName ||
                            activeBanca?.ownerName ||
                            "Proprietário da Conta"}
                        </p>
                      </div>

                      {/* BOTÃO TROCAR DE BANCA (SE HOUVER MAIS DE UMA BANCA) */}
                      {allBancas.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setIsBancaSwitcherExpanded(!isBancaSwitcherExpanded)}
                          className="px-2.5 py-1 text-[11px] font-bold text-white bg-white/10 hover:bg-white/20 border border-white/20 rounded-xl shrink-0 transition-colors cursor-pointer active:scale-95"
                        >
                          {isBancaSwitcherExpanded ? "Fechar" : "Trocar"}
                        </button>
                      )}
                    </div>

                    {/* Expandable Switcher if user has multiple bancas */}
                    {isBancaSwitcherExpanded && allBancas.length > 1 && (
                      <div className="mt-3 pt-3 border-t border-neutral-800 space-y-1.5">
                        <span className="text-[10px] font-bold text-neutral-400 uppercase tracking-wider block">
                          Suas Bancas Registadas:
                        </span>
                        {allBancas.map((b) => {
                          const isSelected = b.id === activeBanca?.id;
                          return (
                            <button
                              key={b.id}
                              type="button"
                              onClick={() => handleSelectBanca(b.id)}
                              className={`w-full flex items-center justify-between p-2.5 rounded-xl text-left transition-all ${
                                isSelected
                                  ? "bg-[#F97316] text-white font-bold shadow-2xs"
                                  : "bg-neutral-800/90 text-neutral-200 border border-neutral-700/70 hover:bg-neutral-700/80"
                              }`}
                            >
                              <div className="flex items-center space-x-2 truncate">
                                <Store
                                  className={`w-4 h-4 ${isSelected ? "text-white" : "text-neutral-400"}`}
                                />
                                <span
                                  className={`text-xs ${isSelected ? "font-black text-white" : "font-semibold text-neutral-200"} truncate`}
                                >
                                  {b.name}
                                </span>
                              </div>
                              {isSelected && (
                                <Check className="w-4 h-4 text-white shrink-0 stroke-[3]" />
                              )}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* OPÇÕES EM ORDEM ESTRITA */}
                  <div className="space-y-2">
                    {/* 1. Lilas (Créditos DUCMA / Administração) */}
                    <button
                      type="button"
                      id="opt-lilas"
                      onClick={() => {
                        setIsOptionsOpen(false);
                        setIsLilasOverviewOpen(true);
                      }}
                      className={`w-full flex items-center justify-between p-3 rounded-2xl border shadow-2xs transition-all active:scale-98 cursor-pointer group text-left ${
                        isLilasOverviewOpen
                          ? "bg-purple-100/90 border-2 border-purple-600"
                          : "bg-purple-50/70 hover:bg-purple-100/70 border-purple-200/90"
                      }`}
                    >
                      <div className="flex items-center space-x-3">
                        <div className="w-9 h-9 rounded-xl bg-purple-600 text-white flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform shadow-2xs">
                          <Sparkles className="w-4.5 h-4.5 text-yellow-300" />
                        </div>
                        <div>
                          <div className="flex items-center space-x-1.5">
                            <h4 className="text-xs font-black text-purple-950">
                              {isAdminUser ? "Administração de Lilas" : "Lilas (Créditos DUCMA)"}
                            </h4>
                            <span className="text-[9px] font-bold px-1.5 py-0.2 rounded-full bg-purple-200 text-purple-900">
                              {isAdminUser ? "Administração" : "Gestão & Compra"}
                            </span>
                          </div>
                          <p className="text-[10px] text-purple-800/80 font-medium">
                            {isAdminUser
                              ? "Gestão global de contas, atribuição direta e comprovativos"
                              : "Consultar saldo, comprar, transferir e taxas"}
                          </p>
                        </div>
                      </div>
                      <ChevronRight className="w-4 h-4 text-purple-600 group-hover:text-purple-900 transition-colors" />
                    </button>

                    {/* 2. Programa de Parceiros */}
                    <button
                      type="button"
                      id="opt-parceiros"
                      onClick={() => {
                        setIsOptionsOpen(false);
                        onTabChange("parceiros");
                      }}
                      className={`w-full flex items-center justify-between p-3 rounded-2xl border shadow-2xs transition-all active:scale-98 cursor-pointer group text-left ${
                        activeTab === "parceiros"
                          ? "bg-amber-100/90 border-2 border-[#F97316]"
                          : "bg-amber-50/60 hover:bg-amber-50 border-amber-200/90"
                      }`}
                    >
                      <div className="flex items-center space-x-3">
                        <div className="w-9 h-9 rounded-xl bg-amber-500 text-white flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform shadow-2xs">
                          <Gift className="w-4.5 h-4.5" />
                        </div>
                        <div>
                          <h4 className="text-xs font-black text-amber-950">
                            Programa de Parceiros
                          </h4>
                          <p className="text-[10px] text-amber-800/80 font-medium">
                            Indicações, comissões e saldo disponível
                          </p>
                        </div>
                      </div>
                      <ChevronRight className="w-4 h-4 text-amber-700 group-hover:text-amber-950 transition-colors" />
                    </button>

                    {/* 2. Documentos e Relatórios */}
                    <button
                      type="button"
                      id="opt-documentos"
                      onClick={() => {
                        setIsOptionsOpen(false);
                        onTabChange("documentos");
                      }}
                      className={`w-full flex items-center justify-between p-3 rounded-2xl border shadow-2xs transition-all active:scale-98 cursor-pointer group text-left ${
                        activeTab === "documentos"
                          ? "bg-indigo-100/90 border-2 border-[#F97316]"
                          : "bg-indigo-50/60 hover:bg-indigo-50 border-indigo-200/90"
                      }`}
                    >
                      <div className="flex items-center space-x-3">
                        <div className="w-9 h-9 rounded-xl bg-indigo-600 text-white flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform shadow-2xs">
                          <FileText className="w-4.5 h-4.5" />
                        </div>
                        <div>
                          <h4 className="text-xs font-black text-indigo-950">
                            Documentos e Relatórios
                          </h4>
                          <p className="text-[10px] text-indigo-800/80 font-medium">
                            Faturas, relatórios financeiros e comprovativos
                          </p>
                        </div>
                      </div>
                      <ChevronRight className="w-4 h-4 text-indigo-600 group-hover:text-indigo-900 transition-colors" />
                    </button>

                    {/* 3. Suporte (Verde Esmeralda Minha Banca) */}
                    <button
                      type="button"
                      id="opt-suporte"
                      onClick={() => {
                        setIsOptionsOpen(false);
                        onOpenSupport();
                      }}
                      className="w-full flex items-center justify-between p-3 rounded-2xl bg-emerald-50/80 hover:bg-emerald-100/70 border border-emerald-300 shadow-2xs transition-all active:scale-98 cursor-pointer group text-left"
                    >
                      <div className="flex items-center space-x-3">
                        <div className="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform shadow-xs">
                          <MessageSquare className="w-4.5 h-4.5" />
                        </div>
                        <div>
                          <div className="flex items-center space-x-1.5">
                            <h4 className="text-xs font-black text-emerald-950">Suporte</h4>
                            <span className="text-[9px] font-bold px-1.5 py-0.2 rounded-full bg-emerald-200/80 text-emerald-800">
                              Em tempo real
                            </span>
                          </div>
                          <p className="text-[10px] text-emerald-700 font-medium">
                            Atendimento humano com nossa equipa técnica
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center space-x-1.5">
                        {supportUnreadCount > 0 && (
                          <span className="bg-red-600 text-white text-[9px] font-black px-1.5 py-0.5 rounded-full animate-pulse">
                            {supportUnreadCount > 9 ? "9+" : supportUnreadCount}
                          </span>
                        )}
                        <ChevronRight className="w-4 h-4 text-emerald-600 group-hover:text-emerald-800 transition-colors" />
                      </div>
                    </button>

                    {/* 4. Meu Perfil e Segurança */}
                    <button
                      type="button"
                      id="opt-perfil"
                      onClick={() => {
                        setIsOptionsOpen(false);
                        onTabChange("perfil");
                      }}
                      className={`w-full flex items-center justify-between p-3 rounded-2xl border shadow-2xs transition-all active:scale-98 cursor-pointer group text-left ${
                        activeTab === "perfil"
                          ? "bg-orange-100/80 border-2 border-[#F97316]"
                          : "bg-orange-50/60 hover:bg-orange-50 border-orange-200/90"
                      }`}
                    >
                      <div className="flex items-center space-x-3">
                        <div className="w-9 h-9 rounded-xl bg-[#F97316] text-white flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform shadow-2xs">
                          <UserIcon className="w-4.5 h-4.5" />
                        </div>
                        <div>
                          <h4 className="text-xs font-black text-neutral-900">
                            Meu Perfil e Segurança
                          </h4>
                          <p className="text-[10px] text-neutral-600 font-medium">
                            Dados do utilizador, sessão, PIN e autenticação
                          </p>
                        </div>
                      </div>
                      <ChevronRight className="w-4 h-4 text-[#F97316] transition-colors" />
                    </button>

                    {/* 5. Configurações da Banca */}
                    <button
                      type="button"
                      id="opt-configuracoes-banca"
                      onClick={() => {
                        setIsOptionsOpen(false);
                        onTabChange("configuracoes");
                      }}
                      className={`w-full flex items-center justify-between p-3 rounded-2xl border shadow-2xs transition-all active:scale-98 cursor-pointer group text-left ${
                        activeTab === "configuracoes"
                          ? "bg-orange-100/80 border-2 border-[#F97316]"
                          : "bg-orange-50/60 hover:bg-orange-50 border-orange-200/90"
                      }`}
                    >
                      <div className="flex items-center space-x-3">
                        <div className="w-9 h-9 rounded-xl bg-[#F97316] text-white flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform shadow-2xs">
                          <Settings className="w-4.5 h-4.5" />
                        </div>
                        <div>
                          <h4 className="text-xs font-black text-neutral-900">
                            Configurações da Banca
                          </h4>
                          <p className="text-[10px] text-neutral-600 font-medium">
                            Nome da banca, cores, tema, endereço e moeda
                          </p>
                        </div>
                      </div>
                      <ChevronRight className="w-4 h-4 text-[#F97316] transition-colors" />
                    </button>

                    {/* 6. Conta de Administrador (Apenas para Admins) */}
                    {isAdminUser && (
                      <button
                        type="button"
                        id="opt-admin"
                        onClick={() => {
                          setIsOptionsOpen(false);
                          onTabChange("administracao");
                        }}
                        className={`w-full flex items-center justify-between p-3 rounded-2xl border shadow-2xs transition-all active:scale-98 cursor-pointer group text-left ${
                          activeTab === "administracao"
                            ? "bg-purple-100/90 border-2 border-[#F97316]"
                            : "bg-purple-50/80 hover:bg-purple-100/60 border-purple-300"
                        }`}
                      >
                        <div className="flex items-center space-x-3">
                          <div className="w-9 h-9 rounded-xl bg-purple-600 text-white flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform shadow-xs">
                            <Shield className="w-4.5 h-4.5" />
                          </div>
                          <div>
                            <div className="flex items-center space-x-1.5">
                              <h4 className="text-xs font-black text-purple-950">
                                Conta de Administrador
                              </h4>
                              <span className="text-[9px] font-bold px-1.5 py-0.2 rounded-full bg-purple-200 text-purple-800">
                                Acesso Restrito
                              </span>
                            </div>
                            <p className="text-[10px] text-purple-700 font-medium">
                              Gestão global do sistema, licenças e métricas
                            </p>
                          </div>
                        </div>
                        <ChevronRight className="w-4 h-4 text-purple-600 group-hover:text-purple-800 transition-colors" />
                      </button>
                    )}

                    {/* 7. Nova Banca */}
                    <button
                      type="button"
                      id="opt-nova-banca"
                      onClick={() => {
                        setIsOptionsOpen(false);
                        setIsCreateBancaOpen(true);
                      }}
                      className="w-full flex items-center justify-between p-3 rounded-2xl bg-gradient-to-r from-[#F97316] to-[#EA580C] text-white shadow-sm transition-all active:scale-98 cursor-pointer group text-left border border-orange-400/50"
                    >
                      <div className="flex items-center space-x-3">
                        <div className="w-9 h-9 rounded-xl bg-white/20 text-white flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                          <Plus className="w-5 h-5 stroke-[2.5]" />
                        </div>
                        <div>
                          <h4 className="text-xs font-black text-white">Nova Banca</h4>
                          <p className="text-[10px] text-white/85 font-medium">
                            Cadastrar novo ponto de venda ou filial isolada
                          </p>
                        </div>
                      </div>
                      <span className="text-[10px] font-black px-2.5 py-1 rounded-lg bg-white/20 text-white">
                        Criar
                      </span>
                    </button>
                  </div>

                  {/* Sair da Demonstração (Se estiver em modo demo) */}
                  {isDemoMode && onExitDemo && (
                    <div className="pt-2 border-t border-neutral-100">
                      <button
                        type="button"
                        onClick={() => {
                          setIsOptionsOpen(false);
                          onExitDemo();
                        }}
                        className="w-full flex items-center justify-center space-x-2 py-2.5 px-3 rounded-xl bg-red-50 hover:bg-red-100 text-red-600 text-xs font-bold transition-colors cursor-pointer border border-red-200"
                      >
                        <LogOut className="w-4 h-4 stroke-[2.5]" />
                        <span>Sair do Modo de Demonstração</span>
                      </button>
                    </div>
                  )}
                </div>
              </motion.div>
            </motion.div>
          </PortalModal>
        )}
      </AnimatePresence>

      {/* Modal de Criação de Nova Banca */}
      <CreateBancaModal
        isOpen={isCreateBancaOpen}
        onClose={() => setIsCreateBancaOpen(false)}
        user={user}
        onViewPlans={onViewPlans}
      />

      {/* Modal Visão Geral do Sistema Lilas */}
      {user && (
        <LilasOverviewModal
          user={user}
          isOpen={isLilasOverviewOpen}
          onClose={() => setIsLilasOverviewOpen(false)}
        />
      )}
    </>
  );
}
