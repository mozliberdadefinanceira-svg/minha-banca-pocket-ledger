import React, { useState } from "react";
import { Play, RotateCcw, X, CheckSquare, Square, Tv } from "lucide-react";
import { User } from "../types";
import { VideoPlayerCore } from "./VideoPlayerCore";
import {
  updateUserVideoState,
  formatVideoTime,
  PRESENTATION_VIDEO_ID,
} from "../services/videoPresentationService";

interface PresentationVideoModalProps {
  user: User | null;
  isOpen: boolean;
  onClose: () => void;
  onUserUpdate?: (updatedUser: User) => void;
  initialMode?: "intro" | "player";
}

export const PresentationVideoModal: React.FC<PresentationVideoModalProps> = ({
  user,
  isOpen,
  onClose,
  onUserUpdate,
  initialMode = "intro",
}) => {
  if (!isOpen) return null;

  const videoState = user?.videoPresentationState || {
    videoId: PRESENTATION_VIDEO_ID,
    started: false,
    progressSeconds: 0,
    durationSeconds: 600,
    completed: false,
    watched: false,
  };

  const savedProgress = Math.floor(videoState.progressSeconds || 0);
  const isWatched = Boolean(videoState.watched);
  const hasSavedProgress = savedProgress > 5;

  const [mode, setMode] = useState<"intro" | "player">(initialMode);
  const [startSec, setStartSec] = useState<number>(savedProgress);

  const handleStartWatching = (fromBeginning = false) => {
    const targetSec = fromBeginning ? 0 : savedProgress;
    setStartSec(targetSec);
    setMode("player");

    // Update started state
    if (user) {
      updateUserVideoState(
        user,
        {
          started: true,
          progressSeconds: targetSec,
          lastViewedAt: Date.now(),
        },
        onUserUpdate,
      );
    }
  };

  const handleWatchLater = () => {
    onClose();
  };

  const handleProgressUpdate = (curSec: number, durSec: number) => {
    if (!user) return;
    const cleanCur = Math.floor(curSec || 0);
    const cleanDur = Math.floor(durSec || 600);

    // Save progress periodically
    updateUserVideoState(
      user,
      {
        started: true,
        progressSeconds: cleanCur,
        durationSeconds: cleanDur,
        completed: cleanCur >= cleanDur - 10 ? true : videoState.completed,
        lastViewedAt: Date.now(),
      },
      onUserUpdate,
    );
  };

  const handleToggleWatched = (newWatched: boolean) => {
    if (!user) return;
    updateUserVideoState(
      user,
      {
        watched: newWatched,
        completed: newWatched ? true : videoState.completed,
        watchedAt: newWatched ? new Date().toISOString() : undefined,
        lastViewedAt: Date.now(),
      },
      onUserUpdate,
    );
  };

  const handleVideoEnded = () => {
    if (!user) return;
    updateUserVideoState(
      user,
      {
        completed: true,
        watched: true,
        watchedAt: new Date().toISOString(),
        lastViewedAt: Date.now(),
      },
      onUserUpdate,
    );
  };

  return (
    <div className="fixed inset-0 z-[9990] flex items-center justify-center p-3 sm:p-6 bg-neutral-950/75 backdrop-blur-sm animate-fade-in">
      {/* Glassmorphism Card Container */}
      <div className="relative w-full max-w-md bg-neutral-900/80 backdrop-blur-2xl border border-white/12 rounded-3xl shadow-[0_25px_60px_-15px_rgba(0,0,0,0.7)] overflow-hidden flex flex-col max-h-[92vh] transition-all">
        {/* Subtle Ambient Gradient Accents */}
        <div className="absolute -top-24 -left-24 w-48 h-48 bg-orange-500/15 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute -bottom-24 -right-24 w-48 h-48 bg-amber-500/10 rounded-full blur-3xl pointer-events-none" />

        {/* Glass Header Bar */}
        <div className="relative z-10 flex items-center justify-between p-4 border-b border-white/10 bg-white/5 backdrop-blur-md text-white shrink-0">
          <div className="flex items-center space-x-2.5">
            <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-[#F97316] to-[#EA580C] flex items-center justify-center text-white shrink-0 shadow-md border border-orange-400/20">
              <Tv className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-black tracking-tight text-white leading-tight">
                Minha Banca • Apresentação
              </h3>
              <p className="text-[11px] text-neutral-300/80">Tutorial completo do sistema</p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 border border-white/10 text-neutral-300 hover:text-white flex items-center justify-center transition-all cursor-pointer backdrop-blur-md active:scale-95"
            title="Fechar"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Modal Content */}
        <div className="relative z-10 p-4 sm:p-6 overflow-y-auto flex-1 flex flex-col items-center justify-center text-center space-y-5">
          {mode === "intro" ? (
            <div className="w-full space-y-5 my-auto">
              {/* Preview Thumbnail Glass Card */}
              <div
                onClick={() => handleStartWatching(false)}
                className="group relative w-full aspect-[9/16] max-h-[310px] mx-auto rounded-2xl overflow-hidden bg-neutral-950/80 border border-white/10 shadow-2xl cursor-pointer flex flex-col items-center justify-center transition-all duration-300 hover:scale-[1.015] hover:border-white/25"
              >
                <img
                  src={`https://img.youtube.com/vi/${PRESENTATION_VIDEO_ID}/hqdefault.jpg`}
                  alt="Minha Banca Vídeo de Apresentação"
                  className="absolute inset-0 w-full h-full object-cover opacity-65 group-hover:opacity-80 transition-opacity duration-300"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/40 to-black/30 backdrop-blur-[1px]" />

                {/* Big Glass Play Button */}
                <div className="relative z-10 w-16 h-16 rounded-full bg-[#F97316] text-white flex items-center justify-center shadow-xl shadow-orange-950/50 border border-orange-300/30 group-hover:scale-110 transition-transform duration-300">
                  <Play className="w-7 h-7 fill-white ml-1" />
                </div>

                <div className="relative z-10 mt-3 px-4 text-center">
                  <span className="bg-black/60 text-white text-[11px] font-mono px-3 py-1 rounded-full border border-white/20 backdrop-blur-md font-bold shadow-lg">
                    Vídeo Oficial ~ 10 min
                  </span>
                </div>
              </div>

              {/* Title & Description */}
              <div className="space-y-1.5">
                <h2 className="text-lg font-black text-white leading-snug tracking-tight">
                  Conheça o Minha Banca em 10 Minutos
                </h2>
                <p className="text-xs text-neutral-300/90 leading-relaxed max-w-xs mx-auto">
                  Assista à apresentação para aprender a gerir vendas, dívidas, estoque e relatórios
                  com facilidade.
                </p>
              </div>

              {/* Saved Progress Glass Badge */}
              {hasSavedProgress && (
                <div className="bg-orange-500/15 border border-orange-500/30 text-orange-300 p-3 rounded-2xl text-xs flex items-center justify-between font-medium backdrop-blur-md shadow-xs">
                  <span>
                    Progresso guardado:{" "}
                    <strong className="font-mono text-white">
                      {formatVideoTime(savedProgress)}
                    </strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => handleStartWatching(true)}
                    className="flex items-center gap-1 text-[11px] text-orange-300 hover:text-white font-bold underline cursor-pointer transition-colors"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Recomeçar</span>
                  </button>
                </div>
              )}

              {/* Actions */}
              <div className="space-y-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => handleStartWatching(false)}
                  className="w-full py-3.5 px-4 rounded-xl font-bold text-sm text-white bg-gradient-to-r from-[#F97316] to-[#EA580C] hover:from-[#EA580C] hover:to-[#C2410C] shadow-lg shadow-orange-950/40 border border-orange-400/30 transition-all flex items-center justify-center gap-2 cursor-pointer active:scale-98"
                >
                  <Play className="w-4 h-4 fill-white" />
                  <span>{hasSavedProgress ? "Continuar assistindo" : "Assistir agora"}</span>
                </button>

                <button
                  type="button"
                  onClick={handleWatchLater}
                  className="w-full py-3 px-4 rounded-xl font-bold text-xs text-neutral-300 hover:text-white bg-white/5 hover:bg-white/10 border border-white/10 backdrop-blur-md transition-all cursor-pointer active:scale-98"
                >
                  Assistir mais tarde
                </button>
              </div>
            </div>
          ) : (
            <div className="w-full flex flex-col items-center my-auto space-y-4">
              {/* Embedded Player */}
              <VideoPlayerCore
                initialProgressSeconds={startSec}
                watched={isWatched}
                onProgressUpdate={handleProgressUpdate}
                onVideoEnded={handleVideoEnded}
                onToggleWatched={handleToggleWatched}
                autoPlay={true}
              />

              {/* Bottom Options inside Modal */}
              <div className="w-full max-w-[360px] flex items-center justify-between gap-2 pt-3 border-t border-white/10 text-xs">
                <button
                  type="button"
                  onClick={() => handleToggleWatched(!isWatched)}
                  className="flex items-center gap-2 font-bold text-neutral-300 hover:text-white transition-colors cursor-pointer select-none"
                >
                  {isWatched ? (
                    <CheckSquare className="w-4 h-4 text-emerald-400 fill-emerald-500/20" />
                  ) : (
                    <Square className="w-4 h-4 text-neutral-500" />
                  )}
                  <span
                    className={isWatched ? "text-emerald-400 font-extrabold" : "text-neutral-300"}
                  >
                    Já assisti este vídeo
                  </span>
                </button>

                <button
                  type="button"
                  onClick={handleWatchLater}
                  className="text-neutral-400 hover:text-white font-bold text-xs hover:underline cursor-pointer"
                >
                  Fechar
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default PresentationVideoModal;
