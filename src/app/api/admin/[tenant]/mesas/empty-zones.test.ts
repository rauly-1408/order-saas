import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  plan: {} as Record<string, unknown>, tables: [] as { zone: string }[],
  role: "TENANT_ADMIN", update: vi.fn(), upsert: vi.fn(), active: 0, reserved: 0,
}));
vi.mock("@/app/lib/auth", () => ({
  getSessionFromRequest: async () => ({ role: h.role, tenantId: "test-tenant", position: "ENCARGADO" }),
}));
vi.mock("@/app/lib/stores", () => ({
  storeForSession: async () => "test-store", listStores: async () => [{ id: "test-store", name: "Prueba" }],
}));
vi.mock("@/app/lib/prisma", () => {
  const prisma = {
    $queryRaw: async (_sql: TemplateStringsArray, slug: string) =>
      slug === "test" ? [{ id: "test-tenant", addons: [], settings: { timezone: "Europe/Madrid" } }] : [],
    tenant: { findUnique: async () => ({ id: "test-tenant", addons: [], settings: {} }) },
    store: { findUnique: async () => ({ floorPlan: h.plan }), findFirst: async () => ({ floorPlan: h.plan }), update: h.update },
    diningTable: { findMany: async () => h.tables, updateMany: async () => ({ count: 0 }), count: async () => h.active, upsert: h.upsert },
    order: { findMany: async () => [], count: async () => 0 },
    reservation: { findMany: async () => [], count: async () => h.reserved },
    $transaction: async (run: (tx: unknown) => Promise<unknown>) => run(prisma),
  };
  return { prisma };
});
vi.mock("@/app/lib/tableRound", () => ({}));
vi.mock("@/app/lib/printing", () => ({}));
vi.mock("@/app/lib/tableActions", () => ({}));

import { GET, POST } from "./route";
const url = "https://example.test/api/admin/test/mesas";
const post = (zoneOp: string, zone: string, newZone?: string) =>
  POST(new NextRequest(url, { method: "POST", body: JSON.stringify({ action: "zones", storeId: "test-store", zoneOp, zone, newZone }) }));

beforeEach(() => {
  h.role = "TENANT_ADMIN";
  h.active = 0;
  h.reserved = 0;
  h.upsert.mockReset();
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

function layout(tenant = "montecristo", storeId = "test-store") {
  return POST(new NextRequest(`https://example.test/api/admin/${tenant}/mesas`, { method: "POST",
    body: JSON.stringify({ action: "montecristoPlan", storeId }) }));
}

describe("croquis inicial de Montecristo", () => {
  it("crea una sola sala con 77 plazas, mesa rectangular y elementos editables", async () => {
    h.plan = { __zones: [] };
    expect(await (await layout())?.json()).toMatchObject({ created: 30, zone: "Sala" });
    const data = h.upsert.mock.calls.map(([args]) => args.create);
    expect(data.filter(t => t.seats === 1).map(t => t.name)).toEqual(Array.from({ length: 15 }, (_, i) => `T${i + 1}`));
    expect(data.filter(t => t.seats === 4)).toHaveLength(14);
    expect(data.filter(t => t.seats === 6)).toMatchObject([{ name: "15", shape: "RECTANGLE" }]);
    expect(data.reduce((sum, t) => sum + t.seats, 0)).toBe(77);
    expect(data.every(t => t.tenantId === "test-tenant" && t.storeId === "test-store")).toBe(true);
    expect(h.plan).toMatchObject({ __zones: ["Sala"], Sala: expect.arrayContaining([
      expect.objectContaining({ kind: "BATHROOM" }), expect.objectContaining({ kind: "DOOR" }), expect.objectContaining({ kind: "BAR" }),
    ]) });
    const persisted = await (await GET(new NextRequest(url)))?.json();
    expect(persisted.fixtures.Sala).toEqual(expect.arrayContaining([expect.objectContaining({ kind: "BATHROOM", form: "RECTANGLE" })]));
  });

  it("protege mesas activas, reservas futuras, otros restaurantes y locales no seleccionados", async () => {
    h.plan = { __zones: [] };
    h.active = 1;
    expect((await layout())?.status).toBe(409);
    h.active = 0;
    h.reserved = 1;
    expect((await layout())?.status).toBe(409);
    expect((await layout("otro"))?.status).toBe(404);
    expect((await layout("montecristo", "otro-local"))?.status).toBe(400);
    expect(h.upsert).not.toHaveBeenCalled();
    expect(h.update).not.toHaveBeenCalled();
  });
});

it("no devuelve el plano para un slug inexistente", async () => {
  const response = await GET(new NextRequest(url.replace("/test/", "/otro/")));
  expect(response?.status).toBe(404);
});
