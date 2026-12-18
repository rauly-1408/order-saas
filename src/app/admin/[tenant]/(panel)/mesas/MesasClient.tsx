"use client";
import NoraChevron from "@/app/components/NoraChevron";
import NoraSelect from "@/app/components/NoraSelect";

import { Plus } from "lucide-react";
import { ask } from "@/app/lib/dialog";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import CuentaView from "./CuentaView";
import RoundComposer from "./RoundComposer";
import { OUTBOX_SENT, loadLocal, pendingList, saveLocal, sendOrQueue, subscribe } from "../outbox";
import { applyQueue, isOffline, planKey } from "./offline";
import SalaView from "./SalaView";
import { nextTableName } from "./tableNaming";
import { FIXTURE_FORMS, FIXTURE_NAMES, fixtureCorner, MONTECRISTO_ZONE, type FixtureForm } from "@/app/lib/floorPlanDesign";
import { FIXTURE_MARKER_STYLE, FixtureIcon, Sheet, Stepper, hhmm, post, type Fixture, type MapData, type Shape, type Table, type TableCombo } from "./shared";

// Mesas: el plano de la sala por zonas (Interior, Terraza, Barra…). Libre en
// blanco, ocupada en el color de la marca y «pide la cuenta» en ámbar. Tocar una
// mesa libre la abre; una ocupada, su cuenta. El gerente coloca las mesas
// arrastrándolas y las crea de golpe («1 a 11», «B1 a B3»). Ver docs/MESAS.md

type AddMode = "mesa" | "taburete" | "lote";

const POLL_MS = 8000;
type Pos = Record<string, { x: number; y: number }>;

// Posición inicial de las mesas que aún no están en el plano: en filas.
function autoPlace(tables: Table[], taken: Pos): Pos {
  const out: Pos = {};
  const free = tables.filter((t) => !taken[t.id]);
  const cols = Math.min(6, Math.max(3, Math.ceil(Math.sqrt(free.length * 1.5))));
  free.forEach((t, i) => {
    out[t.id] = { x: 12 + (i % cols) * (76 / Math.max(1, cols - 1)), y: 14 + Math.floor(i / cols) * 22 };
  });
  return out;
}

export default function MesasClient({ tenant, userId }: { tenant: string; userId?: string }) {
  const api = `/api/admin/${tenant}/mesas`;
  const [raw, setRaw] = useState<MapData | null>(null); // lo último que dijo el servidor
  const [offline, setOffline] = useState(false);
  const [error, setError] = useState("");
  const [storeId, setStoreId] = useState<string | null>(null);
  const [zone, setZone] = useState<string>("");
  const [view, setView] = useState<string | null>(null); // cuenta abierta (id de la mesa)
  const [offlineOpen, setOfflineOpen] = useState<{ table: Table; guests: number; label: string } | null>(null); // abrir mesa sin conexión
  const [viewAction, setViewAction] = useState<"round" | "pay" | undefined>(undefined);
  const [notice, setNotice] = useState("");
  const [opening, setOpening] = useState<Table | null>(null);
  const [editing, setEditing] = useState(false);
  const [adding, setAdding] = useState<AddMode | null>(null);
  const [applyingPreset, setApplyingPreset] = useState(false);
  const [editTable, setEditTable] = useState<Table | null>(null);
  const [zoneSheet, setZoneSheet] = useState<"new" | string | null>(null); // nueva zona o la que se edita
  const [combosOpen, setCombosOpen] = useState(false); // combinaciones de mesas para reservas
  const planDirty = useRef(false); // el editor tiene cambios sin guardar
  const [now, setNow] = useState(() => Date.now());

  // Con internet, el plano del servidor (y se guarda en el aparato); sin
  // internet, el último guardado. Encima, lo que espera en la cola.
  const load = useCallback(async () => {
    const key = planKey(tenant, storeId);
    try {
      const res = await fetch(`${api}${storeId ? `?store=${encodeURIComponent(storeId)}` : ""}`, { cache: "no-store" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? "No se pudieron cargar las mesas");
      saveLocal(key, json);
      setRaw(json as MapData);
      setOffline(false);
      setError("");
    } catch (e) {
      if (!isOffline(e)) return setError(e instanceof Error ? e.message : "No se pudieron cargar las mesas");
      const saved = loadLocal<MapData>(key);
      setOffline(true);
      if (saved) {
        setRaw((r) => r ?? saved);
        setError("");
      } else setError("Sin conexión, y las mesas aún no se habían guardado en este aparato. Ábrelas una vez con internet.");
    }
  }, [api, storeId, tenant]);
  const queue = useSyncExternalStore(subscribe, () => JSON.stringify(pendingList()), () => "[]");
  const { data, overlay } = useMemo(() => {
    if (!raw) return { data: null, overlay: new Map() };
    const r = applyQueue(tenant, raw.tables, JSON.parse(queue));
    return { data: { ...raw, tables: r.tables }, overlay: r.overlay };
  }, [raw, queue, tenant]);

  // Se refresca solo (otro camarero abre o cobra una mesa), salvo editando el plano.
  useEffect(() => {
    if (view) return;
    let alive = true;
    const run = () => alive && !document.hidden && load();
    run();
    if (editing) return () => void (alive = false);
    const t = setInterval(() => {
      run();
      setNow(Date.now());
    }, POLL_MS);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [load, view, editing]);

  // Al enviarse lo guardado sin conexión, el plano se pone al día.
  useEffect(() => {
    const onSent = () => void load();
    window.addEventListener(OUTBOX_SENT, onSent);
    return () => window.removeEventListener(OUTBOX_SENT, onSent);
  }, [load]);

  // La carta se guarda en el aparato al entrar, para poder tomar nota si luego se cae internet.
  useEffect(() => {
    fetch(`/api/menu/${tenant}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d && saveLocal(`menu:${tenant}`, d.categories ?? []))
      .catch(() => {});
  }, [tenant]);

  // Zonas del local (también las que aún no tienen mesas, como una terraza recién creada).
  const zones = useMemo(() => [...new Set([...(data?.zones ?? []), ...(data?.tables ?? []).map((t) => t.zone)])], [data]);
  const currentZone = zones.includes(zone) ? zone : (zones[0] ?? "");
  const inZone = useMemo(() => (data?.tables ?? []).filter((t) => t.zone === currentZone), [data, currentZone]);
  const busyCount = (data?.tables ?? []).filter((t) => t.open).length;

  const tapped = view ? data?.tables.find((t) => t.id === view) : undefined;
  // Una mesa junta a otra abre la cuenta de su mesa principal.
  const viewTable = tapped?.open?.joinedTo ? (data?.tables.find((t) => t.open?.orderId === tapped.open?.orderId && !t.open?.joinedTo) ?? tapped) : tapped;
  if (view && viewTable && data)
    return (
      <CuentaView
        key={viewTable.id}
        tenant={tenant}
        table={viewTable}
        overlay={overlay.get(viewTable.id)}
        offlineFreeTables={offline ? data.tables.filter((t) => !t.open).map((t) => ({ id: t.id, name: t.name, zone: t.zone })) : null}
        canCharge={data.canCharge !== false}
        initialAction={viewAction}
        onBack={(opts) => {
          setView(null);
          setViewAction(undefined);
          if (opts?.notice) {
            setNotice(opts.notice);
            setTimeout(() => setNotice(""), 6000);
          }
          load();
        }}
      />
    );

  return (
    <div className="text-[var(--p-ink)] [-webkit-text-size-adjust:100%] [text-size-adjust:100%]">
      <div className={!editing ? "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 sm:flex sm:flex-wrap" : "flex flex-wrap items-center gap-3"}>
        <div className={!editing ? "flex min-w-0 flex-1 flex-col items-start gap-y-0.5 sm:flex-row sm:flex-wrap sm:items-baseline sm:gap-x-3" : "contents"}>
          <h1 className={!editing ? "text-2xl font-semibold tracking-tight sm:text-3xl" : "text-3xl font-semibold tracking-tight sm:text-4xl"}>Mesas</h1>
          {data && data.tables.length > 0 && (
            <span className="text-sm text-[var(--p-muted)]">
              {busyCount} de {data.tables.length} ocupadas
            </span>
          )}
        </div>
        <div className={!editing ? "contents sm:ml-auto sm:flex sm:flex-wrap sm:items-center sm:gap-2" : "ml-auto flex flex-wrap items-center gap-2"}>
          {data && data.stores.length > 1 && (
            <div className={!editing ? "col-span-2 row-start-2 min-w-0 sm:w-auto" : "contents"}>
            <NoraSelect value={data.storeId ?? ""} onChange={(e) => setStoreId(e.target.value)} aria-label="Local" className="rounded-full border border-[var(--p-line)] bg-[var(--p-surface)] px-3 py-2 text-sm">
              {data.stores.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </NoraSelect>
            </div>
          )}
          {data?.canManage && (
            <button type="button" onClick={async () => {
                if (editing && planDirty.current && !(await ask("Hay cambios en el plano sin guardar. ¿Salir sin guardarlos?"))) return;
                planDirty.current = false;
                setEditing((v) => !v);
              }} className={`p-press whitespace-nowrap rounded-full px-4 py-2 text-sm font-semibold ${!editing ? "col-start-2 row-start-1 min-h-11" : ""} ${editing ? "bg-[var(--p-ink)] text-white" : "bg-[var(--p-surface)] shadow-[0_1px_2px_rgba(0,0,0,0.05)]"}`}>
              {editing ? "Terminar" : "Editar mesas"}
            </button>
          )}
        </div>
      </div>

      {error && <p className="mt-4 rounded-2xl bg-[var(--p-accent-soft)] px-4 py-3 text-sm text-[var(--p-accent)]">{error}</p>}
      {notice && (
        <p className="mt-4 rounded-2xl bg-emerald-50 px-4 py-3 text-sm text-emerald-800" role="status">
          {notice}
        </p>
      )}

      {!data ? (
        !error && <p className="py-16 text-center text-sm text-[var(--p-muted)]">Cargando las mesas…</p>
      ) : (
        <>
          {/* Zonas siempre a la vista; el gerente añade más con «+ Nueva zona» */}
          {(zones.length > 0 || data.canManage) && (
            <div className={!editing ? "mt-2 flex min-w-0 items-center gap-2" : "mt-5 flex flex-wrap items-center gap-2"}>
              <nav className={`flex w-fit min-w-0 max-w-full gap-1 rounded-[22px] bg-black/[0.05] p-1 ${!editing ? "overflow-x-auto overscroll-x-contain" : "flex-wrap"}`} aria-label="Zonas">
                {zones.map((z) => {
                  const n = (data.tables ?? []).filter((t) => t.zone === z && t.open).length;
                  return (
                    <button key={z} type="button" onClick={async () => {
                      if (editing && planDirty.current && !(await ask("Hay cambios en el plano sin guardar. ¿Cambiar de zona sin guardarlos?", { confirm: "Cambiar sin guardar", danger: true }))) return;
                      planDirty.current = false;
                      setZone(z);
                    }} aria-pressed={z === currentZone} className={`p-press min-h-11 min-w-20 shrink-0 whitespace-nowrap rounded-full px-4 py-1.5 text-sm font-medium sm:min-w-28 sm:px-6 ${z === currentZone ? "bg-[var(--p-surface)] shadow-[0_1px_3px_rgba(0,0,0,0.12)]" : "text-[var(--p-muted)]"}`}>
                      {z}
                      {n > 0 && <span className="ml-1.5 text-xs text-[var(--p-brand)]">{n}</span>}
                    </button>
                  );
                })}
              </nav>
              {data.canManage && (
                <>
                  <button type="button" onClick={() => setZoneSheet("new")} className="p-press min-h-11 shrink-0 whitespace-nowrap rounded-full bg-[var(--p-surface)] px-3 py-2 text-sm font-semibold shadow-[0_1px_2px_rgba(0,0,0,0.05)] sm:px-4">
                    + Nueva zona
                  </button>
                  {editing && data.tables.length > 1 && (
                    <button type="button" onClick={() => setCombosOpen(true)} className="p-press shrink-0 rounded-full px-4 py-2 text-sm font-semibold text-[var(--p-muted)] hover:bg-black/[0.04]">
                      Combinaciones{data.combos?.length ? ` (${data.combos.length})` : ""}
                    </button>
                  )}
                  {editing && currentZone && (
                    <button type="button" onClick={() => setZoneSheet(currentZone)} className="p-press shrink-0 rounded-full px-4 py-2 text-sm font-semibold text-[var(--p-muted)] hover:bg-black/[0.04]">
                      Editar zona {currentZone}
                    </button>
                  )}
                </>
              )}
            </div>
          )}

          {(inZone.length === 0 && !editing) || !currentZone ? (
            <div className="mt-6 rounded-2xl border border-dashed border-[var(--p-line)] bg-white/60 px-6 py-12 text-center">
              <p className="text-lg font-semibold">{currentZone ? `Todavía no hay mesas en ${currentZone}` : "Todavía no hay mesas"}</p>
              {data.canManage ? (
                <>
                  <p className="mx-auto mt-1 max-w-md text-sm text-[var(--p-muted)]">
                    {currentZone ? "Crea las mesas de esta zona y colócalas en el plano arrastrándolas." : "El plano está vacío. Agrega una zona o crea las primeras mesas."}
                  </p>
                  {tenant === "montecristo" && data.storeId && data.tables.length === 0 && !Object.values(data.fixtures).some((items) => items.length > 0) && (
                    <button type="button" disabled={applyingPreset} className="p-press mr-2 mt-5 rounded-full bg-[var(--p-brand-soft)] px-5 py-2.5 text-sm font-semibold text-[var(--p-brand)]"
                      onClick={async () => {
                        if (!await ask("¿Crear el plano de Montecristo con 15 taburetes y 15 mesas?", { confirm: "Crear plano" })) return;
                        setApplyingPreset(true);
                        try {
                          await post(api, { action: "montecristoPlan", storeId: data.storeId });
                          setZone(MONTECRISTO_ZONE);
                          setNotice("Plano de Montecristo creado.");
                          await load();
                        } catch (e) {
                          setError(e instanceof Error ? e.message : "No se pudo crear el plano");
                        } finally {
                          setApplyingPreset(false);
                        }
                      }}>
                      {applyingPreset ? "Creando plano…" : "Crear plano de Montecristo"}
                    </button>
                  )}
                  <button type="button" onClick={() => setAdding("mesa")} className="p-press mt-5 rounded-full bg-[var(--p-brand)] px-5 py-2.5 text-sm font-semibold text-white">
                    Añadir mesa{currentZone ? ` en ${currentZone}` : ""}
                  </button>
                </>
              ) : (
                <p className="mt-1 text-sm text-[var(--p-muted)]">Pide al gerente que cree las mesas en esta pantalla.</p>
              )}
            </div>
          ) : editing ? (
            <PlanEditor
              key={`${data.storeId}:${currentZone}`}
              tables={inZone}
              fixtures={data.fixtures?.[currentZone] ?? []}
              zone={currentZone}
              storeId={data.storeId}
              onDirty={(d) => (planDirty.current = d)}
              onSaved={load}
              onTapTable={setEditTable}
              onAdd={setAdding}
              api={api}
            />
          ) : (
            <SalaView
              key={data.storeId ?? "default"}
              compact
              preserveAspect={tenant === "montecristo"}
              preferenceKey={userId ? JSON.stringify(["mesas-vista", tenant, userId, data.storeId]) : undefined}
              zone={currentZone}
              tables={inZone}
              allTables={data.tables}
              fixtures={data.fixtures?.[currentZone] ?? []}
              sees={data.sees}
              canCharge={data.canCharge !== false}
              now={now}
              onOpenFree={setOpening}
              onAction={async (t, a) => {
                if (!t.open) return;
                if (a === "bill") {
                  try {
                    const label = `Mesa ${t.name} · pide la cuenta`;
                    const r = t.open.orderId
                      ? await sendOrQueue<{ printed: number }>(`${api}/${t.open.orderId}`, { action: "bill" }, label)
                      : await sendOrQueue<{ printed: number }>(api, { action: "table", op: "bill", tableId: t.id }, label);
                    setNotice(r.queued ? `Sin conexión: la cuenta de la mesa ${t.name} saldrá en la impresora al volver internet` : r.data.printed > 0 ? `Cuenta de la mesa ${t.name} enviada a la impresora` : `Mesa ${t.name} marcada «pide la cuenta» (no hay impresora de tickets)`);
                  } catch (e) {
                    setNotice(e instanceof Error ? e.message : "No se pudo imprimir la cuenta");
                  }
                  setTimeout(() => setNotice(""), 4000);
                  load();
                  return;
                }
                setViewAction(a === "view" ? undefined : a);
                setView(t.id);
              }}
            />
          )}
        </>
      )}

      {opening && (
        <OpenSheet
          table={opening}
          onClose={() => setOpening(null)}
          onSeat={async () => {
            // Llega la reserva: «Llegó» en Reservas abre la mesa con su nombre.
            const r = opening.reservation!;
            const patch = (status: string) => fetch(`/api/admin/${tenant}/reservas/${r.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status }) }).then(async (res) => {
              const d = await res.json().catch(() => ({}));
              if (!res.ok) throw new Error(d.error ?? "No se pudo sentar");
              return d as { opened?: { orderId: string } | null; notice?: string | null };
            });
            if (r.pending) await patch("CONFIRMED");
            const d = await patch("SEATED");
            if (!d.opened) throw new Error(d.notice ?? "No se pudo abrir la mesa");
            setOpening(null);
            await load();
            setViewAction("round");
            setView(opening.id);
          }}
          onOpen={async (guests, label) => {
            try {
              await post<{ orderId: string }>(api, { action: "open", tableId: opening.id, guests, label });
            } catch (e) {
              // Sin conexión: se toma nota igual; la mesa se abre al enviar la ronda.
              if (!(e instanceof TypeError)) throw e;
              setOfflineOpen({ table: opening, guests, label });
              setOpening(null);
              return;
            }
            setOpening(null);
            await load(); // la mesa ya abierta, con su cuenta
            setViewAction("round"); // directo a tomar nota
            setView(opening.id);
          }}
        />
      )}
      {offlineOpen && (
        <RoundComposer
          tenant={tenant}
          orderId={null}
          opening={{ tableId: offlineOpen.table.id, guests: offlineOpen.guests, label: offlineOpen.label }}
          tableName={offlineOpen.table.name}
          onClose={() => setOfflineOpen(null)}
          onSent={(round) => {
            setNotice(round == null ? `Sin conexión: mesa ${offlineOpen.table.name} guardada. Se abrirá y la ronda saldrá en cocina en cuanto vuelva internet` : `Mesa ${offlineOpen.table.name} abierta · ronda ${round} enviada a cocina`);
            setTimeout(() => setNotice(""), 6000);
            setOfflineOpen(null);
            load();
          }}
        />
      )}
      {(adding === "mesa" || adding === "taburete") && data && (
        <AddOneSheet
          key={adding}
          kind={adding}
          zone={currentZone || "Interior"}
          tables={data.tables}
          onClose={() => setAdding(null)}
          onAdd={async (body) => {
            const result = await post<{ created: number }>(api, { action: "addOne", storeId: data.storeId, ...body });
            if (result.created !== 1) throw new Error(`Ya existe «${body.name}» en este local.`);
            setAdding(null);
            setZone(body.zone);
            setNotice(`${adding === "taburete" ? "Taburete" : "Mesa"} ${body.name} añadido${adding === "mesa" ? "a" : ""} en ${body.zone}.`);
            setTimeout(() => setNotice(""), 6000);
            await load();
          }}
        />
      )}
      {adding === "lote" && data && (
        <AddSheet
          zones={zones}
          defaultZone={currentZone || "Interior"}
          onClose={() => setAdding(null)}
          onAdd={async (body) => {
            const r = await post<{ created: number; skipped: number }>(api, { action: "add", storeId: data.storeId, ...body });
            setAdding(null);
            setZone(body.zone);
            await load();
            return r;
          }}
        />
      )}
      {combosOpen && data && (
        <CombosSheet
          tables={data.tables}
          combos={data.combos ?? []}
          onClose={() => setCombosOpen(false)}
          onSave={async (combos) => {
            await post(api, { action: "combos", storeId: data.storeId, combos });
            await load();
          }}
        />
      )}
      {zoneSheet && data && (
        <ZoneSheet
          zone={zoneSheet === "new" ? null : zoneSheet}
          tables={zoneSheet === "new" ? 0 : data.tables.filter((t) => t.zone.toLowerCase() === zoneSheet.toLowerCase()).length}
          onClose={() => setZoneSheet(null)}
          onSave={async (name) => {
            const isNew = zoneSheet === "new";
            await post(api, { action: "zones", storeId: data.storeId, zoneOp: isNew ? "add" : "rename", zone: isNew ? name : zoneSheet, newZone: name });
            setZoneSheet(null);
            setZone(name);
            await load();
          }}
          onRemove={async () => {
            await post(api, { action: "zones", storeId: data.storeId, zoneOp: "remove", zone: zoneSheet });
            setZoneSheet(null);
            setZone("");
            await load();
          }}
        />
      )}
      {editTable && (
        <EditSheet
          table={editTable}
          zones={zones}
          onClose={() => setEditTable(null)}
          onSave={async (body) => {
            await post(api, { action: "update", tableId: editTable.id, ...body });
            setEditTable(null);
            await load();
          }}
          onRemove={async () => {
            await post(api, { action: "remove", tableId: editTable.id });
            setEditTable(null);
            await load();
          }}
        />
      )}
    </div>
  );
}

const TILE = "aspect-square w-[8%] min-w-[44px] max-w-[96px]";
// Barra alta y estrecha: el texto en vertical para que quepa.
const isTall = (f: Fixture) => f.h * 3 > f.w * 4 * 1.5;

const FIXTURE_NEW: Record<Fixture["kind"], Omit<Fixture, "id">> = {
  BAR: { kind: "BAR", x: 30, y: 70, w: 35, h: 8, label: "Barra" },
  WALL: { kind: "WALL", x: 5, y: 50, w: 30, h: 1.5, label: "" },
  LABEL: { kind: "LABEL", x: 40, y: 90, w: 20, h: 6, label: "Texto" },
  DOOR: { kind: "DOOR", x: 5, y: 60, w: 12, h: 8, label: "Entrada", form: "ROUNDED" },
  BATHROOM: { kind: "BATHROOM", x: 75, y: 5, w: 20, h: 12, label: "Baño", form: "ROUNDED" },
};

type Drag = { kind: "table" | "move" | "resize"; id: string; startX: number; startY: number; moved: boolean; orig?: Fixture };

// Editar el plano: seleccionar un elemento muestra sus acciones; arrastrarlo lo mueve.
function PlanEditor({ tables, fixtures, zone, storeId, api, onSaved, onTapTable, onAdd, onDirty }: { tables: Table[]; fixtures: Fixture[]; zone: string; storeId: string | null; api: string; onSaved: () => Promise<void>; onTapTable: (t: Table) => void; onAdd: (mode: AddMode) => void; onDirty: (dirty: boolean) => void }) {
  const box = useRef<HTMLDivElement>(null);
  // Lo guardado y lo arrastrado; las mesas sin sitio (también las recién creadas) se colocan solas.
  const [pos, setPos] = useState<Pos>(() => {
    const p: Pos = {};
    for (const t of tables) if (t.posX != null && t.posY != null) p[t.id] = { x: t.posX, y: t.posY };
    return p;
  });
  const shown = useMemo(() => ({ ...autoPlace(tables, pos), ...pos }), [tables, pos]);
  const [fx, setFx] = useState<Fixture[]>(fixtures);
  const [moved, setMoved] = useState(false);
  const dirty = moved || tables.some((t) => !pos[t.id]);
  // Con llaves: un efecto solo puede devolver una función (en producción, otra cosa rompe la página).
  useEffect(() => {
    onDirty(dirty);
  }, [dirty, onDirty]);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState("");
  const [editFx, setEditFx] = useState<Fixture | null>(null);
  const [selectedId, setSelectedId] = useState<string>();
  const [rotations, setRotations] = useState<Record<string, number>>({});
  const selectedTable = tables.find(t => t.id === selectedId);
  const selectedFixture = fx.find(f => f.id === selectedId);
  const drag = useRef<Drag | null>(null);

  function addFixture(kind: Fixture["kind"]) {
    const f = { ...FIXTURE_NEW[kind], id: `f${Date.now()}` };
    setFx((l) => [...l, f]);
    setMoved(true);
    setSelectedId(f.id);
    if (kind !== "DOOR" && kind !== "BATHROOM") setEditFx(f);
  }

  function move(e: React.PointerEvent) {
    const d = drag.current;
    const rect = box.current?.getBoundingClientRect();
    if (!d || !rect) return;
    if (!d.moved && Math.hypot(e.clientX - d.startX, e.clientY - d.startY) < 6) return;
    d.moved = true;
    const px = ((e.clientX - rect.left) / rect.width) * 100;
    const py = ((e.clientY - rect.top) / rect.height) * 100;
    if (d.kind === "table") {
      setPos((p) => ({ ...p, [d.id]: { x: Math.max(3, Math.min(97, px)), y: Math.max(3, Math.min(97, py)) } }));
    } else if (d.orig) {
      const o = d.orig;
      const dx = ((e.clientX - d.startX) / rect.width) * 100;
      const dy = ((e.clientY - d.startY) / rect.height) * 100;
      const radians = (o.rotation ?? 0) * Math.PI / 180;
      const aspect = rect.width / rect.height;
      const localX = dx * Math.cos(radians) + (dy / aspect) * Math.sin(radians);
      const localY = dy * Math.cos(radians) - dx * aspect * Math.sin(radians);
      setFx((l) =>
        l.map((f) =>
          f.id !== d.id
            ? f
            : d.kind === "move"
              ? { ...f, x: Math.max(0, Math.min(100 - f.w, o.x + dx)), y: Math.max(0, Math.min(100 - f.h, o.y + dy)) }
              : { ...f, w: Math.max(1, Math.min(100 - f.x, o.w + localX)), h: Math.max(1, Math.min(100 - f.y, o.h + localY)) }
        )
      );
    }
    setMoved(true);
  }

  function end() {
    const d = drag.current;
    drag.current = null;
    if (!d || d.moved) return;
    setSelectedId(d.id);
  }

  const start = (kind: Drag["kind"], id: string, e: React.PointerEvent, orig?: Fixture) => {
    e.stopPropagation();
    setSelectedId(id);
    box.current?.setPointerCapture?.(e.pointerId);
    drag.current = { kind, id, startX: e.clientX, startY: e.clientY, moved: false, orig };
  };

  async function save() {
    setSaving(true);
    setMsg("");
    try {
      await post(api, {
        action: "layout", storeId, zone, items: fx,
        positions: tables.flatMap(({ id }) => shown[id] ? [{ id, posX: shown[id].x, posY: shown[id].y, rotation: rotations[id] }] : []),
      });
      setPos(shown);
      setMoved(false);
      setMsg("Plano guardado");
      await onSaved();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "No se pudo guardar el plano");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mt-4">
      <div className="mb-3 flex flex-wrap items-center gap-2 rounded-2xl border border-[var(--p-line)] bg-[var(--p-surface)] p-2">
        <details className="relative">
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 whitespace-nowrap rounded-xl bg-[var(--p-brand-soft)] px-3 text-sm font-semibold text-[var(--p-brand)] [&::-webkit-details-marker]:hidden">
            <Plus aria-hidden="true" size={16} />
            Añadir al plano
            <NoraChevron />
          </summary>
          <div className="absolute left-0 top-full z-30 mt-1 grid w-52 rounded-xl border border-[var(--p-line)] bg-[var(--p-surface)] p-1 shadow-lg">
            {([["mesa", "Mesa"], ["taburete", "Taburete"], ["lote", "Varias mesas"]] as const).map(([mode, label]) => (
              <button key={mode} type="button" className="min-h-11 rounded-lg px-3 text-left text-sm hover:bg-[var(--p-bg)]" onClick={event => {
                const menu = event.currentTarget.closest("details");
                if (menu) menu.open = false;
                onAdd(mode);
              }}>{label}</button>
            ))}
            <div className="my-1 border-t border-[var(--p-line)]" />
            {(["BAR", "WALL", "LABEL", "DOOR", "BATHROOM"] as const).map(kind => (
              <button key={kind} type="button" className="flex min-h-11 items-center gap-2 rounded-lg px-3 text-left text-sm hover:bg-[var(--p-bg)]" onClick={event => {
                const menu = event.currentTarget.closest("details");
                if (menu) menu.open = false;
                addFixture(kind);
              }}>
                {kind === "DOOR" || kind === "BATHROOM" ? <FixtureIcon kind={kind} className="h-4 w-6 text-[var(--p-brand-strong)]" /> : null}
                {kind === "BAR" ? "Mueble de barra" : FIXTURE_NAMES[kind]}
              </button>
            ))}
          </div>
        </details>
        <button type="button" onClick={save} disabled={!dirty || saving} className="p-press ml-auto min-h-11 rounded-xl bg-[var(--p-brand)] px-3 text-sm font-semibold text-white disabled:opacity-50 sm:order-last">
          {saving ? "Guardando…" : "Guardar plano"}
        </button>
        <div className="min-w-0 basis-full sm:flex-1 sm:basis-40">
          <NoraSelect aria-label="Elemento del plano" value={selectedTable || selectedFixture ? selectedId : ""}
            onChange={event => setSelectedId(event.target.value || undefined)}
            className="rounded-xl bg-[var(--p-bg)] px-3 text-sm font-semibold">
            <option value="">Selecciona un elemento</option>
            {tables.length > 0 && <optgroup label="Mesas">{tables.map(t => <option key={t.id} value={t.id}>Mesa {t.name}</option>)}</optgroup>}
            {fx.length > 0 && <optgroup label="Elementos">{fx.map((f, index) => <option key={f.id} value={f.id}>
              {f.kind === "WALL" ? `Pared ${index + 1}` : f.label || FIXTURE_NAMES[f.kind]}
            </option>)}</optgroup>}
          </NoraSelect>
        </div>
        {selectedTable && selectedTable.shape !== "ROUND" && <button type="button" className="min-h-11 rounded-xl bg-[var(--p-brand-soft)] px-3 text-sm font-semibold text-[var(--p-brand)]" onClick={() => {
          setRotations(current => ({ ...current, [selectedTable.id]: ((current[selectedTable.id] ?? selectedTable.rotation ?? 0) + 45) % 360 }));
          setMoved(true);
        }}>Girar 45°</button>}
        {selectedTable && <button type="button" className="min-h-11 px-2 text-sm font-semibold" onClick={() => onTapTable(selectedTable)}>Editar mesa</button>}
        {selectedFixture && <button type="button" className="min-h-11 px-2 text-sm font-semibold" onClick={() => setEditFx(selectedFixture)}>Editar elemento</button>}
      </div>
      {msg && <p className="mb-2 text-sm text-[var(--p-muted)]" role="status">{msg}</p>}
      <div className="-mx-4 overflow-x-auto px-4 pb-2 sm:mx-0 sm:px-0">
      <div
        ref={box}
        onPointerMove={move}
        onPointerUp={end}
        onPointerCancel={() => (drag.current = null)}
        className={`relative mx-auto aspect-[4/3] w-full ${tables.length >= 24 ? "min-w-[670px]" : "min-w-0"} overflow-hidden rounded-3xl bg-[var(--p-surface)] shadow-[0_1px_2px_rgba(0,0,0,0.04)] [background-image:radial-gradient(rgba(0,0,0,0.08)_1px,transparent_1px)] [background-size:24px_24px] lg:max-w-[calc((100vh-19rem)*4/3)]`}
      >
        {fx.map((f) => (
          <div
            key={f.id}
            role="button"
            tabIndex={0}
            aria-label={`${FIXTURE_NAMES[f.kind]}${f.label ? ` «${f.label}»` : ""}: arrastra para moverla o toca para seleccionarla`}
            onPointerDown={(e) => start("move", f.id, e, f)}
            aria-pressed={selectedId === f.id}
            onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setSelectedId(f.id); } }}
            style={{ left: `${f.x}%`, top: `${f.y}%`, width: `${f.w}%`, height: `${f.h}%`, borderRadius: fixtureCorner(f), rotate: `${f.rotation ?? 0}deg` }}
            className={`absolute flex ${selectedId === f.id ? "z-10 outline outline-2 outline-offset-2 outline-[var(--p-brand)]" : ""} cursor-grab touch-none select-none items-center justify-center text-center text-[10px] font-semibold uppercase tracking-wide ring-2 ring-[var(--p-brand-soft)] sm:text-sm ${f.kind === "BAR" ? "rounded-md bg-[var(--p-brand)] opacity-75 text-white" : f.kind === "WALL" ? "rounded-sm bg-neutral-600" : f.kind === "DOOR" || f.kind === "BATHROOM" ? `rounded-md ${FIXTURE_MARKER_STYLE}` : "rounded-md bg-black/[0.03] text-[var(--p-muted)]"}`}
          >
            {f.kind === "WALL" && <span aria-hidden className="absolute left-1/2 top-1/2 h-full min-h-9 w-full min-w-9 -translate-x-1/2 -translate-y-1/2" />}
            {f.kind === "DOOR" || f.kind === "BATHROOM" ? (
              <FixtureIcon kind={f.kind} className="h-3/4 max-h-7 w-3/4 max-w-7" />
            ) : f.kind !== "WALL" && (
              <span className={f.kind === "BAR" && isTall(f) ? "[writing-mode:vertical-rl]" : ""}>{f.label}</span>
            )}
            {selectedId === f.id && (
              <span
                aria-hidden
                onPointerDown={(e) => start("resize", f.id, e, f)}
                className="absolute bottom-0 right-0 z-20 grid size-11 translate-x-1/3 translate-y-1/3 cursor-se-resize touch-none place-items-center"
              ><span className="size-4 rounded-full border-2 border-white bg-[var(--p-brand)] shadow" /></span>
            )}
          </div>
        ))}
        {tables.map((t) => {
          const p = shown[t.id];
          if (!p) return null;
          const angle = t.shape === "ROUND" ? 0 : rotations[t.id] ?? t.rotation ?? 0;
          return (
            <div
              key={t.id}
              role="button"
              tabIndex={0}
              aria-label={`Mesa ${t.name}: arrastra para moverla o toca para seleccionarla`}
              onPointerDown={(e) => start("table", t.id, e)}
              aria-pressed={selectedId === t.id}
              onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setSelectedId(t.id); } }}
              style={{ left: `${p.x}%`, top: `${p.y}%`, rotate: `${angle}deg` }}
              className={`absolute flex ${t.shape === "RECTANGLE" ? "aspect-[3/2] w-[12%] min-w-[60px] max-w-[130px]" : t.shape === "ROUND" && t.seats === 1 ? "aspect-square w-[4%] min-w-[25px] max-w-[52px]" : TILE} ${selectedId === t.id ? "z-10 outline outline-2 outline-offset-2 outline-[var(--p-brand)]" : ""} -translate-x-1/2 -translate-y-1/2 cursor-grab touch-none select-none flex-col items-center justify-center bg-white text-center shadow-[0_2px_8px_rgba(0,0,0,0.18)] ring-2 ring-[var(--p-brand)] active:cursor-grabbing ${t.shape === "ROUND" ? "rounded-full" : "rounded-xl"}`}
            >
              <span className="max-w-full px-1" style={{ rotate: `${-angle}deg` }}>
                <span title={t.name} className="block truncate text-sm font-semibold leading-none sm:text-base">{t.name}</span>
                {t.seats > 1 && <span className="mt-0.5 hidden text-[10px] text-[var(--p-muted)] sm:block">{t.seats} pax</span>}
              </span>
            </div>
          );
        })}
      </div>
      </div>
      {editFx && (
        <FixtureSheet
          f={editFx}
          onClose={() => setEditFx(null)}
          onSave={(fixture) => {
            setFx((l) => l.map((x) => (x.id === editFx.id ? fixture : x)));
            setMoved(true);
            setEditFx(null);
          }}
          onRemove={() => {
            setFx((l) => l.filter((x) => x.id !== editFx.id));
            setMoved(true);
            setEditFx(null);
          }}
        />
      )}
    </div>
  );
}

function FixtureSheet({ f, onClose, onSave, onRemove }: { f: Fixture; onClose: () => void; onSave: (fixture: Fixture) => void; onRemove: () => void }) {
  const [label, setLabel] = useState(f.label);
  const [draft, setDraft] = useState(f);
  function dimensions(w: number, h: number) {
    w = Math.max(1, Math.min(100, w));
    h = Math.max(1, Math.min(100, h));
    setDraft(current => ({
      ...current, w, h,
      x: Math.max(0, Math.min(100 - w, current.x)),
      y: Math.max(0, Math.min(100 - h, current.y)),
    }));
  }
  const name = FIXTURE_NAMES[f.kind];
  return (
    <Sheet
      title={name}
      onClose={onClose}
      footer={
        <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => onSave({ ...draft, label: label.trim().slice(0, 30) })} className="p-press flex-1 rounded-2xl bg-[var(--p-brand)] py-3 text-sm font-semibold text-white">
              Aplicar
            </button>
          <button type="button" onClick={onRemove} className="p-press whitespace-nowrap rounded-2xl px-4 py-3 text-sm font-medium text-[var(--p-accent)] hover:bg-[var(--p-accent-soft)]">
            Quitar {name.toLowerCase()}
          </button>
        </div>
      }
    >
      <div className="mb-4 space-y-3">
        <div className="grid gap-3">
          <label className="text-sm font-medium">
            <span className="flex items-center justify-between">Ancho <span className="tabular-nums">{Number(draft.w.toFixed(1))} %</span></span>
            <input aria-label="Ancho" type="range" min={1} max={100} step={0.1} value={Number(draft.w.toFixed(1))}
              onChange={event => dimensions(event.target.valueAsNumber, draft.h)} className="h-9 w-full accent-[var(--p-brand)]" />
          </label>
          <label className="text-sm font-medium">
            <span className="flex items-center justify-between">Alto <span className="tabular-nums">{Number(draft.h.toFixed(1))} %</span></span>
            <input aria-label="Alto" type="range" min={1} max={100} step={0.1} value={Number(draft.h.toFixed(1))}
              onChange={event => dimensions(draft.w, event.target.valueAsNumber)} className="h-9 w-full accent-[var(--p-brand)]" />
          </label>
        </div>
        <label className="block text-sm font-medium">
          <span className="flex items-center justify-between">Giro <span className="tabular-nums">{draft.rotation ?? 0}°</span></span>
          <input type="range" min={0} max={359} step={1} value={draft.rotation ?? 0}
            onChange={event => setDraft(current => ({ ...current, rotation: event.target.valueAsNumber }))}
            className="h-9 w-full accent-[var(--p-brand)]" />
        </label>
        <div className="flex flex-wrap gap-2">
          {[-15, 15, 90].map(angle => (
            <button key={angle} type="button" onClick={() => setDraft(current => ({
              ...current, rotation: ((current.rotation ?? 0) + angle + 360) % 360,
            }))} className="min-h-11 rounded-xl bg-[var(--p-brand-soft)] px-3 text-sm font-semibold text-[var(--p-brand)]">
              Girar {angle > 0 ? "+" : "−"}{Math.abs(angle)}°
            </button>
          ))}
        </div>
        <label className="block text-sm font-medium">
          Forma
          <span className="relative block">
            <select aria-label="Forma del elemento" value={draft.form ?? "ROUNDED"}
              onChange={(e) => setDraft(current => ({ ...current, form: e.target.value as FixtureForm }))}
              className="mt-1 block min-h-11 w-full appearance-none rounded-xl border border-[var(--p-line)] bg-[var(--p-surface)] pl-3 pr-9">
              {FIXTURE_FORMS.map(form => <option key={form} value={form}>{form === "RECTANGLE" ? "Rectangular" : form === "OVAL" ? "Ovalada" : "Bordes redondeados"}</option>)}
            </select>
            <NoraChevron className="absolute right-3 top-1/2 -translate-y-1/2" />
          </span>
        </label>
      </div>
      {f.kind !== "WALL" && (
        <label className="block text-[13px] font-medium text-[var(--p-muted)]">
          Texto
          <input value={label} onChange={(e) => setLabel(e.target.value)} maxLength={30} placeholder={f.kind === "BAR" ? "Barra" : "Entrada, Cocina, Baños…"} className="mt-1 w-full rounded-xl border border-[var(--p-line)] px-3 py-2.5 text-sm outline-none focus:border-[var(--p-brand)]" />
        </label>
      )}
      <p className="mt-3 text-xs text-[var(--p-muted)]">Los cambios se guardan con «Guardar plano».</p>
    </Sheet>
  );
}

function OpenSheet({ table, onClose, onOpen, onSeat }: { table: Table; onClose: () => void; onOpen: (guests: number, label: string) => Promise<void>; onSeat: () => Promise<void> }) {
  const [guests, setGuests] = useState(Math.min(2, table.seats || 2));
  const [label, setLabel] = useState("");
  const r = table.reservation;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <Sheet
      title={`Abrir mesa ${table.name}`}
      onClose={onClose}
      footer={
        <>
          {error && <p className="mb-2 text-sm text-[var(--p-accent)]">{error}</p>}
          {r && (
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                setError("");
                try {
                  await onSeat();
                } catch (e) {
                  setError(e instanceof Error ? e.message : "No se pudo sentar");
                  setBusy(false);
                }
              }}
              className="p-press mb-2 w-full rounded-2xl bg-[var(--p-brand)] py-3.5 text-base font-semibold text-white disabled:opacity-50"
            >
              {busy ? "Abriendo…" : `Sentar a ${r.name} · ${r.guests} pax`}
            </button>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setError("");
              try {
                await onOpen(guests, label.replace(/\s+/g, " ").trim().slice(0, 30));
              } catch (e) {
                setError(e instanceof Error ? e.message : "No se pudo abrir la mesa");
                setBusy(false);
              }
            }}
            className={`p-press w-full rounded-2xl py-3.5 text-base font-semibold disabled:opacity-50 ${r ? "bg-black/[0.05] text-[var(--p-ink)]" : "bg-[var(--p-brand)] text-white"}`}
          >
            {busy ? "Abriendo…" : r ? "Abrir para otros clientes" : "Abrir y tomar nota"}
          </button>
        </>
      }
    >
      <p className="text-sm text-[var(--p-muted)]">{table.zone} · {table.seats} plazas</p>
      {r && (
        <p className="mt-3 rounded-xl bg-[var(--p-brand-soft)] px-3 py-2.5 text-sm text-[var(--p-brand-strong)]">
          <b>Reservada a las {hhmm(r.at)}</b> · {r.name} · {r.guests} {r.guests === 1 ? "persona" : "personas"}{r.pending ? " · pendiente de confirmar" : ""}
        </p>
      )}
      <div className="mt-4 flex items-center justify-between gap-3">
        <span className="font-medium">Comensales</span>
        <Stepper value={guests} min={1} max={50} onChange={setGuests} label="comensales" />
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        {[1, 2, 3, 4, 5, 6, 8].map((n) => (
          <button key={n} type="button" onClick={() => setGuests(n)} aria-pressed={guests === n} className={`p-press h-10 min-w-10 rounded-full px-3 text-sm font-semibold ${guests === n ? "bg-[var(--p-ink)] text-white" : "bg-black/[0.05]"}`}>
            {n}
          </button>
        ))}
      </div>
      <label className="mt-5 block">
        <span className="font-medium">¿A nombre de quién?</span> <span className="text-sm text-[var(--p-muted)]">(opcional)</span>
        <input value={label} onChange={(e) => setLabel(e.target.value)} maxLength={30} placeholder="Raúl" aria-label="A nombre de quién" className="mt-2 w-full rounded-xl border border-[var(--p-line)] px-4 py-3 text-base" />
        <span className="mt-1 block text-xs text-[var(--p-muted)]">Sale en el plano, en la comanda y en el ticket.</span>
      </label>
    </Sheet>
  );
}

const input = "mt-1 w-full rounded-xl border border-[var(--p-line)] px-3 py-2.5 text-sm outline-none focus:border-[var(--p-brand)]";

function ShapePicker({ value, onChange, roundLabel = "Redonda o taburete" }: { value: Shape; onChange: (s: Shape) => void; roundLabel?: string }) {
  return (
    <div className="mt-1 grid grid-cols-2 gap-2" role="radiogroup" aria-label="Forma">
      {(
        [
          ["SQUARE", "Cuadrada", "rounded-md"],
          ["RECTANGLE", "Rectangular", "rounded-sm scale-x-125"],
          ["ROUND", roundLabel, "rounded-full"],
        ] as const
      ).map(([k, label, r]) => (
        <button key={k} type="button" role="radio" aria-checked={value === k} onClick={() => onChange(k)} className={`flex items-center gap-2 rounded-xl border-2 px-3 py-2.5 text-sm font-medium ${value === k ? "border-[var(--p-ink)]" : "border-[var(--p-line)]"}`}>
          <span aria-hidden className={`h-5 w-5 shrink-0 bg-black/15 ${r}`} />
          {label}
        </button>
      ))}
    </div>
  );
}

function AddOneSheet({ kind, zone, tables, onClose, onAdd }: {
  kind: "mesa" | "taburete";
  zone: string;
  tables: Table[];
  onClose: () => void;
  onAdd: (body: { name: string; zone: string; seats: number; shape: Shape }) => Promise<void>;
}) {
  const stool = kind === "taburete";
  const [name, setName] = useState(() => nextTableName(tables.map((t) => t.name), stool));
  const [seats, setSeats] = useState(4);
  const [shape, setShape] = useState<Shape>("SQUARE");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const cleanName = name.trim().replace(/\s+/g, " ");
  const duplicate = tables.some((t) => t.name.toLowerCase() === cleanName.toLowerCase());
  return (
    <Sheet title={stool ? "Añadir taburete" : "Añadir mesa"} onClose={onClose} footer={
      <>
        {(error || duplicate) && <p role="alert" className="mb-2 text-sm text-[var(--p-accent)]">{error || `Ya existe «${cleanName}» en este local.`}</p>}
        <button type="button" disabled={busy || !cleanName || duplicate}
          onClick={async () => {
            setBusy(true);
            setError("");
            try {
              await onAdd({ name: cleanName, zone, seats: stool ? 1 : seats, shape: stool ? "ROUND" : shape });
            } catch (e) {
              setError(e instanceof Error ? e.message : "No se pudo añadir");
              setBusy(false);
            }
          }}
          className="p-press w-full rounded-2xl bg-[var(--p-brand)] py-3.5 text-base font-semibold text-white disabled:opacity-50">
          {busy ? "Añadiendo…" : `Añadir ${kind}${cleanName ? ` ${cleanName}` : ""}`}
        </button>
      </>
    }>
      <p className="mb-3 text-sm text-[var(--p-muted)]">Zona: <strong>{zone}</strong></p>
      <label className="block text-[13px] font-medium text-[var(--p-muted)]">
        Nombre o número
        <input value={name} onChange={(e) => { setName(e.target.value); setError(""); }}
          maxLength={20} autoFocus className={input} />
      </label>
      {stool ? <p className="mt-4 text-sm">1 plaza · Redondo</p> : (
        <>
          <div className="mt-4 flex items-center justify-between gap-3">
            <span className="text-sm font-medium">Plazas</span>
            <Stepper value={seats} min={1} max={30} onChange={setSeats} label="plazas" />
          </div>
          <p className="mt-4 text-[13px] font-medium text-[var(--p-muted)]">Forma</p>
          <ShapePicker value={shape} onChange={setShape} roundLabel="Redonda" />
        </>
      )}
      <p className="mt-3 text-xs text-[var(--p-muted)]">Después puedes arrastrar {stool ? "el taburete" : "la mesa"} a su sitio y guardar el plano.</p>
    </Sheet>
  );
}

function AddSheet({ zones, defaultZone, onClose, onAdd }: { zones: string[]; defaultZone: string; onClose: () => void; onAdd: (b: { zone: string; prefix: string; from: number; to: number; seats: number; shape: Shape }) => Promise<{ created: number; skipped: number }> }) {
  const [zone, setZone] = useState(defaultZone);
  const [prefix, setPrefix] = useState("");
  const [from, setFrom] = useState("1");
  const [to, setTo] = useState(zones.length ? "1" : "10");
  const [seats, setSeats] = useState(4);
  const [shape, setShape] = useState<Shape>("SQUARE");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const a = Number(from) || 0;
  const b = Number(to) || 0;
  const n = b >= a && a > 0 ? Math.min(b - a + 1, 100) : 0;
  return (
    <Sheet
      title="Añadir mesas"
      onClose={onClose}
      footer={
        <>
          {error && <p className="mb-2 text-sm text-[var(--p-accent)]">{error}</p>}
          <button
            type="button"
            disabled={busy || !n || !zone.trim()}
            onClick={async () => {
              setBusy(true);
              setError("");
              try {
                await onAdd({ zone: zone.trim(), prefix, from: a, to: b, seats, shape });
              } catch (e) {
                setError(e instanceof Error ? e.message : "No se pudieron crear");
                setBusy(false);
              }
            }}
            className="p-press w-full rounded-2xl bg-[var(--p-brand)] py-3.5 text-base font-semibold text-white disabled:opacity-50"
          >
            {busy ? "Creando…" : n ? `Crear ${n} ${n === 1 ? "mesa" : "mesas"}: ${prefix}${a}${n > 1 ? ` a ${prefix}${b}` : ""}` : "Indica cuántas"}
          </button>
        </>
      }
    >
      <label className="block text-[13px] font-medium text-[var(--p-muted)]">
        Zona
        <input value={zone} onChange={(e) => setZone(e.target.value.slice(0, 30))} list="mesas-zonas" placeholder="Interior, Terraza, Barra…" className={input} />
        <datalist id="mesas-zonas">
          {["Interior", "Terraza", "Barra", ...zones].filter((z, i, all) => all.indexOf(z) === i).map((z) => (
            <option key={z} value={z} />
          ))}
        </datalist>
      </label>
      <div className="mt-3 grid grid-cols-3 gap-2">
        <label className="block text-[13px] font-medium text-[var(--p-muted)]">
          Letra (opcional)
          <input value={prefix} onChange={(e) => setPrefix(e.target.value.replace(/\s/g, "").slice(0, 4))} placeholder="B, T…" className={input} />
        </label>
        <label className="block text-[13px] font-medium text-[var(--p-muted)]">
          Desde
          <input value={from} onChange={(e) => setFrom(e.target.value.replace(/\D/g, "").slice(0, 3))} inputMode="numeric" className={input} />
        </label>
        <label className="block text-[13px] font-medium text-[var(--p-muted)]">
          Hasta
          <input value={to} onChange={(e) => setTo(e.target.value.replace(/\D/g, "").slice(0, 3))} inputMode="numeric" className={input} />
        </label>
      </div>
      <div className="mt-4 flex items-center justify-between gap-3">
        <span className="text-sm font-medium">Plazas por mesa</span>
        <Stepper value={seats} min={1} max={30} onChange={setSeats} label="plazas" />
      </div>
      <p className="mt-4 text-[13px] font-medium text-[var(--p-muted)]">Forma</p>
      <ShapePicker value={shape} onChange={setShape} />
      <p className="mt-3 text-xs text-[var(--p-muted)]">Si alguna ya existe, no se duplica. Después las colocas en el plano con «Editar mesas».</p>
    </Sheet>
  );
}

function EditSheet({ table, zones, onClose, onSave, onRemove }: { table: Table; zones: string[]; onClose: () => void; onSave: (b: { name: string; zone: string; seats: number; shape: Shape }) => Promise<void>; onRemove: () => Promise<void> }) {
  const [name, setName] = useState(table.name);
  const [zone, setZone] = useState(table.zone);
  const [seats, setSeats] = useState(table.seats);
  const [shape, setShape] = useState<Shape>(table.shape);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se ha podido hacer");
      setBusy(false);
    }
  };
  return (
    <Sheet
      title={`Mesa ${table.name}`}
      onClose={onClose}
      footer={
        <>
          {error && <p className="mb-2 text-sm text-[var(--p-accent)]">{error}</p>}
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy || !name.trim()} onClick={() => run(() => onSave({ name: name.trim(), zone: zone.trim() || table.zone, seats, shape }))} className="p-press flex-1 rounded-2xl bg-[var(--p-brand)] py-3 text-sm font-semibold text-white disabled:opacity-50">
              Guardar
            </button>
            <button type="button" disabled={busy} onClick={async () => (await ask(`¿Quitar la mesa ${table.name}?`)) && run(onRemove)} className="p-press whitespace-nowrap rounded-2xl px-4 py-3 text-sm font-medium text-[var(--p-accent)] hover:bg-[var(--p-accent-soft)]">
              Quitar mesa
            </button>
          </div>
        </>
      }
    >
      <div className="grid grid-cols-2 gap-2">
        <label className="block text-[13px] font-medium text-[var(--p-muted)]">
          Nombre
          <input value={name} onChange={(e) => setName(e.target.value.slice(0, 20))} className={input} />
        </label>
        <label className="block text-[13px] font-medium text-[var(--p-muted)]">
          Zona
          <input value={zone} onChange={(e) => setZone(e.target.value.slice(0, 30))} list="mesas-zonas-edit" className={input} />
          <datalist id="mesas-zonas-edit">
            {zones.map((z) => (
              <option key={z} value={z} />
            ))}
          </datalist>
        </label>
      </div>
      <div className="mt-4 flex items-center justify-between gap-3">
        <span className="text-sm font-medium">Plazas</span>
        <Stepper value={seats} min={1} max={30} onChange={setSeats} label="plazas" />
      </div>
      <p className="mt-4 text-[13px] font-medium text-[var(--p-muted)]">Forma</p>
      <ShapePicker value={shape} onChange={setShape} />
      {zone.trim() !== table.zone && <p className="mt-3 text-xs text-[var(--p-muted)]">Al cambiarla de zona habrá que volver a colocarla en el plano.</p>}
    </Sheet>
  );
}

// Nueva zona, o cambiar el nombre o quitar una (solo si ya no tiene mesas).
function ZoneSheet({ zone, tables, onClose, onSave, onRemove }: { zone: string | null; tables: number; onClose: () => void; onSave: (name: string) => Promise<void>; onRemove: () => Promise<void> }) {
  const [name, setName] = useState(zone ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se ha podido hacer");
      setBusy(false);
    }
  };
  const clean = name.trim();
  return (
    <Sheet
      title={zone ? `Zona ${zone}` : "Nueva zona"}
      onClose={onClose}
      footer={
        <>
          {error && <p className="mb-2 text-sm text-[var(--p-accent)]">{error}</p>}
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy || !clean || clean === zone} onClick={() => run(() => onSave(clean))} className="p-press flex-1 rounded-2xl bg-[var(--p-brand)] py-3 text-sm font-semibold text-white disabled:opacity-50">
              {zone ? "Guardar" : "Crear zona"}
            </button>
            {zone && tables === 0 && (
              <button type="button" disabled={busy} onClick={async () => (await ask(`¿Quitar la zona ${zone}?`)) && run(onRemove)} className="p-press whitespace-nowrap rounded-2xl px-4 py-3 text-sm font-medium text-[var(--p-accent)] hover:bg-[var(--p-accent-soft)]">
                Quitar zona
              </button>
            )}
          </div>
        </>
      }
    >
      <label className="block text-[13px] font-medium text-[var(--p-muted)]">
        Nombre
        <input value={name} onChange={(e) => setName(e.target.value.slice(0, 30))} onKeyDown={(e) => e.key === "Enter" && clean && clean !== zone && !busy && run(() => onSave(clean))} placeholder="Terraza, Salón, Barra, Planta alta…" className={input} autoFocus />
      </label>
      {zone && <p className="mt-3 text-xs text-[var(--p-muted)]">Sus mesas y su plano pasan al nombre nuevo.{tables > 0 && ` Para quitar la zona, quita antes sus ${tables} ${tables === 1 ? "mesa" : "mesas"} o pásalas a otra zona.`}</p>}
      {!zone && <p className="mt-3 text-xs text-[var(--p-muted)]">Después puedes añadir mesas o taburetes desde el plano.</p>}
    </Sheet>
  );
}

// Combinaciones de mesas para reservas: qué mesas se pueden unir y para
// cuántas personas. Reservas las sugiere cuando ninguna mesa suelta tiene sitio.
const PRIORITY = [
  { v: 1, label: "Primero" },
  { v: 2, label: "Normal" },
  { v: 3, label: "Último" },
];
function CombosSheet({ tables, combos, onClose, onSave }: { tables: Table[]; combos: TableCombo[]; onClose: () => void; onSave: (combos: TableCombo[]) => Promise<void> }) {
  const [list, setList] = useState(combos);
  const [picked, setPicked] = useState<string[]>([]);
  const [min, setMin] = useState(2);
  const [max, setMax] = useState(4);
  const [priority, setPriority] = useState(2);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const name = (id: string) => tables.find((t) => t.id === id)?.name ?? "?";
  const zones = [...new Set(tables.map((t) => t.zone))];
  const seatsOf = (ids: string[]) => ids.reduce((a, id) => a + (tables.find((t) => t.id === id)?.seats ?? 0), 0);
  async function persist(next: TableCombo[]) {
    setBusy(true);
    setError("");
    try {
      await onSave(next);
      setList(next);
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar");
      return false;
    } finally {
      setBusy(false);
    }
  }
  const toggle = (id: string) => {
    const next = picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id];
    setPicked(next);
    const seats = seatsOf(next);
    if (seats) setMax(seats);
  };
  return (
    <Sheet
      title="Combinaciones de mesas"
      wide
      onClose={onClose}
      footer={
        <>
          {error && <p className="mb-2 text-sm text-[var(--p-accent)]" role="alert">{error}</p>}
          <button
            type="button"
            disabled={busy || picked.length < 2}
            onClick={async () => {
              if (await persist([...list, { id: `c${Date.now()}`, tables: picked, min, max: Math.max(min, max), priority }])) setPicked([]);
            }}
            className="p-press w-full rounded-2xl bg-[var(--p-brand)] py-3 text-sm font-semibold text-white disabled:opacity-50"
          >
            {picked.length < 2 ? "Elige 2 mesas o más para unirlas" : `Añadir ${picked.length > 1 ? "Mesas" : "Mesa"} ${picked.map(name).join(" + ")} · ${min}–${Math.max(min, max)} personas`}
          </button>
        </>
      }
    >
      <p className="text-sm text-[var(--p-muted)]">Para grupos que no caben en una mesa: Reservas propone estas mesas juntas cuando ninguna suelta tiene sitio.</p>
      {list.length > 0 && (
        <ul className="mt-4 divide-y divide-[var(--p-line)] rounded-2xl bg-black/[0.03]">
          {list.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-3 px-3 py-2.5 text-sm">
              <span className="min-w-0 flex-1 font-semibold">Mesas {c.tables.map(name).join(" + ")}</span>
              <span className="text-[var(--p-muted)]">{c.min}–{c.max} pax · {PRIORITY.find((p) => p.v === c.priority)?.label}</span>
              <button type="button" disabled={busy} onClick={async () => (await ask(`¿Quitar la combinación ${c.tables.map(name).join(" + ")}?`)) && persist(list.filter((x) => x.id !== c.id))} className="p-press rounded-full px-3 py-1.5 text-sm font-medium text-[var(--p-accent)] hover:bg-[var(--p-accent-soft)]">
                Quitar
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-5 text-sm font-semibold">Nueva combinación</p>
      {zones.map((z) => (
        <div key={z} className="mt-3">
          <p className="text-[13px] font-medium text-[var(--p-muted)]">{z}</p>
          <div className="mt-1 flex flex-wrap gap-1.5">
            {tables.filter((t) => t.zone === z).map((t) => (
              <button key={t.id} type="button" onClick={() => toggle(t.id)} aria-pressed={picked.includes(t.id)} className={`p-press h-11 min-w-11 rounded-xl px-3 text-sm font-semibold ${picked.includes(t.id) ? "bg-[var(--p-brand)] text-white" : "bg-black/[0.05]"}`}>
                {t.name}
              </button>
            ))}
          </div>
        </div>
      ))}
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <div className="flex items-center justify-between gap-3">
          <span className="text-sm font-medium">Mínimo</span>
          <Stepper value={min} min={1} max={200} onChange={(v) => (setMin(v), setMax((m) => Math.max(m, v)))} label="personas como mínimo" />
        </div>
        <div className="flex items-center justify-between gap-3">
          <span className="text-sm font-medium">Máximo</span>
          <Stepper value={max} min={min} max={200} onChange={setMax} label="personas como máximo" />
        </div>
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <span className="text-sm font-medium">Prioridad</span>
        <div className="flex gap-1 rounded-full bg-black/[0.05] p-1" role="radiogroup" aria-label="Prioridad">
          {PRIORITY.map((p) => (
            <button key={p.v} type="button" role="radio" aria-checked={priority === p.v} onClick={() => setPriority(p.v)} className={`p-press rounded-full px-3 py-1.5 text-sm font-semibold ${priority === p.v ? "bg-[var(--p-surface)] shadow-[0_1px_3px_rgba(0,0,0,0.12)]" : "text-[var(--p-muted)]"}`}>
              {p.label}
            </button>
          ))}
        </div>
      </div>
    </Sheet>
  );
}
