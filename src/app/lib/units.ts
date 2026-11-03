import { safeLocalStorage } from "./safeStorage";

export interface UnitConfig {
  id: string;
  label: string;
  enabled: boolean;
  isCustom?: boolean;
}

const DEFAULT_UNITS: UnitConfig[] = [
  { id: "unidade", label: "Unidade", enabled: true },
  { id: "kg", label: "Quilo", enabled: true },
  { id: "litro", label: "Litro", enabled: true },
  { id: "pacote", label: "Pacote", enabled: true },
  { id: "caixa", label: "Caixa", enabled: false },
  { id: "saco", label: "Saco", enabled: false },
  { id: "garrafa", label: "Garrafa", enabled: false },
  { id: "lata", label: "Lata", enabled: false },
  { id: "fardo", label: "Fardo", enabled: false },
  { id: "balde", label: "Balde", enabled: false },
];

const LOCAL_STORAGE_KEY = "minha_banca_units_v1";

export function getUnits(): UnitConfig[] {
  const stored = safeLocalStorage.getItem(LOCAL_STORAGE_KEY);
  if (!stored) {
    // Save defaults
    safeLocalStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(DEFAULT_UNITS));
    return DEFAULT_UNITS;
  }
  try {
    return JSON.parse(stored);
  } catch (e) {
    console.error("Failed to parse units:", e);
    return DEFAULT_UNITS;
  }
}

export function saveUnits(units: UnitConfig[]): void {
  safeLocalStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(units));
  // Dispatch custom event to notify other tabs/components that units have updated
  window.dispatchEvent(new Event("minha_banca_units_updated"));
}

export function getEnabledUnits(): UnitConfig[] {
  return getUnits().filter((u) => u.enabled);
}

export function addCustomUnit(label: string): UnitConfig[] {
  const units = getUnits();
  const id = label.trim().toLowerCase().replace(/\s+/g, "_");

  // Check if exists
  const exists = units.some(
    (u) => u.id === id || u.label.toLowerCase() === label.trim().toLowerCase(),
  );
  if (exists) {
    throw new Error("Esta unidade já existe.");
  }

  const newUnit: UnitConfig = {
    id,
    label: label.trim(),
    enabled: true,
    isCustom: true,
  };

  const updated = [...units, newUnit];
  saveUnits(updated);
  return updated;
}

export function toggleUnit(id: string): UnitConfig[] {
  const units = getUnits();
  const updated = units.map((u) => {
    if (u.id === id) {
      return { ...u, enabled: !u.enabled };
    }
    return u;
  });
  saveUnits(updated);
  return updated;
}

export function deleteCustomUnit(id: string): UnitConfig[] {
  const units = getUnits();
  const updated = units.filter((u) => u.id !== id);
  saveUnits(updated);
  return updated;
}
