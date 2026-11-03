import React, { useState } from "react";
import { Store, MapPin, FileText, X, Camera, Upload, Sparkles } from "lucide-react";
import { motion } from "motion/react";
import { User, Banca } from "../types";
import { useActiveBanca } from "../hooks/useActiveBanca";
import { triggerProcessing } from "../lib/processing";
import { resizeImage } from "../lib/imageUtils";
import { getPlanLimits } from "../services/subscriptionUtils";
import PortalModal from "./PortalModal";

interface CreateBancaModalProps {
  isOpen: boolean;
  onClose: () => void;
  user: User | null;
  onBancaCreated?: (banca: Banca) => void;
  onViewPlans?: () => void;
}

export default function CreateBancaModal({
  isOpen,
  onClose,
  user,
  onBancaCreated,
  onViewPlans,
}: CreateBancaModalProps) {
  const { allBancas, createBanca, switchBanca } = useActiveBanca(user);

  const [name, setName] = useState("");
  const [logoUrl, setLogoUrl] = useState("");
  const [address, setAddress] = useState("");
  const [taxId, setTaxId] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [isCompressingLogo, setIsCompressingLogo] = useState(false);
  const [blockedNoticeMsg, setBlockedNoticeMsg] = useState<string | null>(null);

  const isMozambique = user?.country !== "BR";
  const limits = getPlanLimits(user);
  const ownedBancas = allBancas.filter((b) => b.type === "principal" || b.type === "additional");

  // Reset form when opening
  React.useEffect(() => {
    if (isOpen) {
      if (ownedBancas.length >= limits.maxBancas) {
        const msg =
          limits.maxBancas === 1
            ? "O seu plano actual permite apenas 1 banca. Actualize o seu plano para criar e gerir mais bancas."
            : `O seu plano actual permite gerir até ${limits.maxBancas} bancas. Actualize o seu plano para criar e gerir mais bancas.`;
        setBlockedNoticeMsg(msg);
      } else {
        setBlockedNoticeMsg(null);
      }
      setName("");
      setLogoUrl("");
      setAddress("");
      setTaxId("");
      setErrorMsg("");
      setIsSubmitting(false);
    }
  }, [isOpen, ownedBancas.length, limits.maxBancas]);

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
      onClose();
      triggerProcessing(`Banca "${created.name}" criada com sucesso!`, 2500, "success");
      switchBanca(created.id);
      if (onBancaCreated) {
        onBancaCreated(created);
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

  if (!isOpen) return null;

  return (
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
              onClick={onClose}
              className="p-1.5 text-neutral-400 hover:text-neutral-700 rounded-full hover:bg-neutral-100 transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Blocked Notice due to subscription limits */}
          {blockedNoticeMsg ? (
            <div className="space-y-4">
              <div className="p-4 bg-amber-50 border border-amber-200 rounded-2xl text-amber-900 text-xs">
                <p className="font-bold mb-1.5">Limite de Bancas Atingido</p>
                <p className="text-amber-800 leading-relaxed">{blockedNoticeMsg}</p>
              </div>
              <div className="flex space-x-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="flex-1 py-2.5 border border-neutral-200 text-neutral-700 font-bold text-xs rounded-xl hover:bg-neutral-50"
                >
                  Fechar
                </button>
                {onViewPlans && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onViewPlans();
                    }}
                    className="flex-1 py-2.5 bg-[#F97316] text-white font-black text-xs rounded-xl hover:bg-[#EA580C] shadow-xs"
                  >
                    Ver Planos
                  </button>
                )}
              </div>
            </div>
          ) : (
            <>
              {/* Friendly Info Box */}
              <div className="bg-amber-50/70 border border-amber-200/70 rounded-2xl p-3.5 flex items-start space-x-2.5 text-amber-900">
                <Sparkles className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <p className="text-[11px] leading-relaxed">
                  <strong>Estrutura Segura:</strong> Criar uma nova banca não cria um novo login nem
                  novo utilizador. A nova banca começará vazia, com estoque, vendas e relatórios
                  100% isolados.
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
                    <label
                      htmlFor="create-banca-logo-upload"
                      className="cursor-pointer block relative"
                    >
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
                      id="create-banca-logo-upload"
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
                    onClick={onClose}
                    disabled={isSubmitting}
                    className="flex-1 py-2.5 px-3 border border-neutral-200 text-neutral-600 text-xs font-bold rounded-xl hover:bg-neutral-50 transition-colors cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmitting || isCompressingLogo}
                    className="flex-1 py-2.5 px-3 bg-[#F97316] hover:bg-[#EA580C] text-white text-xs font-black rounded-xl transition-all shadow-md shadow-orange-600/20 active:scale-98 cursor-pointer disabled:opacity-50"
                  >
                    {isSubmitting ? "A criar banca..." : "Salvar e Abrir"}
                  </button>
                </div>
              </form>
            </>
          )}
        </motion.div>
      </motion.div>
    </PortalModal>
  );
}
