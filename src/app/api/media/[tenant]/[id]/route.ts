import { NextRequest } from "next/server";
import sharp from "sharp";
import { prisma } from "@/app/lib/prisma";

export const runtime = "nodejs";

// GET /api/media/[tenant]/[id] → imagen de la biblioteca (pública: fotos de la
// carta). El contenido puede cambiar al editar la imagen desde Archivos.
// Los vídeos redirigen a su dirección en Vercel Blob.
export async function GET(req: NextRequest, { params }: { params: Promise<{ tenant: string; id: string }> }) {
  const { tenant, id } = await params;
  const file = await prisma.mediaFile.findFirst({ where: { id, tenant: { slug: tenant } }, select: { data: true, mimeType: true, url: true, imageVersion: true } });
  if (!file) return new Response("No encontrado", { status: 404 });
  if (file.url) return Response.redirect(file.url, 302);
  if (!file.data) return new Response("No encontrado", { status: 404 });
  const requestedVersion = req.nextUrl.searchParams.get("v");
  const width = req.nextUrl.searchParams.get("w");
  const isCurrentVersion = requestedVersion === String(file.imageVersion);
  // Las URLs antiguas y los enlaces de Archivos siguen mostrando la versión actual.
  let data = new Uint8Array(file.data);
  let mimeType = file.mimeType;
  if (width === "256" || width === "640" || width === "960") {
    try {
      data = new Uint8Array(await sharp(data).rotate().resize({ width: Number(width), withoutEnlargement: true }).webp({ quality: 80 }).toBuffer());
      mimeType = "image/webp";
    } catch (error) {
      console.warn("[media thumbnail]", error);
    }
  }
  return new Response(data, {
    headers: {
      "Content-Type": mimeType,
      "Cache-Control": isCurrentVersion ? "public, max-age=86400, s-maxage=604800, immutable" : "public, no-cache",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
