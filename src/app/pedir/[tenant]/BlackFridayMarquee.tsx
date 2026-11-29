"use client";

import { useState } from "react";
import type { Lang } from "@/app/lib/i18n";
import styles from "./BlackFridayMarquee.module.css";

export default function BlackFridayMarquee({ lang }: { lang: Lang }) {
  const [paused, setPaused] = useState(false);
  const english = lang === "en";
  const message = english ? "Black Friday · Your second mollete at 50% off" : "Black Friday · Tu segundo mollete al 50 %";

  return (
    <div className="flex items-center bg-black text-white">
      <div className="min-w-0 flex-1 overflow-hidden py-2 text-center text-[15px] uppercase tracking-[0.1em]" style={{ fontFamily: 'var(--font-display, "Anton"), "Arial Narrow", Impact, sans-serif' }}>
        <p className={paused ? "px-2" : "sr-only motion-reduce:not-sr-only motion-reduce:px-2"}>{message}</p>
        {!paused && (
          <div aria-hidden className={`${styles.track} flex w-max min-w-[200%] motion-reduce:hidden`}>
            {[0, 1].map((group) => (
              <div key={group} className="flex flex-1 justify-around">
                {[0, 1, 2].map((copy) => <span key={copy} className="whitespace-nowrap px-8">{message}</span>)}
              </div>
            ))}
          </div>
        )}
      </div>
      <button
        type="button"
        onClick={() => setPaused((current) => !current)}
        aria-label={paused ? (english ? "Resume announcement" : "Reanudar anuncio") : (english ? "Pause announcement" : "Pausar anuncio")}
        className="flex min-h-10 min-w-10 shrink-0 items-center justify-center border-l border-white/25 text-sm focus-visible:outline focus-visible:outline-offset-[-3px] motion-reduce:hidden"
      >
        <span aria-hidden>{paused ? "▶" : "Ⅱ"}</span>
      </button>
    </div>
  );
}
