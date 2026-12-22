# Container deployment and operation

Module 17A supports a single Linux VM with Docker Engine and Compose v2 or later, Git, OpenSSL, and sufficient local disk. Docker Desktop with Linux containers and a shell such as WSL 2 works for testing. Node.js 22.22.2 or newer within Node 22 is needed on the host only for the smoke script. The images use Node 22.24.0. Start with 2 vCPU, 4 GiB RAM and 25 GiB SSD for small usage; prefer 4 vCPU, 8 GiB and 40 GiB for builds, backups and concurrent work. These are estimated requirements. Track disk, database connections, queue depth and worker saturation.

## Local production-mode stack

From a fresh checkout, using a POSIX shell:

```sh
sh deploy/init-local.sh
docker compose --env-file .env.production config --quiet
docker compose --env-file .env.production build
docker compose --env-file .env.production up -d --wait --wait-timeout 180
docker compose --env-file .env.production ps -a
```

The initializer creates a private ignored environment and server certificates with a local CA. It refuses to overwrite an existing environment. In Windows use WSL for the initializer and Docker Desktop's Linux engine for Compose. Keep shell scripts LF. Use an isolated project name and free local ports. The default binding is 127.0.0.1 on ports 80 and 443, using Caddy's local CA for https://localhost. Trust the local Caddy root only in the client under test. Export it with `docker compose --env-file .env.production cp proxy:/data/caddy/pki/authorities/local/root.crt /path/to/local-root.crt` and use `curl --cacert /path/to/local-root.crt https://localhost/api/health`. Never disable TLS certificate validation.

Production requires a real HTTPS domain in APP_ORIGIN, DNS, firewall policy, a trusted certificate and provider configuration. Caddy automatically manages public certificates for eligible domains. Change PUBLIC_BIND only in an authorized environment. No separate PostgreSQL, Redis or API host ports exist. The proxy exposes only public application routes. Access private probes from the API container through loopback as described below.

### Configuration

Use the root .env.example as the field reference. Keep separate files per environment with restricted permissions, independent random 32-byte hex values for POSTGRES_ADMIN_PASSWORD, POSTGRES_PASSWORD, REDIS_PASSWORD, JWT_SECRET, WEBHOOK_MASTER_KEY, OPS_TOKEN and RESET_PROVIDER_KEY. The DB role is a non-superuser database owner for migrations and application access. The administrator password belongs only to the database service. Set APP_ORIGIN, RESET_PROVIDER_URL and RESET_PROVIDER_KEY for a trusted external HTTPS delivery adapter before accepting users. The local placeholder deliberately cannot deliver emails. Never pass secrets as build arguments or commit the environment or keys. Keep TLS_DIR and certificate files private. The default proxy address PROXY_IP must belong to the dedicated PROXY_SUBNET, outside PROXY_DYNAMIC_RANGE, and must be unique. Avoid overlap with existing Docker networks.

Internal PostgreSQL and Redis enforce TLS and authentication. The app uses the generated CA and verified PostgreSQL hostname, with a Prisma-specific strict migration connection string. Rotate internal server certificates before their 90-day expiration and CA before its one-year expiration. Preserve the CA private key offline. Issue new server-specific SAN certificates, update the mounted files and restart data services during maintenance. See [Prisma TLS options](https://www.prisma.io/docs/orm/overview/databases/postgresql) and [session security](../authentication/02-session-security.md).

The API and workers run as non-root. The database and Redis official entrypoints drop privileges after initialization. Caddy runs as an unprivileged user with persistent data and config. DB/Redis are attached to a private internal network. Separate egress and proxy networks allow approved outbound HTTP and certificate renewal. Caddy overwrites forwarding headers and the API trusts the exact designated proxy and local probes. Use a single trusted direct proxy hop. Redis has AOF every-second persistence and no eviction. PostgreSQL is the durable admission source. Volumes survive normal Compose down/up. Do not use down --volumes on a persistent stack.

Image security scans motivated rebuilding the upstream PostgreSQL gosu 1.20 helper and Caddy 2.11.9 with Go 1.27.5. The proxy build selects patched x/net and compress versions and reports its custom build version. The Go toolchain is confined to build stages. Keep these pins and scans in the same review when updating upstream images. [gosu release](https://github.com/tianon/gosu/releases/tag/1.20) and [Caddy custom version API](https://pkg.go.dev/github.com/caddyserver/caddy/v2@v2.11.9#CustomVersion).

### Operations

- Migration service runs before API and worker startup. Inspect `docker compose --env-file .env.production logs migrate` if it fails. Never use migrate reset or dev migrations with production data.
- Worker process also runs the scheduler, lease recovery and outbox publication. Keep at least one healthy worker even in direct API mode when automatic triggers are enabled. Set WORKER_CONCURRENCY from 1 to 4 per worker. Resource limits are configured in Compose. Do not let worker count exceed DB connection capacity.
- Check `docker compose --env-file .env.production exec api node dist/scripts/containerHealth.js ready`. The liveness route is public. For detailed metrics, enter the API container and use its OPS_TOKEN with a loopback request, Host matching APP_ORIGIN and X-Forwarded-Proto https. Do not log the token. See [monitoring guide](06-operations.md).
- Stop traffic at the proxy first, then `docker compose --env-file .env.production stop proxy api worker` and stop Redis and PostgreSQL. The worker has 60 seconds to drain, API 20 seconds and database 60 seconds. Bring the project back with up -d --wait. Do not delete its volumes. Review logs and check pending executions after restarts.

## Backup, restore and updates

Pause ingress and stop writers. Use the documented [backup and recovery policy](04-durable-execution.md). From the original project with verified identity, execute:

```sh
umask 077
docker compose --env-file .env.production exec -T database pg_dump -U postgres -Fc --no-acl flowforge > flowforge.dump
```

Keep encrypted, access-controlled copies outside the VM, along with environment and CA materials. Verify the restore on a separate fresh project or disposable database. Create an empty database owned by flowforge there and use pg_restore with --no-owner --no-acl --exit-on-error --role=flowforge. Check migration, workflow, execution, node, checkpoint, attempt and outbox counts and selected records. Restored workers must never connect to the original queue. Reconcile uncertain side effects before starting restored dispatch. Redis persistence is supplementary to PostgreSQL outbox recovery.

For updates, clone or stage the reviewed revision in a separate release directory, retain the prior revision and environment, verify CI, pause traffic and take a verified backup. Use `sh deploy/release.sh --apply PROJECT /absolute/path/to/.env.production` from the release directory. Use an absolute TLS_DIR in shared production configuration. The script builds, stops writers, applies migrations, brings up the services and probes readiness. Check real user journeys and monitor metrics before reopening traffic. On failure, keep ingress stopped, diagnose migration state and restore the previous application images only when schema-compatible. Otherwise restore the pre-upgrade backup in a fresh isolated destination with a new queue and investigate lost or uncertain external effects before cutover. Never automatically roll back SQL migrations.

CI runs locked installs, type checks, lint, tests, migrations, dependency audit, full container smoke and image scans on native AMD64 and ARM64 standard GitHub-hosted runners. The jobs run only while the repository is public to preserve the free-runner assumption. Each container job checks the runner and every stack image architecture. Documentation-only pushes skip the unchanged code checks. No remote publishing or deployment workflow is enabled. A later authorized VM workflow can use protected GitHub environment variables DEPLOY_HOST, DEPLOY_USER, DEPLOY_PROJECT and DEPLOY_RELEASE_DIR and secrets DEPLOY_SSH_KEY and DEPLOY_KNOWN_HOSTS. Store the application secrets on the VM outside release source. Validate the SSH host key and require environment approval.

### Oracle Cloud target assessment

The proposed Ampere A1 Flex allocation of 2 OCPUs and 12 GB RAM fits Oracle's documented Always Free compute allowance of 1,500 OCPU-hours and 9,000 GB-hours monthly for eligible tenancies. Capacity in the home region and idle-instance reclamation remain operational risks. The 47 GB minimum boot volume exceeds the estimated minimum storage requirement for this small application. Verify the actual eligible Ubuntu ARM64 image, available quota and storage at the time of an authorized deployment. [Oracle Always Free resource terms](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm)

The default steady-state container memory ceilings total 2,432 MiB. The 768 MiB one-shot migration is additional during upgrades. The proposed 12 GB RAM is sufficient for these ceilings plus operating system, Docker and build overhead. CPU ceilings total 4 OCPUs across potentially active services, so two physical OCPUs can experience contention under concurrent load. Build sequentially if needed (set COMPOSE_PARALLEL_LIMIT=1), begin with the default two worker slots, and measure execution and request latency before opening public traffic. This is a sizing assessment. Sustained performance on A1 has yet to be measured.

[Module 17A verification](https://github.com/sohan0031/FlowForge/actions/runs/50771236924) passed all four native AMD64 and ARM64 jobs at 3869d95, including migrations, TLS startup, API and worker probes, execution smoke, restore and scans. This evidence predates UI-1. Target VM performance and staging rollback remain unverified.

Public repository visibility was checked using the GitHub API. Standard native Linux runners are free for public repositories, including ubuntu-24.04 and ubuntu-24.04-arm. [GitHub standard runner specifications](https://docs.github.com/en/actions/reference/runners/github-hosted-runners)

## Troubleshooting

Check `docker compose --env-file .env.production ps -a` and service logs. Verify origin, exact proxy address and Caddy certificate trust for 403/HTTPS failures. For a failed migration or data health check verify certificate expiry, DNS SAN, permissions, password and volume identity. For queue readiness examine worker status and Redis TLS connectivity, disk capacity, worker leases and outbox age. A container marked unhealthy is a signal for investigation; Compose restart policies respond to process exits. Never flush Redis or delete a database volume to clear failures.

## Dependency security follow-up

Prisma 7.10.1 pins mysql2 3.24.4. The [mysql2 advisory](https://github.com/advisories/GHSA-f763-mv98-7rv9) concerns MySQL escaping with NO_BACKSLASH_ESCAPES. FlowForge uses PostgreSQL, but the package is installed in the runtime and migration images. The override applies only to Prisma 7.10.1 and pins 3.25.0. Recheck the upstream pin on every Prisma update and remove the override once a supported release includes a patched dependency. Verify with npm ci, npm ls mysql2 and the existing image scans.

BullMQ 5.81.6 pins cron-parser 4.9.0 and calls parseExpression in its repeat and job scheduler implementations. The [cron-parser advisory](https://github.com/advisories/GHSA-r9w7-75q6-r884) requires 5.10.1 or newer. No patched 4.x or compatible BullMQ 5 release was available at review. The two moderate npm entries cover this dependency and its parent. FlowForge validates a restricted 40-character schedule, calculates occurrences itself and publishes individual execution jobs. Keep untrusted cron strings out of BullMQ repeat options. Review a supported BullMQ upgrade with a patched parser separately, including Redis compatibility, outstanding jobs, scheduling, retries and worker rollout.

Checkout v7.0.1 and setup-node v7.2.0 are pinned to official release commits. These actions execute on Node 24 internally. Application builds and CI tests still target Node 22.24.0. Keep both native matrices and security thresholds when updating the pins.

## Disposable container smoke

Use a unique project matching ff17-smoke-*, a fresh environment and empty volumes. The harness creates synthetic accounts, runs, webhook and schedule settings, then restarts services, verifies direct mode and restores populated history into a new database. Export the Caddy root as described above, set NODE_EXTRA_CA_CERTS to its path, set COMPOSE_PROJECT_NAME to the isolated project, then run `node deploy/smoke.mjs --isolated`. The harness stops writers before restore; it leaves the synthetic stack stopped for inspection. Only remove that particular disposable project's volumes after confirming its identity.
