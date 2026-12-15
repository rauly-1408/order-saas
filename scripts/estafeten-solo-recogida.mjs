import { PrismaClient } from "@prisma/client";

if (process.env.VERCEL_ENV !== "preview" || process.env.VERCEL_GIT_COMMIT_REF !== "ops/estafeten-solo-recogida") {
  throw new Error("Este ajuste solo se ejecuta en su despliegue de operaciones.");
}

const prisma = new PrismaClient();
try {
  const store = await prisma.store.update({
    where: { id: "cmph111wb0004vwq97kc5hto9", active: true, tenant: { slug: "estafeten" } },
    data: { deliveryEnabled: false, takeawayEnabled: true },
    select: { deliveryEnabled: true, takeawayEnabled: true },
  });
  if (store.deliveryEnabled || !store.takeawayEnabled) throw new Error("No se pudo confirmar el ajuste de canales.");
  console.log("EstáFetén Arabial: solo recogida.");
} finally {
  await prisma.$disconnect();
}
