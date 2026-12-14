import "server-only";

export const GESTION_TRIAL_TENANT = "norapp-gestion-sandbox";

export function gestionTrialPrice(tenant: string, activeStores: number): number | null {
  if (
    tenant !== GESTION_TRIAL_TENANT ||
    activeStores !== 1 ||
    process.env.VERCEL_ENV === "production" ||
    (process.env.NODE_ENV === "production" && process.env.VERCEL_ENV !== "preview")
  ) return null;

  const database = process.env.DATABASE_URL;
  const sandboxHost = process.env.NORAPP_GESTION_SANDBOX_DB_HOST;
  const price = process.env.NORAPP_GESTION_TEST_PRICE_CENTS;
  if (!database || !sandboxHost || !price || !/^\d+$/.test(price)) return null;

  try {
    if (new URL(database).hostname !== sandboxHost) return null;
  } catch {
    return null;
  }

  const cents = Number(price);
  return Number.isSafeInteger(cents) && cents > 0 ? cents : null;
}

export function formatGestionPrice(cents: number) {
  return new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR" }).format(cents / 100);
}
