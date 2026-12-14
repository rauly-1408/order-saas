import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  plan: {} as Record<string, unknown>, tables: [] as { zone: string }[],
  role: "TENANT_ADMIN", update: vi.fn(),
}));
vi.mock("@/app/lib/auth", () => ({
  getSessionFromRequest: async () => ({ role: h.role, tenantId: "test-tenant", position: "ENCARGADO" }),
}));
vi.mock("@/app/lib/stores", () => ({
  storeForSession: async () => "test-store", listStores: async () => [{ id: "test-store", name: "Prueba" }],
}));
vi.mock("@/app/lib/prisma", () => ({ prisma: {
  tenant: { findUnique: async () => ({ id: "test-tenant", addons: [], settings: {} }) },
  store: { findUnique: async () => ({ floorPlan: h.plan }), update: h.update },
  diningTable: { findMany: async () => h.tables, updateMany: async () => ({ count: 0 }) },
  order: { findMany: async () => [] },
  reservation: { findMany: async () => [] },
} }));
vi.mock("@/app/lib/tableRound", () => ({}));
vi.mock("@/app/lib/printing", () => ({}));
vi.mock("@/app/lib/tableActions", () => ({}));

import { GET, POST } from "./route";
const url = "https://example.test/api/admin/test/mesas";
const post = (zoneOp: string, zone: string, newZone?: string) =>
  POST(new NextRequest(url, { method: "POST", body: JSON.stringify({ action: "zones", storeId: "test-store", zoneOp, zone, newZone }) }));

beforeEach(() => {
  h.role = "TENANT_ADMIN";
  h.plan = { __zones: ["Salon"], Salon: [{ id: "l1", kind: "LABEL", label: "Salón" }] };
  h.tables = [];
  h.update.mockReset().mockImplementation(async ({ data }) => { h.plan = data.floorPlan; });
});

describe("zonas del plano de mesas", () => {
  it("permite quitar la última zona vacía, mantiene cero tras recargar y admite volver a crear y editar", async () => {
    const response = await post("remove", "Salon");
    expect(response?.status).toBe(200);
    expect(h.plan).toEqual({ __zones: [] });
    expect(await (await GET(new NextRequest(url)))?.json()).toMatchObject({ zones: [], fixtures: {}, tables: [] });
    expect(await (await post("add", "Patio"))?.json()).toMatchObject({ zones: ["Patio"] });
    expect(await (await post("rename", "Patio", "Terraza"))?.json()).toMatchObject({ zones: ["Terraza"] });
    expect((await post("remove", "Terraza"))?.status).toBe(200);
    expect(h.plan).toEqual({ __zones: [] });
  });

  it("sigue protegiendo una zona con mesas aun si no coinciden las mayúsculas", async () => {
    h.tables = [{ zone: "SALON" }];
    expect((await post("remove", "Salon"))?.status).toBe(400);
    expect(h.update).not.toHaveBeenCalled();
  });

  it("sigue requiriendo permisos de gerente y conserva las zonas iniciales en locales sin configurar", async () => {
    h.role = "STORE_MANAGER";
    expect((await post("remove", "Salon"))?.status).toBe(403);
    expect(h.update).not.toHaveBeenCalled();
    h.plan = {};
    expect(await (await GET(new NextRequest(url)))?.json()).toMatchObject({ zones: ["Interior", "Terraza"] });
  });
});
