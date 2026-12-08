"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useCart, type CartItem } from "@/store/cart";
import type { Lang } from "@/app/lib/i18n";

type Suggestion = Omit<CartItem, "id" | "quantity"> & { id: string; imageUrl?: string | null };
type Channel = "DELIVERY" | "TAKEAWAY";

export default function DrinkSuggestion({ tenant, storeId, channel, lang }: { tenant: string; storeId: string; channel: Channel; lang: Lang }) {
  const cartId = useCart(s => s.cartId);
  const items = useCart(s => s.items);
  const [quoted, setQuoted] = useState<{ key: string; suggestions: Suggestion[] } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [changed, setChanged] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const request = useRef<AbortController | null>(null);
  const adding = useRef(false);
  const carousel = useRef<HTMLDivElement>(null);
  const [navigation, setNavigation] = useState({ cardsKey: "", previous: false, next: false });
  const productIds = [...new Set(items.flatMap(item => [item.productId, ...(item.comboChoices ?? []).map(choice => choice.productId)]))].sort();
  const key = JSON.stringify({ cartId, storeId, channel, lang, productIds });
  const api = `/api/drink-suggestion/${tenant}`;
  const suggestions = quoted?.key === key ? quoted.suggestions : [];
  const cardsKey = JSON.stringify(suggestions.map(({ id, productId, unitPriceCents }) => ({ id, productId, unitPriceCents })));

  useEffect(() => {
    if (!cartId && items.length) useCart.getState().ensureCartId();
  }, [cartId, items.length]);

  useEffect(() => {
    if (!cartId) return;
    const controller = new AbortController();
    request.current = controller;
    async function quote() {
      try {
        const response = await fetch(api, {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...JSON.parse(key), action: "quote" }), signal: controller.signal,
        });
        if (!controller.signal.aborted) setQuoted({ key, suggestions: response.ok ? (await response.json()).suggestions ?? [] : [] });
      } catch {
        if (!controller.signal.aborted) setQuoted({ key, suggestions: [] });
      }
    }
    void quote();
    const timer = setInterval(() => { if (!document.hidden) void quote(); }, 30_000);
    const refreshVisible = () => { if (!document.hidden) void quote(); };
    document.addEventListener("visibilitychange", refreshVisible);
    return () => {
      controller.abort();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refreshVisible);
    };
  }, [api, cartId, key, refresh]);

  useEffect(() => {
    if (!carousel.current || document.hidden) return;
    const controller = new AbortController();
    const cards: Pick<Suggestion, "id" | "productId" | "unitPriceCents">[] = JSON.parse(cardsKey);
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (entry.intersectionRatio < 0.6 || document.hidden) continue;
        const card = cards.find(item => item.id === entry.target.getAttribute("data-suggestion"));
        if (!card) continue;
        observer.unobserve(entry.target);
        void fetch(api, {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...JSON.parse(key), action: "shown", suggestionId: card.id, expectedProductId: card.productId, priceCents: card.unitPriceCents }),
          signal: controller.signal,
        }).catch(() => undefined);
      }
    }, { threshold: 0.6 });
    carousel.current.querySelectorAll("[data-suggestion]").forEach(card => observer.observe(card));
    return () => { observer.disconnect(); controller.abort(); };
  }, [api, key, cardsKey]);

  useEffect(() => {
    const track = carousel.current;
    if (!track) return;

    const updateNavigation = () => {
      const previous = track.scrollLeft > 1;
      const next = track.scrollLeft < track.scrollWidth - track.clientWidth - 1;
      setNavigation(current => current.cardsKey === cardsKey && current.previous === previous && current.next === next
        ? current
        : { cardsKey, previous, next });
    };
    const observer = new ResizeObserver(updateNavigation);
    observer.observe(track);
    track.addEventListener("scroll", updateNavigation, { passive: true });
    return () => {
      observer.disconnect();
      track.removeEventListener("scroll", updateNavigation);
    };
  }, [cardsKey]);

  function moveCarousel(direction: -1 | 1) {
    const track = carousel.current;
    const first = track?.firstElementChild;
    if (!track || !first) return;

    const start = first.getBoundingClientRect().left;
    const max = Math.max(0, track.scrollWidth - track.clientWidth);
    const positions = Array.from(track.children, card =>
      Math.min(max, card.getBoundingClientRect().left - start));
    const left = direction === 1
      ? positions.find(position => position > track.scrollLeft + 1)
      : positions.findLast(position => position < track.scrollLeft - 1);
    if (left !== undefined) track.scrollTo({ left, behavior: "smooth" });
  }

  async function add(suggestion: Suggestion) {
    if (adding.current) return;
    const signal = request.current?.signal;
    adding.current = true;
    setBusy(suggestion.id);
    setChanged(false);
    try {
      const response = await fetch(api, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...JSON.parse(key), action: "add", suggestionId: suggestion.id, expectedProductId: suggestion.productId, priceCents: suggestion.unitPriceCents }), signal,
      });
      const confirmed: Suggestion | null = response.ok ? (await response.json()).suggestion : null;
      if (signal?.aborted) return;
      if (!confirmed) throw new Error();
      const { id, productId, name, unitPriceCents, optionIds, modifiers } = confirmed;
      useCart.getState().addItem({ productId, name, unitPriceCents, optionIds, modifiers, drinkSuggestionId: id });
    } catch {
      if (!signal?.aborted) {
        setChanged(true);
        setRefresh(n => n + 1);
      }
    } finally {
      adding.current = false;
      setBusy(null);
    }
  }

  return <>
    {!!suggestions.length && <section className="mt-4 min-w-0" aria-label={lang === "en" ? "Suggestions" : "Sugerencias"}>
      <div className="mb-2 flex items-center justify-between gap-2">
        <h3 className="font-semibold">{lang === "en" ? "Add something extra?" : "¿Algo más para tu pedido?"}</h3>
        <div className="flex shrink-0 gap-1">
          <button type="button" className="grid size-11 place-items-center rounded-full border border-[var(--border)] disabled:opacity-40" aria-label={lang === "en" ? "Previous suggestions" : "Sugerencias anteriores"} disabled={navigation.cardsKey !== cardsKey || !navigation.previous} onClick={() => moveCarousel(-1)}><ChevronLeft size={18} aria-hidden /></button>
          <button type="button" className="grid size-11 place-items-center rounded-full border border-[var(--border)] disabled:opacity-40" aria-label={lang === "en" ? "Next suggestions" : "Siguientes sugerencias"} disabled={navigation.cardsKey !== cardsKey || !navigation.next} onClick={() => moveCarousel(1)}><ChevronRight size={18} aria-hidden /></button>
        </div>
      </div>
      <div
        key={cardsKey}
        ref={carousel}
        className={suggestions.length > 1 ? "flex min-w-0 snap-x snap-mandatory gap-3 overflow-x-auto overscroll-x-none pb-2" : "min-w-0 pb-2"}
      >
        {suggestions.map(suggestion => <article key={suggestion.id} data-suggestion={suggestion.id} className={`flex min-w-0 shrink-0 snap-start flex-col gap-2 rounded-xl border border-[var(--border)] p-3 text-sm ${suggestions.length === 1 ? "w-full" : "w-full md:w-[min(74%,13rem)]"}`}>
          {suggestion.imageUrl && <div role="presentation" className="h-24 rounded-lg bg-cover bg-center" style={{ backgroundImage: `url(${JSON.stringify(suggestion.imageUrl)})` }} />}
          <div className="grow">
            <p className="break-words font-semibold">{suggestion.name}</p>
            <p>{new Intl.NumberFormat(lang === "en" ? "en-GB" : "es-ES", { style: "currency", currency: "EUR" }).format(suggestion.unitPriceCents / 100)}</p>
          </div>
          <button type="button" disabled={busy !== null} aria-label={lang === "en" ? `Add ${suggestion.name}` : `Añadir ${suggestion.name}`} onClick={() => void add(suggestion)} className="p-press min-h-11 rounded-full bg-[var(--brand-accent)] px-4 font-semibold text-[var(--on-accent)] disabled:opacity-60">
            {busy === suggestion.id ? "…" : lang === "en" ? "Add" : "Añadir"}
          </button>
        </article>)}
      </div>
    </section>}
    {changed && <p role="status" className="mt-2 text-sm">{lang === "en" ? "Could not add the product. The suggestion has been refreshed." : "No se pudo añadir el producto. Hemos actualizado la sugerencia."}</p>}
  </>;
}
