UPDATE "Tenant"
SET branding = branding || jsonb_build_object(
  'primaryColor', '#9A431F',
  'secondaryColor', '#D88046',
  'headingColor', '#172417',
  'headerColor', '#172417',
  'backgroundColor', '#FBF5E8',
  'surfaceColor', '#FFFDF7',
  'borderColor', '#E3D3B7',
  'textPrimary', '#221B14',
  'textSecondary', '#675447',
  'panel', CASE WHEN jsonb_typeof(branding->'panel') = 'object'
    THEN branding->'panel'
    ELSE '{}'::jsonb END || jsonb_build_object(
      'brand', '#172417',
      'warm', '#F3D69A'
    )
)
WHERE slug = 'montecristo';
