"use client";

import { Film, Image } from "lucide-react";
import { useState } from "react";
import MediaLibrary from "./MediaLibrary";

// Panel → Archivos: la biblioteca del restaurante, con dos pestañas.
export default function ArchivosClient({ tenant, initialTab }: { tenant: string; initialTab: "imagenes" | "videos" }) {
  const [tab, setTab] = useState(initialTab);
  return (
    <div className="mx-auto min-w-0 max-w-7xl text-[var(--p-ink)]">
      <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Archivos</h1>
      <p className="mt-1 text-sm text-[var(--p-muted)]">Gestiona las imágenes y los vídeos de tu restaurante.</p>
      <nav className="mt-5 mb-4 flex w-fit max-w-full flex-wrap gap-1 rounded-[22px] bg-black/[0.05] p-1" aria-label="Tipo de archivo">
        {(
          [
            ["imagenes", "Imágenes", Image],
            ["videos", "Vídeos", Film],
          ] as const
        ).map(([k, l, Icon]) => (
          <button
            key={k}
            onClick={() => {
              setTab(k);
              history.replaceState(null, "", `?tipo=${k}`);
            }}
            aria-pressed={tab === k}
            className={`p-press inline-flex min-h-11 shrink-0 items-center gap-2 rounded-full px-4 py-1.5 text-sm font-medium transition-colors duration-300 ${tab === k ? "bg-[var(--p-surface)] text-[var(--p-ink)] shadow-[0_1px_3px_rgba(0,0,0,0.12)]" : "text-[var(--p-muted)] hover:text-[var(--p-ink)]"}`}
          >
            <Icon aria-hidden size={17} /> {l}
          </button>
        ))}
      </nav>
      <MediaLibrary key={tab} tenant={tenant} kind={tab === "videos" ? "VIDEO" : "IMAGE"} />
    </div>
  );
}
