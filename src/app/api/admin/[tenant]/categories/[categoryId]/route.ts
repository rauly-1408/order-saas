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


// DELETE /api/admin/[tenant]/categories/[categoryId] → eliminar una categoría conservando sus productos
export async function DELETE(req: NextRequest) {
  try {
    const { tenantSlug, categoryId } = getParams(req);
    const tenant = await prisma.tenant.findUnique({ where: { slug: tenantSlug } });
    if (!tenant) return NextResponse.json({ error: "Restaurante no encontrado" }, { status: 404 });
    const denied = await denyUnlessTenantAdmin(req, tenant.id);
    if (denied) return denied;

    const deleted = await prisma.$transaction(async tx => {
      const grouping = await lockPosGrouping(tx, tenant.id);
      const category = await tx.category.findUnique({ where: { id: categoryId, tenantId: tenant.id } });
      if (!category) return false;
      const products = await tx.product.findMany({
        where: { tenantId: tenant.id, categoryId },
        select: { id: true, additionalCategories: {
          where: { category: { tenantId: tenant.id }, categoryId: { not: categoryId } },
          orderBy: [{ category: { sortOrder: "asc" } }, { categoryId: "asc" }],
          take: 1, select: { categoryId: true, sortOrder: true },
        } },
      });
      const unassigned = products.filter(product => !product.additionalCategories.length);
      if (unassigned.length) {
        const archive = await tx.category.upsert({
          where: { tenantId_slug: { tenantId: tenant.id, slug: "norapp-sin-categoria" } },
          create: { tenantId: tenant.id, slug: "norapp-sin-categoria", name: "Sin categoría", isActive: false, sortOrder: 2147483647 },
          update: {},
          select: { id: true },
        });
        if (archive.id === categoryId) return "archive" as const;
        await tx.product.updateMany({ where: { tenantId: tenant.id, categoryId, id: { in: unassigned.map(product => product.id) } }, data: { categoryId: archive.id } });
      }
      for (const product of products) {
        const replacement = product.additionalCategories[0];
        if (!replacement) continue;
        await tx.product.update({ where: { id: product.id }, data: replacement });
        await tx.productCategory.delete({ where: { productId_categoryId: { productId: product.id, categoryId: replacement.categoryId } } });
      }
      await tx.category.delete({ where: { id: categoryId } });
      if (Object.hasOwn(grouping.assignments, categoryId)) {
        delete grouping.assignments[categoryId];
        await savePosGrouping(tx, tenant.id, grouping);
      }
      return true;
    });
    if (!deleted) return NextResponse.json({ error: "Categoría no encontrada" }, { status: 404 });
    if (deleted === "archive") return NextResponse.json({ error: "Asigna una categoría a los productos pendientes antes de eliminar «Sin categoría»." }, { status: 409 });
    after(() => revalidateMenu(tenant.id));
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "No se pudo eliminar la categoría" }, { status: 500 });
  }
}
