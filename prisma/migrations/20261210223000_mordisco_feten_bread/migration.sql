WITH assigned AS (
  INSERT INTO "ProductModifierGroup" (id, "productId", "groupId", "sortOrder", "defaultOptionId")
  SELECT 'mordisco-feten-bread-' || p.id, p.id, g.id, 0, o.id
  FROM "Product" p
  JOIN "Tenant" t ON t.id = p."tenantId"
  JOIN "ModifierGroup" g ON g."tenantId" = t.id AND g.code = 'BREAD'
  JOIN "ModifierOption" o ON o."groupId" = g.id AND o.id = 'cmv83pa940004vwa666fwb4iy'
  WHERE t.slug = 'estafeten' AND p.id = 'cmx55uk010001l90734mgrjpx'
  ON CONFLICT ("productId", "groupId") DO UPDATE
  SET "defaultOptionId" = EXCLUDED."defaultOptionId"
  RETURNING "productId"
)
UPDATE "Product" p
SET "hasModifiers" = true
FROM assigned
WHERE p.id = assigned."productId";
