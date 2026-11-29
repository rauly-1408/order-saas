import { prisma } from "@/app/lib/prisma";
import { readNora } from "@/app/lib/noralinks";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
export const dynamic = "force-dynamic";
async function load(slug:string) {
 const t=await prisma.tenant.findUnique({where:{slug},select:{name:true,branding:true,settings:true}});
 if (!t) return null;
 const c=readNora((t.settings as Record<string,unknown>).noraLinks,t.name,slug,t.branding);
 return c.published ? c : null;
}
export async function generateMetadata({params}:{params:Promise<{tenant:string}>}):Promise<Metadata>{
 const c=await load((await params).tenant);
 return c ? {title:c.title,description:c.description,openGraph:{title:c.title,description:c.description,...(c.logo.startsWith("https://")?{images:[c.logo]}:{})}} : {robots:{index:false,follow:false}};
}
export default async function Page({params}:{params:Promise<{tenant:string}>}){
 const c=await load((await params).tenant); if(!c) notFound();
 return <main className="min-h-screen px-5 py-12" style={{background:c.background,color:c.foreground}}><div className="mx-auto max-w-md text-center">
 {c.logo && <img src={c.logo} alt="" className="mx-auto mb-5 h-24 w-24 rounded-full object-contain"/>}
 <h1 className="text-3xl font-bold">{c.title}</h1><p className="mt-2 whitespace-pre-wrap">{c.description}</p>
 <div className="mt-8 grid gap-3">{c.links.filter(l=>l.active).map((l,i)=><a key={i} href={l.url} className="flex min-h-14 items-center justify-between rounded-full px-6 py-3 font-semibold" style={{background:c.button,color:c.buttonText}}><span>{l.label}</span><span aria-hidden>→</span></a>)}</div>
 <p className="mt-12 text-xs opacity-70">Powered by NoraLinks</p></div></main>;
}
