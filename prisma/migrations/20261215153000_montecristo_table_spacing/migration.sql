WITH positions(zone, name, x, y) AS (
  VALUES
    ('Salón', '1', 21, 25), ('Salón', '2', 36, 25), ('Salón', '3', 51, 25),
    ('Salón', '4', 66, 25), ('Salón', '5', 81, 25),
    ('Salón', '6', 21, 51), ('Salón', '7', 36, 51), ('Salón', '8', 51, 51),
    ('Salón', '9', 66, 51), ('Salón', '10', 81, 51),
    ('Salón', '11', 21, 77), ('Salón', '12', 36, 77), ('Salón', '13', 51, 77),
    ('Salón', '14', 66, 77), ('Salón', '15', 81, 77),
    ('Barra', 'T1', 8.5, 29), ('Barra', 'T2', 8.5, 40.5),
    ('Barra', 'T3', 18, 62), ('Barra', 'T4', 26.5, 62), ('Barra', 'T5', 35, 62),
    ('Barra', 'T6', 46.5, 71), ('Barra', 'T7', 55, 71), ('Barra', 'T8', 63.5, 71),
    ('Barra', 'T9', 72, 71), ('Barra', 'T10', 80.5, 71), ('Barra', 'T11', 89, 71)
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
  AND d.zone = p.zone
  AND d.name = p.name;
