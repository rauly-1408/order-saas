import { NextRequest, NextResponse, after } from "next/server";
import { autoTranslateMenu } from "@/app/lib/menuTranslate";
import { revalidateMenu } from "@/app/lib/menuCache";
import { prisma } from "@/app/lib/prisma";
import { denyUnlessTenantAdmin } from "@/app/lib/auth";
import { lockPosGrouping, savePosGrouping } from "@/app/lib/posCategoryGroupStore";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function getParams(req: NextRequest): { tenantSlug: string; categoryId: string } {
  const parts = new URL(req.url).pathname.split("/");
  const adminIdx = parts.indexOf("admin");
  return { tenantSlug: parts[adminIdx + 1], categoryId: parts[parts.length - 1] };
}

// PATCH /api/admin/[tenant]/categories/[categoryId] → renombrar u ocultar una categoría
export async function PATCH(req: NextRequest) {
  try {
    const { tenantSlug, categoryId } = getParams(req);
    const tenant = await prisma.tenant.findUnique({ where: { slug: tenantSlug } });
    if (!tenant) return NextResponse.json({ error: "Tenant no encontrado" }, { status: 404 });
    const denied = await denyUnlessTenantAdmin(req, tenant.id);
    if (denied) return denied;
    const body = await req.json();
    if (body?.action === "assignGroup") {
      const result = await prisma.$transaction(async (tx) => {
        const grouping = await lockPosGrouping(tx, tenant.id);
        const category = await tx.category.findFirst({ where: { id: categoryId, tenantId: tenant.id }, select: { id: true } });
        if (!category) return 404;
        if (!grouping.groups.some((g) => g.id === body.groupId)) return 400;
        grouping.assignments[category.id] = body.groupId;
        await savePosGrouping(tx, tenant.id, grouping);
        return 200;
      });
      if (result === 404) return NextResponse.json({ error: "Categoría no encontrada" }, { status: 404 });
      if (result === 400) return NextResponse.json({ error: "Elige un grupo válido" }, { status: 400 });
      return NextResponse.json({ ok: true });
    }

    const category = await prisma.category.findFirst({ where: { id: categoryId, tenantId: tenant.id } });
    if (!category) return NextResponse.json({ error: "Categoría no encontrada" }, { status: 404 });

    const name = typeof body.name === "string" ? body.name.trim().slice(0, 60) : undefined;
    if (name !== undefined && !name) return NextResponse.json({ error: "La categoría necesita un nombre" }, { status: 400 });

    const updated = await prisma.category.update({
      where: { id: categoryId },
      data: {
        ...(name !== undefined && { name }),
        ...(typeof body.isActive === "boolean" && { isActive: body.isActive }),
        ...(Number.isInteger(body.sortOrder) && { sortOrder: body.sortOrder }),
      },
    });
    after(() => autoTranslateMenu(tenant.id));
    after(() => revalidateMenu(tenant.id));
    return NextResponse.json({ ok: true, category: updated });
  } catch {
    return NextResponse.json({ error: "Error interno" }, { status: 500 });
  }
}


// DELETE /api/admin/[tenant]/categories/[categoryId] → eliminar una categoría vacía
export async function DELETE(req: NextRequest) {
  try {
    const { tenantSlug, categoryId } = getParams(req);
    const tenant = await prisma.tenant.findUnique({ where: { slug: tenantSlug } });
    if (!tenant) return NextResponse.json({ error: "Restaurante no encontrado" }, { status: 404 });
    const denied = await denyUnlessTenantAdmin(req, tenant.id);
    if (denied) return denied;

    const category = await prisma.category.findFirst({
      where: { id: categoryId, tenantId: tenant.id },
      include: { _count: { select: { products: true } } },
    });
    if (!category) return NextResponse.json({ error: "Categoría no encontrada" }, { status: 404 });
    if (category._count.products > 0) {
      return NextResponse.json(
        { error: "No se puede eliminar porque contiene productos. Mueve o elimina primero sus productos." },
        { status: 409 },
      );
    }

    await prisma.category.delete({ where: { id: categoryId } });
    after(() => revalidateMenu(tenant.id));
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "No se pudo eliminar la categoría" }, { status: 500 });
  }
}
