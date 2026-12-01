import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/app/lib/prisma";
import { getSessionFromRequest } from "@/app/lib/auth";
import { accessOf } from "@/app/lib/roles";

export async function POST(req: NextRequest, {params}: {params: Promise<{tenant:string}>}) {
  const {tenant} = await params;
  const session = await getSessionFromRequest(req);
  if (!session) return NextResponse.json({error:"No autorizado"},{status:401});
  const t = await prisma.tenant.findUnique({where:{slug:tenant},select:{id:true}});
  const access = accessOf(session);
  if (!t || (session.role !== "SUPERADMIN" && session.tenantId !== t.id) || !access.pedidos || access.station) return NextResponse.json({error:"Prohibido"},{status:403});
  const body = await req.json().catch(()=>null);
  if (!body || typeof body.orderId !== "string" || !Number.isInteger(body.round) || body.round < 0) return NextResponse.json({error:"Ronda inválida"},{status:400});
  const result = await prisma.$transaction(async tx => {
    const order = await tx.order.findFirst({where:{id:body.orderId,tenantId:t.id,status:"OPEN",tableId:{not:null},...(session.storeId ? {storeId:session.storeId}: {})},select:{items:{where:{round:body.round},select:{id:true,readyAt:true,servedAt:true}}}});
    if (!order?.items.length || order.items.some(i=>!i.readyAt)) return false;
    const pending = order.items.filter(i=>!i.servedAt);
    if (!pending.length) return true;
    const updated = await tx.orderLine.updateMany({where:{id:{in:pending.map(i=>i.id)},readyAt:{not:null},servedAt:null},data:{servedAt:new Date()}});
    if (updated.count !== pending.length) throw new Error("ROUND_CHANGED");
    return true;
  },{isolationLevel:"Serializable"}).catch(()=>false);
  return result ? NextResponse.json({ok:true}) : NextResponse.json({error:"La ronda ha cambiado o aún no está lista. Actualiza e inténtalo de nuevo."},{status:409});
}
