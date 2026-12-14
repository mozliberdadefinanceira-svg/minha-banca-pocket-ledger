import { createLocalPinVerifier, withoutPlaintextPin, type LocalPinVerifier } from "./localPin";

/**
 * A cloud/profile synchronization failure is not an authentication failure.
 * Local data may be used only after this account's PIN was confirmed online,
 * or through the separate local-PIN path in Login.
 */
export async function resolveConfirmedLocalLogin<T extends { phone?: string }>(
  localUser: T | null | undefined,
  cloudPinConfirmed: boolean,
  confirmedPhone: string,
  enteredPin: string,
): Promise<(T & { localPinVerifier: LocalPinVerifier }) | null> {
  if (!localUser || !cloudPinConfirmed) return null;
  const localDigits = String(localUser.phone || "").replace(/\D/g, "");
  const confirmedDigits = String(confirmedPhone || "").replace(/\D/g, "");
  if (!localDigits || !confirmedDigits || localDigits.slice(-9) !== confirmedDigits.slice(-9)) {
    return null;
  }
  return withoutPlaintextPin({
    ...localUser,
    localPinVerifier: await createLocalPinVerifier(enteredPin),
  }) as T & { localPinVerifier: LocalPinVerifier };
}
