export function bancaAlias(id: string): string {
  if (id.startsWith("banca_")) return `banca-${id.slice(6)}`;
  if (id.startsWith("banca-")) return `banca_${id.slice(6)}`;
  return id;
}

export function sameBanca(a?: string | null, b?: string | null): boolean {
  if (!a || !b) return false;
  return a === b || bancaAlias(a) === b;
}

export function ownerPrincipalBancaId(ownerUid: string): string {
  return `banca_${ownerUid}`;
}

export function cloudRecordKey(sourceUid: string, documentId: string): string {
  return `${sourceUid}:${documentId}`;
}
