"use client";

import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import type { Lang } from "@/app/lib/i18n";
import type { HeroBanner } from "@/app/lib/storefrontMarketing";

const motionQuery = "(prefers-reduced-motion: reduce)";
const readReducedMotion = () => window.matchMedia(motionQuery).matches;
const readServerMotion = () => false;
function subscribeToMotion(onChange: () => void) {
  const media = window.matchMedia(motionQuery);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

export default function HeroBanners({ banners, lang, children }: { banners: HeroBanner[]; lang: Lang; children: (banner: HeroBanner) => ReactNode }) {
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState<boolean | null>(null);
  const reducedMotion = useSyncExternalStore(subscribeToMotion, readReducedMotion, readServerMotion);
  const paused = !(playing ?? !reducedMotion);
  const length = banners.length;
  const active = index % length;
  const seconds = banners[active].seconds;
  const english = lang === "en";

  useEffect(() => {
    if (paused || length < 2) return;
    const timer = window.setTimeout(() => setIndex(current => (current + 1) % length), seconds * 1000);
    return () => window.clearTimeout(timer);
  }, [active, length, paused, seconds]);

  return (
    <>
      {banners.map(({ url }, position) => (
        <div key={position} aria-hidden className={`absolute inset-0 bg-cover bg-center transition-opacity duration-500 motion-reduce:transition-none ${position === active ? "opacity-100" : "opacity-0"}`} style={{ backgroundImage: `url("${url}")` }} />
      ))}
      {children(banners[active])}
      {length > 1 && (
        <div className="absolute bottom-2 right-3 z-10 flex items-center gap-0.5 rounded-full bg-black/70 px-1 text-white sm:bottom-4 sm:right-6" role="group" aria-label={english ? "Header slides" : "Banners de cabecera"}>
          {banners.map((_, position) => (
            <button key={position} type="button" className="grid size-11 place-items-center rounded-full focus-visible:outline-2 focus-visible:outline-white" aria-label={`Banner ${position + 1}`} aria-pressed={position === active} onClick={() => setIndex(position)}>
              <span aria-hidden className={`size-2 rounded-full bg-white ${position === active ? "" : "opacity-50"}`} />
            </button>
          ))}
          <button type="button" className="size-11 rounded-full focus-visible:outline-2 focus-visible:outline-white" aria-label={paused ? (english ? "Play slides" : "Reproducir banners") : (english ? "Pause slides" : "Pausar banners")} onClick={() => setPlaying(paused)}>
            <span aria-hidden>{paused ? "▶" : "Ⅱ"}</span>
          </button>
        </div>
      )}
    </>
  );
}
