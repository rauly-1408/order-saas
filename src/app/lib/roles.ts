// Roles del panel. Sin imports de Next: se puede usar en servidor y cliente.
//   SUPERADMIN    → todos los restaurantes
//   TENANT_ADMIN  → «Gerente»: todo su restaurante (carta, configuración, números…)
//   STORE_MANAGER → un empleado; lo que ve y hace depende de su puesto (position)
// Ver docs/USUARIOS-Y-PUESTOS.md

export function canManageTenant(role: string): boolean {
  return role === "SUPERADMIN" || role === "TENANT_ADMIN";
}

// Puestos del personal. Cada restaurante reparte así las tareas: la caja cobra,
// los camareros llevan las mesas, cocina y barra ven solo lo suyo.
export const POSITIONS = ["ENCARGADO", "CAJA", "CAMARERO", "COCINA", "BARRA"] as const;
export type Position = (typeof POSITIONS)[number];
export const asPosition = (v: unknown): Position | null => (POSITIONS.includes(v as Position) ? (v as Position) : null);

// Lo que se elige en Configuración → Usuarios: el gerente o un puesto.
export type Puesto = "GERENTE" | Position;
export const PUESTOS: { key: Puesto; label: string; hint: string }[] = [
  { key: "GERENTE", label: "Gerente", hint: "Todo el panel: carta, costes, clientes, configuración y usuarios." },
  { key: "ENCARGADO", label: "Encargado de sala", hint: "El día a día completo: Caja, Pedidos, Mesas y Facturas. Puede anular lo enviado a cocina, cancelar pedidos y cerrar mesas sin cobrar." },
  { key: "CAJA", label: "Caja", hint: "Cobra: Caja, Pedidos, Mesas y Facturas. Abre la caja y cierra turnos (X); el cierre del día (Z) lo hace el encargado." },
  { key: "CAMARERO", label: "Camarero", hint: "Mesas (abrir, tomar nota, pedir la cuenta y, si se le permite, cobrar) y Pedidos para entregar. La caja solo si el encargado o el gerente se la presta." },
  { key: "COCINA", label: "Cocina", hint: "Solo Pedidos, con los platos de sus secciones de la carta. Marca preparando y listo." },
  { key: "BARRA", label: "Barra", hint: "Solo Pedidos, con las bebidas y lo de sus secciones. Marca preparando y listo." },
];
export const puestoOf = (u: { role: string; position?: string | null }): Puesto => (canManageTenant(u.role) ? "GERENTE" : (asPosition(u.position) ?? "CAJA"));
export const puestoLabel = (u: { role: string; position?: string | null }) => (u.role === "SUPERADMIN" ? "Soporte de la plataforma" : PUESTOS.find((p) => p.key === puestoOf(u))!.label);

export const EMPLOYEE_PERMISSIONS = {
  caja: "Acceso a Caja",
  cobrar: "Realizar cobros",
  discounts: "Aplicar descuentos",
  anular: "Anular pedidos",
  refunds: "Realizar devoluciones",
  drawer: "Abrir el cajón de efectivo",
  cashShift: "Abrir caja y cerrar turnos",
  cierreDia: "Cerrar caja del día",
  reopen: "Reabrir jornadas",
  takings: "Consultar recaudación",
  facturas: "Acceder a facturas",
  reports: "Acceder a informes",
} as const;

export type EmployeePermission = keyof typeof EMPLOYEE_PERMISSIONS;
export type EmployeePermissions = Partial<Record<EmployeePermission, boolean>>;

export function parseEmployeePermissions(value: unknown): EmployeePermissions | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const entries = Object.entries(value);
  if (entries.some(([key, enabled]) => !Object.hasOwn(EMPLOYEE_PERMISSIONS, key) || typeof enabled !== "boolean")) return null;
  return Object.fromEntries(entries);
}

export type Access = Record<EmployeePermission, boolean> & {
  manager: boolean; // gerente: todo
  pedidos: boolean;
  caja: boolean;
  mesas: boolean;
  facturas: boolean;
  cobrar: boolean; // cobrar mesas y pedidos «al recoger»
  anular: boolean; // anular lo enviado a cocina, cerrar mesas sin cobrar, cancelar pedidos
  cierreDia: boolean; // cerrar la caja del día (informe Z): encargado, gerente o a quien se lo presten
  prestada: boolean; // tiene la caja prestada ahora mismo (no es de su puesto)
  station: "COCINA" | "BARRA" | null; // vista de cocina o barra: solo sus líneas y solo preparar
  home: "home" | "pedidos" | "caja" | "mesas" | "cocina"; // a dónde va al entrar
};

// Caja prestada: vigente si no ha caducado.
export const cajaPrestada = (u: { cajaUntil?: Date | string | null }, now = new Date()) => !!u.cajaUntil && new Date(u.cajaUntil) > now;

export function canCancelOrder(user: Parameters<typeof accessOf>[0]): boolean {
  const access = accessOf(user);
  return access.manager || (parseEmployeePermissions(user.employeePermissions)?.anular ?? (access.anular || access.caja));
}

export function accessOf(u: { role: string; position?: string | null; canCharge?: boolean | null; cajaUntil?: Date | string | null; cajaCloseDay?: boolean | null; seesTakings?: boolean; employeePermissions?: unknown }): Access {
  const base = baseAccess(u);
  let access = { ...base, discounts: base.manager || base.anular, refunds: base.manager || base.anular || base.caja, drawer: base.manager || base.caja, cashShift: base.manager || base.caja, reopen: base.manager, takings: u.role === "SUPERADMIN" || Boolean(u.seesTakings), reports: base.manager };
  if (!base.manager && !base.station && cajaPrestada(u)) {
    access = { ...access, caja: true, cobrar: true, facturas: true, cashShift: true, drawer: true, cierreDia: base.cierreDia || !!u.cajaCloseDay, prestada: !base.caja };
  }
  if (!base.manager) {
    const overrides = parseEmployeePermissions(u.employeePermissions) ?? {};
    access = { ...access, ...overrides };
    // Conserva la restricción de las pantallas de estación; un permiso
    // individual amplía lo explícitamente concedido, nunca el rol de gerente.
    if (!access.caja && access.home === "caja") access.home = access.mesas ? "mesas" : "pedidos";
    if (access.caja && access.station) access.home = "caja";
  }
  return access;
}

function baseAccess(u: { role: string; position?: string | null; canCharge?: boolean | null }): Omit<Access, "discounts" | "refunds" | "drawer" | "cashShift" | "reopen" | "takings" | "reports"> {
  const puesto = puestoOf(u);
  const base = { manager: false, pedidos: true, caja: false, mesas: false, facturas: false, cobrar: false, anular: false, cierreDia: false, prestada: false, station: null };
  switch (puesto) {
    case "GERENTE":
      return { manager: true, pedidos: true, caja: true, mesas: true, facturas: true, cobrar: true, anular: true, cierreDia: true, prestada: false, station: null, home: "home" };
    case "ENCARGADO":
      return { ...base, caja: true, mesas: true, facturas: true, cobrar: true, anular: true, cierreDia: true, home: "caja" };
    case "CAJA":
      return { ...base, caja: true, mesas: true, facturas: true, cobrar: true, home: "caja" };
    case "CAMARERO":
      return { ...base, mesas: true, cobrar: u.canCharge !== false, home: "mesas" };
    case "COCINA":
    case "BARRA":
      return { ...base, station: puesto, home: "cocina" }; // la pantalla de cocina
  }
}

// Estados a los que cocina y barra pueden pasar un pedido: prepararlo y tenerlo listo.
export const STATION_STATUSES = ["ACCEPTED", "PREPARING", "READY"];

// Secciones de la carta que van a barra por defecto (el resto, a cocina).
const BAR_WORDS = /bebida|refresco|vino|cerveza|caf[eé]|c[oó]ctel|zumo|agua|licor|copa|batido|infusi[oó]n/i;
export function defaultStationCategories(station: "COCINA" | "BARRA", categories: { id: string; name: string }[]): string[] {
  return categories.filter((c) => BAR_WORDS.test(c.name) === (station === "BARRA")).map((c) => c.id);
}
