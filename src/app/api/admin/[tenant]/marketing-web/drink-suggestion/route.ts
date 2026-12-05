import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/app/lib/prisma";
import { denyUnlessTenantAdmin } from "@/app/lib/auth";
import { readDrinkRule } from "@/app/lib/drinkSuggestion";

export async function PUT(req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  const { tenant: slug } = await params;
  const tenant = await prisma.tenant.findUnique({ where: { slug }, select: { id: true } });
  if (!tenant) return NextResponse.json({ error: "Restaurante no encontrado" }, { status: 404 });
  const denied = await denyUnlessTenantAdmin(req, tenant.id);
  if (denied) return denied;

  const body = await req.json().catch(() => null);
  const rule = readDrinkRule(body?.rule);
  if (typeof body?.storeId !== "string" || (!rule && body.rule !== null)) {
    return NextResponse.json({ error: "Selecciona un local, una categoría y al menos un producto" }, { status: 400 });
  }
  if (rule?.enabled) {
    const eligibleCategories = rule.eligibleCategoryIds ?? [rule.eligibleCategoryId];
    const [category, product] = await Promise.all([
      prisma.category.count({ where: { id: { in: eligibleCategories }, tenantId: tenant.id, isActive: true } }),
      prisma.product.count({ where: { id: { in: rule.productIds ?? [rule.productId] }, tenantId: tenant.id, ...(!rule.productIds && { categoryId: rule.drinkCategoryId }), category: { isActive: true }, isActive: true, isCombo: false } }),
    ]);
    if (category !== eligibleCategories.length || product !== (rule.productIds?.length ?? 1)) return NextResponse.json({ error: "Elige una categoría y productos de la carta activa de este restaurante" }, { status: 400 });
  }
  const store = await prisma.store.updateMany({
    where: { id: body.storeId, tenantId: tenant.id },
    data: { drinkSuggestion: rule ?? undefined, ...(rule === null && { drinkSuggestion: { enabled: false } }) },
  });
  return store.count ? NextResponse.json({ ok: true }) : NextResponse.json({ error: "Local no encontrado" }, { status: 404 });
}
