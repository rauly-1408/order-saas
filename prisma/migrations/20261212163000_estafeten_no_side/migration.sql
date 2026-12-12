INSERT INTO "ModifierOption" (
  id, "groupId", name, "priceDeltaCents", "sortOrder", "isAvailable", "updatedAt", translations
)
SELECT 'estafeten-no-side-' || g.id, g.id, 'Sin guarnición', 0,
  COALESCE((SELECT MAX(o."sortOrder") FROM "ModifierOption" o WHERE o."groupId" = g.id), 0) + 1,
  true, CURRENT_TIMESTAMP, '{"en":{"name":"No side"}}'::jsonb
FROM "ModifierGroup" g
JOIN "Tenant" t ON t.id = g."tenantId"
WHERE t.slug = 'estafeten' AND g.code = 'SIDE'
  AND NOT EXISTS (
    SELECT 1 FROM "ModifierOption" o
    WHERE o."groupId" = g.id AND lower(trim(o.name)) = 'sin guarnición'
  )
ON CONFLICT (id) DO NOTHING;
