INSERT INTO "Category" (id, "tenantId", slug, name, "sortOrder", "updatedAt")
SELECT 'mc-carta-category-tapa', t.id, 'tapa', 'TAPA',
       COALESCE((SELECT MAX(c."sortOrder") FROM "Category" c WHERE c."tenantId" = t.id AND c.slug <> 'norapp-sin-categoria'), -1) + 1,
       NOW()
FROM "Tenant" t
WHERE t.slug = 'montecristo'
  AND NOT EXISTS (
    SELECT 1 FROM "Category" c
    WHERE c."tenantId" = t.id AND LOWER(TRIM(c.name)) = 'tapa'
  )
ON CONFLICT ("tenantId", slug) DO NOTHING;

WITH tapa_category AS (
  SELECT c.id, c."tenantId"
  FROM "Category" c
  JOIN "Tenant" t ON t.id = c."tenantId"
  WHERE t.slug = 'montecristo' AND LOWER(TRIM(c.name)) = 'tapa'
  ORDER BY (c.slug = 'tapa') DESC, c."sortOrder", c.id
  LIMIT 1
), tapas(position, name) AS (
  VALUES (1, '1era'), (2, '2da'), (3, '3ra'), (4, '4ta'), (5, '5ta'),
         (6, '6ta'), (7, '7ma'), (8, '8va'), (9, '9na'), (10, '10ma')
)
INSERT INTO "Product" (id, "tenantId", "categoryId", slug, name, "basePriceCents", "sortOrder", "updatedAt")
SELECT 'mc-carta-product-tapa-' || tapas.position, c."tenantId", c.id,
       'tapa-' || tapas.position, tapas.name, 0, tapas.position - 1, NOW()
FROM tapa_category c
CROSS JOIN tapas
WHERE NOT EXISTS (
  SELECT 1 FROM "Product" p
  WHERE p."tenantId" = c."tenantId" AND p."categoryId" = c.id
    AND LOWER(TRIM(p.name)) = LOWER(tapas.name)
)
ON CONFLICT ("tenantId", slug) DO NOTHING;
