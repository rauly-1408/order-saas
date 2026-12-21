"use client";

import { useCallback, useEffect, useState } from "react";
import type { Overview } from "./types";
import { readPanelCache, writePanelCache } from "../panelCache";
import Clientes from "./Clientes";
import ImportarClientes from "./ImportarClientes";
import Campanas from "./Campanas";
import Cupones from "./Cupones";
import Promociones from "./Promociones";
import Fidelizacion from "./Fidelizacion";
import Resenas from "./Resenas";
import { useTabFromUrl } from "../useTabFromUrl";

const TABS = [
  { key: "clientes", label: "Clientes" },
  { key: "campanas", label: "Campañas" },
  { key: "cupones", label: "Cupones" },
  { key: "promociones", label: "Promociones" },
  { key: "fidelizacion", label: "Fidelización" },
  { key: "resenas", label: "Reseñas" },
] as const;
type TabKey = (typeof TABS)[number]["key"];
const TAB_KEYS = TABS.map((t) => t.key);

export default function ClientesClient({ tenant }: { tenant: string }) {
  const [tab, setTab] = useState<TabKey>("clientes");
  useTabFromUrl(TAB_KEYS, setTab); // ?tab=cupones o un enlace de NORA
  const [data, setData] = useState<Overview | null>(() => readPanelCache<Overview>(`clientes:${tenant}`) ?? null);
  const [error, setError] = useState("");
  const api = `/api/admin/${tenant}/retention`;

  const reload = useCallback(async () => {
    try {
      const res = await fetch(`${api}/overview`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "No se pudieron cargar los datos");
      setData(json as Overview);
      writePanelCache(`clientes:${tenant}`, json as Overview);
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudieron cargar los datos");
    }
  }, [api, tenant]);

  useEffect(() => {
    reload();
  }, [reload]);

  return (
    <div className="text-[var(--p-ink)]">
      <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Clientes</h1>
      <p className="mt-1 text-sm text-[var(--p-muted)]">Quién te pide, quién ha dejado de hacerlo y cómo hacer que vuelva</p>

      <nav aria-label="Secciones de clientes" className="mt-6 mb-6 grid w-full grid-cols-2 gap-2 sm:flex sm:w-fit sm:max-w-full sm:flex-wrap sm:gap-1 sm:rounded-[22px] sm:bg-black/[0.05] sm:p-1">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            aria-pressed={tab === t.key}
            onClick={() => setTab(t.key)}
            className={`p-press min-h-12 w-full rounded-full px-3 text-center text-[13px] font-semibold leading-snug transition-colors duration-200 sm:min-h-0 sm:w-auto sm:shrink-0 sm:px-4 sm:py-1.5 sm:text-sm sm:font-medium ${tab === t.key ? "bg-[var(--p-brand)] text-white sm:bg-[var(--p-surface)] sm:text-[var(--p-ink)] sm:shadow-[0_1px_3px_rgba(0,0,0,0.12)]" : "bg-black/[0.05] text-[var(--p-ink)] sm:bg-transparent sm:text-[var(--p-muted)] hover:text-[var(--p-ink)]"}` }
          >
            {t.label}
          </button>
        ))}
      </nav>

      {error && <div className="mb-4 rounded-2xl bg-[var(--p-accent-soft)] px-4 py-3 text-sm text-[var(--p-accent)]">{error}</div>}
      {!data ? (
        !error && <div className="py-16 text-center text-[var(--p-muted)]">Cargando…</div>
      ) : tab === "clientes" ? (
        <>
          <ImportarClientes key={tenant} api={api} onImported={reload} />
          <Clientes data={data} api={api} onSaved={reload} onNewCampaign={() => setTab("campanas")} />
        </>
      ) : tab === "campanas" ? (
        <Campanas data={data} api={api} onSaved={reload} onGoToCoupons={() => setTab("cupones")} />
      ) : tab === "cupones" ? (
        <Cupones data={data} api={api} onSaved={reload} />
      ) : tab === "promociones" ? (
        <Promociones data={data} api={api} onSaved={reload} />
      ) : tab === "fidelizacion" ? (
        <Fidelizacion data={data} api={api} onSaved={reload} />
      ) : (
        <Resenas tenant={tenant} />
      )}
    </div>
  );
}
