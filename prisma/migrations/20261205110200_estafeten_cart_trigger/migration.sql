-- La cabecera de Menús aparece vacía en la carta pública actual de Arabial.
-- Usa Molletes de carne como punto de entrada cuando la regla recién activada
-- conserva Menús. Mantiene los productos elegidos y los canales de la regla.
UPDATE "Store" s
SET "drinkSuggestion" = jsonb_set(s."drinkSuggestion", '{eligibleCategoryId}', to_jsonb(target.id))
FROM "Tenant" t
JOIN "Category" old ON old."tenantId" = t.id AND old.slug = 'menus'
JOIN "Category" target ON target."tenantId" = t.id AND target.slug = 'molletes-de-carne' AND target."isActive"
WHERE s."tenantId" = t.id AND t.slug = 'estafeten'
  AND s.active AND s.name ILIKE '%Arabial%'
  AND s."drinkSuggestion"->>'eligibleCategoryId' = old.id
  AND s."drinkSuggestion"->>'enabled' = 'true'
  AND jsonb_typeof(s."drinkSuggestion"->'productIds') = 'array'
  AND EXISTS (
    SELECT 1 FROM "Product" p
    WHERE p."categoryId" = target.id AND p."tenantId" = t.id AND p."isActive" AND p."isAvailable" AND NOT p."stockOut"
  );
