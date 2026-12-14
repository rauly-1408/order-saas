import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SESSION_COOKIE } from "../session";

const db = vi.hoisted(() => ({
  tenant: { findUnique: vi.fn() },
  user: { findUnique: vi.fn() },
  ingredient: { findMany: vi.fn(), create: vi.fn() },
}));

vi.mock("@/app/lib/prisma", () => ({ prisma: db }));
vi.mock("@/app/lib/session", async (importOriginal) => ({
  ...await importOriginal<typeof import("../session")>(),
  verifySessionToken: vi.fn(async () => ({ userId: "admin-a" })),
}));

import { GET, POST } from "../../api/admin/[tenant]/costs/ingredients/route";

function request(slug: string, method = "GET") {
  return new NextRequest(`https://norapp.test/api/admin/${slug}/costs/ingredients`, {
    method,
    headers: { cookie: `${SESSION_COOKIE}=session-a` },
  });
}

describe("Costes: aislamiento entre restaurantes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    db.tenant.findUnique.mockImplementation(async ({ where: { slug } }) => ({
      slug, id: `tenant-${slug}`, addons: ["COSTS"],
    }));
    db.user.findUnique.mockResolvedValue({
      active: true, role: "TENANT_ADMIN", tenantId: "tenant-a", email: "admin-a@example.test",
    });
    db.ingredient.findMany.mockResolvedValue([]);
  });

  it("consulta los ingredientes solo dentro del restaurante autorizado", async () => {
    expect((await GET(request("a"))).status).toBe(200);
    expect(db.ingredient.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { tenantId: "tenant-a" } }),
    );
  });

  it("rechaza leer o escribir en el otro restaurante", async () => {
    expect((await GET(request("b"))).status).toBe(403);
    expect((await POST(request("b", "POST"))).status).toBe(403);
    expect(db.ingredient.findMany).not.toHaveBeenCalled();
    expect(db.ingredient.create).not.toHaveBeenCalled();
  });
});
