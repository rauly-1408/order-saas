# Uber Eats Basic Production validation · sandbox only

Case **62229000 / 0A3D4E**. Reviewed 2026-12-13 UTC. This branch is a sandbox validation implementation. No production activation is requested.

## Baseline and authority

- [Uber support thread](https://mail.google.com/mail/u/0/#all/1a26c7e6c03f67a5): support provided the exact routes below, confirmed that test domains determine the environment, and requested integration contract version **0.1** for relinking. The relationship between the test app and test store was established by support. That does not prove that the app can provision or deprovision it via the API.
- [Uber webhook guide](https://developer.uber.com/docs/eats/guides/webhooks), [order integration guide](https://developer.uber.com/docs/eats/guides/order-integration) and [API references](https://developer.uber.com/docs/eats/references/api): the documentation URLs returned HTTP 404 from this execution environment. Route names and methods below follow the exact instructions from support. Endpoint-specific scopes and request schemas beyond the already verified order read still need confirmation from Uber. The validation runner requires explicitly supplied OAuth scopes and request fixtures for those operations.
- Verified delivery source: Vercel preview deployment `dpl_7c71yskz1z1ZqiqQfiyNVejs5Tmb`, commit `150a06102f4c267b7a660e8b7a67961d0bfd65cd`, branch `uber-sandbox-norapp-orders`. Public relay source is `scripts/uber-sandbox-relay/webhook.mjs`. Its target and the verified deployment were left intact.
- Order **407D9** (`51740f16-7e9c-4496-8830-52eba90407d9`), event `4e09d884-3f6e-55fa-a192-a24292d6e178`. Vercel's receiver logs show primary signature verified at **2026-12-12 22:31:50.932 UTC**, order created and HTTP **200** at **22:31:51.588 UTC**, and already exists with HTTP **200** at **22:31:52.356 UTC**. The case thread records one item in both Pedidos and Cocina. The observed POST result is a webhook acknowledgement. The corresponding Eats GET succeeded in the receiver; the log does not record its upstream response status.

## Matrix

| Requirement | State | Sandbox evidence | Pending |
| --- | --- | --- | --- |
| GET /v1/eats/stores | Runner implemented | No live request | Confirm scope; verify sandbox store is listed |
| GET /v1/delivery/stores | Runner implemented | No live request | Confirm Delivery access/scope; verify sandbox store |
| GET /v1/delivery/store/{id} | Runner implemented | No live request | Confirm Delivery access and identity field |
| GET /v1/eats/stores/{id}/pos_data | Runner implemented | Support confirmed existing linkage; no API response | Confirm provisioning scope and read original settings |
| POST /v1/eats/stores/{id}/pos_data | Runner implemented | No live request | Confirm 0.1 request schema and entitlement before relinking |
| PATCH /v1/eats/stores/{id}/pos_data | Runner implemented | No live request | Confirm scope, request schema and reversible change |
| DELETE /v1/eats/stores/{id}/pos_data | Runner implemented; gated | No live request | Verify 0.1 relink capability before unlinking, record event, restore linkage |
| store.provisioned | Signed recording and dedup tested with fixtures | No authentic event | Verify actual envelope and event subscription on sandbox relink |
| store.deprovisioned | Signed recording and dedup tested with fixtures | No authentic event | Verify actual envelope and event subscription on sandbox unlink |
| PUT /v2/eats/stores/{id}/menus | Runner implemented | Uber previously confirmed an active test menu; no upload result | Confirm scope and validated sandbox catalog fixture |
| POST /v2/eats/stores/{id}/menus/items/{id}, edit | Runner implemented | No live request | Confirm update schema and target item from sandbox catalog |
| POST /v2/eats/stores/{id}/menus/items/{id}, stock | Runner implemented | No live request | Confirm sellability schema, then mark and restore one sandbox item |
| store.menu_refresh_request | Signed recording and dedup tested with fixtures | No authentic event | Verify actual event and use menu-refresh with the approved sandbox catalog |
| GET /v1/delivery/store/{id}/status | Runner implemented | No live request | Confirm Delivery access/scope |
| POST /v1/delivery/store/{id}/update-store-status | Runner implemented | No live request | Confirm status payload and permission, then restore original state |
| store.status.changed | Signed recording and dedup tested with fixtures | No authentic event | Verify actual envelope and trigger in sandbox |
| GET /v2/eats/order/{id} | Verified through receiver | 407D9, 2026-12-12 22:31 UTC, successful import through the sandbox Eats read using `eats.order`; upstream status not logged | None for the verified order shape |
| GET /v1/delivery/order/{id} | Runner implemented | No live request | Confirm Delivery access/scope and response |
| orders.notification | Verified end to end | 407D9, event and UTC timestamps above, HTTP 200 twice, one order in Pedidos and Cocina | Keep deployed receiver during new tests |
| POST /v1/eats/orders/{id}/accept_pos_order | Runner implemented | No live request | Confirm scope and payload; use a fresh CREATED order |
| POST /v1/delivery/order/{id}/accept | Runner implemented | No live request | Confirm scope and payload; use a different CREATED order from accept_pos |
| POST /v1/delivery/order/{id}/deny | Runner implemented | No live request | Use a separate eligible order; confirm reason payload |
| POST /v1/delivery/order/{id}/cancel | Runner implemented | No live request | Use a separate eligible order; confirm reason payload |
| POST /v1/delivery/order/{id}/ready | Runner implemented | No live request | Use an accepted eligible sandbox order |

## Running the validation

The current execution environment has no injected sandbox database URL or Uber OAuth secret. The established Vercel credentials are scoped to the existing branch. Keep them out of Git, logs and email. Configure only the new Preview, or run the CLI with the existing authorized Sandbox secret bindings in a private environment.

- The new store-event table must exist in the isolated database before deploying this receiver. Apply the migration using the existing sandbox-only migration procedure and verify the database host and tenant before applying it. The PR does not change the live relay or run that migration.
- Invoke `node scripts/validate-uber-sandbox.mjs OPERATION 'DOCUMENTED_SCOPE' [ID|-] [JSON_FILE|-]` with the confirmed sandbox environment and `UBER_SANDBOX_VALIDATION_BRANCH=uber-sandbox-basic-validation`. For mutations set `UBER_SANDBOX_CONFIRM_WRITE` to the verified Uber sandbox store ID. Request bodies come from an operator-approved sandbox JSON fixture. Delivery action bodies may be supplied when required. Begin with reads. Check HTTP results and record UTC, order/event IDs and status before moving to the next operation.
- The runner requests tokens only at `sandbox-login.uber.com` and calls `test-api.uber.com`. It rejects redirects and logs status metadata only. Before a mutation it checks the sandbox database, local store, disabled physical printing and the exact Uber sandbox resource via GET. If the endpoint requires separate OAuth grants for the identity read and write, the operation fails closed until those grants are available.
- Store webhooks are persisted by signed event ID, with the type, store ID and receipt time. List the audit records with `node scripts/validate-uber-sandbox.mjs events`. After verifying the authentic envelope and approving a sandbox catalog, run `menu-refresh DOCUMENTED_SCOPE EVENT_ID SANDBOX_MENU_JSON` with the write guard enabled. It uploads the approved snapshot, associates the HTTP result with the event, and skips completed events on repeat. A failed PUT leaves the event pending. The same snapshot can safely be retried if the remote PUT succeeds but saving the result fails. This flow does not auto-publish on delivery.
- Keep the existing Uber link until the 0.1 relink payload, permission and store identity lookup after unlink are known. Supply the verified fixture before attempting DELETE. After any stock or availability test, restore the original state. Use Uber Test only, different orders for incompatible transitions, and record authentic responses. An HMAC fixture or a manual status change in NORAPP is not Uber evidence.

## NORAPP product entry point

In Settings → Integrations, authorized Sandbox administrators see the Uber Eats card, configured or pending, alongside the linked NORAPP test location and latest imported Uber order. The card links to the existing order board and the detail section links to Kitchen. “Configured” means the receiver has its isolated runtime configuration. The last order is the receipt evidence. Other providers keep their existing request flow.

For a real restaurant rollout after Uber approval, the connection must be linked per NORAPP location. The verified external Uber store ID must resolve to one tenant and one internal location before any order or catalog write. Keep credentials server-side, record connection and webhook health, reuse the existing store/provider/external-order uniqueness constraint, and only send order lifecycle transitions after approval and verified sandbox contract coverage. The sandbox UI and its pinned configuration do not enable a live connection.

### Estado del pedido observado el 13 de diciembre

La captura del historial de Uber Eats Orders del 13 de diciembre de 2026 a las 11:55 (hora local mostrada) identifica **407D9** como **No aceptado**. Una captura anterior del mismo día, a las 11:48, muestra **Entregado** para el pedido local #1 en NORAPP Sandbox. Es evidencia visual de un desfase de estados, sin respuesta HTTP de una consulta nueva. La recepción y el reenvío HTTP 200 ya verificados se mantienen. La aceptación en Uber sigue pendiente y debe comprobarse con un pedido nuevo.
