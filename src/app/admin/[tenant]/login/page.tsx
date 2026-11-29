import { Anton, Inter } from "next/font/google";
import { cookies } from "next/headers";
import { CASH_TERMINAL_COOKIE } from "@/app/lib/cashTerminal";
import { prisma } from "@/app/lib/prisma";
import { panelBrand, panelCssVars } from "@/app/lib/panelTheme";
import { isOwnBrand } from "@/app/lib/ownBrand";
import LoginForm from "./LoginForm";
import CashTerminalLogin from "./CashTerminalLogin";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });
const display = Anton({ subsets: ["latin"], weight: "400", variable: "--font-display", display: "swap" });

export default async function LoginPage({
  params,
  searchParams,
}: {
  params: Promise<{ tenant: string }>;
  searchParams: Promise<{ acceso?: string }>;
}) {
  const { tenant } = await params;
  // Marca del restaurante (sin datos sensibles): nombre y colores para el login.
  const [t, jar, query] = await Promise.all([
    prisma.tenant.findUnique({ where: { slug: tenant }, select: { name: true, branding: true } }),
    cookies(),
    searchParams,
  ]);

  return (
    <div className={`panel ${inter.variable} ${display.variable}`} style={panelCssVars(panelBrand(t?.branding))}>
      {jar.has(CASH_TERMINAL_COOKIE) && query.acceso !== "cuenta"
        ? <CashTerminalLogin tenant={tenant} tenantName={t?.name ?? tenant} />
        : <LoginForm tenant={tenant} tenantName={t?.name ?? tenant} norapp={!isOwnBrand(tenant)} />}
    </div>
  );
}
