-- Añade la tarta clásica al final de las recomendaciones activas de Arabial.
UPDATE "Store" s
SET "drinkSuggestion" = jsonb_set(
  s."drinkSuggestion", '{productIds}',
  (s."drinkSuggestion"->'productIds') || jsonb_build_array(p.id)
)
FROM "Tenant" t
JOIN "Product" p ON p."tenantId" = t.id
JOIN "Category" c ON c.id = p."categoryId" AND c."tenantId" = t.id
WHERE t.slug = 'estafeten'
  AND s.id = 'cmph111wb0004vwq97kc5hto9' AND s."tenantId" = t.id AND s.active
  AND p.id = 'cmv83pgdx007kvwa6y982a07b' AND p."isActive" AND NOT p."isCombo"
  AND c."isActive"
  AND s."drinkSuggestion"->>'enabled' = 'true'
  AND CASE WHEN jsonb_typeof(s."drinkSuggestion"->'productIds') = 'array'
    THEN jsonb_array_length(s."drinkSuggestion"->'productIds') < 8
      AND NOT ((s."drinkSuggestion"->'productIds') ? p.id)
    ELSE false END;
