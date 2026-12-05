-- Completa la activación cuando existe historial verificable para alguna familia.
-- Los registros antiguos con estado pagado pueden carecer de fecha de cobro.
WITH "Arabial" AS (
  SELECT s.* FROM "Store" s JOIN "Tenant" t ON t.id = s."tenantId"
  WHERE t.slug = 'estafeten' AND s.active AND s.name ILIKE '%Arabial%'
), "Families" AS (
  SELECT * FROM (VALUES
    (1, '^(bebidas?|refrescos?)$'),
    (2, '^postres?$'),
    (3, '^(complementos?|entrantes?)$'),
    (4, '^salsas?$')
  ) AS family(position, pattern)
), "Config" AS (
  SELECT s.id, trigger.id AS "triggerId", winners.products,
    to_jsonb(ARRAY(
      SELECT channel
      FROM (VALUES ('TAKEAWAY', s."takeawayEnabled"), ('DELIVERY', s."deliveryEnabled")) AS options(channel, enabled)
      WHERE enabled AND (
        jsonb_typeof(s."drinkSuggestion"->'channels') IS DISTINCT FROM 'array'
        OR (s."drinkSuggestion"->'channels') ? channel
      )
    )) AS channels
  FROM "Arabial" s
  CROSS JOIN LATERAL (
    SELECT c.id FROM "Category" c
    WHERE c."tenantId" = s."tenantId" AND c."isActive"
      AND c.slug = 'molletes-de-carne'
    ORDER BY COALESCE(c.id = s."drinkSuggestion"->>'eligibleCategoryId', false) DESC, c.id
    LIMIT 1
  ) trigger
  CROSS JOIN LATERAL (
    SELECT jsonb_agg(ranked.id ORDER BY f.position) AS products
    FROM "Families" f
    CROSS JOIN LATERAL (
      SELECT p.id
      FROM "Product" p
      JOIN "Category" c ON c.id = p."categoryId" AND c."isActive"
      JOIN "OrderLine" l ON l."productId" = p.id AND NOT l.courtesy AND l."totalCents" > 0
      JOIN "Order" o ON o.id = l."orderId" AND o."tenantId" = s."tenantId" AND o."storeId" = s.id
      WHERE p."tenantId" = s."tenantId" AND p."isActive" AND p."isAvailable" AND NOT p."stockOut" AND NOT p."isCombo"
        AND lower(trim(c.name)) ~ f.pattern
        AND (o."paymentStatus" = 'PAID' OR o.status = 'PAID') AND o."paymentStatus" <> 'REFUNDED' AND o.status <> 'CANCELLED'
        AND COALESCE(o."paidAt", o."createdAt") >= CURRENT_TIMESTAMP - INTERVAL '90 days'
      GROUP BY p.id, p.name
      HAVING SUM(l.quantity) > 0
      ORDER BY SUM(l.quantity) DESC, p.name, p.id
      LIMIT 1
    ) ranked
  ) winners
  WHERE winners.products IS NOT NULL AND (SELECT COUNT(*) FROM "Arabial") = 1
)
UPDATE "Store" s SET "drinkSuggestion" = jsonb_build_object(
  'enabled', true, 'eligibleCategoryId', cfg."triggerId", 'productIds', cfg.products, 'channels', cfg.channels
)
FROM "Config" cfg
WHERE s.id = cfg.id AND jsonb_array_length(cfg.channels) > 0
  AND (s."drinkSuggestion" IS NULL OR NOT (s."drinkSuggestion" ? 'productIds'));
