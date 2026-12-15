-- Distancia entre centros de 9,5% del ancho en un plano 4:3, incluidos los codos.
WITH positions(name, x, y) AS (
  VALUES
    ('T1', 8.5, 41.559),
    ('T2', 8.5, 54.225),
    ('T3', 16, 62),
    ('T4', 25.5, 62),
    ('T5', 35, 62),
    ('T6', 42.043, 70.5),
    ('T7', 51.536, 71),
    ('T8', 61.036, 71),
    ('T9', 70.536, 71),
    ('T10', 80.036, 71),
    ('T11', 89.536, 71)
)
UPDATE "DiningTable" AS d
SET "posX" = p.x, "posY" = p.y
FROM positions AS p, "Tenant" AS t, "Store" AS s
WHERE t.slug = 'montecristo'
  AND s."tenantId" = t.id
  AND s.name = 'Montecristo'
  AND s.active
  AND d."tenantId" = t.id
  AND d."storeId" = s.id
  AND d."isActive"
  AND d.zone = 'Barra'
  AND d.name = p.name;
