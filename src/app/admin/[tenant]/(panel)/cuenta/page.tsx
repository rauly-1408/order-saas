import { getSession } from "@/app/lib/auth";
import { accessOf, puestoLabel } from "@/app/lib/roles";
import AttendanceCard from "../equipo/AttendanceCard";
import CuentaClient from "./CuentaClient";

// Mi cuenta: cualquier usuario del panel (también el rol «Pedidos») ve su
// usuario y cambia su contraseña. El layout ya exige sesión.
export default async function CuentaPage({ params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params;
  const session = await getSession();
  return <CuentaClient jornada={<AttendanceCard tenant={tenant} overview />} workHref={session?.role === "STORE_MANAGER" ? `/admin/${tenant}/${accessOf(session).home}` : undefined} canChangePin={session?.role === "STORE_MANAGER"} tenant={tenant} email={session?.email ?? ""} role={session ? puestoLabel(session) : ""} seesTakings={Boolean(session?.seesTakings)} />;
}
