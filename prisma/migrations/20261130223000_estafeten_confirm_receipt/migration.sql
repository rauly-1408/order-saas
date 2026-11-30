-- EstaFetén: preguntar antes de imprimir el ticket del cliente.
UPDATE "Tenant"
SET "settings" = jsonb_set(COALESCE("settings", '{}'::jsonb), '{printing}',
  COALESCE("settings"->'printing', '{}'::jsonb) || '{"autoReceipt":false}'::jsonb, true)
WHERE "slug" = 'estafeten';
