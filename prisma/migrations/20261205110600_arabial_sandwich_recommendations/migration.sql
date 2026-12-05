WITH categories AS (
  SELECT t.id AS "tenantId", jsonb_agg(c.id ORDER BY c."sortOrder", c.id) AS ids
  FROM "Tenant" t JOIN "Category" c ON c."tenantId" = t.id
  WHERE t.slug = 'estafeten' AND c."isActive"
    AND c.slug IN ('molletes-veganos', 'molletes-del-mar', 'molletes-de-carne', 'special-burguer')
  GROUP BY t.id
)
UPDATE "Store" s SET "drinkSuggestion" = jsonb_set(s."drinkSuggestion", '{eligibleCategoryIds}', categories.ids)
FROM categories
WHERE s.id = 'cmph111wb0004vwq97kc5hto9' AND s."tenantId" = categories."tenantId" AND s.active
  AND jsonb_typeof(s."drinkSuggestion"->'productIds') = 'array'
  AND categories.ids ? (s."drinkSuggestion"->>'eligibleCategoryId')
  AND NOT (s."drinkSuggestion" ? 'eligibleCategoryIds');
