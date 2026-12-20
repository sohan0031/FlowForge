# Direct graph execution (Module 10)

The authenticated POST /api/workflows/:id/execute accepts no body or an empty JSON object. Owner and non-deleted checks occur under a PostgreSQL workflow row lock, serializing acceptance with PUT and DELETE. The service validates the latest saved definition, rejects malformed or incomplete graphs with 422 INVALID_WORKFLOW, and rejects unavailable handlers with 422 UNSUPPORTED_NODE_TYPE. Transform and condition execution is scheduled for Module 11. A valid linear graph can execute in edge order regardless of node array order.

The transaction creates the PENDING execution and pending node records from the validated snapshot. The coordinator releases the transaction before running handlers. It marks the run and each visited node RUNNING, persists bounded inputs/outputs and timing, and marks the node COMPLETED or FAILED. The output node produces { message, data }. On failure the remaining pending nodes become SKIPPED and the run becomes FAILED. HTTP 201 returns terminal execution details for either outcome. Existing authenticated history and detail routes expose the result. Workflow edits and soft deletion after acceptance do not alter the snapshot.

## Limits and HTTP policy

- One direct API process per database enforced by a dedicated PostgreSQL session advisory lock. One active run per owner and four per process. Excess requests receive 429 EXECUTION_LIMIT. Existing graph limit of 100 nodes bounds step count and retained records.
- A 30-second engine deadline, HTTP configuration timeout from 100 to 10,000 ms including DNS and response, 64 KiB HTTP body cap and 72 KiB serialized node value cap. The frontend waits up to 45 seconds. Database I/O can extend end-to-end latency.
- HTTPS GET to the existing exact DummyJSON product allowlist. Runtime resolves IPv4 answers, rejects private, loopback, reserved, multicast and other non-public ranges, pins a validated address, checks the connected IP and preserves hostname-based TLS verification. Redirects and compressed/non-JSON/oversized responses are rejected.
- Only explicit public product fields (id, title, description, category, price, discountPercentage, rating, stock, brand, sku, weight, availabilityStatus) with safe scalar JSON values are retained. Arbitrary response fields and raw network errors are excluded from history. This is deliberate data minimization for the credential-free demo.
- A disconnected client can still have an accepted run. Check history before repeating a request with an uncertain outcome. Idempotency keys and automatic retry are later reliability work.
- On startup, the exclusive database lock prevents a second API process from reconciling live runs. Interrupted PENDING/RUNNING executions become FAILED, active nodes become FAILED and pending nodes become SKIPPED. Recovery preserves terminal node results and does not replay work.

## Verification

Run backend unit tests with npm test. For database integration, independently verify an isolated cluster and set FLOWFORGE_TEST_DATA_DIRECTORY to its actual data directory. The direct integration suite runs after existing database tests because reconciliation touches unfinished rows in that isolated database. Tests use controlled transport fixtures and do not contact DummyJSON.

Owner manual verification: save a trigger → output graph, run it and inspect completed history and node data. Save a trigger → HTTP → output graph using the approved product URL and verify the outcome, then check an incomplete draft and an unsupported condition/transform graph. A valid external operation depends on network and endpoint availability. A failure is recorded explicitly.
