import { NextRequest, NextResponse, after } from "next/server";
import { autoTranslateMenu } from "@/app/lib/menuTranslate";
import { revalidateMenu } from "@/app/lib/menuCache";
import { prisma } from "@/app/lib/prisma";
import { denyUnlessTenantAdmin } from "@/app/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function getSlug(req: NextRequest): string {
  const parts = new URL(req.url).pathname.split("/");
  const adminIdx = parts.indexOf("admin");
  return parts[adminIdx + 1];
}

// POST /api/admin/[tenant]/categories
export async function POST(req: NextRequest) {
  try {
    const slug = getSlug(req);
    const tenant = await prisma.tenant.findUnique({ where: { slug } });
    if (!tenant) return NextResponse.json({ error: "Tenant no encontrado" }, { status: 404 });
    const denied = await denyUnlessTenantAdmin(req, tenant.id);
    if (denied) return denied;
    // Carta en inglés: lo nuevo o cambiado se traduce solo, después de responder.
    after(() => autoTranslateMenu(tenant.id));
    after(() => revalidateMenu(tenant.id));

    const body = await req.json();
    const { name, description, imageUrl, sortOrder, isActive, isFeatured } = body;
    if (!name?.trim()) return NextResponse.json({ error: "name requerido" }, { status: 400 });

    // Generate slug from name
    const catSlug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    const unique = catSlug + '-' + Date.now();

    const category = await prisma.category.create({
      data: {
        tenantId: tenant.id,
        name: name.trim(),
        slug: unique,
        description: description?.trim() ?? null,
        imageUrl: imageUrl?.trim() ?? null,
        sortOrder: sortOrder ?? 0,
        isActive: isActive ?? true,
        isFeatured: isFeatured ?? false,
      },
    });

    return NextResponse.json({ ok: true, category }, { status: 201 });
  } catch {
    return NextResponse.json({ error: "Error interno" }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const tenant = await prisma.tenant.findUnique({ where: { slug: getSlug(req) }, select: { id: true } });
    if (!tenant) return NextResponse.json({ error: "Local no encontrado" }, { status: 404 });
    const denied = await denyUnlessTenantAdmin(req, tenant.id);
    if (denied) return denied;

    const { ids, categoryId } = await req.json().catch(() => ({})) ?? {};
    if (!Array.isArray(ids) || !ids.length || ids.some((id) => typeof id !== "string") || new Set(ids).size !== ids.length) {
      return NextResponse.json({ error: "Orden de categorías no válido" }, { status: 400 });
    }

    if (categoryId !== undefined && (typeof categoryId !== "string" || !categoryId)) {
      return NextResponse.json({ error: "Categoría no válida" }, { status: 400 });
    }
    const saved = await prisma.$transaction(async (tx) => {
      if (categoryId !== undefined) {
        const scope = { tenantId: tenant.id, categoryId };
        const products = await tx.product.findMany({ where: scope, select: { id: true } });
        const owned = new Set(products.map((product) => product.id));
        if (ids.length !== owned.size || ids.some((id) => !owned.has(id))) return false;
        await Promise.all(ids.map((id, sortOrder) =>
          tx.product.update({ where: { id, ...scope }, data: { sortOrder } }),
        ));
        return true;
      }
      const categories = await tx.category.findMany({ where: { tenantId: tenant.id }, select: { id: true } });
      const owned = new Set(categories.map((category) => category.id));
      if (ids.length !== owned.size || ids.some((id) => !owned.has(id))) return false;
      await Promise.all(ids.map((id, sortOrder) =>
        tx.category.update({ where: { id, tenantId: tenant.id }, data: { sortOrder } }),
      ));
      return true;
    }, { isolationLevel: "Serializable" });
    if (!saved) return NextResponse.json({ error: "La lista ha cambiado. Recarga la carta y vuelve a ordenar." }, { status: 409 });

    await revalidateMenu(tenant.id);
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "No se pudo guardar el orden. Vuelve a intentarlo." }, { status: 500 });
  }
}
