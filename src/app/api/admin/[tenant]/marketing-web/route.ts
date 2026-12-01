import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/app/lib/prisma";
import { denyUnlessTenantAdmin } from "@/app/lib/auth";
import { imageUrl } from "@/app/lib/media";
import { parseStorefrontMarketing } from "@/app/lib/storefrontMarketing";

export async function PUT(req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  const { tenant: slug } = await params;
  const tenant = await prisma.tenant.findUnique({ where: { slug }, select: { id: true } });
  if (!tenant) return NextResponse.json({ error: "Restaurante no encontrado" }, { status: 404 });
  const denied = await denyUnlessTenantAdmin(req, tenant.id);
  if (denied) return denied;

  const config = parseStorefrontMarketing(await req.json().catch(() => null));
  if (!config) return NextResponse.json({ error: "Revisa las imágenes y los segundos indicados." }, { status: 400 });
  const ids = config.banners.map(({ url }) => url.split("/").at(-1)!);
  const files = await prisma.mediaFile.findMany({ where: { id: { in: ids }, tenantId: tenant.id, kind: "IMAGE" }, select: { id: true } });
  const allowed = new Set(files.map(({ id }) => imageUrl(slug, id)));
  if (!config.banners.every(({ url }) => allowed.has(url))) {
    return NextResponse.json({ error: "Elige imágenes de los archivos de este restaurante." }, { status: 400 });
  }

  await prisma.$executeRaw`UPDATE "Tenant" SET
    "settings" = COALESCE("settings", '{}'::jsonb) || ${JSON.stringify({ storefrontMarketing: config })}::jsonb
    WHERE "id" = ${tenant.id}`;
  return NextResponse.json(config);
}
