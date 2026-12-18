"use client";

import { publicStorefrontUrl } from "@/app/lib/publicStorefrontUrl";

import AnchoredMenu from "@/app/components/AnchoredMenu";
import { playOrderChime, soundEnabled } from "./sound";
import Link from "next/link";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { usePathname, useRouter } from "next/navigation";
import { NorappLogo } from "../NorappSplash";
import InstallApp from "./InstallApp";
import { forgetOfflinePages } from "./PanelOffline";

// Barra lateral del panel: translúcida con desenfoque (estilo Apple), iconos de
// línea y el elemento activo con el color de la marca del restaurante (--p-brand).
// Marca NorApp (como Shopify): el logo de NorApp arriba y el restaurante abajo;
// al pulsar el restaurante se abre su menú (carta pública, mi cuenta, cerrar
// sesión). Marca propia (Estafetén y su franquicia, lib/ownBrand.ts): el logo del
// restaurante arriba y esas opciones sueltas abajo.
// En pantallas grandes el menú se puede plegar a una franja de iconos («Ocultar
// menú») para dar más sitio a la pantalla; se recuerda en este dispositivo y
// <html> lleva la clase menu-mini para lo que va fijo (barras de abajo).

const MINI_KEY = "norapp-menu-mini";
const miniListeners = new Set<() => void>();
const readMini = () => {
  try {
    return localStorage.getItem(MINI_KEY) === "1";
  } catch {
    return false;
  }
};
function setMiniStored(v: boolean) {
  try {
    if (v) localStorage.setItem(MINI_KEY, "1");
    else localStorage.removeItem(MINI_KEY);
  } catch {}
  miniListeners.forEach((l) => l());
}
const subscribeMini = (l: () => void) => {
  miniListeners.add(l);
  return () => miniListeners.delete(l);
};

type IconName = "home" | "orders" | "cash" | "tables" | "users" | "partners" | "menu" | "costs" | "chart" | "brush" | "gear" | "files" | "invoice" | "kitchen" | "calendar" | "external" | "logout" | "help" | "links" | "gift";

// Iconos del menú: cada uno es el objeto real de su sección (caja registradora,
// bolsa de pedido, mesa con sillas, gorro de cocinero, tenedor y cuchillo…) para
// reconocerlo sin leer. Ver docs/USABILIDAD.md
function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  const paths: Record<IconName, React.ReactNode> = {
    home: (
      <>
        <path d="M3 10.5 12 3l9 7.5" />
        <path d="M5 9v11h14V9" />
        <path d="M10 20v-6h4v6" />
      </>
    ),
    // Caja registradora: pantalla arriba, teclas y cajón
    cash: (
      <>
        <path d="M8 3h8v5H8z" />
        <path d="M5 8h14l1 7H4z" />
        <path d="M3 15h18v5a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z" />
        <path d="M8 11.5h.01M12 11.5h.01M16 11.5h.01M10 18h4" />
      </>
    ),
    // Pedido: bolsa para llevar con asas
    orders: (
      <>
        <path d="M5 8h14l-1.2 12a1 1 0 0 1-1 .9H7.2a1 1 0 0 1-1-.9z" />
        <path d="M9 10V7a3 3 0 0 1 6 0v3" />
      </>
    ),
    // Mesa redonda con cuatro sillas, vista desde arriba
    tables: (
      <>
        <circle cx="12" cy="12" r="4.5" />
        <rect x="9.5" y="2" width="5" height="2.6" rx="1.2" />
        <rect x="9.5" y="19.4" width="5" height="2.6" rx="1.2" />
        <rect x="2" y="9.5" width="2.6" height="5" rx="1.2" />
        <rect x="19.4" y="9.5" width="2.6" height="5" rx="1.2" />
      </>
    ),
    // Reservas: calendario con ✓
    calendar: (
      <>
        <rect x="3.5" y="5" width="17" height="15" rx="2" />
        <path d="M3.5 10h17M8 3v4M16 3v4" />
        <path d="M9 15l2 2 4-4" />
      </>
    ),
    // Pantalla de cocina: gorro de cocinero
    kitchen: (
      <>
        <path d="M7 17v3a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1v-3" />
        <path d="M7 17a4 4 0 0 1-1.5-7.7A4.5 4.5 0 0 1 12 5a4.5 4.5 0 0 1 6.5 4.3A4 4 0 0 1 17 17z" />
        <path d="M7 17h10" />
      </>
    ),
    // Factura: ticket con €
    invoice: (
      <>
        <path d="M6 3h12v18l-2-1.4-2 1.4-2-1.4-2 1.4-2-1.4L6 21z" />
        <path d="M14.5 9.2A2.6 2.6 0 0 0 10 11v1.5a2.6 2.6 0 0 0 4.5 1.8M9 11.2h4M9 13.2h4" />
      </>
    ),
    // Carta: tenedor y cuchillo
    menu: (
      <>
        <path d="M7 3v8M5 3v5a2 2 0 0 0 4 0V3M7 11v10" />
        <path d="M17 21V3c-2 1.5-3 4-3 7v3h3" />
      </>
    ),
    // Archivos: fotos
    files: (
      <>
        <rect x="3" y="5" width="18" height="15" rx="2" />
        <circle cx="8.5" cy="10" r="1.5" />
        <path d="M21 16l-5-5-8 9" />
      </>
    ),
    users: (
      <>
        <circle cx="9" cy="8" r="3.5" />
        <path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6" />
        <path d="M16 4.5a3.5 3.5 0 0 1 0 7M18.5 14.4c1.9.8 3 2.8 3 5.6" />
      </>
    ),
    // Colaboradores: apretón de manos
    partners: (
      <>
        <path d="M2 9l3-3 3 1M22 9l-3-3-4 1.5-4.5 3a1.5 1.5 0 0 0 2 2.2L15 10l4 4" />
        <path d="M5 6v8l5 5a1.4 1.4 0 0 0 2-2M10 15l3 3a1.4 1.4 0 0 0 2-2M13 13l3 3a1.4 1.4 0 0 0 2-2l-1-1M19 14V6" />
      </>
    ),
    // Informes: gráfica que sube
    chart: (
      <>
        <path d="M3 3v17a1 1 0 0 0 1 1h17" />
        <path d="M7 15l4-4 3 3 6-6M16 8h4v4" />
      </>
    ),
    // Costes: monedas
    costs: (
      <>
        <ellipse cx="9" cy="6" rx="6" ry="2.5" />
        <path d="M3 6v4c0 1.4 2.7 2.5 6 2.5s6-1.1 6-2.5V6" />
        <path d="M3 10v4c0 1.4 2.7 2.5 6 2.5 1 0 2-.1 2.8-.3" />
        <circle cx="17" cy="16" r="4.5" />
        <path d="M17 14v4M15.5 16h3" />
      </>
    ),
    brush: (
      <>
        <path d="M14 4l6 6-8.5 8.5a3 3 0 0 1-4.2 0l-1.8-1.8a3 3 0 0 1 0-4.2z" />
        <path d="M4 20c0-2 1-3 3-3" />
      </>
    ),
    // Engranaje con dientes
    gear: (
      <>
        <circle cx="12" cy="12" r="3" />
        <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 0 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 0 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 0 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 0 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
      </>
    ),
    help: (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="M9.5 9.5a2.5 2.5 0 015 .5c0 1.7-2.5 2-2.5 3.5M12 17h.01" />
      </>
    ),
    gift: <><rect x="3" y="8" width="18" height="4" rx="1"/><path d="M5 12v9h14v-9M12 8v13M12 8C5 8 5 2 9 3c2 0 3 5 3 5s1-5 3-5c4-1 4 5-3 5z"/></>,
    links: <path d="M10 13a4 4 0 0 0 6 0l4-4a4 4 0 0 0-6-6l-2 2M14 11a4 4 0 0 0-6 0l-4 4a4 4 0 0 0 6 6l2-2" />,
    external: <path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" />,
    logout: <path d="M15 4h4a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-4M10 17l5-5-5-5M15 12H3" />,
  };
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {paths[name]}
    </svg>
  );
}

// Cuadradito del icono con los colores del restaurante (--p-brand y su tono
// suave), como el resto del panel: se lee bien aunque la marca sea clara. En la
// fila activa (fondo --p-brand) va en blanco con el icono de la marca.
function Tile({ name, active }: { name: IconName; active?: boolean }) {
  return (
    <span className={`side-tile flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[var(--p-brand)] ${active ? "bg-white shadow-[0_1px_2px_rgba(0,0,0,0.15)]" : "bg-[var(--p-brand-soft)]"}`}>
      <Icon name={name} size={17} />
    </span>
  );
}

type NavItem = {
  label: string;
  href: string;
  icon: IconName;
  exact?: boolean;
  managerOnly?: boolean; // oculto para STORE_MANAGER
  takingsOnly?: boolean; // solo con el permiso «Ve lo recaudado»
  area?: "pedidos" | "caja" | "mesas" | "facturas" | "reports"; // pantallas del día a día: según el puesto (lib/roles.ts)
  group: string; // apartado del menú: así se encuentra cada cosa por lo que es
};

function buildNav(tenant: string): NavItem[] {
  const base = `/admin/${tenant}`;
  return [
    // El día a día del servicio, en el orden en que se usa
    { label: "Inicio", href: `${base}/home`, icon: "home", exact: true, managerOnly: true, group: "" },
    { label: "Caja", href: `${base}/caja`, icon: "cash", area: "caja", group: "Día a día" },
    { label: "Pedidos", href: `${base}/pedidos`, icon: "orders", area: "pedidos", group: "Día a día" },
    { label: "Mesas", href: `${base}/mesas`, icon: "tables", area: "mesas", group: "Día a día" },
    { label: "Reservas", href: `${base}/reservas`, icon: "calendar", area: "mesas", group: "Día a día" },
    { label: "Pantalla de cocina", href: `${base}/cocina`, icon: "kitchen", area: "pedidos", group: "Día a día" },
    { label: "Facturas", href: `${base}/facturas`, icon: "invoice", area: "facturas", group: "Día a día" },
    // Lo que se vende y cómo se enseña
    { label: "Carta", href: `${base}/carta`, icon: "menu", managerOnly: true, group: "Tu carta" },
    { label: "Archivos", href: `${base}/archivos`, icon: "files", managerOnly: true, group: "Tu carta" },
    // Quién compra y quién trae clientes
    { label: "Clientes", href: `${base}/clientes`, icon: "users", managerOnly: true, group: "Marketing" },
    { label: "Promoción web", href: `${base}/marketing-web`, icon: "brush", managerOnly: true, group: "Marketing" },
    { label: "Colaboradores", href: `${base}/colaboradores`, icon: "partners", managerOnly: true, group: "Marketing" },
    { label: "NoraLinks", href: `${base}/noralinks`, icon: "links", managerOnly: true, group: "Marketing" },
    { label: "Tarjetas regalo", href: `${base}/tarjetas-regalo`, icon: "gift", managerOnly: true, group: "Marketing" },
    { label: "Equipo", href: `${base}/equipo`, icon: "users", managerOnly: true, group: "Gestión" },
    // Los números del negocio
    { label: "Informes", href: `${base}/informes`, icon: "chart", area: "reports", takingsOnly: true, group: "Números" },
    { label: "Costes", href: `${base}/costes`, icon: "costs", managerOnly: true, group: "Números" },
  ];
}

export default function AdminSidebar({
  tenant,
  tenantName,
  logoUrl,
  user,
  ownBrand = false,
  canManage,
  seesTakings = false,
  areas = { pedidos: true, caja: true, mesas: true, facturas: true, reports: true },
}: {
  tenant: string;
  tenantName: string;
  logoUrl: string | null;
  user: { email: string; puesto: string };
  ownBrand?: boolean;
  canManage: boolean;
  seesTakings?: boolean;
  areas?: Record<"pedidos" | "caja" | "mesas" | "facturas" | "reports", boolean>;
}) {
  const currentPath = usePathname();
  const pathname = currentPath === "/manager" ? `/admin/${tenant}/home` : currentPath;
  const router = useRouter();
  const sections = buildNav(tenant);
  const nav = sections.filter((item) => (canManage || !item.managerOnly) && (seesTakings || !item.takingsOnly) && (!item.area || areas[item.area]));
  const [open, setOpen] = useState(false);
  const [menu, setMenu] = useState(false);
  const mini = useSyncExternalStore(subscribeMini, readMini, () => false);
  // En el menú plegado, la etiqueta acompaña al foco de teclado.
  const [tip, setTip] = useState<{ text: string; y: number } | null>(null);
  const showTip = (target: EventTarget | null) => {
    const el = (target as HTMLElement | null)?.closest?.("[data-tip]") as HTMLElement | null;
    if (!mini || !el?.matches(":focus-visible") || !window.matchMedia("(min-width: 1024px)").matches) return setTip(null);
    const r = el.getBoundingClientRect();
    setTip({ text: el.dataset.tip ?? "", y: r.top + r.height / 2 });
  };
  useEffect(() => {
    document.documentElement.classList.toggle("menu-mini", mini);
    return () => document.documentElement.classList.remove("menu-mini");
  }, [mini]);
  // Puntitos con número: pedidos nuevos sin aceptar y reservas por confirmar o en espera.
  const [counts, setCounts] = useState<{ pedidos: number; reservas: number }>({ pedidos: 0, reservas: 0 });
  // Reserva nueva desde la web: aviso flotante con sonido (una vez por reserva).
  const [nueva, setNueva] = useState<{ id: string; name: string; guests: number; startsAt: string; status: string } | null>(null);
  const shown = useRef<Set<string>>(new Set());
  useEffect(() => {
    let alive = true;
    const load = () => {
      if (document.hidden) return;
      fetch(`/api/admin/${tenant}/avisos`, { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (!alive || !d) return;
          setCounts({ pedidos: d.pedidos ?? 0, reservas: d.reservas ?? 0 });
          const n = d.nuevaReserva;
          if (n && !shown.current.has(n.id) && !window.location.pathname.endsWith("/reservas")) {
            shown.current.add(n.id);
            setNueva(n);
            if (soundEnabled()) playOrderChime();
          }
        })
        .catch(() => {});
    };
    load();
    const t = setInterval(load, 20_000);
    document.addEventListener("visibilitychange", load);
    window.addEventListener("panel-avisos", load); // otra pantalla acaba de atender algo
    return () => {
      alive = false;
      clearInterval(t);
      document.removeEventListener("visibilitychange", load);
      window.removeEventListener("panel-avisos", load);
    };
  }, [tenant, pathname]);
  const badgeOf = (href: string) => (href.endsWith("/pedidos") ? counts.pedidos : href.endsWith("/reservas") ? counts.reservas : 0);
  const anyBadge = counts.pedidos + counts.reservas > 0;
  const menuRef = useRef<HTMLButtonElement>(null);

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => null);
    forgetOfflinePages();
    router.replace(`/admin/${tenant}/login`);
  }

  // Configuración va a pantalla completa (como Shopify): sin barra lateral.
  const inSettings = pathname.startsWith(`/admin/${tenant}/configuracion`);

  const isActive = (item: NavItem) => pathname === item.href || (!item.exact && pathname.startsWith(item.href + "/"));
  const base = `/admin/${tenant}`;
  const pageTitle = pathname === `${base}/pedidos/telefono` ? "Pedido telefónico"
    : pathname === `${base}/personalizacion` ? "Personalización"
    : pathname === `${base}/cuenta` ? "Mi cuenta"
    : pathname === `${base}/ayuda` ? "Ayuda"
    : sections.find(isActive)?.label ?? "Inicio";

  const mobileEdge = useRef<HTMLDivElement>(null);
  const mobileToggle = useRef<HTMLButtonElement>(null);
  const mobileClose = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (inSettings) return;
    const mobile = window.matchMedia("(width < 64rem)");
    const edge = mobileEdge.current;
    let gesture: { x: number; y: number; id: number } | null = null;

    function start(event: TouchEvent) {
      gesture = null;
      if (!mobile.matches || event.touches.length !== 1) return;
      const touch = event.touches[0];
      const target = event.target instanceof Element ? event.target : null;
      if (open ? !target?.closest("#panel-navigation") : target !== edge) return;
      if (target?.closest("input, textarea, select, [contenteditable], [role=slider]")) return;
      // En Safari, reservar el toque inicial evita que el gesto active Atrás.
      if (!open && event.cancelable) event.preventDefault();
      gesture = { x: touch.clientX, y: touch.clientY, id: touch.identifier };
    }

    function move(event: TouchEvent) {
      if (!gesture) return;
      const touch = event.touches[0];
      if (event.touches.length !== 1 || touch.identifier !== gesture.id ||
        Math.abs(touch.clientY - gesture.y) > 24 && Math.abs(touch.clientY - gesture.y) > Math.abs(touch.clientX - gesture.x)) {
        gesture = null;
      }
    }

    function end(event: TouchEvent) {
      const touch = Array.from(event.changedTouches).find((point) => point.identifier === gesture?.id);
      if (gesture && touch && mobile.matches) {
        const distance = (touch.clientX - gesture.x) * (open ? -1 : 1);
        if (distance >= 64 && distance > Math.abs(touch.clientY - gesture.y) * 1.6) {
          setOpen(!open);
          if (open) mobileToggle.current?.focus({ preventScroll: true });
        }
      }
      gesture = null;
    }

    function cancel() {
      gesture = null;
    }

    function keydown(event: KeyboardEvent) {
      if (event.key === "Escape" && open && !menu && mobile.matches) {
        setOpen(false);
        mobileToggle.current?.focus({ preventScroll: true });
      }
    }

    window.addEventListener("touchstart", start, { passive: false });
    window.addEventListener("touchmove", move, { passive: true });
    window.addEventListener("touchend", end, { passive: true });
    window.addEventListener("touchcancel", cancel);
    window.addEventListener("keydown", keydown);
    return () => {
      window.removeEventListener("touchstart", start);
      window.removeEventListener("touchmove", move);
      window.removeEventListener("touchend", end);
      window.removeEventListener("touchcancel", cancel);
      window.removeEventListener("keydown", keydown);
    };
  }, [inSettings, open, menu]);

  useEffect(() => {
    if (open && !inSettings && window.matchMedia("(width < 64rem)").matches) {
      mobileClose.current?.focus({ preventScroll: true });
    }
  }, [inSettings, open]);

  const brandMark = logoUrl ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={logoUrl} alt={tenantName} className="h-9 w-9 rounded-xl object-contain" />
  ) : (
    <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--p-brand)] text-sm font-semibold text-white">{tenantName.charAt(0).toUpperCase()}</div>
  );

  // Cambiar el logo en un toque (dueño y gerentes): lleva a Personalización → Logotipo cuadrado.
  const logoHref = `/admin/${tenant}/configuracion/marca#logo-logo-square`;
  const pencil = (
    <span aria-hidden className="absolute -right-1 -bottom-1 flex h-5 w-5 items-center justify-center rounded-full bg-[var(--p-surface)] text-[var(--p-ink)] shadow-[0_1px_3px_rgba(0,0,0,0.25)] ring-1 ring-[var(--p-line)] transition-opacity [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 [@media(hover:hover)]:group-focus-visible:opacity-100">
      <svg viewBox="0 0 24 24" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16z" />
      </svg>
    </span>
  );

  if (inSettings) return null;
  const nuevaWhen = nueva ? new Date(nueva.startsAt) : null;
  return (
    <>
      {nueva && nuevaWhen && (
        <div role="status" className="p-rise fixed inset-x-3 bottom-3 z-[60] flex items-center gap-3 rounded-2xl bg-[var(--p-surface)] p-4 text-[var(--p-ink)] shadow-[0_18px_40px_-12px_rgba(0,0,0,0.35)] ring-2 ring-[var(--p-brand)] sm:inset-x-auto sm:left-5 sm:bottom-5 sm:w-80">
          <span aria-hidden className="text-2xl">📅</span>
          <Link href={`/admin/${tenant}/reservas?fecha=${nuevaWhen.toLocaleDateString("sv")}`} onClick={() => setNueva(null)} className="min-w-0 flex-1">
            <span className="block text-sm font-semibold">{nueva.status === "WAITLIST" ? "Lista de espera" : nueva.status === "PENDING" ? "Reserva por confirmar" : "Nueva reserva"} · {nueva.name}</span>
            <span className="block text-xs text-[var(--p-muted)] first-letter:uppercase">
              {nueva.guests} {nueva.guests === 1 ? "persona" : "personas"} · {nuevaWhen.toLocaleDateString("es-ES", { weekday: "long", day: "numeric", month: "short" })} · {nuevaWhen.toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" })}
            </span>
            <span className="mt-1 block text-xs font-semibold text-[var(--p-brand)]">Ver en Reservas ›</span>
          </Link>
          <button type="button" onClick={() => setNueva(null)} aria-label="Cerrar el aviso" className="shrink-0 rounded-full px-2 py-1 text-sm text-[var(--p-muted)] hover:bg-black/[0.05]">✕</button>
        </div>
      )}
      {!open && <div ref={mobileEdge} aria-hidden="true" className="fixed inset-y-14 left-0 z-30 w-3 touch-none lg:hidden" />}
      {/* Móvil: acceso al menú y referencia de la sección actual. */}
      <div className="panel-mobile-bar p-glass fixed inset-x-0 top-0 z-40 flex h-14 items-center gap-3 border-b border-[var(--p-line)] px-4 lg:hidden">
        <button ref={mobileToggle} type="button" onClick={() => setOpen(true)} aria-expanded={open} aria-controls="panel-navigation" aria-label={anyBadge ? "Abrir menú (hay avisos)" : "Abrir menú"} className="p-press relative flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-white/10 ring-1 ring-inset ring-white/15">
          {anyBadge && <span aria-hidden className="absolute right-1 top-1 h-2.5 w-2.5 rounded-full bg-[var(--p-accent)] ring-2 ring-white" />}
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden>
            <path d="M4 8h16M4 15h11" />
          </svg>
        </button>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[15px] font-semibold leading-tight">{pageTitle}</div>
          <div className="truncate text-xs leading-tight text-[var(--nav-muted)]">{tenantName}</div>
        </div>
      </div>

      {open && <button type="button" tabIndex={-1} aria-label="Cerrar menú tocando fuera" onClick={() => { setOpen(false); mobileToggle.current?.focus({ preventScroll: true }); }} className="fixed inset-0 z-40 bg-black/25 backdrop-blur-[2px] lg:hidden" />}

      {/* Escritorio: barra fija. Móvil: panel deslizante. */}
      <aside
        id="panel-navigation"
        aria-label="Menú del panel"
        className={`panel-navigation p-glass fixed inset-y-0 left-0 z-50 flex h-screen w-64 min-w-64 flex-col border-r border-[var(--p-line)] transition-[transform,width,min-width,visibility] duration-500 motion-reduce:transition-none ease-[cubic-bezier(0.16,1,0.3,1)] lg:sticky lg:top-0 lg:z-auto lg:translate-x-0 ${
          open ? "translate-x-0" : "-translate-x-full max-lg:invisible"
        } ${mini ? "side-mini" : ""}`}
        onFocus={(e) => showTip(e.target)}
        onBlur={() => setTip(null)}
        onClick={() => setTip(null)}
      >
        <div className="flex items-start">
        <div className="side-hide min-w-0 flex-1">
        {ownBrand ? (
          <div className="flex items-center gap-3 px-5 pt-5 pb-3">
            {canManage ? (
              <Link href={logoHref} onClick={() => setOpen(false)} title="Cambiar el logo" aria-label="Cambiar el logo" className="group relative shrink-0 rounded-xl">
                {brandMark}
                {pencil}
              </Link>
            ) : (
              brandMark
            )}
            <div className="min-w-0">
              <div className="truncate text-[15px] font-semibold">{tenantName}</div>
              <div className="side-subtitle text-xs text-[var(--p-muted)]">Panel del restaurante</div>
            </div>
          </div>
        ) : (
          <div className="px-5 pt-5 pb-3">
            <NorappLogo />
          </div>
        )}
        </div>
        <button ref={mobileClose} type="button" aria-label="Cerrar menú" onClick={() => { setOpen(false); mobileToggle.current?.focus({ preventScroll: true }); }} className="p-press mt-3 mr-3 flex size-11 shrink-0 items-center justify-center rounded-2xl bg-white/10 lg:hidden">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden>
            <path d="m14 6-6 6 6 6" />
          </svg>
        </button>
        {/* Plegar o desplegar el menú (solo en pantallas grandes) */}
        <button
          type="button"
          onClick={() => setMiniStored(!mini)}
          aria-label={mini ? "Mostrar el menú" : "Ocultar el menú"}
          data-tip={mini ? "Mostrar el menú" : "Ocultar el menú"}
          aria-pressed={mini}
          className="side-toggle p-press mt-4 mr-2 hidden h-10 w-10 shrink-0 items-center justify-center rounded-xl text-[var(--p-muted)] hover:bg-black/[0.05] hover:text-[var(--p-ink)] lg:flex"
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <rect x="3" y="4" width="18" height="16" rx="3" />
            <path d="M9 4v16" />
            <path d={mini ? "M13 10l2 2-2 2" : "M16 10l-2 2 2 2"} />
          </svg>
        </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3">
          <ul>
            {nav.map((item, i) => {
              const active = isActive(item);
              const heading = item.group && item.group !== nav[i - 1]?.group ? item.group : null;
              return (
                <li key={item.href}>
                  {heading && <p className="side-heading px-3 pt-2.5 pb-0.5 text-[10px] font-bold uppercase tracking-wider text-[var(--p-accent)]">{heading}</p>}
                  <Link
                    href={item.href}
                    onClick={() => setOpen(false)}
                    data-tip={item.label} aria-current={active ? "page" : undefined} aria-label={mini ? `${item.label}${badgeOf(item.href) > 0 ? ` (${badgeOf(item.href)} por atender)` : ""}` : undefined}
                    className={`side-item p-press relative flex items-center gap-3 rounded-xl px-2.5 py-1.5 text-[14px] ${
                      active ? "bg-[var(--p-brand)] font-medium text-white shadow-sm" : "text-[var(--p-ink)] hover:bg-black/[0.04]"
                    }`}
                  >
                    <Tile name={item.icon} active={active} />
                    <span className="side-label flex-1">{item.label}</span>
                    {badgeOf(item.href) > 0 && (
                      <span aria-label={`${badgeOf(item.href)} por atender`} className={`side-badge min-w-6 rounded-full px-1.5 py-0.5 text-center text-xs font-bold tabular-nums ${active ? "bg-white text-[var(--p-brand)]" : "bg-[var(--p-accent)] text-white"}`}>
                        {badgeOf(item.href)}
                      </span>
                    )}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>

        <div className="border-t border-[var(--p-line)] px-3 py-2">
          {/* Configuración abajo, separada del trabajo diario (como Shopify) */}
          {canManage && (
            <Link
              href={`/admin/${tenant}/configuracion`}
              onClick={() => setOpen(false)}
              data-tip="Configuración" aria-current={pathname.startsWith(`/admin/${tenant}/configuracion`) ? "page" : undefined}
              className={`side-item p-press flex items-center gap-3 rounded-xl px-2.5 py-1.5 text-[14px] ${
                pathname.startsWith(`/admin/${tenant}/configuracion`) ? "bg-[var(--p-brand)] font-medium text-white shadow-sm" : "text-[var(--p-ink)] hover:bg-black/[0.04]"
              }`}
            >
              <Tile name="gear" active={pathname.startsWith(`/admin/${tenant}/configuracion`)} />
              <span className="side-label">Configuración</span>
            </Link>
          )}
          <Link
            href={`/admin/${tenant}/ayuda`}
            onClick={() => setOpen(false)}
            data-tip="Ayuda" aria-current={pathname.startsWith(`/admin/${tenant}/ayuda`) ? "page" : undefined}
            className={`side-item p-press flex items-center gap-3 rounded-xl px-2.5 py-1.5 text-[14px] ${pathname.startsWith(`/admin/${tenant}/ayuda`) ? "bg-[var(--p-brand)] font-medium text-white shadow-sm" : "text-[var(--p-ink)] hover:bg-black/[0.04]"}`}
          >
            <Tile name="help" active={pathname.startsWith(`/admin/${tenant}/ayuda`)} />
            <span className="side-label">Ayuda</span>
          </Link>
          <InstallApp className="side-hide p-press flex w-full items-center gap-3 rounded-xl px-3 py-1.5 text-left text-[13px] font-medium text-[var(--p-brand)] hover:bg-black/[0.04]" />
          {ownBrand ? (
            <>
              <Link href={publicStorefrontUrl(tenant)} target="_blank" data-tip="Ver carta pública" className="side-item p-press flex items-center gap-3 rounded-xl px-3 py-1.5 text-[13px] text-[var(--p-muted)] hover:bg-black/[0.04]">
                <Icon name="external" />
                <span className="side-label">Ver carta pública</span>
              </Link>
              <Link
                href={`/admin/${tenant}/cuenta`}
                onClick={() => setOpen(false)}
                data-tip="Mi cuenta" aria-current={pathname.startsWith(`/admin/${tenant}/cuenta`) ? "page" : undefined}
                className={`side-item p-press flex items-center gap-3 rounded-xl px-3 py-1.5 text-[13px] hover:bg-black/[0.04] ${pathname.startsWith(`/admin/${tenant}/cuenta`) ? "font-medium text-[var(--p-ink)]" : "text-[var(--p-muted)]"}`}
              >
                <Icon name="users" />
                <span className="side-label">Mi cuenta</span>
              </Link>
              <button onClick={handleLogout} data-tip="Cerrar sesión" className="side-item p-press flex w-full items-center gap-3 rounded-xl px-3 py-1.5 text-left text-[13px] text-[var(--p-muted)] hover:bg-black/[0.04]">
                <Icon name="logout" />
                <span className="side-label">Cerrar sesión</span>
              </button>
            </>
          ) : (
            <div className="relative mt-1">
              {menu && (
                <AnchoredMenu role="menu" aria-label={tenantName} anchor={menuRef} width={232} onClose={() => setMenu(false)} className="p-1.5">
                  <Link
                    role="menuitem"
                    href={publicStorefrontUrl(tenant)}
                    target="_blank"
                    onClick={() => setMenu(false)}
                    className="p-press flex items-center gap-3 rounded-xl bg-black/[0.04] px-2.5 py-2 text-[14px] font-semibold"
                    title="Ver carta pública"
                  >
                    {brandMark}
                    <span className="min-w-0 flex-1 truncate">{tenantName}</span>
                    <span className="text-[var(--p-muted)]">
                      <Icon name="external" />
                    </span>
                  </Link>
                  <Link
                    role="menuitem"
                    href={publicStorefrontUrl(tenant)}
                    target="_blank"
                    onClick={() => setMenu(false)}
                    className="p-press flex items-center gap-3 rounded-xl px-3 py-2 text-[13px] text-[var(--p-ink)] hover:bg-black/[0.04]"
                  >
                    <span className="text-[var(--p-muted)]">
                      <Icon name="menu" />
                    </span>
                    Ver carta pública
                  </Link>
                  {canManage && (
                    <Link
                      role="menuitem"
                      href={logoHref}
                      onClick={() => {
                        setMenu(false);
                        setOpen(false);
                      }}
                      className="p-press flex items-center gap-3 rounded-xl px-3 py-2 text-[13px] text-[var(--p-ink)] hover:bg-black/[0.04]"
                    >
                      <svg viewBox="0 0 24 24" className="h-4 w-4 text-[var(--p-muted)]" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                        <path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16z" />
                      </svg>
                      Cambiar el logo
                    </Link>
                  )}
                  <div className="my-1.5 border-t border-[var(--p-line)]" />
                  <Link
                    role="menuitem"
                    href={`/admin/${tenant}/cuenta`}
                    onClick={() => {
                      setMenu(false);
                      setOpen(false);
                    }}
                    className="p-press flex items-center gap-3 rounded-xl px-2.5 py-2 hover:bg-black/[0.04]"
                  >
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--p-brand-soft)] text-sm font-semibold text-[var(--p-brand)]">
                      {user.email.charAt(0).toUpperCase()}
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-[14px] font-semibold">{user.puesto}</span>
                      <span className="block truncate text-xs text-[var(--p-muted)]">{user.email}</span>
                    </span>
                  </Link>
                  <button
                    role="menuitem"
                    onClick={handleLogout}
                    className="p-press flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-[13px] text-[var(--p-ink)] hover:bg-black/[0.04]"
                  >
                    <span className="text-[var(--p-muted)]">
                      <Icon name="logout" />
                    </span>
                    Cerrar sesión
                  </button>
                </AnchoredMenu>
              )}
              <button
                ref={menuRef}
                type="button"
                onClick={() => setMenu((m) => !m)}
                aria-expanded={menu}
                aria-haspopup="menu"
                data-tip={tenantName}
                className={`side-item p-press flex w-full items-center gap-3 rounded-xl px-2 py-1.5 text-left hover:bg-black/[0.04] ${menu ? "bg-black/[0.04]" : ""}`}
              >
                {brandMark}
                <span className="side-label min-w-0 flex-1">
                  <span className="block truncate text-[14px] font-semibold">{tenantName}</span>
                  <span className="block truncate text-xs text-[var(--p-muted)]">{user.puesto}</span>
                </span>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="side-label text-[var(--p-muted)]" aria-hidden>
                  <path d="M8 9l4-4 4 4M8 15l4 4 4-4" />
                </svg>
              </button>
            </div>
          )}
        </div>
      </aside>
      {mini && tip && (
        <div role="tooltip" style={{ top: tip.y }} className="pointer-events-none fixed left-[calc(4.5rem+10px)] z-[70] hidden -translate-y-1/2 items-center lg:flex">
          <span aria-hidden className="-mr-1 h-2.5 w-2.5 rotate-45 rounded-[2px] bg-[var(--p-brand)]" />
          <span className="whitespace-nowrap rounded-lg bg-[var(--p-brand)] px-3 py-1.5 text-[13px] font-semibold text-[var(--p-on-brand)] shadow-[0_8px_24px_-8px_rgba(0,0,0,0.45)]">{tip.text}</span>
        </div>
      )}
    </>
  );
}
