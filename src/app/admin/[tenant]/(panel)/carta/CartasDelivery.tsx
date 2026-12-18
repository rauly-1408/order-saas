"use client";
import NoraCheckmark from "@/app/components/NoraCheckmark";
import NoraChevron from "@/app/components/NoraChevron";

import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { ask } from "@/app/lib/dialog";
import { createPortal } from "react-dom";
import { BTN } from "../buttons";
import DeliveryItemFields, { parseEurosOrNull, type DeliveryItem } from "./DeliveryItemFields";

// Carta → «Cartas delivery»: cartas con precios a mano para las plataformas de
// reparto. Se crean desde los precios del local o duplicando otra, y cada una
// se asigna a las plataformas que quieras (cada plataforma usa una sola carta).
// Se guarda solo. Ver docs/REPARTO-PLATAFORMAS.md
type Platform = { key: "glovo" | "ubereats" | "justeat"; label: string; added: boolean };
type List = { id: string; name: string; channels: string[]; webDelivery: boolean; prices: Record<string, number>; descriptions: Record<string, string>; images: Record<string, string>; hidden: string[] };
type Product = { id: string; name: string; description: string | null; imageUrl: string | null; basePriceCents: number; isActive: boolean };
type Category = { id: string; name: string; products: Product[] };
type Data = { platforms: Platform[]; lists: List[]; categories: Category[] };

const platformIcons: Record<Platform["key"], string> = {
  glovo: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAMAAACdt4HsAAAAaVBMVEX/wkQDoIEAoIEAnoP/w0AAnYX/xD4An4IXn4JWpHtIon+qsGj5wUVupniRq3G6tGLdu1TywEmkr2o8oYCcrmzUuVjtvk1+qXMvn4GPrW+IrHBQo31epHvjvFHMt1yGqnLBtV+xsWZlp3iTT2MtAAAB/klEQVRYhe1W2Y6jMBDEtC+ucCUcAZJl/v8jF7cNQ2ZX2rajfUtJUcBylfs2UfTBB/8bXEpufoFs3pWXIkmKS9nxAA1e9QNoBAx95a8wgmIsRjCm4J770bsZGFINzANMnQ+/bhWLHdn9ae2jMKudyNhuhk7IdHkFy1QC0hSEsm8wUiO5aMeYHznn+WN2elARDRgB94smwiM5z6yCfkqSQN2i33A9LDYKRrKtKXz+wPPYdM58otCHByUKslEm6lCeNvNfwpgAV4oP8qKNAeIl7bXAIPQkgV7j5tfVAdcKDwF4LX7tIeBcWM6LC8aAlke5AgaxOQcxs2sZRYBXphBjNpyiWA+4BDdSMecpOqyKb83e1mZKGwoys9uPSjBVgHFtiN1kazlmerG94JpLt9SJsJ+oZyswa9tcJXkw8ifgGIFRfk8H6D0Ga94qG4Yb5zfrQDyQWnFHZZ1gQx65gAhaCg8nruhErJ53hQ/ojQ/kZInKDcTU+2bp3CB043D5N+OnCSUcE53B6ukAKhRqF1BfAXyTS2vClguvDB7A6WruRUGapX9TaLZLiWlBvpH+RJlMU7IG082llOdR+PlW4j36Y7yHRhDRCwDh08Y/zl+F+UIRa6gC/3LXSbBAot4UMMNscyELDkKdbJ+aMId1AiJviiLz/MR8hdzwDv+DD4j4DQ7LE2b9O6NLAAAAAElFTkSuQmCC",
  ubereats: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAMAAACdt4HsAAAASFBMVEVHcEwFsFoGxmkGwWcGx2oGy2wGv2UGxWgGx2oGxWkAAAAGxGgGyGsGzG0ElE4FtmABTSgDdj4APh8DiEcCYzMFp1gAIxBHcExugrynAAAAGHRSTlMABmH/mnE179W3/////////////////wCCW4a/AAAC9ElEQVRYha2Xi3aDIAxAu9GuNuEt8P+fugQUcRuuleZs5yiQa8ircLlU+bpdH9N0v99FV2hymh7X29fll3xcEfuKPwXx+rHX/3xBe2F8tvqPl/VJHpv+dEKdZKrfP6dfbXh9/1WyHz7O6wvkWFzP6wtxJcCAAWQC5d8Y4OtyG9EX4jbmAnbC6SQo8miysFYTSimeLa1pA2hIsug7CMrD/BRiuqzVjxp8A7BPAu7HgP8ZRwApjRFyYZBbds8bQPQAWicA8JEHUQR6TjM5d4YwA2yEPoDUvfUAjrQMaVsLYCUBaCI9A4BklFQRQCMSRtGOEu2LPh/aPRwADC7DagarEFGSIfQMjfoRwJY3BYCW9p0lgZnXib8AqgW4BeBBkCdWiX1AXH1LytmCgpNkMoXELIJdAK/MH2WXbz4gpy0+4Box8gBAU0RQ7PcCAI4CDUaUiT0v0eYo9ABCcrJ4Dn8GeM4DetO0nowCm5kHFtDmNXvLmjk5FZKONr/lbaHj9HEUS51CF5AbQf7jf1ze1qn8XtZ0AWfknQBT5deqgwbXZmIV/WO90TH2EE8BIqyJ/Q8g6CKmmJ0Nx5LlrrQjDsV+PzsArcJVT8Z5pm6UfcJsEym1pXYhzFF2AZUtcz+j1KH9zMvGvDKpPNlOQ8ltR+Y0YqVki0M2AOlbFxL3pGMnGs79SDSuDi14C46jS/r8CWib0p8A7sE5btRNuCUWJyIBwEWhRJspO4DVpXMhWZnbCZf4CiDHuLKVELs+WKJARia1DlJSrHlQyhX6PlijIP3aj0JrASqlMDr27ZaY7U9bjQLb6iljZIRqAU3FRI0Cc5equbr7bYTki0SZc2AOJa/ZAvA+qOzEyClSvbgH1N7NjbUpDJlKHsR1bKuMez1goPZ2EW9w6WFzJHPYWkfDgcrB+ZR2UWhOKHKT8oqljZUiWobLfFNN0/gha/iYN3zQHD7qDh+2x4/7wxeOgSsP3t5z6Rq/9p27eGJz8Tx19b299/J9/vr/DYeiXfPCsFuNAAAAAElFTkSuQmCC",
  justeat: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAMAAACdt4HsAAAAHlBMVEVHcEz/iBH/gQP/ggT/ggX/gAH/ggT/gQP/gQL/gACnLrTCAAAACXRSTlMAGGVLMeeEpcbwiVwQAAACK0lEQVRYha2X2YLDIAhFR3H9/x8eJQ0BwSWd4akxcoIXRPvzszYImwlr87WZ/9o9lIpWHI0E51Ye0lIlu4Jwsf+OMR+5u1KZoQ+Ip41BlRbDRxF8eBX+swwC1K1/0f4t8Ie6ye0l1srWmd3717TyD1v3VhkL/1F+0xZpOPJfAM7853k89Z/l8US/y+CP/nYhuHN/uxD29fOYtR/N+p+ZkUdj/71ag9/7tO+y30MejhIAQmfZHE8E7KnLLBzuz8dDf/C9JkvgwpZRKSYDr+CMy8GYQMx3SiqSQVQQAiICAo8saa1pEaICUo+nvaoSEHWsVE4yg6k/F4zKMbQ3s3UtQo55G2CnOw4ZIEBGAFvcrfi44ZIuIZSepeIyNwG0F2MTChaAurACBLULUfr05PKzrgkAyS6Az2UAgAA4DcjJQ+D7IdNcDXjOEQLolrQCpBNAWgBAA3RXfQClv6Z6FhIcR4CAcgPYzj+KIMQuWu6XmlHDMwAzFe53ADZ5AfBzAGvALwGf6cEA6NMV/gsQlgDa/PqCcL/iFQLfAPh5UdRk6h760m4UqddfOwEQgbo1E4zGlD9vzlnOZX84aNC657HzFZ/5sRZb/xGDbwE0eLcd667Lmqs+R+9vrgB5AIAFuL9iXbIYIBiAIgDWNY+tGfM2HFlZCGVdNGEAuBXAuuqyL3oDcAUtVBrMzSZbUMNfl6K8uQld7D8cZQkQmZn8dfXdoNm1QifsGgLASczpFx6BSkaxqbJtAAAAAElFTkSuQmCC",
};

const euros = (c: number) => (c / 100).toLocaleString("es-ES", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export default function CartasDelivery({ tenant }: { tenant: string }) {
  const api = `/api/admin/${tenant}/cartas-delivery`;
  const [data, setData] = useState<Data | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [status, setStatus] = useState<React.ReactNode>("");
  const [busy, setBusy] = useState(false);
  const [find, setFind] = useState("");
  const [openCats, setOpenCats] = useState<Set<string>>(new Set()); // categorías abiertas (plegadas al entrar)
  const [itemFor, setItemFor] = useState<Product | null>(null); // plato abierto en la ficha
  const queue = useRef(Promise.resolve());

  const load = useCallback(async () => {
    const r = await fetch(api, { cache: "no-store" });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) return setError(d.error ?? "No se pudieron cargar las cartas");
    setData(d);
  }, [api]);
  useEffect(() => {
    let alive = true;
    fetch(api, { cache: "no-store" })
      .then(async (r) => {
        const d = await r.json().catch(() => ({}));
        if (!alive) return;
        if (!r.ok) setError(d.error ?? "No se pudieron cargar las cartas");
        else setData(d);
      })
      .catch(() => alive && setError("No se pudieron cargar las cartas"));
    return () => {
      alive = false;
    };
  }, [api]);

  // Los cambios se guardan de uno en uno, en orden.
  function save(id: string, body: Record<string, unknown>, ok = "Guardado") {
    setStatus("Guardando…");
    queue.current = queue.current.then(async () => {
      try {
        const r = await fetch(`${api}/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d.error ?? "No se pudo guardar");
        setStatus(<><NoraCheckmark /> {ok}</>);
        setError("");
      } catch (e) {
        setStatus("");
        setError(e instanceof Error ? e.message : "No se pudo guardar");
        await load();
      }
    });
  }
  const patchList = (id: string, fn: (l: List) => List) => setData((d) => (d ? { ...d, lists: d.lists.map((l) => (l.id === id ? fn(l) : l)) } : d));

  async function create(copyFrom?: List) {
    setBusy(true);
    setError("");
    try {
      const name = copyFrom ? `${copyFrom.name} (copia)` : `Carta delivery ${(data?.lists.length ?? 0) + 1}`;
      const r = await fetch(api, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, copyFrom: copyFrom?.id }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error ?? "No se pudo crear la carta");
      await load();
      setEditing(d.id);
      setStatus(copyFrom ? "Carta duplicada: cambia lo que quieras" : "Carta creada con los precios del local");
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo crear la carta");
    } finally {
      setBusy(false);
    }
  }

  async function remove(l: List) {
    if (!(await ask(`¿Borrar la carta «${l.name}»?${l.channels.length || l.webDelivery ? " Sus asignaciones se quedan sin carta de delivery." : ""}`))) return;
    const r = await fetch(`${api}/${l.id}`, { method: "DELETE" });
    if (!r.ok) return setError("No se pudo borrar la carta");
    setEditing(null);
    await load();
  }

  async function saveWebDelivery(id: string, webDelivery: boolean) {
    setBusy(true);
    setError("");
    setStatus("Guardando cambios…");
    try {
      const r = await fetch(`${api}/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ webDelivery }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error ?? "No se pudo guardar la asignación");
      await load();
      setStatus(<><NoraCheckmark /> {webDelivery ? "Carta asignada a Web propia · A domicilio" : "Asignación quitada de Web propia · A domicilio"}</>);
    } catch (e) {
      setStatus("");
      setError(e instanceof Error ? e.message : "No se pudo guardar la asignación");
    } finally {
      setBusy(false);
    }
  }

  if (!data) return <p className="py-10 text-center text-sm text-[var(--p-muted)]">{error || "Cargando…"}</p>;
  const label = (k: string) => data.platforms.find((p) => p.key === k)?.label ?? k;
  const added = data.platforms.filter((p) => p.added);
  const list = data.lists.find((l) => l.id === editing);

  // ── Editor de una carta ──
  if (list) {
    const owner = (k: string) => data.lists.find((l) => l.id !== list.id && l.channels.includes(k));
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => { setEditing(null); setStatus(""); }} className={BTN.back}>‹ Cartas delivery</button>
          <span className="ml-auto text-xs text-[var(--p-muted)]" role="status">{status}</span>
        </div>
        {error && <p className="rounded-2xl bg-[var(--p-accent-soft)] px-4 py-3 text-sm text-[var(--p-accent)]" role="alert">{error}</p>}
        <section className="rounded-2xl bg-[var(--p-surface)] p-4 shadow-[0_1px_2px_rgba(0,0,0,0.04)] sm:p-5">
          <label className="block text-xs font-semibold uppercase tracking-wide text-[var(--p-muted)]" htmlFor="cd-name">Nombre de la carta</label>
          <input
            id="cd-name"
            defaultValue={list.name}
            maxLength={60}
            onBlur={(e) => {
              const v = e.target.value.trim();
              if (v && v !== list.name) {
                patchList(list.id, (l) => ({ ...l, name: v }));
                save(list.id, { name: v });
              }
            }}
            className="mt-1 w-full rounded-xl bg-black/[0.04] px-3 py-2.5 text-lg font-semibold outline-none focus:ring-2 focus:ring-[var(--p-brand)]"
          />
          <WebDeliveryAssignment
            key={`${list.id}:${list.webDelivery}`}
            assigned={list.webDelivery}
            anotherAssigned={data.lists.some((l) => l.id !== list.id && l.webDelivery)}
            busy={busy}
            onSave={(value) => saveWebDelivery(list.id, value)}
          />
          <p className="mt-4 text-sm font-semibold">¿En qué plataformas externas se usa?</p>
          {added.length === 0 ? (
            <p className="mt-1 text-sm text-[var(--p-muted)]">
              Todavía no has añadido ninguna plataforma. Pega su enlace en{" "}
              <Link href={`/admin/${tenant}/configuracion/entrega`} className="font-semibold text-[var(--p-brand)] underline">Configuración → Envío y entrega</Link> y aparecerá aquí.
            </p>
          ) : (
            <>
              <div className="mt-2 flex flex-wrap gap-2">
                {added.map((p) => {
                  const on = list.channels.includes(p.key);
                  return (
                    <button
                      key={p.key}
                      type="button"
                      aria-pressed={on}
                      onClick={() => {
                        const channels = on ? list.channels.filter((c) => c !== p.key) : [...list.channels, p.key];
                        setData((d) => (d ? { ...d, lists: d.lists.map((l) => (l.id === list.id ? { ...l, channels } : { ...l, channels: on ? l.channels : l.channels.filter((c) => c !== p.key) })) } : d));
                        save(list.id, { channels }, on ? `Quitada de ${p.label}` : `Asignada a ${p.label}`);
                      }}
                      className={`p-press min-h-11 rounded-full border-2 px-4 text-sm font-semibold ${on ? "border-[var(--p-brand)] bg-[var(--p-brand-soft)] text-[var(--p-brand-strong)]" : "border-[var(--p-line)]"}`}
                    >
                      {on ? <><NoraCheckmark />{" "}</> : ""}{p.label}
                    </button>
                  );
                })}
              </div>
              <p className="mt-1 text-xs text-[var(--p-muted)]">
                Cada plataforma usa una sola carta.
                {added.filter((p) => !list.channels.includes(p.key) && owner(p.key)).map((p) => ` ${p.label} usa ahora «${owner(p.key)!.name}».`).join("")}
              </p>
            </>
          )}
        </section>

        <div className="flex flex-wrap items-center gap-2">
          <input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Buscar un plato" aria-label="Buscar un plato" className="min-h-11 w-full rounded-full bg-[var(--p-surface)] px-4 text-sm outline-none focus:ring-2 focus:ring-[var(--p-brand)] sm:max-w-xs" />
          <p className="text-xs text-[var(--p-muted)]">Toca un plato para cambiar su precio, su foto o su descripción en esta carta, o para quitarlo.</p>
        </div>
        {data.categories.map((c) => {
          const term = find.trim().toLowerCase();
          const items = c.products.filter((p) => !term || p.name.toLowerCase().includes(term));
          if (!items.length) return null;
          const sold = c.products.filter((p) => !list.hidden.includes(p.id)).length;
          const isOpen = !!term || openCats.has(c.id);
          return (
            <section key={c.id} className="overflow-hidden rounded-2xl bg-[var(--p-surface)] shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
              <button type="button" aria-expanded={isOpen} onClick={() => setOpenCats((o) => { const n = new Set(o); if (n.has(c.id)) n.delete(c.id); else n.add(c.id); return n; })} className="flex min-h-14 w-full items-center gap-3 px-4 text-left">
                <span aria-hidden className={`text-[var(--p-muted)] transition-transform ${isOpen ? "rotate-90" : ""}`}><NoraChevron className="-rotate-90" /></span>
                <span className="flex-1 font-semibold">{c.name}</span>
                <span className="text-xs text-[var(--p-muted)]">{sold} de {c.products.length} se venden</span>
              </button>
              {isOpen && (
                <ul className="divide-y divide-[var(--p-line)] border-t border-[var(--p-line)]">
                  {items.map((p) => {
                    const offered = !list.hidden.includes(p.id);
                    const price = list.prices[p.id] ?? p.basePriceCents;
                    const img = list.images[p.id] || p.imageUrl;
                    const own = [list.images[p.id] && "foto propia", list.descriptions[p.id] && "descripción propia"].filter(Boolean);
                    return (
                      <li key={p.id}>
                        <button type="button" onClick={() => setItemFor(p)} className={`flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-black/[0.02] ${offered ? "" : "opacity-50"}`}>
                          {img ? (
                            // eslint-disable-next-line @next/next/no-img-element -- miniatura de la carta
                            <img src={img} alt="" className="h-12 w-12 shrink-0 rounded-xl bg-black/[0.04] object-cover" />
                          ) : (
                            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-[var(--p-brand-soft)] font-semibold text-[var(--p-brand-strong)]">{p.name.charAt(0)}</span>
                          )}
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-medium">{p.name}</span>
                            <span className="block truncate text-xs text-[var(--p-muted)]">{offered ? (own.length ? own.join(" · ") : list.prices[p.id] != null && list.prices[p.id] !== p.basePriceCents ? `Local ${euros(p.basePriceCents)} €` : "Como en el local") : "No se vende en esta carta"}</span>
                          </span>
                          {offered && <span className={`shrink-0 text-sm font-semibold tabular-nums ${price !== p.basePriceCents ? "text-[var(--p-brand-strong)]" : ""}`}>{euros(price)} €</span>}
                          <span aria-hidden className="text-[var(--p-faint)]">›</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          );
        })}
        {itemFor && (
          <ItemSheet
            tenant={tenant}
            list={list}
            product={itemFor}
            onClose={() => setItemFor(null)}
            onSaved={async () => {
              setItemFor(null);
              setStatus(<><NoraCheckmark /> Guardado</>);
              await load();
            }}
          />
        )}
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={busy} onClick={() => create(list)} className={BTN.secondary}>Duplicar esta carta</button>
          <button type="button" onClick={() => remove(list)} className={`${BTN.secondary} text-[var(--p-accent)]`}>Borrar la carta</button>
        </div>
      </div>
    );
  }

  // ── Lista de cartas ──
  const web = data.lists.find(l => l.webDelivery);
  const products = data.categories.flatMap(c => c.products);
  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div><h2 className="text-xl font-semibold tracking-tight">Cartas delivery</h2><p className="mt-1 text-sm text-[var(--p-muted)]">Gestiona precios y productos por canal de venta, sin modificar la carta del local.</p></div>
        <button type="button" disabled={busy} onClick={() => create()} className={BTN.primary+" shrink-0"}>{busy?"Creando…":"+ Nueva carta"}</button>
      </header>
      {error && <p role="alert" className="rounded-2xl bg-[var(--p-accent-soft)] p-4 text-sm text-[var(--p-accent)]">{error}</p>}
      <section className="overflow-hidden rounded-2xl bg-[var(--p-surface)] shadow-sm">
        <div className="border-b border-[var(--p-line)] p-4 sm:p-5"><h3 className="font-semibold">Canales de venta</h3><p className="mt-1 text-sm text-[var(--p-muted)]">Consulta qué carta utiliza cada canal.</p></div>
        <div className="divide-y divide-[var(--p-line)]">
          <div className="flex flex-wrap items-center gap-3 p-4 sm:p-5"><span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--p-brand-soft)] text-[var(--p-brand-strong)]" aria-hidden>⌂</span><div className="min-w-0 flex-1"><p className="text-sm font-semibold">Local y recogida</p><p className="text-xs text-[var(--p-muted)]">Carta base · precios del local</p></div><span className="text-xs text-[var(--p-muted)]">Carta principal</span></div>
          <div className="flex flex-wrap items-center gap-3 p-4 sm:p-5"><span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--p-brand-soft)] text-[var(--p-brand-strong)]" aria-hidden>↗</span><div className="min-w-0 flex-1"><p className="text-sm font-semibold">Web propia · A domicilio</p><p className="text-xs text-[var(--p-muted)]">{web?web.name:"Sin carta asignada"}</p></div>{web?<button className={BTN.secondary} onClick={()=>setEditing(web.id)}>Editar carta</button>:<span className="rounded-full bg-amber-50 px-3 py-1 text-xs text-amber-900">Sin asignar</span>}</div>
          {data.platforms.map(p=>{const l=data.lists.find(x=>x.channels.includes(p.key));return <div key={p.key} className="flex flex-wrap items-center gap-3 p-4 sm:p-5"><Image src={platformIcons[p.key]} alt="" width={40} height={40} unoptimized className="size-10 shrink-0 rounded-xl object-contain" /><div className="min-w-0 flex-1"><p className="text-sm font-semibold">{p.label}</p><p className="text-xs text-[var(--p-muted)]">{!p.added?"No configurado":l?l.name:"Sin carta asignada"}</p></div>{p.added&&l?<button className={BTN.secondary} onClick={()=>setEditing(l.id)}>Editar carta</button>:!p.added?<Link className={BTN.secondary} href={`/admin/${tenant}/configuracion/entrega`}>Configurar</Link>:<span className="rounded-full bg-amber-50 px-3 py-1 text-xs text-amber-900">Sin asignar</span>}</div>})}
        </div>
      </section>
      <section className="space-y-3"><div className="flex items-center justify-between"><h3 className="text-lg font-semibold">Tus cartas</h3><span className="text-sm text-[var(--p-muted)]">{data.lists.length} {data.lists.length===1?"carta":"cartas"}</span></div>
      {!data.lists.length?<div className="rounded-2xl border border-dashed border-[var(--p-line)] p-8 text-center"><p className="font-semibold">Crea tu primera carta delivery</p><p className="mt-2 text-sm text-[var(--p-muted)]">Empieza con los precios del local y personalízalos para cada canal.</p></div>:<ul className="grid gap-3 lg:grid-cols-2">{data.lists.map(l=>{const changed=products.filter(p=>l.prices[p.id]!=null&&l.prices[p.id]!==p.basePriceCents).length;return <li key={l.id} className="rounded-2xl bg-[var(--p-surface)] p-5 shadow-sm"><div className="flex items-start justify-between gap-3"><h4 className="min-w-0 break-words text-lg font-semibold">{l.name}</h4><span className="shrink-0 rounded-full bg-black/[0.05] px-3 py-1 text-xs">{l.webDelivery||l.channels.length?"Asignada":"Sin asignar"}</span></div><div className="mt-3 flex flex-wrap gap-2">{l.webDelivery&&<span className="rounded-full bg-[var(--p-brand-soft)] px-3 py-1 text-xs font-medium text-[var(--p-brand-strong)]">Web propia · A domicilio</span>}{l.channels.map(k=><span key={k} className="rounded-full bg-[var(--p-brand-soft)] px-3 py-1 text-xs font-medium text-[var(--p-brand-strong)]">{label(k)}</span>)}</div><div className="my-4 grid grid-cols-2 gap-2 rounded-xl bg-black/[0.03] p-3"><div><p className="text-xl font-semibold">{changed}</p><p className="text-xs text-[var(--p-muted)]">Precios modificados</p></div><div><p className="text-xl font-semibold">{l.hidden.length}</p><p className="text-xs text-[var(--p-muted)]">Productos ocultos</p></div></div><div className="grid grid-cols-2 gap-2"><button className={BTN.primary} onClick={()=>setEditing(l.id)}>Editar carta</button><button className={BTN.secondary} disabled={busy} onClick={()=>create(l)}>Duplicar</button></div></li>})}</ul>}
      </section>
    </div>
  );
}

// Ficha de un plato dentro de una carta: si se vende, su precio, foto y descripción.
function ItemSheet({ tenant, list, product, onClose, onSaved }: { tenant: string; list: List; product: Product; onClose: () => void; onSaved: () => Promise<void> }) {
  const [item, setItem] = useState<DeliveryItem & { priceText?: string }>({
    id: list.id,
    name: list.name,
    channels: list.channels,
    offered: !list.hidden.includes(product.id),
    priceCents: list.prices[product.id] ?? null,
    description: list.descriptions[product.id] ?? "",
    imageUrl: list.images[product.id] ?? "",
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [portal, setPortal] = useState<Element | null>(null);
  useEffect(() => setPortal(document.querySelector(".panel") ?? document.body), []);
  async function save() {
    if (item.offered && item.priceText && parseEurosOrNull(item.priceText) === "bad") return setError("Escribe el precio en euros, por ejemplo 6,90, o déjalo vacío.");
    setBusy(true);
    setError("");
    try {
      const r = await fetch(`/api/admin/${tenant}/products/${product.id}/cartas`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ lists: [{ id: list.id, offered: item.offered, priceCents: item.priceCents, description: item.description, imageUrl: item.imageUrl }] }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error ?? "No se pudo guardar");
      await onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar");
      setBusy(false);
    }
  }
  if (!portal) return null;
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center" role="dialog" aria-modal="true" aria-label={`${product.name} en ${list.name}`}>
      <button type="button" aria-label="Cerrar" onClick={() => !busy && onClose()} className="absolute inset-0 bg-black/40" />
      <div className="relative flex max-h-[92vh] w-full flex-col overflow-hidden rounded-t-[24px] bg-[var(--p-surface)] text-[var(--p-ink)] sm:max-w-lg sm:rounded-[24px]">
        <div className="flex items-center justify-between gap-3 border-b border-[var(--p-line)] px-5 py-4">
          <div className="min-w-0">
            <h2 className="truncate text-lg font-semibold">{product.name}</h2>
            <p className="truncate text-xs text-[var(--p-muted)]">En «{list.name}» · en el local {euros(product.basePriceCents)} €</p>
          </div>
          <button type="button" onClick={onClose} disabled={busy} className="rounded-full px-3 py-1 text-sm text-[var(--p-muted)] hover:bg-black/[0.05]">Cerrar</button>
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-4">
          <DeliveryItemFields tenant={tenant} item={item} showName={false} local={{ priceCents: product.basePriceCents, description: product.description ?? "", imageUrl: product.imageUrl ?? "" }} onChange={(patch) => setItem((x) => ({ ...x, ...patch }))} />
          {error && <p className="mt-3 text-sm text-[var(--p-accent)]" role="alert">{error}</p>}
        </div>
        <div className="flex justify-end gap-2 border-t border-[var(--p-line)] px-5 py-3">
          <button type="button" onClick={onClose} disabled={busy} className={BTN.secondary}>Cancelar</button>
          <button type="button" onClick={save} disabled={busy} className={BTN.primary}>{busy ? "Guardando…" : "Guardar"}</button>
        </div>
      </div>
    </div>,
    portal
  );
}


function WebDeliveryAssignment({ assigned, anotherAssigned, busy, onSave }: { assigned: boolean; anotherAssigned: boolean; busy: boolean; onSave: (value: boolean) => Promise<void> }) {
  const [draft, setDraft] = useState(assigned);
  const changed = draft !== assigned;
  return (
    <div className="mt-5 rounded-2xl border border-[var(--p-line)] p-3 sm:p-4">
      <p className="text-sm font-semibold">¿Se usa en la web propia?</p>
      <p className="mt-1 text-xs text-[var(--p-muted)]">Esta asignación es independiente de Glovo, Uber Eats y Just Eat. Al elegir «A domicilio» en tu web, el cliente verá esta carta.</p>
      <button
        type="button"
        aria-pressed={draft}
        disabled={busy}
        onClick={() => setDraft((value) => !value)}
        className={`p-press mt-3 min-h-11 rounded-full border-2 px-4 text-sm font-semibold disabled:opacity-60 ${draft ? "border-[var(--p-brand)] bg-[var(--p-brand-soft)] text-[var(--p-brand-strong)]" : "border-[var(--p-line)]"}`}
      >
        {draft ? <><NoraCheckmark />{" Web propia · A domicilio"}</> : "＋ Asignar a Web propia · A domicilio"}
      </button>
      {anotherAssigned && !assigned && draft && <p className="mt-2 text-xs text-[var(--p-muted)]">Al guardar, la asignación anterior se moverá a esta carta.</p>}
      {changed ? (
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <button type="button" disabled={busy} onClick={() => void onSave(draft)} className={BTN.primary}>
            {busy ? "Guardando…" : "Guardar cambios"}
          </button>
          <button type="button" disabled={busy} onClick={() => setDraft(assigned)} className={BTN.secondary}>Cancelar</button>
          <span className="text-xs text-[var(--p-muted)]">Tenés cambios sin guardar.</span>
        </div>
      ) : (
        <p className="mt-2 text-xs text-[var(--p-muted)]">{assigned ? "Esta carta está asignada y los cambios están guardados." : "Esta carta no está asignada a la web propia."}</p>
      )}
    </div>
  );
}
