import React, { useEffect, useRef, useState } from "react";
import { RotateCcw, Maximize2, Minimize2, CheckSquare, Square } from "lucide-react";
import { PRESENTATION_VIDEO_ID, formatVideoTime } from "../services/videoPresentationService";

declare global {
  interface Window {
    YT: any;
    onYouTubeIframeAPIReady: any;
  }
}

interface VideoPlayerCoreProps {
  initialProgressSeconds?: number;
  watched?: boolean;
  onProgressUpdate?: (currentTime: number, duration: number) => void;
  onVideoEnded?: () => void;
  onToggleWatched?: (watched: boolean) => void;
  autoPlay?: boolean;
}

export const VideoPlayerCore: React.FC<VideoPlayerCoreProps> = ({
  initialProgressSeconds = 0,
  watched = false,
  onProgressUpdate,
  onVideoEnded,
  onToggleWatched,
  autoPlay = true,
}) => {
  const playerRef = useRef<any>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const intervalRef = useRef<any>(null);

  const [currentTime, setCurrentTime] = useState<number>(initialProgressSeconds);
  const [duration, setDuration] = useState<number>(600); // default ~10 min
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [hasResumed, setHasResumed] = useState<boolean>(initialProgressSeconds > 5);

  // Initialize YT API
  useEffect(() => {
    let mounted = true;

    const initPlayer = () => {
      if (!iframeRef.current || !window.YT || !window.YT.Player) return;
      try {
        if (playerRef.current) {
          playerRef.current.destroy();
        }

        const startSec = Math.floor(initialProgressSeconds || 0);

        playerRef.current = new window.YT.Player(iframeRef.current, {
          events: {
            onReady: (event: any) => {
              if (!mounted) return;
              const dur = event.target.getDuration();
              if (dur && dur > 0) setDuration(dur);

              if (startSec > 5) {
                event.target.seekTo(startSec, true);
              }
              if (autoPlay) {
                try {
                  event.target.playVideo();
                } catch (e) {}
              }
            },
            onStateChange: (event: any) => {
              if (!mounted) return;
              // 1 = PLAYING, 2 = PAUSED, 0 = ENDED
              if (event.data === 1) {
                startTracking();
              } else {
                stopTracking();
                if (event.data === 0) {
                  // Video Ended
                  if (onVideoEnded) onVideoEnded();
                }
              }
            },
          },
        });
      } catch (err) {
        console.warn("[VideoPlayerCore] YT Init error:", err);
      }
    };

    // Load API script if needed
    if (window.YT && window.YT.Player) {
      initPlayer();
    } else {
      const existingScript = document.getElementById("yt-iframe-api-script");
      if (!existingScript) {
        const script = document.createElement("script");
        script.id = "yt-iframe-api-script";
        script.src = "https://www.youtube.com/iframe_api";
        document.body.appendChild(script);
      }

      const prevCallback = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = () => {
        if (prevCallback) prevCallback();
        if (mounted) initPlayer();
      };
    }

    return () => {
      mounted = false;
      stopTracking();
      if (playerRef.current) {
        try {
          playerRef.current.destroy();
        } catch (e) {}
      }
    };
  }, []);

  const startTracking = () => {
    stopTracking();
    intervalRef.current = setInterval(() => {
      if (playerRef.current && typeof playerRef.current.getCurrentTime === "function") {
        const cur = playerRef.current.getCurrentTime() || 0;
        const dur = playerRef.current.getDuration() || 600;
        setCurrentTime(cur);
        setDuration(dur);
        if (onProgressUpdate) {
          onProgressUpdate(cur, dur);
        }
      }
    }, 1500);
  };

  const stopTracking = () => {
    if (intervalRef.current) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
  };

  const handleRestart = () => {
    setHasResumed(false);
    setCurrentTime(0);
    if (playerRef.current && typeof playerRef.current.seekTo === "function") {
      playerRef.current.seekTo(0, true);
      playerRef.current.playVideo();
    }
  };

  const toggleFullscreen = () => {
    if (!containerRef.current) return;
    if (!document.fullscreenElement) {
      containerRef.current
        .requestFullscreen()
        .then(() => {
          setIsFullscreen(true);
        })
        .catch(() => {
          setIsFullscreen(!isFullscreen);
        });
    } else {
      document
        .exitFullscreen()
        .then(() => {
          setIsFullscreen(false);
        })
        .catch(() => {
          setIsFullscreen(false);
        });
    }
  };

  const initialStartSec = Math.floor(initialProgressSeconds || 0);

  return (
    <div
      ref={containerRef}
      className={`relative bg-black flex flex-col items-center justify-center transition-all ${
        isFullscreen
          ? "fixed inset-0 z-[99999] w-screen h-screen p-2 sm:p-6 bg-neutral-950/98 backdrop-blur-2xl"
          : "w-full max-w-[360px] mx-auto rounded-3xl overflow-hidden shadow-2xl border border-white/12 bg-neutral-900/90 backdrop-blur-xl"
      }`}
    >
      {/* Resumed Banner Header */}
      {hasResumed && initialStartSec > 5 && (
        <div className="w-full bg-orange-600/80 text-white px-3 py-1.5 text-[11px] font-bold flex items-center justify-between z-10 backdrop-blur-md border-b border-white/10">
          <span>Continuando a partir de {formatVideoTime(initialStartSec)}</span>
          <button
            type="button"
            onClick={handleRestart}
            className="flex items-center gap-1 hover:underline text-white font-extrabold cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Recomeçar</span>
          </button>
        </div>
      )}

      {/* 9:16 Vertical Player Frame */}
      <div
        className={`relative w-full overflow-hidden bg-neutral-950 ${
          isFullscreen
            ? "h-[85vh] max-w-[420px] rounded-2xl border border-white/15 shadow-2xl"
            : "aspect-[9/16] min-h-[460px] max-h-[580px]"
        }`}
      >
        <iframe
          ref={iframeRef}
          id="yt-player-iframe"
          src={`https://www.youtube-nocookie.com/embed/${PRESENTATION_VIDEO_ID}?enablejsapi=1&autoplay=${autoPlay ? 1 : 0}&start=${initialStartSec}&controls=1&modestbranding=1&rel=0&showinfo=0&iv_load_policy=3&playsinline=1`}
          title="Vídeo de Apresentação do Minha Banca"
          allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
          className="w-full h-full object-cover border-0"
        />

        {/* Top Overlay Shield: Hides Raw YouTube Logo & Channel Link */}
        <div className="absolute top-0 inset-x-0 h-12 bg-gradient-to-b from-black/85 via-black/40 to-transparent pointer-events-none flex items-center justify-between px-3 text-white backdrop-blur-[1px]">
          <div className="flex items-center gap-2">
            <span className="bg-[#F97316] text-white text-[10px] font-black px-2 py-0.5 rounded-full uppercase tracking-wider shadow-xs">
              Minha Banca
            </span>
            <span className="text-xs font-bold truncate max-w-[180px]">Apresentação Oficial</span>
          </div>
        </div>

        {/* Fullscreen Floating Button */}
        <button
          type="button"
          onClick={toggleFullscreen}
          className="absolute top-3 right-3 z-20 bg-white/10 hover:bg-white/20 text-white p-2 rounded-full border border-white/20 backdrop-blur-md transition-all hover:scale-105 active:scale-95 cursor-pointer shadow-lg"
          title={isFullscreen ? "Sair da Tela Cheia" : "Tela Cheia"}
        >
          {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
        </button>
      </div>

      {/* Player Footer Bar */}
      <div className="w-full bg-neutral-900/80 border-t border-white/10 p-3 flex items-center justify-between gap-2 text-white backdrop-blur-md">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onToggleWatched && onToggleWatched(!watched)}
            className="flex items-center gap-2 text-xs font-bold hover:text-orange-400 transition-colors cursor-pointer select-none"
          >
            {watched ? (
              <CheckSquare className="w-4 h-4 text-emerald-400 fill-emerald-500/20" />
            ) : (
              <Square className="w-4 h-4 text-neutral-400" />
            )}
            <span className={watched ? "text-emerald-400 font-black" : "text-neutral-300"}>
              Já assisti este vídeo
            </span>
          </button>
        </div>

        <div className="text-[11px] font-mono font-bold text-neutral-400">
          {formatVideoTime(currentTime)} / {formatVideoTime(duration)}
        </div>
      </div>
    </div>
  );
};
