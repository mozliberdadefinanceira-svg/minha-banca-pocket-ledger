import { verifyLocalPin } from "../lib/localPin";
import { ADMIN_PHONE } from "../lib/country";
import { getLocaleConfig } from "../services/localeService";
import { safeParseDate, safeFormatDate } from "../lib/dateUtils";
import { useState, useRef, useEffect } from "react";
import { motion, AnimatePresence } from "motion/react";
import {
  User,
  Store,
  Phone,
  ShieldAlert,
  Shield,
  Trash2,
  LogOut,
  Check,
  AlertTriangle,
  RefreshCw,
  Camera,
  Settings,
  ChevronLeft,
  ChevronRight,
  Package,
  Receipt,
  History,
  TrendingUp,
  Plus,
  FileText,
  Printer,
  X,
  Lock,
  KeyRound,
  Edit,
  Tv,
  Play,
} from "lucide-react";
import { db } from "../db/db";
import { db as firestoreDb, storage, auth, setDoc } from "../firebase";
import { doc } from "@/app/shims/firestore";
import { ref, uploadString, getDownloadURL } from "@/app/shims/storage";
import { triggerProcessing } from "../lib/processing";
import { syncDataToCloud, getCanonicalUid, clearCloudUserCollection } from "../firebase";
import { safeLocalStorage } from "../lib/safeStorage";
import { getUnits, toggleUnit, addCustomUnit, deleteCustomUnit, UnitConfig } from "../lib/units";
import { BackupAndRecoverySection } from "./BackupAndRecoverySection";
import { AboutSection } from "./AboutSection";
import TeamManagementSection from "./TeamManagementSection";
import PortalModal from "./PortalModal";
import SquarePinInput from "./SquarePinInput";
import { usePrintStore } from "../lib/printService";
import { forceUnlockScroll } from "../lib/scrollLock";
import { useActiveBanca } from "../hooks/useActiveBanca";
import { updateBanca, syncUserPhotoToMemberships } from "../services/teamService";
import { updateShopNameAndPartnerCode } from "../services/partnerService";
import { getUserRoleInfo } from "../services/profileService";
import PlanSubscriptionSection from "./PlanSubscriptionSection";
import AppearanceSettingsCard from "./AppearanceSettingsCard";
import { LilasBalanceCard } from "./LilasBalanceCard";

interface ProfileTabProps {
  user: any;
  onUserUpdate: (updatedUser: any) => void;
  onLogout: () => void;
  isDesktop?: boolean;
  onTabChange?: (tab: string) => void;
  onViewPlans?: (planId?: string) => void;
  initialSubView?: "main" | "documents";
  onOpenVideoPresentation?: () => void;
}

const AVATAR_PRESETS = [
  { id: 1, bg: "from-orange-500 to-amber-500", text: "text-white" },
  { id: 2, bg: "from-emerald-500 to-teal-500", text: "text-white" },
  { id: 3, bg: "from-blue-500 to-indigo-500", text: "text-white" },
  { id: 4, bg: "from-purple-500 to-fuchsia-500", text: "text-white" },
  { id: 5, bg: "from-rose-500 to-pink-500", text: "text-white" },
  { id: 6, bg: "from-neutral-700 to-neutral-900", text: "text-white" },
];

// Helper to downscale and compress images to keep database lightweight
const resizeImage = (base64Str: string): Promise<string> => {
  return new Promise((resolve) => {
    const img = new Image();
    img.src = base64Str;
    img.onload = () => {
      const canvas = document.createElement("canvas");
      const MAX_WIDTH = 250;
      const MAX_HEIGHT = 250;
      let width = img.width;
      let height = img.height;

      if (width > height) {
        if (width > MAX_WIDTH) {
          height *= MAX_WIDTH / width;
          width = MAX_WIDTH;
        }
      } else {
        if (height > MAX_HEIGHT) {
          width *= MAX_HEIGHT / height;
          height = MAX_HEIGHT;
        }
      }
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL("image/jpeg", 0.8));
      } else {
        resolve(base64Str);
      }
    };
    img.onerror = () => {
      resolve(base64Str);
    };
  });
};

export default function ProfileTab({
  user,
  onUserUpdate,
  onLogout,
  isDesktop = false,
  onTabChange,
  onViewPlans,
  initialSubView,
  onOpenVideoPresentation,
}: ProfileTabProps) {
  const { activeBanca, isPrincipal, isOwner, effectivePermissions, filterByBanca } =
    useActiveBanca(user);
  const roleInfo = getUserRoleInfo(user, activeBanca, null);

  const renderVideoPresentationCard = () => {
    const isWatched = Boolean(user?.videoPresentationState?.watched);
    return (
      <div className="bg-white rounded-2xl border border-neutral-200 p-5 sm:p-6 shadow-xs space-y-4 animate-fade-in">
        <div className="flex items-center justify-between border-b border-neutral-100 pb-3">
          <div className="flex items-center space-x-3">
            <div className="w-9 h-9 rounded-xl bg-orange-50 border border-orange-100 flex items-center justify-center text-[#F97316] shrink-0">
              <Tv className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-black text-neutral-800 uppercase tracking-wider">
                Vídeo de Apresentação
              </h3>
              <p className="text-[11px] text-neutral-400 mt-0.5">
                Tutorial do Minha Banca (~10 min)
              </p>
            </div>
          </div>

          {isWatched && (
            <span className="bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold px-2.5 py-1 rounded-full flex items-center gap-1">
              <Check className="w-3 h-3 text-emerald-600" />
              <span>Já assistido</span>
            </span>
          )}
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-1">
          <p className="text-xs text-neutral-500 leading-relaxed max-w-md">
            Assista ao vídeo de apresentação para aprender a utilizar todas as funcionalidades do
            sistema (vendas, dívidas, estoque e relatórios).
          </p>

          <button
            type="button"
            onClick={() => onOpenVideoPresentation && onOpenVideoPresentation()}
            className="shrink-0 bg-[#F97316] hover:bg-[#EA580C] text-white font-bold text-xs py-2.5 px-4 rounded-xl shadow-xs transition-all flex items-center justify-center gap-2 cursor-pointer active:scale-98"
          >
            <Play className="w-4 h-4 fill-white" />
            <span>Assistir Vídeo</span>
          </button>
        </div>
      </div>
    );
  };

  // Subview state for embedded documents view inside Configurações
  const [activeSubView, setActiveSubView] = useState<"main" | "documents">(
    initialSubView || "main",
  );

  // Mobile navigation state ('profile' | 'settings')
  const [mobileSubView, setMobileSubView] = useState<"profile" | "settings">("profile");

  // Document settings states
  const [ownerName, setOwnerName] = useState(activeBanca.ownerName || user.fullName || "");
  const [bancaPhone, setBancaPhone] = useState(
    activeBanca.phone || activeBanca.ownerPhone || user.phone || "",
  );
  const [bancaAddress, setBancaAddress] = useState(activeBanca.address || "");
  const [bancaTaxId, setBancaTaxId] = useState(activeBanca.taxId || "");
  const [receiptMessage, setReceiptMessage] = useState(activeBanca.receiptMessage || "");
  const [docSettingsError, setDocSettingsError] = useState("");

  // Input file reference
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Edit Shop Name states
  const [editedShopName, setEditedShopName] = useState(activeBanca.name || "");
  const [shopNameError, setShopNameError] = useState("");

  // Collapsible cards state
  const [isEditingShopName, setIsEditingShopName] = useState(false);
  const [isEditingDocSettings, setIsEditingDocSettings] = useState(false);

  // Synchronize state when activeBanca changes
  useEffect(() => {
    setEditedShopName(activeBanca.name || "");
    setOwnerName(activeBanca.ownerName || user.fullName || "");
    setBancaPhone(activeBanca.phone || activeBanca.ownerPhone || user.phone || "");
    setBancaAddress(activeBanca.address || "");
    setBancaTaxId(activeBanca.taxId || "");
    setReceiptMessage(activeBanca.receiptMessage || "");
  }, [activeBanca, user]);

  // Dual confirmation state & PIN security
  const [confirmStep, setConfirmStep] = useState<number>(0); // 0 = none, 1 = PIN check, 2 = final confirmation
  const [targetDeletion, setTargetDeletion] = useState<
    "estoque" | "vendas" | "dividas" | "historico" | "financeiro" | "completo" | null
  >(null);
  const [deletionPin, setDeletionPin] = useState<string>("");
  const [deletionPinError, setDeletionPinError] = useState<string>("");

  // Units state
  const [units, setUnits] = useState<UnitConfig[]>(() => getUnits());
  const [newUnitLabel, setNewUnitLabel] = useState("");
  const [unitError, setUnitError] = useState("");

  const handleToggleUnit = (id: string) => {
    const updated = toggleUnit(id);
    setUnits(updated);
  };

  const handleAddUnit = (e: React.FormEvent) => {
    e.preventDefault();
    setUnitError("");
    if (!newUnitLabel.trim()) return;
    try {
      const updated = addCustomUnit(newUnitLabel.trim());
      setUnits(updated);
      setNewUnitLabel("");
      triggerProcessing("Atualização concluída com sucesso.", 2000, "success");
    } catch (err: any) {
      setUnitError(err.message || "Erro ao adicionar unidade.");
    }
  };

  const handleDeleteCustomUnit = (id: string) => {
    const updated = deleteCustomUnit(id);
    setUnits(updated);
    triggerProcessing("Atualização concluída com sucesso.", 2000, "success");
  };

  // Calculate 90-day protection for Shop Name (Only applies to Principal Banca)
  const lastChangeDate = safeParseDate(user.lastShopNameChangeDate);
  const ninetyDaysInMs = 90 * 24 * 60 * 60 * 1000;
  const nextPermittedChangeDate = lastChangeDate
    ? new Date(lastChangeDate.getTime() + ninetyDaysInMs)
    : null;
  const isShopNameLocked =
    isPrincipal && nextPermittedChangeDate ? nextPermittedChangeDate.getTime() > Date.now() : false;
  const daysRemaining = nextPermittedChangeDate
    ? Math.ceil((nextPermittedChangeDate.getTime() - Date.now()) / (1000 * 60 * 60 * 24))
    : 0;

  const canEditSettings = isOwner || effectivePermissions.canEditSettings;

  // Get active avatar preset styling
  const avatarPreset =
    AVATAR_PRESETS.find((p) => p.id === (user.avatarId || 1)) || AVATAR_PRESETS[0];

  const getInitials = (name: string) => {
    if (!name) return "B";
    return name
      .trim()
      .split(" ")
      .map((n) => n[0])
      .slice(0, 2)
      .join("")
      .toUpperCase();
  };

  // Click on profile photo handler
  const handlePhotoClick = () => {
    fileInputRef.current?.click();
  };

  // Change image file handler
  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (user.firebaseUid?.startsWith("demo-uid-")) {
      alert("Esta funcionalidade não está disponível no modo de demonstração.");
      return;
    }
    if (!user || !user.phone) {
      alert("Não é possível alterar a foto sem um número de telefone associado.");
      return;
    }
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async (event) => {
      const rawBase64 = event.target?.result as string;
      try {
        const resizedBase64 = await resizeImage(rawBase64);

        // PHASE 1: Update locally INSTANTLY so the user sees the photo immediately
        const tempUpdatedUser = {
          ...user,
          avatarPhoto: resizedBase64,
        };

        const localUserRecord = await db.users.where("phone").equals(user.phone).first();
        if (localUserRecord && localUserRecord.id) {
          tempUpdatedUser.id = localUserRecord.id;
          await db.users.update(localUserRecord.id, {
            avatarPhoto: resizedBase64,
          });
        } else {
          const newId = await db.users.add({
            fullName: user.fullName || "",
            shopName: user.shopName || "",
            phone: user.phone,
            pin: user.pin || "",
            avatarId: user.avatarId || 1,
            avatarPhoto: resizedBase64,
            onboardingAnswers: user.onboardingAnswers || {},
            createdAt: user.createdAt ? new Date(user.createdAt) : new Date(),
          });
          tempUpdatedUser.id = newId;
        }

        safeLocalStorage.setItem("minha_banca_user", JSON.stringify(tempUpdatedUser));
        onUserUpdate(tempUpdatedUser);
        triggerProcessing("A atualizar foto de perfil...", 1500, "success");

        // PHASE 2: Sync and secure cloud storage in the background
        let finalPhotoUrl = resizedBase64;
        try {
          // Attempt Firebase Storage Upload
          const storageRef = ref(storage, `avatars/${user.phone}`);
          await uploadString(storageRef, resizedBase64, "data_url");
          finalPhotoUrl = await getDownloadURL(storageRef);
          console.log("Firebase Storage upload succeeded:", finalPhotoUrl);
        } catch (storageErr) {
          console.warn(
            "Firebase Storage upload failed, falling back to Base64 in Firestore:",
            storageErr,
          );
          // Fallback directly to the resizedBase64 in Firestore document
          finalPhotoUrl = resizedBase64;
        }

        const finalUpdatedUser = {
          ...user,
          avatarPhoto: finalPhotoUrl,
        };

        // Save final URL/Base64 locally
        const latestLocalUserRecord = await db.users.where("phone").equals(user.phone).first();
        if (latestLocalUserRecord && latestLocalUserRecord.id) {
          finalUpdatedUser.id = latestLocalUserRecord.id;
          await db.users.update(latestLocalUserRecord.id, {
            avatarPhoto: finalPhotoUrl,
          });
        } else {
          const newId = await db.users.add({
            fullName: user.fullName || "",
            shopName: user.shopName || "",
            phone: user.phone,
            pin: user.pin || "",
            avatarId: user.avatarId || 1,
            avatarPhoto: finalPhotoUrl,
            onboardingAnswers: user.onboardingAnswers || {},
            createdAt: user.createdAt ? new Date(user.createdAt) : new Date(),
          });
          finalUpdatedUser.id = newId;
        }

        // Save final URL/Base64 in Firestore
        const tempUid = user.firebaseUid || auth.currentUser?.uid;
        if (tempUid) {
          const firebaseUid = await getCanonicalUid(tempUid);
          const userDocRef = doc(firestoreDb, "users", firebaseUid);
          await setDoc(userDocRef, { avatarPhoto: finalPhotoUrl }, { merge: true });

          // Also update users/{user.phone} doc if different, preventing split-doc inconsistency
          if (user.phone && user.phone !== firebaseUid) {
            setDoc(
              doc(firestoreDb, "users", user.phone),
              { avatarPhoto: finalPhotoUrl },
              { merge: true },
            ).catch(() => {});
          }

          // Sync photo to all team membership documents in Firestore & Dexie
          syncUserPhotoToMemberships(firebaseUid, finalPhotoUrl).catch((e) =>
            console.warn("syncUserPhotoToMemberships error:", e),
          );

          // Explicit call to the cloud synchronization engine
          try {
            await syncDataToCloud(firebaseUid);
          } catch (syncErr) {
            console.warn("Silent sync call after photo upload returned an error:", syncErr);
          }

          // Trigger PHOTO_UPDATED push notification
          fetch("/api/notify-event", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              eventName: "PHOTO_UPDATED",
              uid: firebaseUid,
            }),
          }).catch((e) => console.error("Photo updated push failed:", e));
        }

        // Final local refresh and notification
        safeLocalStorage.setItem("minha_banca_user", JSON.stringify(finalUpdatedUser));
        onUserUpdate(finalUpdatedUser);

        triggerProcessing("Foto de perfil atualizada e salva com sucesso!", 2000, "success");
      } catch (err) {
        console.error("Failed to update avatar photo:", err);
        triggerProcessing("Erro ao atualizar foto de perfil.", 2000, "error");
      }
    };
    reader.readAsDataURL(file);
  };

  // Save new Shop Name handler
  const handleSaveShopName = async (e: React.FormEvent) => {
    e.preventDefault();
    if (user.firebaseUid?.startsWith("demo-uid-")) {
      alert("Esta funcionalidade não está disponível no modo de demonstração.");
      return;
    }
    if (!user || !user.phone) {
      setShopNameError("Não é possível salvar sem um número de telefone associado.");
      return;
    }
    setShopNameError("");

    if (isShopNameLocked) {
      setShopNameError(`Alteração bloqueada por mais ${daysRemaining} dias.`);
      return;
    }

    if (!editedShopName.trim()) {
      setShopNameError("O nome da banca não pode estar vazio.");
      return;
    }

    if (!canEditSettings) {
      setShopNameError("Não tem permissão para alterar configurações desta banca.");
      return;
    }

    try {
      if (!isPrincipal) {
        await updateBanca(activeBanca.id, { name: editedShopName.trim() }, user);
        triggerProcessing("Nome da banca atualizado.", 2000, "success");
        setIsEditingShopName(false);
        return;
      }

      const newShopName = editedShopName.trim();
      const confirmChange = window.confirm(
        "ATENÇÃO: O nome da banca será alterado e o seu código de parceiro (link de convite) também será atualizado para refletir o novo nome.\n\n" +
          "Os links e códigos antigos continuarão funcionando normalmente.\n\n" +
          "Deseja continuar com a alteração?",
      );

      if (!confirmChange) return;

      const newPartnerCode = await updateShopNameAndPartnerCode(
        user.firebaseUid || user.phone,
        user.phone,
        user.fullName,
        newShopName,
        user.partnerCode,
      );

      const updatedUser = {
        ...user,
        shopName: newShopName,
        partnerCode: newPartnerCode || user.partnerCode,
        lastShopNameChangeDate: new Date(),
      };

      const existingLocalUser = await db.users.where("phone").equals(user.phone).first();
      if (existingLocalUser && existingLocalUser.id) {
        updatedUser.id = existingLocalUser.id;
        await db.users.update(existingLocalUser.id, {
          shopName: updatedUser.shopName,
          lastShopNameChangeDate: updatedUser.lastShopNameChangeDate,
        });
      } else {
        const newId = await db.users.add({
          fullName: user.fullName || "",
          shopName: updatedUser.shopName,
          phone: user.phone,
          pin: user.pin || "",
          avatarId: user.avatarId || 1,
          avatarPhoto: user.avatarPhoto || "",
          onboardingAnswers: user.onboardingAnswers || {},
          lastShopNameChangeDate: updatedUser.lastShopNameChangeDate,
          createdAt: user.createdAt ? new Date(user.createdAt) : new Date(),
        });
        updatedUser.id = newId;
      }

      safeLocalStorage.setItem("minha_banca_user", JSON.stringify(updatedUser));
      onUserUpdate(updatedUser);

      triggerProcessing("Alterações guardadas com sucesso.", 2000, "success");
      setIsEditingShopName(false);
    } catch (err) {
      console.error(err);
      setShopNameError("Erro ao atualizar nome da banca.");
    }
  };

  const handleSaveDocumentSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (user.firebaseUid?.startsWith("demo-uid-")) {
      alert("Esta funcionalidade não está disponível no modo de demonstração.");
      return;
    }
    if (!user || !user.phone) {
      setDocSettingsError("Não é possível salvar sem um número de telefone associado.");
      return;
    }

    if (!canEditSettings) {
      setDocSettingsError("Não tem permissão para alterar configurações desta banca.");
      return;
    }

    setDocSettingsError("");

    try {
      if (!isPrincipal) {
        await updateBanca(
          activeBanca.id,
          {
            ownerName: ownerName.trim(),
            phone: bancaPhone.trim(),
            address: bancaAddress.trim(),
            taxId: bancaTaxId.trim(),
            receiptMessage: receiptMessage.trim(),
          },
          user,
        );
        triggerProcessing("Dados dos documentos atualizados.", 2000, "success");
        setIsEditingDocSettings(false);
        return;
      }

      const updatedUser = {
        ...user,
        ownerName: ownerName.trim(),
        bancaPhone: bancaPhone.trim(),
        bancaAddress: bancaAddress.trim(),
        bancaTaxId: bancaTaxId.trim(),
        receiptMessage: receiptMessage.trim(),
      };

      const existingLocalUser = await db.users.where("phone").equals(user.phone).first();
      if (existingLocalUser && existingLocalUser.id) {
        updatedUser.id = existingLocalUser.id;
        await db.users.update(existingLocalUser.id, {
          ownerName: updatedUser.ownerName,
          bancaPhone: updatedUser.bancaPhone,
          bancaAddress: updatedUser.bancaAddress,
          bancaTaxId: updatedUser.bancaTaxId,
          receiptMessage: updatedUser.receiptMessage,
        });
      }

      safeLocalStorage.setItem("minha_banca_user", JSON.stringify(updatedUser));
      onUserUpdate(updatedUser);

      triggerProcessing("Dados dos documentos atualizados.", 2000, "success");
      setIsEditingDocSettings(false);
    } catch (err) {
      console.error(err);
      setDocSettingsError("Erro ao atualizar dados dos documentos.");
    }
  };

  // Compact rendering functions for Shop Name and Document Settings
  const renderShopNameCard = () => {
    return (
      <div className="bg-white rounded-2xl border border-neutral-200 p-5 shadow-xs transition-all">
        {!isEditingShopName ? (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center space-x-3 min-w-0 pr-2">
                <div className="p-2.5 bg-orange-50 text-[#F97316] rounded-xl shrink-0">
                  <Store className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <span className="text-[10px] font-black text-neutral-400 uppercase tracking-widest block">
                    Nome Comercial da Banca
                  </span>
                  <p className="text-sm font-black text-neutral-800 truncate mt-0.5">
                    {activeBanca.name || "Minha Banca"}
                  </p>
                </div>
              </div>

              {!isShopNameLocked ? (
                <button
                  type="button"
                  disabled={!canEditSettings}
                  onClick={() => setIsEditingShopName(true)}
                  className="px-3 py-2 bg-neutral-100 hover:bg-neutral-200 text-neutral-800 text-xs font-bold rounded-xl transition-all cursor-pointer flex items-center space-x-1.5 shrink-0 active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <Edit className="w-3.5 h-3.5 text-[#F97316]" />
                  <span>Alterar nome</span>
                </button>
              ) : (
                <span className="px-2.5 py-1 bg-amber-50 text-amber-700 border border-amber-200 text-[10px] font-bold rounded-lg shrink-0 flex items-center space-x-1">
                  <Lock className="w-3 h-3 text-amber-500" />
                  <span>Protegido ({daysRemaining}d)</span>
                </span>
              )}
            </div>

            {isShopNameLocked && (
              <div className="pt-2.5 border-t border-neutral-100 flex items-center space-x-2 text-[11px] text-amber-700">
                <ShieldAlert className="w-4 h-4 text-amber-500 shrink-0" />
                <span>
                  Proteção de 90 dias ativa. Próxima alteração:{" "}
                  <strong>{safeFormatDate(nextPermittedChangeDate, "pt-PT") || "Em breve"}</strong>
                </span>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex items-center justify-between border-b border-neutral-100 pb-3">
              <div>
                <h3 className="text-xs font-black text-neutral-800 uppercase tracking-wider">
                  Alterar Nome Comercial da Banca
                </h3>
                <p className="text-[10px] text-neutral-400">
                  Este nome será exibido nos recibos e em toda a banca
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setIsEditingShopName(false);
                  setShopNameError("");
                  setEditedShopName(activeBanca.name || "");
                }}
                className="p-1 text-neutral-400 hover:text-neutral-600 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveShopName} className="space-y-3.5">
              <div>
                <label className="block text-[10px] font-bold text-neutral-500 uppercase tracking-wider mb-1.5">
                  Novo Nome Comercial
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                    <Store className="h-4 w-4 text-neutral-400" />
                  </div>
                  <input
                    type="text"
                    required
                    placeholder="E.g. Banca Central, Mercearia Silva"
                    disabled={isShopNameLocked || !canEditSettings}
                    value={editedShopName}
                    onChange={(e) => setEditedShopName(e.target.value)}
                    className="block w-full pl-9 pr-3 py-2.5 border border-neutral-200 bg-white rounded-xl text-xs font-medium text-neutral-800 focus:outline-none focus:ring-2 focus:ring-[#F97316] transition-all disabled:opacity-60 disabled:bg-neutral-50"
                  />
                </div>
              </div>

              <div className="bg-amber-50/70 border border-amber-200/80 rounded-xl p-2.5 text-[10.5px] text-amber-800 flex items-start space-x-1.5 leading-snug">
                <ShieldAlert className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <p>
                  Atenção: Por segurança comercial, o nome da banca principal fica bloqueado durante
                  90 dias após cada alteração.
                </p>
              </div>

              {shopNameError && (
                <p className="text-xs text-red-600 font-bold bg-red-50 p-2.5 rounded-lg border border-red-200">
                  {shopNameError}
                </p>
              )}

              <div className="flex items-center space-x-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setIsEditingShopName(false);
                    setShopNameError("");
                    setEditedShopName(activeBanca.name || "");
                  }}
                  className="flex-1 bg-neutral-100 hover:bg-neutral-200 text-neutral-700 text-xs font-black py-2.5 rounded-xl transition-all cursor-pointer text-center"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={!canEditSettings || isShopNameLocked}
                  className="flex-1 bg-[#F97316] hover:bg-[#EA580C] text-white text-xs font-black py-2.5 rounded-xl shadow-xs transition-all cursor-pointer flex items-center justify-center space-x-1.5 active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <Check className="w-4 h-4 stroke-[3]" />
                  <span>Salvar Nome</span>
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    );
  };

  const renderDocSettingsCard = () => {
    const hasConfiguredDocs = Boolean(
      bancaAddress?.trim() || bancaTaxId?.trim() || receiptMessage?.trim(),
    );

    return (
      <div className="bg-white rounded-2xl border border-neutral-200 p-5 shadow-xs transition-all">
        {!isEditingDocSettings ? (
          <div className="flex items-center justify-between">
            <div className="flex items-center space-x-3 min-w-0 pr-2">
              <div className="p-2.5 bg-blue-50 text-blue-600 rounded-xl shrink-0">
                <FileText className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center space-x-2">
                  <span className="text-[10px] font-black text-neutral-400 uppercase tracking-widest block">
                    Dados dos Documentos
                  </span>
                  {hasConfiguredDocs ? (
                    <span className="px-1.5 py-0.5 bg-emerald-100 text-emerald-800 text-[9px] font-black rounded-md uppercase shrink-0">
                      ✓ Configurado
                    </span>
                  ) : (
                    <span className="px-1.5 py-0.5 bg-neutral-100 text-neutral-500 text-[9px] font-bold rounded-md uppercase shrink-0">
                      Opcional
                    </span>
                  )}
                </div>
                <p className="text-xs font-medium text-neutral-600 truncate mt-0.5">
                  {hasConfiguredDocs
                    ? [bancaAddress, bancaTaxId ? `NUIT: ${bancaTaxId}` : "", receiptMessage]
                        .filter(Boolean)
                        .join(" • ")
                    : "Endereço comercial, NUIT e mensagem de recibo."}
                </p>
              </div>
            </div>

            <button
              type="button"
              disabled={!canEditSettings}
              onClick={() => setIsEditingDocSettings(true)}
              className="px-3 py-2 bg-neutral-100 hover:bg-neutral-200 text-neutral-800 text-xs font-bold rounded-xl transition-all cursor-pointer flex items-center space-x-1.5 shrink-0 active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Edit className="w-3.5 h-3.5 text-blue-600" />
              <span>{hasConfiguredDocs ? "Editar dados" : "Configurar"}</span>
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex items-center justify-between border-b border-neutral-100 pb-3">
              <div>
                <h3 className="text-xs font-black text-neutral-800 uppercase tracking-wider">
                  Configurar Dados dos Documentos e Recibos
                </h3>
                <p className="text-[10px] text-neutral-400">
                  Informações opcionais que serão exibidas nas suas impressões e recibos
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setIsEditingDocSettings(false);
                  setDocSettingsError("");
                }}
                className="p-1 text-neutral-400 hover:text-neutral-600 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveDocumentSettings} className="space-y-3.5">
              <div>
                <label className="block text-[10px] font-bold text-neutral-500 uppercase tracking-wider mb-1">
                  {user.country === "BR" ? "CPF / CNPJ Comercial" : "NUIT Comercial"}
                </label>
                <input
                  type="text"
                  disabled={!canEditSettings}
                  placeholder={
                    user.country === "BR" ? "Digite o CPF ou CNPJ" : "Digite o NUIT da Banca"
                  }
                  value={bancaTaxId}
                  onChange={(e) => setBancaTaxId(e.target.value)}
                  className="block w-full px-3 py-2.5 border border-neutral-200 bg-white rounded-xl text-xs font-medium text-neutral-800 focus:outline-none focus:ring-2 focus:ring-[#F97316] transition-all disabled:opacity-60 disabled:bg-neutral-50"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold text-neutral-500 uppercase tracking-wider mb-1">
                  Endereço Comercial da Banca
                </label>
                <input
                  type="text"
                  disabled={!canEditSettings}
                  placeholder="E.g. Mercado Central, Banca nº 12"
                  value={bancaAddress}
                  onChange={(e) => setBancaAddress(e.target.value)}
                  className="block w-full px-3 py-2.5 border border-neutral-200 bg-white rounded-xl text-xs font-medium text-neutral-800 focus:outline-none focus:ring-2 focus:ring-[#F97316] transition-all disabled:opacity-60 disabled:bg-neutral-50"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold text-neutral-500 uppercase tracking-wider mb-1">
                  Mensagem de Agradecimento no Recibo
                </label>
                <input
                  type="text"
                  disabled={!canEditSettings}
                  placeholder="E.g. Obrigado pela preferência! Volte sempre."
                  value={receiptMessage}
                  onChange={(e) => setReceiptMessage(e.target.value)}
                  className="block w-full px-3 py-2.5 border border-neutral-200 bg-white rounded-xl text-xs font-medium text-neutral-800 focus:outline-none focus:ring-2 focus:ring-[#F97316] transition-all disabled:opacity-60 disabled:bg-neutral-50"
                />
              </div>

              {docSettingsError && (
                <p className="text-xs text-red-600 font-bold bg-red-50 p-2.5 rounded-lg border border-red-200">
                  {docSettingsError}
                </p>
              )}

              <div className="flex items-center space-x-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setIsEditingDocSettings(false);
                    setDocSettingsError("");
                  }}
                  className="flex-1 bg-neutral-100 hover:bg-neutral-200 text-neutral-700 text-xs font-black py-2.5 rounded-xl transition-all cursor-pointer text-center"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={!canEditSettings}
                  className="flex-1 bg-neutral-900 hover:bg-neutral-800 text-white text-xs font-black py-2.5 rounded-xl shadow-xs transition-all cursor-pointer flex items-center justify-center space-x-1.5 active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <Check className="w-4 h-4 text-[#F97316] stroke-[3]" />
                  <span>Guardar Dados</span>
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    );
  };

  // Triggering the deletions with PIN protection
  const initiateDeletion = (type: typeof targetDeletion) => {
    if (!isOwner) {
      alert(
        "Apenas o proprietário da banca pode executar limpeza de dados comerciais ou restauração de fábrica.",
      );
      return;
    }
    if (user.firebaseUid?.startsWith("demo-uid-")) {
      alert("Esta funcionalidade não está disponível no modo de demonstração.");
      return;
    }
    setTargetDeletion(type);
    setDeletionPin("");
    setDeletionPinError("");
    setConfirmStep(1); // Step 1: PIN verification
  };

  const handleVerifyDeletionPin = async () => {
    setDeletionPinError("");
    if (!deletionPin || deletionPin.length !== 4) {
      setDeletionPinError("Introduza o PIN completo de 4 dígitos.");
      return;
    }

    if (!(await verifyLocalPin(deletionPin, await db.users.where("phone").equals(user.phone).first() || user))) {
      setDeletionPinError("PIN de segurança incorreto. Tente novamente.");
      setDeletionPin("");
      return;
    }

    // PIN validated successfully -> proceed to final confirmation step
    setConfirmStep(2);
  };

  const executeDeletion = async () => {
    if (!targetDeletion) return;

    try {
      let actionMsg = "";
      if (targetDeletion === "estoque") {
        await db.products.clear();
        await clearCloudUserCollection("products");
        actionMsg = "Limpando estoque físico...";
      } else if (targetDeletion === "vendas") {
        await db.sales.clear();
        await clearCloudUserCollection("sales");
        actionMsg = "Limpando registros de vendas...";
      } else if (targetDeletion === "dividas") {
        await db.debts.clear();
        await clearCloudUserCollection("debts");
        actionMsg = "Limpando contas de dívidas...";
      } else if (targetDeletion === "historico") {
        await db.history.clear();
        await db.metrics.clear();
        await clearCloudUserCollection("history");
        await clearCloudUserCollection("metrics");
        actionMsg = "Limpando extrato comercial...";
      } else if (targetDeletion === "financeiro") {
        await db.history.clear(); // Reset ledger log
        await db.metrics.clear();
        await clearCloudUserCollection("history");
        await clearCloudUserCollection("metrics");
        actionMsg = "Reiniciando painel financeiro...";
      } else if (targetDeletion === "completo") {
        await Promise.all([
          db.products.clear(),
          db.sales.clear(),
          db.debts.clear(),
          db.history.clear(),
          db.metrics.clear(),
          clearCloudUserCollection("products"),
          clearCloudUserCollection("sales"),
          clearCloudUserCollection("debts"),
          clearCloudUserCollection("history"),
          clearCloudUserCollection("metrics"),
        ]);
        actionMsg = "Restaurando banca de fábrica...";
      }

      triggerProcessing(actionMsg, 3000);

      setConfirmStep(0);
      setTargetDeletion(null);
    } catch (err) {
      console.error(err);
      alert("Erro ao excluir dados.");
    }
  };

  const getDeletionTexts = () => {
    switch (targetDeletion) {
      case "estoque":
        return {
          title: "Limpar Estoque",
          desc1:
            "Tem certeza que deseja apagar todos os produtos do estoque? Esta ação é permanente e não poderá ser desfeita.",
          desc2:
            "Última confirmação de segurança. Todos os produtos serão limpos permanentemente do seu estoque físico.",
        };
      case "vendas":
        return {
          title: "Limpar Vendas",
          desc1:
            "Tem certeza que deseja apagar todo o registo de vendas efetuadas? Esta ação removerá todas as faturas e relatórios.",
          desc2: "Última confirmação. Todo o histórico de vendas será eliminado definitivamente.",
        };
      case "dividas":
        return {
          title: "Limpar Dívidas",
          desc1:
            "Tem certeza que deseja remover todos os registos de dívidas de clientes e da própria banca?",
          desc2:
            "Última confirmação de segurança. Todas as dívidas e fiados pendentes serão removidos permanentemente.",
        };
      case "historico":
        return {
          title: "Limpar Histórico",
          desc1:
            "Tem certeza que deseja apagar o histórico completo de transações e logs financeiros?",
          desc2:
            "Última confirmação. O histórico de atividades comerciais será limpo por completo.",
        };
      case "financeiro":
        return {
          title: "Limpar Painel Financeiro",
          desc1:
            "Tem certeza que deseja repor a zero o painel financeiro? Isso limpará as métricas de Saldo e Lucro acumulado.",
          desc2: `Última confirmação. Os saldos financeiros do painel serão redefinidos para 0,00 ${getLocaleConfig(user?.country).currencySymbol}.`,
        };
      case "completo":
        return {
          title: "Reset Completo",
          desc1:
            "ATENÇÃO CRÍTICA! Esta opção vai apagar SIMULTANEAMENTE todo o estoque, vendas, dívidas, histórico e painel financeiro.",
          desc2:
            "ÚLTIMO AVISO! A sua banca será totalmente limpa. Todos os dados comerciais serão destruídos permanentemente.",
        };
      default:
        return { title: "", desc1: "", desc2: "" };
    }
  };

  const texts = getDeletionTexts();

  const generateReportFromProfile = async (reportType: string) => {
    try {
      triggerProcessing("A preparar documento...", 1000, "success");
      const rawSales = await db.sales.toArray();
      const rawProducts = await db.products.toArray();
      const rawDebts = await db.debts.toArray();
      const rawHistoryLogs = await db.history.toArray();

      const sales = filterByBanca(rawSales);
      const products = filterByBanca(rawProducts);
      const debts = filterByBanca(rawDebts);
      const historyLogs = filterByBanca(rawHistoryLogs);
      const now = new Date();

      let doc: any = null;

      if (reportType === "relatorio_diario") {
        const todaySales = sales.filter(
          (s) => new Date(s.timestamp).toDateString() === now.toDateString(),
        );
        const totalSales = todaySales.reduce((acc, s) => acc + s.totalValue, 0);
        const totalReceived = todaySales.reduce((acc, s) => acc + s.amountPaid, 0);
        const totalProfit = todaySales.reduce((acc, s) => acc + (s.profitAllocated || 0), 0);
        const itemsSold = todaySales.reduce(
          (acc, s) => acc + (s.items || []).reduce((sum, i) => sum + i.quantity, 0),
          0,
        );
        doc = {
          type: "relatorio_diario",
          number: `REL${Date.now().toString().slice(-6)}`,
          timestamp: new Date(),
          period: "Hoje",
          data: {
            shop: {
              name: user?.shopName,
              owner: user?.ownerName,
              taxId: user?.bancaTaxId,
              address: user?.bancaAddress,
              phone: user?.bancaPhone || user?.phone,
              message: user?.receiptMessage,
            },
            summary: {
              totalSales,
              totalReceived,
              totalProfit,
              debtsCreated: todaySales.reduce((acc, s) => acc + s.amountOwed, 0),
              debtsPaid: 0,
              itemsSold,
            },
            operator: user?.fullName,
          },
        };
      } else if (reportType === "relatorio_mensal") {
        const monthSales = sales.filter(
          (s) =>
            new Date(s.timestamp).getMonth() === now.getMonth() &&
            new Date(s.timestamp).getFullYear() === now.getFullYear(),
        );
        const totalSales = monthSales.reduce((acc, s) => acc + s.totalValue, 0);
        const totalReceived = monthSales.reduce((acc, s) => acc + s.amountPaid, 0);
        const totalProfit = monthSales.reduce((acc, s) => acc + (s.profitAllocated || 0), 0);
        const itemsSold = monthSales.reduce(
          (acc, s) => acc + (s.items || []).reduce((sum, i) => sum + i.quantity, 0),
          0,
        );
        doc = {
          type: "relatorio_mensal",
          number: `REL${Date.now().toString().slice(-6)}`,
          timestamp: new Date(),
          period: "Este Mês",
          data: {
            shop: {
              name: user?.shopName,
              owner: user?.ownerName,
              taxId: user?.bancaTaxId,
              address: user?.bancaAddress,
              phone: user?.bancaPhone || user?.phone,
              message: user?.receiptMessage,
            },
            summary: {
              totalSales,
              totalReceived,
              totalProfit,
              debtsCreated: monthSales.reduce((acc, s) => acc + s.amountOwed, 0),
              debtsPaid: 0,
              itemsSold,
            },
            operator: user?.fullName,
          },
        };
      } else if (reportType === "relatorio_estoque") {
        doc = {
          type: "relatorio_estoque",
          number: `EST${Date.now().toString().slice(-6)}`,
          timestamp: new Date(),
          data: {
            shop: {
              name: user?.shopName,
              owner: user?.ownerName,
              taxId: user?.bancaTaxId,
              address: user?.bancaAddress,
              phone: user?.bancaPhone || user?.phone,
              message: user?.receiptMessage,
            },
            products,
            operator: user?.fullName,
          },
        };
      } else if (reportType === "relatorio_dividas") {
        doc = {
          type: "relatorio_dividas",
          number: `DIV${Date.now().toString().slice(-6)}`,
          timestamp: new Date(),
          data: {
            shop: {
              name: user?.shopName,
              owner: user?.ownerName,
              taxId: user?.bancaTaxId,
              address: user?.bancaAddress,
              phone: user?.bancaPhone || user?.phone,
              message: user?.receiptMessage,
            },
            debts,
            operator: user?.fullName,
          },
        };
      } else if (reportType === "extrato_movimentacoes") {
        doc = {
          type: "extrato_movimentacoes",
          number: `CX${Date.now().toString().slice(-6)}`,
          timestamp: new Date(),
          data: {
            shop: {
              name: user?.shopName,
              owner: user?.ownerName,
              taxId: user?.bancaTaxId,
              address: user?.bancaAddress,
              phone: user?.bancaPhone || user?.phone,
              message: user?.receiptMessage,
            },
            logs: historyLogs,
            summary: {
              totalSales: sales.reduce((acc, s) => acc + s.totalValue, 0),
              totalDeposits: historyLogs
                .filter((l) => (l.type as string) === "deposito")
                .reduce((acc, l) => acc + l.amount, 0),
              totalWithdrawals: historyLogs
                .filter((l) => (l.type as string) === "saque")
                .reduce((acc, l) => acc + l.amount, 0),
              salesCount: sales.length,
            },
            operator: user?.fullName,
          },
        };
      }

      if (doc) {
        usePrintStore.getState().openPrintModal(doc);
      }
    } catch (e) {
      console.error("Error generating report:", e);
      alert("Erro ao carregar dados do relatório.");
    }
  };

  if (activeSubView === "documents") {
    return (
      <PortalModal>
        <div className="fixed inset-0 bg-neutral-950/60 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <motion.div
            initial={{ scale: 0.95, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0.95, opacity: 0 }}
            className="bg-white rounded-3xl max-w-2xl w-full p-6 shadow-2xl border border-neutral-200 max-h-[90vh] overflow-y-auto space-y-6"
          >
            <div className="flex items-center justify-between border-b border-neutral-100 pb-4">
              <div>
                <span className="text-[10px] font-black text-neutral-400 uppercase tracking-widest block font-mono">
                  Central de Documentos
                </span>
                <h3 className="text-base font-black text-neutral-800 uppercase tracking-tight flex items-center mt-0.5">
                  <FileText className="w-5 h-5 text-[#F97316] mr-2" />
                  <span>Emissão de Relatórios & PDFs</span>
                </h3>
              </div>
              <button
                onClick={() => {
                  setActiveSubView("main");
                  forceUnlockScroll();
                }}
                className="p-2 bg-neutral-100 hover:bg-neutral-200 rounded-full text-neutral-600 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-xs text-neutral-500 font-medium leading-relaxed">
              Gere relatórios completos em formato PDF com os dados atualizados da sua banca. Pode
              visualizar, baixar para o seu dispositivo ou imprimir diretamente em impressoras
              térmicas ou A4.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {[
                {
                  id: "relatorio_diario",
                  title: "Relatório Diário de Vendas",
                  desc: "Vendas, faturamento e resumo das operações de hoje",
                  icon: TrendingUp,
                  color: "text-blue-600 bg-blue-50 border-blue-200 hover:bg-blue-100",
                },
                {
                  id: "relatorio_mensal",
                  title: "Relatório Mensal do Negócio",
                  desc: "Desempenho consolidado do mês atual",
                  icon: Receipt,
                  color: "text-emerald-600 bg-emerald-50 border-emerald-200 hover:bg-emerald-100",
                },
                {
                  id: "relatorio_estoque",
                  title: "Relatório de Estoque",
                  desc: "Lista completa de produtos, quantidades e valores",
                  icon: Package,
                  color: "text-amber-600 bg-amber-50 border-amber-200 hover:bg-amber-100",
                },
                {
                  id: "relatorio_dividas",
                  title: "Relatório de Fiados / Dívidas",
                  desc: "Clientes com dívidas pendentes e saldo a receber",
                  icon: AlertTriangle,
                  color: "text-red-600 bg-red-50 border-red-200 hover:bg-red-100",
                },
                {
                  id: "extrato_movimentacoes",
                  title: "Extrato de Caixa",
                  desc: "Histórico de depósitos, saques e movimentações",
                  icon: History,
                  color: "text-purple-600 bg-purple-50 border-purple-200 hover:bg-purple-100",
                },
              ].map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    onClick={() => generateReportFromProfile(item.id)}
                    className={`p-4 rounded-2xl border text-left transition-all duration-200 cursor-pointer flex flex-col justify-between space-y-3 ${item.color} active:scale-98`}
                  >
                    <div className="flex items-center space-x-2.5">
                      <div className="p-2 bg-white rounded-xl shadow-xs">
                        <Icon className="w-5 h-5 shrink-0" />
                      </div>
                      <div>
                        <h4 className="text-xs font-black uppercase tracking-tight">
                          {item.title}
                        </h4>
                        <p className="text-[10px] text-neutral-600 font-medium mt-0.5 leading-snug">
                          {item.desc}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center space-x-1.5 text-[10px] font-black uppercase tracking-wider text-neutral-800 pt-1">
                      <Printer className="w-3.5 h-3.5" />
                      <span>Gerar PDF / Imprimir</span>
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="border-t border-neutral-100 pt-4 flex justify-end">
              <button
                onClick={() => {
                  setActiveSubView("main");
                  forceUnlockScroll();
                }}
                className="px-5 py-2.5 bg-neutral-900 text-white font-bold text-xs rounded-xl hover:bg-neutral-800 transition-all cursor-pointer"
              >
                Fechar
              </button>
            </div>
          </motion.div>
        </div>
      </PortalModal>
    );
  }

  // RENDER FOR DESKTOP & TABLET LANDSCAPE (4 Cards base layout)
  if (isDesktop) {
    return (
      <div className="space-y-6 pb-12 animate-fade-in" id="profile-tab-desktop-root">
        {/* HIDDEN FILE INPUT FOR PHOTO UPLOAD */}
        <input
          type="file"
          ref={fileInputRef}
          onChange={handleFileChange}
          accept="image/*"
          className="hidden"
        />

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* CARD 1: PERFIL */}
          <div className="bg-white rounded-2xl border border-neutral-200 p-6 shadow-xs flex flex-col justify-between">
            <div className="space-y-6">
              <div className="border-b border-neutral-100 pb-3">
                <h3 className="text-sm font-black text-neutral-800 uppercase tracking-wider">
                  Meu Perfil de Utilizador
                </h3>
                <p className="text-[11px] text-neutral-400">
                  Identificação básica permanente da conta
                </p>
              </div>

              <div className="flex flex-col items-center text-center space-y-4">
                {/* Clickable Profile Photo */}
                <div
                  onClick={handlePhotoClick}
                  className="relative group cursor-pointer select-none"
                  title="Clique para alterar a foto"
                >
                  {user.avatarPhoto ? (
                    <img
                      src={user.avatarPhoto}
                      alt={user.fullName}
                      referrerPolicy="no-referrer"
                      className="w-24 h-24 rounded-full object-cover shadow-md border-4 border-white transition-all duration-300 group-hover:brightness-90 group-hover:scale-102"
                    />
                  ) : (
                    <div
                      className={`w-24 h-24 rounded-full bg-gradient-to-br ${avatarPreset.bg} ${avatarPreset.text} flex items-center justify-center text-3xl font-black shadow-md border-4 border-white transition-all duration-300 group-hover:scale-102`}
                    >
                      {getInitials(user.fullName)}
                    </div>
                  )}
                  {/* Photo Edit Badge overlay */}
                  <div className="absolute bottom-0 right-0 bg-[#F97316] text-white p-1.5 rounded-full shadow-sm border border-white">
                    <Camera className="w-3.5 h-3.5" />
                  </div>
                </div>

                <div className="w-full space-y-3">
                  {/* Nome Completo */}
                  <div className="bg-neutral-50 rounded-xl px-4 py-3 border border-neutral-100 text-left flex items-center justify-between">
                    <div>
                      <span className="text-[10px] font-black text-neutral-400 uppercase tracking-widest leading-none block">
                        Nome Completo
                      </span>
                      <p className="text-xs font-bold text-neutral-700 mt-1">
                        {user.fullName || activeBanca?.ownerName || "Utilizador"}
                      </p>
                    </div>
                    <User className="w-4 h-4 text-neutral-400 shrink-0" />
                  </div>

                  {/* Nome da Banca */}
                  <div className="bg-neutral-50 rounded-xl px-4 py-3 border border-neutral-100 text-left flex items-center justify-between">
                    <div>
                      <span className="text-[10px] font-black text-neutral-400 uppercase tracking-widest leading-none block">
                        Nome Comercial da Banca
                      </span>
                      <p className="text-xs font-bold text-neutral-700 mt-1">
                        {activeBanca?.name || user.shopName || "Minha Banca"}
                      </p>
                    </div>
                    <Store className="w-4 h-4 text-neutral-400 shrink-0" />
                  </div>

                  {/* Número de Celular */}
                  <div className="bg-neutral-50 rounded-xl px-4 py-3 border border-neutral-100 text-left flex items-center justify-between">
                    <div>
                      <span className="text-[10px] font-black text-neutral-400 uppercase tracking-widest leading-none block">
                        Número de Celular {user.country === "BR" ? "(Brasil)" : "(Moçambique)"}
                      </span>
                      <p className="text-xs font-mono font-bold text-neutral-700 mt-1">
                        {user.phone || activeBanca?.phone || "Não informado"}
                      </p>
                    </div>
                    <Phone className="w-4 h-4 text-neutral-400 shrink-0" />
                  </div>

                  {/* Tipo de Utilizador / Função */}
                  <div className="bg-neutral-50 rounded-xl px-4 py-3 border border-neutral-100 text-left flex items-center justify-between">
                    <div className="min-w-0 pr-2">
                      <span className="text-[10px] font-black text-neutral-400 uppercase tracking-widest leading-none block">
                        Tipo de Utilizador / Função
                      </span>
                      <div className="flex items-center space-x-2 mt-1">
                        <p className="text-xs font-bold text-neutral-700 truncate">
                          {roleInfo.title}
                        </p>
                        <span
                          className={`text-[9px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full border ${roleInfo.badgeColor} shrink-0`}
                        >
                          {roleInfo.badgeLabel}
                        </span>
                      </div>
                      <p className="text-[10px] text-neutral-400 mt-0.5 leading-snug">
                        {roleInfo.description}
                      </p>
                    </div>
                    <Shield className="w-4 h-4 text-neutral-400 shrink-0" />
                  </div>

                  {/* Plano de Assinatura (Desktop) */}
                  {user.phone !== ADMIN_PHONE && (
                    <div className="mt-6 mb-2 animate-fade-in">
                      <PlanSubscriptionSection
                        user={user}
                        onSelectPlan={(planId) => (onViewPlans ? onViewPlans(planId) : undefined)}
                      />
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* CARD: VÍDEO DE APRESENTAÇÃO (DESKTOP) */}
          {renderVideoPresentationCard()}

          {/* CARD: PERSONALIZAÇÃO (COR PRINCIPAL & TEMA) (DESKTOP) */}
          <AppearanceSettingsCard user={user} onUserUpdate={onUserUpdate} isDesktop={true} />

          {/* CARD 2: NOME DA BANCA */}
          {renderShopNameCard()}

          {/* CARD 2.5: DADOS DA BANCA NOS DOCUMENTOS */}
          {renderDocSettingsCard()}

          {/* CARD: DOCUMENTOS E IMPRESSÕES (DESKTOP) */}
          <div className="bg-white rounded-2xl border border-neutral-200 p-6 shadow-xs space-y-6">
            <div className="border-b border-neutral-100 pb-3">
              <h3 className="text-sm font-black text-neutral-800 uppercase tracking-wider flex items-center">
                <FileText className="w-4.5 h-4.5 text-[#F97316] mr-2" />
                <span>Documentos e Impressões</span>
              </h3>
              <p className="text-[11px] text-neutral-400 mt-1">
                Gerencie relatórios, faturas, recibos e configurações de impressão.
              </p>
            </div>
            <div className="flex justify-center">
              <button
                onClick={() => setActiveSubView("documents")}
                className="w-full flex items-center justify-center space-x-2 py-3 bg-[#F97316]/10 text-[#F97316] hover:bg-[#F97316]/20 font-bold rounded-xl transition-colors cursor-pointer text-sm"
              >
                <FileText className="w-4 h-4" />
                <span>Acessar Documentos</span>
              </button>
            </div>
          </div>

          {/* CARD: SISTEMA DE LILAS (CRÉDITO INTERNO) (DESKTOP) */}
          <div className="md:col-span-2">
            <LilasBalanceCard user={user} variant="full" />
          </div>

          {/* CARD: GESTÃO DE EQUIPA E BANCAS (DESKTOP) */}
          <div className="md:col-span-2">
            <TeamManagementSection
              user={user}
              onUserUpdate={onUserUpdate}
              onViewPlans={onViewPlans}
              isDesktop={true}
            />
          </div>

          {/* CARD: BACKUP & RECOVERY (DESKTOP) */}
          <div className="md:col-span-2">
            <BackupAndRecoverySection user={user} onUserUpdate={onUserUpdate} />
          </div>

          {/* CARD: UNIDADES DE MEDIDA (DESKTOP) */}
          <div className="bg-white rounded-2xl border border-neutral-200 p-6 shadow-xs space-y-6">
            <div className="border-b border-neutral-100 pb-3">
              <h3 className="text-sm font-black text-neutral-800 uppercase tracking-wider flex items-center">
                <Package className="w-4.5 h-4.5 text-[#F97316] mr-2" />
                <span>Unidades de Medida</span>
              </h3>
              <p className="text-[11px] text-neutral-400 mt-1">
                Configure as unidades exibidas no cadastro de produtos ou crie unidades
                personalizadas.
              </p>
            </div>

            {/* Add custom unit form */}
            <form onSubmit={handleAddUnit} className="space-y-3">
              <div className="flex gap-2">
                <input
                  type="text"
                  required
                  placeholder="Nova unidade (ex: Fardo, Balde, etc.)"
                  value={newUnitLabel}
                  onChange={(e) => setNewUnitLabel(e.target.value)}
                  className="flex-1 block px-3 py-2 border border-neutral-200 bg-white rounded-xl text-xs font-medium text-neutral-800 focus:outline-none focus:ring-2 focus:ring-[#F97316] transition-all"
                />
                <button
                  type="submit"
                  className="bg-[#F97316] text-white p-2.5 rounded-xl font-bold text-xs shadow-md shadow-orange-100 active:scale-95 transition-all cursor-pointer flex items-center justify-center shrink-0"
                >
                  <Plus className="w-4 h-4 stroke-[2.5]" />
                </button>
              </div>
              {unitError && (
                <p className="text-[10px] text-red-600 font-bold bg-red-50 p-2 rounded-lg border border-red-200">
                  {unitError}
                </p>
              )}
            </form>

            {/* Units list */}
            <div className="space-y-2 max-h-52 overflow-y-auto pr-1">
              {units.map((u) => (
                <div
                  key={u.id}
                  className="flex items-center justify-between p-2 rounded-xl border border-neutral-100 bg-neutral-50/50 hover:bg-neutral-50 transition-all duration-150"
                >
                  <span className="text-xs font-bold text-neutral-700">{u.label}</span>
                  <div className="flex items-center space-x-2">
                    <button
                      type="button"
                      onClick={() => handleToggleUnit(u.id)}
                      className={`w-9 h-5 rounded-full p-0.5 transition-colors duration-200 focus:outline-none cursor-pointer flex items-center ${
                        u.enabled ? "bg-[#16A34A]" : "bg-neutral-300"
                      }`}
                    >
                      <div
                        className={`bg-white w-4 h-4 rounded-full shadow-xs transform transition-transform duration-200 ${
                          u.enabled ? "translate-x-4" : "translate-x-0"
                        }`}
                      />
                    </button>
                    {u.isCustom && (
                      <button
                        type="button"
                        onClick={() => handleDeleteCustomUnit(u.id)}
                        className="p-1 text-neutral-400 hover:text-red-500 rounded-lg hover:bg-neutral-100 transition-colors"
                        title="Excluir unidade"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* CARD 3: GERENCIAMENTO DE DADOS COMERCIAIS */}
          <div className="bg-white rounded-2xl border border-neutral-200 p-6 shadow-xs md:col-span-2 space-y-6">
            <div className="border-b border-neutral-100 pb-3">
              <h3 className="text-sm font-black text-neutral-800 uppercase tracking-wider flex items-center">
                <Trash2 className="w-4.5 h-4.5 text-[#F97316] mr-2" />
                <span>Gerenciamento de Dados Comerciais</span>
              </h3>
              <p className="text-[11px] text-neutral-400 mt-1">
                Toque em qualquer bloco para iniciar a dupla exclusão segura. Sem ícones isolados.
              </p>
            </div>

            <div
              className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4"
              id="database-cleanup-actions"
            >
              {/* Clear Stock */}
              <div
                onClick={() => initiateDeletion("estoque")}
                className="group p-4 rounded-xl border border-neutral-100 bg-neutral-50 hover:bg-[#DC2626]/5 hover:border-[#DC2626]/20 transition-all duration-200 cursor-pointer hover:scale-[0.98] active:scale-[0.95]"
              >
                <div className="flex items-start space-x-3">
                  <div className="p-2 bg-white rounded-lg text-neutral-500 group-hover:text-[#DC2626] group-hover:bg-red-50 border border-neutral-100 transition-all">
                    <Package className="w-5 h-5" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <h4 className="text-xs font-black text-neutral-700 group-hover:text-[#DC2626]">
                      Limpar Estoque
                    </h4>
                    <p className="text-[10px] text-neutral-400 leading-snug mt-1">
                      Remove permanentemente os produtos físicos
                    </p>
                  </div>
                </div>
              </div>

              {/* Clear Sales */}
              <div
                onClick={() => initiateDeletion("vendas")}
                className="group p-4 rounded-xl border border-neutral-100 bg-neutral-50 hover:bg-[#DC2626]/5 hover:border-[#DC2626]/20 transition-all duration-200 cursor-pointer hover:scale-[0.98] active:scale-[0.95]"
              >
                <div className="flex items-start space-x-3">
                  <div className="p-2 bg-white rounded-lg text-neutral-500 group-hover:text-[#DC2626] group-hover:bg-red-50 border border-neutral-100 transition-all">
                    <TrendingUp className="w-5 h-5" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <h4 className="text-xs font-black text-neutral-700 group-hover:text-[#DC2626]">
                      Limpar Vendas
                    </h4>
                    <p className="text-[10px] text-neutral-400 leading-snug mt-1">
                      Apaga registros e faturamento acumulado
                    </p>
                  </div>
                </div>
              </div>

              {/* Clear Debts */}
              <div
                onClick={() => initiateDeletion("dividas")}
                className="group p-4 rounded-xl border border-neutral-100 bg-neutral-50 hover:bg-[#DC2626]/5 hover:border-[#DC2626]/20 transition-all duration-200 cursor-pointer hover:scale-[0.98] active:scale-[0.95]"
              >
                <div className="flex items-start space-x-3">
                  <div className="p-2 bg-white rounded-lg text-neutral-500 group-hover:text-[#DC2626] group-hover:bg-red-50 border border-neutral-100 transition-all">
                    <Receipt className="w-5 h-5" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <h4 className="text-xs font-black text-neutral-700 group-hover:text-[#DC2626]">
                      Limpar Dívidas
                    </h4>
                    <p className="text-[10px] text-neutral-400 leading-snug mt-1">
                      Deleta fiados pendentes de clientes
                    </p>
                  </div>
                </div>
              </div>

              {/* Clear History */}
              <div
                onClick={() => initiateDeletion("historico")}
                className="group p-4 rounded-xl border border-neutral-100 bg-neutral-50 hover:bg-[#DC2626]/5 hover:border-[#DC2626]/20 transition-all duration-200 cursor-pointer hover:scale-[0.98] active:scale-[0.95]"
              >
                <div className="flex items-start space-x-3">
                  <div className="p-2 bg-white rounded-lg text-neutral-500 group-hover:text-[#DC2626] group-hover:bg-red-50 border border-neutral-100 transition-all">
                    <History className="w-5 h-5" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <h4 className="text-xs font-black text-neutral-700 group-hover:text-[#DC2626]">
                      Limpar Histórico
                    </h4>
                    <p className="text-[10px] text-neutral-400 leading-snug mt-1">
                      Limpa o diário e logs comerciais
                    </p>
                  </div>
                </div>
              </div>

              {/* Clear Financial Panel */}
              <div
                onClick={() => initiateDeletion("financeiro")}
                className="group p-4 rounded-xl border border-neutral-100 bg-neutral-50 hover:bg-[#DC2626]/5 hover:border-[#DC2626]/20 transition-all duration-200 cursor-pointer hover:scale-[0.98] active:scale-[0.95]"
              >
                <div className="flex items-start space-x-3">
                  <div className="p-2 bg-white rounded-lg text-neutral-500 group-hover:text-[#DC2626] group-hover:bg-red-50 border border-neutral-100 transition-all">
                    <TrendingUp className="w-5 h-5" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <h4 className="text-xs font-black text-neutral-700 group-hover:text-[#DC2626]">
                      Limpar Painel Financeiro
                    </h4>
                    <p className="text-[10px] text-neutral-400 leading-snug mt-1">
                      Zera saldo comercial de caixa
                    </p>
                  </div>
                </div>
              </div>

              {/* Reset Completo */}
              <div
                onClick={() => initiateDeletion("completo")}
                className="group p-4 rounded-xl border border-dashed border-red-200 bg-red-50/20 hover:bg-red-50 hover:border-red-300 transition-all duration-200 cursor-pointer hover:scale-[0.98] active:scale-[0.95]"
              >
                <div className="flex items-start space-x-3">
                  <div className="p-2 bg-white rounded-lg text-[#DC2626] group-hover:bg-red-100 border border-red-100 transition-all">
                    <RefreshCw className="w-5 h-5" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <h4 className="text-xs font-black text-red-700 group-hover:text-red-800">
                      Reset Completo da Banca
                    </h4>
                    <p className="text-[10px] text-red-600 font-medium leading-snug mt-1">
                      Limpa todo o aplicativo de fábrica
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* CARD: SOBRE O MINHA BANCA */}
          <div className="md:col-span-2">
            <AboutSection />
          </div>

          {/* CARD: SAIR DA CONTA (O ÚLTIMO ITEM DA PÁGINA) */}
          <div className="md:col-span-2">
            <div className="bg-red-50/40 border border-red-200/60 rounded-2xl p-6 shadow-xs flex items-center justify-between gap-4">
              <div className="space-y-1">
                <h4 className="text-sm font-black text-red-700 flex items-center">
                  <LogOut className="w-4 h-4 mr-1.5" />
                  <span>Terminar Sessão</span>
                </h4>
                <p className="text-[11px] text-red-600 font-medium leading-snug">
                  Encerra a sessão da sua banca no dispositivo de forma segura.
                </p>
              </div>
              <button
                onClick={onLogout}
                className="px-6 py-3 bg-[#DC2626] hover:bg-[#DC2626]/90 text-white text-xs font-black rounded-xl transition-all shadow-md shadow-red-100 cursor-pointer text-center whitespace-nowrap active:scale-[0.98] shrink-0"
              >
                Sair da Conta
              </button>
            </div>
          </div>
        </div>

        {/* DOUBLE CONFIRMATION MODAL */}
        <AnimatePresence>{confirmStep > 0 && renderConfirmModal()}</AnimatePresence>
      </div>
    );
  }

  // RENDER FOR MOBILE & TABLET PORTRAIT
  return (
    <div className="space-y-6 pb-12 animate-fade-in" id="profile-tab-mobile-root">
      {/* HIDDEN FILE INPUT FOR PHOTO UPLOAD */}
      <input
        type="file"
        ref={fileInputRef}
        onChange={handleFileChange}
        accept="image/*"
        className="hidden"
      />

      <AnimatePresence mode="wait">
        {mobileSubView === "profile" ? (
          /* VIEW 1: MEU PERFIL (MOBILE) */
          <motion.div
            key="mobile-view-profile"
            initial={{ opacity: 0, y: 15 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -15 }}
            transition={{ duration: 0.15 }}
            className="space-y-6"
          >
            {/* Upper Profile View Container */}
            <div className="bg-white rounded-2xl border border-neutral-200 p-6 shadow-xs flex flex-col items-center text-center space-y-5">
              {/* Clickable Profile Photo */}
              <div
                onClick={handlePhotoClick}
                className="relative active:scale-98 transition-transform cursor-pointer select-none"
                title="Toque para alterar a foto"
              >
                {user.avatarPhoto ? (
                  <img
                    src={user.avatarPhoto}
                    alt={user.fullName}
                    referrerPolicy="no-referrer"
                    className="w-28 h-28 rounded-full object-cover shadow-md border-4 border-white"
                  />
                ) : (
                  <div
                    className={`w-28 h-28 rounded-full bg-gradient-to-br ${avatarPreset.bg} ${avatarPreset.text} flex items-center justify-center text-4xl font-black shadow-md border-4 border-white`}
                  >
                    {getInitials(user.fullName)}
                  </div>
                )}
                {/* Visual camera touch badge */}
                <div className="absolute bottom-0 right-1 bg-[#F97316] text-white p-2 rounded-full border-2 border-white shadow-sm">
                  <Camera className="w-4 h-4" />
                </div>
              </div>

              {/* Details and Info (Read-only) */}
              <div className="w-full space-y-3 pt-2">
                {/* Full Name Block */}
                <div className="text-left bg-neutral-50 px-4 py-3 rounded-xl border border-neutral-100 flex items-center justify-between">
                  <div>
                    <span className="text-[10px] font-black text-neutral-400 uppercase tracking-widest leading-none block">
                      Nome Completo
                    </span>
                    <p className="text-xs font-bold text-neutral-700 mt-1">
                      {user.fullName || activeBanca?.ownerName || "Utilizador"}
                    </p>
                  </div>
                  <User className="w-4 h-4 text-neutral-400" />
                </div>

                {/* Shop Name Block */}
                <div className="text-left bg-neutral-50 px-4 py-3 rounded-xl border border-neutral-100 flex items-center justify-between">
                  <div>
                    <span className="text-[10px] font-black text-neutral-400 uppercase tracking-widest leading-none block">
                      Nome da Banca
                    </span>
                    <p className="text-xs font-bold text-neutral-700 mt-1">
                      {activeBanca?.name || user.shopName || "Minha Banca"}
                    </p>
                  </div>
                  <Store className="w-4 h-4 text-neutral-400" />
                </div>

                {/* Phone Number Block */}
                <div className="text-left bg-neutral-50 px-4 py-3 rounded-xl border border-neutral-100 flex items-center justify-between">
                  <div>
                    <span className="text-[10px] font-black text-neutral-400 uppercase tracking-widest leading-none block">
                      Número de Celular {user.country === "BR" ? "(Brasil)" : "(Moçambique)"}
                    </span>
                    <p className="text-xs font-mono font-bold text-neutral-700 mt-1">
                      {user.phone || activeBanca?.phone || "Não informado"}
                    </p>
                  </div>
                  <Phone className="w-4 h-4 text-neutral-400" />
                </div>

                {/* Tipo de Utilizador / Função */}
                <div className="text-left bg-neutral-50 px-4 py-3 rounded-xl border border-neutral-100 flex items-center justify-between">
                  <div className="min-w-0 pr-2">
                    <span className="text-[10px] font-black text-neutral-400 uppercase tracking-widest leading-none block">
                      Tipo de Utilizador / Função
                    </span>
                    <div className="flex items-center space-x-2 mt-1">
                      <p className="text-xs font-bold text-neutral-700 truncate">
                        {roleInfo.title}
                      </p>
                      <span
                        className={`text-[9px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full border ${roleInfo.badgeColor} shrink-0`}
                      >
                        {roleInfo.badgeLabel}
                      </span>
                    </div>
                    <p className="text-[10px] text-neutral-400 mt-0.5 leading-snug">
                      {roleInfo.description}
                    </p>
                  </div>
                  <Shield className="w-4 h-4 text-neutral-400 shrink-0" />
                </div>

                {/* Plano de Assinatura (Mobile) */}
                {user.phone !== ADMIN_PHONE && (
                  <div className="mt-4 mb-2 animate-fade-in">
                    <PlanSubscriptionSection
                      user={user}
                      onSelectPlan={(planId) => (onViewPlans ? onViewPlans(planId) : undefined)}
                    />
                  </div>
                )}
              </div>

              {/* Single button below: "Configurações" */}
              <div className="w-full pt-4 space-y-2.5">
                {user.phone === ADMIN_PHONE && onTabChange && (
                  <button
                    onClick={() => onTabChange("administracao")}
                    className="w-full flex items-center justify-center space-x-2 bg-[#F97316] hover:bg-[#EA580C] text-white text-xs font-black py-3 px-4 rounded-xl transition-all shadow-md active:scale-[0.98] cursor-pointer"
                  >
                    <Shield className="w-4 h-4 text-white" />
                    <span>Administração</span>
                  </button>
                )}

                <button
                  id="mobile-btn-go-settings"
                  onClick={() => setMobileSubView("settings")}
                  className="w-full flex items-center justify-center space-x-2 bg-neutral-900 hover:bg-neutral-800 text-white text-xs font-black py-3 px-4 rounded-xl transition-all shadow-md active:scale-[0.98] cursor-pointer"
                >
                  <Settings className="w-4 h-4 text-[#F97316] animate-spin-slow" />
                  <span>Configurações do Sistema</span>
                </button>
              </div>
            </div>

            {/* Subtle disclaimer */}
            <p className="text-[10px] text-center text-neutral-400 font-bold select-none uppercase tracking-wider">
              Para alterar foto toque na imagem acima
            </p>
          </motion.div>
        ) : (
          /* VIEW 2: CONFIGURAÇÕES (MOBILE) */
          <motion.div
            key="mobile-view-settings"
            initial={{ opacity: 0, y: 15 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -15 }}
            transition={{ duration: 0.15 }}
            className="space-y-6"
          >
            {/* Return/Back Nav bar */}
            <div className="flex items-center">
              <button
                onClick={() => setMobileSubView("profile")}
                className="flex items-center space-x-1 text-xs font-black text-neutral-600 bg-white border border-neutral-200 px-3 py-1.5 rounded-xl cursor-pointer active:scale-95 transition-all"
              >
                <ChevronLeft className="w-4 h-4" />
                <span>Voltar ao Perfil</span>
              </button>
            </div>

            {/* CARD: VÍDEO DE APRESENTAÇÃO (MOBILE) */}
            {renderVideoPresentationCard()}

            {/* CARD: PERSONALIZAÇÃO (COR PRINCIPAL & TEMA) (MOBILE) */}
            <AppearanceSettingsCard user={user} onUserUpdate={onUserUpdate} isDesktop={false} />

            {/* CARD: SISTEMA DE LILAS (CRÉDITO INTERNO) (MOBILE) */}
            <LilasBalanceCard user={user} variant="full" />

            {/* CARD: GESTÃO DE EQUIPA E BANCAS (MOBILE) */}
            <TeamManagementSection
              user={user}
              onUserUpdate={onUserUpdate}
              onViewPlans={onViewPlans}
              isDesktop={false}
            />

            {/* CARD: BACKUP & RECOVERY */}
            <BackupAndRecoverySection user={user} onUserUpdate={onUserUpdate} />

            {/* CARD A: NOME DA BANCA */}
            {renderShopNameCard()}

            {/* CARD A.2: DADOS DA BANCA NOS DOCUMENTOS */}
            {renderDocSettingsCard()}

            {/* CARD: DOCUMENTOS E IMPRESSÕES (MOBILE) */}
            <div className="bg-white rounded-2xl border border-neutral-200 p-5 shadow-xs space-y-4">
              <div className="border-b border-neutral-100 pb-2">
                <h3 className="text-xs font-black text-neutral-800 uppercase tracking-wider flex items-center">
                  <FileText className="w-4 h-4 text-[#F97316] mr-1.5" />
                  <span>Documentos e Impressões</span>
                </h3>
                <p className="text-[10px] text-neutral-400">Relatórios, recibos e configurações.</p>
              </div>
              <div className="flex justify-center">
                <button
                  onClick={() => setActiveSubView("documents")}
                  className="w-full flex items-center justify-center space-x-2 py-2.5 bg-[#F97316]/10 text-[#F97316] hover:bg-[#F97316]/20 font-bold rounded-xl transition-colors cursor-pointer text-xs"
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>Acessar Documentos</span>
                </button>
              </div>
            </div>

            {/* CARD: UNIDADES DE MEDIDA (MOBILE) */}
            <div className="bg-white rounded-2xl border border-neutral-200 p-5 shadow-xs space-y-4">
              <div className="border-b border-neutral-100 pb-2">
                <h3 className="text-xs font-black text-neutral-800 uppercase tracking-wider flex items-center">
                  <Package className="w-4.5 h-4.5 text-[#F97316] mr-1.5" />
                  <span>Unidades de Medida</span>
                </h3>
                <p className="text-[10px] text-neutral-400">
                  Configure as unidades que aparecem no cadastro de produtos.
                </p>
              </div>

              {/* Add custom unit form */}
              <form onSubmit={handleAddUnit} className="space-y-3">
                <div className="flex gap-2">
                  <input
                    type="text"
                    required
                    placeholder="Nova unidade (ex: Fardo, Balde)"
                    value={newUnitLabel}
                    onChange={(e) => setNewUnitLabel(e.target.value)}
                    className="flex-1 block px-3 py-2 border border-neutral-200 bg-white rounded-xl text-xs font-medium text-neutral-800 focus:outline-none focus:ring-2 focus:ring-[#F97316] transition-all"
                  />
                  <button
                    type="submit"
                    className="bg-[#F97316] text-white p-2.5 rounded-xl font-bold text-xs shadow-md shadow-orange-100 active:scale-95 transition-all cursor-pointer flex items-center justify-center shrink-0"
                  >
                    <Plus className="w-4 h-4 stroke-[2.5]" />
                  </button>
                </div>
                {unitError && (
                  <p className="text-[10px] text-red-600 font-bold bg-red-50 p-2 rounded-lg border border-red-200">
                    {unitError}
                  </p>
                )}
              </form>

              {/* Units Toggles List */}
              <div className="space-y-2 max-h-52 overflow-y-auto pr-1">
                {units.map((u) => (
                  <div
                    key={u.id}
                    className="flex items-center justify-between p-2.5 rounded-xl border border-neutral-100 bg-neutral-50/50 hover:bg-neutral-50 transition-all duration-150"
                  >
                    <span className="text-xs font-bold text-neutral-700">{u.label}</span>
                    <div className="flex items-center space-x-2">
                      <button
                        type="button"
                        onClick={() => handleToggleUnit(u.id)}
                        className={`w-9 h-5 rounded-full p-0.5 transition-colors duration-200 focus:outline-none cursor-pointer flex items-center ${
                          u.enabled ? "bg-[#16A34A]" : "bg-neutral-300"
                        }`}
                      >
                        <div
                          className={`bg-white w-4 h-4 rounded-full shadow-xs transform transition-transform duration-200 ${
                            u.enabled ? "translate-x-4" : "translate-x-0"
                          }`}
                        />
                      </button>
                      {u.isCustom && (
                        <button
                          type="button"
                          onClick={() => handleDeleteCustomUnit(u.id)}
                          className="p-1 text-neutral-400 hover:text-red-500 rounded-lg hover:bg-neutral-100 transition-colors"
                          title="Excluir unidade"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* CARD B: GERENCIAMENTO DE DADOS COMERCIAIS */}
            <div className="bg-white rounded-2xl border border-neutral-200 p-5 shadow-xs space-y-4">
              <div className="border-b border-neutral-100 pb-2">
                <h3 className="text-xs font-black text-neutral-800 uppercase tracking-wider">
                  Gerenciamento de Dados
                </h3>
                <p className="text-[10px] text-neutral-400">
                  Exclusões de dados e tabelas com segurança
                </p>
              </div>

              {/* Clickable full-block row elements (no separate icons!) */}
              <div className="space-y-2.5" id="database-cleanup-actions">
                {/* Limpar Estoque */}
                <div
                  onClick={() => initiateDeletion("estoque")}
                  className="flex items-center justify-between p-3 rounded-xl border border-neutral-100 bg-neutral-50 hover:bg-neutral-100 active:bg-red-50/40 active:border-red-200 transition-all duration-200 hover:scale-[0.98] active:scale-[0.95] cursor-pointer"
                >
                  <div className="flex items-center space-x-3">
                    <Package className="w-4 h-4 text-neutral-500 shrink-0" />
                    <div>
                      <h4 className="text-xs font-bold text-neutral-700">Limpar Estoque</h4>
                      <p className="text-[9px] text-neutral-400">
                        Apaga permanentemente os produtos físicos
                      </p>
                    </div>
                  </div>
                  <ChevronRight className="w-3.5 h-3.5 text-neutral-400" />
                </div>

                {/* Limpar Vendas */}
                <div
                  onClick={() => initiateDeletion("vendas")}
                  className="flex items-center justify-between p-3 rounded-xl border border-neutral-100 bg-neutral-50 hover:bg-neutral-100 active:bg-red-50/40 active:border-red-200 transition-all duration-200 hover:scale-[0.98] active:scale-[0.95] cursor-pointer"
                >
                  <div className="flex items-center space-x-3">
                    <TrendingUp className="w-4 h-4 text-neutral-500 shrink-0" />
                    <div>
                      <h4 className="text-xs font-bold text-neutral-700">Limpar Vendas</h4>
                      <p className="text-[9px] text-neutral-400">Apaga registros de faturamento</p>
                    </div>
                  </div>
                  <ChevronRight className="w-3.5 h-3.5 text-neutral-400" />
                </div>

                {/* Limpar Dívidas */}
                <div
                  onClick={() => initiateDeletion("dividas")}
                  className="flex items-center justify-between p-3 rounded-xl border border-neutral-100 bg-neutral-50 hover:bg-neutral-100 active:bg-red-50/40 active:border-red-200 transition-all duration-200 hover:scale-[0.98] active:scale-[0.95] cursor-pointer"
                >
                  <div className="flex items-center space-x-3">
                    <Receipt className="w-4 h-4 text-neutral-500 shrink-0" />
                    <div>
                      <h4 className="text-xs font-bold text-neutral-700">Limpar Dívidas</h4>
                      <p className="text-[9px] text-neutral-400">
                        Zera contas e fiados de clientes
                      </p>
                    </div>
                  </div>
                  <ChevronRight className="w-3.5 h-3.5 text-neutral-400" />
                </div>

                {/* Limpar Histórico */}
                <div
                  onClick={() => initiateDeletion("historico")}
                  className="flex items-center justify-between p-3 rounded-xl border border-neutral-100 bg-neutral-50 hover:bg-neutral-100 active:bg-red-50/40 active:border-red-200 transition-all duration-200 hover:scale-[0.98] active:scale-[0.95] cursor-pointer"
                >
                  <div className="flex items-center space-x-3">
                    <History className="w-4 h-4 text-neutral-400 shrink-0" />
                    <div>
                      <h4 className="text-xs font-bold text-neutral-700">Limpar Histórico</h4>
                      <p className="text-[9px] text-neutral-400">Limpa logs do extrato de caixa</p>
                    </div>
                  </div>
                  <ChevronRight className="w-3.5 h-3.5 text-neutral-400" />
                </div>

                {/* Limpar Painel Financeiro */}
                <div
                  onClick={() => initiateDeletion("financeiro")}
                  className="flex items-center justify-between p-3 rounded-xl border border-neutral-100 bg-neutral-50 hover:bg-neutral-100 active:bg-red-50/40 active:border-red-200 transition-all duration-200 hover:scale-[0.98] active:scale-[0.95] cursor-pointer"
                >
                  <div className="flex items-center space-x-3">
                    <TrendingUp className="w-4 h-4 text-neutral-400 shrink-0" />
                    <div>
                      <h4 className="text-xs font-bold text-neutral-700">
                        Limpar Painel Financeiro
                      </h4>
                      <p className="text-[9px] text-neutral-400">
                        Reseta saldo disponível de caixa
                      </p>
                    </div>
                  </div>
                  <ChevronRight className="w-3.5 h-3.5 text-neutral-400" />
                </div>

                {/* Reset Completo */}
                <div
                  onClick={() => initiateDeletion("completo")}
                  className="flex items-center justify-between p-3 rounded-xl border border-dashed border-red-200 bg-red-50/30 hover:bg-red-100/40 active:bg-red-50 active:border-red-300 transition-all duration-200 hover:scale-[0.98] active:scale-[0.95] cursor-pointer mt-4"
                >
                  <div className="flex items-center space-x-3">
                    <RefreshCw className="w-4 h-4 text-red-600 shrink-0" />
                    <div>
                      <h4 className="text-xs font-black text-red-700">Reset Completo</h4>
                      <p className="text-[9px] text-red-600 font-semibold">
                        Repõe todo o sistema comercial de fábrica
                      </p>
                    </div>
                  </div>
                  <ChevronRight className="w-3.5 h-3.5 text-red-500" />
                </div>
              </div>
            </div>

            {/* CARD: SOBRE O MINHA BANCA */}
            <AboutSection />

            {/* CARD C: SAIR DA CONTA (O ÚLTIMO ITEM DA PÁGINA) */}
            <div className="bg-red-50/40 border border-red-200/55 rounded-2xl p-5 shadow-xs space-y-3.5">
              <div>
                <h4 className="text-xs font-black text-red-700 flex items-center">
                  <LogOut className="w-3.5 h-3.5 mr-1" />
                  <span>Sair da Minha Conta</span>
                </h4>
                <p className="text-[10px] text-red-600 font-semibold leading-relaxed mt-1">
                  Encerra a sessão da sua banca no dispositivo de forma segura.
                </p>
              </div>
              <button
                onClick={onLogout}
                className="w-full py-2.5 bg-[#DC2626] hover:bg-[#DC2626]/90 text-white text-xs font-black rounded-xl transition-all shadow-xs cursor-pointer text-center active:scale-[0.98]"
              >
                Sair da Minha Conta
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* DOUBLE CONFIRMATION MODAL */}
      <AnimatePresence>{confirmStep > 0 && renderConfirmModal()}</AnimatePresence>
    </div>
  );

  // Renders the dual safety confirmation dialogue box with PIN authentication
  function renderConfirmModal() {
    return (
      <PortalModal>
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 bg-neutral-950/70 backdrop-blur-xs flex items-center justify-center p-4 z-50 overflow-y-auto"
        >
          <div
            className="absolute inset-0"
            onClick={() => {
              setConfirmStep(0);
              setTargetDeletion(null);
              setDeletionPin("");
            }}
          ></div>
          <motion.div
            initial={{ scale: 0.95, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0.95, opacity: 0 }}
            transition={{ duration: 0.15 }}
            className="bg-white rounded-3xl p-6 max-w-sm sm:max-w-md w-full border border-neutral-200 shadow-2xl space-y-4 text-left relative z-10 my-auto"
            id="double-confirmation-dialog"
          >
            {/* Header */}
            <div className="flex items-center justify-between pb-3 border-b border-neutral-100">
              <div className="flex items-center space-x-2">
                {confirmStep === 1 ? (
                  <div className="p-2 bg-amber-100 text-amber-700 rounded-xl">
                    <Lock className="w-5 h-5 text-amber-600" />
                  </div>
                ) : (
                  <div className="p-2 bg-red-100 text-red-600 rounded-xl">
                    <ShieldAlert className="w-5 h-5 text-[#DC2626] animate-pulse" />
                  </div>
                )}
                <div>
                  <h4 className="text-xs font-black text-neutral-800 tracking-wider uppercase">
                    {confirmStep === 1
                      ? "Segurança: Autorização por PIN"
                      : "Aviso Final de Segurança"}
                  </h4>
                  <span className="text-[10px] font-bold text-neutral-400 uppercase tracking-wider block">
                    {texts.title}
                  </span>
                </div>
              </div>
              <button
                onClick={() => {
                  setConfirmStep(0);
                  setTargetDeletion(null);
                  setDeletionPin("");
                }}
                className="text-neutral-400 hover:text-neutral-600 p-1 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Body */}
            {confirmStep === 1 ? (
              <div className="space-y-4">
                <div className="bg-amber-50/80 border border-amber-200/80 p-3.5 rounded-2xl space-y-1">
                  <p className="text-xs font-bold text-amber-900 leading-snug">{texts.desc1}</p>
                  <p className="text-[11px] text-amber-700 font-medium">
                    Para confirmar e autorizar esta operação, introduza o PIN de 4 dígitos da sua
                    conta:
                  </p>
                </div>

                <div className="py-2 flex flex-col items-center">
                  <SquarePinInput
                    value={deletionPin}
                    onChange={(val) => {
                      setDeletionPin(val);
                      setDeletionPinError("");
                    }}
                    label="PIN de Segurança"
                    error={!!deletionPinError}
                    autoFocus
                  />

                  {deletionPinError && (
                    <motion.div
                      initial={{ opacity: 0, y: -4 }}
                      animate={{ opacity: 1, y: 0 }}
                      className="mt-2.5 flex items-center space-x-1.5 text-xs font-bold text-[#DC2626] bg-red-50 px-3 py-1.5 rounded-xl border border-red-200"
                    >
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      <span>{deletionPinError}</span>
                    </motion.div>
                  )}
                </div>
              </div>
            ) : (
              <div className="space-y-3.5">
                <div className="bg-red-50 border border-red-200 p-4 rounded-2xl space-y-2">
                  <div className="flex items-center space-x-2 text-xs font-black text-[#DC2626] uppercase tracking-wide">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>Ação Permanente e Irreversível</span>
                  </div>
                  <p className="text-xs font-bold text-red-800 leading-relaxed">{texts.desc2}</p>
                </div>

                {targetDeletion === "completo" && (
                  <div className="p-3 bg-neutral-900 text-white rounded-2xl text-[11px] space-y-1">
                    <span className="font-bold text-amber-400 block uppercase tracking-wider text-[10px]">
                      Restauro de Fábrica:
                    </span>
                    <p className="text-neutral-300">
                      Todos os produtos, faturas de vendas, contas a prazo de clientes, extratos
                      comerciais e histórico financeiro serão apagados por completo.
                    </p>
                  </div>
                )}
              </div>
            )}

            {/* Footer Buttons */}
            <div className="flex space-x-2 pt-3 border-t border-neutral-100">
              <button
                id="confirm-cancel-btn"
                onClick={() => {
                  setConfirmStep(0);
                  setTargetDeletion(null);
                  setDeletionPin("");
                }}
                className="flex-1 bg-neutral-100 hover:bg-neutral-200 text-neutral-700 text-xs font-black py-3 rounded-xl transition-all cursor-pointer text-center active:scale-[0.98]"
              >
                Cancelar
              </button>

              {confirmStep === 1 ? (
                <button
                  id="confirm-pin-validate-btn"
                  onClick={handleVerifyDeletionPin}
                  disabled={deletionPin.length !== 4}
                  className="flex-1 bg-neutral-900 hover:bg-black disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-black py-3 rounded-xl transition-all cursor-pointer text-center active:scale-[0.98] shadow-sm flex items-center justify-center space-x-1.5"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  <span>Validar PIN</span>
                </button>
              ) : (
                <button
                  id="confirm-execute-btn"
                  onClick={executeDeletion}
                  className="flex-1 bg-[#DC2626] hover:bg-red-700 text-white text-xs font-black py-3 rounded-xl transition-all cursor-pointer text-center shadow-md shadow-red-200 active:scale-[0.98] flex items-center justify-center space-x-1.5"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Sim, Apagar Definitivamente</span>
                </button>
              )}
            </div>
          </motion.div>
        </motion.div>
      </PortalModal>
    );
  }
}
