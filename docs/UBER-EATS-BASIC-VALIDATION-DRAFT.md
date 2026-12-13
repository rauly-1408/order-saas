Subject: Re: Uber Case #62229000 / #0A3D4E — NORAPP Sandbox validation status

Hi Uber Eats Technical Support,

On December 12, 2026, NORAPP Sandbox received Uber Test order 407D9 (51740f16-7e9c-4496-8830-52eba90407d9). We verified the primary HMAC signature and retrieved the order using the sandbox Eats API. The webhook returned HTTP 200 at 22:31:51.588 UTC. Replaying event 4e09d884-3f6e-55fa-a192-a24292d6e178 returned HTTP 200 at 22:31:52.356 UTC and left one order in the NORAPP order board and kitchen display. Those responses acknowledge receipt. Accept and other order-state transitions are still pending.

We have prepared sandbox test tooling for the store and POS integration endpoints, menu and stock endpoints, store status, and both order API families. Provisioning, deprovisioning, menu refresh and status events have passed signed local tests. We still need authentic sandbox events and API responses for those cases.

Could you confirm the OAuth grants enabled for the NORAPP TEST APP for each endpoint family, especially the /v1/delivery routes and POS provisioning, and share the version 0.1 relink request schema and lifecycle webhook payloads? We will verify that the sandbox store can be relinked before running DELETE and will send results for each operation once tested.

Please keep this case open while we complete the sandbox checks. This request is for validation only. Please leave the live EstáFetén Arabial store and its tablet unchanged.

We also compared order 407D9 in both interfaces on December 13. Uber Eats Orders showed “Not accepted,” while NORAPP Sandbox showed “Delivered” locally. This confirms that webhook receipt passed and that acceptance and lifecycle synchronization still need separate sandbox validation on a new order. The status comparison was made in the interfaces, without a new API response.

Thank you,
Rauly Valenzuela
