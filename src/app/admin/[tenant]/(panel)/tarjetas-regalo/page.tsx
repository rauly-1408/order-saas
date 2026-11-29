import { requireManagerPage } from "@/app/lib/auth";
import TarjetasRegalo from "../configuracion/tarjetas-regalo/TarjetasRegalo";
import { SaveBarHost } from "../configuracion/ui";
export default async function Page({params}:{params:Promise<{tenant:string}>}){
 const {tenant}=await params;
 await requireManagerPage(tenant);
 return <div className="text-[var(--p-ink)]"><h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Tarjetas regalo</h1><p className="mt-1 mb-6 text-sm text-[var(--p-muted)]">Crea tarjetas con saldo que tus clientes canjean al pedir.</p><TarjetasRegalo tenant={tenant}/><SaveBarHost/></div>;
}
