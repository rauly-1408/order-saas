UPDATE "Tenant"
SET branding = branding || jsonb_build_object(
  'primaryColor', '#172417',
  'secondaryColor', '#9A431F',
  'headingColor', '#172417',
  'headerColor', '#172417',
  'backgroundColor', '#FFFDF7',
  'surfaceColor', '#FBF5E8'
)
WHERE slug = 'montecristo';
