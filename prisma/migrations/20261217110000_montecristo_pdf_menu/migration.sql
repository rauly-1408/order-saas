BEGIN;

INSERT INTO "Category" (id, "tenantId", slug, name, description, "sortOrder", "updatedAt")
SELECT 'mc-carta-category-' || c.slug, t.id, c.slug, c.name, c.description, c.sort_order, CURRENT_TIMESTAMP
FROM "Tenant" t
CROSS JOIN (VALUES
  ('para-empezar', 'Para empezar y compartir', NULL, 0),
  ('croquetas-caseras', 'Croquetas caseras', '8 unidades por ración.', 1),
  ('molletes-calientes', 'Molletes calientes', 'Ingrediente extra: 1,00 €.', 2),
  ('hamburguesas', 'Hamburguesas', NULL, 3),
  ('montaditos', 'Montaditos', NULL, 4),
  ('bebidas-carta', 'Bebidas', NULL, 5),
  ('licores-y-chupitos', 'Licores y chupitos', NULL, 6),
  ('bebidas-cubalibres', 'Cubalibres', 'Con Red Bull o bebida energética: +1,50 €.', 7),
  ('tostadas', 'Tostadas', 'Extra en tostada: 0,50 €.', 8),
  ('cafes-y-bebidas-calientes', 'Cafés y bebidas calientes', NULL, 9),
  ('infusiones', 'Infusiones', NULL, 10),
  ('tes', 'Tés', NULL, 11)
) AS c(slug, name, description, sort_order)
WHERE t.slug = 'montecristo'
ON CONFLICT ("tenantId", slug) DO NOTHING;

WITH items(category_slug, slug, name, price_cents, description, sort_order) AS (
  VALUES
  ('para-empezar', 'patatas-bravas', 'Patatas bravas', 650, NULL, 0),
  ('para-empezar', 'patatas-con-alioli', 'Patatas con alioli', 650, NULL, 1),
  ('para-empezar', 'carne-con-tomate', 'Carne con tomate', 700, NULL, 2),
  ('para-empezar', 'ensaladilla-rusa-casera', 'Ensaladilla rusa casera', 700, NULL, 3),
  ('para-empezar', 'fingers-de-pollo-de-la-casa', 'Fingers de pollo de la casa', 800, NULL, 4),
  ('para-empezar', 'patatas-bacon-cheese', 'Patatas bacon & cheese', 800, NULL, 5),
  ('para-empezar', 'albondigas-caseras', 'Albóndigas caseras', 850, NULL, 6),
  ('para-empezar', 'pollo-frito-de-la-cocinera', 'Pollo frito de la cocinera', 850, NULL, 7),
  ('para-empezar', 'huevos-rotos-con-jamon-y-patatas', 'Huevos rotos con jamón y patatas', 850, NULL, 8),
  ('croquetas-caseras', 'croquetas-de-pollo', 'Croquetas de pollo', 850, NULL, 0),
  ('croquetas-caseras', 'croquetas-de-jamon', 'Croquetas de jamón', 900, NULL, 1),
  ('croquetas-caseras', 'croquetas-de-rabo-de-toro', 'Croquetas de rabo de toro', 1100, NULL, 2),
  ('molletes-calientes', 'mollete-de-tortilla-francesa', 'Mollete de tortilla francesa', 600, 'Base de tomate y queso.', 0),
  ('molletes-calientes', 'mollete-de-lomo', 'Mollete de lomo', 600, 'Base de tomate y queso.', 1),
  ('molletes-calientes', 'mollete-de-pechuga-de-pollo', 'Mollete de pechuga de pollo', 650, 'Base de tomate y queso.', 2),
  ('molletes-calientes', 'mollete-de-bacon', 'Mollete de bacon', 650, 'Base de tomate y queso.', 3),
  ('molletes-calientes', 'mollete-montecristo', 'Mollete Montecristo', 800, 'Lomo, bacon, queso, tomate y pimientos.', 4),
  ('hamburguesas', 'normal-de-pollo-o-cerdo', 'Normal de pollo o cerdo', 750, 'Lechuga, tomate y queso.', 0),
  ('hamburguesas', 'completa-de-pollo-o-cerdo', 'Completa de pollo o cerdo', 900, 'Lechuga, tomate, queso, bacon y huevo.', 1),
  ('hamburguesas', 'de-buey', 'De buey', 900, 'Lechuga, tomate y queso.', 2),
  ('hamburguesas', 'completa-de-buey', 'Completa de buey', 1050, 'Lechuga, tomate, queso, bacon y huevo.', 3),
  ('montaditos', 'montadito-de-lomo', 'Montadito de lomo', 350, 'Lomo, queso y tomate.', 0),
  ('montaditos', 'montadito-de-pechuga-de-pollo', 'Montadito de pechuga de pollo', 350, 'Pechuga de pollo, queso y tomate.', 1),
  ('bebidas-carta', 'agua', 'Agua', 150, NULL, 0),
  ('bebidas-carta', 'zumo-de-melocoton', 'Zumo de melocotón', 250, NULL, 1),
  ('bebidas-carta', 'zumo-de-pina', 'Zumo de piña', 250, NULL, 2),
  ('bebidas-carta', 'refrescos', 'Refrescos', 300, NULL, 3),
  ('bebidas-carta', 'agua-con-gas', 'Agua con gas', 300, NULL, 4),
  ('bebidas-carta', 'tonica', 'Tónica', 300, NULL, 5),
  ('bebidas-carta', 'casera', 'Casera', 300, 'Blanca o de limón.', 6),
  ('bebidas-carta', 'mosto', 'Mosto', 300, NULL, 7),
  ('licores-y-chupitos', 'pacharan', 'Pacharán', 150, NULL, 0),
  ('licores-y-chupitos', 'anis', 'Anís', 150, NULL, 1),
  ('licores-y-chupitos', 'ruavieja', 'Ruavieja', 150, NULL, 2),
  ('licores-y-chupitos', 'soberano', 'Soberano', 150, NULL, 3),
  ('licores-y-chupitos', 'baileys', 'Baileys', 150, NULL, 4),
  ('licores-y-chupitos', 'chupito', 'Chupito', 150, NULL, 5),
  ('licores-y-chupitos', 'chupito-especial', 'Chupito especial', 200, NULL, 6),
  ('licores-y-chupitos', 'disaronno', 'Disaronno', 250, NULL, 7),
  ('bebidas-cubalibres', 'cubalibre-normal', 'Cubalibre normal', 600, NULL, 0),
  ('bebidas-cubalibres', 'cubalibre-especial', 'Cubalibre especial', 700, 'Consultar en el local.', 1),
  ('tostadas', 'mantequilla-y-mermelada', 'Mantequilla y mermelada', 150, NULL, 0),
  ('tostadas', 'tomate-y-aceite', 'Tomate y aceite', 150, NULL, 1),
  ('tostadas', 'atun-y-aceite', 'Atún y aceite', 200, NULL, 2),
  ('tostadas', 'bacon-y-aceite', 'Bacon y aceite', 200, NULL, 3),
  ('tostadas', 'queso-y-aceite', 'Queso y aceite', 200, NULL, 4),
  ('tostadas', 'jamon-serrano-y-aceite', 'Jamón serrano y aceite', 200, NULL, 5),
  ('tostadas', 'jamon-york', 'Jamón York', 200, NULL, 6),
  ('tostadas', 'jamon-de-pavo', 'Jamón de pavo', 200, NULL, 7),
  ('tostadas', 'pate', 'Paté', 200, NULL, 8),
  ('tostadas', 'magdalena', 'Magdalena', 100, NULL, 9),
  ('cafes-y-bebidas-calientes', 'cortado', 'Cortado', 100, NULL, 0),
  ('cafes-y-bebidas-calientes', 'cortado-descafeinado', 'Cortado descafeinado', 100, NULL, 1),
  ('cafes-y-bebidas-calientes', 'cafe-solo', 'Café solo', 100, NULL, 2),
  ('cafes-y-bebidas-calientes', 'vaso-de-leche', 'Vaso de leche', 100, NULL, 3),
  ('cafes-y-bebidas-calientes', 'cafe-bombon', 'Café bombón', 150, NULL, 4),
  ('cafes-y-bebidas-calientes', 'cafe-con-leche', 'Café con leche', 150, NULL, 5),
  ('cafes-y-bebidas-calientes', 'cafe-con-leche-descafeinado', 'Café con leche descafeinado', 150, NULL, 6),
  ('cafes-y-bebidas-calientes', 'carajillo', 'Carajillo', 150, NULL, 7),
  ('cafes-y-bebidas-calientes', 'cafe-americano', 'Café americano', 150, NULL, 8),
  ('cafes-y-bebidas-calientes', 'colacao', 'ColaCao', 150, NULL, 9),
  ('cafes-y-bebidas-calientes', 'colacao-xl', 'ColaCao XL', 200, NULL, 10),
  ('infusiones', 'tila', 'Tila', 100, NULL, 0),
  ('infusiones', 'manzanilla', 'Manzanilla', 100, NULL, 1),
  ('infusiones', 'menta-poleo', 'Menta poleo', 100, NULL, 2),
  ('tes', 'te-rojo', 'Té rojo', 100, NULL, 0),
  ('tes', 'te-verde', 'Té verde', 100, NULL, 1)
), catalog AS (
  SELECT i.*, t.id AS tenant_id, c.id AS category_id
  FROM items i
  JOIN "Tenant" t ON t.slug = 'montecristo'
  JOIN "Category" c ON c."tenantId" = t.id AND c.slug = i.category_slug
), updated AS (
  UPDATE "Product" p
  SET "basePriceCents" = i.price_cents,
      description = COALESCE(i.description, p.description),
      "updatedAt" = CURRENT_TIMESTAMP
  FROM catalog i
  WHERE p."tenantId" = i.tenant_id AND (p.slug = i.slug OR lower(p.name) = lower(i.name))
  RETURNING i.tenant_id, i.slug
)
INSERT INTO "Product" (id, "tenantId", "categoryId", slug, name, "basePriceCents", description, "sortOrder", "updatedAt")
SELECT 'mc-carta-product-' || i.slug, i.tenant_id, i.category_id, i.slug, i.name, i.price_cents, i.description, i.sort_order, CURRENT_TIMESTAMP
FROM catalog i
WHERE NOT EXISTS (SELECT 1 FROM updated u WHERE u.tenant_id = i.tenant_id AND u.slug = i.slug)
ON CONFLICT ("tenantId", slug) DO NOTHING;

COMMIT;
