WITH target AS (
  SELECT p.id, p."tenantId"
  FROM "Product" p JOIN "Tenant" t ON t.id = p."tenantId"
  WHERE t.slug = 'estafeten' AND p.id = 'cmx9j5mp50001l3079ltc5xy6'
), assigned AS (
  INSERT INTO "ProductModifierGroup" (id, "productId", "groupId", "sortOrder", "defaultOptionId")
  SELECT 'mulhacen-options-' || source.id, target.id, source."groupId", source."sortOrder",
    COALESCE(bread.id, source."defaultOptionId")
  FROM target
  JOIN "Product" genil ON genil."tenantId" = target."tenantId" AND genil.id = 'cmv83pbrt001avwa6pyfcsqx5'
  JOIN "ProductModifierGroup" source ON source."productId" = genil.id
  JOIN "ModifierGroup" g ON g.id = source."groupId" AND g."tenantId" = target."tenantId"
  LEFT JOIN LATERAL (
    SELECT o.id FROM "ModifierOption" o
    WHERE g.code = 'BREAD' AND o."groupId" = g.id AND lower(trim(o.name)) = 'tomate y pesto'
    ORDER BY o."sortOrder", o.id LIMIT 1
  ) bread ON true
  ON CONFLICT ("productId", "groupId") DO NOTHING
  RETURNING "productId"
)
UPDATE "Product" p SET "hasModifiers" = true
FROM target
WHERE p.id = target.id AND (
  EXISTS (SELECT 1 FROM assigned)
  OR EXISTS (SELECT 1 FROM "ProductModifierGroup" link WHERE link."productId" = target.id)
);
