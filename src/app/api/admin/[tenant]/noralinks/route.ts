import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/app/lib/prisma";
import { denyUnlessTenantAdmin } from "@/app/lib/auth";
import { readNora } from "@/app/lib/noralinks";
export async function PUT(req: NextRequest) {
  const slug = new URL(req.url).pathname.split("/").at(-2) ?? "";
  const t = await prisma.tenant.findUnique({where:{slug},select:{id:true,name:true,branding:true}});
  if (!t) return NextResponse.json({error:"Restaurante no encontrado"},{status:404});
  const denied = await denyUnlessTenantAdmin(req,t.id);
  if (denied) return denied;
  const body = await req.json().catch(()=>null);
  if (!body || typeof body !== "object" || !Array.isArray(body.links)) return NextResponse.json({error:"Datos inválidos"},{status:400});
  const config = readNora(body,t.name,slug,t.branding);
  if (!config.title.trim() || config.links.length !== body.links.length || config.links.some(l=>!l.label.trim())) return NextResponse.json({error:"Revisa los nombres y las URL de los enlaces."},{status:400});
  await prisma.$executeRaw`UPDATE "Tenant" SET "settings" = jsonb_set("settings"::jsonb, '{noraLinks}', ${JSON.stringify(config)}::jsonb, true), "updatedAt" = NOW() WHERE "id" = ${t.id}`;
  return NextResponse.json({config});
}
