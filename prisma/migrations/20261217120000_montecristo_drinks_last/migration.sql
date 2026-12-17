WITH ordered AS (
  SELECT c.id, row_number() OVER (
    ORDER BY
      CASE
        WHEN c.slug IN ('para-empezar', 'croquetas-caseras', 'molletes-calientes', 'hamburguesas', 'montaditos', 'tostadas') THEN 0
        WHEN c.slug ~* '^(bebid|refresc|cervez|copa|ginebra|whisky|licores|cafes|infusiones|tes)($|[a-z-])' THEN 2
        ELSE 1
      END,
      c."sortOrder", c."createdAt", c.id
  ) - 1 AS position
  FROM "Category" c JOIN "Tenant" t ON t.id = c."tenantId"
  WHERE t.slug = 'montecristo'
)
UPDATE "Category" c SET "sortOrder" = o.position
FROM ordered o WHERE c.id = o.id;
