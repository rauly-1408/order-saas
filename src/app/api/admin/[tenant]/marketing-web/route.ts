import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/app/lib/prisma";
import { denyUnlessTenantAdmin } from "@/app/lib/auth";
import { imageUrl } from "@/app/lib/media";
import { parseMarketingPublication } from "@/app/lib/storefrontMarketing";

export async function PUT(req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  const { tenant: slug } = await params;
  const tenant = await prisma.tenant.findUnique({ where: { slug }, select: { id: true, branding: true } });
  if (!tenant) return NextResponse.json({ error: "Restaurante no encontrado" }, { status: 404 });
  const denied = await denyUnlessTenantAdmin(req, tenant.id);
  if (denied) return denied;

  const oldImage = (tenant.branding as Record<string, unknown> | null)?.welcomePromoImageUrl;
  const legacyImage = typeof oldImage === "string" ? oldImage : null;
  const publication = parseMarketingPublication(await req.json().catch(() => null), legacyImage);
  if (!publication) return NextResponse.json({ error: "Revisa los textos, enlaces y tiempos de esta sección." }, { status: 400 });

  const images = publication.section === "banners" ? publication.banners.map(({ url }) => url)
    : publication.section === "poster" && publication.poster.image && publication.poster.image !== legacyImage ? [publication.poster.image] : [];
  if (images.length) {
    const ids = images.map(url => url.split("/").at(-1)!);
    const files = await prisma.mediaFile.findMany({ where: { id: { in: ids }, tenantId: tenant.id, kind: "IMAGE" }, select: { id: true } });
    const allowed = new Set(files.map(({ id }) => imageUrl(slug, id)));
    if (!images.every(url => allowed.has(url))) {
      return NextResponse.json({ error: "Elige imágenes de los archivos de este restaurante." }, { status: 400 });
    }
  }

  const patch = publication.section === "banners" ? { banners: publication.banners }
    : publication.section === "poster" ? { poster: publication.poster } : { announcement: publication.announcement };
  await prisma.$executeRaw`UPDATE "Tenant" SET
    "settings" = COALESCE("settings", '{}'::jsonb) || jsonb_build_object(
      'storefrontMarketing', COALESCE("settings"->'storefrontMarketing', '{}'::jsonb) || ${JSON.stringify(patch)}::jsonb
    ),
    "updatedAt" = CURRENT_TIMESTAMP
    WHERE "id" = ${tenant.id}`;
  return NextResponse.json(publication);
}
