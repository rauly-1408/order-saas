import { requireManagerPage } from "@/app/lib/auth";
import { prisma } from "@/app/lib/prisma";
import { readNora } from "@/app/lib/noralinks";
import { notFound } from "next/navigation";
import Editor from "./Editor";
export default async function Page({params}:{params:Promise<{tenant:string}>}){
 const {tenant}=await params; await requireManagerPage(tenant);
 const t=await prisma.tenant.findUnique({where:{slug:tenant},select:{name:true,branding:true,settings:true}});
 if(!t) notFound();
 return <Editor tenant={tenant} initial={readNora((t.settings as Record<string,unknown>).noraLinks,t.name,tenant,t.branding)}/>;
}
