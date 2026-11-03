import { useState, useEffect } from "react";
import { Clock } from "lucide-react";

export function formatCountdownTime(expiresAt: string | number | Date | null | undefined): string {
  if (!expiresAt) return "00h 00m 00s";
  const expMs = new Date(expiresAt).getTime();
  if (isNaN(expMs)) return "00h 00m 00s";
  const diffMs = expMs - Date.now();
  if (diffMs <= 0) return "00h 00m 00s";

  const totalSec = Math.floor(diffMs / 1000);
  const hours = Math.floor(totalSec / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = totalSec % 60;

  const hStr = String(hours).padStart(2, "0");
  const mStr = String(minutes).padStart(2, "0");
  const sStr = String(seconds).padStart(2, "0");

  return `${hStr}h ${mStr}m ${sStr}s`;
}

interface PendingReviewBannerProps {
  user: any;
  onViewPlans?: () => void;
  compact?: boolean;
}

export function PendingReviewBanner({ user, onViewPlans, compact }: PendingReviewBannerProps) {
  const [timeLeft, setTimeLeft] = useState(() =>
    formatCountdownTime(user?.temporaryAccessExpiresAt),
  );

  useEffect(() => {
    const timer = setInterval(() => {
      setTimeLeft(formatCountdownTime(user?.temporaryAccessExpiresAt));
    }, 1000);
    return () => clearInterval(timer);
  }, [user?.temporaryAccessExpiresAt]);

  if (compact) {
    return (
      <div className="bg-amber-500 text-white px-3.5 py-2 rounded-xl flex items-center justify-between text-xs font-bold shadow-xs gap-2">
        <div className="flex items-center space-x-2 truncate">
          <Clock className="w-4 h-4 shrink-0 text-amber-100 animate-pulse" />
          <span className="truncate">
            Aguardando aprovação do administrador • Acesso de 24h ({timeLeft})
          </span>
        </div>
        {onViewPlans && (
          <button
            type="button"
            onClick={onViewPlans}
            className="bg-white text-amber-900 px-2.5 py-1 rounded-lg hover:bg-amber-100 transition-all font-black uppercase text-[10px] shrink-0 cursor-pointer shadow-xs active:scale-95"
          >
            Ver Status
          </button>
        )}
      </div>
    );
  }

  return (
    <div
      id="pending-review-top-banner"
      className="bg-gradient-to-r from-amber-500 via-orange-500 to-amber-600 text-white px-4 py-3 sm:px-6 flex flex-col md:flex-row items-start md:items-center justify-between gap-3 shrink-0 z-20 shadow-md border-b-2 border-orange-600 animate-fade-in"
    >
      <div className="flex items-center space-x-3 min-w-0">
        <div className="p-2 bg-white/20 backdrop-blur-xs rounded-xl shrink-0 shadow-xs">
          <Clock className="w-5 h-5 text-white animate-pulse stroke-[2.5]" />
        </div>
        <div className="space-y-0.5 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-black text-sm uppercase tracking-wide">
              Aguardando aprovação do administrador
            </span>
            <span className="bg-white/20 text-white text-[10px] font-black uppercase px-2 py-0.5 rounded-full backdrop-blur-xs">
              Acesso Temporário de 24h
            </span>
          </div>
          <p className="text-xs text-orange-100 font-medium leading-tight">
            Comprovativo em análise manual. O seu acesso comercial completo está ativo durante o período de revisão.
          </p>
        </div>
      </div>

      <div className="flex items-center space-x-3 shrink-0 self-end md:self-center">
        <div className="bg-neutral-900/80 backdrop-blur-md px-3.5 py-1.5 rounded-xl border border-white/20 text-center">
          <span className="text-[9px] text-amber-300 uppercase font-black tracking-widest block leading-none mb-0.5">
            Tempo Restante
          </span>
          <span className="font-mono text-xs font-black tracking-wider text-white">
            {timeLeft}
          </span>
        </div>
        {onViewPlans && (
          <button
            type="button"
            onClick={onViewPlans}
            className="bg-white hover:bg-neutral-100 text-orange-800 px-3.5 py-2 rounded-xl text-xs font-black uppercase tracking-wider transition-all shadow-md active:scale-95 cursor-pointer"
          >
            Ver Status
          </button>
        )}
      </div>
    </div>
  );
}

export default PendingReviewBanner;
