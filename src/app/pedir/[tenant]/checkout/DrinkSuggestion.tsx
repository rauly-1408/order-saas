"use client";

import { useEffect, useRef, useState } from "react";
import { useCart, type CartItem } from "@/store/cart";
import type { Lang } from "@/app/lib/i18n";

type Suggestion = Omit<CartItem, "id" | "quantity"> & { id: string };
type Channel = "DELIVERY" | "TAKEAWAY";

export default function DrinkSuggestion({ tenant, storeId, channel, lang }: { tenant: string; storeId: string; channel: Channel; lang: Lang }) {
  const cartId = useCart(s => s.cartId);
  const items = useCart(s => s.items);
  const [quoted, setQuoted] = useState<{ key: string; suggestion: Suggestion | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const [changed, setChanged] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const request = useRef<AbortController | null>(null);
  const adding = useRef(false);
  const card = useRef<HTMLDivElement>(null);
  const productIds = [...new Set(items.flatMap(item => [item.productId, ...(item.comboChoices ?? []).map(choice => choice.productId)]))].sort();
  const key = JSON.stringify({ cartId, storeId, channel, lang, productIds });
  const api = `/api/drink-suggestion/${tenant}`;
  const suggestion = quoted?.key === key ? quoted.suggestion : null;
  const suggestionId = suggestion?.id;
  const priceCents = suggestion?.unitPriceCents;
  const expectedProductId = suggestion?.productId;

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
        if (!controller.signal.aborted) setQuoted({ key, suggestion: response.ok ? (await response.json()).suggestion : null });
      } catch {
        if (!controller.signal.aborted) setQuoted({ key, suggestion: null });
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
    if (!suggestionId || !card.current) return;
    const controller = new AbortController();
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting || document.hidden) return;
      observer.disconnect();
      void fetch(api, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...JSON.parse(key), action: "shown", suggestionId, expectedProductId, priceCents }),
        signal: controller.signal,
      }).catch(() => undefined);
    });
    observer.observe(card.current);
    return () => { observer.disconnect(); controller.abort(); };
  }, [api, key, suggestionId, expectedProductId, priceCents]);

  async function add() {
    if (!suggestion || adding.current) return;
    const signal = request.current?.signal;
    adding.current = true;
    setBusy(true);
    setChanged(false);
    try {
      const response = await fetch(api, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...JSON.parse(key), action: "add", suggestionId, expectedProductId, priceCents }), signal,
      });
      const confirmed: Suggestion | null = response.ok ? (await response.json()).suggestion : null;
      if (signal?.aborted) return;
      if (!confirmed) throw new Error();
      const { id, ...item } = confirmed;
      useCart.getState().addItem({ ...item, drinkSuggestionId: id });
    } catch {
      if (!signal?.aborted) {
        setChanged(true);
        setRefresh(n => n + 1);
      }
    } finally {
      adding.current = false;
      setBusy(false);
    }
  }

  return <>
    {suggestion && <div ref={card} className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border)] p-3 text-sm">
      <div className="min-w-0">
        <p className="text-xs text-[var(--text-secondary)]">{lang === "en" ? "Add something extra?" : "¿Algo más para tu pedido?"}</p>
        <p className="mt-0.5 font-semibold">{suggestion.name} · {new Intl.NumberFormat(lang === "en" ? "en-GB" : "es-ES", { style: "currency", currency: "EUR" }).format(suggestion.unitPriceCents / 100)}</p>
      </div>
      <button type="button" disabled={busy} aria-label={lang === "en" ? `Add ${suggestion.name}` : `Añadir ${suggestion.name}`} onClick={add} className="p-press min-h-11 rounded-full bg-[var(--brand-accent)] px-4 font-semibold text-[var(--on-accent)] disabled:opacity-60">
        {lang === "en" ? "Add" : "Añadir"}
      </button>
    </div>}
    {changed && <p role="status" className="mt-2 text-sm">{lang === "en" ? "Could not add the product. The suggestion has been refreshed." : "No se pudo añadir el producto. Hemos actualizado la sugerencia."}</p>}
  </>;
}
