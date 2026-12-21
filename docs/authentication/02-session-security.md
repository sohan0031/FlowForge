# Session security and recovery

## Operation

Apply migrations before starting the API. Use a single HTTPS origin behind a trusted loopback reverse proxy or the designated container proxy in production. The proxy must preserve the validated Host, overwrite X-Forwarded-For and X-Forwarded-Proto, reject untrusted forwarded values and enforce HTTPS. The API trusts loopback and the optional exact TRUST_PROXY_IP. No cross-origin credential access is enabled. The development frontend uses the same-origin Vite proxy. Set APP_ORIGIN to the exact HTTPS origin in production. Use independent random 32-byte hex JWT_SECRET and WEBHOOK_MASTER_KEY values, a password-protected PostgreSQL URL (sslmode=verify-full off loopback) and a private Redis URL (authenticated rediss off loopback). Protect the backend environment and rotate secrets out of band.

Login issues the existing 30-minute bearer token in memory and a seven-day absolute refresh grant. Production uses a host-only Secure HttpOnly SameSite=Strict cookie. Development uses HTTP on loopback and scopes the cookie to /api/auth. POST /api/auth/refresh returns the login DTO and rotates the opaque cookie. Reuse revokes the entire session family. Simultaneous refreshes fail closed. The frontend shares a refresh promise, uses browser locks where available and checks the signed-in account. Refresh is attempted on mount and before expiration. Bearer checks verify the active family on every protected request. Production rejects legacy bearer tokens without a family. Development retains signed fixture support.

POST /api/auth/logout revokes the family and clears the cookie. Cookie operations require X-FlowForge-Client set to web, including production login. Production requires matching Origin. A failed logout clears local state and warns the user. Reconnect and verify server logout before leaving a shared device.

## Reset delivery

POST /api/auth/forgot-password takes email. Valid requests return the same 202 before account lookup. The configured JSON delivery adapter sends email, token and expiresIn to RESET_PROVIDER_URL with RESET_PROVIDER_KEY as bearer authorization. Use a trusted HTTPS provider in production and an isolated http://127.0.0.1 mock receiver in development. Never log bodies or credentials. Tests inject an in-memory receiver. No email is sent by the test suite. Provider calls time out in five seconds without redirects. Delivery is best effort. Request a new code if delivery fails.

POST /api/auth/reset-password takes token and password. Only a digest is stored. A new code replaces the previous one, expires in 15 minutes and can be consumed once. Success invalidates all sessions. Password policy and hashing match registration.

## Resource and data limits

- Shared PostgreSQL counters in production enforce 600 requests per minute per IP, 30 webhook requests per minute per IP, 300 auth submissions per 15 minutes globally, and per-IP 15-minute limits of 5 registrations, 15 logins, 10 per recovery operation and 60 refreshes. Local limiters add defense in depth. Expired windows, grants and reset records are pruned hourly.
- Authentication JSON is limited to 8 KiB, webhook bytes to 16 KiB and general JSON to 1 MiB. Compressed requests are rejected. Up to 100 active workflows per owner. Existing graph, run, outbound and queue limits remain.
- Workflow deletion hides the definition and blocks future triggers. Retain immutable execution history, attempts and deduplication records for the lifetime of the account. No automated history purge or account erasure is provided. Define a legal retention period, backup expiry and operator deletion process before public use. Do not enter secrets in workflow text. Approved public fields only are captured from HTTP responses, with credential-pattern filtering as defense in depth.
- npm overrides patch effect and semver. Recheck both lockfiles with npm audit on updates.

## Manual browser acceptance

Use two isolated browser profiles, local Vite and API, a disposable database, Redis, a worker and a loopback test mailbox. Use synthetic data only.

1. Register A and B. Sign in as A, reload the dashboard, verify restoration and confirm no tokens in web storage. Inspect HttpOnly cookies and no-store headers.
2. Use Tab, Enter and arrow keys to create, edit, validate, save and run a workflow with the keyboard alternative. Check visible focus, zoom, field labels, live errors and history. As B, open A's workflow and execution links and check private 404 responses.
3. Sign out A, reload and confirm sign-in is required. Request a code from Forgot password, complete the flow using the isolated mailbox, verify previous sessions fail, the code cannot be reused, and only the new password works.
4. Repeat on current Chromium, Firefox and Safari. Production proxy, HTTPS cookie flags, provider integration and browser behavior require separate environment verification.
