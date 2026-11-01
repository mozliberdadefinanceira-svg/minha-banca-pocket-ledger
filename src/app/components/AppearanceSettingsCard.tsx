import { useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Palette, Sun, Moon, Monitor, Check, ChevronDown, ChevronUp } from 'lucide-react';
import PortalModal from './PortalModal';
import {
  PRIMARY_COLOR_OPTIONS,
  THEME_OPTIONS,
  PrimaryColorId,
  ThemeMode,
  resolveEffectiveUserAppearance,
  getPrimaryColorOption,
  saveUserAppearancePreferences,
} from '../services/appearanceService';
import { triggerProcessing } from '../lib/processing';

interface AppearanceSettingsCardProps {
  user: any;
  onUserUpdate: (updatedUser: any) => void;
  isDesktop?: boolean;
}

export default function AppearanceSettingsCard({
  user,
  onUserUpdate,
  isDesktop = false,
}: AppearanceSettingsCardProps) {
  const currentPrefs = resolveEffectiveUserAppearance(user);
  const activeColorOption = getPrimaryColorOption(currentPrefs.primaryColor);
  const activeThemeOption =
    THEME_OPTIONS.find((t) => t.id === currentPrefs.theme) || THEME_OPTIONS[0];

  const [isColorExpanded, setIsColorExpanded] = useState(true);
  const [isThemeExpanded, setIsThemeExpanded] = useState(true);
  const [pendingColor, setPendingColor] = useState<PrimaryColorId | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const pendingColorOption = pendingColor ? getPrimaryColorOption(pendingColor) : null;

  const handleSelectColorCandidate = (colorId: PrimaryColorId) => {
    if (colorId === currentPrefs.primaryColor) return;
    setPendingColor(colorId);
  };

  const handleConfirmColorChange = async () => {
    if (!pendingColor || isSaving) return;
    setIsSaving(true);
    try {
      await saveUserAppearancePreferences(
        user,
        { primaryColor: pendingColor },
        onUserUpdate
      );
      setPendingColor(null);
      triggerProcessing('Cor principal atualizada com sucesso!', 1800, 'success');
    } catch (e) {
      console.error('Error saving primary color:', e);
    } finally {
      setIsSaving(false);
    }
  };

  const handleSelectTheme = async (themeId: ThemeMode) => {
    if (themeId === currentPrefs.theme || isSaving) return;
    setIsSaving(true);
    try {
      await saveUserAppearancePreferences(
        user,
        { theme: themeId },
        onUserUpdate
      );
      triggerProcessing('Tema atualizado com sucesso!', 1800, 'success');
    } catch (e) {
      console.error('Error saving theme:', e);
    } finally {
      setIsSaving(false);
    }
  };

  const getThemeIcon = (themeId: ThemeMode) => {
    if (themeId === 'light') return Sun;
    if (themeId === 'dark') return Moon;
    return Monitor;
  };

  return (
    <>
      {/* CARD 1: COR PRINCIPAL */}
      <div
        id="settings-primary-color-card"
        className={`bg-white rounded-2xl border border-neutral-200 ${
          isDesktop ? 'p-6' : 'p-5'
        } shadow-xs space-y-4`}
      >
        <div
          onClick={() => setIsColorExpanded((prev) => !prev)}
          className="flex items-center justify-between cursor-pointer select-none border-b border-neutral-100 pb-3"
        >
          <div className="flex items-center space-x-2.5">
            <div className="p-2 rounded-xl flex items-center justify-center shrink-0 bg-orange-50 text-[#F97316] border border-orange-200">
              <Palette className="w-4.5 h-4.5" />
            </div>
            <div>
              <h3
                className={`${
                  isDesktop ? 'text-sm' : 'text-xs'
                } font-black text-neutral-800 uppercase tracking-wider flex items-center gap-2`}
              >
                <span>Cor principal</span>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-orange-50 text-[#F97316] border border-orange-200">
                  <span
                    className="w-2.5 h-2.5 rounded-full inline-block border border-white shadow-2xs"
                    style={{ backgroundColor: activeColorOption.hex }}
                  />
                  {activeColorOption.label}
                </span>
              </h3>
              <p className="text-[11px] text-neutral-500 mt-0.5">
                Escolha a cor principal aplicada aos cartões, abas, menus e botões desta conta.
              </p>
            </div>
          </div>

          <button
            type="button"
            className="p-1.5 rounded-lg bg-orange-50/70 text-[#F97316] border border-orange-200/80 hover:bg-orange-100 transition-colors cursor-pointer"
            aria-label="Alternar opções de cor principal"
          >
            {isColorExpanded ? (
              <ChevronUp className="w-4 h-4" />
            ) : (
              <ChevronDown className="w-4 h-4" />
            )}
          </button>
        </div>

        <AnimatePresence initial={false}>
          {isColorExpanded && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.18 }}
              className="overflow-hidden"
            >
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                {PRIMARY_COLOR_OPTIONS.map((option) => {
                  const isSelected = currentPrefs.primaryColor === option.id;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      id={`settings-color-option-${option.id}`}
                      onClick={() => handleSelectColorCandidate(option.id)}
                      className={`p-3.5 rounded-2xl border-2 text-left transition-all flex items-center justify-between cursor-pointer active:scale-[0.98] ${
                        isSelected
                          ? 'bg-orange-50/80 border-[#F97316] shadow-sm ring-1 ring-[#F97316]/25'
                          : 'bg-neutral-50/90 border-neutral-200/90 hover:border-[#F97316]/60 hover:bg-orange-50/35 shadow-2xs'
                      }`}
                    >
                      <div className="flex items-center space-x-3 min-w-0">
                        <div
                          className="w-10 h-10 rounded-xl shrink-0 flex items-center justify-center shadow-sm border-2 border-white ring-1 ring-black/15"
                          style={{ backgroundColor: option.hex }}
                        >
                          {isSelected && (
                            <Check
                              className="w-5 h-5 stroke-[3]"
                              style={{ color: option.textOnPrimary }}
                            />
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center space-x-1.5">
                            <span className="text-xs font-black text-neutral-800">
                              {option.label}
                            </span>
                            {isSelected && (
                              <span className="text-[9px] font-black uppercase px-1.5 py-0.5 rounded-md bg-[#F97316] text-white">
                                Atual
                              </span>
                            )}
                          </div>
                          <span className="text-[10px] font-mono font-bold text-neutral-500 block mt-0.5">
                            {option.hex}
                          </span>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* CARD 2: TEMA (CLARO, ESCURO, AUTOMÁTICO) */}
      <div
        id="settings-theme-card"
        className={`bg-white rounded-2xl border border-neutral-200 ${
          isDesktop ? 'p-6' : 'p-5'
        } shadow-xs space-y-4`}
      >
        <div
          onClick={() => setIsThemeExpanded((prev) => !prev)}
          className="flex items-center justify-between cursor-pointer select-none border-b border-neutral-100 pb-3"
        >
          <div className="flex items-center space-x-2.5">
            <div className="p-2 rounded-xl flex items-center justify-center shrink-0 bg-orange-50 text-[#F97316] border border-orange-200">
              {currentPrefs.theme === 'dark' ? (
                <Moon className="w-4.5 h-4.5" />
              ) : currentPrefs.theme === 'system' ? (
                <Monitor className="w-4.5 h-4.5" />
              ) : (
                <Sun className="w-4.5 h-4.5" />
              )}
            </div>
            <div>
              <h3
                className={`${
                  isDesktop ? 'text-sm' : 'text-xs'
                } font-black text-neutral-800 uppercase tracking-wider flex items-center gap-2`}
              >
                <span>Tema</span>
                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-orange-50 text-[#F97316] border border-orange-200">
                  {activeThemeOption.label}
                </span>
              </h3>
              <p className="text-[11px] text-neutral-500 mt-0.5">
                Escolha entre o modo claro, modo escuro ou automático conforme o dispositivo.
              </p>
            </div>
          </div>

          <button
            type="button"
            className="p-1.5 rounded-lg bg-orange-50/70 text-[#F97316] border border-orange-200/80 hover:bg-orange-100 transition-colors cursor-pointer"
            aria-label="Alternar opções de tema"
          >
            {isThemeExpanded ? (
              <ChevronUp className="w-4 h-4" />
            ) : (
              <ChevronDown className="w-4 h-4" />
            )}
          </button>
        </div>

        <AnimatePresence initial={false}>
          {isThemeExpanded && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.18 }}
              className="overflow-hidden"
            >
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                {THEME_OPTIONS.map((option) => {
                  const isSelected = currentPrefs.theme === option.id;
                  const Icon = getThemeIcon(option.id);
                  return (
                    <button
                      key={option.id}
                      type="button"
                      id={`settings-theme-option-${option.id}`}
                      onClick={() => handleSelectTheme(option.id)}
                      className={`p-3.5 rounded-2xl border-2 text-left transition-all flex items-start space-x-3 cursor-pointer active:scale-[0.98] ${
                        isSelected
                          ? 'bg-orange-50/80 border-[#F97316] shadow-sm ring-1 ring-[#F97316]/25'
                          : 'bg-neutral-50/90 border-neutral-200/90 hover:border-[#F97316]/60 hover:bg-orange-50/35 shadow-2xs'
                      }`}
                    >
                      <div
                        className={`w-10 h-10 rounded-xl shrink-0 flex items-center justify-center transition-colors ${
                          isSelected
                            ? 'bg-[#F97316] text-white shadow-xs'
                            : 'bg-orange-50 text-[#F97316] border border-orange-200'
                        }`}
                      >
                        <Icon className="w-5 h-5" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-black text-neutral-800">
                            {option.label}
                          </span>
                          {isSelected && (
                            <Check className="w-4 h-4 stroke-[3] shrink-0 text-[#F97316]" />
                          )}
                        </div>
                        <p className="text-[10px] text-neutral-500 leading-snug mt-1">
                          {option.description}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* CONFIRMATION MODAL: "Aplicar esta cor?" */}
      <AnimatePresence>
        {pendingColorOption && (
          <PortalModal>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-neutral-950/60 backdrop-blur-xs flex items-center justify-center p-4 z-55"
              onClick={() => !isSaving && setPendingColor(null)}
            >
              <motion.div
                initial={{ opacity: 0, scale: 0.95, y: 8 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.95, y: 8 }}
                transition={{ duration: 0.15 }}
                onClick={(e) => e.stopPropagation()}
                id="confirm-primary-color-modal"
                className="bg-white rounded-2xl max-w-sm w-full p-6 shadow-2xl border-2 border-orange-200 border-t-4 border-t-[#F97316] flex flex-col items-center text-center"
              >
                <div
                  className="w-14 h-14 rounded-2xl flex items-center justify-center mb-4 shadow-md border-2 border-white ring-1 ring-black/15"
                  style={{ backgroundColor: pendingColorOption.hex }}
                >
                  <Palette
                    className="w-7 h-7"
                    style={{ color: pendingColorOption.textOnPrimary }}
                  />
                </div>

                <h3 className="text-base font-black text-neutral-900 mb-1">
                  Aplicar esta cor?
                </h3>
                <p className="text-xs text-neutral-600 font-medium leading-relaxed mb-5">
                  A cor principal{' '}
                  <strong className="text-neutral-900">
                    {pendingColorOption.label} ({pendingColorOption.hex})
                  </strong>{' '}
                  será aplicada imediatamente aos cartões, menus, abas e botões desta conta.
                </p>

                <div className="flex w-full space-x-2.5">
                  <button
                    type="button"
                    id="cancel-primary-color-btn"
                    disabled={isSaving}
                    onClick={() => setPendingColor(null)}
                    className="flex-1 py-3 border border-neutral-200 bg-neutral-50 rounded-xl text-xs font-black text-neutral-700 hover:bg-neutral-100 transition-all cursor-pointer active:scale-98"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    id="confirm-primary-color-btn"
                    disabled={isSaving}
                    onClick={handleConfirmColorChange}
                    style={{
                      backgroundColor: pendingColorOption.hex,
                      color: pendingColorOption.textOnPrimary,
                    }}
                    className="flex-1 py-3 rounded-xl text-xs font-black transition-all shadow-md hover:opacity-95 cursor-pointer active:scale-98 flex items-center justify-center space-x-1.5 border border-black/10"
                  >
                    <Check className="w-4 h-4 stroke-[3]" />
                    <span>{isSaving ? 'A aplicar...' : 'Confirmar'}</span>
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
