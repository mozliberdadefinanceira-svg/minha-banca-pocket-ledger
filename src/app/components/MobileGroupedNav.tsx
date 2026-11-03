import React, { useState } from "react";
import {
  LayoutDashboard,
  Package,
  Receipt,
  History,
  Settings,
  Shield,
  MessageSquare,
  Gift,
  FileText,
  Plus,
  X,
  ChevronRight,
  MoreHorizontal,
  User as UserIcon,
  ArrowUpRight,
} from "lucide-react";
import { motion, AnimatePresence } from "motion/react";
import PortalModal from "./PortalModal";

export interface GroupOption {
  id: string;
  title: string;
  subtitle: string;
  icon: React.ElementType;
  colorClass: string;
  badge?: string | number;
  action: () => void;
  isSpecial?: boolean;
}

export interface NavGroup {
  id: string;
  label: string;
  icon: React.ElementType;
  associatedTabs: string[];
  options?: GroupOption[];
  directTab?: string;
}

interface MobileGroupedNavProps {
  activeTab: string;
  onTabChange: (tab: string) => void;
  onNewSaleClick: () => void;
  onOpenSupport: () => void;
  supportUnreadCount: number;
  isAdminUser: boolean;
  onViewPlans?: () => void;
}

export default function MobileGroupedNav({
  activeTab,
  onTabChange,
  onNewSaleClick,
  onOpenSupport,
  supportUnreadCount,
  isAdminUser,
}: MobileGroupedNavProps) {
  const [selectedGroup, setSelectedGroup] = useState<NavGroup | null>(null);

  // Group definitions
  const navGroups: NavGroup[] = [
    {
      id: "inicio",
      label: "Início",
      icon: LayoutDashboard,
      associatedTabs: ["painel"],
      directTab: "painel",
    },
    {
      id: "vendas",
      label: "Vendas",
      icon: Receipt,
      associatedTabs: ["historico", "dividas"],
      options: [
        {
          id: "opt-nova-venda",
          title: "Registar Nova Venda",
          subtitle: "Lançamento rápido à vista ou fiado",
          icon: Plus,
          colorClass: "bg-orange-500 text-white",
          isSpecial: true,
          action: () => {
            setSelectedGroup(null);
            onNewSaleClick();
          },
        },
        {
          id: "opt-historico",
          title: "Extrato e Histórico",
          subtitle: "Todas as vendas e movimentações de caixa",
          icon: History,
          colorClass: "bg-blue-50 text-blue-600",
          action: () => {
            setSelectedGroup(null);
            onTabChange("historico");
          },
        },
        {
          id: "opt-dividas",
          title: "Controlo de Dívidas",
          subtitle: "Gestão de fiados, prazos e amortizações",
          icon: Receipt,
          colorClass: "bg-amber-50 text-amber-600",
          action: () => {
            setSelectedGroup(null);
            onTabChange("dividas");
          },
        },
      ],
    },
    {
      id: "produtos",
      label: "Estoque",
      icon: Package,
      associatedTabs: ["estoque"],
      directTab: "estoque",
    },
    {
      id: "mais",
      label: "Mais",
      icon: MoreHorizontal,
      associatedTabs: [
        "dividas",
        "historico",
        "parceiros",
        "documentos",
        "configuracoes",
        "perfil",
        "administracao",
      ],
      options: [
        {
          id: "opt-dividas",
          title: "Controlo de Dívidas",
          subtitle: "Gestão de fiados, clientes e amortizações",
          icon: Receipt,
          colorClass: "bg-amber-50 text-amber-600",
          action: () => {
            setSelectedGroup(null);
            onTabChange("dividas");
          },
        },
        {
          id: "opt-historico",
          title: "Extrato & Histórico",
          subtitle: "Histórico completo de vendas e movimentações",
          icon: History,
          colorClass: "bg-blue-50 text-blue-600",
          action: () => {
            setSelectedGroup(null);
            onTabChange("historico");
          },
        },
        {
          id: "opt-parceiros",
          title: "Programa de Parceiros",
          subtitle: "Indique o app e ganhe comissões recorrentes",
          icon: Gift,
          colorClass: "bg-orange-50 text-[#F97316]",
          badge: "Ganhos",
          action: () => {
            setSelectedGroup(null);
            onTabChange("parceiros");
          },
        },
        {
          id: "opt-documentos",
          title: "Documentos e Relatórios",
          subtitle: "Faturas, relatórios financeiros e comprovativos",
          icon: FileText,
          colorClass: "bg-indigo-50 text-indigo-600",
          action: () => {
            setSelectedGroup(null);
            onTabChange("documentos");
          },
        },
        {
          id: "opt-suporte",
          title: "Suporte & Ajuda",
          subtitle: "Atendimento humano em tempo real",
          icon: MessageSquare,
          colorClass: "bg-emerald-50 text-emerald-600",
          badge:
            supportUnreadCount > 0
              ? supportUnreadCount > 9
                ? "9+"
                : supportUnreadCount
              : undefined,
          action: () => {
            setSelectedGroup(null);
            onOpenSupport();
          },
        },
        {
          id: "opt-configuracoes",
          title: "Configurações da Banca",
          subtitle: "Equipa de operadores, dados e preferências",
          icon: Settings,
          colorClass: "bg-neutral-100 text-neutral-700",
          action: () => {
            setSelectedGroup(null);
            onTabChange("configuracoes");
          },
        },
        {
          id: "opt-perfil",
          title: "Meu Perfil & Segurança",
          subtitle: "Dados de acesso, PIN e detalhes da conta",
          icon: UserIcon,
          colorClass: "bg-teal-50 text-teal-600",
          action: () => {
            setSelectedGroup(null);
            onTabChange("perfil");
          },
        },
        ...(isAdminUser
          ? [
              {
                id: "opt-admin",
                title: "Painel de Administração",
                subtitle: "Gestão de utilizadores, planos e sistema",
                icon: Shield,
                colorClass: "bg-red-50 text-red-600",
                action: () => {
                  setSelectedGroup(null);
                  onTabChange("administracao");
                },
              },
            ]
          : []),
      ],
    },
  ];

  const handleGroupClick = (group: NavGroup) => {
    if (group.directTab) {
      onTabChange(group.directTab);
      setSelectedGroup(null);
    } else {
      setSelectedGroup(group);
    }
  };

  return (
    <div
      id="mobile-grouped-navigation"
      className="w-full bg-white border-b border-neutral-100 select-none"
    >
      {/* 1. Top Segmented Group Tabs Bar */}
      <div className="flex items-center justify-between px-2 py-1.5 gap-1.5 overflow-x-auto no-scrollbar">
        {navGroups.map((group) => {
          const Icon = group.icon;
          const isCurrentActive = group.associatedTabs.includes(activeTab);
          const isGroupOpen = selectedGroup?.id === group.id;

          return (
            <button
              key={group.id}
              type="button"
              id={`mobile-group-tab-${group.id}`}
              onClick={() => handleGroupClick(group)}
              className={`flex-1 min-w-0 py-2 px-2.5 rounded-xl flex items-center justify-center space-x-1.5 transition-all duration-150 cursor-pointer active:scale-95 ${
                isCurrentActive || isGroupOpen
                  ? "bg-neutral-900 text-white shadow-xs font-bold"
                  : "bg-neutral-50/80 text-neutral-600 hover:bg-neutral-100 font-semibold"
              }`}
            >
              <Icon
                className={`w-3.5 h-3.5 shrink-0 ${isCurrentActive || isGroupOpen ? "text-[#F97316]" : "text-neutral-500"}`}
              />
              <span className="text-[11px] tracking-tight truncate">{group.label}</span>
              {group.id === "mais" && supportUnreadCount > 0 && (
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse shrink-0" />
              )}
            </button>
          );
        })}
      </div>

      {/* 2. Bottom Sheet / Group Detail Modal */}
      <AnimatePresence>
        {selectedGroup && selectedGroup.options && (
          <PortalModal>
            <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center">
              {/* Backdrop */}
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => setSelectedGroup(null)}
                className="fixed inset-0 bg-black/40 backdrop-blur-xs"
              />

              {/* Sheet Card */}
              <motion.div
                initial={{ y: "100%", opacity: 0.8 }}
                animate={{ y: 0, opacity: 1 }}
                exit={{ y: "100%", opacity: 0 }}
                transition={{ type: "spring", damping: 26, stiffness: 280 }}
                className="relative w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-3xl p-5 shadow-2xl z-10 border border-neutral-100 max-h-[85vh] overflow-y-auto"
              >
                {/* Header of the Group */}
                <div className="flex items-center justify-between pb-3.5 border-b border-neutral-100 mb-3">
                  <div className="flex items-center space-x-2.5">
                    <div className="p-2 bg-neutral-100 rounded-xl text-neutral-800">
                      {React.createElement(selectedGroup.icon, {
                        className: "w-5 h-5 text-[#F97316]",
                      })}
                    </div>
                    <div>
                      <h3 className="text-sm font-black text-neutral-900 leading-none">
                        Opções de {selectedGroup.label}
                      </h3>
                      <p className="text-[11px] text-neutral-400 font-medium mt-1">
                        Selecione a função desejada
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => setSelectedGroup(null)}
                    className="p-2 text-neutral-400 hover:text-neutral-700 hover:bg-neutral-100 rounded-full transition-colors cursor-pointer"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                {/* Options List */}
                <div className="space-y-2">
                  {selectedGroup.options.map((opt) => {
                    const OptIcon = opt.icon;

                    if (opt.isSpecial) {
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={opt.action}
                          className="w-full p-3.5 bg-gradient-to-r from-[#F97316] to-[#EA580C] hover:from-[#EA580C] hover:to-[#C2410C] text-white rounded-2xl flex items-center justify-between shadow-md shadow-orange-500/20 active:scale-98 transition-all cursor-pointer border border-orange-400/30"
                        >
                          <div className="flex items-center space-x-3 text-left min-w-0">
                            <div className="p-2 bg-white/20 rounded-xl shrink-0">
                              <OptIcon className="w-5 h-5 stroke-[3]" />
                            </div>
                            <div className="min-w-0">
                              <h4 className="text-xs font-black uppercase tracking-wider leading-tight">
                                {opt.title}
                              </h4>
                              <p className="text-[10px] text-orange-100 font-medium truncate mt-0.5">
                                {opt.subtitle}
                              </p>
                            </div>
                          </div>
                          <ArrowUpRight className="w-4 h-4 text-white/80 shrink-0" />
                        </button>
                      );
                    }

                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={opt.action}
                        className="w-full p-3 bg-neutral-50/70 hover:bg-neutral-100/90 rounded-2xl flex items-center justify-between transition-all active:scale-98 cursor-pointer border border-neutral-200/60 text-left group"
                      >
                        <div className="flex items-center space-x-3 min-w-0">
                          <div
                            className={`p-2.5 rounded-xl shrink-0 ${opt.colorClass} group-hover:scale-105 transition-transform`}
                          >
                            <OptIcon className="w-4.5 h-4.5" />
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center space-x-2">
                              <h4 className="text-xs font-bold text-neutral-800 group-hover:text-neutral-950 truncate">
                                {opt.title}
                              </h4>
                              {opt.badge && (
                                <span className="bg-[#F97316] text-white text-[9px] font-black px-1.5 py-0.2 rounded-full uppercase tracking-wider">
                                  {opt.badge}
                                </span>
                              )}
                            </div>
                            <p className="text-[10px] text-neutral-500 truncate mt-0.5">
                              {opt.subtitle}
                            </p>
                          </div>
                        </div>

                        <ChevronRight className="w-4 h-4 text-neutral-400 group-hover:text-neutral-700 shrink-0 ml-2" />
                      </button>
                    );
                  })}
                </div>
              </motion.div>
            </div>
          </PortalModal>
        )}
      </AnimatePresence>
    </div>
  );
}
