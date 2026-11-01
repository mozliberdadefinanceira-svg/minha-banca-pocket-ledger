import React, { useState } from 'react';
import { Play, Tv, Maximize2 } from 'lucide-react';
import { PRESENTATION_VIDEO_ID } from '../services/videoPresentationService';

interface RegistrationVideoSectionProps {
  onOpenFullModal?: () => void;
}

export const RegistrationVideoSection: React.FC<RegistrationVideoSectionProps> = ({
  onOpenFullModal
}) => {
  const [isPlaying, setIsPlaying] = useState(false);

  return (
    <div className="w-full bg-neutral-900/80 backdrop-blur-xl border border-white/10 rounded-3xl p-4 shadow-2xl text-white space-y-3 transition-all">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center space-x-2">
          <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-[#F97316] to-[#EA580C] flex items-center justify-center text-white shrink-0 shadow-xs border border-orange-400/20">
            <Tv className="w-3.5 h-3.5" />
          </div>
          <div>
            <h4 className="text-xs font-black tracking-tight text-white leading-none">
              Vídeo de Apresentação
            </h4>
            <p className="text-[10px] text-neutral-300/80 mt-0.5">
              Conheça o Minha Banca antes de começar
            </p>
          </div>
        </div>

        {onOpenFullModal && (
          <button
            type="button"
            onClick={onOpenFullModal}
            className="flex items-center gap-1 text-[10px] font-bold text-orange-300 hover:text-white bg-white/10 hover:bg-white/20 border border-white/10 px-2.5 py-1 rounded-full transition-all cursor-pointer backdrop-blur-md"
          >
            <Maximize2 className="w-3 h-3" />
            <span>Expandir</span>
          </button>
        )}
      </div>

      {/* Embedded 9:16 Video Frame */}
      <div className="relative w-full aspect-[9/16] max-h-[360px] mx-auto rounded-2xl overflow-hidden bg-neutral-950 border border-white/10 shadow-inner group">
        {!isPlaying ? (
          <div 
            onClick={() => setIsPlaying(true)}
            className="relative w-full h-full cursor-pointer flex flex-col items-center justify-center overflow-hidden"
          >
            <img
              src={`https://img.youtube.com/vi/${PRESENTATION_VIDEO_ID}/hqdefault.jpg`}
              alt="Minha Banca Tutorial"
              className="absolute inset-0 w-full h-full object-cover opacity-70 group-hover:opacity-85 transition-opacity duration-300"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/40 to-black/30 backdrop-blur-[1px]" />

            <div className="relative z-10 w-14 h-14 rounded-full bg-[#F97316] text-white flex items-center justify-center shadow-xl shadow-orange-950/50 border border-orange-300/30 group-hover:scale-110 transition-transform duration-300">
              <Play className="w-6 h-6 fill-white ml-0.5" />
            </div>

            <div className="relative z-10 mt-3 text-center px-3">
              <span className="bg-black/70 text-white text-[10px] font-mono px-2.5 py-0.5 rounded-full border border-white/20 font-bold backdrop-blur-md shadow-md">
                Toque para assistir (~10 min)
              </span>
            </div>
          </div>
        ) : (
          <iframe
            src={`https://www.youtube-nocookie.com/embed/${PRESENTATION_VIDEO_ID}?autoplay=1&controls=1&modestbranding=1&rel=0&showinfo=0&iv_load_policy=3&playsinline=1`}
            title="Vídeo de Apresentação do Minha Banca"
            allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
            className="w-full h-full object-cover border-0"
          />
        )}
      </div>

      {/* Footer Info */}
      <div className="text-center pt-1">
        <p className="text-[10px] text-neutral-400">
          Assista ao tutorial diretamente na aplicação para aprender o funcionamento do Minha Banca.
        </p>
      </div>
    </div>
  );
};

export default RegistrationVideoSection;
