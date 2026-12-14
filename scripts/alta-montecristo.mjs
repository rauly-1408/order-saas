import { PrismaClient } from "@prisma/client";

const branch = "ops/montecristo-onboarding";
const email = process.env.NORAPP_MONTECRISTO_ADMIN_EMAIL;
if (process.env.VERCEL_ENV !== "preview" || process.env.VERCEL_GIT_COMMIT_REF !== branch || !email) {
  throw new Error("Falta configuración de Montecristo.");
}

const prisma = new PrismaClient();
try {
  const tenant = await prisma.tenant.findUnique({
    where: { slug: "montecristo" },
    select: {
      id: true,
      users: { where: { email, role: "TENANT_ADMIN" }, select: { id: true } },
      stores: { where: { name: "Montecristo", active: true }, select: { id: true, floorPlan: true } },
    },
  });
  if (!tenant || tenant.users.length !== 1 || tenant.stores.length !== 1) {
    throw new Error("No se pudo identificar de forma inequívoca el local de Montecristo.");
  }
  const store = tenant.stores[0];
  const floorPlan = store.floorPlan;
  const fixtures = floorPlan?.Interior;
  if (!Array.isArray(fixtures)) throw new Error("No se encontró el plano de Interior.");

  const bars = fixtures.filter((item) => item?.id === "barra" && item.kind === "BAR");
  if (bars.length !== 1) throw new Error("No se encontró una única barra en el plano.");
  const bar = bars[0];
  if (bar.y !== 33 || bar.h !== 12 || !((bar.x === 17 && bar.w === 40) || (bar.x === 10 && bar.w === 48))) {
    throw new Error("La barra ya fue editada en el panel.");
  }

  if (bar.x !== 10 || bar.w !== 48) {
    const updated = await prisma.store.updateMany({
      where: { id: store.id, tenantId: tenant.id, floorPlan: { equals: floorPlan } },
      data: { floorPlan: { ...floorPlan, Interior: fixtures.map((item) => item === bar ? { ...item, x: 10, w: 48 } : item) } },
    });
    if (updated.count !== 1) throw new Error("El plano cambió durante la edición.");
  }

  const saved = await prisma.store.findUniqueOrThrow({ where: { id: store.id }, select: { floorPlan: true } });
  if (!saved.floorPlan?.Interior?.some((item) => item.id === "barra" && item.x === 10 && item.w === 48)) {
    throw new Error("No se pudo comprobar la barra guardada.");
  }
  const barTable = await prisma.diningTable.findUniqueOrThrow({
    where: { storeId_name: { storeId: store.id, name: "Barra 1" } },
    select: { id: true, tenantId: true, zone: true },
  });
  if (barTable.tenantId !== tenant.id || barTable.zone !== "Interior") {
    throw new Error("No se pudo identificar el puesto de barra.");
  }
  const changed = await prisma.diningTable.updateMany({
    where: { id: barTable.id, tenantId: tenant.id, storeId: store.id, seats: { in: [1, 15] } },
    data: { seats: 15 },
  });
  if (changed.count !== 1) throw new Error("La capacidad de la barra ya fue editada en el panel.");
  const capacity = await prisma.diningTable.findUniqueOrThrow({
    where: { id: barTable.id },
    select: { seats: true },
  });
  if (capacity.seats !== 15) throw new Error("No se pudo verificar la capacidad de la barra.");
  console.log("Barra de Montecristo actualizada y verificada con 15 plazas.");
} finally {
  await prisma.$disconnect();
}
