import { Gift, Bell, Search, PlusCircle } from "lucide-react";
import { User } from "../types";
import { useActiveBanca } from "../hooks/useActiveBanca";

interface MobileBottomShortcutsProps {
  activeTab: string;
  onTabChange: (tab: string) => void;
  onNewSaleClick: () => void;
  onOpenNotifications: () => void;
  notificationBadgeCount: number;
  onOpenSearch: () => void;
  user?: User | null;
}

export default function MobileBottomShortcuts({
  activeTab,
  onTabChange,
  onNewSaleClick,
  onOpenNotifications,
  notificationBadgeCount,
  onOpenSearch,
  user,
}: MobileBottomShortcutsProps) {
  const { activeBanca } = useActiveBanca(user || null);

  const activeBancaName = activeBanca?.name || user?.shopName || "Minha Banca";
  const profilePhoto = user?.avatarPhoto || activeBanca?.logoUrl;
  const isProfileActive = activeTab === "perfil" || activeTab === "configuracoes";
  const isPartnersActive = activeTab === "parceiros";

  return (
    <nav
      id="mobile-bottom-fixed-bar"
      className="fixed bottom-0 left-0 right-0 bg-white/95 backdrop-blur-md border-t-2 border-orange-200/90 px-1.5 py-1.5 flex items-center justify-between gap-1 z-30 shadow-[0_-2px_12px_rgba(0,0,0,0.06)] pb-[calc(0.5rem+env(safe-area-inset-bottom,0px))] select-none"
    >
      {/* ITEM 1: PERFIL (FOTO REAL DO PERFIL + NOME DA BANCA ATIVA) */}
      <button
        type="button"
        id="mobile-bottom-perfil"
        onClick={() => onTabChange("perfil")}
        className={`flex-1 flex flex-col items-center justify-center py-1 px-0.5 rounded-xl transition-all cursor-pointer active:scale-95 min-w-0 ${
          isProfileActive
            ? "bg-[#F97316] text-white border-2 border-[#F97316] shadow-xs font-black"
            : "bg-orange-50/90 text-neutral-800 border border-orange-200/90 hover:bg-orange-100 font-bold"
        }`}
        title={`Perfil • Banca: ${activeBancaName}`}
      >
        <div className="relative mb-0.5 shrink-0 flex items-center justify-center">
          {profilePhoto ? (
            <img
              src={profilePhoto}
              alt={activeBancaName}
              referrerPolicy="no-referrer"
              className={`w-5 h-5 rounded-full object-cover border shrink-0 ${
                isProfileActive ? "border-white ring-1 ring-white/40" : "border-[#F97316]"
              }`}
            />
          ) : (
            <div
              className={`w-5 h-5 rounded-full flex items-center justify-center text-[9px] font-black uppercase text-white bg-gradient-to-tr from-amber-600 to-[#F97316] shrink-0 border ${
                isProfileActive ? "border-white" : "border-amber-500"
              }`}
            >
              {user?.fullName ? user.fullName.charAt(0) : activeBancaName.charAt(0)}
            </div>
          )}
        </div>

        <span
          className={`text-[9px] min-[360px]:text-[9.5px] tracking-tight leading-tight truncate max-w-[62px] min-[360px]:max-w-[72px] text-center ${
            isProfileActive ? "font-black text-white" : "font-bold text-neutral-800"
          }`}
        >
          {activeBancaName}
        </span>
      </button>

      {/* ITEM 2: PARCEIROS */}
      <button
        type="button"
        id="mobile-bottom-parceiros"
        onClick={() => onTabChange("parceiros")}
        className={`flex-1 flex flex-col items-center justify-center py-1 px-1 rounded-xl transition-all cursor-pointer active:scale-95 ${
          isPartnersActive
            ? "bg-amber-500 text-white border-2 border-[#F97316] shadow-xs font-black"
            : "bg-amber-50/95 text-amber-800 border border-amber-300/90 hover:bg-amber-100 font-bold"
        }`}
      >
        <div className="relative">
          <Gift
            className={`w-4.5 h-4.5 mb-0.5 ${isPartnersActive ? "text-white stroke-[2.5]" : "text-amber-700 stroke-[2.2]"}`}
          />
          <span className="absolute -top-1 -right-1 w-2 h-2 rounded-full bg-[#F97316] animate-pulse" />
        </div>
        <span className="text-[9.5px] tracking-tight leading-none">Parceiros</span>
      </button>

      {/* ITEM 3: NOTIFICAÇÕES */}
      <button
        type="button"
        id="mobile-bottom-notificacoes"
        onClick={onOpenNotifications}
        className="flex-1 flex flex-col items-center justify-center py-1 px-1 rounded-xl bg-rose-50/95 hover:bg-rose-100 text-rose-700 border border-rose-300/90 font-bold transition-all cursor-pointer active:scale-95"
      >
        <div className="relative">
          <Bell className="w-4.5 h-4.5 mb-0.5 text-rose-600 stroke-[2.2]" />
          {notificationBadgeCount > 0 && (
            <span className="absolute -top-1 -right-1.5 bg-red-600 text-white text-[8px] font-black min-w-[14px] h-3.5 px-0.5 rounded-full flex items-center justify-center animate-pulse border border-white">
              {notificationBadgeCount > 99 ? "99+" : notificationBadgeCount}
            </span>
          )}
        </div>
        <span className="text-[9.5px] tracking-tight leading-none">Alertas</span>
      </button>

      {/* ITEM 4: PESQUISA */}
      <button
        type="button"
        id="mobile-bottom-pesquisa"
        onClick={onOpenSearch}
        className="flex-1 flex flex-col items-center justify-center py-1 px-1 rounded-xl bg-blue-50/95 hover:bg-blue-100 text-blue-700 border border-blue-300/90 font-bold transition-all cursor-pointer active:scale-95"
      >
        <Search className="w-4.5 h-4.5 mb-0.5 text-blue-600 stroke-[2.2]" />
        <span className="text-[9.5px] tracking-tight leading-none">Pesquisa</span>
      </button>

      {/* ITEM 5: NOVA VENDA */}
      <button
        type="button"
        id="mobile-bottom-nova-venda"
        onClick={onNewSaleClick}
        className="flex-[1.2] max-w-[96px] flex flex-col items-center justify-center py-1.5 px-2 bg-gradient-to-r from-[#F97316] to-[#EA580C] hover:from-[#EA580C] hover:to-[#C2410C] text-white rounded-xl shadow-md border border-orange-400/50 cursor-pointer active:scale-95 transition-all select-none shrink-0"
        title="Registar Nova Venda"
      >
        <PlusCircle className="w-4.5 h-4.5 mb-0.5 stroke-[2.5] text-white" />
        <span className="text-[9.5px] font-black tracking-tight leading-none whitespace-nowrap text-white">
          Nova Venda
        </span>
      </button>
    </nav>
  );
}
