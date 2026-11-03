import React, { useState } from "react";
import { LayoutDashboard, Package, Plus, Receipt, History } from "lucide-react";
import { motion, AnimatePresence } from "motion/react";

export interface LeftNavItem {
  id: string;
  shortLabel: string;
  fullLabel: string;
  subtitle: string;
  icon: React.ElementType;
  isAction?: boolean;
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

interface DesktopLeftNavProps {
  activeTab: string;
  onTabChange: (tab: string) => void;
  onNewSaleClick: () => void;
}

export default function DesktopLeftNav({
  activeTab,
  onTabChange,
  onNewSaleClick,
}: DesktopLeftNavProps) {
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  const leftNavItems: LeftNavItem[] = [
    {
      id: "nova_venda",
      shortLabel: "Venda",
      fullLabel: "Nova Venda",
      subtitle: "Lançar venda rápida",
      icon: Plus,
      isAction: true,
      compactInactiveClass:
        "bg-gradient-to-br from-[#F97316] to-[#EA580C] text-white shadow-md border border-orange-400/50 hover:brightness-105",
      compactActiveClass:
        "bg-gradient-to-br from-[#F97316] to-[#EA580C] text-white shadow-md border border-orange-400/50",
      compactIconInactive: "text-white stroke-[3]",
      compactIconActive: "text-white stroke-[3]",
      accentColor: {
        iconBg: "bg-white/25 text-white",
        activeIconBg: "bg-white/25 text-white",
        iconText: "text-white",
        border: "border-orange-400/60",
        subText: "text-orange-100",
      },
    },
    {
      id: "painel",
      shortLabel: "Painel",
      fullLabel: "Painel Principal",
      subtitle: "Resumo geral & métricas",
      icon: LayoutDashboard,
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
      id: "estoque",
      shortLabel: "Estoque",
      fullLabel: "Estoque",
      subtitle: "Gestão de produtos",
      icon: Package,
      compactInactiveClass:
        "bg-amber-50/95 text-amber-800 border border-amber-300/90 shadow-2xs hover:bg-amber-100 hover:border-amber-400",
      compactActiveClass: "bg-amber-500 text-white border-2 border-[#F97316] shadow-md",
      compactIconInactive: "text-amber-700 stroke-[2.2]",
      compactIconActive: "text-white stroke-[2.5]",
      accentColor: {
        iconBg: "bg-amber-100 text-amber-700",
        activeIconBg: "bg-amber-500 text-white",
        iconText: "text-amber-700",
        border: "border-amber-300",
        subText: "text-amber-700",
      },
    },
    {
      id: "dividas",
      shortLabel: "Dívida",
      fullLabel: "Dívidas dos Clientes",
      subtitle: "Controle de fiados & crédito",
      icon: Receipt,
      compactInactiveClass:
        "bg-rose-50/95 text-rose-700 border border-rose-300/90 shadow-2xs hover:bg-rose-100 hover:border-rose-400",
      compactActiveClass: "bg-rose-600 text-white border-2 border-[#F97316] shadow-md",
      compactIconInactive: "text-rose-600 stroke-[2.2]",
      compactIconActive: "text-white stroke-[2.5]",
      accentColor: {
        iconBg: "bg-rose-100 text-rose-600",
        activeIconBg: "bg-rose-600 text-white",
        iconText: "text-rose-600",
        border: "border-rose-300",
        subText: "text-rose-600",
      },
    },
    {
      id: "historico",
      shortLabel: "Histórico",
      fullLabel: "Histórico",
      subtitle: "Extrato de movimentações",
      icon: History,
      compactInactiveClass:
        "bg-blue-50/95 text-blue-700 border border-blue-300/90 shadow-2xs hover:bg-blue-100 hover:border-blue-400",
      compactActiveClass: "bg-blue-600 text-white border-2 border-[#F97316] shadow-md",
      compactIconInactive: "text-blue-600 stroke-[2.2]",
      compactIconActive: "text-white stroke-[2.5]",
      accentColor: {
        iconBg: "bg-blue-100 text-blue-600",
        activeIconBg: "bg-blue-600 text-white",
        iconText: "text-blue-600",
        border: "border-blue-300",
        subText: "text-blue-600",
      },
    },
  ];

  return (
    <aside
      id="desktop-left-navigation"
      className="hidden md:flex flex-col items-center justify-start w-[72px] bg-white border-r-2 border-orange-200/90 h-full sticky top-0 shrink-0 z-40 select-none py-4"
    >
      <nav className="w-full flex flex-col items-center space-y-2.5">
        {leftNavItems.map((item) => {
          const Icon = item.icon;
          const isAction = item.isAction;
          const isActive = activeTab === item.id;
          const isHovered = hoveredId === item.id;

          const handleClick = () => {
            if (isAction) {
              onNewSaleClick();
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
              {/* ACTIVE LEFT EDGE INDICATOR BAR */}
              {isActive && !isAction && (
                <span className="absolute left-0 top-1/2 -translate-y-1/2 w-1.5 h-8 rounded-r-full bg-[#F97316] shadow-xs" />
              )}

              {/* COMPACT BASE BUTTON (always visible & clearly interactive) */}
              <button
                type="button"
                id={`desktop-left-btn-${item.id}`}
                onClick={handleClick}
                className={`w-[58px] h-[54px] rounded-2xl flex flex-col items-center justify-center transition-all duration-150 cursor-pointer active:scale-95 ${
                  isAction
                    ? item.compactInactiveClass
                    : isActive
                      ? item.compactActiveClass
                      : item.compactInactiveClass
                }`}
              >
                <Icon
                  className={`w-5 h-5 ${isAction ? item.compactIconActive : isActive ? item.compactIconActive : item.compactIconInactive}`}
                />
                <span
                  className={`text-[10px] tracking-tight leading-none mt-1 truncate max-w-[52px] ${
                    isAction || isActive ? "font-black" : "font-bold"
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
                    id={`desktop-left-expanded-${item.id}`}
                    onClick={handleClick}
                    initial={{ opacity: 0, scale: 0.96, x: -4 }}
                    animate={{ opacity: 1, scale: 1, x: 0 }}
                    exit={{ opacity: 0, scale: 0.96, x: -4 }}
                    transition={{ duration: 0.08, ease: "easeOut" }}
                    className={`absolute left-[7px] top-0 h-[54px] z-50 rounded-2xl flex items-center space-x-3 px-3 shadow-2xl cursor-pointer text-left overflow-hidden select-none whitespace-nowrap min-w-[195px] ${
                      isAction
                        ? "bg-gradient-to-r from-[#F97316] via-[#EA580C] to-[#C2410C] text-white border border-orange-400/60"
                        : isActive
                          ? "bg-white text-neutral-900 border-2 border-[#F97316] shadow-xl"
                          : `bg-white text-neutral-900 border-2 ${item.accentColor.border} shadow-xl`
                    }`}
                  >
                    <div
                      className={`p-1.5 rounded-xl shrink-0 flex items-center justify-center ${
                        isAction
                          ? item.accentColor.iconBg
                          : isActive
                            ? item.accentColor.activeIconBg
                            : item.accentColor.iconBg
                      }`}
                    >
                      <Icon className={`w-5 h-5 ${isAction ? "stroke-[3]" : "stroke-[2.5]"}`} />
                    </div>
                    <div className="flex flex-col min-w-0 pr-2">
                      <span
                        className={`text-xs tracking-tight font-black leading-none ${
                          isAction ? "text-white" : isActive ? "text-[#F97316]" : "text-neutral-900"
                        }`}
                      >
                        {item.fullLabel}
                      </span>
                      <span
                        className={`text-[10px] font-semibold leading-none mt-1 ${
                          isAction ? item.accentColor.subText : item.accentColor.subText
                        }`}
                      >
                        {item.subtitle}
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
