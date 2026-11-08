import { useState, useEffect, useRef } from "react";
import { motion, AnimatePresence } from "motion/react";
import { X, Camera, Barcode } from "lucide-react";
import { Html5Qrcode, Html5QrcodeScannerState, Html5QrcodeSupportedFormats } from "html5-qrcode";
import PortalModal from "./PortalModal";

interface BarcodeScannerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onScan: (barcode: string) => void;
  title?: string;
  /** Keep the camera open and report every new code (PDV checkout). */
  continuous?: boolean;
}

export default function BarcodeScannerModal({
  isOpen,
  onClose,
  onScan,
  title = "Leitor de Código de Barras",
  continuous = false,
}: BarcodeScannerModalProps) {
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [isNativeActive, setIsNativeActive] = useState(false);
  const [isScanning, setIsScanning] = useState(false);

  const scannerRef = useRef<Html5Qrcode | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const animationFrameId = useRef<number | null>(null);
  const isScanningRef = useRef(false);

  // Handle Camera initialization and scanning
  useEffect(() => {
    if (!isOpen) {
      setIsScanning(false);
      return;
    }

    isScanningRef.current = true;
    setIsScanning(true);
    let mounted = true;
    let last = { code: "", t: 0 };
    // Returns true when scanning should continue (continuous mode).
    const emitContinuous = (text: string): boolean => {
      if (!continuous) return false;
      const now = Date.now();
      if (text !== last.code || now - last.t > 1500) {
        last = { code: text, t: now };
        if (navigator.vibrate) navigator.vibrate([120]);
        onScan(text);
      } else last.t = now;
      return true;
    };
    setCameraError(null);
    setIsNativeActive(false);

    // 1. Detect if native BarcodeDetector API is supported in this browser
    let hasNativeDetector = false;
    let detectorInstance: any = null;
    try {
      if ("BarcodeDetector" in window) {
        detectorInstance = new (window as any).BarcodeDetector({
          formats: ["ean_13", "ean_8", "upc_a", "upc_e", "code_128", "code_39", "qr_code"],
        });
        hasNativeDetector = !!detectorInstance;
      }
    } catch (e) {
      console.warn(
        "Native BarcodeDetector available but failed to construct, falling back to html5-qrcode:",
        e,
      );
    }

    const startDetectionLoop = (videoElement: HTMLVideoElement, detector: any) => {
      const detectFrame = async () => {
        if (!mounted || !isScanningRef.current || !videoElement) return;
        try {
          // Native detector reads frames directly at up to 60fps with zero latency
          const barcodes = await detector.detect(videoElement);
          if (barcodes && barcodes.length > 0) {
            const decodedText = barcodes[0].rawValue;
            if (decodedText && isScanningRef.current && !emitContinuous(decodedText)) {
              isScanningRef.current = false;
              setIsScanning(false);
              if (navigator.vibrate) navigator.vibrate([200]);
              onScan(decodedText);
              return;
            }
          }
        } catch (e) {
          // Normal during sweep / decoding failures
        }
        if (mounted && isScanningRef.current) {
          animationFrameId.current = requestAnimationFrame(detectFrame);
        }
      };
      animationFrameId.current = requestAnimationFrame(detectFrame);
    };

    const startHtml5QrCodeFallback = async () => {
      if (!mounted) return;
      try {
        const html5QrCode = new Html5Qrcode("reader-container");
        scannerRef.current = html5QrCode;

        const config = {
          fps: 15,
          qrbox: { width: 260, height: 160 },
          formatsToSupport: [
            Html5QrcodeSupportedFormats.EAN_13,
            Html5QrcodeSupportedFormats.EAN_8,
            Html5QrcodeSupportedFormats.UPC_A,
            Html5QrcodeSupportedFormats.UPC_E,
            Html5QrcodeSupportedFormats.CODE_128,
            Html5QrcodeSupportedFormats.CODE_39,
            Html5QrcodeSupportedFormats.QR_CODE,
          ],
        };

        await html5QrCode.start(
          { facingMode: "environment" },
          config,
          (decodedText) => {
            if (isScanningRef.current && !emitContinuous(decodedText)) {
              isScanningRef.current = false;
              setIsScanning(false);
              if (navigator.vibrate) navigator.vibrate([200]);
              onScan(decodedText);
            }
          },
          () => {}, // silent scanning frame errors
        );
      } catch (err: any) {
        console.warn("html5QrCode environment camera failed, trying fallback to any camera:", err);
        if (!mounted) return;
        try {
          const cameras = await Html5Qrcode.getCameras();
          if (cameras && cameras.length > 0) {
            // Pick back/last camera
            const lastCameraId = cameras[cameras.length - 1].id;
            await scannerRef.current?.start(
              lastCameraId,
              { fps: 15, qrbox: { width: 260, height: 160 } },
              (decodedText) => {
                if (isScanningRef.current && !emitContinuous(decodedText)) {
                  isScanningRef.current = false;
                  setIsScanning(false);
                  if (navigator.vibrate) navigator.vibrate([200]);
                  onScan(decodedText);
                }
              },
              () => {},
            );
          } else {
            setCameraError("Nenhuma câmara detetada neste dispositivo.");
          }
        } catch (e2: any) {
          console.error("Html5Qrcode completely failed:", e2);
          setCameraError(
            "Acesso à câmara recusado ou indisponível. Verifique as permissões do seu navegador.",
          );
        }
      }
    };

    const initCamera = async () => {
      if (hasNativeDetector) {
        try {
          // Instant direct camera streaming with environment preference
          const stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: { ideal: "environment" } },
            audio: false,
          });
          if (!mounted) {
            stream.getTracks().forEach((t) => t.stop());
            return;
          }
          streamRef.current = stream;
          if (videoRef.current) {
            videoRef.current.srcObject = stream;
            videoRef.current.onloadedmetadata = () => {
              if (videoRef.current && mounted) {
                videoRef.current
                  .play()
                  .then(() => {
                    if (mounted) {
                      setIsNativeActive(true);
                      startDetectionLoop(videoRef.current!, detectorInstance);
                    }
                  })
                  .catch((e) => {
                    console.error("Error playing native video, trying fallback:", e);
                    startHtml5QrCodeFallback();
                  });
              }
            };
          } else {
            // Wait slightly for element mounting ref
            setTimeout(() => {
              if (videoRef.current && mounted) {
                videoRef.current.srcObject = stream;
                videoRef.current
                  .play()
                  .then(() => {
                    if (mounted) {
                      setIsNativeActive(true);
                      startDetectionLoop(videoRef.current!, detectorInstance);
                    }
                  })
                  .catch(() => startHtml5QrCodeFallback());
              } else {
                startHtml5QrCodeFallback();
              }
            }, 60);
          }
        } catch (err: any) {
          console.warn("Could not start native getUserMedia stream:", err);
          if (
            err?.name === "NotAllowedError" ||
            err?.message?.toLowerCase().includes("permission")
          ) {
            setCameraError("Permissão de acesso à câmara recusada. Ative a câmara nas definições.");
          } else {
            // Fall back immediately to Html5Qrcode which has more robust system handlers
            startHtml5QrCodeFallback();
          }
        }
      } else {
        // Direct Html5Qrcode start
        startHtml5QrCodeFallback();
      }
    };

    initCamera();

    return () => {
      mounted = false;
      isScanningRef.current = false;
      setIsScanning(false);

      // Stop native stream
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
      }

      // Cancel animation frame
      if (animationFrameId.current) {
        cancelAnimationFrame(animationFrameId.current);
        animationFrameId.current = null;
      }

      // Stop html5-qrcode
      if (scannerRef.current) {
        const state = scannerRef.current.getState();
        if (state !== Html5QrcodeScannerState.NOT_STARTED) {
          scannerRef.current
            .stop()
            .then(() => {
              scannerRef.current?.clear();
            })
            .catch((err) => console.log("Error stopping scanner", err));
        } else {
          try {
            scannerRef.current.clear();
          } catch (e) {}
        }
      }
    };
  }, [isOpen, onScan, continuous]);

  if (!isOpen) return null;

  return (
    <PortalModal>
      <AnimatePresence>
        <div className="fixed inset-0 bg-black/80 flex items-center justify-center p-4 z-[100] animate-fade-in backdrop-blur-md">
          {/* Style sheet for professional sweep-line animation */}
          <style
            dangerouslySetInnerHTML={{
              __html: `
          @keyframes laser-sweep {
            0% { top: 0%; opacity: 0; }
            10% { opacity: 1; }
            90% { opacity: 1; }
            100% { top: 100%; opacity: 0; }
          }
          .animate-laser {
            animation: laser-sweep 2.2s infinite linear;
          }
        `,
            }}
          />

          <div className="absolute inset-0" onClick={onClose}></div>

          <motion.div
            initial={{ scale: 0.95, y: 15, opacity: 0 }}
            animate={{ scale: 1, y: 0, opacity: 1 }}
            exit={{ scale: 0.95, y: 15, opacity: 0 }}
            transition={{ duration: 0.2, ease: "easeOut" }}
            className="bg-white rounded-3xl w-full max-w-md overflow-hidden relative z-10 shadow-2xl border border-neutral-100 flex flex-col max-h-[90vh]"
          >
            {/* Header */}
            <div className="flex items-center justify-between px-5 py-4 border-b border-neutral-100 bg-neutral-50/50">
              <h3 className="text-xs font-extrabold text-neutral-800 flex items-center space-x-2 uppercase tracking-wider">
                <Barcode className="w-5 h-5 text-[#F97316] animate-pulse" />
                <span>{title}</span>
              </h3>
              <button
                onClick={onClose}
                className="p-1.5 rounded-full hover:bg-neutral-100 text-neutral-400 hover:text-neutral-600 cursor-pointer transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {/* Viewport Box */}
              <div className="relative aspect-square w-full bg-neutral-950 rounded-2xl overflow-hidden flex flex-col items-center justify-center border border-neutral-900 shadow-2xl">
                {/* Native Video Feed */}
                <video
                  ref={videoRef}
                  playsInline
                  muted
                  className={`w-full h-full object-cover rounded-2xl ${isNativeActive ? "block" : "hidden"}`}
                />

                {/* Html5Qrcode viewport wrapper */}
                <div
                  id="reader-container"
                  className={`w-full h-full [&>video]:object-cover [&>video]:w-full [&>video]:h-full ${isNativeActive ? "hidden" : "block"}`}
                />

                {/* Pulsing Scan Laser Line */}
                {isScanning && (
                  <div className="absolute left-0 right-0 h-1 bg-[#F97316] shadow-[0_0_12px_#F97316] animate-laser z-20 pointer-events-none" />
                )}

                {/* Professional Overlay Guides */}
                {isScanning && (
                  <div className="absolute inset-0 border-[35px] border-black/40 pointer-events-none z-10 flex items-center justify-center">
                    <div className="w-full h-full border-2 border-dashed border-[#F97316]/50 rounded-lg relative">
                      {/* Corner accents */}
                      <div className="absolute top-0 left-0 w-4 h-4 border-t-4 border-l-4 border-[#F97316]"></div>
                      <div className="absolute top-0 right-0 w-4 h-4 border-t-4 border-r-4 border-[#F97316]"></div>
                      <div className="absolute bottom-0 left-0 w-4 h-4 border-b-4 border-l-4 border-[#F97316]"></div>
                      <div className="absolute bottom-0 right-0 w-4 h-4 border-b-4 border-r-4 border-[#F97316]"></div>
                    </div>
                  </div>
                )}

                {/* Clear User error messages */}
                {cameraError && (
                  <div className="absolute inset-0 bg-neutral-900/95 p-6 flex flex-col items-center justify-center text-center space-y-3 z-30">
                    <Camera className="w-8 h-8 text-neutral-600" />
                    <p className="text-xs font-semibold leading-relaxed text-neutral-400 max-w-[250px]">
                      {cameraError}
                    </p>
                  </div>
                )}
              </div>

              <p className="text-center text-xs font-semibold text-neutral-500 max-w-[320px] mx-auto leading-relaxed">
                Posicione o código de barras no centro do visor. A deteção e o preenchimento
                automático ocorrem no mesmo instante.
              </p>
            </div>
          </motion.div>
        </div>
      </AnimatePresence>
    </PortalModal>
  );
}
