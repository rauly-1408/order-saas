import { PrismaClient } from "@prisma/client";

const hash = process.env.UBER_SANDBOX_PANEL_INVITE_HASH;
if (process.env.VERCEL_ENV === "preview" &&
    process.env.VERCEL_GIT_COMMIT_REF === "uber-sandbox-norapp-orders" && hash) {
  const expectedHost = process.env.UBER_SANDBOX_EXPECTED_DB_HOST;
  if (!/^[a-f0-9]{64}$/.test(hash) || !expectedHost ||
      new URL(process.env.DATABASE_URL ?? "").hostname !== expectedHost) {
    throw new Error("Sandbox invitation: unexpected database or invalid hash");
  }

  const prisma = new PrismaClient();
  try {
    await prisma.$transaction(async (tx) => {
      const tenants = await tx.tenant.findMany({ take: 2, select: { id: true, slug: true } });
      const [tenant] = tenants;
      if (tenants.length !== 1 || tenant.slug !== "norapp-sandbox") {
        throw new Error("Sandbox invitation: expected only the isolated tenant");
      }
      const store = await tx.store.findFirst({
        where: { id: "norapp-uber-sandbox-store", tenantId: tenant.id, active: true },
        select: { id: true },
      });
      if (!store) throw new Error("Sandbox invitation: isolated store not found");
      await tx.user.upsert({
        where: { id: "norapp-uber-sandbox-panel-user" },
        update: {},
        create: {
          id: "norapp-uber-sandbox-panel-user",
          name: "NORAPP Sandbox",
          password: "",
          role: "STORE_MANAGER",
          position: "ENCARGADO",
          tenantId: tenant.id,
          storeId: store.id,
          employeeInviteHash: hash,
          employeeInviteExpiresAt: new Date(Date.now() + 48 * 60 * 60 * 1000),
        },
      });
    });
    console.log("Sandbox panel invitation provisioned");
  } finally {
    await prisma.$disconnect();
  }
}
