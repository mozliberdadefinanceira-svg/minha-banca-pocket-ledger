import React, { useState } from "react";
import { Gift, FileText, MessageSquare, Settings, Shield, Coins } from "lucide-react";
import { motion, AnimatePresence } from "motion/react";

export interface RightNavItem {
  id: string;
  shortLabel: string;
  fullLabel: string;
  subtitle: string;
  icon: React.ElementType;
  isAction?: boolean;
  badge?: number;
  adminOnly?: boolean;
  compactInactiveClass: string;
  compactActiveClass: string;
  compactIconInactive: string;
  compactIconActive: string;
  accentColor: {
    iconBg: string;
    activeIconBg: string;
    iconText: string;
    border: string;
    subText: string;
  };
}

interface DesktopRightNavProps {
  activeTab: string;
  onTabChange: (tab: string) => void;
  onOpenSupport: () => void;
  supportUnreadCount: number;
  isAdminUser: boolean;
}

export default function DesktopRightNav({
  activeTab,
  onTabChange,
  onOpenSupport,
  supportUnreadCount,
  isAdminUser,
}: DesktopRightNavProps) {
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  const rightNavItems: RightNavItem[] = [
    {
      id: "parceiros",
      shortLabel: "Parceiro",
      fullLabel: "Programa de Parceiros",
      subtitle: "Indicações & comissões",
      icon: Gift,
      compactInactiveClass:
        "bg-amber-50/95 text-amber-800 border border-amber-300/90 shadow-2xs hover:bg-amber-100 hover:border-amber-400",
      compactActiveClass: "bg-amber-500 text-white border-2 border-[#F97316] shadow-md",
      compactIconInactive: "text-amber-600 stroke-[2.2]",
      compactIconActive: "text-white stroke-[2.5]",
      accentColor: {
        iconBg: "bg-amber-100 text-amber-600",
        activeIconBg: "bg-amber-500 text-white",
        iconText: "text-amber-600",
        border: "border-amber-300",
        subText: "text-amber-600",
      },
    },
    {
      id: "documentos",
      shortLabel: "Documentos",
      fullLabel: "Documentos",
      subtitle: "Recibos, relatórios & guias",
      icon: FileText,
      compactInactiveClass:
        "bg-indigo-50/95 text-indigo-700 border border-indigo-300/90 shadow-2xs hover:bg-indigo-100 hover:border-indigo-400",
      compactActiveClass: "bg-indigo-600 text-white border-2 border-[#F97316] shadow-md",
      compactIconInactive: "text-indigo-600 stroke-[2.2]",
      compactIconActive: "text-white stroke-[2.5]",
      accentColor: {
        iconBg: "bg-indigo-100 text-indigo-600",
        activeIconBg: "bg-indigo-600 text-white",
        iconText: "text-indigo-600",
        border: "border-indigo-300",
        subText: "text-indigo-600",
      },
    },
    {
      id: "suporte",
      shortLabel: "Suporte",
      fullLabel: "Suporte Técnico",
      subtitle: "Atendimento & ajuda em tempo real",
      icon: MessageSquare,
      isAction: true,
      badge: supportUnreadCount,
      compactInactiveClass:
        "bg-emerald-50/95 text-emerald-800 border border-emerald-300/90 shadow-2xs hover:bg-emerald-100 hover:border-emerald-400",
      compactActiveClass: "bg-emerald-600 text-white border-2 border-emerald-400 shadow-md",
      compactIconInactive: "text-emerald-600 stroke-[2.4]",
      compactIconActive: "text-white stroke-[2.5]",
      accentColor: {
        iconBg: "bg-emerald-100 text-emerald-600",
        activeIconBg: "bg-emerald-600 text-white",
        iconText: "text-emerald-600",
        border: "border-emerald-400",
        subText: "text-emerald-600",
      },
    },
    {
      id: "configuracoes",
      shortLabel: "Definições",
      fullLabel: "Definições",
      subtitle: "Preferências da banca & perfil",
      icon: Settings,
      compactInactiveClass:
        "bg-orange-50/90 text-[#F97316] border border-orange-200/90 shadow-2xs hover:bg-orange-100 hover:border-[#F97316]",
      compactActiveClass: "bg-[#F97316] text-white border-2 border-[#F97316] shadow-md",
      compactIconInactive: "text-[#F97316] stroke-[2.2]",
      compactIconActive: "text-white stroke-[2.5]",
      accentColor: {
        iconBg: "bg-orange-100 text-[#F97316]",
        activeIconBg: "bg-[#F97316] text-white",
        iconText: "text-[#F97316]",
        border: "border-orange-300",
        subText: "text-[#F97316]",
      },
    },
    {
      id: "lilas",
      shortLabel: "Lilas",
      fullLabel: isAdminUser ? "Administração de Lilas" : "Sistema de Lilas",
      subtitle: isAdminUser
        ? "Gestão de contas, atribuição e compras"
        : "Créditos operacionais e transferências",
      icon: Coins,
      compactInactiveClass:
        "bg-purple-50/95 text-purple-700 border border-purple-300/90 shadow-2xs hover:bg-purple-100 hover:border-purple-400",
      compactActiveClass: "bg-purple-700 text-white border-2 border-purple-700 shadow-md",
      compactIconInactive: "text-purple-700 stroke-[2.2]",
      compactIconActive: "text-yellow-300 stroke-[2.5]",
      accentColor: {
        iconBg: "bg-purple-100 text-purple-700",
        activeIconBg: "bg-purple-700 text-white",
        iconText: "text-purple-700",
        border: "border-purple-300",
        subText: "text-purple-600",
      },
    },
    ...(isAdminUser
      ? [
          {
            id: "administracao",
            shortLabel: "Admin",
            fullLabel: "Painel de Administração",
            subtitle: "Gestão global do sistema",
            icon: Shield,
            adminOnly: true,
            compactInactiveClass:
              "bg-purple-50/95 text-purple-700 border border-purple-300/90 shadow-2xs hover:bg-purple-100 hover:border-purple-400",
            compactActiveClass: "bg-purple-600 text-white border-2 border-[#F97316] shadow-md",
            compactIconInactive: "text-purple-700 stroke-[2.2]",
            compactIconActive: "text-white stroke-[2.5]",
            accentColor: {
              iconBg: "bg-purple-100 text-purple-700",
              activeIconBg: "bg-purple-600 text-white",
              iconText: "text-purple-700",
              border: "border-purple-300",
              subText: "text-purple-600",
            },
          },
        ]
      : []),
  ];

  return (
    <aside
      id="desktop-right-navigation"
      className="hidden md:flex flex-col items-center justify-start w-[72px] bg-white border-l-2 border-orange-200/90 h-full sticky top-0 shrink-0 z-40 select-none py-4"
    >
      <nav className="w-full flex flex-col items-center space-y-2.5">
        {rightNavItems.map((item) => {
          const Icon = item.icon;
          const isAction = item.isAction;
          const isSupport = item.id === "suporte";
          const isActive = activeTab === item.id;
          const isHovered = hoveredId === item.id;
          const badgeCount = item.badge || 0;

          const handleClick = () => {
            if (isAction && item.id === "suporte") {
              onOpenSupport();
            } else {
              onTabChange(item.id);
            }
          };

          return (
            <div
              key={item.id}
              className="relative w-full flex justify-center h-[56px]"
              onMouseEnter={() => setHoveredId(item.id)}
              onMouseLeave={() => setHoveredId(null)}
            >
              {/* ACTIVE RIGHT EDGE INDICATOR BAR */}
              {isActive && !isAction && (
                <span className="absolute right-0 top-1/2 -translate-y-1/2 w-1.5 h-8 rounded-l-full bg-[#F97316] shadow-xs" />
              )}

              {/* COMPACT BASE BUTTON (always visible & clearly interactive) */}
              <button
                type="button"
                id={`desktop-right-btn-${item.id}`}
                onClick={handleClick}
                className={`w-[58px] h-[54px] rounded-2xl flex flex-col items-center justify-center relative transition-all duration-150 cursor-pointer active:scale-95 ${
                  isActive ? item.compactActiveClass : item.compactInactiveClass
                }`}
              >
                <div className="relative">
                  <Icon
                    className={`w-5 h-5 ${
                      isActive ? item.compactIconActive : item.compactIconInactive
                    }`}
                  />
                  {badgeCount > 0 && (
                    <span className="absolute -top-1.5 -right-2.5 bg-red-600 text-white text-[8px] font-black w-4 h-4 rounded-full flex items-center justify-center border border-white animate-pulse">
                      {badgeCount > 9 ? "9+" : badgeCount}
                    </span>
                  )}
                </div>
                <span
                  className={`text-[10px] tracking-tight leading-none mt-1 truncate max-w-[52px] ${
                    isActive ? "font-black" : "font-bold"
                  }`}
                >
                  {item.shortLabel}
                </span>
              </button>

              {/* EXPANDED TAB OVERLAY ON HOVER */}
              <AnimatePresence>
                {isHovered && (
                  <motion.button
                    type="button"
                    id={`desktop-right-expanded-${item.id}`}
                    onClick={handleClick}
                    initial={{ opacity: 0, scale: 0.96, x: 4 }}
                    animate={{ opacity: 1, scale: 1, x: 0 }}
                    exit={{ opacity: 0, scale: 0.96, x: 4 }}
                    transition={{ duration: 0.08, ease: "easeOut" }}
                    className={`absolute right-[7px] top-0 h-[54px] z-50 rounded-2xl flex items-center space-x-3 px-3 shadow-2xl cursor-pointer text-left overflow-hidden select-none whitespace-nowrap min-w-[205px] ${
                      isSupport
                        ? "bg-white text-neutral-900 border-2 border-emerald-400 shadow-xl"
                        : isActive
                          ? "bg-white text-neutral-900 border-2 border-[#F97316] shadow-xl"
                          : `bg-white text-neutral-900 border-2 ${item.accentColor.border} shadow-xl`
                    }`}
                  >
                    <div
                      className={`p-1.5 rounded-xl shrink-0 relative flex items-center justify-center ${
                        isSupport
                          ? "bg-emerald-500 text-white shadow-xs"
                          : isActive
                            ? item.accentColor.activeIconBg
                            : item.accentColor.iconBg
                      }`}
                    >
                      <Icon className="w-5 h-5 stroke-[2.5]" />
                      {badgeCount > 0 && (
                        <span className="absolute -top-1 -right-1 bg-red-600 text-white text-[8px] font-black w-3.5 h-3.5 rounded-full flex items-center justify-center border border-white">
                          {badgeCount > 9 ? "9+" : badgeCount}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-col min-w-0 pr-2">
                      <span
                        className={`text-xs tracking-tight font-black leading-none ${
                          isSupport
                            ? "text-emerald-950"
                            : isActive
                              ? "text-[#F97316]"
                              : "text-neutral-900"
                        }`}
                      >
                        {item.fullLabel}
                      </span>
                      <span
                        className={`text-[10px] font-semibold leading-none mt-1 ${
                          isSupport
                            ? badgeCount > 0
                              ? "text-red-600 font-bold"
                              : "text-emerald-600"
                            : item.accentColor.subText
                        }`}
                      >
                        {isSupport && badgeCount > 0
                          ? `${badgeCount} nova(s) mensagem(ns)`
                          : item.subtitle}
                      </span>
                    </div>
                  </motion.button>
                )}
              </AnimatePresence>
            </div>
          );
        })}
      </nav>
    </aside>
  );
}
