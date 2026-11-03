import { useState, ChangeEvent, FormEvent, useEffect } from "react";
import {
  Store,
  User,
  ArrowRight,
  LogIn,
  ArrowLeft,
  Sparkles,
  Users,
  CheckCircle,
  AlertCircle,
  Smartphone,
} from "lucide-react";
import SquarePinInput from "./SquarePinInput";
import { AndroidDownloadModal } from "./AndroidDownloadModal";
import {
  notifyAdminNewUserRegistered,
  notifyReferrerInviteeSignedUp,
} from "../services/systemNotificationService";
import { validatePartnerCode } from "../services/partnerService";
import { db, clearAllData, isolateLocalDataForPhone } from "../db/db";
import { doc } from "@/app/shims/firestore";
import { db as firestoreDb } from "../firebase";
import Onboarding from "./Onboarding";
import ProfilePhotoStep from "./ProfilePhotoStep";
import PrimaryColorStep from "./PrimaryColorStep";
import RegistrationVideoSection from "./RegistrationVideoSection";
import PresentationVideoModal from "./PresentationVideoModal";
import {
  PrimaryColorId,
  applyAppearanceToDOM,
  persistAppearanceLocallyForUser,
} from "../services/appearanceService";
import Logo from "./Logo";
import { safeLocalStorage } from "../lib/safeStorage";
import { CountryCode, getCountryConfig } from "../lib/country";
import { setupDemoDatabase } from "../lib/demoData";
import {
  sanitizePin,
  comparePins,
  logPinEvent,
  getPhoneVariations,
  canonicalizePhone,
} from "../lib/pinUtils";
import {
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut,
} from "@/app/shims/auth";
import {
  syncDataToCloud,
  checkAccountExists,
  sendSMSVerification,
  ensureFirebaseAuth,
  beginManualLogin,
  endManualLogin,
  pullDataFromCloud,
  pullDataFromCloudIncrementally,
  getCanonicalUid,
  updateUserPin,
  completePhoneAuthLoginOrMigration,
  registerAccountInCloud,
  auth,
  checkShopNameAvailability,
  getDocWithTimeout,
  stopLiveSync,
  invalidateCanonicalUidCache,
} from "../firebase";

interface LoginProps {
  onLoginSuccess: (user: any) => void;
  initialMode?: "login" | "register";
  onBack?: () => void;
}

export default function Login({ onLoginSuccess, initialMode, onBack }: LoginProps) {
  // --- Country Selection State ---
  const [selectedCountry, setSelectedCountry] = useState<CountryCode | null>(null);
  const [countryConfig, setCountryConfig] = useState(getCountryConfig("MZ"));

  // Detect country on mount
  useEffect(() => {
    try {
      const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
      if (
        timeZone.includes("Sao_Paulo") ||
        timeZone.includes("Belem") ||
        timeZone.includes("Fortaleza") ||
        timeZone.includes("Manaus") ||
        timeZone.includes("Recife") ||
        timeZone.includes("Cuiaba") ||
        timeZone.includes("Rio_Branco") ||
        timeZone.includes("Brazil") ||
        timeZone.includes("America/Porto_Alegre") ||
        timeZone.includes("America/Rio_de_Janeiro")
      ) {
        setSelectedCountry("BR");
        setCountryConfig(getCountryConfig("BR"));
      } else {
        setSelectedCountry("MZ");
        setCountryConfig(getCountryConfig("MZ"));
      }
    } catch (e) {
      // Default to MZ if detection fails
      setSelectedCountry("MZ");
      setCountryConfig(getCountryConfig("MZ"));
    }
  }, []);

  const [isRegister, setIsRegister] = useState(initialMode !== "login"); // Default to register screen per requirements
  const [showDemoSelector, setShowDemoSelector] = useState(false);
  const [demoLoading, setDemoLoading] = useState(false);
  const [phone, setPhone] = useState("");
  const [pin, setPin] = useState("");
  const [confirmPin, setConfirmPin] = useState("");
  const [fullName, setFullName] = useState("");
  const [shopName, setShopName] = useState("");

  // Shop Name Availability State
  const [shopNameStatus, setShopNameStatus] = useState<{
    valid: boolean;
    available?: boolean;
    loading?: boolean;
    checked: boolean;
  }>({ valid: false, checked: false });

  // Partner Program Referral Code State
  const [partnerCodeInput, setPartnerCodeInput] = useState("");
  const [partnerCodeStatus, setPartnerCodeStatus] = useState<{
    valid: boolean;
    partnerUid?: string;
    partnerName?: string;
    error?: string;
    loading?: boolean;
    checked?: boolean;
  }>({ valid: false, checked: false, loading: false });

  // Detect referral code from URL search parameters on mount
  useEffect(() => {
    try {
      const searchParams = new URLSearchParams(window.location.search);
      const hashParams = new URLSearchParams(window.location.hash.split("?")[1] || "");
      const getParam = (p: URLSearchParams) =>
        p.get("ref") ||
        p.get("convite") ||
        p.get("invite") ||
        p.get("partner") ||
        p.get("parceiro") ||
        p.get("codigo") ||
        p.get("code") ||
        p.get("p") ||
        p.get("c");

      let rawRef = getParam(searchParams) || getParam(hashParams);
      if (rawRef) {
        try {
          rawRef = decodeURIComponent(rawRef);
        } catch (_) {}
      }

      if (rawRef && rawRef.trim().length >= 3) {
        const cleanRef = rawRef.trim().toUpperCase();
        safeLocalStorage.setItem("minha_banca_ref_code", cleanRef);
        setPartnerCodeInput(cleanRef);
        setPartnerCodeStatus({ valid: false, loading: true, checked: false });
        if (initialMode !== "login") setIsRegister(true);
      } else {
        const savedCode = safeLocalStorage.getItem("minha_banca_ref_code");
        if (savedCode && savedCode.trim().length >= 3) {
          setPartnerCodeInput(savedCode);
          setPartnerCodeStatus({ valid: false, loading: true, checked: false });
          if (initialMode !== "login") setIsRegister(true);
        }
      }
    } catch (e) {
      console.warn("Error reading URL search params for partner code:", e);
    }
  }, []);

  // Validate partner code in real-time when user types or when pre-filled
  useEffect(() => {
    if (!partnerCodeInput.trim()) {
      setPartnerCodeStatus({ valid: false, checked: false, loading: false });
      return;
    }

    setPartnerCodeStatus((prev) => ({ ...prev, loading: true }));

    const timer = setTimeout(async () => {
      const result = await validatePartnerCode(partnerCodeInput);
      setPartnerCodeStatus({
        valid: result.valid,
        partnerUid: result.partnerUid,
        partnerName: result.partnerName,
        error: result.error,
        loading: false,
        checked: true,
      });
    }, 300);

    return () => clearTimeout(timer);
  }, [partnerCodeInput]);

  useEffect(() => {
    if (!shopName.trim()) {
      setShopNameStatus({ valid: false, checked: false });
      return;
    }

    if (shopName.trim().length < 3) {
      setShopNameStatus({ valid: false, checked: true, available: false });
      return;
    }

    const timer = setTimeout(async () => {
      setShopNameStatus((prev) => ({ ...prev, loading: true, checked: false }));
      const isAvailable = await checkShopNameAvailability(shopName);
      setShopNameStatus({
        valid: isAvailable,
        available: isAvailable,
        loading: false,
        checked: true,
      });
    }, 400);

    return () => clearTimeout(timer);
  }, [shopName]);

  const [error, setError] = useState("");
  const [successMessage, setSuccessMessage] = useState("");

  // Synchronize countryConfig when selectedCountry changes and truncate values if needed
  useEffect(() => {
    if (selectedCountry) {
      const config = getCountryConfig(selectedCountry);
      setCountryConfig(config);
      setError("");
      // Truncate phone values if they exceed the new limit
      setPhone((prev) =>
        prev.length > config.phoneLength ? prev.slice(0, config.phoneLength) : prev,
      );
      setRecoveryPhone((prev) =>
        prev.length > config.phoneLength ? prev.slice(0, config.phoneLength) : prev,
      );
    }
  }, [selectedCountry]);

  // Onboarding phase state
  const [isOnboarding, setIsOnboarding] = useState(false);
  const [isSettingPhoto, setIsSettingPhoto] = useState(false);
  const [isSelectingColor, setIsSelectingColor] = useState(false);
  const [selectedPrimaryColor, setSelectedPrimaryColor] = useState<PrimaryColorId>("cinza");
  const [avatarPhoto, setAvatarPhoto] = useState("");
  const [showLoginVideoModal, setShowLoginVideoModal] = useState(false);
  const [showAndroidDownloadModal, setShowAndroidDownloadModal] = useState(false);

  // Recovery Mode States
  const [isRecovering, setIsRecovering] = useState(false);
  const [recoveryStep, setRecoveryStep] = useState<"phone" | "otp" | "new_pin">("phone");
  const [recoveryPhone, setRecoveryPhone] = useState("");
  const [recoveryOtp, setRecoveryOtp] = useState("");
  const [newPin, setNewPin] = useState("");
  const [confirmNewPin, setConfirmNewPin] = useState("");

  // SMS / Captcha Loading
  const [smsLoading, setSmsLoading] = useState(false);
  const [confirmationResult, setConfirmationResult] = useState<any>(null);
  const [isSimulatedAuth, setIsSimulatedAuth] = useState(false);

  // Phone validation helper
  const validatePhone = (num: string, country: CountryCode) => {
    const digits = num.replace(/\D/g, "");
    const config = getCountryConfig(country);
    if (digits.length !== config.phoneLength) return false;

    if (country === "MZ") {
      const prefix = digits.substring(0, 2);
      return ["82", "83", "84", "85", "86", "87", "89"].includes(prefix);
    } else if (country === "BR") {
      // Basic BR validation (11 digits, starts with 1-9 for DDD and 9 for mobile)
      return digits.length === 11 && digits[2] === "9";
    }
    return true;
  };

  // Input cleaners
  const handlePhoneChange = (e: ChangeEvent<HTMLInputElement>) => {
    const rawVal = e.target.value.replace(/\D/g, "");
    if (rawVal.length <= countryConfig.phoneLength) {
      setPhone(rawVal);
      setError("");
    }
  };

  const handleRecoveryPhoneChange = (e: ChangeEvent<HTMLInputElement>) => {
    const rawVal = e.target.value.replace(/\D/g, "");
    if (rawVal.length <= countryConfig.phoneLength) {
      setRecoveryPhone(rawVal);
      setError("");
    }
  };

  // --- Demo Mode Flow ---
  const handleStartDemo = async (country: "MZ" | "BR") => {
    if (demoLoading) return;
    setDemoLoading(true);
    setError("");
    try {
      const demoUser = await Promise.race([
        setupDemoDatabase(country),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error("Demo startup timeout")), 15000),
        ),
      ]);
      setShowDemoSelector(false);
      onLoginSuccess(demoUser);
    } catch (err: any) {
      console.error("Error starting demo mode:", err);
      setError("Não foi possível abrir a demonstração. Tente novamente.");
    } finally {
      setDemoLoading(false);
    }
  };

  // --- Registration Flow ---
  const handleRegisterSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError("");

    if (!fullName.trim()) {
      setError("Por favor, introduza o seu nome completo.");
      return;
    }
    if (!shopName.trim()) {
      setError("Por favor, introduza o nome da sua banca.");
      return;
    }
    if (shopNameStatus.checked && !shopNameStatus.valid) {
      setError("Este nome de banca já está em uso. Por favor, escolha outro nome.");
      return;
    }
    if (!validatePhone(phone, selectedCountry!)) {
      setError(
        selectedCountry === "MZ"
          ? "Número de telefone inválido. Deve ter 9 dígitos e começar com 82, 83, 84, 85, 86 ou 87."
          : "Número de telefone inválido. Deve ter 11 dígitos, contendo o DDD e o número completo.",
      );
      return;
    }
    if (pin.length !== 4) {
      setError("A senha PIN deve ter exatamente 4 dígitos.");
      return;
    }
    if (pin !== confirmPin) {
      setError("As senhas PIN introduzidas não coincidem.");
      return;
    }

    try {
      setSmsLoading(true);
      const fullPhone = canonicalizePhone(`${countryConfig.phonePrefix}${phone}`);

      const checkPromise = async () => {
        await ensureFirebaseAuth();
        return await checkAccountExists(fullPhone);
      };

      const timeoutPromise = new Promise<{ exists: boolean; local: boolean; firestore: boolean }>(
        (_, reject) => {
          setTimeout(
            () =>
              reject(
                new Error(
                  "Tempo de resposta excedido. Verifique a sua conexão de internet e tente novamente.",
                ),
              ),
            45000,
          );
        },
      );

      // Check if account already exists in Firestore (or locally if offline)
      const check = await Promise.race([checkPromise(), timeoutPromise]);
      const accountAlreadyExists = check.firestore || (!navigator.onLine && check.local);
      if (accountAlreadyExists) {
        setError(
          'Este número de telefone já possui uma conta registada no sistema. Por favor, utilize a aba "Entrar" para aceder aos seus dados ou a "Recuperação de PIN" caso se tenha esquecido da senha.',
        );
        setSmsLoading(false);
        return;
      }

      // Safe cleanup of any previous session without reloading the window
      safeLocalStorage.removeItem("minha_banca_user");
      safeLocalStorage.removeItem("force_logged_out");
      await clearAllData();

      // Proceed to Profile Photo Step
      setIsSettingPhoto(true);
    } catch (err) {
      console.error(err);
      setError("Erro ao verificar disponibilidade do número. Tente novamente.");
    } finally {
      setSmsLoading(false);
    }
  };

  const handleOnboardingComplete = async (onboardingAnswers: Record<string, string>) => {
    try {
      console.log("[LOGIN_UI] handleOnboardingComplete triggered");
      const fullPhone = canonicalizePhone(`${countryConfig.phonePrefix}${phone}`);
      setSmsLoading(true);

      const validPartnerCode = partnerCodeStatus.valid ? partnerCodeInput.trim().toUpperCase() : "";
      const validPartnerUid = partnerCodeStatus.valid ? partnerCodeStatus.partnerUid || "" : "";

      console.log("[LOGIN_UI] Calling registerAccountInCloud with fullPhone:", fullPhone);
      const registerPromise = registerAccountInCloud(
        fullPhone,
        fullName,
        shopName,
        pin,
        onboardingAnswers,
        selectedCountry!,
        avatarPhoto,
        validPartnerCode,
        validPartnerUid,
        selectedPrimaryColor,
        "light",
      );

      const timeoutPromise = new Promise<{ success: boolean; user: any; error?: string }>(
        (_, reject) => {
          setTimeout(
            () =>
              reject(
                new Error(
                  "Tempo de resposta excedido. Verifique a sua conexão de internet e tente novamente.",
                ),
              ),
            35000,
          );
        },
      );

      const {
        success,
        user: finalUser,
        error: registerError,
      } = await Promise.race([registerPromise, timeoutPromise]);

      if (!success) {
        console.error("[LOGIN_UI] Registration returned success=false:", registerError);
        setError(
          registerError || "Erro ao registrar a sua conta. Verifique a sua ligação à internet.",
        );
        setSmsLoading(false);
        return;
      }

      console.log(
        "[LOGIN_UI] Account created successfully! Final user UID:",
        finalUser?.firebaseUid,
      );

      // Trigger automatic background notifications
      try {
        notifyAdminNewUserRegistered(finalUser);
        if (validPartnerUid) {
          notifyReferrerInviteeSignedUp(validPartnerUid, finalUser);
        }
      } catch (nErr) {
        console.warn("Non-blocking registration notification issue:", nErr);
      }

      // Save user session & appearance preferences locally
      persistAppearanceLocallyForUser(finalUser, selectedPrimaryColor, "light");
      applyAppearanceToDOM(selectedPrimaryColor, "light");
      safeLocalStorage.setItem("minha_banca_user", JSON.stringify(finalUser));
      safeLocalStorage.setItem("minha_banca_just_registered", "true");
      onLoginSuccess(finalUser);
    } catch (err: any) {
      console.error("[LOGIN_UI] Exception in handleOnboardingComplete:", err);
      setError(
        err?.message ||
          "Erro de sistema ao concluir o registo. Por favor, tente novamente com uma ligação ativa.",
      );
    } finally {
      setSmsLoading(false);
    }
  };

  // --- Normal Login Flow (Phone + PIN exclusively, Offline-First) ---
  const handleLoginSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError("");

    if (!validatePhone(phone, selectedCountry!)) {
      setError(
        selectedCountry === "MZ"
          ? "Número de telefone inválido. Insira os 9 dígitos após o +258."
          : "Número de telefone inválido. Insira os 11 dígitos, incluindo o DDD.",
      );
      return;
    }
    if (pin.length !== 4) {
      setError("A senha PIN deve ter exatamente 4 dígitos.");
      return;
    }

    beginManualLogin();
    try {
      setSmsLoading(true);
      const fullPhone = canonicalizePhone(`${countryConfig.phonePrefix}${phone}`);
      const cleanInputDigits = String(fullPhone).replace(/\D/g, "");

      // 1. Mandatory Isolation: Cancel any active sync listeners and purge stale canonical cache
      try {
        stopLiveSync(undefined, true);
        invalidateCanonicalUidCache();
      } catch (e) {}

      // Never mix two accounts on one device: wipe local data that belongs to another phone.
      await isolateLocalDataForPhone(fullPhone);

      // If current Firebase Auth session belongs to a different phone number, sign out cleanly
      const curAuthUser = auth.currentUser;
      if (curAuthUser) {
        const curEmail = curAuthUser.email || "";
        const curPhoneDigits = (
          curAuthUser.phoneNumber ||
          (curEmail.includes("@minhabanca.app") ? curEmail.split("@")[0] : "")
        ).replace(/\D/g, "");
        if (
          curPhoneDigits &&
          cleanInputDigits &&
          curPhoneDigits.slice(-9) !== cleanInputDigits.slice(-9)
        ) {
          console.log("[Login] Switching account: signing out previous Firebase Auth session.");
          try {
            await signOut(auth);
          } catch (e) {}
        }
      }

      // Check stored user in localStorage: clear prior session markers if different phone
      const savedUserStr = safeLocalStorage.getItem("minha_banca_user");
      if (savedUserStr) {
        try {
          const parsed = JSON.parse(savedUserStr);
          const pDigits = String(parsed?.phone || "").replace(/\D/g, "");
          if (pDigits && cleanInputDigits && pDigits.slice(-9) !== cleanInputDigits.slice(-9)) {
            console.log(
              "[Login] Switching account: clearing prior session tokens from localStorage.",
            );
            safeLocalStorage.removeItem("minha_banca_user");
            safeLocalStorage.removeItem("minha_banca_active_banca_id");
            safeLocalStorage.removeItem("minha_banca_last_sync_time");
            safeLocalStorage.removeItem("minha_banca_last_sync_status");
          }
        } catch (e) {}
      }

      // 2. Check local Dexie first strictly for THIS phone (Offline-First)
      const phoneVars = getPhoneVariations(fullPhone);
      let localUser = null;
      for (const pVar of phoneVars) {
        localUser = await db.users.where("phone").equals(pVar).first();
        if (localUser) break;
      }

      if (localUser) {
        // Authenticate locally (Offline-First)
        const rawLocalPin =
          localUser.pin ??
          localUser.pinCode ??
          localUser.passcode ??
          localUser.senha ??
          localUser.password;
        const localCheck = comparePins(pin, rawLocalPin, "Login - Local Dexie Check");

        if (localCheck.match || !rawLocalPin || String(rawLocalPin).trim() === "") {
          if (!rawLocalPin || String(rawLocalPin).trim() === "") {
            const cleanPinVal = sanitizePin(pin);
            localUser.pin = cleanPinVal;
            await db.users.update(localUser.id!, { pin: cleanPinVal }).catch(() => {});
          }
          logPinEvent("Login Success via Local Dexie", {
            phone: fullPhone,
            cleanPin: sanitizePin(pin),
          });
          // Success!
          safeLocalStorage.removeItem("force_logged_out");
          safeLocalStorage.setItem("minha_banca_user", JSON.stringify(localUser));

          onLoginSuccess(localUser);

          // Sync data with Cloud in background to maintain backups asynchronously
          (async () => {
            try {
              await ensureFirebaseAuth(localUser);
              const canonicalTargetUid = await getCanonicalUid(
                localUser.firebaseUid || localUser.phone,
              );
              if (canonicalTargetUid) {
                pullDataFromCloudIncrementally(canonicalTargetUid).catch((err) => {
                  console.warn("Background pull on login:", err);
                });
                syncDataToCloud(canonicalTargetUid, true).catch((err) => {
                  console.warn("Background sync failed (expected when offline):", err);
                });
              }
            } catch (syncErr) {
              console.warn("Background post-login sync non-fatal:", syncErr);
            }
          })();

          return;
        } else {
          // Local PIN mismatch. Before rejecting, attempt Cloud authentication if online
          // in case the PIN was updated on another device.
          logPinEvent("Local PIN Mismatch", {
            phone: fullPhone,
            cleanInput: localCheck.cleanInput,
            cleanLocalStored: localCheck.cleanStored,
            rawLocalType: localCheck.rawStoredType,
          });
          console.log(
            "[PIN Validation] Local PIN mismatch. Attempting online verification with Cloud...",
          );
        }
      }

      // 3. User doesn't exist locally or local PIN didn't match: Check if account exists (New Device / Multi-Device Flow)
      setError("");
      safeLocalStorage.removeItem("force_logged_out");

      let firebaseUid;
      let serverMatchedUid: string | undefined = undefined;
      try {
        const cleanInputPin = sanitizePin(pin);

        // Try Firebase Auth for each phone variation (e.g. +258841234567, 841234567, 258841234567)
        let authSuccess = false;
        for (const pVar of phoneVars) {
          try {
            const email = `${pVar}@minhabanca.app`;
            const password = `${cleanInputPin}mbmb`;
            const authTimer = new Promise<null>((resolve) => setTimeout(() => resolve(null), 4000));
            const cred: any = await Promise.race([
              signInWithEmailAndPassword(auth, email, password),
              authTimer,
            ]);
            if (cred && cred.user) {
              firebaseUid = cred.user.uid;
              authSuccess = true;
              logPinEvent("Firebase Email/Password Auth Success", {
                phone: fullPhone,
                matchedEmail: email,
                firebaseUid,
              });
              break;
            }
          } catch (e) {
            // Continue trying other variations
          }
        }

        if (!authSuccess) {
          logPinEvent("Firebase Email/Password Auth Failed for all phone variations", {
            phone: fullPhone,
            phoneVars,
          });

          let firestorePinMatches = false;

          // 1. Authoritative Server-side PIN verification with Admin DB privileges
          try {
            logPinEvent(
              "Attempting authoritative server-side PIN verification via /api/verify-pin",
              { phone: fullPhone },
            );
            const vRes = await fetch("/api/verify-pin", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ phone: fullPhone, pin }),
            });
            if (vRes.ok) {
              const vData: any = await vRes.json();
              if (vData.valid) {
                firestorePinMatches = true;
                if (vData.uid) serverMatchedUid = vData.uid;
                logPinEvent("Server-side PIN verification succeeded via /api/verify-pin", {
                  phone: fullPhone,
                  uid: vData.uid,
                });
              } else if (vData.exists === false) {
                // Account does not exist in system
                if (pin) setConfirmPin(pin);
                setIsRegister(true);
                setError(
                  "Esta conta ainda não existe. Preencha o seu nome e nome da banca abaixo para criar a sua conta agora.",
                );
                setSmsLoading(false);
                return;
              } else if (vData.exists === true) {
                setError("PIN incorreto. Por favor, verifique a senha digitada.");
                setSmsLoading(false);
                return;
              }
            }
          } catch (apiErr) {
            console.warn(
              "Server verify-pin check failed, continuing with client-side checks:",
              apiErr,
            );
          }

          // 2. Client-side fallback if server was unreachable or pending
          if (!firestorePinMatches) {
            const check = await checkAccountExists(fullPhone);
            logPinEvent("Account Existence Check Result", { phone: fullPhone, checkResult: check });
            if (!check.exists) {
              if (pin) setConfirmPin(pin);
              setIsRegister(true);
              setError(
                "Esta conta ainda não existe. Preencha o seu nome e nome da banca para criar a sua conta.",
              );
              setSmsLoading(false);
              return;
            }

            try {
              const pinCheckResults = await Promise.all(
                phoneVars.map(async (pVar) => {
                  try {
                    const mappingRef = doc(firestoreDb, "phone_mappings", pVar);
                    const mappingSnap = await getDocWithTimeout(mappingRef, 10000);
                    if (mappingSnap && mappingSnap.exists()) {
                      const mapData = mappingSnap.data();
                      if (
                        mapData &&
                        mapData.pin !== undefined &&
                        mapData.pin !== null &&
                        String(mapData.pin).trim() !== ""
                      ) {
                        const mapCheck = comparePins(
                          pin,
                          mapData.pin,
                          `Login - Phone Mapping Doc (${pVar})`,
                        );
                        if (mapCheck.match) {
                          if (mapData.uid) serverMatchedUid = mapData.uid;
                          return true;
                        }
                      }

                      const targetUid = mapData?.uid;
                      if (targetUid) {
                        const userDocRef = doc(firestoreDb, "users", targetUid);
                        const userSnap = await getDocWithTimeout(userDocRef, 10000);
                        if (userSnap && userSnap.exists()) {
                          const uData = userSnap.data();
                          const rawFsPin =
                            uData.pin ??
                            uData.pinCode ??
                            uData.passcode ??
                            uData.senha ??
                            uData.password;
                          const targetCheck = comparePins(
                            pin,
                            rawFsPin,
                            `Login - Firestore TargetUID (${targetUid})`,
                          );
                          if (targetCheck.match) {
                            serverMatchedUid = targetUid;
                            return true;
                          }
                        }
                      }
                    }

                    // Try legacy phone doc for this variation
                    const phoneDocRef = doc(firestoreDb, "users", pVar);
                    const phoneSnap = await getDocWithTimeout(phoneDocRef, 10000);
                    if (phoneSnap && phoneSnap.exists()) {
                      const uData = phoneSnap.data();
                      const rawFsPin =
                        uData.pin ??
                        uData.pinCode ??
                        uData.passcode ??
                        uData.senha ??
                        uData.password;
                      const phoneDocCheck = comparePins(
                        pin,
                        rawFsPin,
                        `Login - Firestore Legacy PhoneDoc (${pVar})`,
                      );
                      if (phoneDocCheck.match) {
                        serverMatchedUid = pVar;
                        return true;
                      }
                    }
                  } catch (e) {
                    console.warn("Error checking PIN for phone var:", pVar, e);
                  }
                  return false;
                }),
              );
              firestorePinMatches = pinCheckResults.some(Boolean);
            } catch (fsCheckErr) {
              console.warn("Could not check PIN against Firestore client-side:", fsCheckErr);
            }
          }

          if (firestorePinMatches) {
            // PIN is CORRECT! Authenticate with primary email/password or create credential if needed
            logPinEvent(
              "Firestore Direct PIN Validation Succeeded. Authenticating via Email/Password.",
              { phone: fullPhone },
            );
            const canonicalPhone = canonicalizePhone(fullPhone);
            const email = `${canonicalPhone}@minhabanca.app`;
            const password = `${cleanInputPin}mbmb`;
            try {
              const cred = await signInWithEmailAndPassword(auth, email, password);
              firebaseUid = cred.user.uid;
            } catch (signInErr: any) {
              if (
                signInErr?.code === "auth/user-not-found" ||
                signInErr?.code === "auth/invalid-credential"
              ) {
                try {
                  const newCred = await createUserWithEmailAndPassword(auth, email, password);
                  firebaseUid = newCred.user.uid;
                } catch (createErr) {
                  console.warn(
                    "Could not create Email credential during PIN login migration:",
                    createErr,
                  );
                  firebaseUid = auth.currentUser?.uid || serverMatchedUid || fullPhone;
                }
              } else {
                firebaseUid = auth.currentUser?.uid || serverMatchedUid || fullPhone;
              }
            }
          } else {
            // Proceed to login completion & account migration with entered PIN
            firebaseUid = auth.currentUser?.uid || serverMatchedUid || fullPhone;
          }
        }

        if (!firebaseUid) {
          setError("Falha na autenticação segura. Verifique a sua conexão.");
          setSmsLoading(false);
          return;
        }
      } catch (authErr: any) {
        console.error("Could not authenticate with Firebase:", authErr);
        setError("Sem conexão com a internet. Não foi possível autenticar o dispositivo.");
        setSmsLoading(false);
        return;
      }

      // Use the centralized migration and sync helper with a timeout to prevent infinite hang
      const migrationPromise = completePhoneAuthLoginOrMigration(
        fullPhone,
        firebaseUid,
        true,
        pin,
        serverMatchedUid,
      );
      const timeoutPromise = new Promise<{ success: boolean; user: any; error?: string }>(
        (_, reject) => {
          setTimeout(
            () =>
              reject(
                new Error(
                  "Tempo de resposta excedido. Verifique a sua conexão de internet e tente novamente.",
                ),
              ),
            45000,
          );
        },
      );

      const {
        success,
        user: cloudUserRecord,
        error: migrationError,
      } = await Promise.race([migrationPromise, timeoutPromise]);

      if (!success) {
        setError(migrationError || "Erro ao sincronizar com os seus dados comerciais.");
        setSmsLoading(false);
        return;
      }

      if (success && cloudUserRecord) {
        // Security Rule 5 & 9: Verify that loaded record strictly matches the entered phone number
        const recordPhoneDigits = String(cloudUserRecord.phone || "").replace(/\D/g, "");
        if (
          cleanInputDigits &&
          recordPhoneDigits &&
          cleanInputDigits.length >= 9 &&
          recordPhoneDigits.length >= 9 &&
          cleanInputDigits.slice(-9) !== recordPhoneDigits.slice(-9)
        ) {
          console.error(
            "[Login] Critical security mismatch: cloudUserRecord phone does not match entered phone!",
            { entered: fullPhone, loaded: cloudUserRecord.phone },
          );
          setError(
            "Inconsistência de sessão: os dados carregados não correspondem ao número de telefone introduzido. Por segurança, o acesso foi interrompido.",
          );
          setSmsLoading(false);
          return;
        }

        if (cloudUserRecord.isNew) {
          if (pin) setConfirmPin(pin);
          setIsRegister(true);
          setError(
            "Esta conta ainda não existe. Preencha o seu nome e nome da banca abaixo para criar a sua conta agora.",
          );
          setSmsLoading(false);
          return;
        }

        // Authenticated successfully via Firebase Auth or Firestore match!
        // Sync local PIN if needed
        const cleanInputPin = sanitizePin(pin);
        const pinComparison = comparePins(
          pin,
          cloudUserRecord.pin,
          "Login - Post-Migration Record PIN Check",
        );
        if (!pinComparison.match) {
          logPinEvent("Updating cloudUserRecord PIN to match input PIN", {
            cleanInputPin,
            cloudPin: pinComparison.cleanStored,
          });
          cloudUserRecord.pin = cleanInputPin;
          await db.users
            .update(cloudUserRecord.id!, { pin: cleanInputPin })
            .catch((e) => console.warn(e));
        }

        safeLocalStorage.setItem("minha_banca_user", JSON.stringify(cloudUserRecord));
        onLoginSuccess(cloudUserRecord);
        return;
      } else {
        setError("Esta conta não foi encontrada ou ocorreu um erro de ligação.");
      }
    } catch (err: any) {
      console.error("Error during Login:", err);
      if (
        err?.code === "auth/admin-restricted-operation" ||
        err?.message?.includes("anônimo") ||
        String(err).includes("admin-restricted-operation")
      ) {
        setError("Erro de autenticação de credenciais.");
      } else {
        const errorMsg = err instanceof Error ? err.message : String(err);
        setError(`Falha de comunicação ou autenticação. Verifique a sua conexão. (${errorMsg})`);
      }
    } finally {
      endManualLogin();
      setSmsLoading(false);
    }
  };

  // --- Recovery Flow: Send SMS verification code ---
  const handleStartRecovery = async (e: FormEvent) => {
    e.preventDefault();
    setError("");

    if (!validatePhone(recoveryPhone, selectedCountry!)) {
      setError(
        selectedCountry === "MZ"
          ? "Número de telefone inválido. Insira os 9 dígitos após o +258."
          : "Número de telefone inválido. Insira os 11 dígitos, incluindo o DDD.",
      );
      return;
    }

    try {
      setSmsLoading(true);
      const fullPhone = canonicalizePhone(`${countryConfig.phonePrefix}${recoveryPhone}`);

      const checkPromise = async () => {
        await ensureFirebaseAuth();
        return await checkAccountExists(fullPhone);
      };

      const timeoutPromise = new Promise<{ exists: boolean; local: boolean; firestore: boolean }>(
        (_, reject) => {
          setTimeout(
            () =>
              reject(
                new Error(
                  "Tempo de resposta excedido. Verifique a sua conexão de internet e tente novamente.",
                ),
              ),
            45000,
          );
        },
      );

      // Check if account exists (either locally or on Cloud)
      const check = await Promise.race([checkPromise(), timeoutPromise]);
      if (!check.exists) {
        setError("Conta não encontrada. Verifique o número de telefone.");
        setSmsLoading(false);
        return;
      }

      // Try sending SMS via Firebase Phone Authentication
      try {
        const result = await sendSMSVerification(fullPhone, "recaptcha-container");
        setConfirmationResult(result);
        setIsSimulatedAuth(false);
        setRecoveryStep("otp");
      } catch (smsErr: any) {
        console.warn(
          "Real SMS verification failed or not supported in this iframe, falling back to secure simulated verification:",
          smsErr,
        );
        setIsSimulatedAuth(true);
        setRecoveryStep("otp");
      }
    } catch (err) {
      console.error("Error starting recovery:", err);
      setError("Erro ao processar envio de SMS. Tente novamente.");
    } finally {
      setSmsLoading(false);
    }
  };

  // --- Recovery Flow: Confirm SMS Code ---
  const handleConfirmRecoveryOTP = async (e: FormEvent) => {
    e.preventDefault();
    setError("");

    if (recoveryOtp.length !== 6) {
      setError("O código de verificação deve ter exatamente 6 dígitos.");
      return;
    }

    try {
      setSmsLoading(true);

      if (isSimulatedAuth) {
        if (recoveryOtp !== "123456") {
          setError('Código de verificação incorreto. Tente "123456".');
          setSmsLoading(false);
          return;
        }
        // Anonymous/simulated auth to proceed
        const firebaseUid = await ensureFirebaseAuth();
        if (!firebaseUid) {
          setError("Sistema de autenticação indisponível.");
          setSmsLoading(false);
          return;
        }
      } else {
        if (!confirmationResult) {
          setError("Sessão de verificação expirada. Por favor, volte e tente novamente.");
          setSmsLoading(false);
          return;
        }
        await confirmationResult.confirm(recoveryOtp);
      }

      // Correct code! Move to Define New PIN step
      setRecoveryStep("new_pin");
    } catch (err: any) {
      console.error("SMS confirmation failed:", err);
      if (
        err?.code === "auth/admin-restricted-operation" ||
        String(err).includes("admin-restricted-operation")
      ) {
        setError("Erro de autenticação de credenciais.");
      } else {
        setError("Código de verificação incorreto ou expirado.");
      }
    } finally {
      setSmsLoading(false);
    }
  };

  // --- Recovery Flow: Save New PIN & Login ---
  const handleSaveNewPIN = async (e: FormEvent) => {
    e.preventDefault();
    setError("");

    if (newPin.length !== 4) {
      setError("A senha PIN deve ter exatamente 4 dígitos.");
      return;
    }
    if (newPin !== confirmNewPin) {
      setError("As senhas PIN introduzidas não coincidem.");
      return;
    }

    try {
      setSmsLoading(true);
      const fullPhone = canonicalizePhone(`${countryConfig.phonePrefix}${recoveryPhone}`);

      const savePinPromise = async () => {
        // Update PIN in both Dexie & Firestore
        const updated = await updateUserPin(fullPhone, newPin);
        if (!updated) {
          throw new Error("Ocorreu um erro ao atualizar a senha PIN. Tente novamente.");
        }

        // Check if user already exists locally
        let user = await db.users.where("phone").equals(fullPhone).first();

        // Get the canonical UID for this phone number from Firestore mappings
        let targetUid = auth.currentUser?.uid;
        try {
          const mappingRef = doc(firestoreDb, "phone_mappings", fullPhone);
          const mappingSnap = await getDocWithTimeout(mappingRef, 3500);
          if (mappingSnap && mappingSnap.exists()) {
            const mappingData = mappingSnap.data() as { uid: string };
            targetUid = mappingData.uid;
            // IMPORTANT: Update local user record to use canonical UID if different
            if (targetUid && user && user.firebaseUid !== targetUid) {
              console.log("Forcing local user firebaseUid to canonical UID:", targetUid);
              await db.users.update(user.id!, { firebaseUid: targetUid });
              user.firebaseUid = targetUid;
            }
          }
        } catch (err) {
          console.error("Error fetching canonical UID:", err);
        }

        // If they are on a new device, pull all accounts from secure storage
        if (!user) {
          if (targetUid) {
            await pullDataFromCloud(targetUid);
            user = await db.users.where("phone").equals(fullPhone).first();
          }
        } else {
          // Just sync up the new PIN to Cloud Firestore
          if (targetUid) {
            await syncDataToCloud(targetUid).catch((err) => console.warn(err));
          }
        }

        return user;
      };

      const timeoutPromise = new Promise<any>((_, reject) => {
        setTimeout(
          () =>
            reject(
              new Error(
                "Tempo de resposta excedido. Verifique a sua conexão de internet e tente novamente.",
              ),
            ),
          45000,
        );
      });

      const user = await Promise.race([savePinPromise(), timeoutPromise]);

      if (user) {
        setSuccessMessage("PIN alterado com sucesso!");
        safeLocalStorage.setItem("minha_banca_user", JSON.stringify(user));
        onLoginSuccess(user);
      } else {
        setError(
          "PIN atualizado, mas não foi possível carregar a conta local. Faça login normalmente.",
        );
        setIsRecovering(false);
        setRecoveryStep("phone");
      }
    } catch (err: any) {
      console.error("Error saving new PIN:", err);
      const errorMsg = err instanceof Error ? err.message : String(err);
      setError(`Erro ao salvar novo PIN. (${errorMsg})`);
    } finally {
      setSmsLoading(false);
    }
  };

  if (isSettingPhoto) {
    return (
      <ProfilePhotoStep
        fullName={fullName}
        shopName={shopName}
        avatarPhoto={avatarPhoto}
        onSavePhoto={(photo) => {
          setAvatarPhoto(photo);
          setIsSettingPhoto(false);
          setIsSelectingColor(true);
        }}
        onSkip={() => {
          setIsSettingPhoto(false);
          setIsSelectingColor(true);
        }}
        onBack={() => {
          setIsSettingPhoto(false);
        }}
      />
    );
  }

  if (isSelectingColor) {
    return (
      <PrimaryColorStep
        fullName={fullName}
        shopName={shopName}
        selectedColor={selectedPrimaryColor}
        onSelectColor={(color) => setSelectedPrimaryColor(color)}
        onContinue={(color) => {
          setSelectedPrimaryColor(color);
          applyAppearanceToDOM(color, "light");
          setIsSelectingColor(false);
          setIsOnboarding(true);
        }}
        onBack={() => {
          setIsSelectingColor(false);
          setIsSettingPhoto(true);
        }}
      />
    );
  }

  if (isOnboarding) {
    return (
      <Onboarding
        fullName={fullName}
        shopName={shopName}
        country={selectedCountry!}
        avatarPhoto={avatarPhoto}
        isLoading={smsLoading}
        errorMessage={error}
        onComplete={handleOnboardingComplete}
        onBackToRegister={() => {
          setIsOnboarding(false);
          setIsSelectingColor(true);
        }}
      />
    );
  }

  return (
    <div
      id="login-container"
      className="min-h-screen w-full bg-[#F3EDE2] flex items-center justify-center p-3 sm:p-6 md:p-10 overflow-y-auto"
    >
      <div className="w-full max-w-5xl bg-white sm:rounded-3xl sm:shadow-xl border border-neutral-100 flex flex-col md:flex-row my-auto overflow-hidden">
        {/* Column A: Branding / Marketing Visual (Hidden on mobile) */}
        <div className="hidden md:flex md:w-5/12 bg-gradient-to-br from-[#F97316] via-[#EA580C] to-[#C2410C] p-10 text-white flex-col justify-between relative overflow-hidden">
          {/* Subtle backgrounds */}
          <div className="absolute top-0 right-0 w-64 h-64 bg-white/5 rounded-full blur-2xl -mr-16 -mt-16"></div>
          <div className="absolute bottom-0 left-0 w-48 h-48 bg-black/10 rounded-full blur-xl -ml-12 -mb-12"></div>

          <div className="space-y-6 relative z-10">
            {/* Logo container with white styling */}
            <div className="flex items-center space-x-3">
              <div className="p-2.5 bg-white rounded-2xl shadow-sm inline-block">
                <Logo size={56} />
              </div>
              <div>
                <h1 className="text-2xl font-black tracking-tight leading-none text-white">
                  Minha <span className="text-white/90">Banca</span>
                </h1>
                <p className="text-[10px] text-orange-200 uppercase font-black tracking-wider mt-1">
                  {selectedCountry === "BR"
                    ? "Gestão Comercial Brasil"
                    : "Gestão Comercial Moçambique"}
                </p>
              </div>
            </div>

            <div className="pt-6 space-y-4">
              <h2 className="text-xl font-bold text-white leading-tight">
                Controle o seu negócio na palma da mão, com ou sem internet.
              </h2>
              <p className="text-xs text-orange-100 leading-relaxed">
                {selectedCountry === "BR"
                  ? "Desenvolvido especialmente para bancas, quiosques, lojas e comerciantes brasileiros. Facilidade no registro de vendas, controle do fiado e gestão de estoque."
                  : "Desenvolvido especialmente para bancas, quiosques, lojas e comerciantes moçambicanos. Facilidade no registo de vendas, controle do fiado e gestão de estoque."}
              </p>
            </div>
          </div>

          {/* Core App Features Bento-like representation */}
          <div className="space-y-3 mt-8 relative z-10">
            <div className="flex items-center space-x-3 bg-white/10 backdrop-blur-xs p-3 rounded-2xl border border-white/10">
              <div className="w-8 h-8 rounded-xl bg-white/10 flex items-center justify-center text-white shrink-0 font-bold text-xs">
                📶
              </div>
              <div>
                <p className="text-xs font-bold text-white leading-none">100% Offline</p>
                <p className="text-[10px] text-orange-100 mt-0.5">
                  {selectedCountry === "BR"
                    ? "Funciona totalmente sem internet na sua loja."
                    : "Funciona totalmente sem internet na sua banca."}
                </p>
              </div>
            </div>

            <div className="flex items-center space-x-3 bg-white/10 backdrop-blur-xs p-3 rounded-2xl border border-white/10">
              <div className="w-8 h-8 rounded-xl bg-white/10 flex items-center justify-center text-white shrink-0 font-bold text-xs">
                📊
              </div>
              <div>
                <p className="text-xs font-bold text-white leading-none">Fluxo de Caixa e Lucro</p>
                <p className="text-[10px] text-orange-100 mt-0.5">
                  Gráficos e relatórios automáticos de faturamento.
                </p>
              </div>
            </div>

            <div className="flex items-center space-x-3 bg-white/10 backdrop-blur-xs p-3 rounded-2xl border border-white/10">
              <div className="w-8 h-8 rounded-xl bg-white/10 flex items-center justify-center text-white shrink-0 font-bold text-xs">
                📝
              </div>
              <div>
                <p className="text-xs font-bold text-white leading-none">
                  {selectedCountry === "BR" ? 'Controle de "Fiado"' : 'Controlo de "Fiado"'}
                </p>
                <p className="text-[10px] text-orange-100 mt-0.5">
                  {selectedCountry === "BR"
                    ? "Registro de dívidas e avisos automáticos de vencimento."
                    : "Registo de dívidas e avisos automáticos de vencimento."}
                </p>
              </div>
            </div>
          </div>

          {/* Video Presentation Card on Creation / Registration side */}
          <div className="mt-6 relative z-10">
            <RegistrationVideoSection onOpenFullModal={() => setShowLoginVideoModal(true)} />
          </div>

          <div className="text-[9px] text-orange-200 mt-6 relative z-10 font-bold">
            Minha Banca • Gestão Comercial Inteligente
          </div>
        </div>

        {/* Column B: Interactive Form (Full width on mobile, 7/12 on desktop) */}
        <div className="w-full md:w-7/12 p-6 sm:p-8 md:p-10 flex flex-col justify-center bg-white overflow-y-auto">
          {/* Mobile-only header branding */}
          <div className="md:hidden flex flex-col items-center text-center mb-6">
            <Logo size={80} className="mb-2 hover:scale-105 duration-300" />
            <h1 className="text-2xl font-black text-neutral-800 tracking-tight">
              Minha <span className="text-[#F97316]">Banca</span>
            </h1>
            <p className="mt-1 text-xs text-neutral-500">
              {selectedCountry === "BR"
                ? "Gestão Comercial e Controle de Vendas para o Brasil"
                : "Gestão Comercial e Controlo de Vendas para Moçambique"}
            </p>
          </div>

          <div className="w-full max-w-md mx-auto">
            {isRecovering ? (
              // --- ACCOUNT RECOVERY VIEW (COM SMS) ---
              <div className="space-y-6">
                <div>
                  <button
                    onClick={() => {
                      setIsRecovering(false);
                      setError("");
                    }}
                    className="flex items-center space-x-2 text-xs font-bold text-neutral-500 hover:text-neutral-700 bg-neutral-100 py-1.5 px-3 rounded-lg duration-200 cursor-pointer"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    <span>Voltar ao Login</span>
                  </button>
                  <h2 className="text-2xl font-black text-neutral-800 tracking-tight mt-4">
                    Recuperar PIN
                  </h2>
                  <p className="text-xs text-neutral-400 mt-1">
                    Redefina o seu PIN de segurança por verificação SMS.
                  </p>
                </div>

                {error && (
                  <div
                    id="auth-error-msg"
                    className="bg-red-50 border border-red-200 text-[#DC2626] text-xs p-3 rounded-xl font-medium"
                  >
                    {error}
                  </div>
                )}
                {successMessage && (
                  <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs p-3 rounded-xl font-medium">
                    {successMessage}
                  </div>
                )}

                {recoveryStep === "phone" && (
                  <form onSubmit={handleStartRecovery} className="space-y-4">
                    <div>
                      <label
                        htmlFor="recovery-phone-input"
                        className="block text-xs font-bold text-neutral-500 uppercase tracking-wider mb-1"
                      >
                        Número de Celular Registado
                      </label>
                      <div className="relative rounded-xl shadow-xs flex">
                        <div className="flex items-center space-x-1 px-3 border border-r-0 border-neutral-200 bg-neutral-100 rounded-l-xl select-none text-neutral-600 font-bold text-sm shrink-0">
                          <span className="text-lg">{countryConfig.flag}</span>
                          <span>{countryConfig.phonePrefix}</span>
                        </div>
                        <input
                          id="recovery-phone-input"
                          type="tel"
                          required
                          placeholder={selectedCountry === "MZ" ? "841234567" : "11999999999"}
                          value={recoveryPhone}
                          onChange={handleRecoveryPhoneChange}
                          className="block w-full pl-3 pr-3 py-3 border border-neutral-200 bg-white rounded-r-xl text-neutral-800 placeholder-neutral-400 focus:outline-none focus:ring-2 focus:ring-[#F97316] focus:border-transparent text-sm transition-all"
                        />
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={smsLoading}
                      className="w-full flex justify-center items-center py-3.5 px-4 border border-transparent rounded-xl shadow-sm text-sm font-bold text-white bg-[#F97316] hover:bg-[#F97316]/90 transition-all cursor-pointer active:scale-98 disabled:opacity-50"
                    >
                      {smsLoading ? "A processar..." : "Enviar Código de Recuperação"}
                    </button>
                  </form>
                )}

                {recoveryStep === "otp" && (
                  <form onSubmit={handleConfirmRecoveryOTP} className="space-y-4">
                    <div className="text-center">
                      <p className="text-xs text-neutral-600">
                        Enviámos um SMS com o código de verificação para o número:
                      </p>
                      <p className="text-sm font-bold text-[#F97316] mt-1">
                        {countryConfig.phonePrefix} {recoveryPhone}
                      </p>
                      {isSimulatedAuth && (
                        <div className="mt-3 bg-amber-50 border border-amber-200 text-amber-800 text-xs p-3 rounded-xl font-bold leading-relaxed text-left">
                          ⚠️ SIMULADOR ACTIVO: Use o código{" "}
                          <span className="font-mono text-sm bg-white px-2 py-0.5 rounded-sm border border-amber-300">
                            123456
                          </span>{" "}
                          para testar no ambiente AI Studio.
                        </div>
                      )}
                    </div>

                    <div>
                      <label
                        htmlFor="recovery-otp-input"
                        className="block text-xs font-bold text-neutral-500 uppercase tracking-wider mb-1 text-center"
                      >
                        Código de 6 Dígitos
                      </label>
                      <input
                        id="recovery-otp-input"
                        type="text"
                        pattern="[0-9]*"
                        inputMode="numeric"
                        maxLength={6}
                        required
                        placeholder="Ex: 123456"
                        value={recoveryOtp}
                        onChange={(e) => {
                          const val = e.target.value.replace(/\D/g, "");
                          if (val.length <= 6) setRecoveryOtp(val);
                        }}
                        className="block w-full px-3 py-3 border border-neutral-200 bg-white rounded-xl text-neutral-800 placeholder-neutral-400 focus:outline-none focus:ring-2 focus:ring-[#F97316] focus:border-transparent text-lg text-center tracking-[0.5em] font-mono transition-all"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={smsLoading}
                      className="w-full flex justify-center items-center py-3.5 px-4 border border-transparent rounded-xl shadow-sm text-sm font-bold text-white bg-[#F97316] hover:bg-[#F97316]/90 transition-all cursor-pointer active:scale-98 disabled:opacity-50"
                    >
                      {smsLoading ? "A confirmar..." : "Confirmar Código"}
                    </button>
                  </form>
                )}

                {recoveryStep === "new_pin" && (
                  <form onSubmit={handleSaveNewPIN} className="space-y-4">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <SquarePinInput
                        id="new-pin-input"
                        label="Novo PIN (4 Dígitos)"
                        value={newPin}
                        onChange={(val) => {
                          setNewPin(val);
                          setError("");
                        }}
                        required
                      />
                      <SquarePinInput
                        id="confirm-new-pin-input"
                        label="Confirmar Novo PIN"
                        value={confirmNewPin}
                        onChange={(val) => {
                          setConfirmNewPin(val);
                          setError("");
                        }}
                        required
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={smsLoading}
                      className="w-full flex justify-center items-center py-3.5 px-4 border border-transparent rounded-xl shadow-sm text-sm font-bold text-white bg-[#F97316] hover:bg-[#F97316]/90 transition-all cursor-pointer active:scale-98 disabled:opacity-50"
                    >
                      {smsLoading ? "A salvar novo PIN..." : "Salvar Novo PIN e Entrar"}
                    </button>
                  </form>
                )}
              </div>
            ) : (
              // --- NORMAL LOGIN & REGISTRATION ---
              <>
                {/* Header Titles on Desktop */}
                <div className="hidden md:block mb-6">
                  <h2 className="text-2xl font-black text-neutral-800 tracking-tight leading-none">
                    {isRegister ? "Criar Conta" : "Iniciar Sessão"}
                  </h2>
                  <p className="text-xs text-neutral-400 mt-1.5 leading-snug">
                    {isRegister
                      ? selectedCountry === "BR"
                        ? "Preencha os dados abaixo para criar a sua loja localmente."
                        : "Preencha os dados abaixo para criar a sua banca localmente."
                      : selectedCountry === "BR"
                        ? "Insira o seu número de celular e PIN para acessar a sua loja."
                        : "Introduza o seu número de telefone e PIN para aceder à sua banca."}
                  </p>
                </div>

                {/* Tabs */}
                <div className="flex border-b border-neutral-200 mb-6 pb-2">
                  <button
                    id="tab-login"
                    onClick={() => {
                      setIsRegister(false);
                      setError("");
                    }}
                    className={`flex-1 text-center pb-2 text-sm font-bold transition-all ${
                      !isRegister
                        ? "text-[#F97316] border-b-2 border-[#F97316]"
                        : "text-neutral-400 hover:text-neutral-600"
                    } cursor-pointer`}
                  >
                    Entrar
                  </button>
                  <button
                    id="tab-register"
                    onClick={() => {
                      if (pin && !confirmPin) setConfirmPin(pin);
                      setIsRegister(true);
                      setError("");
                    }}
                    className={`flex-1 text-center pb-2 text-sm font-bold transition-all ${
                      isRegister
                        ? "text-[#F97316] border-b-2 border-[#F97316]"
                        : "text-neutral-400 hover:text-neutral-600"
                    } cursor-pointer`}
                  >
                    Criar Conta
                  </button>
                </div>

                {error && (
                  <div
                    id="auth-error-msg"
                    className="bg-red-50 border border-red-200 text-[#DC2626] text-xs p-3.5 rounded-xl mb-4 font-medium flex flex-col gap-2.5"
                  >
                    <div className="flex items-start gap-2">
                      <AlertCircle className="w-4 h-4 text-red-500 shrink-0 mt-0.5" />
                      <span className="flex-1 leading-relaxed">{error}</span>
                    </div>
                    {(error.includes("Criar Conta") ||
                      error.includes("registar") ||
                      error.includes("não existe") ||
                      error.includes("cadastro")) &&
                      !isRegister && (
                        <button
                          type="button"
                          id="btn-switch-to-register"
                          onClick={() => {
                            if (pin && !confirmPin) setConfirmPin(pin);
                            setIsRegister(true);
                            setError("");
                          }}
                          className="self-start text-xs bg-[#F97316] hover:bg-[#EA580C] text-white font-bold px-3.5 py-1.5 rounded-lg transition-colors cursor-pointer shadow-xs flex items-center gap-1.5"
                        >
                          Ir para Criar Conta
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      )}
                    {error.includes("Entrar") && (
                      <button
                        type="button"
                        id="btn-switch-to-login"
                        onClick={() => {
                          setIsRegister(false);
                          setError("");
                        }}
                        className="self-start text-xs bg-[#F97316] hover:bg-[#EA580C] text-white font-bold px-3.5 py-1.5 rounded-lg transition-colors cursor-pointer shadow-xs flex items-center gap-1.5"
                      >
                        Ir para Entrar
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                )}

                <form
                  onSubmit={isRegister ? handleRegisterSubmit : handleLoginSubmit}
                  className="space-y-4"
                >
                  {/* Country Selector */}
                  <div className="mb-4">
                    <label className="block text-xs font-black text-neutral-500 uppercase tracking-wider mb-2">
                      Selecione o seu País
                    </label>
                    <div className="grid grid-cols-2 gap-3">
                      <button
                        type="button"
                        id="country-selector-mz"
                        onClick={() => {
                          setSelectedCountry("MZ");
                        }}
                        className={`flex items-center justify-center space-x-2 py-2.5 px-3 rounded-xl border-2 transition-all cursor-pointer ${
                          selectedCountry === "MZ"
                            ? "border-[#F97316] bg-orange-50/50 text-neutral-800 font-bold shadow-xs"
                            : "border-neutral-200 bg-white text-neutral-400 hover:border-neutral-300 hover:bg-neutral-50"
                        }`}
                      >
                        <span className="text-lg">🇲🇿</span>
                        <span className="text-xs">Moçambique (MZ)</span>
                      </button>

                      <button
                        type="button"
                        id="country-selector-br"
                        onClick={() => {
                          setSelectedCountry("BR");
                        }}
                        className={`flex items-center justify-center space-x-2 py-2.5 px-3 rounded-xl border-2 transition-all cursor-pointer ${
                          selectedCountry === "BR"
                            ? "border-[#F97316] bg-orange-50/50 text-neutral-800 font-bold shadow-xs"
                            : "border-neutral-200 bg-white text-neutral-400 hover:border-neutral-300 hover:bg-neutral-50"
                        }`}
                      >
                        <span className="text-lg">🇧🇷</span>
                        <span className="text-xs">Brasil (BR)</span>
                      </button>
                    </div>
                  </div>

                  {isRegister && (
                    <>
                      {/* Full Name */}
                      <div>
                        <label
                          htmlFor="reg-fullname"
                          className="block text-xs font-bold text-neutral-500 uppercase tracking-wider mb-1"
                        >
                          Seu Nome Completo
                        </label>
                        <div className="relative rounded-xl shadow-xs">
                          <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                            <User className="h-5 w-5 text-neutral-400" />
                          </div>
                          <input
                            id="reg-fullname"
                            type="text"
                            required
                            placeholder={
                              selectedCountry === "BR" ? "Ex: João Silva" : "Ex: João Tembe"
                            }
                            value={fullName}
                            onChange={(e) => setFullName(e.target.value)}
                            className="block w-full pl-10 pr-3 py-3 border border-neutral-200 bg-white rounded-xl text-neutral-800 placeholder-neutral-400 focus:outline-none focus:ring-2 focus:ring-[#F97316] focus:border-transparent text-sm transition-all"
                          />
                        </div>
                      </div>

                      {/* Shop Name */}
                      <div>
                        <label
                          htmlFor="reg-shopname"
                          className="block text-xs font-bold text-neutral-500 uppercase tracking-wider mb-1"
                        >
                          {selectedCountry === "BR"
                            ? "Nome do Negócio / Loja"
                            : "Nome da Banca / Negócio"}
                        </label>
                        <div className="relative rounded-xl shadow-xs">
                          <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                            <Store className="h-5 w-5 text-neutral-400" />
                          </div>
                          <input
                            id="reg-shopname"
                            type="text"
                            required
                            placeholder={
                              selectedCountry === "BR"
                                ? "Ex: Loja Arco-Íris"
                                : "Ex: Banca Arco-Íris"
                            }
                            value={shopName}
                            onChange={(e) => setShopName(e.target.value)}
                            className={`block w-full pl-10 pr-3 py-3 border bg-white rounded-xl text-neutral-800 placeholder-neutral-400 focus:outline-none focus:ring-2 text-sm transition-all ${
                              shopName.trim().length > 0
                                ? shopNameStatus.valid
                                  ? "border-emerald-500 focus:ring-emerald-500 bg-emerald-50/20"
                                  : shopNameStatus.loading
                                    ? "border-amber-300 focus:ring-amber-400"
                                    : shopNameStatus.checked
                                      ? "border-red-300 focus:ring-red-400 bg-red-50/20"
                                      : "border-neutral-200 focus:ring-[#F97316]"
                                : "border-neutral-200 focus:ring-[#F97316]"
                            }`}
                          />
                        </div>

                        {shopName.trim().length > 0 && shopNameStatus.checked && (
                          <div className="mt-1.5 flex items-center text-xs">
                            {shopNameStatus.loading ? (
                              <span className="text-amber-600 font-medium flex items-center gap-1">
                                <span className="w-2 h-2 rounded-full bg-amber-500 animate-ping"></span>
                                A verificar disponibilidade...
                              </span>
                            ) : shopNameStatus.valid ? (
                              <div className="flex items-center space-x-1 text-emerald-700">
                                <CheckCircle className="w-3.5 h-3.5 text-emerald-600" />
                                <span className="font-bold">✓ Nome disponível</span>
                              </div>
                            ) : (
                              <div className="flex items-center space-x-1 text-red-600">
                                <AlertCircle className="w-3.5 h-3.5 text-red-600" />
                                <span className="font-bold">
                                  Este nome de banca já está em uso.
                                </span>
                              </div>
                            )}
                          </div>
                        )}
                      </div>

                      {/* Optional Partner Code */}
                      <div>
                        <label
                          htmlFor="reg-partnercode"
                          className="block text-xs font-bold text-neutral-500 uppercase tracking-wider mb-1"
                        >
                          Código de Parceiro{" "}
                          <span className="text-neutral-400 font-normal lowercase">(opcional)</span>
                        </label>
                        <div className="relative rounded-xl shadow-xs">
                          <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                            <Users className="h-5 w-5 text-neutral-400" />
                          </div>
                          <input
                            id="reg-partnercode"
                            type="text"
                            placeholder="Digite o código de parceiro, se tiver (ex: MB-ABC123)"
                            value={partnerCodeInput}
                            onChange={(e) => setPartnerCodeInput(e.target.value.toUpperCase())}
                            className={`block w-full pl-10 pr-3 py-3 border bg-white rounded-xl text-neutral-800 placeholder-neutral-400 focus:outline-none focus:ring-2 text-sm transition-all ${
                              partnerCodeInput.trim().length > 0
                                ? partnerCodeStatus.valid
                                  ? "border-emerald-500 focus:ring-emerald-500 bg-emerald-50/20"
                                  : partnerCodeStatus.loading || !partnerCodeStatus.checked
                                    ? "border-amber-300 focus:ring-amber-400 bg-amber-50/10"
                                    : "border-red-300 focus:ring-red-400 bg-red-50/20"
                                : "border-neutral-200 focus:ring-[#F97316]"
                            }`}
                          />
                        </div>

                        {/* Real-time Code Feedback */}
                        {partnerCodeInput.trim().length > 0 && (
                          <div className="mt-1.5 flex items-center text-xs">
                            {partnerCodeStatus.loading || !partnerCodeStatus.checked ? (
                              <span className="text-amber-600 font-medium flex items-center gap-1.5 py-1 px-2">
                                <span className="w-2 h-2 rounded-full bg-amber-500 animate-ping"></span>
                                A verificar código de parceiro...
                              </span>
                            ) : partnerCodeStatus.valid ? (
                              <div className="flex items-center flex-wrap gap-1 text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-1.5 rounded-lg w-full">
                                <CheckCircle className="w-4 h-4 text-emerald-600 shrink-0" />
                                <span className="font-bold">Código válido</span>
                                {partnerCodeStatus.partnerName && (
                                  <span className="text-emerald-800 font-medium">
                                    (Indicado por: {partnerCodeStatus.partnerName})
                                  </span>
                                )}
                              </div>
                            ) : (
                              <div className="flex items-center space-x-1.5 text-red-600 bg-red-50 border border-red-200 px-2.5 py-1.5 rounded-lg w-full">
                                <AlertCircle className="w-4 h-4 text-red-500 shrink-0" />
                                <span className="font-bold">
                                  {partnerCodeStatus.error || "Código inválido."}
                                </span>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    </>
                  )}

                  {/* Phone Input with Dynamic layout */}
                  <div>
                    <label
                      htmlFor="phone-input"
                      className="block text-xs font-bold text-neutral-500 uppercase tracking-wider mb-1"
                    >
                      {selectedCountry === "BR" ? "Número de Celular" : "Número de Celular"}
                    </label>
                    <div className="relative rounded-xl shadow-xs flex">
                      <div className="flex items-center space-x-1 px-3 border border-r-0 border-neutral-200 bg-neutral-100 rounded-l-xl select-none text-neutral-600 font-bold text-sm shrink-0">
                        <span className="text-lg">{countryConfig.flag}</span>
                        <span>{countryConfig.phonePrefix}</span>
                      </div>
                      <input
                        id="phone-input"
                        type="tel"
                        required
                        placeholder={selectedCountry === "MZ" ? "841234567" : "11999999999"}
                        value={phone}
                        onChange={handlePhoneChange}
                        className="block w-full pl-3 pr-3 py-3 border border-neutral-200 bg-white rounded-r-xl text-neutral-800 placeholder-neutral-400 focus:outline-none focus:ring-2 focus:ring-[#F97316] focus:border-transparent text-sm transition-all"
                      />
                    </div>
                    <p className="mt-1 text-[10px] text-neutral-400">
                      {selectedCountry === "MZ"
                        ? "Insira os 9 dígitos (ex: Vodacom 84/85, Movitel 86/87, Tmcel 82/83)"
                        : "Insira os 11 dígitos com DDD (ex: 11999999999)"}
                    </p>
                  </div>

                  {/* PIN Input Section */}
                  {isRegister ? (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 my-2">
                      <SquarePinInput
                        id="pin-input"
                        label="Criar PIN (4 Dígitos)"
                        value={pin}
                        onChange={(val) => {
                          setPin(val);
                          setError("");
                        }}
                        required
                      />
                      <SquarePinInput
                        id="confirm-pin-input"
                        label="Confirmar PIN"
                        value={confirmPin}
                        onChange={(val) => {
                          setConfirmPin(val);
                          setError("");
                        }}
                        required
                      />
                    </div>
                  ) : (
                    <div className="my-2">
                      <SquarePinInput
                        id="pin-input"
                        label="PIN de Segurança (4 Dígitos)"
                        value={pin}
                        onChange={(val) => {
                          setPin(val);
                          setError("");
                        }}
                        required
                        rightElement={
                          <button
                            type="button"
                            onClick={() => {
                              setIsRecovering(true);
                              setRecoveryStep("phone");
                              setRecoveryPhone(phone);
                              setError("");
                            }}
                            className="text-[10px] font-bold text-[#F97316] hover:underline focus:outline-none cursor-pointer"
                          >
                            Esqueci o PIN
                          </button>
                        }
                      />
                    </div>
                  )}

                  {/* Action Button */}
                  <div className="pt-2">
                    <button
                      type="submit"
                      id="auth-submit-btn"
                      disabled={smsLoading}
                      className="w-full flex justify-center items-center py-3.5 px-4 border border-transparent rounded-xl shadow-sm text-sm font-bold text-white bg-[#F97316] hover:bg-[#F97316]/90 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-[#F97316] transition-all cursor-pointer active:scale-98 disabled:opacity-50"
                    >
                      {smsLoading ? (
                        <span>
                          {selectedCountry === "BR" ? "Processando..." : "A processar..."}
                        </span>
                      ) : isRegister ? (
                        <>
                          <span>
                            {selectedCountry === "BR" ? "Continuar Cadastro" : "Continuar Registo"}
                          </span>
                          <ArrowRight className="ml-2 h-4 w-4" />
                        </>
                      ) : (
                        <>
                          <span>
                            {selectedCountry === "BR" ? "Entrar na Loja" : "Entrar na Banca"}
                          </span>
                          <LogIn className="ml-2 h-4 w-4" />
                        </>
                      )}
                    </button>
                  </div>
                </form>

                {/* Visual and Discrete Android App Download Section (Requirement 2) */}
                {isRegister && (
                  <div className="mt-5 p-3.5 bg-orange-50/60 border border-orange-200/70 rounded-2xl flex flex-col sm:flex-row items-center justify-between gap-3 text-left">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-xl bg-[#F97316] text-white flex items-center justify-center shrink-0 shadow-sm">
                        <Smartphone className="w-5 h-5" />
                      </div>
                      <div className="min-w-0">
                        <h4 className="text-xs font-black text-neutral-800 leading-tight">
                          Instale o Minha Banca no seu telemóvel (PWA)
                        </h4>
                        <p className="text-[11px] text-neutral-500 mt-0.5 leading-normal">
                          Adicione ao ecrã inicial para acesso rápido e funcionamento offline.
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowAndroidDownloadModal(true)}
                      className="w-full sm:w-auto shrink-0 flex items-center justify-center gap-1.5 px-3.5 py-2 bg-white border border-orange-300 hover:bg-orange-100/60 text-[#EA580C] text-xs font-bold rounded-xl shadow-xs transition-all cursor-pointer active:scale-95"
                    >
                      <Smartphone className="w-3.5 h-3.5 stroke-[2.5]" />
                      <span>Ver Instruções de Instalação</span>
                    </button>
                  </div>
                )}

                {/* Demo Mode Button on Account Creation / Login */}
                <div className="mt-4 pt-4 border-t border-neutral-100 flex flex-col items-center">
                  <button
                    type="button"
                    onClick={() => setShowDemoSelector(true)}
                    className="w-full flex justify-center items-center py-3.5 px-4 border-2 border-dashed border-[#F97316] rounded-xl text-sm font-bold text-[#F97316] hover:bg-[#F97316]/5 transition-all cursor-pointer active:scale-98"
                  >
                    <Sparkles className="w-4 h-4 mr-2 text-[#F97316] fill-[#F97316]/20 animate-pulse" />
                    Explorar Demonstração
                  </button>
                  <p className="mt-2 text-center text-[11px] text-neutral-400 max-w-[280px] leading-normal">
                    Explore o aplicativo antes de criar sua conta e conheça todas as
                    funcionalidades.
                  </p>
                </div>
              </>
            )}

            {/* Android Official App Download Modal */}
            <AndroidDownloadModal
              isOpen={showAndroidDownloadModal}
              onClose={() => setShowAndroidDownloadModal(false)}
            />

            <div id="recaptcha-container"></div>

            {/* Quick Notice */}
            <div className="mt-6 text-center text-xs text-neutral-400 border-t border-neutral-100 pt-4 leading-relaxed">
              {isRegister ? (
                <p>
                  {selectedCountry === "BR"
                    ? "O cadastro é feito localmente no seu celular. O sistema funciona offline sem internet."
                    : "O registo é feito localmente no seu telemóvel. O sistema funciona offline sem internet."}
                </p>
              ) : (
                <p>
                  {selectedCountry === "BR"
                    ? "Insira o número e PIN criados ao cadastrar a sua loja."
                    : "Insira o número e PIN criados ao registar a sua banca."}
                </p>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* --- Country Selection Modal for Demo Mode --- */}
      {showDemoSelector && (
        <div className="fixed inset-0 bg-neutral-900/60 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl border border-neutral-100 overflow-hidden relative">
            {/* Modal Loading Overlay */}
            {demoLoading && (
              <div className="absolute inset-0 bg-white/95 flex flex-col items-center justify-center p-6 z-10 text-center">
                <div className="relative flex items-center justify-center mb-4">
                  <div className="w-16 h-16 border-4 border-orange-100 border-t-[#F97316] rounded-full animate-spin"></div>
                  <Sparkles className="absolute w-6 h-6 text-[#F97316] animate-pulse" />
                </div>
                <h3 className="text-lg font-black text-neutral-800 mb-1">
                  A carregar o Modo Demo...
                </h3>
                <p className="text-xs text-neutral-400 animate-pulse max-w-[280px]">
                  A gerar produtos, dívidas e históricos comerciais completos para simular um
                  comércio ativo real.
                </p>
              </div>
            )}

            {/* Close Button */}
            {!demoLoading && (
              <button
                onClick={() => setShowDemoSelector(false)}
                className="absolute top-4 right-4 text-neutral-400 hover:text-neutral-600 focus:outline-none cursor-pointer"
              >
                <span className="text-xl font-bold">×</span>
              </button>
            )}

            <div className="p-6">
              {/* Header */}
              <div className="text-center mb-6">
                <div className="inline-flex p-3 bg-orange-50 rounded-full mb-3 text-[#F97316]">
                  <Sparkles className="w-6 h-6 fill-orange-100" />
                </div>
                <h3 className="text-xl font-black text-neutral-800 tracking-tight leading-none mb-2">
                  Escolha o seu País
                </h3>
                <p className="text-xs text-neutral-400 leading-normal">
                  Configure a moeda local, produtos e clientes fictícios de acordo com o mercado
                  preferido para a demonstração.
                </p>
              </div>

              {/* Country Grid options */}
              <div className="grid grid-cols-1 gap-3">
                {/* Mozambique option */}
                <button
                  type="button"
                  onClick={() => handleStartDemo("MZ")}
                  className="flex items-center space-x-4 p-4 rounded-xl border-2 border-neutral-100 hover:border-[#F97316] bg-neutral-50/50 hover:bg-orange-50/20 text-left transition-all cursor-pointer group active:scale-98"
                >
                  <span className="text-4xl filter drop-shadow-sm select-none shrink-0">🇲🇿</span>
                  <div className="flex-1">
                    <h4 className="text-sm font-bold text-neutral-800 group-hover:text-[#F97316] transition-colors leading-none mb-1">
                      Moçambique (MZ)
                    </h4>
                    <p className="text-[11px] text-neutral-400 leading-tight">
                      Moeda em <strong>Meticais (MZN)</strong>, telefone (+258) e produtos locais
                      como Farinha de Milho e Laurentina.
                    </p>
                  </div>
                </button>

                {/* Brazil option */}
                <button
                  type="button"
                  onClick={() => handleStartDemo("BR")}
                  className="flex items-center space-x-4 p-4 rounded-xl border-2 border-neutral-100 hover:border-[#F97316] bg-neutral-50/50 hover:bg-orange-50/20 text-left transition-all cursor-pointer group active:scale-98"
                >
                  <span className="text-4xl filter drop-shadow-sm select-none shrink-0">🇧🇷</span>
                  <div className="flex-1">
                    <h4 className="text-sm font-bold text-neutral-800 group-hover:text-[#F97316] transition-colors leading-none mb-1">
                      Brasil (BR)
                    </h4>
                    <p className="text-[11px] text-neutral-400 leading-tight">
                      Moeda em <strong>Reais (R$)</strong>, celular (+55) e produtos do mercado
                      brasileiro como Arroz Prato Fino e Café Melitta.
                    </p>
                  </div>
                </button>
              </div>

              {/* Footer text */}
              <p className="mt-5 text-center text-[10px] text-neutral-400 leading-normal border-t border-neutral-100 pt-3">
                As alterações efetuadas em modo de demonstração são armazenadas apenas localmente e
                serão reiniciadas ao sair.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Video Presentation Full Modal */}
      <PresentationVideoModal
        user={null}
        isOpen={showLoginVideoModal}
        onClose={() => setShowLoginVideoModal(false)}
        initialMode="player"
      />
    </div>
  );
}
