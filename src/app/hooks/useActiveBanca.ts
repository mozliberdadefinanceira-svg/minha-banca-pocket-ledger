import {
  useState,
  useEffect,
  useMemo,
  useCallback,
  createContext,
  createElement,
  useContext,
  type ReactNode,
} from "react";
import { User, Banca, BancaMembership, MemberPermissions } from "../types";
import {
  getActiveBancaId,
  setActiveBancaId,
  subscribeToUserBancas,
  subscribeToUserMemberships,
  getEffectivePermissions,
  createBanca as createBancaService,
} from "../services/teamService";
import { db as dexieDb } from "../db/db";
import {
  pullDataFromCloudIncrementally,
  auth,
  db as firestoreDb,
  getCanonicalUid,
} from "../firebase";
import { collection, onSnapshot, doc } from "@/app/shims/firestore";
import { executeSyncCycle } from "../services/syncEngine";
import { getPhoneVariations, normalizePhone } from "../lib/pinUtils";
import { safeToISOString } from "../lib/dateUtils";
import { getSubscriptionDetails } from "../services/subscriptionUtils";
import { isAdmin } from "../services/subscriptionService";
import { sameBanca } from "../lib/bancaIdentity";

const ActiveBancaContext = createContext<ActiveBancaState | null>(null);

export function ActiveBancaProvider({
  value,
  children,
}: {
  value: ActiveBancaState;
  children: ReactNode;
}) {
  return createElement(ActiveBancaContext.Provider, { value }, children);
}

export interface ActiveBancaState {
  activeBancaId: string;
  activeBanca: Banca;
  ownedBancas: Banca[];
  memberBancas: BancaMembership[];
  allBancas: Array<{
    id: string;
    name: string;
    type: "principal" | "additional" | "member";
    role: string;
    logoUrl?: string;
  }>;
  currentMembership: BancaMembership | null;
  effectivePermissions: MemberPermissions;
  isOwner: boolean;
  isPrincipal: boolean;
  isBancaSubscribed: boolean;
  ownerHasActivePlan: boolean;
  operator: {
    operatorUid: string;
    operatorName: string;
    operatorPhone: string;
    operatorRole: string;
  };
  switchBanca: (targetId: string) => void;
  createBanca: (name: string, details?: Partial<Banca>) => Promise<Banca>;
  filterByBanca: <T extends { bancaId?: string }>(items: T[]) => T[];
}

export function useActiveBancaController(user: User | null): ActiveBancaState {
  const [bancas, setBancas] = useState<Banca[]>([]);
  const [memberships, setMemberships] = useState<BancaMembership[]>([]);
  const [activeBancaId, setActiveBancaIdState] = useState<string>(() => getActiveBancaId(user));

  // Define the Principal Banca for backward compatibility
  const principalBancaId = user?.firebaseUid ? `banca_${user.firebaseUid}` : "banca_default";

  // Set of all valid alias strings for THIS user's personal principal/primary banca strictly
  const principalBancaAliases = useMemo(() => {
    const set = new Set<string>();
    set.add("banca_default");
    set.add("banca-default");
    set.add(principalBancaId);
    // Demo users: their demo banca acts as the principal banca so all demo data shows
    if (user?.firebaseUid?.startsWith("demo-uid-")) {
      const demoBanca = `demo-banca-${user.country?.toLowerCase() || "mz"}`;
      set.add(demoBanca);
    }
    if (user?.firebaseUid) {
      set.add(`banca_${user.firebaseUid}`);
      set.add(`banca-${user.firebaseUid}`);
      set.add(user.firebaseUid);
    }
    try {
      const curUid = auth?.currentUser?.uid;
      if (curUid) {
        set.add(`banca_${curUid}`);
        set.add(`banca-${curUid}`);
        set.add(curUid);
      }
    } catch (e) {}
    if (user?.phone) {
      set.add(`banca_${user.phone}`);
      set.add(`banca-${user.phone}`);
      set.add(user.phone);
      const variations = getPhoneVariations(user.phone);
      for (const v of variations) {
        set.add(`banca_${v}`);
        set.add(`banca-${v}`);
        set.add(v);
      }
    }
    return set;
  }, [principalBancaId, user?.firebaseUid, user?.phone]);

  // Load cached bancas and memberships from local Dexie on mount (strictly isolated to current user)
  useEffect(() => {
    if (!user?.firebaseUid) {
      setBancas([]);
      setMemberships([]);
      return;
    }
    const currentUid = user.firebaseUid;

    dexieDb.bancas
      .toArray()
      .then((bList) => {
        const userBancas = bList.filter(
          (b) => b.ownerUid === currentUid || principalBancaAliases.has(b.id),
        );
        if (userBancas.length > 0) setBancas(userBancas);
        else setBancas([]);
      })
      .catch(() => {});

    dexieDb.memberships
      .toArray()
      .then((mList) => {
        const userMems = mList.filter((m) => m.userUid === currentUid);
        if (userMems.length > 0) {
          setMemberships(userMems);
          // Automatic onboarding to invited banca:
          // If current user has NO personal active subscription, and is on their personal banca,
          // but has an active membership in an invited banca, switch automatically!
          const userHasPersonalPlan = isAdmin(user) || getSubscriptionDetails(user).isActive;
          const currentActive = getActiveBancaId(user);
          const isCurrentPersonal =
            !currentActive ||
            currentActive === "banca_default" ||
            currentActive === "banca-default" ||
            principalBancaAliases.has(currentActive);
          if (!userHasPersonalPlan && isCurrentPersonal) {
            const activeMem = userMems.find((m) => m.status === "active" && m.role !== "owner");
            if (activeMem) {
              setActiveBancaId(activeMem.bancaId, user?.firebaseUid);
              setActiveBancaIdState(activeMem.bancaId);
            }
          }
        } else {
          setMemberships([]);
        }
      })
      .catch(() => {});
  }, [user?.firebaseUid, principalBancaAliases]);

  // Listen for cross-component banca-changed and membership-updated events
  useEffect(() => {
    if (!user?.firebaseUid) return;
    const handleBancaChanged = (e: CustomEvent<{ bancaId: string }>) => {
      if (e.detail?.bancaId) {
        setActiveBancaIdState(e.detail.bancaId);
      }
    };

    const handleMembershipUpdated = (
      _e: CustomEvent<{
        bancaId?: string;
        memberUid?: string;
        permissions?: MemberPermissions;
        role?: string;
        removed?: boolean;
      }>,
    ) => {
      dexieDb.memberships
        .toArray()
        .then((mList) => {
          setMemberships(mList);
        })
        .catch(() => {});
    };

    window.addEventListener("banca-changed" as any, handleBancaChanged as any);
    window.addEventListener("membership-updated" as any, handleMembershipUpdated as any);
    return () => {
      window.removeEventListener("banca-changed" as any, handleBancaChanged as any);
      window.removeEventListener("membership-updated" as any, handleMembershipUpdated as any);
    };
  }, []);

  // Subscribe to user owned bancas and user personal memberships
  useEffect(() => {
    if (!user?.firebaseUid) return;

    const unsubs: Array<() => void> = [];

    // 1. Owned bancas
    unsubs.push(
      subscribeToUserBancas(user.firebaseUid, (list) => {
        setBancas(list);
      }),
    );

    // 2. Memberships on user.firebaseUid
    unsubs.push(
      subscribeToUserMemberships(user.firebaseUid, (list) => {
        setMemberships((prev) => {
          const map = new Map<string, BancaMembership>();
          prev.forEach((m) => map.set(m.id, m));
          list.forEach((m) => map.set(m.id, m));
          return Array.from(map.values());
        });

        // If user has no personal plan and is on personal banca, auto-switch to active member banca
        const userHasPersonalPlan = isAdmin(user) || getSubscriptionDetails(user).isActive;
        const currentActive = getActiveBancaId(user);
        const isCurrentPersonal =
          !currentActive ||
          currentActive === "banca_default" ||
          currentActive === "banca-default" ||
          principalBancaAliases.has(currentActive);
        if (!userHasPersonalPlan && isCurrentPersonal) {
          const activeMem = list.find((m) => m.status === "active" && m.role !== "owner");
          if (activeMem) {
            setActiveBancaId(activeMem.bancaId, user?.firebaseUid);
            setActiveBancaIdState(activeMem.bancaId);
          }
        }
      }),
    );

    // 3. If Firebase auth currentUser has a different UID, subscribe to that too
    const authUid = auth?.currentUser?.uid;
    if (authUid && authUid !== user.firebaseUid) {
      unsubs.push(
        subscribeToUserMemberships(authUid, (list) => {
          setMemberships((prev) => {
            const map = new Map<string, BancaMembership>();
            prev.forEach((m) => map.set(m.id, m));
            list.forEach((m) => map.set(m.id, m));
            return Array.from(map.values());
          });
        }),
      );
    }

    // 4. Resolve canonical UID asynchronously and subscribe
    getCanonicalUid(user.firebaseUid, user.phone)
      .then((canonical) => {
        if (canonical && canonical !== user.firebaseUid && canonical !== authUid) {
          unsubs.push(
            subscribeToUserMemberships(canonical, (list) => {
              setMemberships((prev) => {
                const map = new Map<string, BancaMembership>();
                prev.forEach((m) => map.set(m.id, m));
                list.forEach((m) => map.set(m.id, m));
                return Array.from(map.values());
              });

              const userHasPersonalPlan = isAdmin(user) || getSubscriptionDetails(user).isActive;
              const currentActive = getActiveBancaId(user);
              const isCurrentPersonal =
                !currentActive ||
                currentActive === "banca_default" ||
                currentActive === "banca-default" ||
                principalBancaAliases.has(currentActive);
              if (!userHasPersonalPlan && isCurrentPersonal) {
                const activeMem = list.find((m) => m.status === "active" && m.role !== "owner");
                if (activeMem) {
                  setActiveBancaId(activeMem.bancaId, user?.firebaseUid);
                  setActiveBancaIdState(activeMem.bancaId);
                }
              }
            }),
          );
        }
      })
      .catch(() => {});

    return () => {
      unsubs.forEach((u) => {
        try {
          u();
        } catch (e) {}
      });
    };
  }, [user?.firebaseUid, user?.phone]);

  // Principal Banca representation
  const principalBanca: Banca = useMemo(() => {
    const foundOwned = bancas.find((b) => sameBanca(b.id, principalBancaId));
    return {
      id: principalBancaId,
      name: user?.shopName || "Minha Banca Principal",
      ownerUid: user?.firebaseUid || "",
      ownerName: user?.fullName || "Proprietário",
      ownerPhone: user?.phone || "",
      country: user?.country || "MZ",
      phone: user?.bancaPhone || user?.phone || "",
      address: user?.bancaAddress || "",
      taxId: user?.bancaTaxId || "",
      receiptMessage: user?.receiptMessage || "",
      logoUrl:
        foundOwned?.logoUrl || (user as any)?.bancaLogoUrl || (user as any)?.logoUrl || undefined,
      createdAt: safeToISOString(user?.createdAt),
      updatedAt: user?.updatedAt || 0,
    };
  }, [
    principalBancaId,
    bancas,
    user?.shopName,
    user?.firebaseUid,
    user?.fullName,
    user?.phone,
    user?.country,
    user?.bancaPhone,
    user?.bancaAddress,
    user?.bancaTaxId,
    user?.receiptMessage,
    user?.createdAt,
    user?.updatedAt,
    (user as any)?.bancaLogoUrl,
    (user as any)?.logoUrl,
  ]);

  // Combined list of owned bancas (Principal + Additional Bancas)
  const ownedBancas = useMemo(() => {
    const additional = bancas.filter((b) => !sameBanca(b.id, principalBancaId));
    return [principalBanca, ...additional];
  }, [bancas, principalBanca, principalBancaId]);

  // Active Banca Resolution
  const activeBanca = useMemo(() => {
    if (
      activeBancaId === principalBancaId ||
      activeBancaId === "banca_default" ||
      activeBancaId === "banca-default"
    ) {
      return principalBanca;
    }

    const foundOwned = bancas.find((b) => b.id === activeBancaId);
    if (foundOwned) return foundOwned;

    const foundMem = memberships.find((m) => m.bancaId === activeBancaId);
    if (foundMem) {
      return {
        id: foundMem.bancaId,
        name: foundMem.bancaName || "Banca",
        ownerUid: foundMem.addedByUid || "",
        ownerName: foundMem.addedByName || "Proprietário",
        ownerPhone: "",
        country: user?.country || "MZ",
        logoUrl: foundMem.bancaLogoUrl || (foundMem as any).logoUrl || undefined,
        identityColor: foundMem.identityColor,
        ownerSubscriptionPlan: foundMem.ownerSubscriptionPlan,
        ownerSubscriptionStatus: foundMem.ownerSubscriptionStatus,
        ownerSubscriptionExpiresAt: foundMem.ownerSubscriptionExpiresAt,
        ownerHasActivePlan: foundMem.ownerHasActivePlan,
        createdAt: foundMem.createdAt,
      } as Banca;
    }

    return principalBanca;
  }, [activeBancaId, bancas, memberships, principalBanca, principalBancaId, user?.country]);

  // REAL-TIME AUDIT: Active Banca Memberships Subscription
  // When user is participating in a shared or member banca (or whenever activeBancaId changes),
  // actively subscribe in real-time to bancas/{activeBancaId}/memberships so that ANY permission
  // change saved by the owner is immediately received and applied to the employee without lag!
  useEffect(() => {
    if (!activeBancaId || activeBancaId === principalBancaId || activeBancaId === "banca_default") {
      return;
    }

    const colRef = collection(firestoreDb, "bancas", activeBancaId, "memberships");
    const unsub = onSnapshot(
      colRef,
      async (snapshot) => {
        const allPhoneVars = new Set<string>();
        if (user?.phone) {
          allPhoneVars.add(normalizePhone(user.phone));
          getPhoneVariations(user.phone).forEach((v) => allPhoneVars.add(normalizePhone(v)));
        }

        const matchingDocs: BancaMembership[] = [];
        snapshot.forEach((docSnap) => {
          const d = docSnap.data();
          const docUserUid = d.userUid;
          const docPhone = d.userPhone ? normalizePhone(d.userPhone) : "";

          const isUserMatch =
            docUserUid === user?.firebaseUid ||
            (auth?.currentUser?.uid && docUserUid === auth.currentUser.uid) ||
            (docPhone && allPhoneVars.has(docPhone));

          if (isUserMatch) {
            matchingDocs.push({
              id: docSnap.id,
              bancaId: activeBancaId,
              bancaName: d.bancaName || activeBanca.name || "Banca",
              userUid: d.userUid || user?.firebaseUid || "",
              userName: d.userName || user?.fullName || "",
              userPhone: d.userPhone || user?.phone || "",
              userPhotoUrl: d.userPhotoUrl || user?.avatarPhoto || "",
              bancaLogoUrl: d.bancaLogoUrl || d.logoUrl || "",
              role: d.role || "employee",
              permissions: d.permissions,
              status: d.status || "active",
              createdAt: d.createdAt || new Date().toISOString(),
              addedByUid: d.addedByUid,
              addedByName: d.addedByName,
              ownerSubscriptionPlan: d.ownerSubscriptionPlan,
              ownerSubscriptionStatus: d.ownerSubscriptionStatus,
              ownerSubscriptionExpiresAt: d.ownerSubscriptionExpiresAt,
              ownerHasActivePlan: d.ownerHasActivePlan,
              updatedAt: d.updatedAt || Date.now(),
            });
          }
        });

        if (matchingDocs.length > 0) {
          // Save directly to Dexie and update local state
          for (const docItem of matchingDocs) {
            await dexieDb.memberships.put(docItem as any).catch(() => {});
          }
          setMemberships((prev) => {
            const map = new Map<string, BancaMembership>();
            prev.forEach((m) => map.set(m.id, m));
            matchingDocs.forEach((m) => map.set(m.id, m));
            return Array.from(map.values());
          });
        }
      },
      (err) => {
        console.warn("Real-time active banca membership listener error:", err);
      },
    );

    return () => {
      try {
        unsub();
      } catch (e) {}
    };
  }, [
    activeBancaId,
    principalBancaId,
    user?.firebaseUid,
    user?.phone,
    user?.fullName,
    user?.avatarPhoto,
    activeBanca.name,
  ]);

  // Suspension/removal takes effect immediately: never keep a revoked shared banca open.
  useEffect(() => {
    const membership = memberships.find((m) => sameBanca(m.bancaId, activeBancaId));
    if (membership && membership.role !== "owner" && membership.status !== "active") {
      setActiveBancaId(principalBancaId, user?.firebaseUid);
      setActiveBancaIdState(principalBancaId);
    }
  }, [memberships, activeBancaId, principalBancaId, user?.firebaseUid]);

  // Current User Membership in the Active Banca (if not owner)
  const currentMembership = useMemo(() => {
    return memberships.find((m) => m.bancaId === activeBanca.id) || null;
  }, [memberships, activeBanca.id]);

  const isOwner = useMemo(() => {
    // If the active banca is an invited member banca (role employee or manager), the user is NEVER the owner!
    if (currentMembership && currentMembership.role !== "owner") {
      return false;
    }
    // If activeBanca explicitly belongs to another owner and is not an alias of user's personal banca
    if (
      activeBanca.ownerUid &&
      activeBanca.ownerUid !== user?.firebaseUid &&
      !principalBancaAliases.has(activeBanca.id)
    ) {
      return false;
    }
    return activeBanca.ownerUid === user?.firebaseUid || principalBancaAliases.has(activeBanca.id);
  }, [
    currentMembership,
    activeBanca.ownerUid,
    activeBanca.id,
    user?.firebaseUid,
    principalBancaAliases,
  ]);

  const isPrincipal = principalBancaAliases.has(activeBanca.id);

  // Real-time resolution of the Owner's subscription for the active banca
  const [ownerHasActivePlan, setOwnerHasActivePlan] = useState<boolean>(() => {
    if (!user) return false;
    // Default to true for members so they are not blocked on startup
    return true;
  });
  const [ownerDeadline, setOwnerDeadline] = useState(0);
  // App already refreshes subscription access; avoid one timer per hook consumer.
  const accessNow = Date.now();

  useEffect(() => {
    if (!user) {
      setOwnerHasActivePlan(false);
      return;
    }

    if (isOwner) {
      const isOwnerActive = isAdmin(user) || getSubscriptionDetails(user).isActive;
      setOwnerHasActivePlan(isOwnerActive);
      return;
    }

    // For invited member / employee in another banca:
    const ownerUid = activeBanca.ownerUid || currentMembership?.addedByUid;

    // Fast initial check from membership or activeBanca
    if (currentMembership?.ownerHasActivePlan !== undefined) {
      setOwnerHasActivePlan(currentMembership.ownerHasActivePlan);
    } else if (activeBanca.ownerHasActivePlan !== undefined) {
      setOwnerHasActivePlan(activeBanca.ownerHasActivePlan);
    } else if (currentMembership?.status === "active") {
      setOwnerHasActivePlan(true);
    }

    let cancelled = false;
    const unsubs: Array<() => void> = [];

    // 1. Check cached owner in local Dexie & Firestore user doc
    if (ownerUid) {
      dexieDb.users
        .where("firebaseUid")
        .equals(ownerUid)
        .first()
        .then((cachedOwner) => {
          if (!cancelled && cachedOwner) {
            const isActive = isAdmin(cachedOwner) || getSubscriptionDetails(cachedOwner).isActive;
            setOwnerHasActivePlan(isActive);
          }
        })
        .catch(() => {});

      try {
        const ownerDocRef = doc(firestoreDb, "users", ownerUid);
        const unsub = onSnapshot(
          ownerDocRef,
          (snap) => {
            if (cancelled) return;
            if (snap.exists()) {
              const ownerData = snap.data() as User;
              const isActive = isAdmin(ownerData) || getSubscriptionDetails(ownerData).isActive;
              setOwnerHasActivePlan(isActive);
              dexieDb.users
                .put({ ...ownerData, id: snap.id, firebaseUid: ownerUid } as any)
                .catch(() => {});
            }
          },
          (err) => {
            console.warn("Real-time owner subscription listener notice:", err);
          },
        );
        unsubs.push(unsub);
      } catch (e) {}
    }

    // 2. Also listen to the banca document in Firestore
    if (activeBanca.id && !principalBancaAliases.has(activeBanca.id)) {
      try {
        const bancaDocRef = doc(firestoreDb, "bancas", activeBanca.id);
        const unsubBanca = onSnapshot(
          bancaDocRef,
          (snap) => {
            if (cancelled) return;
            if (snap.exists()) {
              const bData = snap.data();
              const deadline = new Date(
                bData.ownerAccessExpiresAt || bData.ownerSubscriptionExpiresAt || 0,
              ).getTime();
              setOwnerDeadline(Number.isFinite(deadline) ? deadline : 0);
              if (bData.ownerHasActivePlan !== undefined) {
                setOwnerHasActivePlan(bData.ownerHasActivePlan);
              } else if (bData.ownerSubscriptionStatus) {
                const status = String(bData.ownerSubscriptionStatus).toLowerCase();
                if (status === "cancelled" || status === "expired") {
                  setOwnerHasActivePlan(false);
                } else if (["active", "trial", "approved", "paid"].includes(status)) {
                  setOwnerHasActivePlan(true);
                }
              }
            }
          },
          (err) => {
            console.warn("Real-time banca doc listener notice:", err);
          },
        );
        unsubs.push(unsubBanca);
      } catch (e) {}
    }

    return () => {
      cancelled = true;
      unsubs.forEach((u) => {
        try {
          u();
        } catch (e) {}
      });
    };
  }, [
    isOwner,
    user,
    activeBanca.ownerUid,
    activeBanca.id,
    activeBanca.ownerHasActivePlan,
    currentMembership,
    principalBancaAliases,
  ]);

  // Is the active banca covered by an active subscription?
  // - If user is Owner: requires user's own active plan or admin status.
  // - If user is Employee/Member: inherits the active plan of the banca's Owner!
  const isBancaSubscribed = useMemo(() => {
    if (isOwner) {
      return isAdmin(user) || getSubscriptionDetails(user).isActive;
    }
    // For invited member / employee:
    if (ownerDeadline && ownerDeadline <= accessNow) return false;
    // If membership is active, they inherit the owner's plan (default true unless explicitly marked false)
    if (currentMembership && currentMembership.status === "active") {
      if (ownerHasActivePlan !== undefined) return ownerHasActivePlan;
      if (currentMembership.ownerHasActivePlan !== undefined)
        return currentMembership.ownerHasActivePlan;
      return true;
    }
    return ownerHasActivePlan !== false;
  }, [isOwner, user, ownerHasActivePlan, currentMembership, ownerDeadline, accessNow]);

  // Effective Permissions calculated reactively from active membership or owner role
  const effectivePermissions = useMemo(() => {
    return getEffectivePermissions(user, activeBanca, currentMembership);
  }, [user, activeBanca, currentMembership]);

  // Operator Identification
  const operator = useMemo(() => {
    const roleLabel = isOwner
      ? "Proprietário"
      : currentMembership?.role === "manager"
        ? "Gerente"
        : "Funcionário";

    return {
      operatorUid: user?.firebaseUid || "",
      operatorName: user?.fullName || "Operador",
      operatorPhone: user?.phone || "",
      operatorRole: roleLabel,
    };
  }, [user, isOwner, currentMembership]);

  // Unified list of all selectable bancas
  const allBancas = useMemo(() => {
    const list: Array<{
      id: string;
      name: string;
      type: "principal" | "additional" | "member";
      role: string;
      logoUrl?: string;
    }> = [];

    // 1. Principal
    const foundPrincipalDoc = bancas.find((b) => b.id === principalBanca.id);
    list.push({
      id: principalBanca.id,
      name: principalBanca.name,
      type: "principal",
      role: "Proprietário",
      logoUrl: foundPrincipalDoc?.logoUrl || principalBanca.logoUrl || user?.avatarPhoto,
    });

    // 2. Additional owned bancas
    bancas.forEach((b) => {
      if (!principalBancaAliases.has(b.id)) {
        list.push({
          id: b.id,
          name: b.name,
          type: "additional",
          role: "Proprietário",
          logoUrl: b.logoUrl || user?.avatarPhoto,
        });
      }
    });

    // 3. Member bancas
    memberships.forEach((m) => {
      if (m.status === "active" && !list.some((item) => item.id === m.bancaId)) {
        list.push({
          id: m.bancaId,
          name: m.bancaName,
          type: "member",
          role: m.role === "manager" ? "Gerente" : "Funcionário",
          logoUrl: m.bancaLogoUrl || (m as any).logoUrl,
        });
      }
    });

    return list;
  }, [principalBanca, bancas, memberships, user?.avatarPhoto, principalBancaAliases]);

  // Switch Banca action: performs complete context switch, event dispatch, and cloud reconciliation
  const switchBanca = useCallback(
    (targetId: string) => {
      const prevId = activeBancaId;
      setActiveBancaId(targetId, user?.firebaseUid);
      setActiveBancaIdState(targetId);

      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("banca-changed", { detail: { bancaId: targetId } }));
        window.dispatchEvent(
          new CustomEvent("banca-switched", {
            detail: { previousBancaId: prevId, newBancaId: targetId },
          }),
        );
      }

      if (user?.firebaseUid) {
        pullDataFromCloudIncrementally(user.firebaseUid).catch(() => {});
        executeSyncCycle(true).catch(() => {});
      }
    },
    [activeBancaId, user?.firebaseUid],
  );

  // Create Banca action
  const createBanca = useCallback(
    async (name: string, details?: Partial<Banca>): Promise<Banca> => {
      if (!user) throw new Error("Utilizador não autenticado");
      const created = await createBancaService(user, name, details);
      switchBanca(created.id);
      return created;
    },
    [user, switchBanca],
  );

  // Checks strictly whether a bancaId is an alias of THIS user's personal principal banca
  const isPrincipalBancaId = useCallback(
    (id?: string) => {
      if (!id) return false;
      if (id === "banca_default" || id === "banca-default") return true;
      return principalBancaAliases.has(id);
    },
    [principalBancaAliases],
  );

  // Universal Filter by Banca — Complete Multi-Tenant Data Isolation:
  // - When on Principal Banca: ONLY data explicitly tagged with THIS user's principal banca aliases
  //   or owned legacy data (matching current UID) are shown. Data from other users or other bancas is strictly excluded.
  // - When on Secondary or Member Banca: ONLY data explicitly tagged with activeBanca.id is shown.
  //   Data from personal banca or other users' bancas is 100% isolated and never leaks.
  const filterByBanca = useCallback(
    <T extends { bancaId?: string }>(items: T[]): T[] => {
      if (!items || !Array.isArray(items)) return [];

      const currentUid = user?.firebaseUid || auth?.currentUser?.uid;
      const isOwnedByCurrentAccount = (item: T) => {
        const ownerUid =
          (item as any).operatorUid ||
          (item as any).updatedByMemberUid ||
          (item as any).userId ||
          (item as any).userUid;
        return !ownerUid || !currentUid || ownerUid === currentUid;
      };

      if (isPrincipal) {
        return items.filter((item) => {
          // 1. If explicit bancaId is present, it MUST match this user's principal banca aliases
          if (item.bancaId) {
            // Member sales and stock changes belong to this banca even when their operator is another account.
            return isPrincipalBancaId(item.bancaId);
          }
          // Only unmarked legacy data needs the operator ownership fallback.
          return isOwnedByCurrentAccount(item);
        });
      }

      // User is on a Secondary Banca OR Member Banca: Strict isolation by activeBanca.id
      return items.filter((item) => {
        if (!item.bancaId) return false; // Never show legacy unassigned items on non-principal bancas
        return item.bancaId === activeBanca.id;
      });
    },
    [isPrincipal, activeBanca.id, isPrincipalBancaId, user?.firebaseUid],
  );

  return {
    activeBancaId: activeBanca.id,
    activeBanca,
    ownedBancas,
    memberBancas: memberships.filter((membership) => membership.status === "active"),
    allBancas,
    currentMembership,
    effectivePermissions,
    isOwner,
    isPrincipal,
    isBancaSubscribed,
    ownerHasActivePlan,
    operator,
    switchBanca,
    createBanca,
    filterByBanca,
  };
}

/** Shares one banca controller across the authenticated app instead of duplicating cloud listeners. */
export function useActiveBanca(user: User | null): ActiveBancaState {
  const shared = useContext(ActiveBancaContext);
  const local = useActiveBancaController(shared ? null : user);
  return shared || local;
}
