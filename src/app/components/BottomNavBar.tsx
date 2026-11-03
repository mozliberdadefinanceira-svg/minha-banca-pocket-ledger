import { LayoutDashboard, Package, Plus, Receipt, History } from "lucide-react";

interface BottomNavBarProps {
  activeTab: string;
  setActiveTab: (tab: string) => void;
  onNewSaleClick: () => void;
}

export default function BottomNavBar({
  activeTab,
  setActiveTab,
  onNewSaleClick,
}: BottomNavBarProps) {
  const tabs = [
    { id: "painel", label: "Painel", icon: LayoutDashboard },
    { id: "estoque", label: "Estoque", icon: Package },
    { id: "nova_venda", label: "Venda", icon: Plus, isSpecial: true },
    { id: "dividas", label: "Dívidas", icon: Receipt },
    { id: "historico", label: "Histórico", icon: History },
  ];

  return (
    <nav
      id="bottom-navigation-bar"
      className="fixed bottom-0 left-0 right-0 bg-white border-t border-neutral-100 px-2 py-1.5 flex justify-around items-end z-40 shadow-[0_-4px_16px_rgba(0,0,0,0.03)] pb-safe"
    >
      {tabs.map((tab) => {
        const Icon = tab.icon;
        const isActive = activeTab === tab.id;

        if (tab.isSpecial) {
          return (
            <button
              key={tab.id}
              id="nav-btn-new-sale"
              onClick={onNewSaleClick}
              className="flex flex-col items-center justify-center -translate-y-4 cursor-pointer focus:outline-none group"
            >
              <div className="w-14 h-14 bg-[#F97316] hover:bg-[#F97316]/95 text-white rounded-full flex items-center justify-center shadow-lg shadow-[#F97316]/35 active:scale-95 transition-all duration-150 relative">
                <Plus className="w-8 h-8 stroke-[3]" />
                {/* Ripple Effect Animation Circle */}
                <div className="absolute inset-0 rounded-full border-4 border-[#F97316] animate-ping opacity-10 pointer-events-none"></div>
              </div>
              <span className="text-[10px] font-bold text-[#F97316] mt-1 tracking-tight">
                Nova Venda
              </span>
            </button>
          );
        }

        return (
          <button
            key={tab.id}
            id={`nav-btn-${tab.id}`}
            onClick={() => setActiveTab(tab.id)}
            className="flex-1 py-1 flex flex-col items-center justify-center cursor-pointer relative focus:outline-none"
          >
            {/* Active Background Bubble Indicator */}
            {isActive && (
              <div
                id={`active-indicator-${tab.id}`}
                className="absolute inset-x-2 top-0 bottom-0 bg-[#D9C19E]/20 rounded-xl -z-10 animate-fade-in"
                style={{ animationDuration: "0.15s" }}
              ></div>
            )}

            <div
              className={`p-1 transition-transform duration-150 ${
                isActive
                  ? "text-[#F97316] scale-110 font-bold"
                  : "text-neutral-400 group-hover:text-neutral-600"
              }`}
            >
              <Icon className={`w-5 h-5 ${isActive ? "stroke-[2.5]" : "stroke-[2]"}`} />
            </div>

            <span
              className={`text-[10px] tracking-tight mt-0.5 transition-all ${
                isActive ? "font-bold text-[#F97316]" : "text-neutral-400"
              }`}
            >
              {tab.label}
            </span>
          </button>
        );
      })}
    </nav>
  );
}
