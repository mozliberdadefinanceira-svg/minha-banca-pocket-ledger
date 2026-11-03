import { useState, useEffect } from "react";
import { motion, AnimatePresence } from "motion/react";
import { Search, X, Package, User, FileText, Activity } from "lucide-react";
import { db } from "../db/db";
import { formatCurrency } from "../services/localeService";
import PortalModal from "./PortalModal";
import { useActiveBanca } from "../hooks/useActiveBanca";

interface GlobalSearchModalProps {
  isOpen: boolean;
  onClose: () => void;
  user: any;
}

export default function GlobalSearchModal({ isOpen, onClose, user }: GlobalSearchModalProps) {
  const { filterByBanca } = useActiveBanca(user);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<{ type: string; item: any }[]>([]);

  useEffect(() => {
    if (!isOpen) {
      setQuery("");
      setResults([]);
    }
  }, [isOpen]);

  useEffect(() => {
    if (query.trim().length < 2) {
      setResults([]);
      return;
    }

    const search = async () => {
      const q = query.toLowerCase();
      const allResults: { type: string; item: any }[] = [];

      const rawProducts = await db.products
        .filter((p) => !p.deleted && p.name.toLowerCase().includes(q))
        .toArray();
      const products = filterByBanca(rawProducts);
      products.forEach((p) => allResults.push({ type: "product", item: p }));

      const rawDebts = await db.debts
        .filter((d) => !d.deleted && d.customerName.toLowerCase().includes(q))
        .toArray();
      const debts = filterByBanca(rawDebts);
      debts.forEach((d) => allResults.push({ type: "debt", item: d }));

      const rawSales = await db.sales
        .filter(
          (s) =>
            !s.deleted &&
            (s.customerName?.toLowerCase().includes(q) ||
              (s.items || []).some((i) => i.name?.toLowerCase().includes(q))),
        )
        .toArray();
      const sales = filterByBanca(rawSales);
      sales.forEach((s) => allResults.push({ type: "sale", item: s }));

      const rawHistory = await db.history
        .filter((h) => h.title.toLowerCase().includes(q) || h.description.toLowerCase().includes(q))
        .toArray();
      const history = filterByBanca(rawHistory);
      history.forEach((h) => allResults.push({ type: "history", item: h }));

      setResults(allResults.slice(0, 50));
    };

    search();
  }, [query, filterByBanca]);

  if (!isOpen) return null;

  return (
    <PortalModal>
      <AnimatePresence>
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 bg-white flex flex-col"
        >
          <div className="flex items-center p-4 border-b border-neutral-100 bg-white shadow-sm">
            <Search className="w-5 h-5 text-neutral-400 mr-3" />
            <input
              autoFocus
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Pesquisar produtos, clientes, dívidas..."
              className="flex-1 outline-none text-sm font-medium text-neutral-800 bg-transparent"
            />
            <button
              onClick={onClose}
              className="p-2 bg-neutral-100 rounded-full text-neutral-500 hover:bg-neutral-200"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-2 bg-[#F3EDE2]">
            {query.trim().length >= 2 && results.length === 0 && (
              <div className="text-center text-neutral-400 mt-10 text-xs font-medium">
                Nenhum resultado encontrado.
              </div>
            )}
            {results.map((res, i) => (
              <div
                key={i}
                className="p-3 bg-white border border-neutral-100 rounded-xl flex items-center space-x-3"
              >
                <div className="w-10 h-10 rounded-full bg-neutral-100 flex items-center justify-center shrink-0">
                  {res.type === "product" && <Package className="w-5 h-5 text-orange-500" />}
                  {res.type === "debt" && <User className="w-5 h-5 text-red-500" />}
                  {res.type === "sale" && <FileText className="w-5 h-5 text-emerald-500" />}
                  {res.type === "history" && <Activity className="w-5 h-5 text-blue-500" />}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-bold text-neutral-800 truncate">
                    {res.type === "product"
                      ? res.item.name
                      : res.type === "debt"
                        ? res.item.customerName
                        : res.type === "sale"
                          ? `Venda: ${res.item.customerName || "Cliente Balcão"}`
                          : res.item.title}
                  </p>
                  <p className="text-xs text-neutral-500 truncate">
                    {res.type === "product"
                      ? `Stock: ${res.item.quantity} ${res.item.unit}`
                      : res.type === "debt"
                        ? `Dívida: ${formatCurrency(res.item.totalAmount - res.item.amountPaid, user?.country)}`
                        : res.type === "sale"
                          ? `Total: ${formatCurrency(res.item.totalValue, user?.country)}`
                          : res.item.description}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </motion.div>
      </AnimatePresence>
    </PortalModal>
  );
}
