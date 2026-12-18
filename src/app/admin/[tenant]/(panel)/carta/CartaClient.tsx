"use client";
import { afterCommit } from "@/app/lib/afterCommit";
import { uniqueProducts } from "@/app/lib/productCategoryOrder";
import { ChevronDown } from "lucide-react";
import { defaultPosGroup, resolvePosGroup, type PosGrouping } from "@/app/lib/posCategoryGroups";
import { ActionMenu } from "@/app/components/AnchoredMenu";
import NoraSelect from "@/app/components/NoraSelect";

import { ask } from "@/app/lib/dialog";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import ImagePicker from "../archivos/ImagePicker";
import DeliveryItemFields, { parseEurosOrNull, type DeliveryItem } from "./DeliveryItemFields";
import { readPanelCache, writePanelCache } from "../panelCache";
import DietBadges from "@/app/pedir/[tenant]/DietBadges";
import { AllergenIcon } from "@/app/pedir/[tenant]/FoodIcons";
import { ALLERGENS } from "@/app/lib/costs";
import type { DietTag } from "@/app/lib/diet";

// Carta → Productos: lista por categorías con tarjetas que se tocan para
// editar (en el móvil también, sin tabla que se salga de la pantalla). Cada
// tarjeta deja a mano lo del día a día: «En la carta» (se ve o no en la
// tienda) y «Agotado» (se ve pero no se puede pedir). La edición se abre en una
// hoja encima, esté donde esté el producto.

type Product = {
  categoryIds?: string[];
  id: string;
  name: string;
  description: string | null;
  basePriceCents: number;
  onlinePriceCents?: number | null;
  imageUrl: string | null;
  isActive: boolean;
  isAvailable: boolean;
  isFeatured: boolean;
  dietTags?: DietTag[];
  allergens?: string[];
  sortOrder: number;
};
type Category = { id: string; name: string; slug?: string; products: Product[] };
type FormData = { name: string; description: string; price: string; webPrice: string; imageUrl: string; isActive: boolean; isAvailable: boolean; isFeatured: boolean; dietTags: DietTag[]; allergens: string[]; categoryIds: string[] };

const fmt = new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR" });
const toEuros = (c: number) => fmt.format(c / 100);
// «12,50» o «12.5» → 1250 céntimos; null si no es un precio válido.
function parsePrice(v: string): number | null {
  const s = v.trim().replace(/\s|€/g, "").replace(",", ".");
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  return Math.round(Number(s) * 100);
}
const priceText = (c: number) => (c / 100).toFixed(2).replace(".", ",");

export function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={(e) => {
        e.stopPropagation();
        onChange(!checked);
      }}
      className={`relative h-6 w-10 shrink-0 rounded-full transition-colors ${checked ? "bg-[var(--p-brand)]" : "bg-black/15"}`}
    >
      <span className={`absolute top-1 h-4 w-4 rounded-full bg-white shadow transition-all ${checked ? "left-5" : "left-1"}`} />
    </button>
  );
}

export default function CartaClient({ tenant, onEditOptions }: {
  tenant: string;
  embedded?: boolean;
  onEditOptions?: (product: { id: string; name: string }) => void;
}) {
  const cacheKey = `carta:${tenant}`;
  const [order, setOrder] = useState<{ ids: string[]; categoryId?: string } | null>(null);
  const [savingOrder, setSavingOrder] = useState(false);
  const draggedItem = useRef<string | null>(null);
  const [categories, setCategories] = useState<Category[]>(() => readPanelCache<Category[]>(cacheKey) ?? []);
  const [loading, setLoading] = useState(() => readPanelCache(cacheKey) === undefined);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState<{ product: Product | null; form: FormData } | null>(null); // product null = nuevo
  // «¿Dónde se vende?»: el plato en cada carta delivery (null = cargando o sin cartas).
  const [delivery, setDelivery] = useState<(DeliveryItem & { priceText?: string })[] | null>(null);
  const loadDelivery = useCallback(async (productId: string | null) => {
    setDelivery(null);
    try {
      if (productId) {
        const r = await fetch(`/api/admin/${tenant}/products/${productId}/cartas`, { cache: "no-store" });
        if (r.ok) setDelivery(((await r.json()) as { lists: DeliveryItem[] }).lists);
      } else {
        const r = await fetch(`/api/admin/${tenant}/cartas-delivery`, { cache: "no-store" });
        // Producto nuevo: no va a ninguna carta delivery hasta que la marques.
        if (r.ok) setDelivery(((await r.json()) as { lists: { id: string; name: string; channels: string[] }[] }).lists.map((l) => ({ id: l.id, name: l.name, channels: l.channels, offered: false, priceCents: null, description: "", imageUrl: "" })));
      }
    } catch {
      setDelivery([]);
    }
  }, [tenant, setDelivery]);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const [addingCategory, setAddingCategory] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState("");
  const [grouping, setGrouping] = useState<PosGrouping | null>(null);
  const [newCategoryGroup, setNewCategoryGroup] = useState("");
  const [showGroups, setShowGroups] = useState(false);
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const [newGroupName, setNewGroupName] = useState("");
  const [groupBusy, setGroupBusy] = useState(false);
  const [creatingGroup, setCreatingGroup] = useState(false);
  const [creatingCategory, setCreatingCategory] = useState(false);
  const [categoryToDelete, setCategoryToDelete] = useState<Category | null>(null);
  const [deleteConfirmation, setDeleteConfirmation] = useState("");
  const [busy, setBusy] = useState<string | null>(null); // producto con un cambio rápido en curso
  const [portal, setPortal] = useState<HTMLElement | null>(null);
  useEffect(() => {
    return afterCommit(() => {
      setPortal((document.querySelector(".panel") as HTMLElement | null) ?? document.body);
    });
  }, []);
  // Categorías plegadas (se recuerdan en este dispositivo). Al principio todas
  // menos la primera, que queda abierta para que se vea cómo funcionan.
  const collapsedKey = `carta-plegadas:${tenant}`;
  const [collapsed, setCollapsed] = useState<Set<string> | null>(null);
  useEffect(() => {
    if (collapsed !== null || categories.length === 0) return;
    return afterCommit(() => {
      try {
        const saved = localStorage.getItem(collapsedKey);
        if (saved) return setCollapsed(new Set(JSON.parse(saved) as string[]));
      } catch {}
      setCollapsed(new Set(categories.slice(1).map((c) => c.id)));
    });
  }, [categories, collapsed, collapsedKey]);
  const setCollapsedAndSave = (next: Set<string>) => {
    setCollapsed(next);
    try {
      localStorage.setItem(collapsedKey, JSON.stringify([...next]));
    } catch {}
  };
  const toggle = (id: string) => {
    const next = new Set(collapsed ?? []);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setCollapsedAndSave(next);
  };
  const expand = (id: string) => {
    if (!collapsed?.has(id)) return;
    const next = new Set(collapsed);
    next.delete(id);
    setCollapsedAndSave(next);
  };

  const fetchData = useCallback(async () => {
    try {
      const res = await fetch(`/api/admin/${tenant}`, { cache: "no-store" });
      if (!res.ok) throw new Error(String(res.status));
      const data = await res.json();
      setCategories(data.categories ?? []);
      writePanelCache(cacheKey, data.categories ?? []);
      return true;
    } catch {
      setMsg({ ok: false, text: "No se pudo cargar la carta. Revisa la conexión." });
      return false;
    } finally {
      setLoading(false);
    }
  }, [tenant, cacheKey]);
  useEffect(() => {
    return afterCommit(fetchData);
  }, [fetchData]);

  const flash = (ok: boolean, text: string) => {
    setMsg({ ok, text });
    if (ok) setTimeout(() => setMsg((m) => (m?.text === text ? null : m)), 3000);
  };

  const groupApi = `/api/admin/${tenant}/categories`;
  const loadGroups = useCallback(async () => {
    const res = await fetch(groupApi, { cache: "no-store" });
    if (!res.ok) throw new Error("No se pudieron cargar los grupos del TPV");
    return await res.json() as PosGrouping;
  }, [groupApi]);
  const groupLoadError = () => setMsg({ ok: false, text: "No se pudieron cargar los grupos del TPV. Vuelve a abrir la opción para reintentar." });
  useEffect(() => {
    let alive = true;
    void loadGroups()
      .then((data) => { if (alive) setGrouping(data); })
      .catch(() => { if (alive) groupLoadError(); });
    return () => { alive = false; };
  }, [loadGroups]);

  async function saveGroup() {
    if (!newGroupName.trim() || groupBusy) return;
    setGroupBusy(true);
    try {
      const res = await fetch(groupApi, {
        method: editingGroupId ? "PATCH" : "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: editingGroupId ? "renameGroup" : "createGroup", groupId: editingGroupId, name: newGroupName }),
      });
      const result = await res.json();
      if (!res.ok) throw new Error(result.error ?? "No se pudo guardar el grupo");
      setGrouping({ groups: result.groups, assignments: result.assignments });
      setEditingGroupId(null);
      setCreatingGroup(false);
      setNewGroupName("");
      if (addingCategory && !editingGroupId) setNewCategoryGroup(result.group.id);
      flash(true, `Grupo «${result.group.name}» ${editingGroupId ? "actualizado" : "creado"}`);
    } catch (e) {
      flash(false, e instanceof Error ? e.message : "No se pudo guardar el grupo");
    } finally { setGroupBusy(false); }
  }

  async function assignGroup(categoryId: string, groupId: string) {
    if (groupBusy) return;
    setGroupBusy(true);
    try {
      const res = await fetch(`${groupApi}/${encodeURIComponent(categoryId)}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "assignGroup", groupId }),
      });
      if (!res.ok) throw new Error((await res.json()).error ?? "No se pudo guardar el grupo");
      setGrouping((prev) => prev ? { ...prev, assignments: { ...prev.assignments, [categoryId]: groupId } } : prev);
      flash(true, "Grupo de la categoría guardado");
    } catch (e) {
      flash(false, e instanceof Error ? e.message : "No se pudo guardar el grupo");
    } finally { setGroupBusy(false); }
  }

  function openEdit(p: Product, categoryId: string) {
    setFormError("");
    expand(categoryId);
    loadDelivery(p.id);
    setEditing({ product: p, form: { name: p.name, description: p.description ?? "", price: priceText(p.basePriceCents), webPrice: p.onlinePriceCents != null ? priceText(p.onlinePriceCents) : "", imageUrl: p.imageUrl ?? "", isActive: p.isActive, isAvailable: p.isAvailable, isFeatured: p.isFeatured, dietTags: p.dietTags ?? [], allergens: p.allergens ?? [], categoryIds: p.categoryIds ?? [categoryId] } });
  }
  function openNew(categoryId: string) {
    setFormError("");
    expand(categoryId);
    loadDelivery(null);
    setEditing({ product: null, form: { name: "", description: "", price: "", webPrice: "", imageUrl: "", isActive: true, isAvailable: true, isFeatured: false, dietTags: [], allergens: [], categoryIds: [categoryId] } });
  }

  async function save() {
    if (!editing) return;
    const f = editing.form;
    const cents = parsePrice(f.price);
    if (!f.name.trim()) return setFormError("Ponle un nombre al producto.");
    if (cents == null) return setFormError("Escribe el precio en euros, por ejemplo 12,50.");
    // Precio en la web: vacío = el mismo que en el local.
    const webCents = f.webPrice.trim() ? parsePrice(f.webPrice) : null;
    if (f.webPrice.trim() && webCents == null) return setFormError("Escribe el precio de la web en euros, por ejemplo 13,50, o déjalo vacío.");
    const badCarta = delivery?.find((d) => d.offered && d.priceText && parseEurosOrNull(d.priceText) === "bad");
    if (badCarta) return setFormError(`Escribe el precio de «${badCarta.name}» en euros, por ejemplo 13,50, o déjalo vacío.`);
    if (!f.categoryIds.length) return setFormError("Selecciona al menos una categoría.");
    const original = editing.product?.categoryIds ?? categories.filter(c => c.products.some(p => p.id === editing.product?.id)).map(c => c.id);
    const changed = original.length !== f.categoryIds.length || original.some(id => !f.categoryIds.includes(id));
    if (changed && (editing.product || f.categoryIds.length > 1)) {
      const selectedNames = categories.filter(c => f.categoryIds.includes(c.id)).map(c => c.name);
      const removedNames = categories.filter(c => original.includes(c.id) && !f.categoryIds.includes(c.id)).map(c => c.name);
      const removal = removedNames.length ? ` ¿Confirmas quitarlo de «${removedNames.join("», «")}»?` : "";
      if (!(await ask(`¿Quieres que «${f.name.trim()}» aparezca en «${selectedNames.join("», «")}»?${removal}`, { confirm: "Confirmar categorías" }))) return;
    }
    setSaving(true);
    setFormError("");
    try {
      const payload = { name: f.name.trim(), description: f.description, basePriceCents: cents, onlinePriceCents: webCents === cents ? null : webCents, imageUrl: f.imageUrl, isActive: f.isActive, isAvailable: f.isAvailable, isFeatured: f.isFeatured, dietTags: f.dietTags, allergens: f.allergens, categoryId: editing.product ? undefined : f.categoryIds[0], categoryIds: !editing.product || changed ? f.categoryIds : undefined };
      const url = editing.product ? `/api/admin/${tenant}/products/${editing.product.id}` : `/api/admin/${tenant}/products`;
      const res = await fetch(url, { method: editing.product ? "PATCH" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      const j = (await res.json().catch(() => ({}))) as { error?: string; product?: { id: string } };
      if (!res.ok) throw new Error(j.error ?? "No se pudo guardar");
      // En qué cartas delivery se vende, con su precio, foto y descripción.
      const productId = editing.product?.id ?? j.product?.id;
      if (productId && delivery?.length) {
        const r2 = await fetch(`/api/admin/${tenant}/products/${productId}/cartas`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ lists: delivery.map((d) => ({ id: d.id, offered: d.offered, priceCents: d.priceCents, description: d.description, imageUrl: d.imageUrl })) }) });
        if (!r2.ok) throw new Error(((await r2.json().catch(() => ({}))) as { error?: string }).error ?? "El plato se guardó, pero no sus cartas delivery");
      }
      flash(true, editing.product ? `«${payload.name}» guardado` : `«${payload.name}» añadido a la carta`);
      setEditing(null);
      fetchData();
    } catch (e) {
      setFormError(e instanceof Error ? e.message : "No se pudo guardar");
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    const p = editing?.product;
    if (!p || !(await ask(`¿Eliminar «${p.name}» de la carta? No se puede deshacer.`))) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/admin/${tenant}/products/${p.id}`, { method: "DELETE" });
      if (!res.ok) throw new Error();
      flash(true, `«${p.name}» eliminado`);
      setEditing(null);
      fetchData();
    } catch {
      setFormError("No se pudo eliminar");
    } finally {
      setSaving(false);
    }
  }

  // Cambio rápido desde la tarjeta (en la carta / agotado), con respuesta al momento.
  async function quick(p: Product, patch: Partial<Pick<Product, "isActive" | "isAvailable">>) {
    setBusy(p.id);
    setCategories((cs) => cs.map((c) => ({ ...c, products: c.products.map((x) => (x.id === p.id ? { ...x, ...patch } : x)) })));
    try {
      const res = await fetch(`/api/admin/${tenant}/products/${p.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(patch) });
      if (!res.ok) throw new Error();
      if (patch.isAvailable !== undefined) flash(true, patch.isAvailable ? `«${p.name}» vuelve a estar disponible` : `«${p.name}» marcado como agotado`);
      if (patch.isActive !== undefined) flash(true, patch.isActive ? `«${p.name}» ya se ve en la tienda` : `«${p.name}» oculto en la tienda`);
    } catch {
      flash(false, "No se pudo guardar el cambio");
    } finally {
      setBusy(null);
      fetchData();
    }
  }

  async function renameCategory() {
    if (!renaming) return;
    const name = renaming.name.trim();
    const current = categories.find((c) => c.id === renaming.id)?.name;
    setRenaming(null);
    if (!name || name === current) return;
    const res = await fetch(`/api/admin/${tenant}/categories/${renaming.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name }) });
    if (!res.ok) return flash(false, "No se pudo cambiar el nombre de la categoría");
    flash(true, `Categoría renombrada a «${name}»`);
    fetchData();
  }

  async function deleteCategory() {
    const category = categoryToDelete;
    if (!category || deleteConfirmation.trim().toLowerCase() !== "eliminar") return;
    setBusy("category:" + category.id);
    try {
      const res = await fetch(`/api/admin/${tenant}/categories/${category.id}`, { method: "DELETE" });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error ?? "No se pudo eliminar la categoría");
      setCollapsed((current) => { if (!current) return current; const next = new Set(current); next.delete(category.id); return next; });
      setCategoryToDelete(null);
      setDeleteConfirmation("");
      flash(true, `Categoría «${category.name}» eliminada`);
      await fetchData();
    } catch (e) {
      flash(false, e instanceof Error ? e.message : "No se pudo eliminar la categoría");
    } finally {
      setBusy(null);
    }
  }

  async function createCategory() {
    const name = newCategoryName.trim();
    if (!name) return flash(false, "Escribe el nombre de la categoría.");
    if (!grouping || creatingCategory) return;
    setCreatingCategory(true);
    try {
      const res = await fetch(`/api/admin/${tenant}/categories`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, sortOrder: categories.length, groupId: newCategoryGroup || defaultPosGroup({ id: "", name }).id }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error ?? "No se pudo crear la categoría");
      setNewCategoryName("");
      setAddingCategory(false);
      setNewCategoryGroup("");
      void loadGroups().then(setGrouping).catch(groupLoadError);
      flash(true, `Categoría «${name}» creada`);
      await fetchData();
    } catch (e) {
      flash(false, e instanceof Error ? e.message : "No se pudo crear la categoría");
    } finally {
      setCreatingCategory(false);
    }
  }
  const q = search.trim().toLowerCase();
  const allProducts = uniqueProducts(categories.flatMap(c => c.products.map(p => ({ ...p, _cat: c }))));
  const groups = q
    ? [{ id: "search", name: `Resultados para «${search.trim()}»`, products: allProducts.filter(p => p.name.toLowerCase().includes(q)) }]
    : categories.map((c) => ({ id: c.id, name: c.name, products: c.products.map((p) => ({ ...p, _cat: c })) }));
  const total = allProducts.length;
  const allCollapsed = categories.length > 0 && categories.every((c) => collapsed?.has(c.id));
  const soldOut = allProducts.filter(p => !p.isAvailable).length;

  const f = editing?.form;
  function moveItem(id: string, target: string) {
    if (id === target) return;
    setOrder((current) => {
      if (!current) return current;
      const to = current.ids.indexOf(target);
      if (to < 0 || !current.ids.includes(id)) return current;
      const ids = current.ids.filter((value) => value !== id);
      ids.splice(to, 0, id);
      return { ...current, ids };
    });
  }

  async function saveOrder() {
    if (!order || savingOrder) return;
    setSavingOrder(true);
    try {
      const response = await fetch(`/api/admin/${tenant}/categories`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(order),
      });
      if (!response.ok) {
        const { error } = await response.json();
        throw new Error(error);
      }
      const refreshed = await fetchData();
      setOrder(null);
      if (refreshed) flash(true, order.categoryId ? "Orden de productos guardado" : "Orden de categorías guardado");
      else flash(false, "Orden guardado. Recarga la carta para ver los cambios.");
    } catch (error) {
      flash(false, error instanceof Error ? error.message : "No se pudo guardar el orden");
    } finally {
      setSavingOrder(false);
    }
  }

  const setF = (patch: Partial<FormData>) => editing && setEditing({ ...editing, form: { ...editing.form, ...patch } });
  const input = "mt-1 w-full rounded-xl border border-[var(--p-line)] bg-transparent px-3 py-2.5 text-[15px] outline-none focus:border-[var(--p-brand)]";

  const orderItems = order?.categoryId ? categories.find((category) => category.id === order.categoryId)?.products ?? [] : categories;
  const orderEditor = order && (
        <section aria-label={order.categoryId ? "Ordenar productos" : "Ordenar categorías"} className="mt-3 rounded-2xl border border-[var(--p-line)] bg-[var(--p-surface)] p-3">
          <p className="mb-2 text-sm text-[var(--p-muted)]">Arrastra desde el asa o usa las flechas.</p>
          <ol className="divide-y divide-[var(--p-line)]"
            onPointerMove={(event) => {
              const id = draggedItem.current;
              if (!id || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
              const target = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>("[data-category-order]");
              if (target?.dataset.categoryOrder) moveItem(id, target.dataset.categoryOrder);
            }}
            onLostPointerCapture={() => { draggedItem.current = null; }}>
            {order.ids.map((id, index) => {
              const item = orderItems.find((item) => item.id === id);
              if (!item) return null;
              return (
                <li key={id} data-category-order={id} className="flex items-center gap-2 py-1">
                  <button type="button" disabled={savingOrder} aria-label={`Arrastrar ${item.name}`}
                    onPointerDown={(event) => {
                      if (event.button !== 0 || !event.isPrimary) return;
                      draggedItem.current = id;
                      event.currentTarget.closest("ol")?.setPointerCapture(event.pointerId);
                    }}
                    className="grid size-11 shrink-0 touch-none cursor-grab place-items-center rounded-lg text-lg active:cursor-grabbing">⠿</button>
                  <span className="min-w-0 flex-1 break-words text-sm font-semibold">{item.name}</span>
                  <button type="button" aria-label={`Subir ${item.name}`} disabled={savingOrder || index === 0} onClick={() => moveItem(id, order.ids[index - 1])} className="size-11 shrink-0 rounded-lg disabled:opacity-30">↑</button>
                  <button type="button" aria-label={`Bajar ${item.name}`} disabled={savingOrder || index === order.ids.length - 1} onClick={() => moveItem(id, order.ids[index + 1])} className="size-11 shrink-0 rounded-lg disabled:opacity-30">↓</button>
                </li>
              );
            })}
          </ol>
          <div className="mt-2 flex flex-wrap justify-end gap-2">
            <button type="button" disabled={savingOrder} onClick={() => setOrder(null)} className="min-h-11 rounded-full border border-[var(--p-line)] px-4 text-sm font-semibold">Cancelar</button>
            <button type="button" disabled={savingOrder} onClick={() => void saveOrder()} className="min-h-11 rounded-full bg-[var(--p-brand)] px-4 text-sm font-semibold text-white">{savingOrder ? "Guardando…" : "Guardar orden"}</button>
          </div>
        </section>
  );

  return (
    <div>
      {/* Barra: buscar y añadir, siempre arriba */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar producto…" aria-label="Buscar producto" disabled={Boolean(order)} className="min-w-0 flex-1 rounded-full border border-[var(--p-line)] bg-[var(--p-surface)] px-4 py-2.5 text-sm outline-none focus:border-[var(--p-brand)]" />
        <div className="flex shrink-0 flex-col gap-2 sm:flex-row">
          <button type="button" onClick={() => categories[0] && openNew(categories[0].id)} disabled={!categories.length} className="p-press min-h-11 rounded-full bg-[var(--p-brand)] px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
            + Añadir producto
          </button>
          <button type="button" disabled={Boolean(order)} onClick={() => { setAddingCategory((v) => !v); setNewCategoryName(""); setNewCategoryGroup(""); if (!grouping) void loadGroups().then(setGrouping).catch(groupLoadError); }} className="p-press min-h-11 rounded-full border border-[var(--p-line)] bg-[var(--p-surface)] px-5 py-2.5 text-sm font-semibold text-[var(--p-brand)] hover:bg-[var(--p-brand-soft)]">
            + Añadir categoría
          </button>
          <button type="button" disabled={Boolean(order)} aria-expanded={showGroups} onClick={() => { setShowGroups(v => !v); if (!grouping) void loadGroups().then(setGrouping).catch(groupLoadError); }} className="p-press min-h-11 rounded-full border border-[var(--p-line)] bg-[var(--p-surface)] px-5 py-2.5 text-sm font-semibold text-[var(--p-brand)] hover:bg-[var(--p-brand-soft)]">
            Gestionar grupos del TPV
          </button>
        </div>
      </div>
      {categories.length > 1 && !order && (
        <button type="button" onClick={() => { setAddingCategory(false); setOrder({ ids: categories.map((c) => c.id) }); }} className="mt-2 min-h-11 rounded-full border border-[var(--p-line)] bg-[var(--p-surface)] px-4 text-sm font-semibold">
          Ordenar categorías
        </button>
      )}
      {order && !order.categoryId && orderEditor}
      {showGroups && !order && (
        <section aria-label="Grupos del TPV" className="mt-3 space-y-3 rounded-2xl border border-[var(--p-line)] bg-[var(--p-surface)] p-3 sm:p-4">
          <h2 className="font-semibold">Grupos del TPV</h2>
          <ul className="divide-y divide-[var(--p-line)]">
            {grouping?.groups.map(group => (
              <li key={group.id} className="flex items-center justify-between gap-2">
                <span className="min-w-0 wrap-anywhere text-sm">{group.name}</span>
                <button type="button" aria-label={`Editar ${group.name}`} disabled={groupBusy} onClick={() => { setCreatingGroup(false); setEditingGroupId(group.id); setNewGroupName(group.name); }}
                  className="min-h-11 shrink-0 rounded-lg px-3 text-sm font-semibold text-[var(--p-brand)] hover:bg-[var(--p-brand-soft)]">Editar</button>
              </li>
            ))}
          </ul>
          {creatingGroup || editingGroupId ? (
            <form onSubmit={event => { event.preventDefault(); void saveGroup(); }} className="flex flex-col gap-2 border-t border-[var(--p-line)] pt-3 sm:flex-row sm:items-end">
              <label className="min-w-0 flex-1 text-sm font-medium">{editingGroupId ? "Editar nombre del grupo" : "Nombre del nuevo grupo"}
                <input key={editingGroupId ?? "new"} autoFocus maxLength={40} value={newGroupName} onChange={e => setNewGroupName(e.target.value)}
                  className="mt-1 min-h-11 w-full rounded-xl px-3" />
              </label>
              <div className="flex justify-end gap-2">
                <button type="button" disabled={groupBusy} onClick={() => { setEditingGroupId(null); setCreatingGroup(false); setNewGroupName(""); }} className="min-h-11 rounded-xl border border-[var(--p-line)] px-4 text-sm">Cancelar</button>
                <button type="submit" disabled={!grouping || !newGroupName.trim() || groupBusy} className="min-h-11 rounded-xl bg-[var(--p-brand)] px-4 text-sm font-semibold text-white disabled:opacity-50">{editingGroupId ? "Guardar nombre" : "Crear grupo"}</button>
              </div>
            </form>
          ) : (
            <button type="button" disabled={!grouping || groupBusy} onClick={() => { setNewGroupName(""); setCreatingGroup(true); }}
              className="min-h-11 rounded-xl bg-[var(--p-brand-soft)] px-4 text-sm font-semibold text-[var(--p-brand)] disabled:opacity-50">
              + CREAR NUEVO GRUPO
            </button>
          )}
        </section>
      )}
      {addingCategory && (
        <div className="mt-3 flex flex-col gap-2 rounded-2xl border border-[var(--p-line)] bg-[var(--p-surface)] p-3 sm:flex-row sm:flex-wrap sm:items-end">
          <input autoFocus value={newCategoryName} onChange={(e) => setNewCategoryName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") createCategory(); if (e.key === "Escape") setAddingCategory(false); }} placeholder="Nombre de la nueva categoría" aria-label="Nombre de la nueva categoría" maxLength={60} className="min-w-0 flex-1 rounded-xl border border-[var(--p-line)] bg-transparent px-3 py-2.5 text-sm outline-none focus:border-[var(--p-brand)]" />
          <label className="min-w-40 flex-1 text-sm font-medium">Grupo del TPV
            <NoraSelect value={newCategoryGroup || defaultPosGroup({ id: "", name: newCategoryName }).id}
              onChange={(e) => setNewCategoryGroup(e.target.value)} aria-label="Grupo del TPV para la nueva categoría" disabled={!grouping} className="mt-1 rounded-xl border border-[var(--p-line)] bg-[var(--p-bg)] px-3 py-2">
              {(grouping?.groups ?? []).map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}
            </NoraSelect>
          </label>
          <div className="flex shrink-0 flex-wrap gap-2 sm:flex-nowrap">
            <button type="button" onClick={() => setAddingCategory(false)} disabled={creatingCategory} className="min-h-10 flex-1 whitespace-nowrap rounded-full border border-[var(--p-line)] px-4 text-sm font-medium disabled:opacity-50">Cancelar</button>
            <button type="button" onClick={createCategory} disabled={creatingCategory || !grouping || !newCategoryName.trim()} className="p-press min-h-10 flex-1 whitespace-nowrap rounded-full bg-[var(--p-brand)] px-5 text-sm font-semibold text-white disabled:opacity-50">{creatingCategory ? "Creando…" : "Crear categoría"}</button>
          </div>
        </div>
      )}
      <p className="mt-2 flex flex-wrap items-center gap-x-3 text-xs text-[var(--p-muted)]">
        <span>
          {total} productos{soldOut > 0 && ` · ${soldOut} ${soldOut === 1 ? "agotado" : "agotados"}`} · toca un producto para editarlo
        </span>
        {!q && categories.length > 1 && (
          <button type="button" onClick={() => setCollapsedAndSave(allCollapsed ? new Set() : new Set(categories.map((c) => c.id)))} className="font-medium text-[var(--p-brand)] hover:underline">
            {allCollapsed ? "Desplegar todo" : "Plegar todo"}
          </button>
        )}
      </p>

      {msg && (
        <p className={`mt-3 rounded-xl px-4 py-2.5 text-sm ${msg.ok ? "bg-emerald-50 text-emerald-800" : "bg-[var(--p-accent-soft)] text-[var(--p-accent)]"}`} role="status">
          {msg.text}
        </p>
      )}

      {loading ? (
        <p className="py-12 text-center text-sm text-[var(--p-muted)]">Cargando la carta…</p>
      ) : (
        <div className="mt-4 space-y-2">
          {groups.map((g) => {
            const isCollapsed = !q && !!collapsed?.has(g.id);
            const category = !q ? categories.find((c) => c.id === g.id) : undefined;
            const currentGroup = category && grouping ? resolvePosGroup(category, grouping) : undefined;
            const stats = { soldOut: g.products.filter((p) => !p.isAvailable).length, hidden: g.products.filter((p) => !p.isActive).length };
            const peek = g.products.slice(0, 3); // miniaturas de la cabecera plegada
            return (
            <section key={g.id} aria-label={g.name} className="group/cat rounded-2xl bg-[var(--p-surface)] shadow-[0_1px_2px_rgba(0,0,0,0.04)] transition-shadow hover:shadow-[0_6px_18px_-8px_rgba(0,0,0,0.18)]">
              <div className={`flex min-h-14 items-center gap-2 px-3 py-2 sm:px-4 ${isCollapsed ? "" : "border-b border-[var(--p-line)]"}`}>
                {renaming?.id === g.id ? (
                  <input
                    autoFocus
                    value={renaming.name}
                    onChange={(e) => setRenaming({ id: g.id, name: e.target.value })}
                    onBlur={renameCategory}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") renameCategory();
                      if (e.key === "Escape") setRenaming(null);
                    }}
                    aria-label="Nuevo nombre de la categoría"
                    className="min-w-0 flex-1 rounded-lg border border-[var(--p-brand)] px-3 py-1.5 text-[15px] font-semibold"
                  />
                ) : q ? (
                  <h2 className="min-w-0 flex-1 break-words text-[15px] font-semibold">
                    {g.name} <span className="ml-1.5 rounded-full bg-black/[0.06] px-2 py-0.5 text-xs font-semibold text-[var(--p-muted)]">{g.products.length}</span>
                  </h2>
                ) : (
                  <button
                    type="button"
                    onClick={() => toggle(g.id)}
                    aria-expanded={!isCollapsed}
                    aria-controls={`cat-${g.id}`}
                    className="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-xl py-1 text-left sm:min-h-0 sm:gap-3 sm:pr-2"
                  >
                    <span aria-hidden className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-black/[0.05] text-lg leading-none text-[var(--p-muted)] transition-transform duration-150 group-hover/cat:bg-black/[0.08] ${isCollapsed ? "" : "rotate-90"}`}>
                      ›
                    </span>
                    <h2 className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-[15px] font-semibold">
                      <span className="min-w-0 [overflow-wrap:anywhere]">{g.name}</span>
                      <span className="shrink-0 rounded-full bg-black/[0.06] px-2 py-0.5 text-xs font-semibold text-[var(--p-muted)]">{g.products.length}</span>
                      {stats.soldOut > 0 && <span className="shrink-0 whitespace-nowrap rounded-full bg-[var(--p-accent-soft)] px-2 py-0.5 text-xs font-semibold text-[var(--p-accent)]">{stats.soldOut}<span className="sr-only sm:not-sr-only"> {stats.soldOut === 1 ? "agotado" : "agotados"}</span></span>}
                      {stats.hidden > 0 && <span className="hidden shrink-0 whitespace-nowrap rounded-full bg-black/[0.06] px-2 py-0.5 text-xs font-semibold text-[var(--p-muted)] sm:inline">{stats.hidden} {stats.hidden === 1 ? "oculto" : "ocultos"}</span>}
                    </h2>
                    {/* Plegada: una pista de lo que hay dentro */}
                    {isCollapsed && peek.length > 0 && (
                      <span aria-hidden className="ml-auto hidden shrink-0 -space-x-2 sm:flex">
                        {peek.map((p) =>
                          p.imageUrl ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img key={p.id} src={p.imageUrl} alt="" className="h-7 w-7 rounded-full object-cover ring-2 ring-[var(--p-surface)]" />
                          ) : (
                            <span key={p.id} className="flex h-7 w-7 items-center justify-center rounded-full bg-[var(--p-brand-soft)] text-[11px] font-semibold text-[var(--p-brand)] ring-2 ring-[var(--p-surface)]">
                              {p.name.charAt(0).toUpperCase()}
                            </span>
                          )
                        )}
                      </span>
                    )}
                  </button>
                )}
                {currentGroup && grouping && !order && renaming?.id !== g.id && (
                  <span className="relative shrink-0 rounded-full bg-[var(--p-brand-soft)] text-[var(--p-brand)]">
                    <select aria-label={`Cambiar grupo de ${g.name}`} value={currentGroup.id} disabled={groupBusy}
                      onChange={event => void assignGroup(g.id, event.target.value)}
                      className="min-h-11 max-w-28 cursor-pointer appearance-none truncate rounded-full! bg-transparent! pl-3 pr-7 text-xs font-light disabled:opacity-50 sm:max-w-44 [@media(pointer:coarse)]:text-sm!">
                      {grouping.groups.map(group => <option key={group.id} value={group.id}>{group.name}</option>)}
                    </select>
                    <ChevronDown aria-hidden="true" size={14} className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2" />
                  </span>
                )}
                {!q && renaming?.id !== g.id && (
                  <>
                    <div className="shrink-0 sm:hidden">
                      <ActionMenu label={`Acciones de ${g.name}`} width={176} button={<span aria-hidden>⋯</span>}
                        className="grid size-11 place-items-center rounded-full text-xl text-[var(--p-ink)] hover:bg-black/[0.05]">
                        {close => <>
                          <button type="button" className="block min-h-11 w-full rounded-lg px-3 text-left text-sm font-medium hover:bg-black/[0.05]" onClick={() => {
                            close();
                            openNew(g.id);
                          }}>Añadir producto</button>
                          <button type="button" className="block min-h-11 w-full rounded-lg px-3 text-left text-sm font-medium hover:bg-black/[0.05]" onClick={() => {
                            close();
                            setRenaming({ id: g.id, name: g.name });
                          }}>Renombrar</button>
                          <button type="button" disabled={busy === `category:${g.id}`} className="block min-h-11 w-full rounded-lg px-3 text-left text-sm font-medium text-[var(--p-accent)] hover:bg-[var(--p-accent-soft)] disabled:opacity-40" onClick={() => {
                            close();
                            setCategoryToDelete(categories.find(c => c.id === g.id)!);
                            setDeleteConfirmation("");
                          }}>Eliminar categoría</button>
                        </>}
                      </ActionMenu>
                    </div>
                    <div className="hidden shrink-0 items-center gap-2 sm:flex">
                      <button type="button" onClick={() => setRenaming({ id: g.id, name: g.name })} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-sm text-[var(--p-muted)] transition-opacity hover:bg-black/[0.05] hover:text-[var(--p-ink)] focus:opacity-100 sm:h-8 sm:w-8 sm:opacity-0 sm:group-hover/cat:opacity-100" title="Cambiar el nombre de la categoría" aria-label={`Renombrar ${g.name}`}>
                        ✎
                      </button>
                      <button type="button" onClick={() => { setCategoryToDelete(categories.find((c) => c.id === g.id)!); setDeleteConfirmation(""); }} disabled={busy === `category:${g.id}`} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[var(--p-accent)] transition-colors hover:bg-[var(--p-accent-soft)] disabled:opacity-40 focus:opacity-100 sm:h-8 sm:w-8 sm:opacity-0 sm:group-hover/cat:opacity-100" title="Eliminar categoría" aria-label={`Eliminar categoría ${g.name}`}>
                        <svg aria-hidden="true" viewBox="0 0 24 24" className="h-[17px] w-[17px]" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 6h18M8 6V4h8v2m3 0-.8 14H5.8L5 6m4 4v6m6-6v6"/></svg>
                      </button>
                      <button type="button" onClick={() => openNew(g.id)} className="min-h-11 shrink-0 whitespace-nowrap rounded-full border border-[var(--p-line)] px-3 py-1.5 text-xs font-semibold text-[var(--p-brand)] sm:min-h-0 hover:border-transparent hover:bg-[var(--p-brand-soft)]" aria-label={`Añadir producto en ${g.name}`}>
                        + Añadir
                      </button>
                    </div>
                  </>
                )}
              </div>
              {/* Móvil y tablet: filas que se tocan. Ordenador: rejilla de tarjetas por categoría. */}
              {isCollapsed ? null : (
              <div id={`cat-${g.id}`} className="p-unfold px-3 pb-3 pt-3 sm:px-4 sm:pb-4">
              {!q && g.products.length > 1 && !order && (
                <button type="button" onClick={() => setOrder({ categoryId: g.id, ids: g.products.map((product) => product.id) })}
                  className="mb-2 min-h-11 rounded-full border border-[var(--p-line)] px-4 text-sm font-semibold">Ordenar productos</button>
              )}
              {order?.categoryId === g.id ? orderEditor : g.products.length === 0 ? (
                <p className="rounded-xl border border-dashed border-[var(--p-line)] px-4 py-6 text-center text-sm text-[var(--p-muted)]">{q ? "No hay productos con ese nombre." : "Todavía no hay productos en esta categoría."}</p>
              ) : (
                <ul className="overflow-hidden rounded-xl border border-[var(--p-line)] lg:grid lg:grid-cols-3 lg:gap-3 lg:overflow-visible lg:rounded-none lg:border-0 xl:grid-cols-4">
                  {g.products.map((p, i) => (
                    <li key={p.id} className={`lg:overflow-hidden lg:rounded-2xl lg:border lg:border-[var(--p-line)] lg:bg-[var(--p-surface)] ${i ? "border-t border-[var(--p-line)]" : ""}`}>
                      <div
                        role="button"
                        tabIndex={0}
                        onClick={() => openEdit(p, p._cat.id)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            openEdit(p, p._cat.id);
                          }
                        }}
                        className={`p-lift flex cursor-pointer items-center gap-3 px-3 py-3 transition-colors hover:bg-black/[0.025] sm:px-4 lg:h-full lg:flex-col lg:items-stretch lg:gap-0 lg:p-0 ${p.isActive ? "" : "opacity-60"}`}
                        aria-label={`Editar ${p.name}`}
                      >
                        {p.imageUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={p.imageUrl} alt="" className="h-12 w-12 shrink-0 rounded-xl object-cover lg:h-28 lg:w-full lg:rounded-none" />
                        ) : (
                          <div aria-hidden className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-[var(--p-brand-soft)] text-lg font-semibold text-[var(--p-brand)] lg:h-28 lg:w-full lg:rounded-none lg:text-3xl">
                            {p.name.charAt(0).toUpperCase()}
                          </div>
                        )}
                        <div className="min-w-0 flex-1 lg:px-3 lg:pt-2.5">
                          <p className="flex items-center gap-1.5 truncate text-[15px] font-medium">
                            <span className="truncate">{p.name}</span>
                            {p.isFeatured && <span className="shrink-0 text-xs text-amber-600" title="Destacado">★</span>}
                            {p.dietTags && p.dietTags.length > 0 && <DietBadges tags={p.dietTags} size={18} />}
                          </p>
                          <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--p-muted)]">
                            <span className="font-semibold tabular-nums text-[var(--p-ink)]">{toEuros(p.basePriceCents)}</span>
                            {p.onlinePriceCents != null && <span className="rounded-full bg-[var(--p-brand-soft)] px-2 py-0.5 font-semibold text-[var(--p-brand)] tabular-nums">Web {toEuros(p.onlinePriceCents)}</span>}
                            {q && <span>· {p._cat.name}</span>}
                            {!p.isAvailable && <span className="rounded-full bg-[var(--p-accent-soft)] px-2 py-0.5 font-semibold text-[var(--p-accent)]">Agotado</span>}
                            {!p.isActive && <span className="rounded-full bg-black/[0.06] px-2 py-0.5 font-semibold">Oculto en la tienda</span>}
                            {!p.imageUrl && p.isActive && <span className="hidden sm:inline">· sin foto</span>}
                          </p>
                        </div>
                        {/* Acciones rápidas: no abren la edición */}
                        <div className="flex shrink-0 items-center gap-3 lg:mt-2 lg:justify-between lg:border-t lg:border-[var(--p-line)] lg:px-3 lg:py-2" onClick={(e) => e.stopPropagation()}>
                          <button
                            type="button"
                            disabled={busy === p.id}
                            onClick={() => quick(p, { isAvailable: !p.isAvailable })}
                            className={`hidden whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-semibold sm:block ${p.isAvailable ? "bg-black/[0.05] text-[var(--p-muted)] hover:text-[var(--p-ink)]" : "bg-[var(--p-accent)] text-white"}`}
                            title={p.isAvailable ? "Marcar como agotado: se sigue viendo pero no se puede pedir" : "Volver a ponerlo a la venta"}
                          >
                            {p.isAvailable ? "Marcar agotado" : "Agotado · reponer"}
                          </button>
                          <div className="flex flex-col items-center gap-0.5">
                            <Switch checked={p.isActive} onChange={(v) => quick(p, { isActive: v })} label={`${p.name}: ${p.isActive ? "se ve en la tienda" : "oculto en la tienda"}`} />
                            <span className="text-[10px] text-[var(--p-muted)]">En carta</span>
                          </div>
                          <span aria-hidden className="text-lg text-[var(--p-faint)] lg:hidden">›</span>
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              </div>
              )}
            </section>
            );
          })}
          {!q && categories.length === 0 && <p className="py-10 text-center text-sm text-[var(--p-muted)]">Tu carta está vacía.</p>}
        </div>
      )}

      {categoryToDelete && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/50 p-4" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) { setCategoryToDelete(null); setDeleteConfirmation(""); } }}>
          <section role="dialog" aria-modal="true" aria-labelledby="delete-category-title" className="w-full max-w-md rounded-2xl bg-[var(--p-surface)] p-5 text-[var(--p-ink)] shadow-2xl sm:p-6">
            <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-[var(--p-accent-soft)] text-[var(--p-accent)]"><svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 6h18M8 6V4h8v2m3 0-.8 14H5.8L5 6m4 4v6m6-6v6"/></svg></div>
            <h2 id="delete-category-title" className="text-lg font-semibold">Eliminar categoría</h2>
            <p className="mt-2 text-sm text-[var(--p-muted)]">¿Seguro que quieres eliminar «{categoryToDelete.name}»? Esta acción no se puede deshacer.</p>
            {categoryToDelete.products.length > 0 && <p className="mt-3 rounded-xl bg-[var(--p-bg)] p-3 text-sm">Los productos conservarán sus otras categorías. Los que solo estén en esta pasarán a «Sin categoría» hasta que los reasignes.</p>}
            <label className="mt-4 block text-sm font-medium">Para confirmar, escribe <strong>eliminar</strong>:<input autoFocus value={deleteConfirmation} onChange={(e) => setDeleteConfirmation(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && deleteConfirmation.trim().toLowerCase() === "eliminar") deleteCategory(); if (e.key === "Escape") { setCategoryToDelete(null); setDeleteConfirmation(""); } }} placeholder="Escribe eliminar" className="mt-2 w-full rounded-xl border border-[var(--p-line)] bg-transparent px-3 py-3 text-sm outline-none focus:border-[var(--p-brand)]" /></label>
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" onClick={() => { setCategoryToDelete(null); setDeleteConfirmation(""); }} className="min-h-10 rounded-full border border-[var(--p-line)] px-4 text-sm font-medium">Cancelar</button>
              <button type="button" onClick={deleteCategory} disabled={deleteConfirmation.trim().toLowerCase() !== "eliminar" || busy === "category:" + categoryToDelete.id} className="min-h-10 rounded-full bg-[var(--p-accent)] px-4 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-40">{busy === "category:" + categoryToDelete.id ? "Eliminando…" : "Eliminar categoría"}</button>
            </div>
          </section>
        </div>
      )}
      {/* Hoja de edición: encima de todo, esté donde esté el producto */}
      {portal &&
        editing &&
        f &&
        createPortal(
          <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center" role="dialog" aria-modal="true" aria-label={editing.product ? `Editar ${editing.product.name}` : "Nuevo producto"}>
            <button type="button" aria-label="Cerrar" onClick={() => !saving && setEditing(null)} className="absolute inset-0 bg-black/40" />
            <div className="relative flex max-h-[92vh] w-full flex-col overflow-hidden rounded-t-[24px] bg-[var(--p-surface)] text-[var(--p-ink)] sm:max-w-lg sm:rounded-[24px]">
              <div className="flex items-center justify-between border-b border-[var(--p-line)] px-5 py-4">
                <h2 className="truncate text-lg font-semibold">{editing.product ? editing.product.name : "Nuevo producto"}</h2>
                <button type="button" onClick={() => setEditing(null)} disabled={saving} className="rounded-full px-3 py-1 text-sm text-[var(--p-muted)] hover:bg-black/[0.05]">
                  Cerrar
                </button>
              </div>
              <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
                <label className="block text-sm font-medium">
                  Nombre
                  <input value={f.name} onChange={(e) => setF({ name: e.target.value })} placeholder="Por ejemplo: Mollete de jamón" className={input} />
                </label>
                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="block text-sm font-medium">
                    Precio
                    <div className="relative">
                      <input value={f.price} onChange={(e) => setF({ price: e.target.value.replace(/[^\d,.]/g, "") })} inputMode="decimal" placeholder="12,50" className={`${input} pr-8 text-right tabular-nums`} />
                      <span className="pointer-events-none absolute right-3 top-1/2 mt-0.5 -translate-y-1/2 text-[var(--p-muted)]">€</span>
                    </div>
                  </label>
                  <label className="block text-sm font-medium">
                    Precio en la web <span className="font-normal text-[var(--p-muted)]">(opcional)</span>
                    <div className="relative">
                      <input value={f.webPrice} onChange={(e) => setF({ webPrice: e.target.value.replace(/[^\d,.]/g, "") })} inputMode="decimal" placeholder={f.price || "Igual"} className={`${input} pr-8 text-right tabular-nums`} />
                      <span className="pointer-events-none absolute right-3 top-1/2 mt-0.5 -translate-y-1/2 text-[var(--p-muted)]">€</span>
                    </div>
                    <span className="mt-1 block text-xs font-normal text-[var(--p-muted)]">Lo que se cobra en la tienda online. Vacío = el mismo precio.</span>
                  </label>
                  <fieldset className="min-w-0 sm:col-span-2">
                    <legend className="text-sm font-medium">Categorías</legend>
                    <p className="mb-2 text-xs text-[var(--p-muted)]">Marca todas las categorías donde quieres mostrar este producto.</p>
                    <div className="max-h-52 divide-y divide-[var(--p-line)] overflow-y-auto rounded-xl border border-[var(--p-line)]">
                      {categories.map(category => (
                        <label key={category.id} className="flex min-h-11 items-center gap-3 px-3 text-sm">
                          <input type="checkbox" className="shrink-0 accent-[var(--p-brand)]" checked={f.categoryIds.includes(category.id)}
                            onChange={event => setF({ categoryIds: event.target.checked
                              ? [...f.categoryIds, category.id]
                              : f.categoryIds.filter(id => id !== category.id) })} />
                          {category.name}
                        </label>
                      ))}
                    </div>
                  </fieldset>
                </div>
                <label className="block text-sm font-medium">
                  Descripción
                  <textarea rows={2} value={f.description} onChange={(e) => setF({ description: e.target.value })} placeholder="Qué lleva, en una frase" className={`${input} resize-y`} />
                </label>
                <div className="text-sm font-medium">
                  Foto
                  <div className="mt-1">
                    <ImagePicker tenant={tenant} value={f.imageUrl} onChange={(url) => setF({ imageUrl: url })} />
                  </div>
                </div>
                {editing.product && onEditOptions && (
                  <section className="rounded-xl border border-[var(--p-line)] p-3" aria-label="Opciones de este producto">
                    <p className="text-sm font-semibold">Opciones del producto</p>
                    <p className="mt-1 text-xs text-[var(--p-muted)]">Añade o quita opciones y ajusta sus suplementos, por ejemplo, los refrescos de una copa.</p>
                    <button type="button" disabled={saving} onClick={() => {
                      if (editing.product) onEditOptions({ id: editing.product.id, name: editing.product.name });
                    }} className="mt-2 min-h-11 rounded-full bg-[var(--p-brand-soft)] px-4 text-sm font-semibold text-[var(--p-brand)] disabled:opacity-50">
                      Editar opciones
                    </button>
                  </section>
                )}
                {/* ¿Dónde se vende? Local y web (con «En la carta») y cada carta delivery */}
                <section aria-labelledby="donde">
                  <p id="donde" className="text-sm font-semibold">¿Dónde se vende?</p>
                  <p className="mt-0.5 text-xs text-[var(--p-muted)]">En el local y en tu tienda web, si está «En la carta» (abajo). Marca las cartas delivery en las que también va; en cada una puedes poner otro precio, otra foto y otra descripción.</p>
                  <div className="mt-2 space-y-2">
                    {delivery === null ? (
                      <p className="text-xs text-[var(--p-muted)]">Cargando las cartas delivery…</p>
                    ) : delivery.length === 0 ? (
                      <p className="rounded-xl bg-black/[0.04] px-3 py-2.5 text-xs text-[var(--p-muted)]">Aún no tienes cartas delivery. Créalas en la pestaña «Cartas delivery» para vender este plato en Glovo, Uber Eats o Just Eat con otros precios.</p>
                    ) : (
                      delivery.map((d, i) => (
                        <DeliveryItemFields
                          key={d.id}
                          tenant={tenant}
                          item={d}
                          local={{ priceCents: parsePrice(f.price), description: f.description, imageUrl: f.imageUrl }}
                          onChange={(patch) => setDelivery((ds) => ds && ds.map((x, j) => (j === i ? { ...x, ...patch } : x)))}
                        />
                      ))
                    )}
                  </div>
                </section>
                <div className="divide-y divide-[var(--p-line)] rounded-2xl border border-[var(--p-line)]">
                  {(
                    [
                      ["isActive", "En la carta", "Se ve en la tienda. Apágalo para esconderlo sin borrarlo.", false],
                      ["isAvailable", "Agotado", "Deja de salir en la tienda y no se puede pedir hasta que lo repongas.", true],
                      ["isFeatured", "Destacado", "Sale arriba de la tienda, en «Nuestros favoritos» (hasta 6), y con la etiqueta «Recomendado». «Lo más pedido» se pone solo.", false],
                    ] as const
                  ).map(([key, label, hint, inverted]) => (
                    <label key={key} className="flex cursor-pointer items-center justify-between gap-4 px-4 py-3">
                      <span>
                        <span className="block text-sm font-medium">{label}</span>
                        <span className="mt-0.5 block text-xs text-[var(--p-muted)]">{hint}</span>
                      </span>
                      <Switch checked={inverted ? !f[key] : f[key]} onChange={(v) => setF({ [key]: inverted ? !v : v } as Partial<FormData>)} label={label} />
                    </label>
                  ))}
                </div>
                {/* Sellos de dieta: salen sobre la foto en la tienda */}
                <div>
                  <p className="text-sm font-medium">Sellos</p>
                  <p className="mt-0.5 text-xs text-[var(--p-muted)]">Salen sobre la foto en la tienda para que se encuentren de un vistazo.</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {(
                      [
                        ["VEGAN", "Vegano"],
                        ["VEGETARIAN", "Vegetariano"],
                        ["GLUTEN_FREE", "Sin gluten"],
                      ] as const
                    ).map(([tag, label]) => {
                      const on = f.dietTags.includes(tag);
                      return (
                        <button
                          key={tag}
                          type="button"
                          aria-pressed={on}
                          onClick={() => {
                            // Lo vegano también es vegetariano: marcar Vegano marca los dos.
                            const next = on ? f.dietTags.filter((t) => t !== tag) : [...f.dietTags, tag, ...(tag === "VEGAN" ? (["VEGETARIAN"] as const) : [])];
                            setF({ dietTags: [...new Set(next)] });
                          }}
                          className={`p-press flex items-center gap-2 rounded-full border py-1.5 pr-3.5 pl-1.5 text-sm font-medium ${on ? "border-[var(--p-brand)] bg-[var(--p-brand-soft)] text-[var(--p-brand)]" : "border-[var(--p-line)] text-[var(--p-muted)]"}`}
                        >
                          <span className={on ? "" : "opacity-40 grayscale"}>
                            <DietBadges tags={[tag]} size={24} decorative />
                          </span>
                          {label}
                          {on && <span aria-hidden>✓</span>}
                        </button>
                      );
                    })}
                  </div>
                </div>
                {/* Alérgenos declarados: se suman a los del escandallo (Costes) */}
                <div>
                  <p className="text-sm font-medium">Alérgenos</p>
                  <p className="mt-0.5 text-xs text-[var(--p-muted)]">Marca los que lleva. Si el producto tiene escandallo, también salen solos los de sus ingredientes.</p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {ALLERGENS.map((a) => {
                      const on = f.allergens.includes(a);
                      return (
                        <button
                          key={a}
                          type="button"
                          aria-pressed={on}
                          onClick={() => setF({ allergens: on ? f.allergens.filter((x) => x !== a) : ALLERGENS.filter((x) => x === a || f.allergens.includes(x)) })}
                          className={`p-press flex items-center gap-1.5 rounded-full border py-1 pr-3 pl-1 text-[13px] ${on ? "border-[var(--p-brand)] bg-[var(--p-brand-soft)] font-semibold text-[var(--p-brand)]" : "border-[var(--p-line)] text-[var(--p-muted)]"}`}
                        >
                          <span className={on ? "" : "opacity-40 grayscale"}>
                            <AllergenIcon name={a} size={22} decorative />
                          </span>
                          {a}
                        </button>
                      );
                    })}
                  </div>
                </div>
                {formError && (
                  <p className="text-sm text-[var(--p-accent)]" role="alert">
                    {formError}
                  </p>
                )}
              </div>
              <div className="flex items-center gap-2 border-t border-[var(--p-line)] px-5 py-4 pb-[max(16px,env(safe-area-inset-bottom))]">
                {editing.product && (
                  <button type="button" onClick={remove} disabled={saving} className="rounded-full px-3 py-2.5 text-sm font-medium text-[var(--p-accent)] hover:bg-[var(--p-accent-soft)] disabled:opacity-50">
                    Eliminar
                  </button>
                )}
                <button type="button" onClick={() => setEditing(null)} disabled={saving} className="ml-auto rounded-full border border-[var(--p-line)] px-4 py-2.5 text-sm font-medium disabled:opacity-50">
                  Cancelar
                </button>
                <button type="button" onClick={save} disabled={saving} className="p-press rounded-full bg-[var(--p-brand)] px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
                  {saving ? "Guardando…" : editing.product ? "Guardar" : "Añadir"}
                </button>
              </div>
            </div>
          </div>,
          portal
        )}
    </div>
  );
}
