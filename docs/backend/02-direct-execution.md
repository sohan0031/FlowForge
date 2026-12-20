# Direct graph execution (Modules 10–11)

The authenticated POST /api/workflows/:id/execute accepts no body or an empty JSON object. Owner and non-deleted checks occur under a PostgreSQL workflow row lock, serializing acceptance with PUT and DELETE. The service validates the latest saved definition, rejects malformed or incomplete graphs with 422 INVALID_WORKFLOW, and supports all five MVP node types. The engine follows the selected edges regardless of node or edge array order.

The transaction creates the PENDING execution and pending node records from the validated snapshot. The coordinator releases the transaction before running handlers. It marks the run and each visited node RUNNING, persists bounded inputs/outputs and timing, and marks the node COMPLETED or FAILED. The output node produces { message, data }. Each condition preserves input data and chooses exactly one labeled edge. Every node in the unselected subtree is SKIPPED with reason Branch not selected, a completion timestamp, null input/output and no execution timing. On failure the remaining pending nodes become SKIPPED with reason Upstream node failed and the run becomes FAILED. Previously skipped branches keep their reason. HTTP 201 returns terminal execution details for either outcome. Existing authenticated history and detail routes expose the result. Workflow edits and soft deletion after acceptance do not alter the snapshot.

## Transform and condition semantics

- Transform uses the existing select operation and configured unique top-level field names. Input must be a JSON object. Each field must be an own data property. Missing fields fail with MISSING_FIELD. Arrays, scalars and null as the whole input fail with INVALID_NODE_INPUT. Selected values, including null, zero, false, empty strings, nested objects and arrays, are copied into a new object without changing the input. The production HTTP handler retains only approved public scalar fields.
- Condition reads one own top-level field. Missing fields and non-object input fail with the same errors. Equality (eq) and inequality (neq) compare compatible JSON scalars of the same type by strict equality. Null compares only with null. Empty strings and false are valid values. Case-sensitive string comparison and numeric equality use JavaScript strict equality. Ordered comparisons (gt, gte, lt, lte) require finite numbers on both sides. Mismatched types, objects, arrays and incompatible null operands fail with INVALID_COMPARISON. There is no implicit conversion.
- Reserved field names, nested paths, expressions and arbitrary code are prohibited. Invalid or incomplete configurations fail server validation before run acceptance. Runtime field and type errors are recorded on the node with sanitized messages.
- The original condition data appears unchanged in node output, while branch choice is visible through the completed and skipped node records. Nested conditions repeat the same rules. An unselected subtree never invokes handlers.

## Limits and HTTP policy

- One direct API process per database enforced by a dedicated PostgreSQL session advisory lock. One active run per owner and four per process. Excess requests receive 429 EXECUTION_LIMIT. Existing graph limit of 100 nodes bounds step count and retained records.
- A 30-second engine deadline, HTTP configuration timeout from 100 to 10,000 ms including DNS and response, 64 KiB HTTP body cap and 72 KiB serialized node value cap. The frontend waits up to 45 seconds. Database I/O can extend end-to-end latency.
- HTTPS GET to the existing exact DummyJSON product allowlist. Runtime resolves IPv4 answers, rejects private, loopback, reserved, multicast and other non-public ranges, pins a validated address, checks the connected IP and preserves hostname-based TLS verification. Redirects and compressed/non-JSON/oversized responses are rejected.
- Only explicit public product fields (id, title, description, category, price, discountPercentage, rating, stock, brand, sku, weight, availabilityStatus) with safe scalar JSON values are retained. Arbitrary response fields and raw network errors are excluded from history. This is deliberate data minimization for the credential-free demo.
- A disconnected client can still have an accepted run. Check history before repeating a request with an uncertain outcome. See [idempotency keys and bounded GET retries](04-durable-execution.md).
- On startup, the exclusive database lock prevents a second API process from reconciling live runs. Interrupted direct PENDING/RUNNING executions become FAILED, active nodes become FAILED and pending nodes become SKIPPED. Recovery preserves terminal node results and does not replay work. [Queued runs](03-background-execution.md) are reconciled by workers only.

## Verification

Run backend unit tests with npm test. For database integration, independently verify an isolated cluster and set FLOWFORGE_TEST_DATA_DIRECTORY to its actual data directory. The direct integration suite runs after existing database tests because reconciliation touches unfinished rows in that isolated database. Tests use controlled transport fixtures and do not contact DummyJSON.

### Owner manual verification (Modules 10–11)

1. Save a trigger → output workflow, run it and inspect the completed run and node records.
2. Save trigger → HTTP → transform → condition → true/false outputs. Use the allowed HTTPS DummyJSON product URL, select id and stock, and compare stock numerically against 10. Run, inspect the actual HTTP and transform data, and verify the condition output and one skipped branch. Change the threshold to exercise the other path and run again.
3. Select a missing field or compare a numeric field against a string. Verify FAILED, the node error and skipped dependents. Save an incomplete draft and check that run controls are disabled.

Live permitted HTTP depends on network and endpoint availability. Failure must be recorded explicitly. Use only a safe local setup.
