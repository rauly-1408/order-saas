import { randomBytes, scryptSync } from "node:crypto";
import { PrismaClient } from "@prisma/client";

const name = "Montecristo";
const slug = "montecristo";
const zone = "Interior";
// Posiciones aproximadas del croquis, editables en Mesas.
const fixtures = [
  { id: "barra", kind: "BAR", x: 17, y: 33, w: 40, h: 12, label: "Barra" },
  { id: "puerta", kind: "LABEL", x: 5, y: 54, w: 16, h: 9, label: "Puerta" },
  { id: "banyos", kind: "LABEL", x: 65, y: 8, w: 24, h: 9, label: "Baños" },
  { id: "comedor", kind: "LABEL", x: 63, y: 87, w: 26, h: 8, label: "Comedor" },
];

const tables = [
  { name: "Barra 1", posX: 22, posY: 24, seats: 1 },
  ...[[72, 30], [86, 39], [60, 49], [74, 56], [87, 56], [59, 72], [70, 72], [81, 72], [92, 72]]
    .map(([posX, posY], index) => ({ name: `Mesa ${index + 1}`, posX, posY, seats: 2 })),
];

const email = process.env.NORAPP_MONTECRISTO_ADMIN_EMAIL;
const tokenHash = process.env.NORAPP_MONTECRISTO_ACTIVATION_HASH;
if (process.env.VERCEL_ENV !== "preview" ||
    process.env.VERCEL_GIT_COMMIT_REF !== "ops/montecristo-onboarding" ||
    !email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
    !tokenHash || !/^[a-f0-9]{64}$/.test(tokenHash)) {
  throw new Error("Falta configuración del alta de Montecristo.");
}

const prisma = new PrismaClient();
try {
  await prisma.$transaction(async (tx) => {
    const knownTenants = await tx.tenant.count({ where: { slug: { in: ["demo", "estafeten"] } } });
    if (knownTenants !== 2) throw new Error("La conexión no corresponde a NORAPP.");

    const previous = await tx.tenant.findUnique({ where: { slug }, select: { id: true } });
    if (previous) {
      const activation = await tx.passwordReset.findUnique({
        where: { tokenHash },
        select: { user: { select: { email: true, tenantId: true, role: true } } },
      });
      if (activation?.user.email === email && activation.user.tenantId === previous.id && activation.user.role === "TENANT_ADMIN") return;
      throw new Error("Montecristo ya existe. No se modificará una cuenta existente.");
    }
    if (await tx.user.findUnique({ where: { email }, select: { id: true } })) {
      throw new Error("Ese correo ya tiene una cuenta en NORAPP.");
    }

    const tenant = await tx.tenant.create({
      data: {
        name, slug,
        notificationsEnabled: false,
        dailySummaryEnabled: false,
        settings: { currency: "EUR", deliveryEnabled: false, takeawayEnabled: false },
      },
    });
    const store = await tx.store.create({
      data: {
        tenantId: tenant.id,
        name,
        deliveryEnabled: false,
        takeawayEnabled: false,
        floorPlan: { __zones: [zone], [zone]: fixtures },
      },
    });
    await tx.diningTable.createMany({
      data: tables.map((table, sortOrder) => ({
        ...table, tenantId: tenant.id, storeId: store.id, zone, sortOrder, shape: "ROUND",
      })),
    });
    const salt = randomBytes(16).toString("hex");
    const admin = await tx.user.create({
      data: {
        tenantId: tenant.id,
        email,
        password: `${salt}:${scryptSync(randomBytes(32), salt, 64).toString("hex")}`,
        name,
        role: "TENANT_ADMIN",
        seesTakings: true,
        active: false,
      },
    });
    await tx.passwordReset.create({
      data: { userId: admin.id, tokenHash, expiresAt: new Date(Date.now() + 60 * 60 * 1000) },
    });
  });
  console.log("Alta de Montecristo confirmada.");
} catch (error) {
  console.error("Alta de Montecristo detenida:", error.code ?? (error.constructor === Error ? error.message : "error de base de datos"));
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
