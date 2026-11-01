import { motion } from 'motion/react';
import { Palette, Check, ArrowRight, ChevronLeft, Sparkles } from 'lucide-react';
import {
  PRIMARY_COLOR_OPTIONS,
  PrimaryColorId,
  applyAppearanceToDOM,
  getPrimaryColorOption,
} from '../services/appearanceService';

interface PrimaryColorStepProps {
  fullName: string;
  shopName: string;
  selectedColor: PrimaryColorId;
  onSelectColor: (color: PrimaryColorId) => void;
  onContinue: (color: PrimaryColorId) => void;
  onBack: () => void;
}

export default function PrimaryColorStep({
  fullName,
  shopName,
  selectedColor,
  onSelectColor,
  onContinue,
  onBack,
}: PrimaryColorStepProps) {
  const activeOption = getPrimaryColorOption(selectedColor);

  const handleChoose = (colorId: PrimaryColorId) => {
    onSelectColor(colorId);
    applyAppearanceToDOM(colorId, 'light');
  };

  return (
    <div
      id="primary-color-step-root"
      className="min-h-screen bg-[#F3EDE2] flex flex-col justify-between px-6 py-8 overflow-y-auto"
    >
      {/* Header */}
      <div className="flex items-center justify-between mb-4 max-w-lg mx-auto w-full">
        <button
          id="color-step-back-btn"
          type="button"
          onClick={onBack}
          className="p-2 rounded-xl bg-white hover:bg-orange-50 transition-colors cursor-pointer text-neutral-800 flex items-center space-x-1 shadow-xs border border-orange-200/90"
        >
          <ChevronLeft className="w-5 h-5 text-[#F97316]" />
          <span className="text-xs font-bold text-neutral-800">Voltar</span>
        </button>
        <span className="text-xs font-extrabold px-3 py-1.5 rounded-full bg-orange-50 text-[#F97316] border border-orange-200 shadow-xs">
          Etapa 3: Cor Principal
        </span>
      </div>

      {/* Main Content */}
      <div className="flex-1 flex flex-col items-center justify-center max-w-md mx-auto w-full text-center py-4">
        <motion.div
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.22 }}
          className="w-full flex flex-col items-center bg-white rounded-3xl p-6 sm:p-7 shadow-xl border-2 border-orange-200 border-t-4 border-t-[#F97316]"
        >
          <div className="inline-flex p-3.5 rounded-2xl mb-4 bg-orange-50 text-[#F97316] border border-orange-200">
            <Palette className="w-8 h-8" />
          </div>

          <h2 className="text-xl sm:text-2xl font-black text-neutral-900 tracking-tight leading-snug mb-2">
            Escolha a Cor Principal
          </h2>

          <p className="text-xs text-neutral-600 leading-relaxed mb-6 max-w-xs">
            Olá <strong className="text-neutral-900">{fullName}</strong>! Escolha a cor principal que dará identidade aos cartões, abas, menus e botões da banca{' '}
            <strong className="text-neutral-900">{shopName}</strong>.
          </p>

          {/* 3 Color Options with Real Visual Swatches */}
          <div className="w-full space-y-3 mb-6 text-left">
            {PRIMARY_COLOR_OPTIONS.map((option) => {
              const isSelected = selectedColor === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  id={`register-color-option-${option.id}`}
                  onClick={() => handleChoose(option.id)}
                  className={`w-full p-4 rounded-2xl border-2 transition-all duration-200 flex items-center justify-between cursor-pointer active:scale-[0.99] ${
                    isSelected
                      ? 'bg-orange-50/80 border-[#F97316] shadow-md ring-2 ring-[#F97316]/20'
                      : 'bg-neutral-50/90 border-neutral-200/90 hover:border-[#F97316]/60 hover:bg-orange-50/30 shadow-2xs'
                  }`}
                >
                  <div className="flex items-center space-x-3.5 min-w-0">
                    {/* Real Color Sample Swatch */}
                    <div
                      className="w-12 h-12 rounded-2xl shrink-0 flex items-center justify-center shadow-md border-2 border-white ring-1 ring-black/15 transition-transform"
                      style={{ backgroundColor: option.hex }}
                    >
                      {isSelected && (
                        <Check
                          className="w-6 h-6 stroke-[3]"
                          style={{ color: option.textOnPrimary }}
                        />
                      )}
                    </div>

                    <div className="min-w-0">
                      <div className="flex items-center flex-wrap gap-1.5">
                        <span className="text-sm font-black text-neutral-900">
                          {option.label}
                        </span>
                        <span className="text-[11px] font-mono font-bold px-2 py-0.5 rounded-md bg-white border border-neutral-200 text-neutral-700">
                          {option.hex}
                        </span>
                        {isSelected && (
                          <span className="text-[9px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full bg-[#F97316] text-white">
                            Selecionada
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-neutral-600 mt-1 leading-snug">
                        {option.description}
                      </p>
                    </div>
                  </div>

                  {/* Radio Indicator */}
                  <div
                    className={`w-6 h-6 rounded-full border-2 flex items-center justify-center shrink-0 ml-2 transition-colors ${
                      isSelected
                        ? 'bg-[#F97316] border-[#F97316]'
                        : 'border-neutral-300 bg-white'
                    }`}
                  >
                    {isSelected && (
                      <div className="w-2.5 h-2.5 rounded-full bg-white" />
                    )}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Live Preview Banner */}
          <div className="w-full p-3.5 rounded-2xl bg-orange-50/60 border border-orange-200 mb-6 flex items-center justify-between text-left">
            <div className="flex items-center space-x-2.5">
              <Sparkles className="w-4 h-4 shrink-0 text-[#F97316]" />
              <div>
                <p className="text-[10px] font-black uppercase tracking-wider text-neutral-500">
                  Pré-visualização Ativa
                </p>
                <p className="text-xs font-bold text-neutral-900">
                  Cor {activeOption.label} ({activeOption.hex})
                </p>
              </div>
            </div>
            <span
              className="px-3 py-1.5 rounded-xl text-[11px] font-black shadow-xs border-2 border-white"
              style={{
                backgroundColor: activeOption.hex,
                color: activeOption.textOnPrimary,
              }}
            >
              {activeOption.hex}
            </span>
          </div>

          {/* Continue Button */}
          <button
            id="color-step-continue-btn"
            type="button"
            onClick={() => onContinue(selectedColor)}
            className="w-full bg-[#F97316] hover:bg-[#EA580C] text-white font-black py-4 px-4 rounded-xl shadow-lg transition-all cursor-pointer flex items-center justify-center space-x-2 text-sm active:scale-98"
          >
            <span>Continuar com {activeOption.label}</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </motion.div>
      </div>

      {/* Footer */}
      <div className="mt-6 text-center text-[11px] text-neutral-700 font-bold">
        Poderá alterar a cor principal e o tema a qualquer momento nas Configurações.
      </div>
    </div>
  );
}
