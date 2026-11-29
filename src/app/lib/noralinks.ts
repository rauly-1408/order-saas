export type NoraLink = { label: string; url: string; active: boolean };
export type NoraConfig = { published: boolean; title: string; description: string; background: string; foreground: string; button: string; buttonText: string; logo: string; links: NoraLink[] };
export function safeLink(v: unknown): string {
  if (typeof v !== "string" || v.length > 2000) return "";
  if (v.startsWith("/") && !v.startsWith("//") && !v.includes("\\") && !/[\x00-\x20]/.test(v)) return v;
  try { const u = new URL(v); return ["https:", "http:"].includes(u.protocol) ? u.href : ""; } catch { return ""; }
}
export function readNora(raw: unknown, name: string, slug: string, branding: unknown): NoraConfig {
  const b = (branding ?? {}) as Record<string, unknown>;
  const r = (raw ?? {}) as Partial<NoraConfig>;
  const str = (v: unknown, fallback: string, max = 200) => typeof v === "string" ? v.slice(0,max) : fallback;
  const color = (v: unknown, fallback: string) => typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v) ? v : fallback;
  return { published: r.published === true, title: str(r.title,name,80), description: str(r.description,"",300), background: color(r.background,color(b.primaryColor,"#10392e")), foreground: color(r.foreground,"#ffffff"), button: color(r.button,"#ffffff"), buttonText: color(r.buttonText,"#10392e"), logo: safeLink(r.logo ?? b.logoSquareUrl ?? b.logoUrl), links: Array.isArray(r.links) ? r.links.slice(0,30).flatMap(l => l && typeof l.label === "string" && safeLink(l.url) ? [{label:l.label.slice(0,80),url:safeLink(l.url),active:l.active !== false}] : []) : [{label:"Haz tu pedido",url:"/pedir/"+slug,active:true},{label:"Reservar mesa",url:"/pedir/"+slug+"/reservar",active:true}] };
}
