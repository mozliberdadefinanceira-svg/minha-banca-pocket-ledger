import { useMemo } from "react";
import { motion, AnimatePresence } from "motion/react";
import { X, RotateCcw, Trash2, Package, User } from "lucide-react";
import { db, useLiveQuery } from "../db/db";
import { useActiveBanca } from "../hooks/useActiveBanca";
import { safeFormatDate } from "../lib/dateUtils";
import PortalModal from "./PortalModal";

interface TrashModalProps {
  isOpen: boolean;
  onClose: () => void;
  user: any;
}

export default function TrashModal({ isOpen, onClose, user }: TrashModalProps) {
  const { filterByBanca } = useActiveBanca(user);

  const rawDeletedProducts = useLiveQuery(
    () => db.products.filter((p) => !!p.deleted).toArray(),
    [],
    [],
  );
  const rawDeletedDebts = useLiveQuery(() => db.debts.filter((d) => !!d.deleted).toArray(), [], []);
  const rawDeletedSales = useLiveQuery(() => db.sales.filter((s) => !!s.deleted).toArray(), [], []);

  const deletedProducts = useMemo(
    () => filterByBanca(rawDeletedProducts),
    [rawDeletedProducts, filterByBanca],
  );
  const deletedDebts = useMemo(
    () => filterByBanca(rawDeletedDebts),
    [rawDeletedDebts, filterByBanca],
  );
  const deletedSales = useMemo(
    () => filterByBanca(rawDeletedSales),
    [rawDeletedSales, filterByBanca],
  );

  const handleRestore = async (table: string, id: number) => {
    try {
      if (table === "product")
        await db.products.update(id, { deleted: false, deletedAt: undefined });
      if (table === "debt") await db.debts.update(id, { deleted: false, deletedAt: undefined });
      if (table === "sale") await db.sales.update(id, { deleted: false, deletedAt: undefined });
    } catch (e) {
      console.error(e);
    }
  };

  const handlePermanentDelete = async (table: string, id: number) => {
    try {
      if (table === "product") await db.products.delete(id);
      if (table === "debt") await db.debts.delete(id);
      if (table === "sale") await db.sales.delete(id);
    } catch (e) {
      console.error(e);
    }
  };

  if (!isOpen) return null;

  return (
    <PortalModal>
      <AnimatePresence>
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 bg-neutral-900/50 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 10 }}
            className="bg-white rounded-2xl w-full max-w-md max-h-[80vh] flex flex-col shadow-xl"
          >
            <div className="flex items-center justify-between p-4 border-b border-neutral-100">
              <h3 className="font-black text-neutral-800 flex items-center space-x-2">
                <Trash2 className="w-5 h-5 text-red-500" />
                <span>Lixeira (3 Dias)</span>
              </h3>
              <button
                onClick={onClose}
                className="p-2 bg-neutral-100 rounded-full text-neutral-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {deletedProducts.length === 0 &&
                deletedDebts.length === 0 &&
                deletedSales.length === 0 && (
                  <p className="text-center text-xs text-neutral-400 py-4">Lixeira vazia.</p>
                )}

              {deletedProducts.map((p) => (
                <div
                  key={`p-${p.id}`}
                  className="flex items-center justify-between bg-neutral-50 p-3 rounded-xl border border-neutral-100"
                >
                  <div className="flex items-center space-x-2">
                    <Package className="w-4 h-4 text-orange-500" />
                    <div>
                      <p className="text-sm font-bold text-neutral-800">{p.name}</p>
                      <p className="text-xs text-neutral-500">
                        Apagado a: {safeFormatDate(p.deletedAt) || "Desconhecido"}
                      </p>
                    </div>
                  </div>
                  <div className="flex space-x-2">
                    <button
                      onClick={() => handleRestore("product", p.id!)}
                      className="p-2 bg-emerald-100 text-emerald-600 rounded-lg hover:bg-emerald-200"
                    >
                      <RotateCcw className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => handlePermanentDelete("product", p.id!)}
                      className="p-2 bg-red-100 text-red-600 rounded-lg hover:bg-red-200"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}

              {deletedDebts.map((d) => (
                <div
                  key={`d-${d.id}`}
                  className="flex items-center justify-between bg-neutral-50 p-3 rounded-xl border border-neutral-100"
                >
                  <div className="flex items-center space-x-2">
                    <User className="w-4 h-4 text-blue-500" />
                    <div>
                      <p className="text-sm font-bold text-neutral-800">Dívida: {d.customerName}</p>
                      <p className="text-xs text-neutral-500">
                        Apagado a: {safeFormatDate(d.deletedAt) || "Desconhecido"}
                      </p>
                    </div>
                  </div>
                  <div className="flex space-x-2">
                    <button
                      onClick={() => handleRestore("debt", d.id!)}
                      className="p-2 bg-emerald-100 text-emerald-600 rounded-lg hover:bg-emerald-200"
                    >
                      <RotateCcw className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => handlePermanentDelete("debt", d.id!)}
                      className="p-2 bg-red-100 text-red-600 rounded-lg hover:bg-red-200"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </motion.div>
        </motion.div>
      </AnimatePresence>
    </PortalModal>
  );
}
