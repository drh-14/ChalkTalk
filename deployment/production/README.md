# Production deployment runbook

Use this guide to configure and deploy ChalkTalk on the prepared production VM.
It is a **runnable starting point, not a production-readiness guarantee**. For
service architecture and development setup, use the [local guide](../local/README.md)
and [application design](../../documentation/design.md). Production uses Supabase
PostgreSQL/private Storage and Resend; local connection settings are not interchangeable.

## Workflows and release controls

| Workflow                                                                 | Trigger and guards                                                                                                                     | Responsibility                                                                                                                                                                                                  |
| ------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [CI](../../.github/workflows/ci.yml)                                     | Pull requests, pushes to `main`, or manual `workflow_dispatch`.                                                                        | Tests and validation. Only a successful **push** run on `main` can trigger deployment; manually dispatching CI is not a deploy command.                                                                         |
| [Bootstrap production VM](../../.github/workflows/vm-bootstrap.yml)      | Manual `workflow_dispatch`, `main` only, GitHub `production` environment.                                                              | Prepares an already-provisioned VM and renders private env files; does **not** clone the app, migrate, build images, or start Compose. See the [bootstrap runbook](ansible/README.md).                          |
| [Deploy production](../../.github/workflows/deploy-production.yml)       | Completed CI from a successful same-repository `push` to `main`; SHA must still be current `main`. No manual dispatch.                 | Builds and stages that exact release, checks providers and external HTTPS, then records success.                                                                                                                |
| [Check VM maintenance](../../.github/workflows/vm-maintenance-check.yml) | Daily at `06:17 UTC` or manual dispatch; `main` only and repository variable `PRODUCTION_VM_MAINTENANCE_CHECK_ENABLED` exactly `true`. | Read-only SSH maintenance assessment. Disabled when the variable is absent or otherwise set. Enable only after separately authorized rollout and notification checks; see [maintenance](maintenance/README.md). |
| [Verify VM bootstrap](../../.github/workflows/vm-bootstrap-verify.yml)   | Pull requests matching its configured bootstrap/maintenance/deploy paths.                                                              | Secret-free offline and disposable-system validation, not production bootstrap.                                                                                                                                 |

Bootstrap, deployment, and enabled maintenance checks share GitHub concurrency group
`chalktalk-production-vm` without cancelling an active run. The host lock is
`/srv/chalktalk/shared/deploy.lock`. Deployment waits at most 600 seconds for it;
this bounds lock waiting, not deployment duration. A persistent `deployment.hold`
blocks new `stage` work but permits already-staged `finish` bookkeeping. Bootstrap
and APT coordination have additional holds; follow the [maintenance runbook](maintenance/README.md)
rather than deleting a lock or clearing a hold to force progress. These controls
are **not** a VM/Supabase replacement activation fence or shared replacement guard.

## Topology and images

The [production Compose model](compose.yml) defines four app images and a one-shot
migration using the API image. Caddy is the only public gateway: `/api/*` goes to
Express and `/collaboration` to Hocuspocus on the same HTTPS origin. Preserve this
boundary and the private monitoring bindings described below; use the linked
architecture/local guides for service internals.

## Prepare managed services

Complete these account settings **before bootstrap/deployment**:

1. Create a **fresh** Supabase project. Deployment does not copy existing PostgreSQL
   rows or SeaweedFS objects; ChalkTalk migrations create the application tables.
2. **Disable the Supabase Data API before any ChalkTalk migration.** ChalkTalk
   creates tables in `public` and does not use Data API authorization; leaving it
   enabled could expose course data outside ChalkTalk. Confirm the dashboard
   setting manually: Compose cannot verify it. See [Supabase API security](https://supabase.com/docs/guides/api/securing-your-api).
3. Create a **private** Storage bucket, enable its S3 protocol, and generate a
   server-side S3 key pair. Those keys bypass Storage RLS: keep them server-side
   and let ChalkTalk enforce course/file authorization. Never make the bucket public.
4. Obtain `DATABASE_URL` from **Supabase → Connect**. Use the IPv4 session pooler
   `aws-<index>-<region>.pooler.supabase.com:5432`, username `<role>.<project-ref>`,
   or the direct `db.<20-character-project-ref>.supabase.co:5432` endpoint if the VM
   has IPv6. Do **not** use transaction pooling on 6543: migrations require a
   session-level advisory lock. Include exactly one `sslmode=verify-full` query
   parameter and no other query parameters; URL-encode reserved password characters.
   Node images bundle the Supabase Root 2021 CA and retain hostname verification.
   Verify VM connectivity before starting.
5. **Do not pre-enable `pg_trgm` in the dashboard.** ChalkTalk's migration installs
   it in `public`, where fuzzy search calls `public.strict_word_similarity`.
   Supabase may warn about this accepted project-specific choice. If already
   installed elsewhere, stop and resolve the mismatch. After migration, verify
   `SELECT extnamespace::regnamespace FROM pg_extension WHERE extname='pg_trgm';`
   returns `public`, then smoke-test fuzzy search.
6. Configure the verified sending domain used by ChalkTalk's fixed sender in
   [`constants.ts`](../../apps/api/src/config/constants.ts) and a sending-only
   Resend HTTPS key. Production does not use SMTP or Mailpit.

## Required environment

### GitHub settings and private files

Create the GitHub Actions environment **`production`**. The documented setup uses
no required reviewers; manual bootstrap and trusted-current-main deployment are
its initiation controls. Store the following in that environment, not repository
scope. Remove same-named repository secrets/variables after moving them so missing
environment values cannot silently fall back. Never paste credentials into chat,
issues, release checkouts, command lines, or logs.

### Required production environment variables

All four are required, with **no production defaults**:

| Variable                    | Requirement                                                                                                                                                                                                          |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DOMAIN`                    | Public DNS name, at least two labels, no scheme, port, trailing dot or slash.                                                                                                                                        |
| `SUPABASE_STORAGE_ENDPOINT` | Same-project HTTPS S3 endpoint: `https://<project-ref>.storage.supabase.co/storage/v1/s3` (preferred) or `https://<project-ref>.supabase.co/storage/v1/s3`. No custom port, embedded credentials, query or fragment. |
| `SUPABASE_STORAGE_BUCKET`   | Existing private bucket name.                                                                                                                                                                                        |
| `SUPABASE_STORAGE_REGION`   | Region from Supabase S3 configuration.                                                                                                                                                                               |

### Required production environment secrets

All are required; example templates contain placeholders, not usable defaults.

| Secret                                                                 | Use and constraints                                                                                                                                                                                               |
| ---------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SSH_PRIVATE_KEY`                                                      | Login key authorized for the VM's `ubuntu` account on port 22; workflow connection only, not an app env value.                                                                                                    |
| `VM_HOST`                                                              | VM DNS name or IPv4 address; workflow connection only.                                                                                                                                                            |
| `VM_KNOWN_HOSTS`                                                       | One independently verified server host-key line, first field matching `VM_HOST` for port 22 (no `[host]:port` brackets). Verify via a trusted observation such as the VM console, not an unverified network scan. |
| `DATABASE_URL`                                                         | Supabase URL satisfying the requirements above. Old `sslmode=require` values fail startup.                                                                                                                        |
| `SUPABASE_STORAGE_ACCESS_KEY_ID`, `SUPABASE_STORAGE_SECRET_ACCESS_KEY` | Server-side S3 key pair for the same Supabase project.                                                                                                                                                            |
| `AUTH_TOKEN_SECRET`                                                    | Independent random secret, at least 32 characters, for HMAC-hashing opaque authentication tokens.                                                                                                                 |
| `RESEND_API_KEY`                                                       | Sending-only Resend key; sender is fixed in application constants.                                                                                                                                                |
| `METRICS_TOKEN`                                                        | Independent random token, at least 32 characters, for protected Prometheus scrapes.                                                                                                                               |
| `GRAFANA_ADMIN_PASSWORD`                                               | Independent random password, at least 32 characters; delivered only to Grafana. See rotation below.                                                                                                               |

Generate independent random secrets locally, for example with `openssl rand -hex 32`;
transfer them directly to the appropriate secret store without logging them.

Bootstrap atomically renders the app values into
`/srv/chalktalk/shared/production.env` and only `GRAFANA_ADMIN_PASSWORD` into
`/srv/chalktalk/shared/grafana.env`. Files are owned by `ubuntu`, mode `0600`, under
an owner-only `0700` shared directory. SSH inputs are not rendered. Compose uses
`production.env` both for interpolation (`--env-file`) and app service configuration
(`COMPOSE_ENV_FILE`); only Grafana loads `grafana.env`. The web container receives
only `DOMAIN`, never database/Storage credentials. See the non-secret templates
[`.env.example`](.env.example) and [`grafana.env.example`](grafana.env.example).

Update GitHub settings and **rerun the manual bootstrap** to refresh rendered
values. Bootstrap does not restart/recreate app containers. Restarting an existing
container does not reload its environment; consumption of changed credentials
requires a reviewed recreation/deployment procedure, not just an env-file edit.
Do not print env files, full container environments, or unredacted `docker compose config`.

### Derived configuration and optional defaults

Do not add derived identity placeholders to GitHub secrets or the shared env file.

| Names                                                                                                                         | Source/default and operational constraint                                                                                                                                                                           |
| ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `NODE_ENV`, `TRUST_PROXY_HOPS`                                                                                                | Compose sets `production` and `1`. Caddy must remain the only public entry point to prevent spoofed proxy headers affecting rate limits.                                                                            |
| `FRONTEND_ORIGINS`, `FRONTEND_BASE_URL`, `COLLABORATION_PUBLIC_URL`                                                           | Compose derives `https://DOMAIN`, `https://DOMAIN`, and `wss://DOMAIN/collaboration`.                                                                                                                               |
| `COLLABORATION_PORT`, `LOG_SPOOL_DIRECTORY`                                                                                   | Compose sets `3100` and `/var/log/chalktalk`. Do not publish the internal app ports.                                                                                                                                |
| `LIFECYCLE_RELEASE_ID`, `LIFECYCLE_API_IMAGE_DIGEST`, `LIFECYCLE_WORKER_IMAGE_DIGEST`, `LIFECYCLE_COLLABORATION_IMAGE_DIGEST` | Deploy derives the exact Git SHA and independently inspected immutable image IDs before Compose use. They are not persisted in `production.env` or available in later shell sessions.                               |
| `LIFECYCLE_IMAGE_DIGEST`, `LIFECYCLE_REQUEST_DIRECTORY`, `LIFECYCLE_EVIDENCE_DIRECTORY`                                       | Compose supplies each writer's inspected ID and private mounted request/evidence paths; see [lifecycle integration](LIFECYCLE.md).                                                                                  |
| `LIFECYCLE_HOST_ROOT`                                                                                                         | Deploy default: `/srv/chalktalk/shared/lifecycle`; an explicit process override must be consistent between root setup and Compose.                                                                                  |
| `COMPOSE_ENV_FILE`, `GRAFANA_ENV_FILE`                                                                                        | Deploy exports the former as `/srv/chalktalk/shared/production.env`. Compose's standalone fallback is `.env`; do not rely on it in a release checkout. Grafana file default is `/srv/chalktalk/shared/grafana.env`. |
| `CHALKTALK_DEPLOY_ROOT`, `CHALKTALK_MAINTENANCE_STATE`, `CHALKTALK_DEPLOY_LOCK_WAIT`                                          | Script defaults: `/srv/chalktalk`, `/var/lib/chalktalk-maintenance`, `600` seconds (maximum 600). These are process controls, not bootstrap-rendered application settings; normal workflows do not override them.   |
| `EMAIL_PROVIDER`, `RESEND_API_BASE_URL`                                                                                       | Omit for normal production: provider is Resend, base URL defaults to `https://api.resend.com`. If supplied, only `resend` and that official origin are allowed.                                                     |
| `PORT`                                                                                                                        | Application default `3000`; leave unchanged because the gateway and API health check use that port. Not rendered by bootstrap.                                                                                      |
| `COLLABORATION_IDLE_END_MINUTES`                                                                                              | Application default `120`; positive integer, maximum `10080`. Not rendered by bootstrap.                                                                                                                            |

Optional application settings above are not automatically plumbed from arbitrary
GitHub variables: bootstrap renders only its explicit required mapping. Keep the
normal deployment defaults unless a configuration change is separately reviewed.
OCR settings are fixed in application constants, not environment variables.
Remove legacy `PROD`, `PRODUCTION`, `LOCAL_DATABASE`, and `LOCAL_FILE_STORE` flags
(they are rejected). Production reads `SUPABASE_STORAGE_*`, not local `S3_*` names;
rename older production entries accordingly. Invalid/missing managed values fail
closed rather than falling back to local services or ambient S3 credentials. The
[environment loader](../../apps/api/src/config/environment.ts) is the validation source.

## Prepare a pinned release

1. Verify backups and record the currently deployed SHA before merging a release.
   Have VM console access. Provision a supported Ubuntu VM with the `ubuntu`
   account, key-based SSH on port 22 and non-interactive sudo; follow the
   [bootstrap prerequisites](ansible/README.md#run-and-inspect), including existing
   UFW-rule checks and the independent OVHcloud network firewall.
2. Point domain A/AAAA records at the VM. Permit inbound TCP 22/80/443 and UDP 443,
   and outbound DNS, HTTPS and PostgreSQL to Supabase. Do not expose API,
   collaboration, database, Grafana or Prometheus ports. Docker-published ports
   can bypass UFW host-input rules. Docker Engine **28+** is required because older
   engines can expose loopback-published ports to the same network.
3. Complete managed-service/GitHub configuration, then manually run **Bootstrap
   production VM** from `main` and require success. This also configures security
   maintenance under its documented holds; it is not just secret-file generation.
   Confirm the Compose-pinned observability images are already available locally:
   automatic release startup uses `--pull never` and does not acquire missing
   monitoring images. Do not work around missing images with an ad hoc startup.
4. A successful CI push run for the current `main` starts **Deploy production**.
   Monitor that workflow through completion; a PR or manually dispatched CI run
   cannot deploy. The guard runs before production secrets and rechecks `main`
   before VM mutation. A stale run fails rather than deploying an older SHA.

### Deployment phases and success criteria

1. **Stage:** under the host lock, `deploy.sh stage SHA` checks out the clean,
   detached release at `/srv/chalktalk/releases/<sha>` and directly builds all
   four production Dockerfiles. It inspects image IDs/non-root writer ownership,
   prepares private lifecycle storage via the exact release's root helper, and
   validates runtime Compose only after those identities exist. See the
   [lifecycle host contract](LIFECYCLE.md); old Compose-build recipes are unsupported.
2. **Start and verify:** Compose forces recreation with no implicit build/pull.
   `migrate` must exit zero before API, worker and collaboration start; web waits
   for API health and collaboration startup. Deploy checks running services,
   exact release provenance, writer image/lifecycle identities and API health.
3. **Provider smoke:** verify the migration ledger, write/read/delete a temporary
   private Storage object, and obtain Resend acceptance for one synthetic email
   to `chalktalk602@gmail.com`. Cleanup is attempted even on Storage read failure;
   cleanup failure fails deployment. Acceptance is not proof of inbox delivery.
   A first interrupted run may reuse the same Resend idempotency key for up to
   24 hours; later retries may duplicate the test email. A SHA already marked
   successful skips provider smoke (including mail) after checking/restoring its
   running release as needed.
4. **External verification and finish:** the runner checks public HTTPS `/` and
   `/api/health`, then `deploy.sh finish SHA` independently verifies the staged
   release before writing `/srv/chalktalk/shared/deployed.sha`. A new stage uses
   `pending.sha` after provider smoke; it is not a success marker. `finish` still
   requires the SHA to be current `main`.

First Caddy certificate issuance needs working public DNS and ports 80/443. There
is no production Vite server, mock seed or source bind mount. Local/CI success
does not prove the live VM, Supabase or Resend path; live verification requires
separately authorized bootstrap/deployment, not PR validation.

## Operate and verify

After deployment, test authenticated signup, posting, private upload/download/delete,
fuzzy search, a live collaboration session and accepted mail through the public
domain. Confirm unauthorized users cannot access restricted files. Run a real VM
and disposable Supabase-project smoke before placing non-test course data here.
The [API references](../../documentation/openapi.yaml) and
[application lifecycle reference](../../documentation/api/application-lifecycle.md)
define behavior; this runbook does not replace them.

### Monitoring access and verification

Grafana is SSH-only at VM `127.0.0.1:3001`; Prometheus remote-write is loopback-only
at `127.0.0.1:9090` for [bounded k6 workflows](../load-test/README.md). Loki has no
published host port; Node Exporters are private. Never open these ports publicly.
Open Grafana from your computer while keeping this SSH session alive:

```sh
ssh -N -L 3001:127.0.0.1:3001 ubuntu@YOUR_VM_HOST
```

Visit `http://127.0.0.1:3001`, user `admin`, with the production Grafana password.
For full-series verification, make a harmless public login attempt to populate
HTTP/DB-client timing histograms, then wait for two one-minute scrapes. Follow the
[observability reference](../../documentation/api/observability.md) for collected
series and VM System Load interpretation. From the exact pinned checkout, only
**after establishing the independently inspected lifecycle environment** required
by [LIFECYCLE.md](LIFECYCLE.md), run:

```sh
docker compose --env-file "$COMPOSE_ENV_FILE" -f deployment/production/compose.yml exec -T api node - < deployment/observability/verify-metrics.cjs
```

That environment is not retained from automatic deployment. The full-series check
is not the load-test pre-traffic gate: an idle API need not yet expose latency
histograms. Follow the load-test runbook for readiness/post-Smoke checks; review
Supabase Studio memory/connection warnings and record the Grafana time window and
verification output on the actual VM.

Docker stdout retention is size-bounded (10 MiB/file, three files/service), not
age-based. Loki keeps seven days; Prometheus keeps fifteen days. Monitor free disk:
Loki's age limit is not a byte cap. Alloy ingests sanitized API/worker spools
without Docker-socket access; raw Caddy/collaboration logs remain in Docker stdout.

`GRAFANA_ADMIN_PASSWORD` initializes only a fresh `grafana-data` volume. To rotate
an existing login, use **Profile → Change password** while signed in through the
SSH tunnel, update the GitHub secret to the same strong value, and rerun bootstrap
to refresh `grafana.env`. Sign out and verify old-password failure/new-password
success. Rerendering the file or recreating Grafana alone does not rotate its
persisted account. Never put either password on a command line or in logs.

### Failures and recovery limits

Build, migration, startup, identity, provider-smoke or HTTPS failure stops deployment
without marking a new SHA successful. Old release checkouts remain, but containers
and the database are **not automatically rolled back**. A diagnostic Compose call
in the workflow's HTTPS-failure path is best-effort and may itself fail without
the derived lifecycle context; that does not make the HTTPS failure a success.

- Inspect the failed workflow phase, container state/logs and migration ledger.
  Compose inspections from a pinned checkout also need the exact independently
  inspected lifecycle context; do not invent IDs or dump secrets to obtain it.
  Once that context is established, use `docker compose --env-file "$COMPOSE_ENV_FILE" -f deployment/production/compose.yml logs --tail=100 api worker collaboration web`.
- Repair a failed migration before starting app processes. Restore managed-service
  availability before retrying related API/worker failures. Code reversion alone
  is not a database rollback; migrations may not be reversible. Maintain explicit
  Supabase backup/restore planning.
- Neither `restart` nor direct `compose up --build` is a supported recovery
  shortcut. Automatic `stage`/`finish` accept only current `main`; recovery of an
  older pinned SHA is unavailable/unvalidated and needs a reviewed lifecycle-aware
  procedure. Retaining an old checkout is not a rollback capability.
- With a reviewed lifecycle context, `docker compose --env-file "$COMPOSE_ENV_FILE" -f deployment/production/compose.yml down` stops the stack. Managed data remains
  in Supabase; named volumes retain certificates, telemetry and spool state.
  **Do not use `down -v`** unless removal of those volumes is intended.
- Do not treat lifecycle receipts, maintenance holds or deployment locks as proof
  that VM/Supabase replacement is safe. Replacement activation, inventory and
  downstream receipt verification remain outside the implemented ordinary-deploy
  contract; see [lifecycle consumer boundaries](LIFECYCLE.md#consumer-coordination-fixtures).
