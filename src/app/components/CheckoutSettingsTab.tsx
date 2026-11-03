import { useState, useEffect } from "react";
import {
  getCheckoutConfig,
  updateCheckoutConfig,
  CheckoutConfig,
  PlanConfig,
  DEFAULT_CONFIGS,
} from "../services/checkoutConfigService";
import {
  Save,
  Edit2,
  X,
  Landmark,
  CreditCard,
  QrCode,
  Copy,
  Check,
  Sparkles,
  Globe,
} from "lucide-react";
import {
  getCrossBorderPartnerConfig,
  saveCrossBorderPartnerConfig,
  DEFAULT_CROSS_BORDER_CONFIG,
} from "../services/partnerService";
import { CrossBorderPartnerConfig } from "../types";

const BR_CANONICAL_PLANS = [
  { id: "trimestral", label: "Plano Trimestral" },
  { id: "semestral", label: "Plano Semestral" },
  { id: "anual", label: "Plano Anual" },
  { id: "bianual", label: "Plano 2 Anos" },
] as const;

const MZ_CANONICAL_PLANS = [
  { id: "trimestral", label: "Plano Trimestral", defaultPrice: 270 },
  { id: "semestral", label: "Plano Semestral", defaultPrice: 500 },
  { id: "anual", label: "Plano Anual", defaultPrice: 900 },
  { id: "bianual", label: "Plano 2 Anos", defaultPrice: 1500 },
] as const;

// Helper para comprimir e otimizar imagens de QR Code (garante < 40KB e alta legibilidade para scanners bancários)
const compressQrImage = (file: File): Promise<string> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = reject;
    reader.onload = () => {
      const img = new Image();
      img.onerror = reject;
      img.onload = () => {
        const maxDim = 450;
        let width = img.width;
        let height = img.height;
        if (width > maxDim || height > maxDim) {
          if (width > height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(reader.result as string);
          return;
        }
        // Fundo branco sólido (essencial para QR code com transparência ser legível por apps de banco)
        ctx.fillStyle = "#FFFFFF";
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        const compressedDataUrl = canvas.toDataURL("image/jpeg", 0.85);
        resolve(compressedDataUrl);
      };
      img.src = reader.result as string;
    };
    reader.readAsDataURL(file);
  });
};

export default function CheckoutSettingsTab() {
  const [config, setConfig] = useState<CheckoutConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [activeCountry, setActiveCountry] = useState<"MZ" | "BR">("MZ");
  const [optimizingPlan, setOptimizingPlan] = useState<string | null>(null);
  const [successNotice, setSuccessNotice] = useState<string | null>(null);

  const [crossBorderConfig, setCrossBorderConfig] = useState<CrossBorderPartnerConfig>(
    DEFAULT_CROSS_BORDER_CONFIG,
  );

  useEffect(() => {
    loadConfig();
  }, []);

  const loadConfig = async () => {
    setLoading(true);
    try {
      const [cfg, cbCfg] = await Promise.all([getCheckoutConfig(), getCrossBorderPartnerConfig()]);
      if (cbCfg) {
        setCrossBorderConfig(cbCfg);
      }
      if (cfg) {
        // Assegurar sincronização de 2 anos no BR e MZ
        const brTwoYear = cfg.BR?.bianual || cfg.BR?.dois_anos || DEFAULT_CONFIGS.BR.bianual;
        const mzTwoYear = cfg.MZ?.bianual || cfg.MZ?.dois_anos || DEFAULT_CONFIGS.MZ.bianual;

        setConfig({
          BR: {
            mensal: Object.assign({}, DEFAULT_CONFIGS.BR.mensal, cfg.BR?.mensal),
            trimestral: Object.assign({}, DEFAULT_CONFIGS.BR.trimestral, cfg.BR?.trimestral),
            semestral: Object.assign({}, DEFAULT_CONFIGS.BR.semestral, cfg.BR?.semestral),
            anual: Object.assign({}, DEFAULT_CONFIGS.BR.anual, cfg.BR?.anual),
            bianual: Object.assign({}, DEFAULT_CONFIGS.BR.bianual, brTwoYear),
            dois_anos: Object.assign({}, DEFAULT_CONFIGS.BR.dois_anos, brTwoYear),
          },
          MZ: {
            mensal: Object.assign({}, DEFAULT_CONFIGS.MZ.mensal, cfg.MZ?.mensal),
            trimestral: Object.assign({}, DEFAULT_CONFIGS.MZ.trimestral, cfg.MZ?.trimestral),
            semestral: Object.assign({}, DEFAULT_CONFIGS.MZ.semestral, cfg.MZ?.semestral),
            anual: Object.assign({}, DEFAULT_CONFIGS.MZ.anual, cfg.MZ?.anual),
            bianual: Object.assign({}, DEFAULT_CONFIGS.MZ.bianual, mzTwoYear),
            dois_anos: Object.assign({}, DEFAULT_CONFIGS.MZ.dois_anos, mzTwoYear),
            ...(cfg.MZ?.teste ? { teste: cfg.MZ.teste } : {}),
          },
          testCode: cfg.testCode || DEFAULT_CONFIGS.testCode,
        });
      } else {
        setConfig(DEFAULT_CONFIGS);
      }
    } catch (e) {
      console.error("Error in loadConfig:", e);
      setConfig(DEFAULT_CONFIGS);
    } finally {
      setLoading(false);
    }
  };

  const handleSave = async () => {
    if (!config) return;
    setSaving(true);
    setSuccessNotice(null);
    try {
      // Sincronizar bianual e dois_anos
      const brBianual = config.BR.bianual || config.BR.dois_anos;
      const mzBianual = config.MZ.bianual || config.MZ.dois_anos;
      const normalizedConfig: CheckoutConfig = {
        ...config,
        BR: {
          ...config.BR,
          bianual: brBianual,
          dois_anos: brBianual,
        },
        MZ: {
          ...config.MZ,
          bianual: mzBianual,
          dois_anos: mzBianual,
        },
      };

      await Promise.all([
        updateCheckoutConfig(normalizedConfig),
        saveCrossBorderPartnerConfig(crossBorderConfig),
      ]);
      setConfig(normalizedConfig);
      setIsEditing(false);
      setSuccessNotice("Definições e dados de pagamento salvos com sucesso!");
      setTimeout(() => setSuccessNotice(null), 5000);
    } catch (error: any) {
      console.error("Error saving checkout configs:", error);
      alert("Erro ao salvar as configurações: " + (error?.message || "Verifique sua conexão."));
    } finally {
      setSaving(false);
    }
  };

  const handleQrUpload = async (planKey: string, file: File) => {
    if (!config) return;
    setOptimizingPlan(planKey);
    try {
      const optimizedBase64 = await compressQrImage(file);
      const existingPlan = config.BR[planKey] || { price: 0 };
      const updatedBR = {
        ...config.BR,
        [planKey]: {
          ...existingPlan,
          price: existingPlan.price ?? 0,
          qrCode: optimizedBase64,
        },
      };
      // Se for bianual ou dois_anos, mantém ambos sincronizados
      if (planKey === "bianual" || planKey === "dois_anos") {
        const fullPlan: PlanConfig = {
          ...existingPlan,
          price: existingPlan.price ?? 0,
          qrCode: optimizedBase64,
        };
        updatedBR.bianual = fullPlan;
        updatedBR.dois_anos = fullPlan;
      }

      setConfig({
        ...config,
        BR: updatedBR,
      });
    } catch (e) {
      console.error("Erro ao processar imagem de QR code:", e);
      alert("Não foi possível processar esta imagem. Tente outro formato.");
    } finally {
      setOptimizingPlan(null);
    }
  };

  // Replicar chave Pix e QR Code de um plano para todos os planos do Brasil
  const handleApplyToAllBrPlans = (sourcePlanKey: string) => {
    if (!config) return;
    const sourcePlan = config.BR[sourcePlanKey];
    if (!sourcePlan) return;

    const sourcePixKey = sourcePlan.pixKey || "";
    const sourceQrCode = sourcePlan.qrCode || "";

    if (!sourcePixKey && !sourceQrCode) {
      alert("Preencha a Chave Pix ou o QR Code deste plano antes de replicar para os demais.");
      return;
    }

    const updatedBR: any = { ...config.BR };
    ["mensal", "trimestral", "semestral", "anual", "bianual", "dois_anos"].forEach((key) => {
      const current = updatedBR[key] || { price: 0 };
      updatedBR[key] = {
        ...current,
        pixKey: sourcePixKey || current.pixKey,
        qrCode: sourceQrCode || current.qrCode,
      };
    });

    setConfig({
      ...config,
      BR: updatedBR,
    });

    setSuccessNotice(
      `Chave Pix e QR Code do ${sourcePlanKey} replicados para todos os planos do Brasil!`,
    );
    setTimeout(() => setSuccessNotice(null), 4000);
  };

  // Replicar dados M-Pesa, M-Mola e Banco de um plano para todos os planos de Moçambique
  const handleApplyToAllMzPlans = (sourcePlanKey: string) => {
    if (!config) return;
    const sourcePlan = config.MZ[sourcePlanKey];
    if (!sourcePlan) return;

    const updatedMZ: any = { ...config.MZ };
    ["mensal", "trimestral", "semestral", "anual", "bianual", "dois_anos"].forEach((key) => {
      const current = updatedMZ[key] || { price: 0 };
      updatedMZ[key] = {
        ...current,
        mpesaName: sourcePlan.mpesaName ?? current.mpesaName,
        mpesaPhone: sourcePlan.mpesaPhone ?? current.mpesaPhone,
        mmolaName: sourcePlan.mmolaName ?? current.mmolaName,
        mmolaPhone: sourcePlan.mmolaPhone ?? current.mmolaPhone,
        bancoName: sourcePlan.bancoName ?? current.bancoName,
        bancoNumber: sourcePlan.bancoNumber ?? current.bancoNumber,
      };
    });

    setConfig({
      ...config,
      MZ: updatedMZ,
    });

    setSuccessNotice(
      `Dados de M-Pesa, M-Mola e Banco replicados para todos os planos de Moçambique!`,
    );
    setTimeout(() => setSuccessNotice(null), 4000);
  };

  if (loading)
    return <div className="p-6 text-neutral-500 font-medium">Carregando configurações...</div>;
  if (!config)
    return (
      <div className="p-6 text-red-500 font-medium">
        Erro ao carregar configurações do checkout.
      </div>
    );

  return (
    <div className="p-6 space-y-6">
      {/* Success Notification Banner */}
      {successNotice && (
        <div className="flex items-center gap-2.5 p-4 bg-green-50 border border-green-200 text-green-800 rounded-2xl text-xs font-semibold shadow-xs transition-all animate-fadeIn">
          <Check className="w-4 h-4 text-green-600 flex-shrink-0" />
          <span>{successNotice}</span>
        </div>
      )}

      {/* Header with Edit / Save Action */}
      <div className="flex justify-between items-center bg-white p-5 rounded-3xl border border-neutral-100 shadow-xs">
        <div>
          <h2 className="text-lg font-black text-neutral-800">
            Definições de Checkout Autorizadas
          </h2>
          <p className="text-xs text-neutral-400 mt-0.5">
            Gestão centralizada de preços e dados de pagamentos.
          </p>
        </div>
        {!isEditing ? (
          <button
            onClick={() => setIsEditing(true)}
            className="flex items-center gap-2 px-4 py-2 bg-[#F97316] text-white rounded-xl text-xs font-black uppercase hover:bg-[#EA580C] transition-all cursor-pointer shadow-sm"
          >
            <Edit2 className="w-3.5 h-3.5" /> Editar
          </button>
        ) : (
          <div className="flex gap-2">
            <button
              onClick={() => {
                setIsEditing(false);
                loadConfig();
              }}
              className="flex items-center gap-2 px-4 py-2 bg-neutral-100 text-neutral-700 rounded-xl text-xs font-black uppercase hover:bg-neutral-200 transition-all cursor-pointer"
            >
              <X className="w-3.5 h-3.5" /> Cancelar
            </button>
            <button
              onClick={handleSave}
              disabled={saving}
              className="flex items-center gap-2 px-4 py-2 bg-green-600 text-white rounded-xl text-xs font-black uppercase hover:bg-green-700 disabled:opacity-50 transition-all cursor-pointer shadow-sm"
            >
              <Save className="w-3.5 h-3.5" /> {saving ? "A guardar..." : "Salvar Definições"}
            </button>
          </div>
        )}
      </div>

      {/* Test Coupons */}
      <div className="bg-white p-6 rounded-3xl border border-neutral-100 shadow-xs">
        <h3 className="text-xs font-black text-neutral-700 uppercase tracking-wider mb-4">
          Cupão do Plano de Teste
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-[10px] font-black text-neutral-400 uppercase tracking-wider mb-1.5">
              Código Único
            </label>
            <input
              type="text"
              value={config.testCode}
              disabled={!isEditing}
              onChange={(e) =>
                setConfig({
                  ...config,
                  testCode: e.target.value,
                })
              }
              className="w-full p-2.5 bg-neutral-50 border border-neutral-200 rounded-xl text-xs font-mono text-neutral-800 disabled:opacity-70 focus:bg-white outline-none"
              placeholder="MB-7D-X8F4P2"
            />
          </div>
        </div>
      </div>

      {/* Country Selection Tab */}
      <div className="flex border-b border-neutral-100">
        <button
          onClick={() => setActiveCountry("MZ")}
          className={`px-6 py-3 font-black text-xs uppercase tracking-wider border-b-2 transition-all cursor-pointer ${
            activeCountry === "MZ"
              ? "border-[#F97316] text-[#F97316]"
              : "border-transparent text-neutral-400 hover:text-neutral-600"
          }`}
        >
          Moçambique 🇲🇿
        </button>
        <button
          onClick={() => setActiveCountry("BR")}
          className={`px-6 py-3 font-black text-xs uppercase tracking-wider border-b-2 transition-all cursor-pointer ${
            activeCountry === "BR"
              ? "border-[#F97316] text-[#F97316]"
              : "border-transparent text-neutral-400 hover:text-neutral-600"
          }`}
        >
          Brasil 🇧🇷
        </button>
      </div>

      {/* Moçambique Checkout Details Card */}
      {activeCountry === "MZ" && (
        <div className="space-y-6">
          {/* Quick Setup Help Banner */}
          <div className="bg-orange-50/60 border border-orange-200/80 p-4 rounded-2xl flex items-start gap-3">
            <Sparkles className="w-4 h-4 text-[#F97316] flex-shrink-0 mt-0.5" />
            <div className="text-xs text-neutral-700 leading-relaxed">
              <p className="font-bold text-[#F97316]">Configuração Rápida de Moçambique:</p>
              <p className="text-neutral-500 mt-0.5">
                Você pode preencher os números de M-Pesa, M-Mola e Conta Bancária no{" "}
                <strong>Plano Trimestral</strong> e clicar em{" "}
                <span className="font-semibold text-neutral-700">
                  "Aplicar estes dados a todos os planos"
                </span>{" "}
                para preencher automaticamente os demais planos.
              </p>
            </div>
          </div>

          {MZ_CANONICAL_PLANS.map(({ id: planId, label, defaultPrice }) => {
            const planConfig: PlanConfig = (config?.MZ?.[planId] ||
              (planId === "bianual" ? config?.MZ?.dois_anos : null) ||
              DEFAULT_CONFIGS.MZ[planId as keyof typeof DEFAULT_CONFIGS.MZ] || {
                price: defaultPrice,
              }) as PlanConfig;

            return (
              <div
                key={planId}
                className="bg-white p-6 rounded-3xl border border-neutral-100 shadow-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                  <h4 className="font-black text-xs text-[#F97316] uppercase tracking-widest flex items-center space-x-1.5">
                    <span className="w-2 h-2 rounded-full bg-[#F97316]"></span>
                    <span>{label}</span>
                  </h4>

                  {isEditing &&
                    (planConfig.mpesaPhone || planConfig.mmolaPhone || planConfig.bancoNumber) && (
                      <button
                        type="button"
                        onClick={() => handleApplyToAllMzPlans(planId)}
                        className="flex items-center gap-1 px-2.5 py-1.5 bg-orange-100 text-[#F97316] hover:bg-orange-200 rounded-lg text-[10px] font-bold transition-all cursor-pointer"
                        title="Copiar dados M-Pesa, M-Mola e Banco deste plano para todos os outros planos de Moçambique"
                      >
                        <Copy className="w-3 h-3" />
                        <span>Aplicar estes dados a todos os planos</span>
                      </button>
                    )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                  <div className="md:col-span-2">
                    <label className="block text-[10px] font-black text-neutral-400 uppercase mb-1.5">
                      Preço Oficial do Plano (MZN)
                    </label>
                    <input
                      type="number"
                      value={planConfig.price ?? defaultPrice}
                      disabled={true}
                      className="p-2.5 border border-neutral-200 rounded-xl w-full bg-neutral-100 text-neutral-600 font-bold outline-none cursor-not-allowed"
                    />
                    <p className="text-[10px] text-neutral-400 mt-1">
                      Preço oficial tabelado para Moçambique.
                    </p>
                  </div>

                  <div className="md:col-span-2 border-t border-neutral-100 pt-4 mt-2">
                    <h5 className="font-black text-[10px] text-neutral-400 uppercase tracking-widest mb-3 flex items-center gap-1.5">
                      <CreditCard className="w-3.5 h-3.5 text-neutral-400" /> Carteiras Móveis
                      (M-Pesa e M-Mola)
                    </h5>
                  </div>

                  <div>
                    <label className="block text-[10px] font-black text-neutral-400 uppercase mb-1">
                      M-Pesa Nome Titular
                    </label>
                    <input
                      type="text"
                      value={planConfig.mpesaName || ""}
                      disabled={!isEditing}
                      onChange={(e) => {
                        const updatedPlan = { ...planConfig, mpesaName: e.target.value };
                        const updatedMZ = {
                          ...config.MZ,
                          [planId]: updatedPlan,
                        };
                        if (planId === "bianual") {
                          updatedMZ.bianual = updatedPlan;
                          updatedMZ.dois_anos = updatedPlan;
                        }
                        setConfig({
                          ...config,
                          MZ: updatedMZ,
                        });
                      }}
                      className="p-2.5 border border-neutral-200 rounded-xl w-full bg-neutral-50 disabled:opacity-70 focus:bg-white outline-none"
                      placeholder="Ex: Alisma"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-black text-neutral-400 uppercase mb-1">
                      M-Pesa Número Celular
                    </label>
                    <input
                      type="text"
                      value={planConfig.mpesaPhone || ""}
                      disabled={!isEditing}
                      onChange={(e) => {
                        const updatedPlan = { ...planConfig, mpesaPhone: e.target.value };
                        const updatedMZ = {
                          ...config.MZ,
                          [planId]: updatedPlan,
                        };
                        if (planId === "bianual") {
                          updatedMZ.bianual = updatedPlan;
                          updatedMZ.dois_anos = updatedPlan;
                        }
                        setConfig({
                          ...config,
                          MZ: updatedMZ,
                        });
                      }}
                      className="p-2.5 border border-neutral-200 rounded-xl w-full bg-neutral-50 disabled:opacity-70 focus:bg-white outline-none"
                      placeholder="Ex: 852846653"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-black text-neutral-400 uppercase mb-1">
                      M-Mola Nome Titular
                    </label>
                    <input
                      type="text"
                      value={planConfig.mmolaName || ""}
                      disabled={!isEditing}
                      onChange={(e) => {
                        const updatedPlan = { ...planConfig, mmolaName: e.target.value };
                        const updatedMZ = {
                          ...config.MZ,
                          [planId]: updatedPlan,
                        };
                        if (planId === "bianual") {
                          updatedMZ.bianual = updatedPlan;
                          updatedMZ.dois_anos = updatedPlan;
                        }
                        setConfig({
                          ...config,
                          MZ: updatedMZ,
                        });
                      }}
                      className="p-2.5 border border-neutral-200 rounded-xl w-full bg-neutral-50 disabled:opacity-70 focus:bg-white outline-none"
                      placeholder="Ex: Ducerto Arlindo"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-black text-neutral-400 uppercase mb-1">
                      M-Mola Número Celular
                    </label>
                    <input
                      type="text"
                      value={planConfig.mmolaPhone || ""}
                      disabled={!isEditing}
                      onChange={(e) => {
                        const updatedPlan = { ...planConfig, mmolaPhone: e.target.value };
                        const updatedMZ = {
                          ...config.MZ,
                          [planId]: updatedPlan,
                        };
                        if (planId === "bianual") {
                          updatedMZ.bianual = updatedPlan;
                          updatedMZ.dois_anos = updatedPlan;
                        }
                        setConfig({
                          ...config,
                          MZ: updatedMZ,
                        });
                      }}
                      className="p-2.5 border border-neutral-200 rounded-xl w-full bg-neutral-50 disabled:opacity-70 focus:bg-white outline-none"
                      placeholder="Ex: 878030656"
                    />
                  </div>

                  <div className="md:col-span-2 border-t border-neutral-100 pt-4 mt-2">
                    <h5 className="font-black text-[10px] text-neutral-400 uppercase tracking-widest mb-3 flex items-center gap-1.5">
                      <Landmark className="w-3.5 h-3.5 text-neutral-400" /> Dados de Conta Bancária
                      (IBAN/NIB)
                    </h5>
                  </div>

                  <div>
                    <label className="block text-[10px] font-black text-neutral-400 uppercase mb-1">
                      Banco / Nome do Banco
                    </label>
                    <input
                      type="text"
                      value={planConfig.bancoName || ""}
                      disabled={!isEditing}
                      onChange={(e) => {
                        const updatedPlan = { ...planConfig, bancoName: e.target.value };
                        const updatedMZ = {
                          ...config.MZ,
                          [planId]: updatedPlan,
                        };
                        if (planId === "bianual") {
                          updatedMZ.bianual = updatedPlan;
                          updatedMZ.dois_anos = updatedPlan;
                        }
                        setConfig({
                          ...config,
                          MZ: updatedMZ,
                        });
                      }}
                      className="p-2.5 border border-neutral-200 rounded-xl w-full bg-neutral-50 disabled:opacity-70 focus:bg-white outline-none"
                      placeholder="Ex: BCI / Millenium Bim"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-black text-neutral-400 uppercase mb-1">
                      NIB ou Número de Conta
                    </label>
                    <input
                      type="text"
                      value={planConfig.bancoNumber || ""}
                      disabled={!isEditing}
                      onChange={(e) => {
                        const updatedPlan = { ...planConfig, bancoNumber: e.target.value };
                        const updatedMZ = {
                          ...config.MZ,
                          [planId]: updatedPlan,
                        };
                        if (planId === "bianual") {
                          updatedMZ.bianual = updatedPlan;
                          updatedMZ.dois_anos = updatedPlan;
                        }
                        setConfig({
                          ...config,
                          MZ: updatedMZ,
                        });
                      }}
                      className="p-2.5 border border-neutral-200 rounded-xl w-full bg-neutral-50 disabled:opacity-70 focus:bg-white outline-none"
                      placeholder="Ex: 00080000..."
                    />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Brasil Checkout Details Card */}
      {activeCountry === "BR" && (
        <div className="space-y-6">
          {/* Quick Setup Help Banner */}
          <div className="bg-orange-50/60 border border-orange-200/80 p-4 rounded-2xl flex items-start gap-3">
            <Sparkles className="w-4 h-4 text-[#F97316] flex-shrink-0 mt-0.5" />
            <div className="text-xs text-neutral-700 leading-relaxed">
              <p className="font-bold text-[#F97316]">Configuração Rápida do Pix:</p>
              <p className="text-neutral-500 mt-0.5">
                Você pode preencher o código Pix e a foto do QR Code no{" "}
                <strong>Plano Trimestral</strong> e clicar em{" "}
                <span className="font-semibold text-neutral-700">
                  "Aplicar este Pix/QR a todos os planos"
                </span>{" "}
                para que todos os planos do Brasil usem o mesmo pagamento automaticamente, ou
                personalizar cada plano individualmente.
              </p>
            </div>
          </div>

          {BR_CANONICAL_PLANS.map(({ id: planId, label }) => {
            const planConfig = (config?.BR?.[planId] ||
              (planId === "bianual" ? config?.BR?.dois_anos : null) ||
              DEFAULT_CONFIGS.BR[planId as keyof typeof DEFAULT_CONFIGS.BR] || { price: 0 }) as any;
            const isOptimizingThis = optimizingPlan === planId;

            return (
              <div
                key={planId}
                className="bg-white p-6 rounded-3xl border border-neutral-100 shadow-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                  <h4 className="font-black text-xs text-[#F97316] uppercase tracking-widest flex items-center space-x-1.5">
                    <span className="w-2 h-2 rounded-full bg-[#F97316]"></span>
                    <span>
                      {label} BR (R$ {Number(planConfig.price || 0).toFixed(2)})
                    </span>
                  </h4>

                  {isEditing && (planConfig.pixKey || planConfig.qrCode) && (
                    <button
                      type="button"
                      onClick={() => handleApplyToAllBrPlans(planId)}
                      className="flex items-center gap-1 px-2.5 py-1.5 bg-orange-100 text-[#F97316] hover:bg-orange-200 rounded-lg text-[10px] font-bold transition-all cursor-pointer"
                      title="Copiar Chave Pix e QR Code deste plano para todos os outros planos do Brasil"
                    >
                      <Copy className="w-3 h-3" />
                      <span>Aplicar este Pix/QR a todos os planos</span>
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                  <div>
                    <label className="block text-[10px] font-black text-neutral-400 uppercase mb-1.5">
                      Preço Exato do Plano (BRL)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      value={planConfig.price ?? ""}
                      disabled={!isEditing}
                      onChange={(e) => {
                        const newPrice = Number(e.target.value);
                        const updatedPlan = { ...planConfig, price: newPrice };
                        const updatedBR = {
                          ...config.BR,
                          [planId]: updatedPlan,
                        };
                        if (planId === "bianual") {
                          updatedBR.bianual = updatedPlan;
                          updatedBR.dois_anos = updatedPlan;
                        }
                        setConfig({
                          ...config,
                          BR: updatedBR,
                        });
                      }}
                      className="p-2.5 border border-neutral-200 rounded-xl w-full bg-neutral-50 disabled:opacity-70 font-bold focus:bg-white outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-black text-neutral-400 uppercase mb-1.5">
                      Código Pix Copia e Cola / Chave Pix
                    </label>
                    <input
                      type="text"
                      value={planConfig.pixKey || ""}
                      disabled={!isEditing}
                      onChange={(e) => {
                        const newKey = e.target.value;
                        const updatedPlan = { ...planConfig, pixKey: newKey };
                        const updatedBR = {
                          ...config.BR,
                          [planId]: updatedPlan,
                        };
                        if (planId === "bianual") {
                          updatedBR.bianual = updatedPlan;
                          updatedBR.dois_anos = updatedPlan;
                        }
                        setConfig({
                          ...config,
                          BR: updatedBR,
                        });
                      }}
                      className="p-2.5 border border-neutral-200 rounded-xl w-full bg-neutral-50 disabled:opacity-70 focus:bg-white outline-none font-mono text-[11px]"
                      placeholder="Ex: 00020126580014br.gov.bcb.pix... ou email/telefone"
                    />
                  </div>

                  <div className="md:col-span-2 border-t border-neutral-100 pt-4 mt-2">
                    <h5 className="font-black text-[10px] text-neutral-400 uppercase tracking-widest mb-3 flex items-center gap-1.5">
                      <QrCode className="w-3.5 h-3.5 text-neutral-400" /> Imagem do QR Code Pix
                    </h5>

                    <div className="flex items-center space-x-4">
                      {planConfig.qrCode && (
                        <div className="relative group w-24 h-24 rounded-2xl overflow-hidden border border-neutral-200 flex-shrink-0 bg-white p-1 shadow-xs">
                          <img
                            src={planConfig.qrCode}
                            alt="PIX QR"
                            className="w-full h-full object-contain"
                            referrerPolicy="no-referrer"
                          />
                          {isEditing && (
                            <button
                              type="button"
                              onClick={() => {
                                const updatedPlan = { ...planConfig, qrCode: "" };
                                const updatedBR = {
                                  ...config.BR,
                                  [planId]: updatedPlan,
                                };
                                if (planId === "bianual") {
                                  updatedBR.bianual = updatedPlan;
                                  updatedBR.dois_anos = updatedPlan;
                                }
                                setConfig({
                                  ...config,
                                  BR: updatedBR,
                                });
                              }}
                              className="absolute inset-0 bg-black/60 text-white flex items-center justify-center text-[10px] font-bold opacity-0 group-hover:opacity-100 transition-all cursor-pointer rounded-2xl"
                            >
                              Remover
                            </button>
                          )}
                        </div>
                      )}

                      {isEditing && (
                        <label className="flex-1 flex flex-col items-center justify-center border-2 border-dashed border-neutral-200 hover:border-[#F97316] hover:bg-orange-50/20 rounded-2xl p-4 cursor-pointer text-center transition-all bg-neutral-50/50">
                          {isOptimizingThis ? (
                            <span className="text-[10px] font-black text-[#F97316] uppercase animate-pulse">
                              Otimizando e Comprimindo Imagem...
                            </span>
                          ) : (
                            <>
                              <span className="text-[10px] font-black text-[#F97316] uppercase">
                                {planConfig.qrCode
                                  ? "Substituir Imagem do QR Code"
                                  : "Selecionar Imagem do QR Code"}
                              </span>
                              <span className="text-[9px] text-neutral-400 mt-1">
                                PNG, JPG ou JPEG (otimização automática para leitura bancária)
                              </span>
                            </>
                          )}
                          <input
                            type="file"
                            accept="image/*"
                            disabled={isOptimizingThis}
                            className="hidden"
                            onChange={(e) => {
                              if (e.target.files && e.target.files[0]) {
                                handleQrUpload(planId as any, e.target.files[0]);
                              }
                            }}
                          />
                        </label>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Regras de Convites Entre Países (Moçambique 🇲🇿 ↔ Brasil 🇧🇷) */}
      <div className="bg-white p-6 rounded-3xl border border-neutral-200/80 shadow-xs space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-neutral-100 pb-4">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
              <Globe className="w-4 h-4" />
            </div>
            <div>
              <h4 className="font-black text-xs text-neutral-800 uppercase tracking-wider">
                Regras de Convites Internacionais (Moçambique 🇲🇿 ↔ Brasil 🇧🇷)
              </h4>
              <p className="text-[11px] text-neutral-400">
                Diretrizes de rastreio de indicações e política de comissões entre os dois países
              </p>
            </div>
          </div>

          <span className="inline-flex items-center px-2.5 py-1 rounded-full text-[10px] font-bold bg-neutral-100 text-neutral-700 border border-neutral-200 self-start sm:self-auto">
            {crossBorderConfig.crossBorderCommissionsEnabled
              ? "Comissões Globais Ativas"
              : "Comissões Internacionais Bloqueadas"}
          </span>
        </div>

        {/* 4 Case Scenarios Matrix */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div className="p-3.5 rounded-2xl bg-neutral-50/80 border border-neutral-200/70 space-y-1">
            <div className="flex items-center justify-between">
              <span className="font-bold text-neutral-800 flex items-center gap-1.5">
                <span>🇲🇿 Moçambique</span>
                <span className="text-neutral-400 font-normal">→</span>
                <span>🇲🇿 Moçambique</span>
              </span>
              <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full">
                Comissão MT
              </span>
            </div>
            <p className="text-[11px] text-neutral-500 leading-relaxed">
              Convite registado normalmente com comissão padrão (50% na 1ª assinatura e 20% nas
              renovações em Meticais).
            </p>
          </div>

          <div className="p-3.5 rounded-2xl bg-neutral-50/80 border border-neutral-200/70 space-y-1">
            <div className="flex items-center justify-between">
              <span className="font-bold text-neutral-800 flex items-center gap-1.5">
                <span>🇧🇷 Brasil</span>
                <span className="text-neutral-400 font-normal">→</span>
                <span>🇧🇷 Brasil</span>
              </span>
              <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full">
                Comissão R$
              </span>
            </div>
            <p className="text-[11px] text-neutral-500 leading-relaxed">
              Convite registado normalmente com comissão padrão (50% na 1ª assinatura e 20% nas
              renovações em Reais).
            </p>
          </div>

          <div className="p-3.5 rounded-2xl bg-blue-50/40 border border-blue-100 space-y-1">
            <div className="flex items-center justify-between">
              <span className="font-bold text-neutral-800 flex items-center gap-1.5">
                <span>🇲🇿 Moçambique</span>
                <span className="text-neutral-400 font-normal">→</span>
                <span>🇧🇷 Brasil</span>
              </span>
              <span className="text-[10px] font-bold text-neutral-600 bg-neutral-100 px-2 py-0.5 rounded-full border border-neutral-200">
                Sem comissão
              </span>
            </div>
            <p className="text-[11px] text-neutral-500 leading-relaxed">
              Convite é registado e visível no painel do parceiro moçambicano, com status{" "}
              <strong>"Sem comissão — país diferente"</strong> (sem conversão cambial).
            </p>
          </div>

          <div className="p-3.5 rounded-2xl bg-blue-50/40 border border-blue-100 space-y-1">
            <div className="flex items-center justify-between">
              <span className="font-bold text-neutral-800 flex items-center gap-1.5">
                <span>🇧🇷 Brasil</span>
                <span className="text-neutral-400 font-normal">→</span>
                <span>🇲🇿 Moçambique</span>
              </span>
              <span className="text-[10px] font-bold text-neutral-600 bg-neutral-100 px-2 py-0.5 rounded-full border border-neutral-200">
                Sem comissão
              </span>
            </div>
            <p className="text-[11px] text-neutral-500 leading-relaxed">
              Convite é registado e visível no painel do parceiro brasileiro, com status{" "}
              <strong>"Sem comissão — país diferente"</strong> (sem conversão cambial).
            </p>
          </div>
        </div>

        {/* Future readiness configuration */}
        <div className="pt-2 border-t border-neutral-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-xs text-neutral-600">
            <span className="font-bold text-neutral-800 block">
              Configuração Administrativa Futura:
            </span>
            <p className="text-[11px] text-neutral-500">
              O motor de processamento está estruturado para permitir comissões internacionais no
              futuro caso o administrador queira ativá-las.
            </p>
          </div>

          <div className="flex items-center gap-2 self-start sm:self-auto">
            <label className="flex items-center gap-2 text-xs font-bold text-neutral-700 cursor-pointer select-none">
              <input
                type="checkbox"
                disabled={!isEditing}
                checked={crossBorderConfig.crossBorderCommissionsEnabled}
                onChange={(e) =>
                  setCrossBorderConfig({
                    ...crossBorderConfig,
                    crossBorderCommissionsEnabled: e.target.checked,
                  })
                }
                className="w-4 h-4 rounded text-[#F97316] focus:ring-[#F97316] border-neutral-300 disabled:opacity-50"
              />
              <span>Ativar comissões entre países diferentes</span>
            </label>
          </div>
        </div>
      </div>
    </div>
  );
}
