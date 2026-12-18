"use client";

import { usePathname } from "next/navigation";
import { useLayoutEffect, useRef, type ReactNode } from "react";
import { SaveBarHost } from "./ui";

export default function ConfigContent({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const content = useRef<HTMLElement>(null);

  useLayoutEffect(() => {
    // Solo se reinicia la columna del apartado. En móvil se conserva la
    // navegación de página normal; los enlaces con ancla los resuelve Next.
    if (window.matchMedia("(min-width: 64rem)").matches && !window.location.hash && content.current) {
      content.current.scrollTop = 0;
    }
  }, [pathname]);

  return (
    <section
      ref={content}
      aria-label="Contenido de configuración"
      tabIndex={0}
      className="min-w-0 lg:min-h-0 lg:overflow-y-auto lg:overscroll-contain lg:pb-12 lg:pr-1 lg:[scrollbar-gutter:stable]"
    >
      <div className="max-w-3xl">{children}</div>
      <SaveBarHost />
    </section>
  );
}
