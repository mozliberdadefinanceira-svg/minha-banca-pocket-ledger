import React, { useState, useEffect } from "react";
import { Coins, X, Info, PlusCircle } from "lucide-react";
import { BancaMembership } from "../types";
import { getMemberLilasStats, MemberLilasStats, formatLilas } from "../services/lilasService";
import PortalModal from "./PortalModal";
import { safeFormatDateTime } from "../lib/dateUtils";

interface MemberLilasDetailModalProps {
  member: BancaMembership | null;
  isOpen: boolean;
  onClose: () => void;
  bancaCountry?: "MZ" | "BR";
}

export const MemberLilasDetailModal: React.FC<MemberLilasDetailModalProps> = ({
  member,
  isOpen,
  onClose,
  bancaCountry = "MZ",
}) => {
  const [stats, setStats] = useState<MemberLilasStats | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (isOpen && member?.userUid) {
      setLoading(true);
      getMemberLilasStats(member.userUid, bancaCountry)
        .then((res) => setStats(res))
        .finally(() => setLoading(false));
    }
  }, [isOpen, member?.userUid, bancaCountry]);

  if (!isOpen || !member) return null;

  return (
    <PortalModal>
      <div
        className="fixed inset-0 z-[60] bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
        onClick={onClose}
      >
        <div
          className="bg-white rounded-2xl max-w-lg w-full mx-auto shadow-2xl border border-neutral-100 overflow-hidden flex flex-col max-h-[85vh]"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Header */}
          <div className="p-5 bg-gradient-to-r from-purple-800 to-indigo-900 text-white relative shrink-0">
            <button
              onClick={onClose}
              className="absolute top-4 right-4 p-1.5 text-white/70 hover:text-white hover:bg-white/10 rounded-full transition-all cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="flex items-center space-x-3">
              <div className="w-11 h-11 rounded-xl bg-white/20 backdrop-blur-md flex items-center justify-center text-yellow-300 font-bold shrink-0">
                <Coins className="w-6 h-6" />
              </div>
              <div className="min-w-0 pr-6">
                <div className="flex items-center space-x-2">
                  <h3 className="text-base font-black truncate text-white">{member.userName}</h3>
                  <span
                    className={`text-[9px] font-black uppercase px-2 py-0.5 rounded ${
                      member.role === "manager"
                        ? "bg-purple-300 text-purple-950"
                        : "bg-blue-300 text-blue-950"
                    }`}
                  >
                    {member.role === "manager" ? "Gerente" : "Funcionário"}
                  </span>
                </div>
                <p className="text-xs text-purple-200 truncate mt-0.5">
                  {member.userPhone} • Estado:{" "}
                  <strong className="text-emerald-300">
                    {member.status === "active" ? "Ativo" : member.status}
                  </strong>
                </p>
              </div>
            </div>
          </div>

          {/* Content */}
          <div className="p-5 overflow-y-auto space-y-4">
            {loading && (
              <div className="text-center py-8 text-xs text-neutral-400">
                A consultar informações de Lilas do membro...
              </div>
            )}

            {!loading && stats && (
              <>
                {/* Metrics Grid */}
                <div className="grid grid-cols-2 gap-3">
                  <div className="p-3.5 rounded-xl border border-purple-200 bg-purple-50/40 space-y-1">
                    <span className="text-[10px] font-bold text-neutral-500 uppercase tracking-wider block">
                      Saldo de Lilas
                    </span>
                    <span className="text-xl font-black text-purple-950 font-mono block">
                      {stats.formattedBalance}
                    </span>
                    <span className="text-[10px] text-purple-700 font-semibold block">
                      Valor ref.: {stats.referenceRate.label}
                    </span>
                  </div>

                  <div className="p-3.5 rounded-xl border border-neutral-200 bg-neutral-50 space-y-1">
                    <span className="text-[10px] font-bold text-neutral-500 uppercase tracking-wider block">
                      Total Utilizado
                    </span>
                    <span className="text-xl font-black text-neutral-900 font-mono block">
                      {stats.formattedTotalSpent}
                    </span>
                    <span className="text-[10px] text-neutral-500 block">
                      {stats.movementsCount} movimentação(ões)
                    </span>
                  </div>
                </div>

                {/* Owner Role Notice */}
                <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl flex items-start space-x-2.5 text-xs text-amber-900">
                  <Info className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <div className="space-y-0.5">
                    <p className="font-bold text-amber-950">Regra de Propriedade</p>
                    <p className="text-[11px] text-amber-800 leading-relaxed">
                      O proprietário pode consultar o saldo e histórico do funcionário para controlo
                      operacional, mas <strong>não utiliza as Lilas do funcionário</strong>. O saldo
                      pertence individualmente à conta do membro.
                    </p>
                  </div>
                </div>

                {/* Member Lilas Allocation */}
                <div className="p-3 rounded-xl border border-purple-200 bg-purple-50/20 flex items-center justify-between gap-3">
                  <div className="flex items-center space-x-2 text-xs text-purple-900">
                    <PlusCircle className="w-4 h-4 text-purple-500 shrink-0" />
                    <div>
                      <span className="font-bold block">Atribuição e Gestão de Lilas</span>
                      <span className="text-[10.5px] text-purple-700">
                        Créditos de utilização atribuídos ao membro
                      </span>
                    </div>
                  </div>
                </div>

                {/* Member Movements History */}
                <div className="space-y-2 pt-2 border-t border-neutral-100">
                  <h4 className="text-xs font-black uppercase tracking-wider text-neutral-500">
                    Histórico de Operações do Membro
                  </h4>

                  {stats.recentMovements.length === 0 ? (
                    <div className="text-center py-6 text-xs text-neutral-400 border border-neutral-100 rounded-xl bg-neutral-50/60">
                      Nenhuma operação com Lilas registada para este membro.
                    </div>
                  ) : (
                    <div className="space-y-1.5 max-h-48 overflow-y-auto">
                      {stats.recentMovements.map((mov) => (
                        <div
                          key={mov.id}
                          className="p-2.5 rounded-lg border border-neutral-200 bg-white flex items-center justify-between text-xs"
                        >
                          <div>
                            <p className="font-bold text-neutral-900 truncate">
                              {mov.description || "Operação de Membro"}
                            </p>
                            <span className="text-[10px] text-neutral-400">
                              {safeFormatDateTime(mov.createdAt, "pt-PT")}
                            </span>
                          </div>
                          <span
                            className={`font-mono font-bold ${
                              mov.type === "debit" ? "text-rose-600" : "text-emerald-600"
                            }`}
                          >
                            {mov.type === "debit" ? "-" : "+"}
                            {formatLilas(mov.amount)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}
          </div>

          {/* Footer */}
          <div className="p-4 bg-neutral-50 border-t border-neutral-100 flex items-center justify-between shrink-0">
            <span className="text-[11px] text-neutral-400 font-medium">
              Minha Banca • Gestão de Lilas da Equipa
            </span>
            <button
              onClick={onClose}
              className="px-4 py-2 bg-neutral-800 hover:bg-neutral-900 text-white text-xs font-bold rounded-xl transition-all cursor-pointer"
            >
              Fechar
            </button>
          </div>
        </div>
      </div>
    </PortalModal>
  );
};
