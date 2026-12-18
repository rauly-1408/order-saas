import { NextRequest, NextResponse, after } from "next/server";
import { autoTranslateMenu } from "@/app/lib/menuTranslate";
import { revalidateMenu } from "@/app/lib/menuCache";
import { prisma } from "@/app/lib/prisma";
import { denyUnlessTenantAdmin } from "@/app/lib/auth";
import { cleanPosGroupName, POS_GROUP_LIMIT, posGroupNameKey, readPosGrouping } from "@/app/lib/posCategoryGroups";
import { lockPosGrouping, savePosGrouping } from "@/app/lib/posCategoryGroupStore";
import { randomUUID } from "node:crypto";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function getSlug(req: NextRequest): string {
  const parts = new URL(req.url).pathname.split("/");
  const adminIdx = parts.indexOf("admin");
  return parts[adminIdx + 1];
}

export async function GET(req: NextRequest) {
  const tenant = await prisma.tenant.findUnique({ where: { slug: getSlug(req) }, select: { id: true, settings: true } });
  if (!tenant) return NextResponse.json({ error: "Restaurante no encontrado" }, { status: 404 });
  const denied = await denyUnlessTenantAdmin(req, tenant.id);
  if (denied) return denied;
  return NextResponse.json(readPosGrouping(tenant.settings));
}

// POST /api/admin/[tenant]/categories
export async function POST(req: NextRequest) {
  try {
    const slug = getSlug(req);
    const tenant = await prisma.tenant.findUnique({ where: { slug } });
    if (!tenant) return NextResponse.json({ error: "Tenant no encontrado" }, { status: 404 });
    const denied = await denyUnlessTenantAdmin(req, tenant.id);
    if (denied) return denied;
    const body = await req.json();
    if (body?.action === "createGroup") {
      const name = cleanPosGroupName(body.name);
      if (!name) return NextResponse.json({ error: "Escribe el nombre del grupo" }, { status: 400 });
      const result = await prisma.$transaction(async (tx) => {
        const grouping = await lockPosGrouping(tx, tenant.id);
        if (grouping.groups.some((g) => posGroupNameKey(g.name) === posGroupNameKey(name))) return { error: "Ya existe un grupo con ese nombre" };
        if (grouping.groups.length >= POS_GROUP_LIMIT) return { error: `Puedes tener hasta ${POS_GROUP_LIMIT} grupos` };
        const group = { id: `group-${randomUUID()}`, name };
        grouping.groups.push(group);
        await savePosGrouping(tx, tenant.id, grouping);
        return { group, ...grouping };
      });
      return NextResponse.json(result, { status: "error" in result ? 409 : 201 });
    }

    const { name, description, imageUrl, sortOrder, isActive, isFeatured, groupId } = body ?? {};
    if (typeof name !== "string" || !name.trim()) return NextResponse.json({ error: "Escribe el nombre de la categoría" }, { status: 400 });

    // Generate slug from name
    const catSlug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    const unique = catSlug + '-' + Date.now();

    const category = await prisma.$transaction(async (tx) => {
      const grouping = groupId === undefined ? null : await lockPosGrouping(tx, tenant.id);
      if (grouping && !grouping.groups.some((g) => g.id === groupId)) return null;
      const created = await tx.category.create({
        data: {
          tenantId: tenant.id,
          name: name.trim().slice(0, 60),
          slug: unique,
          description: description?.trim() ?? null,
          imageUrl: imageUrl?.trim() ?? null,
          sortOrder: sortOrder ?? 0,
          isActive: isActive ?? true,
          isFeatured: isFeatured ?? false,
        },
      });
      if (grouping) {
        grouping.assignments[created.id] = groupId;
        await savePosGrouping(tx, tenant.id, grouping);
      }
      return created;
    });
    if (!category) return NextResponse.json({ error: "Elige un grupo válido" }, { status: 400 });
    after(() => autoTranslateMenu(tenant.id));
    after(() => revalidateMenu(tenant.id));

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

    const body = await req.json().catch(() => ({})) ?? {};
    if (body.action === "renameGroup") {
      const name = cleanPosGroupName(body.name);
      if (!name) return NextResponse.json({ error: "Escribe el nombre del grupo" }, { status: 400 });
      const result = await prisma.$transaction(async (tx) => {
        const grouping = await lockPosGrouping(tx, tenant.id);
        const group = grouping.groups.find((item) => item.id === body.groupId);
        if (!group) return { error: "Grupo no encontrado", status: 404 };
        if (grouping.groups.some((item) => item.id !== group.id && posGroupNameKey(item.name) === posGroupNameKey(name))) {
          return { error: "Ya existe un grupo con ese nombre", status: 409 };
        }
        group.name = name;
        await savePosGrouping(tx, tenant.id, grouping);
        return { group, ...grouping };
      });
      if ("error" in result) return NextResponse.json({ error: result.error }, { status: result.status });
      return NextResponse.json(result);
    }

    const { ids, categoryId } = body;
    if (!Array.isArray(ids) || !ids.length || ids.some((id) => typeof id !== "string") || new Set(ids).size !== ids.length) {
      return NextResponse.json({ error: "Orden de categorías no válido" }, { status: 400 });
    }

    if (categoryId !== undefined && (typeof categoryId !== "string" || !categoryId)) {
      return NextResponse.json({ error: "Categoría no válida" }, { status: 400 });
    }
    const saved = await prisma.$transaction(async (tx) => {
      if (categoryId !== undefined) {
        const scope = { tenantId: tenant.id, categoryId };
        await lockPosGrouping(tx, tenant.id);
        const [products, additional] = await Promise.all([
          tx.product.findMany({ where: scope, select: { id: true } }),
          tx.productCategory.findMany({ where: { categoryId, category: { tenantId: tenant.id }, product: { tenantId: tenant.id } }, select: { productId: true } }),
        ]);
        const primary = new Set(products.map(product => product.id));
        const owned = new Set([...primary, ...additional.map(link => link.productId)]);
        if (ids.length !== owned.size || ids.some(id => !owned.has(id))) return false;
        await Promise.all(ids.map((id, sortOrder) => primary.has(id)
          ? tx.product.update({ where: { id, ...scope }, data: { sortOrder } })
          : tx.productCategory.update({ where: { productId_categoryId: { productId: id, categoryId } }, data: { sortOrder } }),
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
