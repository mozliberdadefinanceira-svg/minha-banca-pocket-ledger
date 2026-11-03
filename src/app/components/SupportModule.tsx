import { useState, useEffect, useRef, useMemo } from "react";
import { motion, AnimatePresence } from "motion/react";
import {
  MessageSquare,
  X,
  Send,
  Image as ImageIcon,
  ChevronLeft,
  Search,
  Users,
  CheckSquare,
  Square,
  ShieldCheck,
  Check,
  CheckCheck,
  CornerUpLeft,
  Maximize2,
  RefreshCw,
  Edit3,
  Trash2,
  MoreVertical,
  ZoomIn,
  ZoomOut,
  User as UserIcon,
  ArrowDown,
  Copy,
  CheckCircle2,
  Filter,
} from "lucide-react";
import { collection, onSnapshot } from "@/app/shims/firestore";
import { db as firestoreDb } from "../firebase";
import { isAdmin } from "../services/subscriptionService";
import { hasEverHadSubscription } from "../services/subscriptionUtils";
import { ADMIN_PHONE } from "../lib/country";
import { User } from "../types";
import PortalModal from "./PortalModal";
import { safeParseDate, safeFormatDate, safeFormatTime } from "../lib/dateUtils";
import {
  SupportMessage,
  SupportCategory,
  SUPPORT_CATEGORIES,
  sendSupportMessage,
  sendMassSupportMessage,
  subscribeToUserSupportMessages,
  subscribeToAllSupportMessages,
  markSupportMessagesAsRead,
  editSupportMessage,
  deleteSupportMessage,
  canEditMessage,
  compressImageFile,
} from "../services/supportService";

interface SupportModuleProps {
  user: User;
  isOpen: boolean;
  onClose: () => void;
  initialChatUid?: string;
}

export default function SupportModule({
  user,
  isOpen,
  onClose,
  initialChatUid,
}: SupportModuleProps) {
  const adminMode = isAdmin(user);

  // Core Data States
  const [messages, setMessages] = useState<SupportMessage[]>([]);
  const [shopsList, setShopsList] = useState<User[]>([]);
  const [selectedShopUid, setSelectedShopUid] = useState<string | null>(initialChatUid || null);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategoryFilter, setSelectedCategoryFilter] = useState<string>("all");

  // Active Chat Category Context (for user inquiry or admin tagging)
  const [activeCategory, setActiveCategory] = useState<SupportCategory>("geral");

  // Chat Input States
  const [inputText, setInputText] = useState("");
  const [selectedImageBase64, setSelectedImageBase64] = useState<string | null>(null);
  const [replyToMsg, setReplyToMsg] = useState<SupportMessage | null>(null);
  const [editingMsg, setEditingMsg] = useState<SupportMessage | null>(null);
  const [isSending, setIsSending] = useState(false);

  // Modals & Popups
  const [imagePreviewModal, setImagePreviewModal] = useState<string | null>(null);
  const [deleteConfirmMsg, setDeleteConfirmMsg] = useState<SupportMessage | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [activeMenuMsgId, setActiveMenuMsgId] = useState<string | null>(null);
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);

  // Profile & Zoomable Avatar Modal
  const [profileModal, setProfileModal] = useState<{
    isOpen: boolean;
    name: string;
    subtitle?: string;
    photo?: string;
    isOfficialAdmin?: boolean;
    phone?: string;
  } | null>(null);
  const [avatarZoom, setAvatarZoom] = useState(1);

  // Mass Messaging states (Admin only)
  const [isMassModalOpen, setIsMassModalOpen] = useState(false);
  const [selectedShopUids, setSelectedShopUids] = useState<Set<string>>(new Set());
  const [massText, setMassText] = useState("");
  const [massImageBase64, setMassImageBase64] = useState<string | null>(null);
  const [massCategory, setMassCategory] = useState<SupportCategory>("geral");
  const [isMassSending, setIsMassSending] = useState(false);

  // Scroll & UI refs
  const messagesContainerRef = useRef<HTMLDivElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const massFileInputRef = useRef<HTMLInputElement>(null);
  const [showScrollBottom, setShowScrollBottom] = useState(false);

  // Helper for phone normalization
  const normalizePhone = (p?: any) =>
    p
      ? String(p)
          .replace(/[^0-9]/g, "")
          .slice(-9)
      : "";

  // Alias map connecting docIds, UIDs, phones -> Canonical UID
  const [aliasMap, setAliasMap] = useState<Map<string, string>>(new Map());

  // 1. Fetch Shops List for Admin & Build Canonical Deduplicated Shop Profiles
  useEffect(() => {
    if (!adminMode || !isOpen) return;

    const unsub = onSnapshot(collection(firestoreDb, "users"), (snap) => {
      const rawUsers: (User & { docId: string })[] = [];
      snap.forEach((docSnap) => {
        const u = docSnap.data() as User;
        rawUsers.push({
          ...u,
          docId: docSnap.id,
          firebaseUid: u.firebaseUid || docSnap.id,
        });
      });

      const adminPhoneNorm = normalizePhone(ADMIN_PHONE);
      const groups = new Map<string, (User & { docId: string })[]>();

      rawUsers.forEach((u) => {
        if (isAdmin(u)) return;
        const normP = normalizePhone(u.phone);
        if (normP && normP === adminPhoneNorm) return;

        const groupKey = normP || u.firebaseUid || u.docId;
        if (!groupKey) return;

        const existing = groups.get(groupKey) || [];
        existing.push(u);
        groups.set(groupKey, existing);
      });

      const dedupedShops: User[] = [];
      const newAliasMap = new Map<string, string>();

      groups.forEach((userDocs, groupKey) => {
        let best = userDocs[0];

        for (let i = 1; i < userDocs.length; i++) {
          const curr = userDocs[i];
          const bestScore =
            (best.avatarPhoto ? 4 : 0) +
            (best.shopName ? 2 : 0) +
            (best.firebaseUid !== best.phone ? 1 : 0);
          const currScore =
            (curr.avatarPhoto ? 4 : 0) +
            (curr.shopName ? 2 : 0) +
            (curr.firebaseUid !== curr.phone ? 1 : 0);

          if (currScore > bestScore) {
            best = curr;
          }
        }

        const canonicalUid = best.firebaseUid || best.docId;
        const canonicalShop: User = {
          ...best,
          firebaseUid: canonicalUid,
          shopName: best.shopName || best.fullName || "Banca",
          phone: best.phone || "",
          avatarPhoto: best.avatarPhoto || "",
        };

        if (hasEverHadSubscription(canonicalShop)) {
          dedupedShops.push(canonicalShop);
        }

        userDocs.forEach((u) => {
          if (u.docId) newAliasMap.set(u.docId, canonicalUid);
          if (u.firebaseUid) newAliasMap.set(u.firebaseUid, canonicalUid);
          if (u.phone) {
            newAliasMap.set(u.phone, canonicalUid);
            const np = normalizePhone(u.phone);
            if (np) newAliasMap.set(np, canonicalUid);
          }
        });
        newAliasMap.set(canonicalUid, canonicalUid);
        if (groupKey) newAliasMap.set(groupKey, canonicalUid);
      });

      // Ensure 100% uniqueness of canonical shop UIDs
      const finalUniqueShopsMap = new Map<string, User>();
      dedupedShops.forEach((shop) => {
        if (!shop.firebaseUid) return;
        if (!finalUniqueShopsMap.has(shop.firebaseUid)) {
          finalUniqueShopsMap.set(shop.firebaseUid, shop);
        }
      });

      setShopsList(Array.from(finalUniqueShopsMap.values()));
      setAliasMap(newAliasMap);
    });

    return () => unsub();
  }, [adminMode, isOpen]);

  // 2. Real-time Subscription to Messages
  useEffect(() => {
    if (!isOpen || !user?.firebaseUid) return;

    let unsub: (() => void) | null = null;

    if (adminMode) {
      // Admin listens to ALL messages across all shops
      unsub = subscribeToAllSupportMessages((allMsgs) => {
        setMessages(allMsgs);
      });
    } else {
      // Regular user listens only to their own support thread
      unsub = subscribeToUserSupportMessages(user.firebaseUid, (userMsgs) => {
        setMessages(userMsgs);
      });
    }

    return () => {
      if (unsub) unsub();
    };
  }, [isOpen, user?.firebaseUid, adminMode]);

  // 3. Automatically mark messages as read when opening a thread
  useEffect(() => {
    if (!isOpen) return;

    if (!adminMode && user?.firebaseUid) {
      markSupportMessagesAsRead(user.firebaseUid, "user", messages);
    } else if (adminMode && selectedShopUid) {
      markSupportMessagesAsRead(selectedShopUid, "admin", messages, aliasMap);
    }
  }, [isOpen, adminMode, user?.firebaseUid, selectedShopUid, messages, aliasMap]);

  // Auto-resize textarea on input
  useEffect(() => {
    if (textareaRef.current) {
      textareaRef.current.style.height = "auto";
      textareaRef.current.style.height = `${Math.min(textareaRef.current.scrollHeight, 120)}px`;
    }
  }, [inputText]);

  // Close menus on outside click
  useEffect(() => {
    const handleClickOutside = () => setActiveMenuMsgId(null);
    window.addEventListener("click", handleClickOutside);
    return () => window.removeEventListener("click", handleClickOutside);
  }, []);

  // Active chat details
  const activeChatUid = adminMode ? selectedShopUid : user.firebaseUid;
  const activeShopUser = useMemo(() => {
    if (!adminMode || !selectedShopUid) return null;
    const resolvedUid = aliasMap.get(selectedShopUid) || selectedShopUid;
    return (
      shopsList.find((s) => s.firebaseUid === resolvedUid || s.firebaseUid === selectedShopUid) ||
      null
    );
  }, [adminMode, shopsList, selectedShopUid, aliasMap]);

  // Filter messages for current active thread & sort chronologically
  const currentThreadMessages = useMemo(() => {
    if (!activeChatUid) return [];
    const canonicalTargetUid = aliasMap.get(activeChatUid) || activeChatUid;
    return messages
      .filter((m) => {
        const msgChatUid =
          aliasMap.get(m.chatUid) || aliasMap.get(normalizePhone(m.chatUid)) || m.chatUid;
        return msgChatUid === canonicalTargetUid || m.chatUid === activeChatUid;
      })
      .sort((a, b) => a.timestamp - b.timestamp);
  }, [messages, activeChatUid, aliasMap]);

  // Sync active category with latest categorized message in thread if available
  useEffect(() => {
    if (currentThreadMessages.length > 0) {
      for (let i = currentThreadMessages.length - 1; i >= 0; i--) {
        const msg = currentThreadMessages[i];
        if (msg.category) {
          setActiveCategory(msg.category);
          break;
        }
      }
    }
  }, [currentThreadMessages]);

  // Auto-scroll to bottom of chat when new message arrives or thread opens
  const scrollToBottom = (behavior: ScrollBehavior = "smooth") => {
    if (messagesEndRef.current) {
      messagesEndRef.current.scrollIntoView({ behavior });
    }
  };

  useEffect(() => {
    scrollToBottom("smooth");
  }, [currentThreadMessages.length, selectedShopUid, replyToMsg, editingMsg]);

  // Handle scroll detection for scroll-to-bottom button
  const handleScroll = () => {
    if (!messagesContainerRef.current) return;
    const { scrollTop, scrollHeight, clientHeight } = messagesContainerRef.current;
    const isUp = scrollHeight - scrollTop - clientHeight > 180;
    setShowScrollBottom(isUp);
  };

  // Group messages by day for clear visual separators
  const groupedMessages = useMemo(() => {
    const groups: { dateLabel: string; items: SupportMessage[] }[] = [];

    currentThreadMessages.forEach((msg) => {
      const d = safeParseDate(msg.timestamp);
      const today = new Date();
      const yesterday = new Date();
      yesterday.setDate(today.getDate() - 1);

      let dateLabel = "";
      if (d && d.toDateString() === today.toDateString()) {
        dateLabel = "Hoje";
      } else if (d && d.toDateString() === yesterday.toDateString()) {
        dateLabel = "Ontem";
      } else {
        dateLabel =
          safeFormatDate(d, "pt-PT", { day: "numeric", month: "long", year: "numeric" }) ||
          "Recente";
      }

      const lastGroup = groups[groups.length - 1];
      if (lastGroup && lastGroup.dateLabel === dateLabel) {
        lastGroup.items.push(msg);
      } else {
        groups.push({ dateLabel, items: [msg] });
      }
    });

    return groups;
  }, [currentThreadMessages]);

  // Group messages for Admin shop list (strictly 1 row per shop)
  const shopsWithStats = useMemo(() => {
    if (!adminMode) return [];

    const map = new Map<
      string,
      {
        shop: User;
        lastMsg?: SupportMessage;
        unreadCount: number;
        dominantCategory?: SupportCategory;
      }
    >();

    // Populate with all deduplicated shops
    shopsList.forEach((shop) => {
      if (shop.firebaseUid) {
        map.set(shop.firebaseUid, {
          shop,
          unreadCount: 0,
        });
      }
    });

    // Populate message stats
    messages.forEach((m) => {
      const resolvedUid =
        aliasMap.get(m.chatUid) || aliasMap.get(normalizePhone(m.chatUid)) || m.chatUid;
      const entry = map.get(resolvedUid);

      if (!entry) return;

      if (!entry.lastMsg || m.timestamp > entry.lastMsg.timestamp) {
        entry.lastMsg = m;
        if (m.category) {
          entry.dominantCategory = m.category;
        }
      }
      if (m.senderRole === "user" && !m.readByAdmin) {
        entry.unreadCount++;
      }
    });

    const list = Array.from(map.values());

    // Search filter & category filter
    const queryStr = searchQuery.trim().toLowerCase();
    const filtered = list.filter((item) => {
      // Category filter
      if (selectedCategoryFilter !== "all" && item.dominantCategory !== selectedCategoryFilter) {
        return false;
      }
      // Query filter
      if (!queryStr) return true;
      const sName = item.shop.shopName?.toLowerCase() || "";
      const fName = item.shop.fullName?.toLowerCase() || "";
      const phone = item.shop.phone?.toLowerCase() || "";
      return sName.includes(queryStr) || fName.includes(queryStr) || phone.includes(queryStr);
    });

    // Sort: unread first, then by last message timestamp descending
    return filtered.sort((a, b) => {
      if (a.unreadCount > 0 && b.unreadCount === 0) return -1;
      if (b.unreadCount > 0 && a.unreadCount === 0) return 1;

      const timeA = a.lastMsg?.timestamp || 0;
      const timeB = b.lastMsg?.timestamp || 0;
      if (timeA !== timeB) {
        return timeB - timeA;
      }
      return (a.shop.shopName || "").localeCompare(b.shop.shopName || "");
    });
  }, [adminMode, shopsList, messages, aliasMap, searchQuery, selectedCategoryFilter]);

  // Handle Image Selection
  const handleImagePick = async (e: React.ChangeEvent<HTMLInputElement>, isMass = false) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      const compressed = await compressImageFile(file, 1000, 0.75);
      if (isMass) {
        setMassImageBase64(compressed);
      } else {
        setSelectedImageBase64(compressed);
      }
    } catch (err) {
      console.error("Failed to compress image:", err);
    }
  };

  // Send or Edit Message
  const handleSendMessage = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if ((!inputText.trim() && !selectedImageBase64) || isSending || !activeChatUid) return;

    setIsSending(true);
    try {
      // 1. If in Edit mode
      if (editingMsg && editingMsg.id) {
        await editSupportMessage(editingMsg.id, inputText);
        setEditingMsg(null);
        setInputText("");
        if (textareaRef.current) {
          textareaRef.current.style.height = "auto";
        }
        return;
      }

      // 2. Normal Send mode
      const canonicalTargetUid = aliasMap.get(activeChatUid) || activeChatUid;

      await sendSupportMessage({
        chatUid: canonicalTargetUid,
        senderUid: user.firebaseUid || "",
        senderRole: adminMode ? "admin" : "user",
        senderName: adminMode
          ? "Suporte Minha Banca"
          : user.shopName || user.fullName || "Minha Banca",
        shopName: adminMode ? activeShopUser?.shopName || "" : user.shopName || "",
        senderPhoto: adminMode ? "" : user.avatarPhoto || "",
        text: inputText,
        imageUrl: selectedImageBase64 || undefined,
        category: activeCategory,
        senderHasSubscription: true,
        replyTo: replyToMsg
          ? {
              id: replyToMsg.id!,
              senderName:
                adminMode && replyToMsg.senderRole === "admin"
                  ? "Suporte Minha Banca"
                  : replyToMsg.senderRole === "admin" && !adminMode
                    ? "Suporte Minha Banca"
                    : replyToMsg.senderName,
              text: replyToMsg.text || "Imagem",
            }
          : undefined,
      });

      setInputText("");
      setSelectedImageBase64(null);
      setReplyToMsg(null);
      if (textareaRef.current) {
        textareaRef.current.style.height = "auto";
      }
    } catch (err) {
      console.error("Failed to send support message:", err);
    } finally {
      setIsSending(false);
    }
  };

  // Keyboard shortcut: Enter to send, Shift+Enter for new line
  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSendMessage();
    }
  };

  // Start Editing
  const handleStartEdit = (msg: SupportMessage) => {
    setEditingMsg(msg);
    setInputText(msg.text || "");
    setReplyToMsg(null);
    setActiveMenuMsgId(null);
    setTimeout(() => {
      textareaRef.current?.focus();
    }, 100);
  };

  // Cancel Editing
  const handleCancelEdit = () => {
    setEditingMsg(null);
    setInputText("");
    if (textareaRef.current) {
      textareaRef.current.style.height = "auto";
    }
  };

  // Synchronized Deletion Execution
  const handleExecuteDelete = async () => {
    if (!deleteConfirmMsg || !deleteConfirmMsg.id || isDeleting) return;
    setIsDeleting(true);
    try {
      await deleteSupportMessage(deleteConfirmMsg.id);
    } catch (err) {
      console.error("Error deleting support message:", err);
    } finally {
      setIsDeleting(false);
      setDeleteConfirmMsg(null);
      setActiveMenuMsgId(null);
    }
  };

  // Copy Message Text
  const handleCopyText = (msg: SupportMessage) => {
    if (!msg.text) return;
    navigator.clipboard.writeText(msg.text);
    setCopiedMsgId(msg.id || "copied");
    setActiveMenuMsgId(null);
    setTimeout(() => setCopiedMsgId(null), 2000);
  };

  // Send Mass Broadcast Message (Admin)
  const handleSendMassMessage = async () => {
    if (selectedShopUids.size === 0 || (!massText.trim() && !massImageBase64) || isMassSending)
      return;

    setIsMassSending(true);
    try {
      const targetList = Array.from(selectedShopUids);
      await sendMassSupportMessage({
        targetChatUids: targetList,
        senderUid: user.firebaseUid || "",
        senderName: "Suporte Minha Banca",
        senderPhoto: "",
        text: massText,
        imageUrl: massImageBase64 || undefined,
      });

      setMassText("");
      setMassImageBase64(null);
      setSelectedShopUids(new Set());
      setIsMassModalOpen(false);
    } catch (err) {
      console.error("Failed to send mass message:", err);
    } finally {
      setIsMassSending(false);
    }
  };

  const handleToggleSelectAllShops = () => {
    if (selectedShopUids.size === shopsList.length) {
      setSelectedShopUids(new Set());
    } else {
      const allUids = new Set(shopsList.map((s) => s.firebaseUid).filter(Boolean) as string[]);
      setSelectedShopUids(allUids);
    }
  };

  const handleToggleShopSelect = (uid: string) => {
    const updated = new Set(selectedShopUids);
    if (updated.has(uid)) {
      updated.delete(uid);
    } else {
      updated.add(uid);
    }
    setSelectedShopUids(updated);
  };

  // Profile Modal Trigger
  const handleOpenProfileModal = (opts: {
    name: string;
    subtitle?: string;
    photo?: string;
    isOfficialAdmin?: boolean;
    phone?: string;
  }) => {
    setAvatarZoom(1);
    setProfileModal({
      isOpen: true,
      name: opts.name,
      subtitle: opts.subtitle,
      photo: opts.photo,
      isOfficialAdmin: opts.isOfficialAdmin,
      phone: adminMode ? opts.phone : undefined, // CRITICAL: NEVER pass admin phone to regular user!
    });
  };

  // Active Category Info
  const activeCategoryObj = useMemo(() => {
    return SUPPORT_CATEGORIES.find((c) => c.id === activeCategory) || SUPPORT_CATEGORIES[0];
  }, [activeCategory]);

  if (!isOpen) return null;

  return (
    <PortalModal>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="fixed inset-0 bg-neutral-950/75 backdrop-blur-xs z-50 flex items-center justify-center p-0 md:p-4 sm:p-6"
        id="support-modal-overlay"
      >
        <motion.div
          initial={{ scale: 0.96, y: 15, opacity: 0 }}
          animate={{ scale: 1, y: 0, opacity: 1 }}
          exit={{ scale: 0.96, y: 15, opacity: 0 }}
          transition={{ type: "spring", damping: 25, stiffness: 300 }}
          className="bg-white w-full h-full md:h-[92vh] md:max-w-5xl md:rounded-3xl shadow-2xl flex flex-col overflow-hidden border border-neutral-200"
          id="support-modal-content"
        >
          {/* TOP HEADER */}
          <div className="bg-neutral-900 text-white px-4 md:px-6 py-3 flex items-center justify-between shrink-0 shadow-sm border-b border-neutral-800">
            <div className="flex items-center space-x-3 min-w-0">
              {/* Back button for Admin on mobile when inside a conversation */}
              {adminMode && selectedShopUid && (
                <button
                  onClick={() => {
                    setSelectedShopUid(null);
                    setEditingMsg(null);
                    setReplyToMsg(null);
                  }}
                  className="p-1.5 bg-neutral-800 hover:bg-neutral-700 text-white rounded-xl transition-all cursor-pointer mr-0.5 shrink-0 md:hidden"
                  title="Voltar às Bancas"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>
              )}

              {/* Clickable Profile Avatar */}
              <div
                className="cursor-pointer shrink-0 relative group"
                onClick={() => {
                  if (!adminMode) {
                    handleOpenProfileModal({
                      name: "Suporte Minha Banca",
                      subtitle: "Canal Oficial de Atendimento ao Cliente",
                      isOfficialAdmin: true,
                    });
                  } else if (activeShopUser) {
                    handleOpenProfileModal({
                      name: activeShopUser.shopName || activeShopUser.fullName || "Banca",
                      subtitle: activeShopUser.fullName,
                      photo: activeShopUser.avatarPhoto,
                      phone: activeShopUser.phone,
                      isOfficialAdmin: false,
                    });
                  }
                }}
                title="Ver perfil e fotografia"
              >
                {!adminMode ? (
                  <div className="w-10 h-10 rounded-full bg-gradient-to-br from-[#F97316] to-amber-500 flex items-center justify-center text-white font-black shadow-inner border-2 border-orange-400/40 group-hover:scale-105 transition-transform">
                    <MessageSquare className="w-5 h-5" />
                  </div>
                ) : activeShopUser ? (
                  activeShopUser.avatarPhoto ? (
                    <img
                      src={activeShopUser.avatarPhoto}
                      alt={activeShopUser.shopName}
                      className="w-10 h-10 rounded-full object-cover border-2 border-white/20 shadow-xs group-hover:scale-105 transition-transform"
                    />
                  ) : (
                    <div className="w-10 h-10 rounded-full bg-gradient-to-br from-emerald-500 to-teal-600 flex items-center justify-center text-white font-bold text-xs border-2 border-white/20 shadow-xs group-hover:scale-105 transition-transform">
                      {activeShopUser.shopName?.slice(0, 2).toUpperCase() || "MB"}
                    </div>
                  )
                ) : (
                  <div className="w-10 h-10 rounded-full bg-gradient-to-br from-[#F97316] to-amber-500 flex items-center justify-center text-white font-black shadow-inner border-2 border-orange-400/40">
                    <ShieldCheck className="w-5 h-5" />
                  </div>
                )}
                <span className="absolute bottom-0 right-0 w-3 h-3 rounded-full bg-emerald-500 border-2 border-neutral-900"></span>
              </div>

              {/* Title & Status */}
              <div
                className="min-w-0 cursor-pointer"
                onClick={() => {
                  if (!adminMode) {
                    handleOpenProfileModal({
                      name: "Suporte Minha Banca",
                      subtitle: "Canal Oficial de Atendimento ao Cliente",
                      isOfficialAdmin: true,
                    });
                  } else if (activeShopUser) {
                    handleOpenProfileModal({
                      name: activeShopUser.shopName || activeShopUser.fullName || "Banca",
                      subtitle: activeShopUser.fullName,
                      photo: activeShopUser.avatarPhoto,
                      phone: activeShopUser.phone,
                      isOfficialAdmin: false,
                    });
                  }
                }}
              >
                <div className="flex items-center space-x-1.5">
                  <h3 className="text-sm md:text-base font-black tracking-tight leading-none text-white truncate">
                    {!adminMode
                      ? "Suporte Minha Banca"
                      : selectedShopUid && activeShopUser
                        ? activeShopUser.shopName
                        : "Painel de Atendimento"}
                  </h3>
                  {!adminMode && (
                    <span className="bg-emerald-500/20 text-emerald-400 text-[9px] px-1.5 py-0.5 rounded-md border border-emerald-500/30 font-bold uppercase tracking-wider shrink-0">
                      Oficial
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-neutral-400 font-medium mt-0.5 flex items-center gap-1.5 truncate">
                  <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse shrink-0"></span>
                  {!adminMode
                    ? "Atendimento em tempo real"
                    : selectedShopUid && activeShopUser
                      ? activeShopUser.fullName || activeShopUser.phone || "Em linha"
                      : `${shopsList.length} banca${shopsList.length !== 1 ? "s" : ""} registadas`}
                </p>
              </div>
            </div>

            {/* Header Right Actions */}
            <div className="flex items-center space-x-2 shrink-0">
              {/* Admin Mass Message Button */}
              {adminMode && (
                <button
                  onClick={() => setIsMassModalOpen(true)}
                  className="bg-[#F97316] hover:bg-[#EA580C] text-white px-3 py-1.5 rounded-xl text-xs font-bold flex items-center space-x-1.5 shadow-sm transition-all active:scale-95 cursor-pointer"
                >
                  <Users className="w-4 h-4" />
                  <span className="hidden sm:inline">Comunicado em Massa</span>
                </button>
              )}

              {/* Close Modal Button */}
              <button
                onClick={onClose}
                className="p-2 hover:bg-neutral-800 text-neutral-400 hover:text-white rounded-full transition-all cursor-pointer"
                title="Fechar Suporte"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* MAIN BODY */}
          <div className="flex-1 bg-neutral-100 flex min-h-0 relative overflow-hidden">
            {/* ADMIN SPLIT-PANE: Left Shops List Panel (Visible on Desktop always, or Mobile when no shop selected) */}
            {adminMode && (
              <div
                className={`w-full md:w-80 lg:w-96 flex flex-col bg-white border-r border-neutral-200 shrink-0 ${
                  selectedShopUid ? "hidden md:flex" : "flex"
                }`}
              >
                {/* Search & Category Filter Header */}
                <div className="p-3.5 border-b border-neutral-200 bg-neutral-50/80 space-y-2.5">
                  <div className="relative">
                    <Search className="w-4 h-4 text-neutral-400 absolute left-3.5 top-3" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Pesquisar banca..."
                      className="w-full bg-white border border-neutral-200 rounded-xl pl-10 pr-4 py-2 text-xs font-medium focus:outline-none focus:border-[#F97316] shadow-2xs"
                    />
                    {searchQuery && (
                      <button
                        onClick={() => setSearchQuery("")}
                        className="absolute right-3 top-2.5 text-neutral-400 hover:text-neutral-600 text-xs cursor-pointer"
                      >
                        Limpar
                      </button>
                    )}
                  </div>

                  {/* Horizontal Scrollable Category Filter Pills */}
                  <div className="flex items-center space-x-1.5 overflow-x-auto pb-1 scrollbar-none text-[11px]">
                    <button
                      type="button"
                      onClick={() => setSelectedCategoryFilter("all")}
                      className={`px-2.5 py-1 rounded-full whitespace-nowrap font-bold transition-all cursor-pointer border ${
                        selectedCategoryFilter === "all"
                          ? "bg-neutral-900 text-white border-neutral-900"
                          : "bg-white text-neutral-600 border-neutral-200 hover:border-neutral-300"
                      }`}
                    >
                      Todas
                    </button>
                    {SUPPORT_CATEGORIES.map((cat) => (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => setSelectedCategoryFilter(cat.id)}
                        className={`px-2.5 py-1 rounded-full whitespace-nowrap font-bold transition-all cursor-pointer border flex items-center space-x-1 ${
                          selectedCategoryFilter === cat.id
                            ? "bg-[#F97316] text-white border-[#F97316]"
                            : "bg-white text-neutral-600 border-neutral-200 hover:border-neutral-300"
                        }`}
                      >
                        <span>{cat.icon}</span>
                        <span>{cat.shortLabel}</span>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Shops List */}
                <div className="flex-1 overflow-y-auto divide-y divide-neutral-100">
                  {shopsWithStats.length === 0 ? (
                    <div className="py-16 text-center text-neutral-400 space-y-2 px-4">
                      <MessageSquare className="w-8 h-8 mx-auto opacity-30" />
                      <p className="text-xs font-bold">Nenhuma banca encontrada</p>
                    </div>
                  ) : (
                    shopsWithStats.map(({ shop, lastMsg, unreadCount, dominantCategory }, sIdx) => {
                      const isSelected = selectedShopUid === shop.firebaseUid;
                      const catInfo = dominantCategory
                        ? SUPPORT_CATEGORIES.find((c) => c.id === dominantCategory)
                        : null;
                      return (
                        <div
                          key={
                            shop.firebaseUid
                              ? `shop-item-${shop.firebaseUid}`
                              : `shop-item-phone-${shop.phone || sIdx}`
                          }
                          onClick={() => {
                            setSelectedShopUid(shop.firebaseUid || null);
                            setEditingMsg(null);
                            setReplyToMsg(null);
                          }}
                          className={`p-3.5 flex items-center justify-between transition-all cursor-pointer group ${
                            isSelected
                              ? "bg-orange-50/80 border-l-4 border-l-[#F97316]"
                              : unreadCount > 0
                                ? "bg-orange-50/30 hover:bg-orange-50/50"
                                : "hover:bg-neutral-50"
                          }`}
                        >
                          <div className="flex items-center space-x-3 min-w-0">
                            {shop.avatarPhoto ? (
                              <img
                                src={shop.avatarPhoto}
                                alt={shop.shopName}
                                className="w-10 h-10 rounded-full object-cover border border-neutral-200 shadow-2xs shrink-0"
                              />
                            ) : (
                              <div className="w-10 h-10 rounded-full bg-gradient-to-br from-neutral-800 to-neutral-900 text-white font-black text-xs flex items-center justify-center shrink-0 shadow-2xs">
                                {shop.shopName?.slice(0, 2).toUpperCase() || "MB"}
                              </div>
                            )}

                            <div className="min-w-0 flex-1">
                              <div className="flex items-center space-x-1.5">
                                <h4 className="text-xs font-black text-neutral-900 truncate">
                                  {shop.shopName}
                                </h4>
                                {catInfo && (
                                  <span
                                    className={`text-[9px] px-1.5 py-0.2 rounded-md font-bold shrink-0 border ${catInfo.badgeBg} ${catInfo.badgeText} ${catInfo.badgeBorder}`}
                                  >
                                    {catInfo.icon} {catInfo.shortLabel}
                                  </span>
                                )}
                              </div>
                              <p className="text-[11px] text-neutral-500 font-medium truncate">
                                {shop.fullName}
                              </p>
                              {lastMsg && (
                                <p className="text-[11px] text-neutral-500 font-normal truncate mt-0.5">
                                  <span className="font-bold text-neutral-700">
                                    {lastMsg.senderRole === "admin" ? "Você: " : ""}
                                  </span>
                                  {lastMsg.text || "📷 Imagem"}
                                </p>
                              )}
                            </div>
                          </div>

                          {/* Right Column (Time & Badges) */}
                          <div className="text-right shrink-0 ml-2.5 flex flex-col items-end space-y-1">
                            {lastMsg && (
                              <span className="text-[10px] font-bold text-neutral-400">
                                {safeFormatTime(lastMsg.timestamp, "pt-PT", {
                                  hour: "2-digit",
                                  minute: "2-digit",
                                })}
                              </span>
                            )}
                            {unreadCount > 0 && (
                              <span className="bg-red-600 text-white text-[10px] font-black px-1.5 py-0.5 rounded-full shadow-xs animate-pulse min-w-4.5 text-center">
                                {unreadCount}
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            )}

            {/* CHAT CONVERSATION VIEW (Full width for User, or Right Pane for Admin) */}
            {!adminMode || selectedShopUid ? (
              <div className="flex-1 flex flex-col min-h-0 bg-[#F3EDE2] relative">
                {/* TOP TOPIC / CATEGORY SELECTOR BAR */}
                <div className="bg-white/95 backdrop-blur-xs border-b border-neutral-200/90 px-3.5 py-2 flex items-center justify-between shrink-0 shadow-2xs">
                  <div className="flex items-center space-x-2 overflow-x-auto scrollbar-none py-0.5">
                    <span className="text-[11px] font-bold text-neutral-400 uppercase tracking-wider flex items-center gap-1 shrink-0">
                      <Filter className="w-3 h-3" /> Assunto:
                    </span>
                    {SUPPORT_CATEGORIES.map((cat) => {
                      const isActive = activeCategory === cat.id;
                      return (
                        <button
                          key={cat.id}
                          type="button"
                          onClick={() => setActiveCategory(cat.id)}
                          className={`px-2.5 py-1 rounded-full text-xs font-bold transition-all cursor-pointer whitespace-nowrap border flex items-center space-x-1 ${
                            isActive
                              ? `${cat.badgeBg} ${cat.badgeText} ${cat.badgeBorder} shadow-2xs ring-1 ring-orange-400/40`
                              : "bg-neutral-50 text-neutral-600 border-neutral-200 hover:bg-neutral-100"
                          }`}
                          title={cat.description}
                        >
                          <span>{cat.icon}</span>
                          <span>{cat.shortLabel}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* MESSAGES LIST SCROLLABLE CONTAINER */}
                <div
                  ref={messagesContainerRef}
                  onScroll={handleScroll}
                  className="flex-1 overflow-y-auto p-3.5 md:p-6 space-y-4"
                >
                  {currentThreadMessages.length === 0 ? (
                    <div className="py-16 text-center space-y-3 max-w-sm mx-auto">
                      <div className="w-14 h-14 rounded-2xl bg-orange-100 text-[#F97316] flex items-center justify-center mx-auto shadow-sm">
                        <MessageSquare className="w-7 h-7" />
                      </div>
                      <h4 className="text-sm font-black text-neutral-800">Inicie o Atendimento</h4>
                      <p className="text-xs text-neutral-500 leading-relaxed">
                        {!adminMode
                          ? "Envie a sua dúvida ou solicitação ao suporte. Nossa equipe responderá o mais rápido possível!"
                          : "Envie uma mensagem para esta banca."}
                      </p>
                    </div>
                  ) : (
                    groupedMessages.map((group) => (
                      <div key={group.dateLabel} className="space-y-3">
                        {/* Clean Date Divider */}
                        <div className="flex items-center justify-center my-2">
                          <span className="bg-white/90 backdrop-blur-xs text-neutral-600 text-[10px] font-bold px-3 py-1 rounded-full shadow-2xs border border-neutral-200/60 uppercase tracking-wider">
                            {group.dateLabel}
                          </span>
                        </div>

                        {/* Messages inside this Day */}
                        {group.items.map((msg, idx) => {
                          const isMe = adminMode
                            ? msg.senderRole === "admin"
                            : msg.senderRole === "user";
                          const isPrevSameSender =
                            idx > 0 && group.items[idx - 1].senderRole === msg.senderRole;

                          // STRICT EDIT RULE: Can only edit if sender AND NOT yet viewed by recipient!
                          const canEdit = canEditMessage(msg, isMe);
                          const isMenuOpen = activeMenuMsgId === msg.id;

                          // Read receipt calculation:
                          // For Admin sent messages: viewed when readByUser === true
                          // For User sent messages: viewed when readByAdmin === true
                          const isReadByRecipient = adminMode ? msg.readByUser : msg.readByAdmin;
                          const msgCatInfo = msg.category
                            ? SUPPORT_CATEGORIES.find((c) => c.id === msg.category)
                            : null;

                          return (
                            <div
                              key={msg.id || idx}
                              className={`flex flex-col ${isMe ? "items-end" : "items-start"} ${isPrevSameSender ? "mt-1" : "mt-3.5"}`}
                            >
                              {/* Sender label for incoming messages */}
                              {!isMe && !isPrevSameSender && (
                                <span className="text-[10px] font-bold text-neutral-500 mb-1 px-1 flex items-center gap-1.5">
                                  {msg.senderRole === "admin" ? (
                                    <>
                                      <ShieldCheck className="w-3.5 h-3.5 text-[#F97316]" />
                                      <span>Suporte Minha Banca</span>
                                    </>
                                  ) : (
                                    <span>{msg.senderName}</span>
                                  )}
                                  {msgCatInfo && (
                                    <span
                                      className={`text-[9px] px-1.5 py-0.2 rounded-md font-bold border ${msgCatInfo.badgeBg} ${msgCatInfo.badgeText} ${msgCatInfo.badgeBorder}`}
                                    >
                                      {msgCatInfo.icon} {msgCatInfo.shortLabel}
                                    </span>
                                  )}
                                </span>
                              )}

                              {/* Bubble Wrapper with Context Dropdown */}
                              <div className="relative group max-w-[90%] sm:max-w-[80%] md:max-w-[70%]">
                                {/* Message Bubble */}
                                <div
                                  className={`rounded-2xl p-3.5 shadow-2xs transition-all ${
                                    isMe
                                      ? "bg-[#F97316] text-white rounded-tr-xs shadow-orange-500/10"
                                      : "bg-white text-neutral-800 border border-neutral-200/90 rounded-tl-xs shadow-neutral-200/40"
                                  }`}
                                >
                                  {/* Reply Reference Box */}
                                  {msg.replyTo && (
                                    <div
                                      className={`mb-2 p-2 rounded-xl text-xs border-l-3 ${
                                        isMe
                                          ? "bg-black/15 border-white/70 text-white/95"
                                          : "bg-neutral-100 border-[#F97316] text-neutral-700"
                                      }`}
                                    >
                                      <span className="font-bold block text-[10px] opacity-85">
                                        {msg.replyTo.senderName}
                                      </span>
                                      <p className="truncate text-[11px] mt-0.5">
                                        {msg.replyTo.text}
                                      </p>
                                    </div>
                                  )}

                                  {/* Image Attachment */}
                                  {msg.imageUrl && (
                                    <div className="mb-2 overflow-hidden rounded-xl bg-black/5 relative group/img cursor-pointer">
                                      <img
                                        src={msg.imageUrl}
                                        alt="Anexo"
                                        className="max-h-64 w-full object-cover rounded-xl transition-transform hover:scale-[1.01]"
                                        onClick={() => setImagePreviewModal(msg.imageUrl!)}
                                      />
                                      <button
                                        onClick={() => setImagePreviewModal(msg.imageUrl!)}
                                        className="absolute top-2 right-2 p-1.5 bg-black/60 text-white rounded-lg opacity-0 group-hover/img:opacity-100 transition-opacity cursor-pointer"
                                        title="Ampliar Imagem"
                                      >
                                        <Maximize2 className="w-3.5 h-3.5" />
                                      </button>
                                    </div>
                                  )}

                                  {/* Message Text */}
                                  {msg.text && (
                                    <p className="text-xs md:text-sm font-medium leading-relaxed whitespace-pre-wrap break-words">
                                      {msg.text}
                                    </p>
                                  )}

                                  {/* Footer: Time, Edit label, & Status check */}
                                  <div
                                    className={`flex items-center justify-end space-x-1.5 text-[10px] mt-1.5 ${
                                      isMe ? "text-white/80" : "text-neutral-400"
                                    }`}
                                  >
                                    {/* Edited Indicator */}
                                    {msg.edited && (
                                      <span className="italic text-[9px] font-semibold opacity-90">
                                        (editada)
                                      </span>
                                    )}

                                    <span>
                                      {safeFormatTime(msg.timestamp, "pt-PT", {
                                        hour: "2-digit",
                                        minute: "2-digit",
                                      })}
                                    </span>

                                    {/* Status Check Indicators (Only on Sent Messages) */}
                                    {isMe && (
                                      <span
                                        className="inline-flex items-center ml-0.5"
                                        title={
                                          isReadByRecipient
                                            ? "Visualizada pelo destinatário"
                                            : "Entregue"
                                        }
                                      >
                                        {isReadByRecipient ? (
                                          <CheckCheck className="w-3.5 h-3.5 text-cyan-200 drop-shadow-xs" />
                                        ) : (
                                          <Check className="w-3.5 h-3.5 opacity-75" />
                                        )}
                                      </span>
                                    )}
                                  </div>
                                </div>

                                {/* Floating Action Trigger on Hover / Tap */}
                                <div
                                  className={`absolute ${
                                    isMe ? "-left-10" : "-right-10"
                                  } top-1/2 -translate-y-1/2 hidden group-hover:flex items-center space-x-1 bg-white border border-neutral-200 rounded-full p-1 shadow-md z-10`}
                                >
                                  <div className="relative">
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setActiveMenuMsgId(isMenuOpen ? null : msg.id || null);
                                      }}
                                      className="p-1 text-neutral-500 hover:text-neutral-900 rounded-full hover:bg-neutral-100 transition-colors cursor-pointer"
                                      title="Opções da mensagem"
                                    >
                                      <MoreVertical className="w-3.5 h-3.5" />
                                    </button>

                                    {/* Action Dropdown Menu */}
                                    {isMenuOpen && (
                                      <div
                                        className={`absolute ${isMe ? "right-0" : "left-0"} top-8 bg-white border border-neutral-200 rounded-2xl shadow-xl py-1.5 w-44 z-30 animate-fade-in text-xs`}
                                        onClick={(e) => e.stopPropagation()}
                                      >
                                        {/* Reply */}
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setReplyToMsg(msg);
                                            setEditingMsg(null);
                                            setActiveMenuMsgId(null);
                                            textareaRef.current?.focus();
                                          }}
                                          className="w-full px-3.5 py-2 text-left text-neutral-700 hover:bg-neutral-50 flex items-center space-x-2 cursor-pointer font-medium"
                                        >
                                          <CornerUpLeft className="w-4 h-4 text-neutral-500" />
                                          <span>Responder</span>
                                        </button>

                                        {/* Copy Text */}
                                        {msg.text && (
                                          <button
                                            type="button"
                                            onClick={() => handleCopyText(msg)}
                                            className="w-full px-3.5 py-2 text-left text-neutral-700 hover:bg-neutral-50 flex items-center space-x-2 cursor-pointer font-medium"
                                          >
                                            <Copy className="w-4 h-4 text-neutral-500" />
                                            <span>
                                              {copiedMsgId === msg.id ? "Copiado!" : "Copiar texto"}
                                            </span>
                                          </button>
                                        )}

                                        {/* Edit Message (Strictly allowed ONLY before recipient has viewed) */}
                                        {canEdit && (
                                          <button
                                            type="button"
                                            onClick={() => handleStartEdit(msg)}
                                            className="w-full px-3.5 py-2 text-left text-amber-600 hover:bg-amber-50 flex items-center space-x-2 cursor-pointer font-medium"
                                          >
                                            <Edit3 className="w-4 h-4 text-amber-600" />
                                            <span>Editar mensagem</span>
                                          </button>
                                        )}

                                        {/* Delete Message (Synchronized) */}
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setDeleteConfirmMsg(msg);
                                            setActiveMenuMsgId(null);
                                          }}
                                          className="w-full px-3.5 py-2 text-left text-red-600 hover:bg-red-50 flex items-center space-x-2 cursor-pointer font-medium border-t border-neutral-100"
                                        >
                                          <Trash2 className="w-4 h-4 text-red-500" />
                                          <span>Excluir mensagem</span>
                                        </button>
                                      </div>
                                    )}
                                  </div>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ))
                  )}
                  <div ref={messagesEndRef} />
                </div>

                {/* Floating Scroll to Bottom Button */}
                {showScrollBottom && (
                  <button
                    onClick={() => scrollToBottom("smooth")}
                    className="absolute bottom-24 right-6 bg-white/95 text-neutral-700 hover:text-[#F97316] p-2.5 rounded-full shadow-lg border border-neutral-200 transition-all active:scale-95 cursor-pointer z-10"
                    title="Ir para a mensagem mais recente"
                  >
                    <ArrowDown className="w-4 h-4" />
                  </button>
                )}

                {/* EDITING ACTIVE BANNER */}
                {editingMsg && (
                  <div className="bg-amber-50 border-t border-amber-200/80 px-4 py-2.5 flex items-center justify-between text-xs text-amber-950 shrink-0 animate-fade-in shadow-2xs">
                    <div className="flex items-center space-x-2 min-w-0">
                      <Edit3 className="w-4 h-4 text-amber-600 shrink-0" />
                      <div className="min-w-0">
                        <span className="font-black text-[10px] uppercase block tracking-wider text-amber-700">
                          A editar mensagem (antes de ser visualizada)
                        </span>
                        <p className="truncate text-amber-800/80 text-[11px]">{editingMsg.text}</p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={handleCancelEdit}
                      className="p-1 hover:bg-amber-100 rounded-full text-amber-700 cursor-pointer"
                      title="Cancelar Edição"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                )}

                {/* REPLY PREVIEW BANNER */}
                {replyToMsg && !editingMsg && (
                  <div className="bg-orange-50 border-t border-orange-200 px-4 py-2 flex items-center justify-between text-xs text-orange-950 shrink-0 animate-fade-in shadow-2xs">
                    <div className="flex items-center space-x-2 min-w-0">
                      <CornerUpLeft className="w-4 h-4 text-[#F97316] shrink-0" />
                      <div className="min-w-0">
                        <span className="font-black text-[10px] uppercase block tracking-wider text-[#F97316]">
                          A responder a {replyToMsg.senderName}
                        </span>
                        <p className="truncate text-neutral-600 text-[11px] font-medium">
                          {replyToMsg.text || "Anexo de Imagem"}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setReplyToMsg(null)}
                      className="p-1 hover:bg-orange-100 rounded-full text-neutral-500 cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                )}

                {/* SELECTED IMAGE ATTACHMENT PREVIEW */}
                {selectedImageBase64 && !editingMsg && (
                  <div className="bg-neutral-100 border-t border-neutral-200 p-2.5 flex items-center justify-between shrink-0">
                    <div className="flex items-center space-x-3">
                      <img
                        src={selectedImageBase64}
                        alt="Anexo selecionado"
                        className="w-12 h-12 rounded-lg object-cover border border-neutral-300 shadow-2xs"
                      />
                      <span className="text-xs font-bold text-neutral-700">Imagem anexada</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSelectedImageBase64(null)}
                      className="p-1.5 bg-neutral-200 hover:bg-neutral-300 rounded-full text-neutral-600 cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                )}

                {/* MODERN INPUT BAR */}
                <form
                  onSubmit={handleSendMessage}
                  className="bg-white border-t border-neutral-200/90 p-2.5 sm:p-3.5 flex items-end space-x-2 shrink-0 sticky bottom-0"
                >
                  {/* File Input */}
                  <input
                    type="file"
                    ref={fileInputRef}
                    onChange={(e) => handleImagePick(e, false)}
                    accept="image/*"
                    className="hidden"
                  />

                  {!editingMsg && (
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="p-2.5 text-neutral-500 hover:text-[#F97316] hover:bg-orange-50 rounded-2xl transition-all cursor-pointer shrink-0 mb-0.5"
                      title="Anexar Imagem ou Comprovante"
                    >
                      <ImageIcon className="w-5 h-5" />
                    </button>
                  )}

                  {/* Multiline Auto-resizing Textarea */}
                  <div className="flex-1 bg-neutral-100 border border-neutral-200/80 rounded-2xl px-3.5 py-2 focus-within:border-[#F97316] focus-within:bg-white transition-all flex items-center">
                    <textarea
                      ref={textareaRef}
                      rows={1}
                      value={inputText}
                      onChange={(e) => setInputText(e.target.value)}
                      onKeyDown={handleKeyDown}
                      placeholder={
                        editingMsg
                          ? "Editar a sua mensagem..."
                          : `Escreva uma mensagem (${activeCategoryObj.shortLabel})...`
                      }
                      className="w-full bg-transparent resize-none text-xs md:text-sm font-medium focus:outline-none text-neutral-800 max-h-28 leading-relaxed"
                    />
                  </div>

                  {/* Send / Save Button */}
                  <button
                    type="submit"
                    disabled={(!inputText.trim() && !selectedImageBase64) || isSending}
                    className="p-3 bg-[#F97316] hover:bg-[#EA580C] disabled:opacity-40 text-white rounded-2xl shadow-md transition-all active:scale-95 cursor-pointer shrink-0 flex items-center justify-center mb-0.5"
                    title={editingMsg ? "Guardar Alterações" : "Enviar Mensagem"}
                  >
                    {isSending ? (
                      <RefreshCw className="w-5 h-5 animate-spin" />
                    ) : editingMsg ? (
                      <CheckCircle2 className="w-5 h-5" />
                    ) : (
                      <Send className="w-5 h-5" />
                    )}
                  </button>
                </form>
              </div>
            ) : (
              /* ADMIN EMPTY STATE (DESKTOP) WHEN NO CONVERSATION IS SELECTED */
              <div className="hidden md:flex flex-1 flex-col items-center justify-center p-8 text-center bg-[#F3EDE2]">
                <div className="w-16 h-16 rounded-3xl bg-orange-100 text-[#F97316] flex items-center justify-center mb-4 shadow-sm">
                  <MessageSquare className="w-8 h-8" />
                </div>
                <h3 className="text-base font-black text-neutral-900 mb-1">
                  Selecione uma conversa de suporte
                </h3>
                <p className="text-xs text-neutral-500 max-w-sm">
                  Escolha uma das bancas na lista lateral para responder em tempo real, prestar
                  assistência técnica ou gerir pagamentos.
                </p>
              </div>
            )}
          </div>
        </motion.div>
      </motion.div>

      {/* CONFIRMATION MODAL FOR DELETION */}
      <AnimatePresence>
        {deleteConfirmMsg && (
          <PortalModal>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-neutral-950/75 backdrop-blur-xs z-65 flex items-center justify-center p-4"
              onClick={() => !isDeleting && setDeleteConfirmMsg(null)}
            >
              <motion.div
                initial={{ scale: 0.95, y: 10 }}
                animate={{ scale: 1, y: 0 }}
                exit={{ scale: 0.95, y: 10 }}
                className="bg-white max-w-sm w-full rounded-3xl shadow-2xl overflow-hidden border border-neutral-200 p-5 space-y-4"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-center space-x-3 text-red-600">
                  <div className="w-10 h-10 rounded-2xl bg-red-100 flex items-center justify-center shrink-0">
                    <Trash2 className="w-5 h-5 text-red-600" />
                  </div>
                  <div>
                    <h3 className="text-sm font-black text-neutral-900">Excluir esta mensagem?</h3>
                    <p className="text-xs text-neutral-500 font-medium">
                      A mensagem será excluída para ambas as partes.
                    </p>
                  </div>
                </div>

                <p className="text-xs text-neutral-600 bg-neutral-50 p-3 rounded-xl border border-neutral-200/70 italic truncate">
                  "{deleteConfirmMsg.text || "Anexo de Imagem"}"
                </p>

                <div className="flex items-center space-x-2 pt-1">
                  <button
                    type="button"
                    disabled={isDeleting}
                    onClick={() => setDeleteConfirmMsg(null)}
                    className="flex-1 py-2.5 bg-neutral-100 hover:bg-neutral-200 text-neutral-800 rounded-xl text-xs font-bold transition-all cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    disabled={isDeleting}
                    onClick={handleExecuteDelete}
                    className="flex-1 py-2.5 bg-red-600 hover:bg-red-700 text-white rounded-xl text-xs font-bold shadow-sm transition-all cursor-pointer flex items-center justify-center space-x-1.5"
                  >
                    {isDeleting ? (
                      <RefreshCw className="w-4 h-4 animate-spin" />
                    ) : (
                      <>
                        <Trash2 className="w-4 h-4" />
                        <span>Excluir</span>
                      </>
                    )}
                  </button>
                </div>
              </motion.div>
            </motion.div>
          </PortalModal>
        )}
      </AnimatePresence>

      {/* PROFILE & ZOOMABLE AVATAR MODAL */}
      <AnimatePresence>
        {profileModal?.isOpen && (
          <PortalModal>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-neutral-950/85 backdrop-blur-md z-70 flex items-center justify-center p-4"
              onClick={() => setProfileModal(null)}
            >
              <motion.div
                initial={{ scale: 0.92, y: 15 }}
                animate={{ scale: 1, y: 0 }}
                exit={{ scale: 0.92, y: 15 }}
                className="bg-white max-w-md w-full rounded-3xl shadow-2xl overflow-hidden border border-neutral-100 flex flex-col"
                onClick={(e) => e.stopPropagation()}
              >
                {/* Header */}
                <div className="bg-neutral-900 text-white p-4 flex items-center justify-between">
                  <div className="flex items-center space-x-2">
                    <UserIcon className="w-4 h-4 text-[#F97316]" />
                    <span className="text-xs font-black uppercase tracking-wider">
                      {profileModal.isOfficialAdmin ? "Canal Oficial" : "Perfil da Banca"}
                    </span>
                  </div>
                  <button
                    onClick={() => setProfileModal(null)}
                    className="p-1.5 hover:bg-neutral-800 text-neutral-400 hover:text-white rounded-full cursor-pointer"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                {/* Avatar Display with Interactive Zoom */}
                <div className="relative bg-neutral-950 flex items-center justify-center overflow-hidden h-72 sm:h-80 select-none">
                  {profileModal.photo ? (
                    <motion.img
                      src={profileModal.photo}
                      alt={profileModal.name}
                      style={{ scale: avatarZoom }}
                      className="max-h-full max-w-full object-contain transition-transform duration-200"
                    />
                  ) : (
                    <div className="w-32 h-32 rounded-full bg-gradient-to-br from-[#F97316] to-amber-500 flex items-center justify-center text-white font-black text-4xl shadow-2xl border-4 border-white/20">
                      {profileModal.isOfficialAdmin ? (
                        <MessageSquare className="w-16 h-16" />
                      ) : (
                        profileModal.name.slice(0, 2).toUpperCase()
                      )}
                    </div>
                  )}

                  {/* Zoom Controls Overlay */}
                  <div className="absolute bottom-3 right-3 flex items-center space-x-1.5 bg-black/60 backdrop-blur-md rounded-2xl p-1.5 border border-white/10 text-white">
                    <button
                      onClick={() => setAvatarZoom((z) => Math.max(z - 0.25, 0.75))}
                      className="p-1.5 hover:bg-white/20 rounded-xl transition-colors cursor-pointer"
                      title="Reduzir"
                    >
                      <ZoomOut className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => setAvatarZoom(1)}
                      className="px-2 py-1 hover:bg-white/20 rounded-xl text-[10px] font-bold transition-colors cursor-pointer"
                      title="Repor zoom"
                    >
                      {Math.round(avatarZoom * 100)}%
                    </button>
                    <button
                      onClick={() => setAvatarZoom((z) => Math.min(z + 0.25, 3))}
                      className="p-1.5 hover:bg-white/20 rounded-xl transition-colors cursor-pointer"
                      title="Ampliar"
                    >
                      <ZoomIn className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Info Box */}
                <div className="p-5 space-y-3 bg-white">
                  <div>
                    <div className="flex items-center space-x-2">
                      <h3 className="text-base font-black text-neutral-900">{profileModal.name}</h3>
                      {profileModal.isOfficialAdmin && (
                        <span className="bg-emerald-100 text-emerald-700 text-[10px] px-2 py-0.5 rounded-full font-bold">
                          Verificado
                        </span>
                      )}
                    </div>
                    {profileModal.subtitle && (
                      <p className="text-xs text-neutral-500 font-medium mt-0.5">
                        {profileModal.subtitle}
                      </p>
                    )}
                  </div>

                  {/* NEVER SHOW ADMIN PHONE TO USER. Only show phone if Admin is inspecting a shop user */}
                  {profileModal.phone && (
                    <div className="bg-neutral-50 p-3 rounded-2xl border border-neutral-200/80 text-xs font-semibold text-neutral-700">
                      <span>Contacto: {profileModal.phone}</span>
                    </div>
                  )}

                  <div className="pt-2">
                    <button
                      type="button"
                      onClick={() => setProfileModal(null)}
                      className="w-full py-2.5 bg-neutral-900 hover:bg-neutral-800 text-white rounded-xl text-xs font-bold transition-all cursor-pointer"
                    >
                      Fechar
                    </button>
                  </div>
                </div>
              </motion.div>
            </motion.div>
          </PortalModal>
        )}
      </AnimatePresence>

      {/* FULLSCREEN IMAGE PREVIEW OVERLAY */}
      <AnimatePresence>
        {imagePreviewModal && (
          <PortalModal>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-black/95 backdrop-blur-md z-75 flex items-center justify-center p-4"
              onClick={() => setImagePreviewModal(null)}
            >
              <button
                onClick={() => setImagePreviewModal(null)}
                className="absolute top-4 right-4 p-3 bg-white/10 hover:bg-white/20 text-white rounded-full transition-all cursor-pointer z-10"
              >
                <X className="w-6 h-6" />
              </button>
              <img
                src={imagePreviewModal}
                alt="Visualização"
                className="max-w-full max-h-[90vh] object-contain rounded-2xl shadow-2xl"
              />
            </motion.div>
          </PortalModal>
        )}
      </AnimatePresence>

      {/* MASS BROADCAST MODAL (ADMIN ONLY) */}
      <AnimatePresence>
        {isMassModalOpen && (
          <PortalModal>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-neutral-950/70 backdrop-blur-xs z-55 flex items-center justify-center p-4"
            >
              <motion.div
                initial={{ scale: 0.95, y: 10 }}
                animate={{ scale: 1, y: 0 }}
                exit={{ scale: 0.95, y: 10 }}
                className="bg-white max-w-lg w-full rounded-3xl shadow-2xl overflow-hidden border border-neutral-100 flex flex-col max-h-[90vh]"
              >
                {/* Modal Header */}
                <div className="bg-neutral-900 text-white px-6 py-4 flex items-center justify-between">
                  <div className="flex items-center space-x-2">
                    <Users className="w-5 h-5 text-[#F97316]" />
                    <h3 className="text-sm font-black uppercase tracking-wider">
                      Enviar Mensagem em Massa
                    </h3>
                  </div>
                  <button
                    onClick={() => setIsMassModalOpen(false)}
                    className="p-1.5 hover:bg-neutral-800 text-neutral-400 hover:text-white rounded-full cursor-pointer"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                {/* Modal Content */}
                <div className="p-6 overflow-y-auto space-y-4 flex-1">
                  <p className="text-xs text-neutral-600 leading-relaxed font-medium">
                    Selecione as bancas para enviar um comunicado ou mensagem importante. Cada banca
                    receberá a mensagem individualmente no chat de suporte.
                  </p>

                  {/* Select All Toggle */}
                  <div className="flex items-center justify-between bg-neutral-100 p-3 rounded-2xl border border-neutral-200">
                    <span className="text-xs font-bold text-neutral-800">
                      {selectedShopUids.size} de {shopsList.length} bancas selecionadas
                    </span>
                    <button
                      type="button"
                      onClick={handleToggleSelectAllShops}
                      className="text-xs font-black text-[#F97316] hover:underline cursor-pointer"
                    >
                      {selectedShopUids.size === shopsList.length
                        ? "Desselecionar Todos"
                        : "Selecionar Todos"}
                    </button>
                  </div>

                  {/* Shops Checkbox List */}
                  <div className="max-h-44 overflow-y-auto border border-neutral-200 rounded-2xl p-2 space-y-1 bg-white">
                    {shopsList.map((shop, sIdx) => {
                      const isSelected = selectedShopUids.has(shop.firebaseUid!);
                      return (
                        <div
                          key={
                            shop.firebaseUid
                              ? `mass-shop-${shop.firebaseUid}`
                              : `mass-shop-phone-${shop.phone || sIdx}`
                          }
                          onClick={() => handleToggleShopSelect(shop.firebaseUid!)}
                          className={`p-2 rounded-xl flex items-center justify-between cursor-pointer transition-all ${
                            isSelected
                              ? "bg-orange-50 text-neutral-900 font-bold"
                              : "hover:bg-neutral-50 text-neutral-700"
                          }`}
                        >
                          <div className="flex items-center space-x-2.5 min-w-0">
                            {isSelected ? (
                              <CheckSquare className="w-4 h-4 text-[#F97316] shrink-0" />
                            ) : (
                              <Square className="w-4 h-4 text-neutral-400 shrink-0" />
                            )}
                            <span className="text-xs truncate">{shop.shopName}</span>
                          </div>
                          <span className="text-[10px] text-neutral-400 font-normal truncate">
                            {shop.phone}
                          </span>
                        </div>
                      );
                    })}
                  </div>

                  {/* Category Selection for Mass Broadcast */}
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-neutral-700 block">
                      Categoria do Comunicado
                    </label>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                      {SUPPORT_CATEGORIES.map((cat) => (
                        <button
                          key={cat.id}
                          type="button"
                          onClick={() => setMassCategory(cat.id)}
                          className={`p-2 rounded-xl text-xs font-bold border flex items-center space-x-1.5 transition-all ${
                            massCategory === cat.id
                              ? `${cat.badgeBg} ${cat.badgeText} ${cat.badgeBorder} shadow-2xs`
                              : "bg-white text-neutral-600 border-neutral-200"
                          }`}
                        >
                          <span>{cat.icon}</span>
                          <span className="truncate">{cat.shortLabel}</span>
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Mass Message Inputs */}
                  <div className="space-y-2">
                    <label className="text-xs font-bold text-neutral-700 block">Mensagem</label>
                    <textarea
                      rows={3}
                      value={massText}
                      onChange={(e) => setMassText(e.target.value)}
                      placeholder="Escreva a mensagem geral..."
                      className="w-full bg-neutral-50 border border-neutral-200 rounded-xl p-3 text-xs font-medium focus:outline-none focus:border-[#F97316] focus:bg-white"
                    />
                  </div>

                  {/* Image Attachment for Mass */}
                  <div>
                    <input
                      type="file"
                      ref={massFileInputRef}
                      onChange={(e) => handleImagePick(e, true)}
                      accept="image/*"
                      className="hidden"
                    />
                    {massImageBase64 ? (
                      <div className="flex items-center justify-between p-2.5 bg-neutral-100 rounded-xl border border-neutral-200">
                        <div className="flex items-center space-x-2">
                          <img
                            src={massImageBase64}
                            alt="Anexo"
                            className="w-10 h-10 rounded-lg object-cover"
                          />
                          <span className="text-xs font-bold text-neutral-700">Imagem anexada</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setMassImageBase64(null)}
                          className="p-1 hover:bg-neutral-200 rounded-full text-neutral-600 cursor-pointer"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => massFileInputRef.current?.click()}
                        className="w-full py-2.5 border border-dashed border-neutral-300 rounded-xl text-xs font-bold text-neutral-600 hover:border-[#F97316] hover:text-[#F97316] flex items-center justify-center space-x-2 transition-all cursor-pointer"
                      >
                        <ImageIcon className="w-4 h-4" />
                        <span>Adicionar Imagem / Anexo ao Comunicado</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Modal Footer */}
                <div className="bg-neutral-50 p-4 border-t border-neutral-200 flex space-x-2">
                  <button
                    type="button"
                    onClick={() => setIsMassModalOpen(false)}
                    className="flex-1 py-2.5 border border-neutral-300 rounded-xl text-xs font-bold text-neutral-600 hover:bg-neutral-100 cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    onClick={handleSendMassMessage}
                    disabled={
                      selectedShopUids.size === 0 ||
                      (!massText.trim() && !massImageBase64) ||
                      isMassSending
                    }
                    className="flex-1 py-2.5 bg-[#F97316] hover:bg-[#EA580C] disabled:opacity-40 text-white rounded-xl text-xs font-bold shadow-md flex items-center justify-center space-x-2 cursor-pointer transition-all"
                  >
                    {isMassSending ? (
                      <RefreshCw className="w-4 h-4 animate-spin" />
                    ) : (
                      <>
                        <Send className="w-4 h-4" />
                        <span>Enviar ({selectedShopUids.size})</span>
                      </>
                    )}
                  </button>
                </div>
              </motion.div>
            </motion.div>
          </PortalModal>
        )}
      </AnimatePresence>
    </PortalModal>
  );
}

/**
 * Floating Support Button component with real-time unread badge
 */
export function FloatingSupportButton({ user, onClick }: { user: User; onClick: () => void }) {
  const [unreadCount, setUnreadCount] = useState(0);
  const adminMode = isAdmin(user);

  useEffect(() => {
    if (!user?.firebaseUid) return;

    let unsub: (() => void) | null = null;

    if (adminMode) {
      unsub = subscribeToAllSupportMessages((allMsgs) => {
        const count = allMsgs.filter(
          (m) => m.senderRole === "user" && !m.readByAdmin && !m.deletedForAll,
        ).length;
        setUnreadCount(count);
      });
    } else {
      unsub = subscribeToUserSupportMessages(user.firebaseUid, (userMsgs) => {
        const count = userMsgs.filter(
          (m) => m.senderRole === "admin" && !m.readByUser && !m.deletedForAll,
        ).length;
        setUnreadCount(count);
      });
    }

    return () => {
      if (unsub) unsub();
    };
  }, [user?.firebaseUid, adminMode]);

  return (
    <button
      id="floating-support-btn"
      onClick={onClick}
      className="fixed bottom-20 md:bottom-6 right-4 md:right-6 z-40 bg-gradient-to-r from-[#F97316] to-amber-500 hover:from-[#EA580C] hover:to-amber-600 text-white p-3.5 md:p-4 rounded-full shadow-xl shadow-orange-500/25 flex items-center justify-center active:scale-95 transition-all duration-200 cursor-pointer border-2 border-white group"
      title="Apoio e Suporte ao Cliente"
    >
      <MessageSquare className="w-6 h-6 stroke-[2.5] group-hover:scale-110 transition-transform" />
      {unreadCount > 0 && (
        <span className="absolute -top-1.5 -right-1.5 bg-red-600 text-white text-[10px] font-black w-5 h-5 rounded-full flex items-center justify-center border-2 border-white animate-pulse shadow-md">
          {unreadCount > 99 ? "99+" : unreadCount}
        </span>
      )}
    </button>
  );
}
