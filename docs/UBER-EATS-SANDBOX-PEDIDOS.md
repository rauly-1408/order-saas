# Uber Eats → Pedidos (solo NORAPP Sandbox)
 
This draft adds a **preview-only** route at `POST /api/webhooks/uber/sandbox-orders` in order-saas. It does not update the existing diagnostic URL registered in Uber, link a merchant, call Accept/Deny, migrate a preview database, or write production orders.
 
## Before enabling
 
- Provision a separate preview database and apply the normal Prisma migrations **there only**. Create a tenant with the slug `norapp-sandbox` and an active test store. Do not copy production data or use production environment variables for this preview.
- Set `UBER_SANDBOX_EXPECTED_DB_HOST` to the exact host of the separate preview `DATABASE_URL`. Supply `UBER_SANDBOX_NORAPP_STORE_ID`, `UBER_SANDBOX_UBER_STORE_ID`, `UBER_SANDBOX_CLIENT_ID`, `UBER_SANDBOX_CLIENT_SECRET`, and `UBER_SANDBOX_SIGNING_KEY` as preview variables. The signing key and OAuth client secret are kept separate; confirm the actual signing key for the test webhook with Uber.
- Configure `MARKETPLACE_ORDER_CREDENTIALS` only for the sandbox store and `UBER_EATS`, with a strong random token and `printKitchen: false`. Then set `UBER_SANDBOX_INGEST_ENABLED=1` for that preview only. Verify the public endpoint is reachable without an interactive login before updating the primary webhook of the **Uber TEST APP**. Do not open access to a preview connected to production or share bypass credentials with Uber.
 
## What the proof covers
 
The test suite sends a signed fixture through the new route and the real Norapp marketplace handler, with the Uber API and database boundary replaced by test doubles. A second delivery of the same order ID does not create another order. Tests also cover wrong store, environment, database, signature, printing, canceled order and provider authorization failure. No customer data or credentials are logged. Valid sandbox notices record event and order IDs plus the processing stage.
 
## Live sandbox checklist
 
1. Confirm the new URL and webhook signing configuration in Uber TEST APP.
2. Ask Uber for delivery evidence for the original test event; use a fresh sandbox order or a provider replay only once the preview is reachable. The initial adapter intentionally supports simple EUR Uber-delivery or pickup orders only, without modifiers, special-request objects or cash due. This is not a reconciliation or production settlement adapter.
3. Match the same order ID across Uber, the webhook log (`norapp_order_created` or `norapp_order_already_exists`) and the test store's Pedidos and Cocina screens; verify one row and no physical print. The preview adapter does not accept or dispatch an order at Uber. Do not treat webhook HTTP 200 as order acceptance.
