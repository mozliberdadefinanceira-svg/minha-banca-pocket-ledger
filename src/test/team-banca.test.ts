import { describe, expect, it } from "vitest";
import { bancaAlias, cloudRecordKey, ownerPrincipalBancaId, sameBanca } from "../app/lib/bancaIdentity";
import {
  DEFAULT_EMPLOYEE_PERMISSIONS,
  DEFAULT_OWNER_PERMISSIONS,
  getEffectivePermissions,
  isInvitationPending,
  sanitizePermissions,
} from "../app/services/teamService";
import type { Banca, BancaInvitation, BancaMembership, User } from "../app/types";

const owner = { firebaseUid: "owner-1", fullName: "Dona", phone: "+258840000001" } as User;
const member = { firebaseUid: "member-1", fullName: "Membro", phone: "+258840000002" } as User;
const banca = { id: "banca-owner-1", ownerUid: "owner-1", name: "Principal" } as Banca;

function membership(status: BancaMembership["status"]): BancaMembership {
  return {
    id: "mem-1",
    bancaId: banca.id,
    bancaName: banca.name,
    userUid: member.firebaseUid!,
    userName: member.fullName,
    userPhone: member.phone,
    role: "employee",
    permissions: { ...DEFAULT_EMPLOYEE_PERMISSIONS, canSell: true, canViewStock: false, canViewProfit: false },
    status,
    createdAt: new Date().toISOString(),
  };
}

describe("identidade e isolamento da banca", () => {
  it("não confunde documentos antigos com o mesmo número em contas diferentes", () => {
    expect(cloudRecordKey("owner-1", "1")).not.toBe(cloudRecordKey("member-1", "1"));
    expect(cloudRecordKey("owner-1", "1")).toBe("owner-1:1");
  });
  it("reconhece os dois formatos antigos da mesma banca principal", () => {
    expect(bancaAlias("banca_owner-1")).toBe("banca-owner-1");
    expect(bancaAlias("banca-owner-1")).toBe("banca_owner-1");
    expect(sameBanca("banca_owner-1", "banca-owner-1")).toBe(true);
    expect(sameBanca("banca_owner-1_extra", "banca-owner-1_extra")).toBe(true);
    expect(sameBanca("banca_owner-1", "banca-owner-2")).toBe(false);
    expect(ownerPrincipalBancaId("owner-1")).toBe("banca_owner-1");
  });
});

describe("permissões efetivas do membro", () => {
  it("mantém acesso total apenas para o proprietário", () => {
    expect(getEffectivePermissions(owner, banca, null)).toEqual(DEFAULT_OWNER_PERMISSIONS);
  });

  it("não concede histórico quando o dono o desativa", () => {
    expect(sanitizePermissions({ canViewHistory: false }).canViewHistory).toBe(false);
  });

  it("usa exatamente as permissões da adesão ativa", () => {
    const permissions = getEffectivePermissions(member, banca, membership("active"));
    expect(permissions.canSell).toBe(true);
    expect(permissions.canViewStock).toBe(false);
    expect(permissions.canAddProduct).toBe(false);
    expect(permissions.canViewProfit).toBe(false);
  });

  it("retira vendas e histórico quando a adesão é suspensa ou removida", () => {
    for (const status of ["suspended", "removed"] as const) {
      const permissions = getEffectivePermissions(member, banca, membership(status));
      expect(permissions.canSell).toBe(false);
      expect(permissions.canViewHistory).toBe(false);
      expect(permissions.canManageMembers).toBe(false);
    }
  });
});

describe("validade do convite", () => {
  const base = { status: "pending" } as BancaInvitation;
  it("aceita um convite pendente dentro das 24 horas seguintes ou sete dias", () => {
    expect(isInvitationPending({ ...base, expiresAt: new Date(Date.now() + 60_000).toISOString() })).toBe(true);
  });
  it("não aceita convite expirado, cancelado ou já respondido", () => {
    expect(isInvitationPending({ ...base, expiresAt: new Date(Date.now() - 60_000).toISOString() })).toBe(false);
    expect(isInvitationPending({ ...base, status: "cancelled" })).toBe(false);
    expect(isInvitationPending({ ...base, status: "accepted" })).toBe(false);
  });
});
