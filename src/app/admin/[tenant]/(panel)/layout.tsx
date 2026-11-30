import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { prisma } from "@/app/lib/prisma";
import { getSession } from "@/app/lib/auth";
import CashTerminalControls from "./caja/CashTerminalControls";
import CashTerminalIdle from "./CashTerminalIdle";
import { accessOf, canManageTenant, puestoLabel } from "@/app/lib/roles";
import { Anton, Inter } from "next/font/google";
import { brandFontsClass } from "@/app/lib/brandFonts";
import { panelBrand, panelCssVars } from "@/app/lib/panelTheme";
import { isOwnBrand } from "@/app/lib/ownBrand";
import { tenantIcons } from "@/app/lib/tenantIcons";
import AdminSidebar from "./AdminSidebar";
import DailySplash from "./DailySplash";
import OrderAlerts from "./OrderAlerts";
import DragScroll from "./DragScroll";
import OutboxBar from "./OutboxBar";
import PanelOffline from "./PanelOffline";
import PanelTour from "./PanelTour";
import Assistant from "./Assistant";
import AttendanceCard from "./equipo/AttendanceCard";

// Texto: tipografía del sistema de Apple (SF) con Inter como respaldo fuera de
// Apple. Titulares de marca: condensada en mayúsculas, como la carta impresa.
const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });
const display = Anton({ subsets: ["latin"], weight: "400", variable: "--font-display", display: "swap" });

export async function generateMetadata({
  params,
}: {
  params: Promise<{ tenant: string }>;
}): Promise<Metadata> {
  const { tenant } = await params;
  const t = await prisma.tenant.findUnique({ where: { slug: tenant }, select: { name: true, branding: true } });
  const name = t?.name ?? tenant;
  return {
    title: { absolute: `Panel · ${name}` },
    // Instalable como app: así puede sonar al entrar un pedido sin tocar antes la pantalla.
    manifest: `/pwa/${tenant}/manifest.webmanifest`,
    appleWebApp: { capable: true, title: name, statusBarStyle: "default" },
    // Pestaña: favicon oficial del restaurante. Icono de la app (iPhone/iPad): el de NorApp.
    icons: tenantIcons(t?.branding, "/norapp-icon/180"),
  };
}

export default async function AdminLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ tenant: string }>;
}) {
  const { tenant } = await params;

  // Todas las páginas del panel exigen sesión. proxy.ts solo mira si existe la
  // cookie; aquí se verifica la firma y que el usuario sea de este tenant.
  const session = await getSession();
  if (!session) redirect(`/admin/${tenant}/login`);

  const tenantData = await prisma.tenant.findUnique({
    where: { slug: tenant },
    select: { id: true, name: true, branding: true },
  });
  if (!tenantData) redirect(`/admin/${tenant}/login`);
  if (session.role !== "SUPERADMIN" && session.tenantId !== tenantData.id) {
    redirect(`/admin/${tenant}/login`);
  }

  const operator = session.terminalId ? await prisma.user.findUnique({ where: { id: session.userId }, select: { name: true } }) : null;
  const tenantName = tenantData.name;
  const ownBrand = isOwnBrand(tenant); // Estafetén y su franquicia: sin marca NorApp
  const access = accessOf(session); // qué pantallas del día a día ve su puesto
  const branding = (tenantData.branding ?? {}) as Record<string, unknown>;
  // El cuadrado encaja mejor en el hueco del icono; si no hay, el principal.
  const logoUrl = (branding.logoSquareUrl as string) || (branding.logoUrl as string) || null;

  return (
    <div data-shared-terminal={session.terminalId ? "" : undefined} className={`panel ${inter.variable} ${display.variable} ${brandFontsClass} flex min-h-screen`} style={panelCssVars(panelBrand(branding))}>
      {!ownBrand && !session.terminalId && <DailySplash />}
      <AdminSidebar tenant={tenant} tenantName={tenantName} logoUrl={logoUrl} user={{ email: session.email, puesto: puestoLabel(session) }} ownBrand={ownBrand} canManage={canManageTenant(session.role)} seesTakings={Boolean(session.seesTakings)} areas={{ pedidos: access.pedidos, caja: access.caja, mesas: access.mesas, facturas: access.facturas, reports: access.reports }} />
      {/* pt-20 en móvil deja sitio a la barra superior fija */}
      <main className="min-w-0 flex-1 overflow-y-auto px-4 pt-20 pb-12 lg:px-10 lg:pt-10">
        <div className="p-page mx-auto max-w-6xl">
          {session.terminalId && <CashTerminalControls tenant={tenant} operator={operator?.name || session.email.split("@")[0] || "Empleado"} stores={[]} registered />}
          {session.tenantId === tenantData.id && !canManageTenant(session.role) && <details className="mb-4 rounded-xl border border-[var(--p-line)] p-3"><summary className="cursor-pointer text-sm font-semibold">Mi jornada · Fichar</summary><div className="mt-3"><AttendanceCard tenant={tenant} /></div></details>}
          {children}
        </div>
      </main>
      <OrderAlerts tenant={tenant} canManage={canManageTenant(session.role)} />
      <DragScroll />
      <CashTerminalIdle tenant={tenant} idleUntil={session.terminalIdleUntil} />
      {!session.terminalId && <><OutboxBar /><PanelOffline tenant={tenant} /></>}
      {canManageTenant(session.role) && <Assistant tenant={tenant} />}
      {!session.terminalId && <PanelTour tenant={tenant} />}
    </div>
  );
}
