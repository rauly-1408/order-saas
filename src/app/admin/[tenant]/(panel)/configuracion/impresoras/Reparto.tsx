"use client";
import NoraCheckmark from "@/app/components/NoraCheckmark";

import { isBarPrinter, isDrinkCategory, receivesCategory } from "@/app/lib/printRouting";
import { Card, ghostBtn, toast } from "../ui";

// «Dónde sale cada cosa»: una fila por categoría de la carta y, en cada una, las
// impresoras de comandas donde sale. Así se ve todo el reparto de un vistazo
// (Bebidas → Barra, Molletes → Cocina) en vez de configurarlo impresora a
// impresora. Se guarda en settings.printing.printers[].categories (null = todo).
// Ver docs/IMPRESION.md

type P = { id: string; name: string; roles: string[]; categories: string[] | null };
type Cat = { id: string; name: string; slug?: string };

const FREE = "LIBRE";
export default function Reparto<T extends P>({ printers, categories, onChange }: { printers: T[]; categories: Cat[]; onChange: (printers: T[]) => void }) {
  const kitchen = printers.filter((p) => p.roles.includes("kitchen"));
  const rows: Cat[] = [...categories, { id: FREE, name: "Productos libres" }];
  const all = rows.map((r) => r.id);
  const label = (p: P) => p.name.trim() || `Impresora ${printers.indexOf(p as T) + 1}`;
  const isDrink = (c: Cat) => isDrinkCategory(c.name) || isDrinkCategory(c.slug ?? "");
  const gets = (p: P, row: Cat) => receivesCategory(p, row.id, isDrink(row));

  // Conserva el reparto automático cuando coincide con la selección.
  function apply(next: Map<string, Set<string>>) {
    onChange(printers.map((p) => {
      const set = next.get(p.id);
      if (!set) return p;
      const matchesDefault = rows.every((row) => set.has(row.id) === receivesCategory({ ...p, categories: null }, row.id, isDrink(row)));
      return { ...p, categories: matchesDefault ? null : all.filter((id) => set.has(id)) };
    }));
  }
  const current = () => new Map(kitchen.map((p) => [p.id, new Set(rows.filter((row) => gets(p, row)).map((row) => row.id))]));

  function toggle(p: P, row: Cat) {
    const id = row.id;
    const next = current();
    const set = next.get(p.id)!;
    if (set.has(id)) {
      if (set.size === 1) return toast("Para dejar esta impresora sin comandas, desactiva «Comandas»", false);
      if (!isDrink(row) && !kitchen.some((q) => q.id !== p.id && next.get(q.id)!.has(id))) return toast("Cada cosa tiene que salir al menos en una impresora", false);
      set.delete(id);
    } else set.add(id);
    apply(next);
  }

  function suggest() {
    const drinks = categories.filter(isDrink).map((c) => c.id);
    if (!drinks.length) return toast("No veo categorías de bebida en la carta. Márcalo a mano abajo.", false);
    const bar = kitchen.find((p) => isBarPrinter(p.name));
    if (!bar) return toast("Añade una impresora llamada Barra para imprimir bebidas", false);
    const barIds = new Set([...drinks, FREE]);
    apply(new Map(kitchen.map((p) => [p.id, new Set(p.id === bar.id ? barIds : all.filter((id) => !barIds.has(id)))])));
    toast(`Bebidas y productos libres a «${label(bar)}»; lo demás a ${kitchen.filter((p) => p.id !== bar.id).map((p) => `«${label(p)}»`).join(" y ")}. Revísalo y guarda.`);
  }

  if (!kitchen.length) {
    return (
      <Card title="Dónde sale cada cosa" description="Añade una impresora de comandas para configurar el reparto por categoría." />
    );
  }

  return (
    <Card
      title="Dónde sale cada cosa"
      description="Las bebidas solo se imprimen en impresoras de comandas identificadas como Barra. Elige aquí dónde sale cada categoría."
      footer={
        <button type="button" onClick={suggest} className={ghostBtn}>
          Repartir solo: bebidas a la barra
        </button>
      }
    >
      <ul className="divide-y divide-[var(--p-line)]">
        {rows.map((r) => (
          <li key={r.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <p className="text-sm font-medium">{r.name}</p>
              {r.id === FREE && <p className="text-xs text-[var(--p-muted)]">Los que crea el camarero en una mesa (un chupito, una invitación…)</p>}
            </div>
            <div className="flex flex-wrap gap-2" role="group" aria-label={`Dónde sale ${r.name}`}>
              {kitchen.map((p) => {
                const on = gets(p, r);
                return (
                  <button key={p.id} type="button" aria-pressed={on} disabled={isDrink(r) && !isBarPrinter(p.name)} onClick={() => toggle(p, r)} className={`p-press min-h-10 rounded-full px-4 py-2 text-sm font-semibold ${on ? "bg-[var(--p-ink)] text-white" : "bg-[var(--p-surface)] text-[var(--p-muted)] ring-1 ring-[var(--p-line)]"}`}>
                    <span className={on ? "" : "invisible"} aria-hidden>
                      <NoraCheckmark />{" "}
                    </span>
                    {label(p)}
                  </button>
                );
              })}
            </div>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-xs text-[var(--p-muted)]">Las categorías de comida sin asignar salen en Cocina. Las bebidas quedan registradas en el pedido hasta que configures una impresora de Barra.</p>
    </Card>
  );
}
