import React, { useState } from "react";
import { motion } from "motion/react";
import { Camera, ArrowRight, UserCheck, ChevronLeft, Upload } from "lucide-react";
import { resizeImage } from "../lib/imageUtils";

interface ProfilePhotoStepProps {
  fullName: string;
  shopName: string;
  avatarPhoto?: string;
  onSavePhoto: (photo: string) => void;
  onSkip: () => void;
  onBack: () => void;
}

export default function ProfilePhotoStep({
  fullName,
  shopName,
  avatarPhoto: initialPhoto = "",
  onSavePhoto,
  onSkip,
  onBack,
}: ProfilePhotoStepProps) {
  const [photo, setPhoto] = useState<string>(initialPhoto);
  const [isCompressing, setIsCompressing] = useState(false);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith("image/")) {
      alert("Por favor, selecione um ficheiro de imagem válido.");
      return;
    }

    try {
      setIsCompressing(true);
      const reader = new FileReader();
      reader.onload = async (event) => {
        const base64 = event.target?.result as string;
        const compressed = await resizeImage(base64, 250, 250, 0.8);
        setPhoto(compressed);
        setIsCompressing(false);
      };
      reader.readAsDataURL(file);
    } catch (err) {
      console.error("Error processing photo:", err);
      setIsCompressing(false);
    }
  };

  return (
    <div
      id="profile-photo-step-root"
      className="min-h-screen bg-[#F3EDE2] flex flex-col justify-between px-6 py-8 overflow-y-auto"
    >
      {/* Header */}
      <div className="flex items-center justify-between mb-4">
        <button
          id="photo-step-back-btn"
          onClick={onBack}
          className="p-2 rounded-xl hover:bg-neutral-100 transition-colors cursor-pointer text-neutral-600 flex items-center space-x-1"
        >
          <ChevronLeft className="w-5 h-5 text-neutral-800" />
          <span className="text-xs font-bold text-neutral-600">Voltar</span>
        </button>
        <span className="text-xs font-extrabold text-[#F97316] bg-orange-50 px-3 py-1 rounded-full border border-orange-100">
          Etapa 2: Fotografia
        </span>
      </div>

      {/* Main Content */}
      <div className="flex-1 flex flex-col items-center justify-center max-w-sm mx-auto w-full text-center py-4">
        <motion.div
          initial={{ opacity: 0, scale: 0.9 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.25 }}
          className="w-full flex flex-col items-center"
        >
          <div className="inline-flex p-3 bg-orange-50 rounded-2xl mb-4 text-[#F97316]">
            <Camera className="w-8 h-8" />
          </div>

          <h2 className="text-2xl font-black text-neutral-800 tracking-tight leading-snug mb-2">
            Adicionar Fotografia de Perfil
          </h2>

          <p className="text-xs text-neutral-500 leading-relaxed mb-8 max-w-xs">
            Olá <strong className="text-neutral-800">{fullName}</strong>! Adicione uma foto para
            personalizar o perfil do seu negócio{" "}
            <strong className="text-[#F97316]">{shopName}</strong>.
          </p>

          {/* Avatar Container */}
          <div className="relative mb-8 group">
            <label htmlFor="photo-upload-input" className="cursor-pointer block relative">
              {photo ? (
                <div className="relative">
                  <img
                    src={photo}
                    alt="Preview de perfil"
                    className="w-32 h-32 rounded-full object-cover border-4 border-[#F97316] shadow-xl group-hover:opacity-90 transition-opacity"
                  />
                  <div className="absolute inset-0 bg-black/20 rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                    <Upload className="w-8 h-8 text-white drop-shadow-md" />
                  </div>
                </div>
              ) : (
                <div className="w-32 h-32 rounded-full bg-gradient-to-tr from-neutral-100 to-neutral-200 border-4 border-dashed border-neutral-300 flex flex-col items-center justify-center text-neutral-400 group-hover:border-[#F97316] group-hover:text-[#F97316] transition-all shadow-inner">
                  <UserCheck className="w-12 h-12 mb-1 opacity-60" />
                  <span className="text-[10px] font-bold uppercase tracking-wider">Escolher</span>
                </div>
              )}

              {/* Floating Camera Badge */}
              <div className="absolute bottom-0 right-0 bg-[#F97316] text-white p-2.5 rounded-full shadow-lg border-2 border-white group-hover:scale-110 transition-transform">
                <Camera className="w-4 h-4" />
              </div>
            </label>

            <input
              id="photo-upload-input"
              type="file"
              accept="image/*"
              onChange={handleFileChange}
              className="hidden"
            />
          </div>

          {isCompressing && (
            <p className="text-xs text-[#F97316] font-bold animate-pulse mb-4">
              A otimizar fotografia...
            </p>
          )}

          {/* Action Buttons */}
          <div className="w-full space-y-3">
            <label
              htmlFor="photo-upload-input"
              className="w-full bg-neutral-100 hover:bg-neutral-200 text-neutral-800 font-bold py-3.5 px-4 rounded-xl shadow-xs transition-all cursor-pointer flex items-center justify-center space-x-2 text-xs"
            >
              <Upload className="w-4 h-4 text-neutral-600" />
              <span>{photo ? "Alterar Fotografia" : "Escolher Fotografia"}</span>
            </label>

            {photo ? (
              <button
                id="photo-continue-btn"
                onClick={() => onSavePhoto(photo)}
                className="w-full bg-[#F97316] hover:bg-[#ea580c] text-white font-black py-3.5 px-4 rounded-xl shadow-lg transition-all cursor-pointer flex items-center justify-center space-x-2 text-xs active:scale-98"
              >
                <span>Continuar com esta Fotografia</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            ) : (
              <button
                id="photo-skip-btn"
                onClick={onSkip}
                className="w-full text-xs font-bold text-neutral-400 hover:text-neutral-600 py-3 transition-colors cursor-pointer"
              >
                Pular por agora (Continuar sem foto)
              </button>
            )}
          </div>
        </motion.div>
      </div>

      {/* Footer */}
      <div className="mt-6 text-center text-[10px] text-neutral-400 font-medium">
        Poderá alterar a sua foto de perfil a qualquer momento nas Configurações.
      </div>
    </div>
  );
}
