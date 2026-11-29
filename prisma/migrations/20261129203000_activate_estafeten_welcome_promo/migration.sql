WITH poster AS (
  SELECT t.id AS "tenantId", m.id AS "mediaId", m."mimeType", m.data, m.width, m.height
  FROM "Tenant" t
  JOIN "MediaFile" m ON m."tenantId" = t.id
  WHERE t.slug = 'estafeten'
    AND m.id = 'cmx2aixpr0001l508q8pi629e'
    AND m.kind = 'IMAGE'
    AND m."mimeType" = 'image/jpeg'
    AND m.data IS NOT NULL
    AND COALESCE(t.branding->>'welcomePromoImageUrl', '') = ''
),
saved AS (
  INSERT INTO "BrandAsset" (id, "tenantId", kind, "mimeType", data, width, height, "updatedAt")
  SELECT 'welcome-promo-' || "mediaId", "tenantId", 'WELCOME_PROMO', "mimeType", data, width, height, CURRENT_TIMESTAMP
  FROM poster
  ON CONFLICT ("tenantId", kind) DO UPDATE
    SET "mimeType" = EXCLUDED."mimeType", data = EXCLUDED.data,
        width = EXCLUDED.width, height = EXCLUDED.height, "updatedAt" = EXCLUDED."updatedAt"
  RETURNING "tenantId", "updatedAt"
)
UPDATE "Tenant" t
SET branding = jsonb_set(t.branding, '{welcomePromoImageUrl}',
      to_jsonb('/api/brand/estafeten/welcome-promo?v=' || floor(extract(epoch FROM saved."updatedAt") * 1000)::bigint::text)),
    "updatedAt" = CURRENT_TIMESTAMP
FROM saved
WHERE t.id = saved."tenantId";
