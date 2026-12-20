import { useState } from "react";
import {
  Store,
  ChevronDown,
  Plus,
  Check,
  Sparkles,
  MapPin,
  FileText,
  X,
  Camera,
  Upload,
  Lock,
} from "lucide-react";
import { motion, AnimatePresence } from "motion/react";
import { User, Banca } from "../types";
import { useActiveBanca } from "../hooks/useActiveBanca";
import { triggerProcessing } from "../lib/processing";
import { resizeImage } from "../lib/imageUtils";
import { getPlanLimits } from "../services/subscriptionUtils";
import PortalModal from "./PortalModal";

interface BancaSwitcherProps {
  user: User | null;
  compact?: boolean;
  onBancaSwitched?: (banca: Banca) => void;
  onViewPlans?: () => void;
}

export default function BancaSwitcher({
  user,
  compact = false,
  onBancaSwitched,
  onViewPlans,
}: BancaSwitcherProps) {
  const {
    activeBanca,
    allBancas,
    isPrincipal,
    isOwner,
    currentMembership,
    switchBanca,
    createBanca,
  } = useActiveBanca(user);

  const [isOpen, setIsOpen] = useState(false);
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [blockedNoticeMsg, setBlockedNoticeMsg] = useState<string | null>(null);

  // New Banca Form
  const [name, setName] = useState("");
  const [logoUrl, setLogoUrl] = useState("");
  const [address, setAddress] = useState("");
  const [taxId, setTaxId] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [isCompressingLogo, setIsCompressingLogo] = useState(false);

  const isMozambique = user?.country !== "BR";
  const limits = getPlanLimits(user);
  const ownedBancas = allBancas.filter((b) => b.type === "principal" || b.type === "additional");

  const handleSelectBanca = (targetId: string) => {
    if (targetId === activeBanca.id) {
      setIsOpen(false);
      return;
    }

    const selectedBanca = allBancas.find((b) => b.id === targetId);
    if (
      selectedBanca &&
      (selectedBanca.type === "principal" || selectedBanca.type === "additional")
    ) {
      const ownedIndex = ownedBancas.findIndex((b) => b.id === targetId);
      if (ownedIndex >= limits.maxBancas) {
        setIsOpen(false);
        setBlockedNoticeMsg(
          `Banca bloqueada. O seu plano actual permite gerir apenas ${limits.maxBancas} banca(s). Actualize o seu plano para voltar a utilizar esta banca.`,
        );
        return;
      }
    }

    switchBanca(targetId);
    setIsOpen(false);
    triggerProcessing("Banca alternada com sucesso.", 1500, "success");
    if (onBancaSwitched && selectedBanca) {
      onBancaSwitched(selectedBanca as unknown as Banca);
    }
  };

  const handleOpenCreateModal = () => {
    setIsOpen(false);

    if (ownedBancas.length >= limits.maxBancas) {
      const msg =
        limits.maxBancas === 1
          ? "O seu plano actual permite apenas 1 banca. Actualize o seu plano para criar e gerir mais bancas."
          : `O seu plano actual permite gerir até ${limits.maxBancas} bancas. Actualize o seu plano para criar e gerir mais bancas.`;
      setBlockedNoticeMsg(msg);
      return;
    }

    setName("");
    setLogoUrl("");
    setAddress("");
    setTaxId("");
    setErrorMsg("");
    setIsCreateModalOpen(true);
  };

  const handleLogoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith("image/")) {
      setErrorMsg("Por favor, selecione um ficheiro de imagem válido.");
      return;
    }

    setIsCompressingLogo(true);
    setErrorMsg("");

    try {
      const reader = new FileReader();
      reader.onerror = () => {
        setIsCompressingLogo(false);
        setErrorMsg("Erro ao ler a imagem selecionada.");
      };
      reader.onload = async (event) => {
        try {
          const base64 = event.target?.result as string;
          if (!base64) {
            setErrorMsg("Erro ao ler conteúdo da imagem.");
            return;
          }
          const compressed = await resizeImage(base64, 250, 250, 0.8);
          setLogoUrl(compressed);
        } catch (err) {
          console.error("Error compressing banca logo:", err);
          setErrorMsg("Erro ao comprimir a imagem da banca.");
        } finally {
          setIsCompressingLogo(false);
        }
      };
      reader.readAsDataURL(file);
    } catch (err) {
      console.error("Error initiating banca logo read:", err);
      setIsCompressingLogo(false);
      setErrorMsg("Erro ao processar a imagem da banca.");
    }
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    if (isCompressingLogo) {
      setErrorMsg("Aguarde a otimização da foto da banca...");
      return;
    }

    if (!name.trim()) {
      setErrorMsg("Por favor, informe o nome da banca.");
      return;
    }

    if (!logoUrl.trim()) {
      setErrorMsg("Por favor, adicione uma foto para a banca.");
      return;
    }

    setIsSubmitting(true);
    setErrorMsg("");

    try {
      const created = await createBanca(name.trim(), {
        address: address.trim() || undefined,
        taxId: taxId.trim() || undefined,
        logoUrl: logoUrl.trim() || undefined,
      });

      setName("");
      setLogoUrl("");
      setAddress("");
      setTaxId("");
      setIsCreateModalOpen(false);
      triggerProcessing(`Banca "${created.name}" criada com sucesso!`, 2500, "success");
      if (onBancaSwitched) {
        onBancaSwitched(created);
      }
    } catch (err: any) {
      console.error("Error creating banca:", err);
      setErrorMsg(
        err.message || "Não foi possível criar a banca. Verifique os dados e tente novamente.",
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const activeBancaLogo =
    activeBanca.logoUrl ||
    currentMembership?.bancaLogoUrl ||
    (isOwner ? user?.avatarPhoto : undefined);

  const roleBadge = isPrincipal
    ? "Principal"
    : isOwner
      ? "Adicional"
      : currentMembership?.role === "manager"
        ? "Gerente"
        : "Funcionário";

  return (
    <div className="relative inline-block text-left">
      {/* Trigger Button */}
      <button
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        className={`group flex items-center justify-between transition-all cursor-pointer select-none ${
          compact
            ? "px-2 py-1 bg-neutral-50/90 hover:bg-neutral-100 border border-neutral-200/80 rounded-xl space-x-1.5 max-w-[210px] min-[360px]:max-w-[240px] min-[400px]:max-w-[280px]"
            : "w-full px-4 py-3 bg-white hover:bg-neutral-50 border border-neutral-200 hover:border-neutral-300 rounded-2xl shadow-xs space-x-3"
        }`}
        style={{ borderColor: activeBanca.identityColor || "#F97316", borderLeftWidth: 5 }}
        title="Alternar entre bancas"
      >
        <div className="flex items-center space-x-2 min-w-0">
          {activeBancaLogo ? (
            <img
              src={activeBancaLogo}
              alt={activeBanca.name}
              className={`${compact ? "w-7 h-7 rounded-xl" : "w-6 h-6 rounded-lg"} object-cover shrink-0 border border-neutral-200 shadow-2xs`}
            />
          ) : (
            <div
              className={`p-1.5 rounded-xl shrink-0 ${
                isPrincipal
                  ? "bg-orange-100 text-orange-600"
                  : isOwner
                    ? "bg-blue-100 text-blue-600"
                    : "bg-emerald-100 text-emerald-600"
              }`}
            >
              <Store className={compact ? "w-4 h-4" : "w-4 h-4"} />
            </div>
          )}
          <div className="text-left truncate">
            {compact ? (
              <div className="flex flex-col min-w-0 notranslate" translate="no">
                <div className="flex items-center space-x-1.5 leading-tight">
                  <span className="text-[11px] font-black text-neutral-900 tracking-tight truncate max-w-[95px] min-[360px]:max-w-[125px] min-[400px]:max-w-[160px]">
                    {activeBanca.name}
                  </span>
                  <span
                    className={`text-[8.5px] font-extrabold px-1.5 py-0.2 rounded-full uppercase tracking-wider shrink-0 ${
                      isPrincipal
                        ? "bg-orange-50 text-orange-700 border border-orange-200"
                        : isOwner
                          ? "bg-blue-50 text-blue-700 border border-blue-200"
                          : "bg-emerald-50 text-emerald-700 border border-emerald-200"
                    }`}
                  >
                    {roleBadge}
                  </span>
                </div>
                {user?.fullName && (
                  <span className="text-[9.5px] text-neutral-400 font-semibold truncate max-w-[130px] min-[360px]:max-w-[160px] leading-tight mt-0.5">
                    {user.fullName}
                  </span>
                )}
              </div>
            ) : (
              <>
                <div className="flex items-center space-x-2">
                  <span className="text-xs font-black text-neutral-900 truncate">
                    {activeBanca.name}
                  </span>
                  <span
                    className={`text-[9px] font-bold px-1.5 py-0.5 rounded uppercase tracking-wider ${
                      isPrincipal
                        ? "bg-orange-50 text-orange-700 border border-orange-200"
                        : isOwner
                          ? "bg-blue-50 text-blue-700 border border-blue-200"
                          : "bg-emerald-50 text-emerald-700 border border-emerald-200"
                    }`}
                  >
                    {roleBadge}
                  </span>
                </div>
                <p className="text-[10px] text-neutral-500 font-medium">
                  Toque para alternar ou criar nova banca
                </p>
              </>
            )}
          </div>
        </div>
        <ChevronDown
          className={`shrink-0 text-neutral-400 group-hover:text-neutral-600 transition-transform duration-200 ${
            isOpen ? "rotate-180" : ""
          } ${compact ? "w-3.5 h-3.5" : "w-4 h-4"}`}
        />
      </button>

      {/* Dropdown Menu */}
      <AnimatePresence>
        {isOpen && (
          <>
            {/* Backdrop */}
            <div className="fixed inset-0 z-40" onClick={() => setIsOpen(false)} />

            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: -4 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: -4 }}
              transition={{ duration: 0.15 }}
              className="absolute left-0 sm:right-0 sm:left-auto mt-2 w-72 sm:w-80 bg-white rounded-2xl shadow-xl border border-neutral-200 z-50 overflow-hidden"
            >
              {/* Header */}
              <div className="px-4 py-3 bg-neutral-50 border-b border-neutral-100 flex items-center justify-between">
                <div>
                  <span className="text-[10px] font-black uppercase tracking-wider text-neutral-400 font-mono">
                    Alternar Banca
                  </span>
                  <h4 className="text-xs font-black text-neutral-800">Suas Bancas e Equipas</h4>
                </div>
                <span className="text-[10px] font-bold text-neutral-400 bg-neutral-200/60 px-2 py-0.5 rounded-full">
                  {allBancas.length} {allBancas.length === 1 ? "banca" : "bancas"}
                </span>
              </div>

              {/* Bancas List */}
              <div className="max-h-64 overflow-y-auto p-2 space-y-1">
                {allBancas.map((b) => {
                  const isSelected = b.id === activeBanca.id;
                  const isP = b.type === "principal";
                  const isOwn = b.type === "principal" || b.type === "additional";
                  const ownedIndex = isOwn ? ownedBancas.findIndex((ob) => ob.id === b.id) : -1;
                  const isBlocked = isOwn && ownedIndex >= limits.maxBancas;

                  return (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => handleSelectBanca(b.id)}
                      className={`w-full flex items-center justify-between p-2.5 rounded-xl text-left transition-all cursor-pointer ${
                        isSelected
                          ? "bg-orange-50 border border-orange-200 text-orange-950 font-bold"
                          : isBlocked
                            ? "bg-red-50/50 border border-red-100 hover:bg-red-50 text-neutral-600"
                            : "hover:bg-neutral-50 text-neutral-700"
                      }`}
                    >
                      <div className="flex items-center space-x-2.5 min-w-0">
                        {b.logoUrl ? (
                          <img
                            src={b.logoUrl}
                            alt={b.name}
                            className={`w-7 h-7 rounded-lg object-cover shrink-0 border ${isBlocked ? "border-red-200 opacity-60" : "border-neutral-200"}`}
                          />
                        ) : (
                          <div
                            className={`p-1.5 rounded-lg shrink-0 ${
                              isBlocked
                                ? "bg-red-100 text-red-600"
                                : isP
                                  ? "bg-orange-100 text-orange-700"
                                  : isOwn
                                    ? "bg-blue-100 text-blue-700"
                                    : "bg-emerald-100 text-emerald-700"
                            }`}
                          >
                            <Store className="w-4 h-4" />
                          </div>
                        )}
                        <div className="truncate">
                          <p
                            className={`text-xs font-bold truncate ${isBlocked ? "text-red-900 line-through" : "text-neutral-900"}`}
                          >
                            {b.name}
                          </p>
                          <div className="flex items-center space-x-1.5 mt-0.5">
                            {isBlocked ? (
                              <span className="text-[9px] font-black uppercase px-1.5 py-0.2 rounded bg-red-100 text-red-800 flex items-center gap-1">
                                <Lock className="w-2.5 h-2.5" /> Bloqueada (Excede Limite)
                              </span>
                            ) : (
                              <span
                                className={`text-[9px] font-black uppercase px-1.5 py-0.2 rounded ${
                                  isP
                                    ? "bg-orange-100 text-orange-800"
                                    : isOwn
                                      ? "bg-blue-100 text-blue-800"
                                      : "bg-emerald-100 text-emerald-800"
                                }`}
                              >
                                {b.type === "principal"
                                  ? "Banca Principal"
                                  : b.type === "additional"
                                    ? "Banca Adicional"
                                    : `Membro (${b.role})`}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      {isSelected && (
                        <div className="w-5 h-5 rounded-full bg-orange-600 text-white flex items-center justify-center shrink-0 shadow-xs">
                          <Check className="w-3 h-3 stroke-[3]" />
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>

              {/* Footer with "+ Nova Banca" button */}
              <div className="p-2 border-t border-neutral-100 bg-neutral-50/50">
                <button
                  type="button"
                  onClick={handleOpenCreateModal}
                  className="w-full py-2.5 px-3 bg-neutral-900 hover:bg-neutral-800 text-white text-xs font-black rounded-xl transition-all flex items-center justify-center space-x-2 shadow-xs cursor-pointer active:scale-98"
                >
                  <Plus className="w-4 h-4 text-orange-400" />
                  <span>Criar Nova Banca</span>
                </button>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>

      {/* Create New Banca Modal */}
      <AnimatePresence>
        {isCreateModalOpen && (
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
                      <Store className="w-5 h-5" />
                    </div>
                    <div>
                      <h3 className="text-sm font-black text-neutral-900 uppercase tracking-tight">
                        Criar Nova Banca
                      </h3>
                      <p className="text-[11px] text-neutral-500 font-medium">
                        Adicione um novo ponto de venda ou filial
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsCreateModalOpen(false)}
                    className="p-1.5 text-neutral-400 hover:text-neutral-700 rounded-full hover:bg-neutral-100 transition-colors cursor-pointer"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                {/* Friendly Info Box */}
                <div className="bg-amber-50/70 border border-amber-200/70 rounded-2xl p-3.5 flex items-start space-x-2.5 text-amber-900">
                  <Sparkles className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <p className="text-[11px] leading-relaxed">
                    <strong>Estrutura Segura:</strong> Criar uma nova banca não cria um novo login
                    nem novo utilizador. A nova banca começará vazia, com estoque, vendas e
                    relatórios 100% isolados.
                  </p>
                </div>

                {errorMsg && (
                  <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs text-red-700 font-bold">
                    {errorMsg}
                  </div>
                )}

                {/* Form */}
                <form onSubmit={handleCreateSubmit} className="space-y-4">
                  {/* Mandatory Banca Photo */}
                  <div className="flex flex-col items-center justify-center py-2">
                    <label className="block text-[11px] font-black uppercase tracking-wider text-neutral-700 mb-2 self-start">
                      Fotografia da Banca <span className="text-red-500">*</span>
                    </label>
                    <div className="relative group">
                      <label htmlFor="banca-logo-upload" className="cursor-pointer block relative">
                        {logoUrl ? (
                          <div className="relative">
                            <img
                              src={logoUrl}
                              alt="Logo da Banca"
                              className="w-20 h-20 rounded-2xl object-cover border-2 border-[#F97316] shadow-md group-hover:opacity-90 transition-opacity"
                            />
                            <div className="absolute inset-0 bg-black/30 rounded-2xl flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                              <Upload className="w-6 h-6 text-white" />
                            </div>
                          </div>
                        ) : (
                          <div className="w-20 h-20 rounded-2xl bg-orange-50 border-2 border-dashed border-orange-300 flex flex-col items-center justify-center text-orange-600 group-hover:border-[#F97316] transition-all">
                            <Camera className="w-6 h-6 mb-1" />
                            <span className="text-[9px] font-bold uppercase tracking-wider">
                              Foto
                            </span>
                          </div>
                        )}
                      </label>
                      <input
                        id="banca-logo-upload"
                        type="file"
                        accept="image/*"
                        onChange={handleLogoChange}
                        className="hidden"
                      />
                    </div>
                    {isCompressingLogo && (
                      <p className="text-[10px] text-[#F97316] font-bold mt-1 animate-pulse">
                        A otimizar foto...
                      </p>
                    )}
                  </div>

                  <div>
                    <label className="block text-[11px] font-black uppercase tracking-wider text-neutral-700 mb-1.5">
                      Nome da Banca <span className="text-red-500">*</span>
                    </label>
                    <div className="relative">
                      <Store className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-neutral-400" />
                      <input
                        type="text"
                        required
                        placeholder="Ex: Minha Banca - Filial Mercado"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        className="w-full pl-10 pr-3 py-2.5 border border-neutral-200 rounded-xl text-xs font-bold text-neutral-800 focus:outline-none focus:ring-2 focus:ring-[#F97316]"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-black uppercase tracking-wider text-neutral-700 mb-1.5">
                      Endereço ou Localização{" "}
                      <span className="text-neutral-400 text-[10px] font-normal">(Opcional)</span>
                    </label>
                    <div className="relative">
                      <MapPin className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-neutral-400" />
                      <input
                        type="text"
                        placeholder="Ex: Mercado Central, Banca 14"
                        value={address}
                        onChange={(e) => setAddress(e.target.value)}
                        className="w-full pl-10 pr-3 py-2.5 border border-neutral-200 rounded-xl text-xs font-medium text-neutral-800 focus:outline-none focus:ring-2 focus:ring-[#F97316]"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-black uppercase tracking-wider text-neutral-700 mb-1.5">
                      {isMozambique ? "NUIT Fiscal" : "CPF / CNPJ Fiscal"}{" "}
                      <span className="text-neutral-400 text-[10px] font-normal">(Opcional)</span>
                    </label>
                    <div className="relative">
                      <FileText className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-neutral-400" />
                      <input
                        type="text"
                        placeholder={isMozambique ? "Ex: 400123456" : "Ex: 000.000.000-00"}
                        value={taxId}
                        onChange={(e) => setTaxId(e.target.value)}
                        className="w-full pl-10 pr-3 py-2.5 border border-neutral-200 rounded-xl text-xs font-medium text-neutral-800 focus:outline-none focus:ring-2 focus:ring-[#F97316]"
                      />
                    </div>
                  </div>

                  <div className="pt-2 flex items-center space-x-2.5">
                    <button
                      type="button"
                      onClick={() => setIsCreateModalOpen(false)}
                      disabled={isSubmitting}
                      className="flex-1 py-3 bg-neutral-100 hover:bg-neutral-200 text-neutral-700 text-xs font-black rounded-xl transition-all cursor-pointer"
                    >
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      disabled={isSubmitting}
                      className="flex-1 py-3 bg-[#F97316] hover:bg-[#EA580C] text-white text-xs font-black rounded-xl transition-all shadow-md shadow-orange-200 cursor-pointer active:scale-98 disabled:opacity-50"
                    >
                      {isSubmitting ? "A Criar..." : "Criar Banca"}
                    </button>
                  </div>
                </form>
              </motion.div>
            </motion.div>
          </PortalModal>
        )}
        {/* Blocked Notice Modal */}
        {blockedNoticeMsg && (
          <PortalModal>
            <div className="fixed inset-0 bg-neutral-900/60 backdrop-blur-xs flex items-center justify-center p-4 z-55">
              <motion.div
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                className="bg-white rounded-2xl max-w-sm w-full p-5 shadow-xl text-center space-y-4"
              >
                <div className="w-12 h-12 bg-amber-100 text-amber-700 rounded-full flex items-center justify-center mx-auto">
                  <Lock className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="text-base font-black text-neutral-900">
                    Limite do Plano Atingido
                  </h3>
                  <p className="text-xs text-neutral-600 mt-2 leading-relaxed">
                    {blockedNoticeMsg}
                  </p>
                </div>
                <div className="flex items-center space-x-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setBlockedNoticeMsg(null)}
                    className="flex-1 py-2.5 bg-neutral-100 hover:bg-neutral-200 text-neutral-700 rounded-xl text-xs font-bold transition-all cursor-pointer"
                  >
                    Fechar
                  </button>
                  {onViewPlans && (
                    <button
                      type="button"
                      onClick={() => {
                        setBlockedNoticeMsg(null);
                        onViewPlans();
                      }}
                      className="flex-1 py-2.5 bg-[#F97316] hover:bg-[#EA580C] text-white rounded-xl text-xs font-black uppercase transition-all shadow-sm cursor-pointer"
                    >
                      Ver Planos
                    </button>
                  )}
                </div>
              </motion.div>
            </div>
          </PortalModal>
        )}
      </AnimatePresence>
    </div>
  );
}
