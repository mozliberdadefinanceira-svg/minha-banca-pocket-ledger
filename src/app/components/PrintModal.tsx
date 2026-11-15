import { useState, useEffect } from "react";
import jsPDF from "jspdf";
import html2canvas from "html2canvas-pro";
import {
  X,
  Printer,
  Download,
  Share2,
  HelpCircle,
  Eye,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  Check,
  FileText,
} from "lucide-react";
import PortalModal from "./PortalModal";
import { usePrintStore } from "../lib/printService";
import { getCurrencyLabel } from "../lib/country";
import { forceUnlockScroll } from "../lib/scrollLock";

export default function PrintModal({ user }: { user: any }) {
  const { isOpen, documentData, closePrintModal } = usePrintStore();
  const [printFormat, setPrintFormat] = useState<"a4" | "a5" | "thermal_58" | "thermal_80">(
    "thermal_80",
  );
  const [zoom, setZoom] = useState<number>(1);
  const [isProcessing, setIsProcessing] = useState(false);

  const currency = getCurrencyLabel(user?.country || "MZ");
  const isBrazil = user?.country === "BR";

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && isOpen) {
        handleClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      forceUnlockScroll();
    };
  }, [isOpen]);

  if (!isOpen || !documentData) return null;

  const previewDoc = documentData; // Format: { type, number, timestamp, period, data }

  const handleClose = () => {
    closePrintModal();
    forceUnlockScroll();
  };

  const handleZoomIn = () => setZoom((prev) => Math.min(2, Math.round((prev + 0.15) * 100) / 100));
  const handleZoomOut = () =>
    setZoom((prev) => Math.max(0.5, Math.round((prev - 0.15) * 100) / 100));
  const handleZoomReset = () => setZoom(1);

  const formatDate = (date: Date | string) => {
    const d = new Date(date);
    return d.toLocaleDateString(isBrazil ? "pt-BR" : "pt-PT", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    });
  };

  const formatDateTime = (date: Date | string) => {
    const d = new Date(date);
    return d.toLocaleDateString(isBrazil ? "pt-BR" : "pt-PT", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  };

  const generatePdfBlob = async (): Promise<Blob | null> => {
    try {
      const el = document.getElementById("printable-area");
      if (!el) return null;

      const canvas = await html2canvas(el, {
        scale: 2,
        useCORS: true,
        allowTaint: true,
        backgroundColor: "#ffffff",
        scrollX: 0,
        scrollY: 0,
        onclone: (clonedDoc) => {
          const clonedEl = clonedDoc.getElementById("printable-area");
          if (clonedEl) {
            clonedEl.style.transform = "none"; // reset zoom scale for un-distorted high quality capture
            clonedEl.style.backgroundColor = "#ffffff";
            clonedEl.style.color = "#000000";
          }
        },
      });
      const imgData = canvas.toDataURL("image/jpeg", 0.95);

      let pdf: any;
      if (printFormat === "thermal_58" || printFormat === "thermal_80") {
        const width = printFormat === "thermal_58" ? 58 : 80;
        const height = (canvas.height * width) / canvas.width;
        pdf = new jsPDF({ orientation: "p", unit: "mm", format: [width, Math.max(height, 50)] });
        pdf.addImage(imgData, "JPEG", 0, 0, width, height);
      } else {
        const format = printFormat === "a5" ? "a5" : "a4";
        pdf = new jsPDF("p", "mm", format);
        const pdfWidth = pdf.internal.pageSize.getWidth();
        const pdfHeight = (canvas.height * pdfWidth) / canvas.width;
        pdf.addImage(imgData, "JPEG", 0, 0, pdfWidth, pdfHeight);
      }
      return pdf.output("blob");
    } catch (e) {
      console.error("Error generating PDF:", e);
      return null;
    }
  };

  const handleDownloadPdf = async () => {
    setIsProcessing(true);
    try {
      const blob = await generatePdfBlob();
      if (blob) {
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = `${previewDoc.number || "documento"}.pdf`;
        link.target = "_blank";
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        setTimeout(() => URL.revokeObjectURL(url), 5000);
      } else {
        alert("Erro ao gerar PDF.");
      }
    } finally {
      setIsProcessing(false);
      forceUnlockScroll();
    }
  };

  const handleViewPdf = async () => {
    setIsProcessing(true);
    try {
      const blob = await generatePdfBlob();
      if (blob) {
        const url = URL.createObjectURL(blob);
        window.open(url, "_blank");
        setTimeout(() => URL.revokeObjectURL(url), 5000);
      } else {
        alert("Erro ao gerar PDF.");
      }
    } finally {
      setIsProcessing(false);
      forceUnlockScroll();
    }
  };

  const handleSharePdf = async () => {
    setIsProcessing(true);
    try {
      const blob = await generatePdfBlob();
      if (blob) {
        const filename = `${previewDoc.number || "documento"}.pdf`;
        const file = new File([blob], filename, { type: "application/pdf" });
        if (navigator.canShare && navigator.canShare({ files: [file] })) {
          try {
            await navigator.share({
              title: `Documento ${previewDoc.number}`,
              text: `Segue o comprovativo/recibo ${previewDoc.number}.`,
              files: [file],
            });
          } catch (e) {
            console.error("Share failed:", e);
          }
        } else {
          alert(
            "Seu dispositivo não suporta o compartilhamento direto de ficheiros. Por favor, baixe o PDF primeiro.",
          );
        }
      } else {
        alert("Erro ao gerar PDF para partilha.");
      }
    } finally {
      setIsProcessing(false);
      forceUnlockScroll();
    }
  };

  const handlePrint = () => {
    window.print();
    setTimeout(() => {
      forceUnlockScroll();
    }, 300);
  };

  // Determine width classes based on format
  const paperClass =
    printFormat === "thermal_58"
      ? "w-[280px] max-w-[280px] font-mono text-[10px] leading-tight p-3"
      : printFormat === "thermal_80"
        ? "w-[360px] max-w-[360px] font-mono text-xs leading-snug p-4"
        : printFormat === "a5"
          ? "w-[440px] min-h-[620px] max-w-full font-sans text-xs leading-relaxed p-6"
          : "w-[600px] min-h-[840px] max-w-full font-sans text-xs leading-relaxed p-8";

  return (
    <PortalModal>
      <div
        className="fixed inset-0 bg-neutral-950/70 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 md:p-6 z-50 overflow-y-auto"
        id="print-modal-backdrop"
        onClick={(e) => {
          if (e.target === e.currentTarget) {
            handleClose();
          }
        }}
      >
        <div className="bg-white rounded-3xl max-w-5xl w-full my-auto max-h-[92dvh] pb-[env(safe-area-inset-bottom)] flex flex-col shadow-2xl relative overflow-hidden border border-neutral-200">
          {/* HEADER BAR */}
          <div className="flex items-center justify-between p-3.5 sm:p-4 bg-white border-b border-neutral-200 rounded-t-3xl z-20 shrink-0">
            <div className="flex items-center space-x-3">
              <div className="w-9 h-9 bg-neutral-900 text-white rounded-xl flex items-center justify-center font-bold text-xs shadow-xs">
                <FileText className="w-5 h-5" />
              </div>
              <div>
                <span className="text-[10px] font-black text-neutral-400 uppercase tracking-widest block font-mono">
                  Visualizador de Recibos
                </span>
                <h4 className="text-xs sm:text-sm font-black text-neutral-800 uppercase tracking-tight flex items-center mt-0.5">
                  {previewDoc.number}
                </h4>
              </div>
            </div>

            {/* QUICK ACTIONS TOP RIGHT */}
            <div className="flex items-center space-x-2 no-print">
              <div className="hidden sm:flex items-center bg-neutral-100 p-1 rounded-xl space-x-1 border border-neutral-200">
                <button
                  onClick={handleZoomOut}
                  className="p-1.5 hover:bg-white rounded-lg text-neutral-600 transition-colors cursor-pointer"
                  title="Reduzir zoom"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <span className="text-[10px] font-mono font-bold text-neutral-700 px-1 min-w-[36px] text-center">
                  {Math.round(zoom * 100)}%
                </span>
                <button
                  onClick={handleZoomIn}
                  className="p-1.5 hover:bg-white rounded-lg text-neutral-600 transition-colors cursor-pointer"
                  title="Aumentar zoom"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
                {zoom !== 1 && (
                  <button
                    onClick={handleZoomReset}
                    className="p-1.5 hover:bg-white rounded-lg text-neutral-600 transition-colors cursor-pointer"
                    title="Redefinir zoom"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <button
                onClick={handleClose}
                className="p-2 bg-neutral-100 hover:bg-neutral-200 active:scale-95 rounded-full text-neutral-600 cursor-pointer transition-all"
                title="Fechar"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* MAIN BODY: SIDEBAR + PREVIEW */}
          <div className="flex-1 overflow-y-auto grid grid-cols-1 md:grid-cols-3 bg-neutral-100 min-h-0 divide-y md:divide-y-0 md:divide-x divide-neutral-200">
            {/* LEFT SIDEBAR: CONTROLS & ACTIONS */}
            <div className="md:col-span-1 p-4 sm:p-5 space-y-4 no-print bg-white overflow-y-auto">
              {/* Formato do Papel */}
              <div className="space-y-2">
                <label className="block text-[10px] font-black text-neutral-400 uppercase tracking-widest">
                  Formato do Documento
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-1 gap-1.5">
                  {[
                    { id: "thermal_80", label: "Térmico 80mm", desc: "Recibo padrão" },
                    { id: "thermal_58", label: "Térmico 58mm", desc: "Recibo pequeno" },
                    { id: "a4", label: "A4 Padrão", desc: "Folha completa" },
                    { id: "a5", label: "A5 Metade", desc: "Folha A5" },
                  ].map((f) => (
                    <button
                      key={f.id}
                      onClick={() => setPrintFormat(f.id as any)}
                      className={`w-full p-2.5 text-left rounded-xl border transition-all cursor-pointer flex items-center justify-between ${
                        printFormat === f.id
                          ? "bg-neutral-900 border-neutral-900 text-white shadow-xs"
                          : "bg-white border-neutral-200 text-neutral-700 hover:bg-neutral-50"
                      }`}
                    >
                      <div>
                        <div className="text-xs font-bold leading-none">{f.label}</div>
                        <div
                          className={`text-[10px] mt-1 ${printFormat === f.id ? "text-neutral-300" : "text-neutral-400"}`}
                        >
                          {f.desc}
                        </div>
                      </div>
                      {printFormat === f.id && (
                        <Check className="w-4 h-4 text-emerald-400 shrink-0" />
                      )}
                    </button>
                  ))}
                </div>
              </div>

              {/* Mobile Zoom Bar */}
              <div className="sm:hidden bg-neutral-50 p-2.5 rounded-2xl border border-neutral-200 flex items-center justify-between">
                <span className="text-[10px] font-bold text-neutral-500 uppercase tracking-wider">
                  Zoom da Folha
                </span>
                <div className="flex items-center space-x-1">
                  <button
                    onClick={handleZoomOut}
                    className="p-1.5 bg-white border border-neutral-200 rounded-lg text-neutral-700 active:scale-95"
                  >
                    <ZoomOut className="w-3.5 h-3.5" />
                  </button>
                  <span className="text-xs font-mono font-bold px-2">
                    {Math.round(zoom * 100)}%
                  </span>
                  <button
                    onClick={handleZoomIn}
                    className="p-1.5 bg-white border border-neutral-200 rounded-lg text-neutral-700 active:scale-95"
                  >
                    <ZoomIn className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Primary Action Buttons */}
              <div className="space-y-2 pt-1">
                <button
                  onClick={handlePrint}
                  className="w-full flex items-center justify-center space-x-2.5 bg-blue-600 hover:bg-blue-700 active:scale-98 text-white py-3 px-4 rounded-xl font-bold text-xs transition-all shadow-sm cursor-pointer"
                >
                  <Printer className="w-4 h-4" />
                  <span>Imprimir Diretamente</span>
                </button>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    onClick={handleViewPdf}
                    disabled={isProcessing}
                    className="flex items-center justify-center space-x-2 bg-white border border-neutral-200 hover:bg-neutral-50 active:scale-98 text-neutral-800 py-2.5 px-3 rounded-xl font-bold text-xs transition-all cursor-pointer disabled:opacity-50"
                  >
                    <Eye className="w-3.5 h-3.5 text-neutral-600" />
                    <span>Ver PDF</span>
                  </button>

                  <button
                    onClick={handleDownloadPdf}
                    disabled={isProcessing}
                    className="flex items-center justify-center space-x-2 bg-white border border-neutral-200 hover:bg-neutral-50 active:scale-98 text-neutral-800 py-2.5 px-3 rounded-xl font-bold text-xs transition-all cursor-pointer disabled:opacity-50"
                  >
                    <Download className="w-3.5 h-3.5 text-neutral-600" />
                    <span>Baixar</span>
                  </button>
                </div>

                <button
                  onClick={handleSharePdf}
                  disabled={isProcessing}
                  className="w-full flex items-center justify-center space-x-2 bg-emerald-600 hover:bg-emerald-700 active:scale-98 text-white py-3 px-4 rounded-xl font-bold text-xs transition-all shadow-sm cursor-pointer disabled:opacity-50"
                >
                  <Share2 className="w-4 h-4" />
                  <span>Partilhar (WhatsApp, etc.)</span>
                </button>
              </div>

              {/* Tips Banner */}
              <div className="bg-amber-50 border border-amber-200 p-3 rounded-2xl text-[11px] text-amber-950 font-medium leading-relaxed flex items-start space-x-2">
                <HelpCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold">Dica de Impressão:</p>
                  <p className="mt-0.5 text-[10.5px]">
                    Se usar impressora térmica Bluetooth ou USB, selecione o formato 80mm ou 58mm
                    para ajuste perfeito.
                  </p>
                </div>
              </div>
            </div>

            {/* RIGHT MAIN PANEL: RECEIPT PREVIEW CANVAS */}
            <div className="md:col-span-2 flex flex-col items-center justify-start p-4 sm:p-8 overflow-y-auto bg-neutral-200/70 min-h-[400px]">
              <div className="mb-3 text-center no-print">
                <span className="text-[10px] font-bold font-mono uppercase tracking-widest text-neutral-500 bg-white/80 px-3 py-1 rounded-full border border-neutral-300">
                  Pré-visualização • {printFormat.toUpperCase().replace("_", " ")}
                </span>
              </div>

              {/* PRINTABLE AREA CONTAINER WITH ZOOM TRANSFORM */}
              <div
                className="transition-transform duration-150 ease-out origin-top flex justify-center max-w-full"
                style={{ transform: `scale(${zoom})` }}
              >
                <div
                  id="printable-area"
                  className={`bg-white text-neutral-900 shadow-xl border border-neutral-300 rounded-sm shrink-0 ${paperClass}`}
                >
                  {/* SHOP HEADER */}
                  <div className="text-center">
                    <h1 className="font-black uppercase tracking-tight text-sm sm:text-base">
                      {previewDoc.data?.shop?.name || user?.shopName || "MINHA BANCA"}
                    </h1>
                    {(previewDoc.data?.shop?.owner || user?.ownerName) && (
                      <p className="text-[10px] mt-0.5 font-bold text-neutral-600">
                        Proprietário: {previewDoc.data?.shop?.owner || user?.ownerName}
                      </p>
                    )}
                    {(previewDoc.data?.shop?.taxId || user?.bancaTaxId) && (
                      <p className="text-[10px] mt-0.5 font-bold font-mono text-neutral-600">
                        {isBrazil ? "CPF/CNPJ" : "NUIT"}:{" "}
                        {previewDoc.data?.shop?.taxId || user?.bancaTaxId}
                      </p>
                    )}
                    {(previewDoc.data?.shop?.address || user?.bancaAddress) && (
                      <p className="text-[10px] mt-0.5 text-neutral-500">
                        {previewDoc.data?.shop?.address || user?.bancaAddress}
                      </p>
                    )}
                    {(previewDoc.data?.shop?.phone || user?.bancaPhone || user?.phone) && (
                      <p className="text-[10px] mt-0.5 font-mono text-neutral-600">
                        Tel: {previewDoc.data?.shop?.phone || user?.bancaPhone || user?.phone}
                      </p>
                    )}

                    <div className="my-3 border-t border-dashed border-neutral-400"></div>

                    <h2 className="font-black uppercase tracking-wide text-xs text-neutral-800">
                      {previewDoc.type === "recibo_venda"
                        ? "RECIBO DE VENDA"
                        : previewDoc.type === "recibo_pagamento"
                          ? "RECIBO DE PAGAMENTO DE DÍVIDA"
                          : previewDoc.type === "relatorio_diario"
                            ? "RELATÓRIO DIÁRIO"
                            : previewDoc.type === "relatorio_mensal"
                              ? "RELATÓRIO MENSAL"
                              : previewDoc.type === "relatorio_estoque"
                                ? isBrazil
                                  ? "RELATÓRIO DE ESTOQUE"
                                  : "RELATÓRIO DE STOCK"
                                : previewDoc.type === "relatorio_dividas"
                                  ? isBrazil
                                    ? "RELATÓRIO DE FIADOS"
                                    : "RELATÓRIO DE DÍVIDAS"
                                  : previewDoc.type === "relatorio_caixa"
                                    ? "RELATÓRIO DE CAIXA"
                                    : previewDoc.type === "extrato_movimentacoes"
                                      ? "EXTRATO DE CAIXA"
                                      : previewDoc.type === "relatorio_vendas"
                                        ? "RELATÓRIO DE VENDAS"
                                        : "COMPROVATIVO DE OPERAÇÃO"}
                    </h2>
                    <p className="text-[10px] font-bold font-mono mt-0.5 text-neutral-700">
                      Doc: {previewDoc.number}
                    </p>
                    <p className="text-[10px] font-medium font-mono text-neutral-500">
                      Data/Hora: {formatDateTime(previewDoc.timestamp)}
                    </p>
                    {previewDoc.period && (
                      <p className="text-[10px] font-bold font-mono text-neutral-700">
                        Período: {previewDoc.period}
                      </p>
                    )}
                  </div>

                  <div className="my-3 border-t border-dashed border-neutral-400"></div>

                  {/* 1. RECIBO DE VENDA */}
                  {previewDoc.type === "recibo_venda" && previewDoc.data?.sale && (
                    <div className="space-y-3">
                      {previewDoc.data.sale.customerName && (
                        <div className="bg-neutral-50 p-2 rounded border border-neutral-200 text-[10px] font-bold text-neutral-800 flex justify-between items-center">
                          <div>
                            <span className="text-neutral-500 uppercase">CLIENTE: </span>
                            <span className="font-black">{previewDoc.data.sale.customerName}</span>
                          </div>
                          {previewDoc.data.sale.customerPhone && (
                            <span className="text-neutral-500 font-mono text-[9px]">
                              {previewDoc.data.sale.customerPhone}
                            </span>
                          )}
                        </div>
                      )}

                      <div className="flex font-black border-b border-neutral-300 pb-1 text-[10px] text-neutral-700">
                        <span className="w-1/2">PRODUTO</span>
                        <span className="w-1/6 text-center">QTD</span>
                        <span className="w-1/6 text-right">PREÇO</span>
                        <span className="w-1/6 text-right">TOTAL</span>
                      </div>

                      <div className="space-y-1.5">
                        {previewDoc.data.sale.items?.map((item: any, idx: number) => {
                          const itemQty = item.quantity || 1;
                          const itemPrice = item.sellingPrice || 0;
                          const itemSubtotal = item.subtotal || itemQty * itemPrice;
                          return (
                            <div key={idx} className="flex text-[10px] items-baseline">
                              <span className="w-1/2 truncate font-bold text-neutral-900">
                                {item.name}
                              </span>
                              <span className="w-1/6 text-center font-mono text-neutral-700">
                                {itemQty} {item.unit || ""}
                              </span>
                              <span className="w-1/6 text-right font-mono text-neutral-700">
                                {itemPrice.toFixed(2)}
                              </span>
                              <span className="w-1/6 text-right font-mono font-bold text-neutral-900">
                                {itemSubtotal.toFixed(2)}
                              </span>
                            </div>
                          );
                        })}
                      </div>

                      <div className="my-3 border-t border-dashed border-neutral-400"></div>

                      <div className="space-y-1 font-mono text-[11px]">
                        <div className="flex justify-between font-black text-xs text-neutral-900 pt-0.5">
                          <span>TOTAL DA VENDA:</span>
                          <span>
                            {previewDoc.data.sale.totalValue.toFixed(2)} {currency}
                          </span>
                        </div>
                        {previewDoc.data.sale.discount > 0 && (
                          <div className="flex justify-between font-bold text-emerald-600">
                            <span>DESCONTO:</span>
                            <span>
                              -{previewDoc.data.sale.discount.toFixed(2)} {currency}
                            </span>
                          </div>
                        )}
                        <div className="flex justify-between font-medium text-neutral-700">
                          <span>VALOR PAGO / ENTREGUE:</span>
                          <span>
                            {previewDoc.data.sale.amountPaid.toFixed(2)} {currency}
                          </span>
                        </div>
                        {previewDoc.data.sale.amountOwed > 0 && (
                          <div className="flex justify-between text-red-600 font-bold bg-red-50 p-1.5 rounded border border-red-200">
                            <span>
                              {isBrazil ? "EM DÍVIDA (FIADO):" : "EM DÍVIDA (FALTA PAGAR):"}
                            </span>
                            <span>
                              {previewDoc.data.sale.amountOwed.toFixed(2)} {currency}
                            </span>
                          </div>
                        )}
                        {previewDoc.data.sale.trocoOwed > 0 && (
                          <div className="flex justify-between text-amber-700 font-bold bg-amber-50 p-1.5 rounded border border-amber-200">
                            <span>TROCO A ENTREGAR:</span>
                            <span>
                              {previewDoc.data.sale.trocoOwed.toFixed(2)} {currency}
                            </span>
                          </div>
                        )}
                        {previewDoc.data.sale.amountPaid > previewDoc.data.sale.totalValue &&
                          (!previewDoc.data.sale.trocoOwed ||
                            previewDoc.data.sale.trocoOwed === 0) && (
                            <div className="flex justify-between text-emerald-700 font-bold">
                              <span>TROCO ENTREGUE:</span>
                              <span>
                                {(
                                  previewDoc.data.sale.amountPaid - previewDoc.data.sale.totalValue
                                ).toFixed(2)}{" "}
                                {currency}
                              </span>
                            </div>
                          )}
                      </div>

                      {previewDoc.data.operator && (
                        <div className="text-[9px] text-neutral-500 font-mono mt-2 pt-2 border-t border-dashed border-neutral-300">
                          Atendido por: {previewDoc.data.operator}
                        </div>
                      )}
                    </div>
                  )}

                  {/* 2. RECIBO DE PAGAMENTO DE DÍVIDA */}
                  {previewDoc.type === "recibo_pagamento" && previewDoc.data?.payment && (
                    <div className="space-y-3 font-mono text-[11px]">
                      {/* Customer Info Card */}
                      <div className="bg-neutral-50 p-2 rounded border border-neutral-200">
                        <div className="flex justify-between font-bold text-neutral-900">
                          <span>CLIENTE:</span>
                          <span className="font-black text-right">
                            {previewDoc.data.payment.customerName}
                          </span>
                        </div>
                        {previewDoc.data.payment.customerPhone && (
                          <div className="flex justify-between text-[10px] text-neutral-600 mt-0.5">
                            <span>TEL:</span>
                            <span>{previewDoc.data.payment.customerPhone}</span>
                          </div>
                        )}
                      </div>

                      {/* Products / Items linked to the debt if available */}
                      {previewDoc.data.payment.items &&
                        previewDoc.data.payment.items.length > 0 && (
                          <div className="space-y-1">
                            <div className="text-[10px] font-black text-neutral-500 uppercase tracking-wider border-b border-neutral-200 pb-0.5 flex justify-between">
                              <span>PRODUTOS DA DÍVIDA</span>
                              <span>QTD × PREÇO</span>
                            </div>
                            <div className="space-y-1">
                              {previewDoc.data.payment.items.map((item: any, idx: number) => {
                                const itemQty = item.quantity || 1;
                                const itemPrice = item.sellingPrice || 0;
                                const itemTotal = item.subtotal || itemQty * itemPrice;
                                return (
                                  <div
                                    key={idx}
                                    className="flex justify-between text-[10px] items-baseline"
                                  >
                                    <span className="truncate pr-2 font-bold text-neutral-800">
                                      {item.name}
                                    </span>
                                    <span className="font-mono text-right shrink-0 text-neutral-600">
                                      {itemQty} {item.unit || ""} × {itemPrice.toFixed(2)} ={" "}
                                      {itemTotal.toFixed(2)}
                                    </span>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        )}

                      <div className="my-2 border-t border-dashed border-neutral-300"></div>

                      {/* Financial values breakdown */}
                      <div className="space-y-1 text-[11px]">
                        {previewDoc.data.payment.originalSaleValue !== undefined &&
                          previewDoc.data.payment.originalSaleValue > 0 && (
                            <div className="flex justify-between text-neutral-600">
                              <span>VALOR ORIGINAL DA VENDA:</span>
                              <span className="font-bold">
                                {previewDoc.data.payment.originalSaleValue.toFixed(2)} {currency}
                              </span>
                            </div>
                          )}

                        {previewDoc.data.payment.debtTotalBefore !== undefined && (
                          <div className="flex justify-between text-neutral-700">
                            <span>VALOR DA DÍVIDA:</span>
                            <span className="font-bold">
                              {previewDoc.data.payment.debtTotalBefore.toFixed(2)} {currency}
                            </span>
                          </div>
                        )}

                        <div className="flex justify-between font-black text-xs text-emerald-700 bg-emerald-50/80 p-1.5 rounded border border-emerald-200">
                          <span>VALOR PAGO NESTA OPERAÇÃO:</span>
                          <span>
                            +{previewDoc.data.payment.amountPaid.toFixed(2)} {currency}
                          </span>
                        </div>

                        <div
                          className={`flex justify-between font-black p-1.5 rounded border ${
                            previewDoc.data.payment.remaining === 0
                              ? "bg-neutral-50 text-neutral-800 border-neutral-200"
                              : "bg-red-50 text-red-700 border-red-200"
                          }`}
                        >
                          <span>
                            {previewDoc.data.payment.remaining === 0
                              ? "DÍVIDA RESTANTE:"
                              : "SALDO RESTANTE A PAGAR:"}
                          </span>
                          <span>
                            {previewDoc.data.payment.remaining.toFixed(2)} {currency}
                          </span>
                        </div>

                        {previewDoc.data.payment.remaining === 0 && (
                          <div className="text-center py-1.5 text-[10px] font-black text-emerald-700 uppercase tracking-widest bg-emerald-100/70 rounded border border-emerald-300 mt-1">
                            ✓ DÍVIDA TOTALMENTE LIQUIDADA
                          </div>
                        )}

                        {previewDoc.data.payment.profitAllocated !== undefined &&
                          previewDoc.data.payment.profitAllocated > 0 && (
                            <div className="flex justify-between text-[10px] text-blue-700 pt-1 border-t border-neutral-200">
                              <span>LUCRO DA OPERAÇÃO:</span>
                              <span className="font-bold font-mono">
                                +{previewDoc.data.payment.profitAllocated.toFixed(2)} {currency}
                              </span>
                            </div>
                          )}
                      </div>

                      {previewDoc.data.payment.reason && (
                        <p className="text-[10px] text-neutral-500 italic mt-1">
                          Ref: {previewDoc.data.payment.reason}
                        </p>
                      )}

                      {previewDoc.data.operator && (
                        <div className="text-[9px] text-neutral-500 font-mono pt-2 border-t border-dashed border-neutral-300">
                          Atendido por: {previewDoc.data.operator}
                        </div>
                      )}
                    </div>
                  )}

                  {/* 3. RELATÓRIOS (DIÁRIO / MENSAL / CAIXA / VENDAS) */}
                  {(previewDoc.type === "relatorio_diario" ||
                    previewDoc.type === "relatorio_mensal" ||
                    previewDoc.type === "relatorio_caixa" ||
                    previewDoc.type === "relatorio_vendas") &&
                    previewDoc.data?.summary && (
                      <div className="space-y-2.5 font-mono text-[11px]">
                        <div className="flex justify-between font-bold text-neutral-900">
                          <span>TOTAL VENDIDO:</span>
                          <span>
                            {previewDoc.data.summary.totalSales.toFixed(2)} {currency}
                          </span>
                        </div>
                        {previewDoc.data.summary.totalReceived !== undefined && (
                          <div className="flex justify-between font-bold text-emerald-600">
                            <span>RECEBIDO EM CAIXA:</span>
                            <span>
                              {previewDoc.data.summary.totalReceived.toFixed(2)} {currency}
                            </span>
                          </div>
                        )}
                        {previewDoc.data.summary.totalProfit !== undefined && (
                          <div className="flex justify-between font-black text-blue-600">
                            <span>LUCRO ESTIMADO:</span>
                            <span>
                              {previewDoc.data.summary.totalProfit.toFixed(2)} {currency}
                            </span>
                          </div>
                        )}
                        <div className="my-2 border-t border-dashed border-neutral-300"></div>
                        {previewDoc.data.summary.debtsCreated !== undefined && (
                          <div className="flex justify-between text-neutral-700">
                            <span>NOVAS DÍVIDAS/FIADOS:</span>
                            <span className="text-red-600 font-bold">
                              {previewDoc.data.summary.debtsCreated.toFixed(2)} {currency}
                            </span>
                          </div>
                        )}
                        {previewDoc.data.summary.debtsPaid !== undefined && (
                          <div className="flex justify-between text-neutral-700">
                            <span>DÍVIDAS RECEBIDAS:</span>
                            <span className="text-emerald-600 font-bold">
                              {previewDoc.data.summary.debtsPaid.toFixed(2)} {currency}
                            </span>
                          </div>
                        )}
                        {previewDoc.data.summary.itemsSold !== undefined && (
                          <div className="flex justify-between text-neutral-700">
                            <span>UNIDADES VENDIDAS:</span>
                            <span className="font-bold">
                              {previewDoc.data.summary.itemsSold} un.
                            </span>
                          </div>
                        )}

                        {previewDoc.data.topProducts && previewDoc.data.topProducts.length > 0 && (
                          <>
                            <div className="my-3 border-t border-dashed border-neutral-400"></div>
                            <h4 className="font-black text-[10px] uppercase tracking-wider mb-2 text-neutral-800">
                              MAIS VENDIDOS
                            </h4>
                            {previewDoc.data.topProducts.map((p: any, idx: number) => (
                              <div key={idx} className="flex text-[10px] justify-between">
                                <span className="truncate pr-2 text-neutral-800">{p.name}</span>
                                <span className="font-bold shrink-0">{p.qty} un.</span>
                              </div>
                            ))}
                          </>
                        )}
                        {previewDoc.data.operator && (
                          <div className="text-[9px] text-neutral-500 mt-2 font-mono">
                            Operador: {previewDoc.data.operator}
                          </div>
                        )}
                      </div>
                    )}

                  {/* 4. EXTRATO DE CAIXA */}
                  {previewDoc.type === "extrato_movimentacoes" && previewDoc.data?.summary && (
                    <div className="space-y-2.5 font-mono text-[11px]">
                      <div className="flex justify-between font-bold text-neutral-900">
                        <span>VENDAS ({previewDoc.data.summary.salesCount || 0}):</span>
                        <span>
                          {(previewDoc.data.summary.totalSales || 0).toFixed(2)} {currency}
                        </span>
                      </div>
                      <div className="flex justify-between font-bold text-emerald-600">
                        <span>DEPÓSITOS / ENTRADAS:</span>
                        <span>
                          +{(previewDoc.data.summary.totalDeposits || 0).toFixed(2)} {currency}
                        </span>
                      </div>
                      <div className="flex justify-between font-bold text-red-600">
                        <span>SAQUES / SAÍDAS:</span>
                        <span>
                          -{(previewDoc.data.summary.totalWithdrawals || 0).toFixed(2)} {currency}
                        </span>
                      </div>

                      {previewDoc.data.logs && previewDoc.data.logs.length > 0 && (
                        <div className="mt-3">
                          <div className="border-b border-neutral-300 pb-1 mb-2 font-black uppercase text-[10px] text-neutral-800">
                            ÚLTIMAS MOVIMENTAÇÕES
                          </div>
                          <div className="space-y-1">
                            {previewDoc.data.logs.slice(0, 20).map((log: any, idx: number) => (
                              <div
                                key={idx}
                                className="flex justify-between text-[10px] text-neutral-800"
                              >
                                <span className="truncate pr-2">{log.title}</span>
                                <span className="shrink-0 font-bold font-mono">
                                  {log.amount > 0 ? "+" : ""}
                                  {log.amount.toFixed(2)}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* 5. RELATÓRIO DE ESTOQUE */}
                  {previewDoc.type === "relatorio_estoque" && previewDoc.data?.products && (
                    <div className="space-y-2 font-mono text-[10px]">
                      <div className="flex justify-between font-black text-neutral-900 mb-2 text-[11px]">
                        <span>TOTAL PRODUTOS:</span>
                        <span>{previewDoc.data.products.length}</span>
                      </div>
                      <div className="flex font-black border-b border-neutral-300 pb-1 text-neutral-800">
                        <span className="w-1/2">PRODUTO</span>
                        <span className="w-1/4 text-center">QTD</span>
                        <span className="w-1/4 text-right">PREÇO</span>
                      </div>
                      <div className="space-y-1">
                        {previewDoc.data.products.map((p: any, idx: number) => (
                          <div key={idx} className="flex items-baseline">
                            <span className="w-1/2 truncate font-medium text-neutral-900">
                              {p.name}
                            </span>
                            <span className="w-1/4 text-center font-bold text-neutral-800">
                              {p.quantity} {p.unit || ""}
                            </span>
                            <span className="w-1/4 text-right text-neutral-900">
                              {p.sellingPrice.toFixed(2)}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* 6. RELATÓRIO DE DÍVIDAS / FIADOS */}
                  {previewDoc.type === "relatorio_dividas" && previewDoc.data?.debts && (
                    <div className="space-y-2 font-mono text-[10px]">
                      <div className="flex font-black border-b border-neutral-300 pb-1 text-neutral-800">
                        <span className="w-2/5">CLIENTE</span>
                        <span className="w-1/4 text-center">DATA</span>
                        <span className="w-1/3 text-right">RESTANTE</span>
                      </div>
                      <div className="space-y-1">
                        {previewDoc.data.debts.map((item: any, idx: number) => (
                          <div key={idx} className="flex items-baseline">
                            <span className="w-2/5 truncate font-bold text-neutral-900">
                              {item.customerName}
                            </span>
                            <span className="w-1/4 text-center text-neutral-600">
                              {formatDate(item.timestamp)}
                            </span>
                            <span className="w-1/3 text-right font-black text-red-600">
                              {(item.totalAmount - item.amountPaid).toFixed(2)}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="my-4 border-t border-dashed border-neutral-400"></div>

                  {/* FOOTER */}
                  <div className="text-center text-[10px] space-y-1">
                    <p className="font-bold text-neutral-800">
                      {previewDoc.data?.shop?.message ||
                        user?.receiptMessage ||
                        "Obrigado pela preferência!"}
                    </p>
                    <div className="my-2 border-t border-dashed border-neutral-300"></div>
                    <p className="text-[9px] text-neutral-400 font-mono font-bold select-none uppercase tracking-wider">
                      Minha Banca — Gestão Comercial
                    </p>
                    <p className="text-[8px] text-neutral-400 font-mono select-none">
                      Documento gerado eletronicamente.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </PortalModal>
  );
}
