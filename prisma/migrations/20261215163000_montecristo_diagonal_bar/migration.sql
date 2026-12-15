-- Todos los tramos tienen un grosor de 4,8% del ancho en un plano 4:3.
WITH configurations(segment, x, y, w, h, rotation) AS (
  VALUES (1, 12.0, 22.0, 4.8, 31.0, 0),
         (2, 14.4, 49.6, 30.4, 6.4, 0),
         (3, 42.2, 53.933, 10.1, 6.4, 45),
         (4, 49.6, 58.267, 45.4, 6.4, 0)
), target_store AS (
  SELECT s.id, s."floorPlan" AS plan
  FROM "Store" s JOIN "Tenant" t ON s."tenantId" = t.id
  WHERE t.slug = 'montecristo' AND s.name = 'Montecristo' AND s.active
    AND jsonb_typeof(s."floorPlan"->'Barra') = 'array'
), bar_segments AS (
  SELECT s.id, f.ordinality, row_number() OVER (PARTITION BY s.id ORDER BY (f.item->>'x')::numeric, f.ordinality) AS segment,
         count(*) OVER (PARTITION BY s.id) AS segments
  FROM target_store s
  CROSS JOIN LATERAL jsonb_array_elements(s.plan->'Barra') WITH ORDINALITY AS f(item, ordinality)
  WHERE f.item->>'kind' = 'BAR'
), updated AS (
  SELECT s.id, s.plan, jsonb_agg(
    CASE WHEN c.segment IS NULL THEN f.item ELSE f.item || jsonb_build_object(
      'x', c.x, 'y', c.y, 'w', c.w, 'h', c.h, 'rotation', c.rotation
    ) END ORDER BY f.ordinality
  ) AS fixtures
  FROM target_store s
  CROSS JOIN LATERAL jsonb_array_elements(s.plan->'Barra') WITH ORDINALITY AS f(item, ordinality)
  LEFT JOIN bar_segments b ON b.id = s.id AND b.ordinality = f.ordinality AND b.segments = 4
  LEFT JOIN configurations c ON c.segment = b.segment
  GROUP BY s.id, s.plan
  HAVING count(c.segment) = 4
)
UPDATE "Store" s SET "floorPlan" = jsonb_set(u.plan, '{Barra}', u.fixtures)
FROM updated u WHERE s.id = u.id AND s."floorPlan" = u.plan;
