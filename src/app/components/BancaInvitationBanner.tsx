import { useState, useEffect } from "react";
import { Mail, Check, X, Shield, Sparkles, CheckCircle2 } from "lucide-react";
import { motion, AnimatePresence } from "motion/react";
import { User, BancaInvitation, MemberPermissions } from "../types";
import {
  subscribeToPendingInvitationsForPhone,
  acceptInvitation,
  declineInvitation,
} from "../services/teamService";
import { triggerProcessing } from "../lib/processing";
import PortalModal from "./PortalModal";

interface BancaInvitationBannerProps {
  user: User;
}

const PERMISSION_LABELS: Partial<Record<keyof MemberPermissions, string>> = {
  canSell: "Realizar Vendas no Caixa PDV",
  canViewStock: "Consultar Estoque de Produtos",
  canAddProduct: "Cadastrar Novos Produtos",
  canEditProduct: "Editar Informações de Produtos",
  canDeleteProduct: "Excluir Produtos do Estoque",
  canReplenishStock: "Realizar Reposição de Estoque",
  canAdjustStock: "Realizar Ajustes e Quebras de Estoque",
  canViewDebts: "Consultar Módulo de Dívidas e Fiados",
  canManageDebts: "Gerir Dívidas e Receber Pagamentos",
  canViewProfit: "Visualizar Lucros e Relatórios Financeiros",
  canViewPotentialProfit: "Visualizar Lucro Previsto Unitário",
  canDeposit: "Realizar Depósitos no Caixa",
  canWithdraw: "Realizar Levantamentos/Saques do Caixa",
  canViewHistory: "Visualizar Auditoria e Extrato de Caixa",
  canEditSettings: "Alterar Configurações e Dados da Banca",
  canManageMembers: "Gerenciar Membros e Convidar Equipa",
};

export default function BancaInvitationBanner({ user }: BancaInvitationBannerProps) {
  const [invitations, setInvitations] = useState<BancaInvitation[]>([]);
  const [isProcessing, setIsProcessing] = useState(false);
  const [selectedInviteForConfirm, setSelectedInviteForConfirm] = useState<BancaInvitation | null>(
    null,
  );

  useEffect(() => {
    if (!user?.phone) return;

    const unsub = subscribeToPendingInvitationsForPhone(user.phone, (list) => {
      setInvitations(list);
    });

    return () => unsub();
  }, [user?.phone]);

  if (invitations.length === 0) return null;

  const currentInvite = invitations[0];

  const handleOpenConfirm = (invitation: BancaInvitation) => {
    setSelectedInviteForConfirm(invitation);
  };

  const handleConfirmAccept = async () => {
    if (!selectedInviteForConfirm) return;
    setIsProcessing(true);
    try {
      await acceptInvitation(user, selectedInviteForConfirm);
      triggerProcessing(
        `Convite aceito! Bem-vindo à equipa de "${selectedInviteForConfirm.bancaName}".`,
        2500,
        "success",
      );
      setSelectedInviteForConfirm(null);
    } catch (err: any) {
      console.error("Failed to accept invitation:", err);
      alert("Erro ao aceitar convite: " + (err.message || "Tente novamente."));
    } finally {
      setIsProcessing(false);
    }
  };

  const handleDecline = async (invitation: BancaInvitation) => {
    setIsProcessing(true);
    try {
      await declineInvitation(invitation.id);
      triggerProcessing("Convite recusado.", 1500, "info");
      setSelectedInviteForConfirm(null);
    } catch (err: any) {
      console.error("Failed to decline invitation:", err);
      alert("Não foi possível recusar o convite: " + (err.message || "Tente novamente."));
    } finally {
      setIsProcessing(false);
    }
  };

  const activePermissions = selectedInviteForConfirm
    ? (Object.keys(selectedInviteForConfirm.permissions) as Array<keyof MemberPermissions>).filter(
        (key) => selectedInviteForConfirm.permissions[key] === true,
      )
    : [];

  return (
    <>
      <AnimatePresence>
        <motion.div
          initial={{ opacity: 0, y: -20 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -20 }}
          className="w-full bg-gradient-to-r from-orange-500 to-amber-600 text-white p-4 sm:p-5 shadow-lg border-b border-orange-400 relative z-30"
        >
          <div className="max-w-6xl mx-auto flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="flex items-start sm:items-center space-x-3.5">
              <div className="p-3 bg-white/20 backdrop-blur-md rounded-2xl shrink-0">
                <Mail className="w-6 h-6 text-white" />
              </div>
              <div>
                <div className="flex items-center space-x-2">
                  <span className="px-2 py-0.5 bg-white text-orange-700 text-[10px] font-black uppercase tracking-wider rounded-md">
                    Novo Convite de Equipa
                  </span>
                  {invitations.length > 1 && (
                    <span className="text-xs font-semibold text-white/90">
                      (+{invitations.length - 1} outro{invitations.length > 2 ? "s" : ""})
                    </span>
                  )}
                </div>
                <h4 className="text-sm sm:text-base font-black text-white mt-0.5">
                  Você foi convidado para a banca{" "}
                  <span className="underline decoration-white/50">{currentInvite.bancaName}</span>
                </h4>
                <p className="text-xs text-white/90 mt-0.5">
                  Convidado por <strong>{currentInvite.ownerName}</strong> (
                  {currentInvite.ownerPhone}) como{" "}
                  <strong>{currentInvite.role === "manager" ? "Gerente" : "Funcionário"}</strong>.
                </p>
              </div>
            </div>

            <div className="flex items-center space-x-2.5 shrink-0 self-end sm:self-center">
              <button
                onClick={() => handleDecline(currentInvite)}
                disabled={isProcessing}
                className="px-4 py-2 bg-black/20 hover:bg-black/30 text-white text-xs font-bold rounded-xl transition-all border border-white/20 cursor-pointer"
              >
                Recusar
              </button>
              <button
                onClick={() => handleOpenConfirm(currentInvite)}
                disabled={isProcessing}
                className="px-5 py-2 bg-white hover:bg-neutral-100 text-orange-700 text-xs font-black rounded-xl transition-all shadow-md flex items-center space-x-1.5 cursor-pointer active:scale-95 disabled:opacity-50"
              >
                <Check className="w-4 h-4 text-orange-600" />
                <span>Revisar e Aceitar</span>
              </button>
            </div>
          </div>
        </motion.div>
      </AnimatePresence>

      {/* Confirmation Modal with Permissions Breakdown */}
      <AnimatePresence>
        {selectedInviteForConfirm && (
          <PortalModal>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-neutral-900/60 backdrop-blur-xs flex items-center justify-center p-4 z-55 overflow-y-auto"
            >
              <motion.div
                initial={{ opacity: 0, scale: 0.95, y: 10 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.95, y: 10 }}
                transition={{ type: "spring", damping: 20 }}
                className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-neutral-200 space-y-5 my-auto"
              >
                {/* Header */}
                <div className="flex items-center justify-between border-b border-neutral-100 pb-3">
                  <div className="flex items-center space-x-2.5">
                    <div className="p-2 bg-orange-50 text-orange-600 rounded-xl">
                      <Shield className="w-5 h-5" />
                    </div>
                    <div>
                      <h3 className="text-sm font-black text-neutral-900 uppercase tracking-tight">
                        Aceitar Convite de Equipa
                      </h3>
                      <p className="text-[11px] text-neutral-500 font-medium">
                        Confirme a sua participação nesta banca
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedInviteForConfirm(null)}
                    className="p-1.5 text-neutral-400 hover:text-neutral-700 rounded-full hover:bg-neutral-100 transition-colors cursor-pointer"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                {/* Main Notice */}
                <div className="bg-neutral-50 rounded-2xl p-4 border border-neutral-200 text-xs text-neutral-700 space-y-2">
                  <p className="leading-relaxed">
                    Você está prestes a ingressar na banca{" "}
                    <strong>{selectedInviteForConfirm.bancaName}</strong> com o cargo de{" "}
                    <strong>
                      {selectedInviteForConfirm.role === "manager" ? "Gerente" : "Funcionário"}
                    </strong>
                    .
                  </p>
                  <p className="text-neutral-500 text-[11px]">
                    Convidado por: <strong>{selectedInviteForConfirm.ownerName}</strong> (
                    {selectedInviteForConfirm.ownerPhone})
                  </p>
                </div>

                {/* Permissions Breakdown */}
                <div className="space-y-2">
                  <span className="text-[10px] font-black uppercase tracking-wider text-neutral-500 block">
                    Permissões Concedidas pelo Proprietário:
                  </span>
                  <div className="bg-emerald-50/60 border border-emerald-200/70 rounded-2xl p-3 max-h-48 overflow-y-auto space-y-1.5">
                    {activePermissions.length > 0 ? (
                      activePermissions.map((pKey) => (
                        <div
                          key={pKey}
                          className="flex items-start space-x-2 text-emerald-950 text-xs"
                        >
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                          <span className="font-semibold">{PERMISSION_LABELS[pKey] || pKey}</span>
                        </div>
                      ))
                    ) : (
                      <p className="text-xs text-neutral-500 italic">
                        Nenhuma permissão especial concedida. Acesso básico para visualização.
                      </p>
                    )}
                  </div>
                </div>

                {/* Reassurance note */}
                <div className="flex items-start space-x-2 text-[11px] text-neutral-500 bg-blue-50/60 border border-blue-200/60 rounded-xl p-3">
                  <Sparkles className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                  <span>
                    A sua conta pessoal continuará intacta. Ao alternar para esta banca, os dados da
                    banca do proprietário serão carregados com total segurança.
                  </span>
                </div>

                {/* Actions */}
                <div className="pt-2 flex items-center space-x-2.5">
                  <button
                    type="button"
                    onClick={() => setSelectedInviteForConfirm(null)}
                    disabled={isProcessing}
                    className="flex-1 py-3 bg-neutral-100 hover:bg-neutral-200 text-neutral-700 text-xs font-black rounded-xl transition-all cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    onClick={handleConfirmAccept}
                    disabled={isProcessing}
                    className="flex-1 py-3 bg-[#F97316] hover:bg-[#EA580C] text-white text-xs font-black rounded-xl transition-all shadow-md shadow-orange-200 cursor-pointer active:scale-98 disabled:opacity-50 flex items-center justify-center space-x-1.5"
                  >
                    <Check className="w-4 h-4" />
                    <span>{isProcessing ? "Entrando..." : "Confirmar e Entrar"}</span>
                  </button>
                </div>
              </motion.div>
            </motion.div>
          </PortalModal>
        )}
      </AnimatePresence>
    </>
  );
}
