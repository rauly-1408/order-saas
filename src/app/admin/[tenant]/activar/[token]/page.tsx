import type { Metadata } from "next";
import Image from "next/image";
import { NORAPP_ICON } from "@/app/lib/tenantIcons";
import { employeeInvitationWhere } from "@/app/lib/employeeInvitation";
import { prisma } from "@/app/lib/prisma";
import ActivationForm from "./ActivationForm";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Activa tu cuenta de empleado · NorApp",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default async function Page({ params }: { params: Promise<{ tenant: string; token: string }> }) {
  const { tenant, token } = await params;
  const where = employeeInvitationWhere(tenant, token);
  const valid = where && await prisma.user.findFirst({ where, select: { id: true } });
  return <main className="grid min-h-dvh place-items-center bg-stone-100 px-4 py-10 text-stone-900">
    <section className="w-full max-w-md rounded-3xl bg-white p-6 shadow-sm sm:p-8">
      <div className="mb-4 flex items-center gap-2.5 text-sm font-bold tracking-[0.13em] text-emerald-950">
        <Image src={NORAPP_ICON} width={34} height={34} alt="" unoptimized />
        <span>NORAPP</span>
      </div>
      <h1 className="mt-2 text-2xl font-semibold">Activa tu cuenta de empleado</h1>
      {valid ? <ActivationForm tenant={tenant} token={token} /> : <div className="mt-4 space-y-3 text-sm">
        <p>Este enlace ha caducado o ya se usó. Si aún no tienes cuenta, pide otra invitación a tu responsable.</p>
        <a className="font-semibold text-emerald-900 underline" href={`/admin/${encodeURIComponent(tenant)}/login?acceso=cuenta`}>Entrar con mi cuenta</a>
      </div>}
    </section>
  </main>;
}
