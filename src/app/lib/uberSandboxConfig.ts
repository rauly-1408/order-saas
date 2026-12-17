export const UBER_SANDBOX_STORE = "norapp-uber-sandbox-store";

export function readUberSandboxConfig(env = process.env) {
  const { VERCEL_ENV, UBER_SANDBOX_INGEST_ENABLED, UBER_SANDBOX_SIGNING_KEY, UBER_SANDBOX_CLIENT_ID,
    UBER_SANDBOX_CLIENT_SECRET, UBER_SANDBOX_UBER_STORE_ID, UBER_SANDBOX_NORAPP_STORE_ID,
    UBER_SANDBOX_EXPECTED_DB_HOST, DATABASE_URL, MARKETPLACE_ORDER_CREDENTIALS } = env;
  if (VERCEL_ENV !== "preview" || UBER_SANDBOX_INGEST_ENABLED !== "1" ||
      !UBER_SANDBOX_SIGNING_KEY || !UBER_SANDBOX_CLIENT_ID || !UBER_SANDBOX_CLIENT_SECRET ||
      !UBER_SANDBOX_UBER_STORE_ID || !UBER_SANDBOX_NORAPP_STORE_ID || !UBER_SANDBOX_EXPECTED_DB_HOST ||
      !DATABASE_URL || !MARKETPLACE_ORDER_CREDENTIALS) return null;
  if (UBER_SANDBOX_CLIENT_ID !== "5iq9hzcnlqPsmXohah9vnzrrcF8xRE94" ||
      UBER_SANDBOX_UBER_STORE_ID !== "e4aacad4-c83c-4a09-9458-dd0b41527a5b" ||
      UBER_SANDBOX_NORAPP_STORE_ID !== UBER_SANDBOX_STORE) return null;
  let internalToken: string;
  try {
    if (new URL(DATABASE_URL).hostname !== UBER_SANDBOX_EXPECTED_DB_HOST) return null;
    const settings = JSON.parse(MARKETPLACE_ORDER_CREDENTIALS);
    if (!Object.hasOwn(settings, UBER_SANDBOX_NORAPP_STORE_ID)) return null;
    const entry = settings[UBER_SANDBOX_NORAPP_STORE_ID]?.UBER_EATS;
    if (entry?.printKitchen !== false || typeof entry.token !== "string" || entry.token.length < 32 || entry.token.length > 250) return null;
    internalToken = entry.token;
  } catch { return null; }
  return {
    signingKey: UBER_SANDBOX_SIGNING_KEY, clientId: UBER_SANDBOX_CLIENT_ID, clientSecret: UBER_SANDBOX_CLIENT_SECRET,
    uberStoreId: UBER_SANDBOX_UBER_STORE_ID, internalStoreId: UBER_SANDBOX_NORAPP_STORE_ID, internalToken,
  };
}
