INSERT INTO "ProductModifierGroup" (id, "productId", "groupId", "sortOrder", "defaultOptionId")
SELECT 'mordisco-feten-extra-' || g.id, p.id, g.id, wanted.position, NULL
FROM "Product" p
JOIN "Tenant" t ON t.id = p."tenantId"
JOIN "ModifierGroup" g ON g."tenantId" = t.id
JOIN (VALUES
  ('SIDE', 'cmv83pann000cvwa614yfpl0t', 1),
  ('SAUCES', 'cmv83pb6o000jvwa6toptno0p', 2),
  ('COMPLEMENTS', 'cmvb8avqs000rvw4sakwg0ote', 3)
) AS wanted(code, id, position) ON wanted.id = g.id AND wanted.code = g.code
WHERE t.slug = 'estafeten' AND p.id = 'cmx55uk010001l90734mgrjpx'
ON CONFLICT ("productId", "groupId") DO NOTHING;
