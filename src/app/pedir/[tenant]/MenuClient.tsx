/* eslint-disable @typescript-eslint/no-explicit-any */
"use client";

import { afterCommit } from "@/app/lib/afterCommit";
import { uniqueProducts } from "@/app/lib/productCategoryOrder";
import Link from "next/link";
import { ESTAFETEN_CATEGORIES } from "@/app/lib/estafetenSeo";
import NoraSelect from "@/app/components/NoraSelect";

import { mixBg } from "@/app/lib/cssCompat";
import { useEffect, useMemo, useRef, useState } from "react";
import { LOGO_SIZES, logoAlignmentClass } from "@/app/lib/brand";
import { storefrontMode } from "@/app/lib/storefrontMode";
import { useCart } from "@/store/cart";
import type { TenantTheme, StoreSettings } from "@/app/lib/tenantConfig";
import { themeToCssVars, SYSTEM_DEFAULT_THEME } from "@/app/lib/tenantConfig";
import { WEEKLY_FAVORITES_TENANT } from "@/app/lib/weeklyFavorites";
import type { MenuModifierGroup } from "@/app/lib/menuOptions";
import type { PublicPerks } from "@/app/lib/perks";
import type { OnlinePresence } from "@/app/lib/brand";
import type { PublicStoreInfo } from "@/app/lib/storeOps";
import ProductOptionsSheet from "./ProductOptionsSheet";
import ComboSheet from "./ComboSheet";
import StampCard from "./StampCard";
import { captureCollabFromUrl } from "./collab";
import { ComboCard, ProductCard, PromoTile } from "./StoreCards";
import StoreFooter from "./StoreFooter";
import MenuCarousel from "./MenuCarousel";
import SwipeRow from "./SwipeRow";
import type { DietTag } from "@/app/lib/diet";
import type { BusinessInfo } from "@/app/lib/business";
import type { WeeklyHours } from "@/app/lib/storeStatus";
import { useRouter } from "next/navigation";
import { rememberLang, storeMessage, ui, whenText, type Lang } from "@/app/lib/i18n";
import { rememberStore } from "@/app/lib/shopStore";
import DeliveryPartners, { type PartnerLink } from "./DeliveryPartners";
import DeliveryChooser from "./DeliveryChooser";
import WelcomePromo from "./WelcomePromo";
import HeroBanners from "./HeroBanners";
import { hasPromoPoster, resolvePromoPoster, type StorefrontMarketing } from "@/app/lib/storefrontMarketing";
import { AnnouncementBar, HeaderPromotion } from "./PromotionVisuals";
import categoryDivider from "./CategoryDivider.module.css";
import type { ChoiceProduct, ComboSlotDef } from "@/app/lib/combos";

type MenuProduct = {
  id: string;
  name: string;
  description: string;
  basePriceCents: number;
  imageUrl?: string | null;
  isFeatured?: boolean;
  weeklyFavoriteRank?: number;
  bestSeller?: boolean; // el más vendido de su categoría (últimos 30 días)
  modifierGroups: MenuModifierGroup[];
  allergens?: string[];
  allergenKeys?: string[];
  dietTags?: DietTag[];
  isCombo?: boolean;
  comboSlots?: ComboSlotDef[];
};

type MenuCategory = {
  id: string;
  name: string;
  slug: string;
  description?: string | null;
  sortOrder: number;
  isFeatured: boolean;
  products: MenuProduct[];
};

type MenuClientProps = {
  tenant: string;
  tenantName: string;
  localMenu?: boolean;
  categoryPageSlug?: string;
  useCategoryPaths?: boolean;
  categories: MenuCategory[];
  theme?: TenantTheme;
  marketing?: StorefrontMarketing;
  settings?: StoreSettings;
  store?: PublicStoreInfo | null;
  perks?: PublicPerks;
  online?: OnlinePresence;
  deliveryPartners?: PartnerLink[];
  reservations?: boolean; // «Reservar mesa» en la portada (Configuración → Reservas)
  business: BusinessInfo;
  hours: WeeklyHours | null;
  lang?: Lang;
  languages?: Lang[];
  stores?: { id: string; name: string; address: string | null }[];
  storeId?: string | null;
};

const euros = (cents: number) =>
  (cents / 100).toLocaleString("es-ES", { style: "currency", currency: "EUR" });

export default function MenuClient({ tenant, tenantName, localMenu = false, categories: initialCategories, categoryPageSlug, useCategoryPaths, theme, marketing, settings, store, perks, online, deliveryPartners = [], business, hours, lang = "es", languages = ["es"], stores = [], storeId = null, reservations = false }: MenuClientProps) {
  const T = ui(lang);
  const { hasPickup, hasDelivery, menuOnly } = storefrontMode(settings, deliveryPartners.length, localMenu);
  const router = useRouter();
  const [allCategories, setCategories] = useState(initialCategories);
  const [orderChannel, setOrderChannel] = useState<"TAKEAWAY" | "DELIVERY" | null>(null);
  const deliveryRequest = useRef(0);
  // La carta pública solo muestra categorías con productos disponibles en el canal activo.
  const categories = useMemo(() => allCategories.filter((category) => category.products.length > 0), [allCategories]);
  // router.refresh() actualiza las props del servidor, pero useState conserva
  // el catálogo anterior. Sincronizamos las categorías cuando cambia el idioma.
  // Si el cliente está en la carta de delivery, volvemos a pedir esa variante
  // para no sustituirla accidentalmente por la carta base.
  useEffect(() => {
    let cancelled = false;
    let deliverySelected = false;
    try {
      deliverySelected = !menuOnly && sessionStorage.getItem("pedir-price-channel") === "DELIVERY";
    } catch {}
    if (!deliverySelected) {
      return afterCommit(() => setCategories(initialCategories));
    }
    fetch(`/api/menu/${tenant}?channel=DELIVERY`, { cache: "no-store" })
      .then((response) => response.ok ? response.json() : null)
      .then((menu) => {
        if (!cancelled && Array.isArray(menu?.categories) && sessionStorage.getItem("pedir-price-channel") === "DELIVERY") setCategories(menu.categories);
        else if (!cancelled) setCategories(initialCategories);
      })
      .catch(() => {
        if (!cancelled) setCategories(initialCategories);
      });
    return () => { cancelled = true; };
  }, [initialCategories, tenant, menuOnly]);
  const [deliveryLoadError, setDeliveryLoadError] = useState("");
  // Cambiar de idioma: se guarda la elección y se vuelve a pedir la página.
  function setLang(next: Lang) {
    rememberLang(next);
    router.refresh();
  }
  // Sucursales: cambiar de local recarga horario, zonas y estado de ese local.
  function setStore(id: string) {
    rememberStore(id);
    router.refresh();
  }
  const { items, addItem, inc, dec, remove, reprice } = useCart();
  const [selectedCategory, setActiveCategory] = useState(categoryPageSlug ?? categories[0]?.slug ?? "");
  const activeCategory = categories.some((c) => c.slug === selectedCategory) ? selectedCategory : categories[0]?.slug ?? "";
  // Producto cuyo selector de opciones (pan, guarnición, extras) está abierto.
  const [optionsFor, setOptionsFor] = useState<MenuProduct | null>(null);
  // Combo cuyo selector de pasos está abierto, y lo que se puede elegir dentro.
  const [comboFor, setComboFor] = useState<MenuProduct | null>(null);
  const catalog = useMemo(
    () => new Map<string, ChoiceProduct>(categories.flatMap((c) => c.products.filter((p) => !p.isCombo).map((p) => [p.id, { id: p.id, name: p.name, modifierGroups: p.modifierGroups }]))),
    [categories]
  );
  // Buscador de la carta: sin tildes ni mayúsculas, por nombre y descripción.
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const fold = (x: string) => x.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const q = fold(query.trim());
  const results = useMemo(
    () => {
      if (q.length < 2) return [];
      const all = uniqueProducts(categories.flatMap((c) => c.products)).filter((p) => !p.isCombo);
      // Primero los que lo llevan en el nombre; después, los que lo nombran en la descripción.
      const byName = all.filter((p) => fold(p.name).includes(q));
      return [...byName, ...all.filter((p) => !byName.includes(p) && fold(p.description).includes(q))];
    },
    [q, categories]
  );
  const searching = q.length >= 2;
  const navRef = useRef<HTMLDivElement>(null);
  const sectionRefs = useRef<Record<string, HTMLElement | null>>({});

  useEffect(() => {
    if (!categoryPageSlug) return;
    sectionRefs.current[categoryPageSlug]?.scrollIntoView({ behavior: "instant", block: "start" });
  }, [categoryPageSlug]);

  // Usar el theme del tenant o los defaults del sistema
  const t = theme ?? SYSTEM_DEFAULT_THEME;
  const cssVars = themeToCssVars(t);
  const alignLogo = t.logoUrl ? t.logoAlignment : "left";
  const splitHeader = alignLogo !== "left" && (!menuOnly || languages.includes("en"));
  const logoSize = t.logoUrl ? t.logoSize : "compact";
  const logoLayout = LOGO_SIZES[logoSize];
  const headerHeight = logoLayout.row + (splitHeader ? 48 : 0);

  const totalItems = menuOnly ? 0 : items.reduce((s, i) => s + i.quantity, 0);
  const totalCents = items.reduce((s, i) => s + i.unitPriceCents * i.quantity, 0);

  // Mostrar delivery o takeaway según config
  const deliveryLabel = menuOnly ? (lang === "en" ? "Dine-in menu" : "Carta en el local") : settings?.deliveryEnabled && settings?.takeawayEnabled
    ? T.deliveryAndPickup
    : settings?.deliveryEnabled
    ? T.deliveryOnly
    : settings?.takeawayEnabled
    ? deliveryPartners.length ? T.pickupPlatforms : T.pickupOnly
    : T.onlineOrders;

  // Enlace de un colaborador (?c=CODIGO): se recuerda para el pedido.
  useEffect(() => {
    void captureCollabFromUrl(tenant);
  }, [tenant]);

  useEffect(() => {
    const observers: IntersectionObserver[] = [];
    categories.forEach((cat) => {
      const el = sectionRefs.current[cat.slug];
      if (!el) return;
      const obs = new IntersectionObserver(
        ([entry]) => { if (entry.isIntersecting) setActiveCategory(cat.slug); },
        { rootMargin: "-40% 0px -55% 0px" }
      );
      obs.observe(el);
      observers.push(obs);
    });
    // Al final de la página (pie), la última categoría queda marcada.
    const onScroll = () => {
      const last = categories[categories.length - 1];
      if (last && window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) setActiveCategory(last.slug);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      observers.forEach((o) => o.disconnect());
      window.removeEventListener("scroll", onScroll);
    };
    // Al cerrar el buscador las secciones se vuelven a montar: hay que observarlas otra vez.
  }, [categories, searching]);

  useEffect(() => {
    const nav = navRef.current;
    const pill = nav?.querySelector(`[data-slug="${activeCategory}"]`) as HTMLElement | null;
    if (nav && pill) {
      nav.scrollTo({ left: pill.offsetLeft - nav.clientWidth / 2 + pill.clientWidth / 2, behavior: "smooth" });
    }
  }, [activeCategory]);

  function scrollToCategory(slug: string) {
    const el = sectionRefs.current[slug];
    if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
    setActiveCategory(slug);
  }

  function getQty(productId: string): number {
    return items.filter((i) => i.productId === productId).reduce((s, i) => s + i.quantity, 0);
  }

  function getLineId(productId: string): string | null {
    const item = items.find((i) => i.productId === productId);
    return item ? item.id : null;
  }

  // Ficha del producto (foto grande y descripción): la abre tocar la tarjeta.
  function openProduct(product: MenuProduct) {
    if (product.isCombo && !menuOnly) setComboFor(product);
    else setOptionsFor(product);
  }

  function handleAdd(product: MenuProduct) {
    if (menuOnly) return;
    if (product.isCombo) {
      setComboFor(product);
      return;
    }
    if (product.modifierGroups.length > 0) {
      setOptionsFor(product);
      return;
    }
    addItem({ productId: product.id, name: product.name, unitPriceCents: product.basePriceCents, optionIds: [], modifiers: [] });
    bumpCart();
  }

  const initials = tenantName.slice(0, 2).toUpperCase();
  const upper = cssVars["--heading-case"] === "uppercase";
  const heading = { fontFamily: cssVars["--font-heading"], textTransform: cssVars["--heading-case"] as any, fontWeight: upper ? 400 : 800, lineHeight: 0.95 };
  const weeklyFavoritesEnabled = tenant === WEEKLY_FAVORITES_TENANT;
  const favorites = useMemo(() => {
    const products = uniqueProducts(categories.flatMap((c) => c.products)).filter((p) => !p.isCombo);
    if (!weeklyFavoritesEnabled) return products.filter((p) => p.isFeatured).slice(0, 6);
    return products
      .filter((p): p is MenuProduct & { weeklyFavoriteRank: number } => p.weeklyFavoriteRank != null)
      .sort((a, b) => a.weeklyFavoriteRank - b.weeklyFavoriteRank)
      .slice(0, 4);
  }, [categories, weeklyFavoritesEnabled]);
  const productCard = (product: MenuProduct, badge: "featured" | "bestseller" | null) => {
    const qty = menuOnly ? 0 : getQty(product.id);
    const lineId = getLineId(product.id);
    return (
      <ProductCard
        lang={lang}
        name={product.name}
        description={product.description}
        priceCents={product.basePriceCents}
        imageUrl={product.imageUrl}
        allergens={product.allergens}
        dietTags={product.dietTags}
        allergenKeys={product.allergenKeys}
        qty={qty}
        simple={product.modifierGroups.length === 0}
        badge={badge}
        onAdd={menuOnly ? undefined : () => handleAdd(product)}
        onOpen={() => openProduct(product)}
        onInc={() => { if (lineId) { inc(lineId); bumpCart(); } }}
        onDec={() => { if (!lineId) return; if (qty === 1) remove(lineId); else dec(lineId); }}
      />
    );
  };
  const visiblePromos = (perks?.promotions ?? []).filter((p) => settings?.deliveryEnabled || (p.channel !== "DELIVERY" && p.kind !== "FREE_DELIVERY"));
  const secondUnitPromo = visiblePromos.find((p) => p.kind === "SECOND_UNIT_PERCENT" && (p.productIds ?? []).some((id) => items.some((item) => item.productId === id && item.quantity > 0)));
  const eligiblePromoQuantity = secondUnitPromo
    ? items.filter((item) => (secondUnitPromo.productIds ?? []).includes(item.productId)).reduce((sum, item) => sum + item.quantity, 0)
    : 0;
  const [secondUnitModalOpen, setSecondUnitModalOpen] = useState(false);
  const secondUnitSeen = useRef(false);
  useEffect(() => {
    if (menuOnly || !secondUnitPromo || eligiblePromoQuantity <= 0 || secondUnitSeen.current) return;
    return afterCommit(() => {
      const key = `pedir-second-unit-seen:${tenant}`;
      secondUnitSeen.current = true;
      try {
        if (sessionStorage.getItem(key)) return;
        sessionStorage.setItem(key, "1");
      } catch {}
      setSecondUnitModalOpen(true);
    });
  }, [eligiblePromoQuantity, secondUnitPromo, tenant, menuOnly]);
  const canSchedule = !!store?.slots && (store.slots.TAKEAWAY.length > 0 || store.slots.DELIVERY.length > 0);
  const firstSlug = categories[0]?.slug;
  async function selectOwnDelivery() {
    if (orderChannel === "DELIVERY" && allCategories !== initialCategories) {
      setChooser(false);
      if (firstSlug) scrollToCategory(firstSlug);
      return;
    }
    const request = ++deliveryRequest.current;
    try {
      const response = await fetch(`/api/menu/${tenant}?channel=DELIVERY`, { cache: "no-store" });
      const menu = await response.json();
      if (!response.ok || !Array.isArray(menu.categories)) throw new Error(menu.error ?? "No se pudo cargar la carta delivery");
      if (menu.deliveryPriceListAssigned !== true) throw new Error("El restaurante todavía no tiene una carta asignada a «Web propia · A domicilio». Selecciona una en el panel de administración.");
      const baseMenuResponse = await fetch(`/api/menu/${tenant}`, { cache: "no-store" });
      const baseMenu = await baseMenuResponse.json();
      if (request !== deliveryRequest.current) return;
      if (!baseMenuResponse.ok || !Array.isArray(baseMenu.categories)) throw new Error("No se pudo recuperar la carta base");
      const localPrices = Object.fromEntries(baseMenu.categories.flatMap((category: { products: { id: string; basePriceCents: number }[] }) => category.products.map((product) => [product.id, product.basePriceCents] as [string, number])));
      const deliveryPrices = Object.fromEntries(menu.categories.flatMap((category: { products: { id: string; basePriceCents: number }[] }) => category.products.map((product) => [product.id, product.basePriceCents] as [string, number])));
      const hidden = Object.keys(localPrices).filter((id) => !Object.prototype.hasOwnProperty.call(deliveryPrices, id));
      reprice(deliveryPrices, localPrices, hidden);
      setCategories(menu.categories);
      setOrderChannel("DELIVERY");
      setDeliveryLoadError("");
      try { sessionStorage.setItem("pedir-channel", "DELIVERY"); sessionStorage.setItem("pedir-price-channel", "DELIVERY"); } catch {}
      setChooser(false);
      const firstAvailable = (menu.categories as MenuCategory[]).find((category) => category.products.length > 0);
      if (firstAvailable) scrollToCategory(firstAvailable.slug);
    } catch (error) {
      if (request !== deliveryRequest.current) return;
      console.error("[menu] no se pudo cargar la carta delivery", error);
      setDeliveryLoadError(error instanceof Error ? error.message : "No se pudo cargar la carta a domicilio. Inténtalo de nuevo.");
      setChooser(false);
    }
  }
  // Si vuelve a la carta antes de pasar por checkout, conserva el canal elegido.
  useEffect(() => {
    if (menuOnly) return;
    try {
      if (sessionStorage.getItem("pedir-price-channel") !== "DELIVERY") return;
      let cancelled = false;
      fetch(`/api/menu/${tenant}?channel=DELIVERY`, { cache: "no-store" })
        .then((r) => r.ok ? r.json() : null)
        .then(async (menu) => {
          if (cancelled || !Array.isArray(menu?.categories)) return;
          if (menu.deliveryPriceListAssigned !== true) {
            setDeliveryLoadError("No hay una carta asignada a «Web propia · A domicilio». Configúrala en el panel de administración.");
            return;
          }
          const baseResponse = await fetch(`/api/menu/${tenant}`, { cache: "no-store" });
          const baseMenu = await baseResponse.json();
          if (cancelled || sessionStorage.getItem("pedir-price-channel") !== "DELIVERY" || !baseResponse.ok || !Array.isArray(baseMenu.categories)) return;
          // El carrito persistido ya tiene precios delivery; volver a la carta no debe sumar otra vez la diferencia.
          setCategories(menu.categories);
          setDeliveryLoadError("");
        })
        .catch(() => {});
      return () => { cancelled = true; };
    } catch {}
  }, [tenant, reprice, menuOnly]);
  // La primera visita empieza eligiendo cómo recibir el pedido. La elección se conserva en esta sesión.
  const [startChoice, setStartChoice] = useState(false);
  const [promoContinue, setPromoContinue] = useState<(() => void) | null>(null);
  const promoSeen = useRef(false);
  const poster = resolvePromoPoster(marketing, t.welcomePromoImageUrl, lang === "en" ? "I want it now" : "Lo quiero ya");
  const promoDelay = poster.delay;
  const banners = marketing?.banners ?? [];
  const reservationUrl = `/pedir/${tenant}/reservar`;
  const hasHeroImage = banners.length > 0 || Boolean(t.heroImageUrl);
  const showPickup = hasPickup && (orderChannel === "TAKEAWAY" || !hasDelivery);
  useEffect(() => {
    if (menuOnly) return;
    return afterCommit(() => {
      try {
        const selected = sessionStorage.getItem("pedir-channel") || sessionStorage.getItem("pedir-price-channel");
        if (selected === "DELIVERY" || selected === "TAKEAWAY") setOrderChannel(selected);
        else setStartChoice(true);
      } catch { setStartChoice(true); }
    });
  }, [menuOnly]);
  function selectPickup() {
    deliveryRequest.current++;
    if (orderChannel === "DELIVERY") {
      const pickupPrices = Object.fromEntries(initialCategories.flatMap((category) => category.products.map((product) => [product.id, product.basePriceCents])));
      const currentPrices = Object.fromEntries(allCategories.flatMap((category) => category.products.map((product) => [product.id, product.basePriceCents])));
      const hidden = Object.keys(currentPrices).filter((id) => !Object.hasOwn(pickupPrices, id));
      reprice(pickupPrices, currentPrices, hidden);
      setCategories(initialCategories);
    }
    setOrderChannel("TAKEAWAY");
    setDeliveryLoadError("");
    try { sessionStorage.setItem("pedir-channel", "TAKEAWAY"); sessionStorage.setItem("pedir-price-channel", "TAKEAWAY"); } catch {}
    setStartChoice(false);
  }
  function selectDelivery() {
    setStartChoice(false);
    if (settings?.deliveryEnabled) {
      void selectOwnDelivery();
    } else if (deliveryPartners.length > 0) {
      setChooser(true);
    }
  }
  function afterChoosing(continueOrder: () => void) {
    if (!hasPromoPoster(poster) || promoSeen.current) {
      continueOrder();
      return;
    }
    promoSeen.current = true;
    setStartChoice(false);
    if (promoDelay > 0) {
      continueOrder();
      setPromoContinue(() => () => {});
    } else {
      setPromoContinue(() => continueOrder);
    }
  }
  function chooseReservation(event: React.MouseEvent<HTMLAnchorElement>) {
    if (!hasPromoPoster(poster) || promoSeen.current || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (promoDelay > 0) {
      promoSeen.current = true;
      router.push(`${reservationUrl}?cartel=1`);
    } else {
      afterChoosing(() => router.push(reservationUrl));
    }
  }
  // «A domicilio» puede abrir el selector de plataformas o cargar la carta delivery propia.
  const [chooser, setChooser] = useState(false);

  // Animaciones al hacer scroll: los bloques con data-reveal aparecen al entrar en pantalla.
  const rootRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    root.classList.add("s-js");
    const io = new IntersectionObserver(
      (entries) => entries.forEach((e) => e.isIntersecting && (e.target.classList.add("is-in"), io.unobserve(e.target))),
      { rootMargin: "0px 0px -8% 0px" }
    );
    root.querySelectorAll("[data-reveal]").forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [categories, searching]);

  // El carrito "salta" cada vez que se añade algo.
  const [bump, setBump] = useState(0);
  const bumpCart = () => setBump((b) => b + 1);

  // Contenedor común: mismo margen para todo (como las webs de las cadenas).
  const wrap = "mx-auto w-full max-w-7xl px-4 sm:px-8";

  const defaultHero = (
    <div className={`${wrap} relative flex min-h-[240px] flex-col justify-end py-7 sm:min-h-[440px] sm:py-16 ${banners.length > 1 ? "pb-14" : ""}`}>
      {tenant !== "estafeten" && <p className="s-up text-[13px] font-semibold uppercase tracking-[0.14em] opacity-85" style={{ ["--i" as any]: 0 }}>{deliveryLabel}</p>}
      <h1 className={`s-up mt-3 max-w-3xl ${tenant === "estafeten" ? "text-[36px] sm:text-[64px]" : "text-[44px] sm:text-[88px]"} [text-wrap:balance]`} style={{ ...heading, ["--i" as any]: 1, color: hasHeroImage ? "#ffffff" : cssVars["--bg-base"] }}>
        {tenant === "estafeten" ? (lang === "en" ? "What are you craving today?" : "¿Qué te apetece hoy?") : tenantName}
      </h1>
      <p className="s-up mt-4 max-w-md text-[16px] opacity-90" style={{ ["--i" as any]: 2 }}>{tenant === "estafeten" ? (lang === "en" ? "Soft and fluffy molletes." : "Molletes tiernos y esponjosos.") : menuOnly ? (lang === "en" ? "Browse the menu and order with our team." : "Consulta la carta y pide al personal.") : T.tagline}</p>
      <div className={tenant === "estafeten" ? "s-up mt-5 grid w-full max-w-md grid-cols-2 gap-2" : "s-up mt-7 flex flex-wrap gap-3"} style={{ ["--i" as any]: 3 }}>
        {firstSlug && (
          tenant === "estafeten" ? (
            <a href="#carta" onClick={(event) => {
              if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
              event.preventDefault();
              scrollToCategory(firstSlug);
            }} className={`p-press cursor-pointer text-center no-underline rounded-full px-6 py-3.5 text-[15px] font-bold shadow-[0_12px_28px_-12px_rgba(0,0,0,0.6)] col-span-2`} style={{ backgroundColor: cssVars["--brand-secondary"], color: "var(--on-secondary)" }}>
              {T.seeMenu}
            </a>
          ) : (
            <button onClick={() => scrollToCategory(firstSlug)} className={`p-press cursor-pointer rounded-full px-6 py-3.5 text-[15px] font-bold shadow-[0_12px_28px_-12px_rgba(0,0,0,0.6)]`} style={{ backgroundColor: cssVars["--brand-secondary"], color: "var(--on-secondary)" }}>
              {T.seeMenu}
            </button>
          )
        )}
        {hasDelivery && (
          <button type="button" onClick={() => afterChoosing(selectDelivery)} className={`p-press cursor-pointer rounded-full bg-transparent font-bold ${tenant === "estafeten" ? "flex min-h-11 items-center justify-center gap-2 border px-2 py-2 text-sm" : "border-2 px-6 py-3 text-[15px]"}`} style={{ borderColor: "currentColor", color: "inherit" }}>
            {tenant === "estafeten" ? <svg aria-hidden width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><circle cx="5" cy="17" r="3"/><circle cx="19" cy="17" r="3"/><path d="m5 17 5-9 5 9H5m10 0 4-9h-3M8 8h4"/></svg> : "🛵"} {T.delivery}
          </button>
        )}
        {!menuOnly && reservations && (
          <a href={reservationUrl} onClick={chooseReservation} className={`p-press cursor-pointer rounded-full font-bold no-underline ${tenant === "estafeten" ? "flex min-h-11 items-center justify-center gap-2 border px-2 py-2 text-sm" : "border-2 px-6 py-3 text-[15px]"}`} style={{ borderColor: "currentColor", color: "inherit" }}>
            {tenant === "estafeten" ? <svg aria-hidden width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 10h18"/></svg> : "📅"} {T.bookTable}
          </a>
        )}
      </div>
    </div>
  );

  return (
    <div ref={rootRef} className="min-h-screen" style={{ backgroundColor: cssVars["--bg-base"], color: cssVars["--text-primary"], fontFamily: cssVars["--font-body"], ...(cssVars as any) }}>
      {deliveryLoadError && (
        <div role="alert" className="mx-auto max-w-3xl px-4 pt-4">
          <div className="rounded-xl border border-amber-400/50 bg-amber-50 px-4 py-3 text-sm text-amber-950">
            {deliveryLoadError}
          </div>
        </div>
      )}
      {!menuOnly && startChoice && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="order-start-title">
          <div className="w-full max-w-3xl rounded-[28px] p-6 shadow-2xl sm:p-9" style={{ backgroundColor: cssVars["--surface-0"], color: cssVars["--text-primary"] }}>
            <div className="mb-7 flex flex-col items-center text-center">
              {t.logoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={t.logoUrl} alt={tenantName} className="mb-5 h-16 max-w-[220px] object-contain" />
              ) : (
                <div className="mb-5 flex h-16 w-16 items-center justify-center rounded-2xl text-xl font-extrabold" style={{ backgroundColor: cssVars["--brand-accent"], color: "var(--on-accent)" }}>{initials}</div>
              )}
              <h2 id="order-start-title" className="text-2xl font-extrabold sm:text-3xl" style={heading}>¿Cómo quieres hacer tu pedido?</h2>
              <p className="mt-2 text-sm" style={{ color: cssVars["--text-secondary"] }}>Elige una opción para continuar.</p>
            </div>
            <div className="flex flex-col gap-3 sm:flex-row">
              {hasPickup && (
                <button type="button" onClick={() => afterChoosing(selectPickup)} className="p-5 text-left cursor-pointer transition-transform hover:-translate-y-0.5 sm:flex-1 rounded-2xl" style={{ backgroundColor: cssVars["--brand-accent"], color: "var(--on-accent)" }}>
                  <span className="mb-3 block text-2xl" aria-hidden>🛍️</span>
                  <span className="block text-lg font-extrabold">{T.pickupMode}</span>
                  <span className="mt-1 block text-sm opacity-85">Haz tu pedido y recógelo en el local.</span>
                </button>
              )}
              {hasDelivery && (
                <button type="button" onClick={() => afterChoosing(selectDelivery)} className="p-5 text-left cursor-pointer transition-transform hover:-translate-y-0.5 sm:flex-1 rounded-2xl" style={{ backgroundColor: cssVars["--brand-secondary"], color: "var(--on-secondary)" }}>
                  <span className="mb-3 block text-2xl" aria-hidden>🛵</span>
                  <span className="block text-lg font-extrabold">{T.delivery}</span>
                  <span className="mt-1 block text-sm opacity-85">Te lo llevamos a casa.</span>
                </button>
              )}
              {!menuOnly && reservations && (
                <a href={reservationUrl} onClick={chooseReservation} className="p-5 text-left cursor-pointer no-underline transition-transform hover:-translate-y-0.5 sm:flex-1 rounded-2xl" style={{ border: `1px solid ${cssVars["--border"]}`, color: cssVars["--text-primary"] }}>
                  <span className="mb-3 block text-2xl" aria-hidden>📅</span>
                  <span className="block text-lg font-extrabold">Reservar mesa</span>
                  <span className="mt-1 block text-sm" style={{ color: cssVars["--text-secondary"] }}>Elige día y hora para venir.</span>
                </a>
              )}
            </div>
          </div>
        </div>
      )}
      {!menuOnly && promoContinue && hasPromoPoster(poster) && (
        <WelcomePromo poster={poster} tenantName={tenantName} lang={lang} onNavigate={() => setPromoContinue(null)} onContinue={() => {
          setPromoContinue(null);
          promoContinue();
        }} />
      )}
      {!menuOnly && chooser && (
        <DeliveryChooser
          partners={deliveryPartners}
          ownName={settings?.deliveryEnabled ? tenantName : null}
          onOwn={() => void selectOwnDelivery()}
          onClose={() => setChooser(false)}
          lang={lang}
        />
      )}
      {/* Aviso de cerrado: franja fina arriba, no un bloque que tape la portada */}
      {!menuOnly && store && !store.status.open && (
        <div className="px-4 py-2 text-center text-[13px] font-semibold" style={{ backgroundColor: cssVars["--brand-secondary"], color: "var(--on-secondary)" }}>
          🕐 {storeMessage(store.status.kind, store.status.message, lang)}{!store.status.open && store.status.reopens ? ` · ${T.closedOpens(whenText(store.status.reopens, lang)!)}` : ""}
          {canSchedule ? ` · ${T.canSchedule}` : ""}
        </div>
      )}

      {/* Sucursales: el cliente elige su local (solo si hay más de uno) */}
      {stores.length > 1 && (
        <div className="border-b border-[var(--border)] px-4 py-2 text-[13px]" style={{ backgroundColor: cssVars["--surface-1"] }}>
          <label className="mx-auto flex max-w-7xl items-center gap-2 sm:px-4">
            <span aria-hidden>📍</span>
            <span className="shrink-0 font-semibold">{T.yourStore}:</span>
            <NoraSelect
              value={storeId ?? ""}
              onChange={(e) => setStore(e.target.value)}
              className="min-w-0 flex-1 truncate rounded-full bg-transparent px-2 py-1 font-semibold sm:flex-none"
              style={{ border: `1px solid ${cssVars["--border"]}`, color: cssVars["--text-primary"] }}
            >
              {stores.map((st) => (
                <option key={st.id} value={st.id}>
                  {st.name}
                  {st.address ? ` · ${st.address}` : ""}
                </option>
              ))}
            </NoraSelect>
          </label>
        </div>
      )}

      {marketing?.announcement && <AnnouncementBar announcement={marketing.announcement} />}

      {/* Las acciones usan su propia fila si el logo no va a la izquierda. */}
      <header className="sticky top-0 z-50 border-b border-[var(--border)]" style={{ backgroundColor: cssVars["--header-bg"] }}>
        <div className={`${wrap} ${alignLogo === "left" ? "flex items-center gap-3" : "grid grid-cols-1 items-center"}`} style={alignLogo === "left" ? { height: logoLayout.row } : undefined}>
          <a data-logo-align={alignLogo} data-logo-size={logoSize} style={alignLogo === "left" ? undefined : { height: logoLayout.row }} href="#" onClick={(e) => { e.preventDefault(); window.scrollTo({ top: 0, behavior: "smooth" }); }} className={`flex min-w-0 items-center gap-3 no-underline ${alignLogo === "left" ? "" : logoAlignmentClass(alignLogo)}`}>
            {t.logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={t.logoUrl} alt={tenantName} className="w-auto shrink-0 object-contain" style={{ height: logoLayout.image, maxWidth: logoSize !== "compact" && alignLogo === "left" && !menuOnly ? `min(${logoLayout.width}px, 43vw)` : logoLayout.width }} />
            ) : (
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-[15px] font-extrabold" style={{ backgroundColor: cssVars["--brand-accent"], color: "var(--on-accent)" }}>
                {initials}
              </span>
            )}
            {/* Con logo, el nombre escrito sobra (el logo ya lo dice y lleva el nombre como alt) */}
            {!t.logoUrl && <span className="truncate text-[16px] font-semibold" style={{ color: cssVars["--on-header"] }}>{tenantName}</span>}
          </a>
          <div className={splitHeader ? "ml-auto flex h-12 items-center gap-2" : alignLogo === "left" ? "ml-auto flex items-center gap-2" : "hidden"}>
            {!menuOnly && store && (
              <span className="hidden items-center gap-1.5 rounded-full px-3 py-1.5 text-[12px] font-semibold sm:inline-flex" style={{ border: `1px solid ${cssVars["--border"]}`, color: cssVars["--on-header"] }}>
                <span className={`h-2 w-2 rounded-full ${store.status.open ? "bg-emerald-500" : ""}`} style={store.status.open ? undefined : { backgroundColor: cssVars["--brand-secondary"] }} />
                {store.status.open ? T.open : T.closed}
              </span>
            )}
            {(hasPickup || hasDelivery) && (
              <button type="button" onClick={() => hasPickup ? setStartChoice(true) : afterChoosing(selectDelivery)} className="p-press hidden rounded-full px-4 py-2 text-[13px] font-bold sm:inline-block" style={{ backgroundColor: cssVars["--brand-secondary"], color: "var(--on-secondary)" }}>
                <span aria-hidden>{showPickup ? "🛍️" : "🛵"}</span> {showPickup ? T.pickupMode : T.delivery}
              </button>
            )}
            {/* Idioma: ES / EN (solo si el restaurante tiene la carta traducida) */}
            {languages.includes("en") && (
              <div className="flex rounded-full p-0.5 text-[12px] font-bold" style={{ border: `1px solid ${cssVars["--border"]}` }} role="group" aria-label={T.language}>
                {(["es", "en"] as const).map((l) => (
                  <button
                    key={l}
                    onClick={() => l !== lang && setLang(l)}
                    aria-pressed={l === lang}
                    className="p-press flex h-9 min-w-10 items-center justify-center rounded-full px-2.5 uppercase"
                    style={l === lang ? { backgroundColor: cssVars["--brand-accent"], color: "var(--on-accent)" } : { color: cssVars["--on-header"] }}
                  >
                    {l}
                  </button>
                ))}
              </div>
            )}
            {!menuOnly && <a
              href={`/pedir/${tenant}/checkout`}
              aria-label={`${T.viewOrder}: ${T.items(totalItems)}`}
              className="p-press relative flex h-11 items-center gap-2 rounded-full px-4 text-[14px] font-bold no-underline"
              style={{ backgroundColor: cssVars["--brand-accent"], color: "var(--on-accent)" }}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d="M6 7h12l-1 13H7z" />
                <path d="M9 7a3 3 0 0 1 6 0" />
              </svg>
              <span key={bump} className={bump ? "s-bump inline-block" : "inline-block"}>{totalItems > 0 ? euros(totalCents) : T.order}</span>
              {totalItems > 0 && (
                <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-[11px] font-bold" style={{ backgroundColor: cssVars["--brand-secondary"], color: "var(--on-secondary)" }}>
                  {totalItems}
                </span>
              )}
            </a>}
          </div>
        </div>
      </header>

      {/* Portada a todo lo ancho: foto con zoom lento y titular grande a la izquierda */}
      {menuOnly ? (
        <section className={`${wrap} py-6 sm:py-9`}>
          <h1 className="text-[30px] sm:text-[44px]" style={heading}>{tenantName} · {lang === "en" ? "Menu" : "Carta"}</h1>
          <p className="mt-2 text-sm text-[var(--text-secondary)]">{lang === "en" ? "Browse the menu and order with our team." : "Consulta la carta y pide al personal."}</p>
        </section>
      ) : <section className="relative overflow-hidden" style={{ backgroundColor: cssVars["--brand-accent"], color: hasHeroImage ? "#ffffff" : "var(--on-accent)" }}>
        {banners.length ? (
          <HeroBanners banners={banners} lang={lang}>
            {banner => <>
              <div aria-hidden className="absolute inset-0 bg-gradient-to-r from-black/75 via-black/40 to-black/10" />
              {banner.content ? (
                <div className={`${wrap} @container relative flex min-h-[240px] flex-col justify-end pt-7 sm:min-h-[440px] sm:py-16 ${banners.length > 1 ? "pb-16" : "pb-7"}`}>
                  <HeaderPromotion content={banner.content} />
                </div>
              ) : defaultHero}
            </>}
          </HeroBanners>
        ) : (
          <>
            {t.heroImageUrl && <div aria-hidden className="s-kenburns absolute inset-0" style={{ backgroundImage: `url("${t.heroImageUrl}")`, backgroundSize: "cover", backgroundPosition: "center" }} />}
            <div aria-hidden className="absolute inset-0" style={{ background: hasHeroImage ? "linear-gradient(90deg, rgba(0,0,0,0.72) 0%, rgba(0,0,0,0.35) 55%, rgba(0,0,0,0.1) 100%)" : "radial-gradient(circle at 85% 20%, rgba(255,255,255,0.18) 0, transparent 45%)" }} />
            {defaultHero}
          </>
        )}
      </section>}

      {/* Categorías: barra fija bajo la cabecera, alineada con el contenido */}
      <nav id="carta" className="sticky z-40 border-b border-[var(--border)] shadow-[0_8px_20px_-18px_rgba(0,0,0,0.4)]" style={{ backgroundColor: cssVars["--surface-0"], top: headerHeight, scrollMarginTop: headerHeight }} aria-label={T.categories}>
        {searchOpen ? (
          <div className={`${wrap} flex items-center gap-2 py-2.5`}>
            <label className="flex h-11 min-w-0 flex-1 items-center gap-2 rounded-full border px-4" style={{ borderColor: cssVars["--brand-accent"], backgroundColor: cssVars["--surface-1"] }}>
              <SearchIcon />
              <input
                autoFocus
                type="search"
                enterKeyHint="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={T.searchPlaceholder}
                aria-label={T.search}
                className="min-w-0 flex-1 bg-transparent text-[16px] outline-none"
                style={{ color: cssVars["--text-primary"] }}
              />
            </label>
            <button type="button" onClick={() => { setSearchOpen(false); setQuery(""); }} className="p-press h-11 shrink-0 px-2 text-[14px] font-semibold" style={{ color: cssVars["--brand-accent"] }}>
              {T.cancel}
            </button>
          </div>
        ) : (
        <div ref={navRef} className={`${wrap} flex gap-2 overflow-x-auto py-3`} style={{ scrollbarWidth: "none" }}>
          <button
            type="button"
            onClick={() => setSearchOpen(true)}
            aria-label={T.search}
            title={T.search}
            className="p-press flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-full border border-[var(--border)] text-[var(--text-secondary)] [@media(hover:hover)]:hover:border-[var(--brand-accent)] [@media(hover:hover)]:hover:text-[var(--brand-accent)]"
          >
            <SearchIcon />
          </button>
          {categoryPageSlug && (
            <Link href="/pedir" className="p-press shrink-0 rounded-full border border-[var(--border)] px-4 py-2.5 text-[14px] font-medium text-[var(--text-secondary)]">
              {lang === "en" ? "Full menu" : "Carta completa"}
            </Link>
          )}
          {categories.map((cat) => {
            const isActive = activeCategory === cat.slug;
            const publicSegment = !menuOnly && useCategoryPaths
              ? Object.keys(ESTAFETEN_CATEGORIES).find((segment) => ESTAFETEN_CATEGORIES[segment].slug === cat.slug)
              : undefined;
            return (
              <a
                key={cat.slug}
                data-slug={cat.slug}
                href={publicSegment ? `/pedir/${publicSegment}` : `${categoryPageSlug ? "/pedir" : ""}#categoria-${encodeURIComponent(cat.slug)}`}
                onClick={(event) => {
                  if (!publicSegment || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                  event.preventDefault();
                  const path = `/pedir/${publicSegment}`;
                  if (window.location.pathname !== path) window.history.pushState(null, "", path + window.location.search);
                  scrollToCategory(cat.slug);
                }}
                aria-current={isActive ? "location" : undefined}
                // Al pasar el ratón se tiñe con el color de la marca (en móvil no hay hover).
                className={`p-press shrink-0 rounded-full border px-4 py-2.5 text-[14px] transition-colors duration-300 ${
                  isActive
                    ? "border-transparent bg-[var(--brand-accent)] font-bold text-[var(--on-accent)]"
                    : "border-[var(--border)] bg-transparent font-medium text-[var(--text-secondary)] [@media(hover:hover)]:hover:border-[var(--brand-accent)] [@media(hover:hover)]:hover:bg-black/[0.04] [@media(hover:hover)]:hover:text-[var(--brand-accent)]"
                }`}
              >
                {cat.name}
              </a>
            );
          })}
        </div>
        )}
      </nav>

      {!menuOnly && secondUnitPromo && secondUnitModalOpen && eligiblePromoQuantity > 0 && (
        <div
          className="fixed inset-0 z-[120] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
          role="presentation"
          onClick={() => setSecondUnitModalOpen(false)}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="second-unit-promo-title"
            className="relative w-full max-w-md overflow-hidden rounded-[28px] border border-[#d6b66a]/50 bg-[#171717] px-6 pb-6 pt-8 text-center text-white shadow-2xl sm:px-8"
            onClick={(event) => event.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setSecondUnitModalOpen(false)}
              aria-label={lang === "en" ? "Close promotion" : "Cerrar promoción"}
              className="absolute right-4 top-4 flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-xl text-white transition hover:bg-white/20"
            >
              ×
            </button>
            <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full border border-[#d6b66a]/50 bg-[#d6b66a]/10 text-3xl" aria-hidden="true">🖤</div>
            <p className="text-xs font-black uppercase tracking-[0.2em] text-[#e5c779]">{secondUnitPromo.name || "Black Fetén"}</p>
            <h2 id="second-unit-promo-title" className="mt-3 text-2xl font-black leading-tight sm:text-3xl">
              {lang === "en" ? "50% OFF THE SECOND ITEM" : "¡50 % DE DESCUENTO EN LA SEGUNDA UNIDAD!"}
            </h2>
            <p className="mt-3 text-base font-semibold leading-relaxed text-white/90">
              {lang === "en"
                ? "Add another eligible sandwich and get 50% off the second one!"
                : "¡Sumá otro bocadillo incluido y conseguí un 50 % de descuento en la segunda unidad!"}
            </p>
            <p className="mt-3 text-sm leading-relaxed text-white/65">
              {lang === "en"
                ? "Mix and match eligible sandwiches. The discount is applied automatically to every pair."
                : "Podés combinar distintos bocadillos incluidos. El descuento se aplica automáticamente cada dos unidades."}
            </p>
            <button
              type="button"
              onClick={() => setSecondUnitModalOpen(false)}
              className="mt-6 min-h-12 w-full rounded-full bg-[#e5c779] px-6 py-3 text-sm font-black text-[#171717] transition hover:bg-[#f0d995]"
            >
              {lang === "en" ? "GOT IT, KEEP SHOPPING" : "¡GENIAL, SEGUIR COMPRANDO!"}
            </button>
          </section>
        </div>
      )}
      <main className={`${wrap} ${searching ? "pt-6" : "pt-8"} pb-4`}>
        {searching ? (
          <section aria-live="polite" className="min-h-[50vh]">
            <p className="mb-4 text-[14px] font-semibold" style={{ color: cssVars["--text-secondary"] }}>{T.searchResults(results.length)}</p>
            {results.length ? (
              <Wrap carousel={false} perView={t.menusPerRow} lang={lang}>
                {results.map((product) => (
                  <div key={product.id} className="h-full">
                    {productCard(product, product.isFeatured ? "featured" : product.bestSeller ? "bestseller" : null)}
                  </div>
                ))}
              </Wrap>
            ) : (
              <p className="py-16 text-center text-[15px]" style={{ color: cssVars["--text-secondary"] }}>{T.noResults(query.trim())}</p>
            )}
          </section>
        ) : (
        <>
        {/* A domicilio con plataformas (sin repartidores propios): como McDonald's */}
        {deliveryPartners.length > 0 && (
          <section id="a-domicilio" data-reveal className="mb-12 rounded-[26px] p-6 sm:p-8" style={{ scrollMarginTop: headerHeight + 64, backgroundColor: cssVars["--surface-0"], boxShadow: "0 1px 2px rgba(0,0,0,0.06)" }} aria-label={T.delivery}>
            <div className="grid gap-5 lg:grid-cols-[1fr_minmax(0,520px)] lg:items-center">
              <div>
                <p className="text-[12px] font-bold uppercase tracking-[0.12em]" style={{ color: cssVars["--brand-secondary"] }}>🛵 {T.delivery}</p>
                <h2 className="mt-2 text-[34px] sm:text-[44px]" style={{ ...heading, color: cssVars["--heading-color"] }}>
                  {settings?.deliveryEnabled ? T.alsoInYourApp : T.chooseCourier}
                </h2>
                <p className="mt-2 max-w-md text-[14px]" style={{ color: cssVars["--text-secondary"] }}>
                  {settings?.deliveryEnabled ? T.alsoInYourAppText : T.courierText}
                </p>
              </div>
              <DeliveryPartners partners={deliveryPartners} />
            </div>
          </section>
        )}

        {/* Favoritos semanales en EstáFetén, destacados manuales en las demás cartas. */}
        {favorites.length > 0 && (
          <section className="mb-14" aria-label={T.favorites}>
            <h2 data-reveal className="mb-4 text-[28px] sm:text-[38px]" style={{ ...heading, color: cssVars["--heading-color"] }}>{T.favorites}</h2>
            <SwipeRow className="s-row favorites-row -mx-4 flex items-stretch gap-4 overflow-x-auto px-4 py-2 sm:-mx-8 sm:px-8">
              {favorites.map(product => (
                <div key={product.id} className="w-[84vw] max-w-[360px] shrink-0 sm:w-[260px]">
                  {productCard(product, weeklyFavoritesEnabled ? "bestseller" : "featured")}
                </div>
              ))}
            </SwipeRow>
          </section>
        )}

        {/* Promociones y tarjeta de sellos: fila deslizante de tarjetas de color */}
        {!menuOnly && perks && (visiblePromos.length > 0 || perks.loyalty) && (
          <section className="mb-14" aria-label={T.promotions}>
            <h2 data-reveal className="mb-4 text-[28px] sm:text-[38px]" style={{ ...heading, color: cssVars["--heading-color"] }}>{T.promotions}</h2>
            <SwipeRow className="s-row -mx-4 flex items-stretch gap-4 overflow-x-auto px-4 pb-2 sm:-mx-8 sm:px-8">
              {perks.loyalty && (
                <div data-reveal className="w-[85vw] max-w-[380px] shrink-0 sm:w-[380px]">
                  <StampCard ordersRequired={perks.loyalty.ordersRequired} stamps={null} rewardName={perks.loyalty.rewardName} upperHeadings={upper} lang={lang} />
                </div>
              )}
              {visiblePromos.map((p, i) => (
                <div key={p.id} data-reveal className="flex" style={{ ["--i" as any]: i + 1 }}>
                  <PromoTile promo={p} tone={i % 2 === 0 ? "secondary" : "accent"} upperHeadings={upper} lang={lang} />
                </div>
              ))}
            </SwipeRow>
          </section>
        )}

        {categories.map((cat) => {
          const combos = cat.products.every((p) => p.isCombo);
          return (
            <section key={cat.slug} id={`categoria-${cat.slug}`} ref={(el) => { sectionRefs.current[cat.slug] = el; }} className="mb-10" style={{ scrollMarginTop: headerHeight + 80 }}>
              <div data-reveal className="mb-4">
                <div className="flex items-center gap-3 sm:gap-4" style={{ color: cssVars["--heading-color"] }}>
                  <h2 className="min-w-0 break-words text-[28px] sm:text-[38px]" style={heading}>{cat.name}</h2>
                  <div aria-hidden className={`flex flex-1 items-center ${t.faviconUrl ? "min-w-12 sm:min-w-14" : "min-w-4"}`}>
                    <span className={`${categoryDivider.line} h-0.5 flex-1 bg-current`} />
                    {t.faviconUrl && (
                      <span className={`${categoryDivider.favicon} flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full sm:h-10 sm:w-10 ${tenant === "estafeten" ? "bg-[#00382B]" : "border-2 border-current"}`}>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={tenant === "estafeten" ? "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAIAAAACABAMAAAAxEHz4AAAAGFBMVEX+8dX47ND37NDFx60zXUsCOSoAOSoANSYzbHjRAAABaElEQVR42u2YTU7DMBCFZ9IuQU3T7Jsm7KmKEFvEYThlb4DaG4BQ19BYhTXDoonqn9iYUgGRXjaRJ/Hnsf0yMw7f08+uhAAAAAAAADgZYGg2x2ZTFBFxahrrAICfLP5MEW+3js0LOFuao6ndlM4f2PRqc+kHPD9aHuRTkrVluw6tgTVf8dkgJAAAAACAXqQ2N3VpOS4SIFdao00Jk+pgy74AJPncGVnyW583HVNI6zgbdPCvlagKV5Fq7lNphxJflvti5e4gGG5tZRrhwWp/G+gvvzbF0yQG0NSKO6N2Gp9mEbkn29h8roNjA0obPLjQOiVNlBlFANq9TrT+clGYESroQVa4ostK30w6AJ1RFRHpjwJKWIF+wEcTPNoz07cBvNIaN0cA9MOnQAcAAAAAAL3OTNJRB0gdDygqs4ZRKREvmFQs4H1hPZ4peqvI/gnpB0jpVnySpaEcO4w4dNYQEgAAAADALwE+AfRZV7QLOayEAAAAAElFTkSuQmCC" : t.faviconUrl} alt="" loading="lazy" className={tenant === "estafeten" ? "h-full w-full object-contain p-[18%]" : "h-full w-full object-contain p-0.5"} />
                      </span>
                    )}
                  </div>
                </div>
                {cat.description && <p className="mt-2 text-[14px]" style={{ color: cssVars["--text-secondary"] }}>{cat.description}</p>}
              </div>
              {/* Menús: carrusel (2 en el móvil; en ordenador los que elija el dueño en Marca). Productos: filas en el móvil (ingredientes y foto) y 2 / 3 / 4 columnas desde tableta. */}
              <Wrap carousel={combos} perView={t.menusPerRow} lang={lang}>
                {cat.products.map((product, i) => {
                  const qty = menuOnly ? 0 : getQty(product.id);
                  return (
                    <div key={product.id} data-reveal className="h-full" style={{ ["--i" as any]: Math.min(i, 6) }}>
                      {product.isCombo ? (
                        <ComboCard
                          lang={lang}
                          name={product.name}
                          description={product.description}
                          priceCents={product.basePriceCents}
                          slots={product.comboSlots ?? []}
                          imageUrl={product.imageUrl}
                          qty={qty}
                          onAdd={menuOnly ? undefined : () => handleAdd(product)}
                          upperHeadings={upper}
                        />
                      ) : (
                        productCard(product, product.isFeatured ? "featured" : product.bestSeller ? "bestseller" : null)
                      )}
                    </div>
                  );
                })}
              </Wrap>
            </section>
          );
        })}

        </>
        )}
      </main>

      {/* Pie con los datos del negocio (Configuración → Información del negocio) */}
      <div className={totalItems > 0 ? "pb-24" : ""}>
        <StoreFooter tenant={tenant} tenantName={tenantName} logoUrl={t.logoUrl} business={business} hours={hours} online={online} menuOnly={menuOnly} upperHeadings={upper} lang={lang} />
      </div>
      {optionsFor && (
        <ProductOptionsSheet
          lang={lang}
          product={optionsFor}
          onClose={() => setOptionsFor(null)}
          withQty
          readOnly={menuOnly}
          onAdd={({ quantity, ...line }) => {
            for (let n = 0; n < quantity; n++) addItem({ productId: optionsFor.id, name: optionsFor.name, ...line });
            bumpCart();
            setOptionsFor(null);
          }}
        />
      )}
      {!menuOnly && comboFor && (
        <ComboSheet
          lang={lang}
          combo={{ id: comboFor.id, name: comboFor.name, description: comboFor.description, basePriceCents: comboFor.basePriceCents, comboSlots: comboFor.comboSlots ?? [] }}
          catalog={catalog}
          onClose={() => setComboFor(null)}
          onAdd={(line) => {
            addItem({ productId: comboFor.id, name: comboFor.name, optionIds: [], ...line });
            bumpCart();
            setComboFor(null);
          }}
        />
      )}
      {/* Barra flotante del pedido: toda la barra lleva al pedido (blanco fácil
          para el pulgar). «Vaciar» está en el pedido, no aquí, para no tocarlo sin querer. */}
      {totalItems > 0 && (
        <div className="pointer-events-none fixed inset-x-0 bottom-0 z-50 px-3 pb-[calc(12px+env(safe-area-inset-bottom))] sm:px-6">
          <a
            href={`/pedir/${tenant}/checkout`}
            className="s-up p-press pointer-events-auto mx-auto flex min-h-[60px] max-w-xl items-center gap-3 rounded-full p-2 pl-2 no-underline shadow-[0_18px_40px_-14px_rgba(0,0,0,0.55)]"
            style={{ backgroundColor: cssVars["--brand-accent"], color: "var(--on-accent)" }}
          >
            <span key={bump} className={`flex h-11 min-w-11 shrink-0 items-center justify-center rounded-full px-2 text-[16px] font-bold tabular-nums ${bump ? "s-bump" : ""}`} style={mixBg("color-mix(in srgb, var(--on-accent) 16%, transparent)", "rgba(255,255,255,0.18)")}>
              {totalItems}
            </span>
            <span className="min-w-0 flex-1 truncate text-[16px] font-bold">{T.viewOrder.replace(/\s*→$/, "")}</span>
            <span className="shrink-0 rounded-full px-5 py-3 text-[16px] font-bold tabular-nums" style={{ backgroundColor: cssVars["--bg-base"], color: cssVars["--brand-accent"] }}>
              {euros(totalCents)} →
            </span>
          </a>
        </div>
      )}
    </div>
  );
}

// Los menús van en carrusel; el resto de categorías, en cuadrícula.
function Wrap({ carousel, perView, lang, children }: { carousel: boolean; perView: number; lang: Lang; children: React.ReactNode }) {
  if (carousel) return <MenuCarousel perView={Math.min(Math.max(Number(perView) || 2, 2), 5)} lang={lang}>{children}</MenuCarousel>;
  return <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 lg:grid-cols-3 xl:grid-cols-4">{children}</div>;
}

function SearchIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden className="shrink-0 opacity-70">
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" />
    </svg>
  );
}
