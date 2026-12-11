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
  return <main className="grid min-h-dvh place-items-center bg-[#f7ede5] px-4 py-8 text-[#191715] sm:py-12">
    <section className="w-full max-w-[32rem] overflow-hidden rounded-[1.75rem] border border-[#dfcbbd] bg-[#fffcf8] shadow-[0_24px_70px_-35px_rgba(87,39,14,.45)]">
      <div className="relative isolate overflow-hidden bg-[#1a1715] px-6 py-6 text-white sm:px-9 sm:py-8">
        <div aria-hidden className="pointer-events-none absolute -right-20 -top-56 -z-10 size-96 rounded-[37%] bg-[#ff6a13] shadow-[0_0_0_16px_#ff6a1333,0_0_0_38px_#ff6a131a] sm:-top-52" />
        <div className="flex items-center gap-3 text-lg font-black tracking-[0.16em]">
          <Image src={NORAPP_ICON} width={44} height={44} alt="" unoptimized className="rounded-xl ring-1 ring-white/25" />
          <span>NORAPP</span>
        </div>
      </div>
      <div className="p-6 sm:px-9 sm:py-8">
        {valid ? <ActivationForm tenant={tenant} token={token} /> : <div className="space-y-4">
          <h1 className="text-2xl font-bold tracking-tight">Invitación no disponible</h1>
          <p className="text-sm leading-relaxed text-[#62544b]">Este enlace ha caducado o ya se usó. Si aún no tienes cuenta, pide otra invitación a tu responsable.</p>
          <a className="inline-flex min-h-11 items-center rounded-xl bg-[#ff6a13] px-4 text-sm font-bold text-[#21140d]" href={`/admin/${encodeURIComponent(tenant)}/login?acceso=cuenta`}>Entrar con mi cuenta</a>
        </div>}
      </div>
    </section>
  </main>;
}
