import { ShieldAlert, MessageSquareCode, LogOut } from "lucide-react";
import Logo from "./Logo";
import { safeFormatDateTime, safeFormatDate } from "../lib/dateUtils";

interface BlockedScreenProps {
  user: {
    fullName: string;
    shopName: string;
    phone: string;
    blockedReason?: string;
    blockedAt?: string;
  };
  onLogout: () => void;
}

export default function BlockedScreen({ user, onLogout }: BlockedScreenProps) {
  const adminNumber = "258840773823"; // Mozambique admin number
  const formattedDate = user.blockedAt
    ? safeFormatDateTime(user.blockedAt, "pt-MZ", {
        day: "numeric",
        month: "long",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      }) || safeFormatDate(new Date(), "pt-MZ", { day: "numeric", month: "long", year: "numeric" })
    : safeFormatDate(new Date(), "pt-MZ", { day: "numeric", month: "long", year: "numeric" });

  const messageText = `Olá, sou o proprietário da banca "${user.shopName}" (Telefone: ${user.phone}). Minha conta foi bloqueada com o motivo: "${user.blockedReason || "Não especificado"}". Gostaria de solicitar a revisão do bloqueio da minha conta.`;
  const whatsappUrl = `https://wa.me/${adminNumber}?text=${encodeURIComponent(messageText)}`;

  return (
    <div
      className="min-h-screen bg-[#F3EDE2] flex flex-col items-center justify-center p-4 md:p-6"
      id="blocked-screen-root"
    >
      <div className="max-w-md w-full bg-white rounded-3xl border border-red-100 p-8 shadow-[0_10px_30px_rgba(239,68,68,0.04)] text-center space-y-6 flex flex-col items-center">
        {/* Logo and Icon */}
        <div className="flex flex-col items-center space-y-2">
          <Logo size={50} className="opacity-40" />
          <div className="w-16 h-16 rounded-full bg-red-50 flex items-center justify-center border border-red-100 animate-pulse mt-2">
            <ShieldAlert className="w-8 h-8 text-[#DC2626]" />
          </div>
        </div>

        {/* Header */}
        <div className="space-y-1">
          <h2 className="text-xl font-black text-neutral-800 tracking-tight">Acesso Suspenso</h2>
          <p className="text-xs text-neutral-400 font-bold uppercase tracking-wider">
            {user.shopName}
          </p>
        </div>

        {/* Info card */}
        <div className="w-full bg-neutral-50 rounded-2xl border border-neutral-100 p-5 text-left space-y-4">
          <div>
            <span className="text-[9px] font-black text-neutral-400 uppercase tracking-widest block mb-1">
              Motivo do Bloqueio
            </span>
            <p className="text-xs font-semibold text-neutral-700 leading-relaxed bg-red-50/40 border border-red-50/50 rounded-xl p-3">
              {user.blockedReason ||
                "Esta conta foi suspensa por violação dos Termos de Uso ou por determinação da administração."}
            </p>
          </div>

          <div className="flex justify-between items-center pt-2 border-t border-neutral-100 text-xs">
            <span className="text-neutral-400 font-bold uppercase tracking-wider text-[9px]">
              Data de Bloqueio
            </span>
            <span className="font-mono text-neutral-500 font-bold">{formattedDate}</span>
          </div>
        </div>

        {/* Warning text */}
        <p className="text-[11px] text-neutral-400 leading-relaxed px-2">
          Se acredita que isto é um erro, por favor entre em contacto com o suporte oficial para
          solicitar a reposição do seu acesso.
        </p>

        {/* Actions */}
        <div className="w-full space-y-3 pt-2">
          <a
            href={whatsappUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="w-full py-3.5 px-4 bg-[#16A34A] hover:bg-[#15803D] active:scale-98 text-white rounded-xl text-xs font-black tracking-wider uppercase transition-all shadow-md shadow-green-600/10 flex items-center justify-center space-x-2 cursor-pointer"
          >
            <MessageSquareCode className="w-4 h-4" />
            <span>Falar com o Suporte</span>
          </a>

          <button
            onClick={onLogout}
            className="w-full py-3 px-4 bg-neutral-100 hover:bg-neutral-200 active:scale-98 text-neutral-500 rounded-xl text-xs font-bold transition-all flex items-center justify-center space-x-2 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sair da Conta</span>
          </button>
        </div>
      </div>
    </div>
  );
}
