import { Coins, Sparkles } from "lucide-react";
import { triggerProcessing } from "../lib/processing";

interface LilasComingSoonCardProps {
  className?: string;
}

export function LilasComingSoonCard({ className = "" }: LilasComingSoonCardProps) {
  const showMessage = () => {
    triggerProcessing("As funções de Lilás chegarão em breve.", 3000, "success");
  };

  return (
    <button
      type="button"
      onClick={showMessage}
      className={`w-full rounded-2xl border border-purple-200 bg-purple-50/70 p-5 text-left shadow-xs transition-all hover:bg-purple-100/70 active:scale-[0.99] cursor-pointer ${className}`}
      aria-label="Lilás — Em breve"
    >
      <div className="flex items-center gap-3">
        <span className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-purple-600 text-white">
          <Coins className="h-5 w-5" />
          <Sparkles className="absolute -right-1 -top-1 h-4 w-4 text-amber-300" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-black text-purple-950">Lilás</span>
            <span className="rounded-full bg-purple-200 px-2 py-0.5 text-[10px] font-black uppercase tracking-wide text-purple-900">
              Em breve
            </span>
          </span>
          <span className="mt-1 block text-xs font-medium text-purple-800/80">
            As funções de Lilás chegarão em breve.
          </span>
        </span>
      </div>
    </button>
  );
}
