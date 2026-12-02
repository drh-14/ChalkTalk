# Lifecycle host integration

Ordinary production deployment prepares lifecycle storage and image identity
under its deploy lock. That direct-build, exact-image, root-setup integration
predates security maintenance. The security-maintenance change adds bounded
lock waiting and refuses new stage work under a deployment hold, while allowing
already-staged finish work; bootstrap now establishes a hold before package work
and verifies effective APT policy, timers, and service commands. See the
[maintenance reference](maintenance/README.md) for those controls. None of this
implements replacement activation, inventory, request staging, or the downstream
receipt verifier.

## Automated deployment sequence

`deploy.sh stage SHA` builds the exact clean release's four Dockerfiles directly,
without interpolating the runtime Compose model. Release-qualified
`chalktalk-ROLE:SHA` tags are discovery handles, not evidence. Deployment inspects
nonzero immutable image IDs and discovers the three writer images' actual
non-root effective UID/GID using isolated, read-only, networkless Node invocations
with application entrypoints bypassed. All writers must have the same UID/GID;
differing owners fail before provisioning rather than guessing or reassigning
another writer's storage.

Before runtime validation or writer creation, deployment invokes the exact
release helper as root (non-root callers use `sudo -n`), with stdin detached:

```sh
bash "$release/deployment/production/setup-lifecycle.sh" \
  "$LIFECYCLE_HOST_ROOT" "$writer_uid" "$writer_gid"
```

The root defaults to `$CHALKTALK_DEPLOY_ROOT/shared/lifecycle` (normally
`/srv/chalktalk/shared/lifecycle`); an explicit `LIFECYCLE_HOST_ROOT` override is
used consistently by setup and Compose. The helper is idempotent, refuses unsafe
paths, and creates private root-owned parents and writer-owned 0700 request and
evidence directories. It acquires no lock and never removes evidence or holds.
Do not invoke hold.sh while retaining its internally acquired deploy.lock.
Maintenance markers are not an operation-CAS or lifecycle activation fence.

Deployment overrides stale inherited/env-file lifecycle identities with the exact
Git SHA and inspected IDs. API/migrate, worker and collaboration select immutable
images; web selects its release-qualified built tag. Runtime validation and startup
share the derived context. Startup disables implicit builds and pulls, retaining
ordinary migration dependencies. Existing observability images must already be
available locally; missing images fail rather than implicitly pulling.

Before smoke or pending/success markers, deployment independently verifies actual
container images, lifecycle environment, running state and exact-release Compose
provenance. Fresh finish and successful repeats reconstruct expectations from
release tags without rebuilding, provisioning or restarting services. Missing or
repointed tags fail closed in finish; stage can restore without repeating a
previously successful provider smoke. No identities or credentials are written
into the release checkout or shared production.env.

The workflow's separate HTTPS-failure Compose diagnostic remains best-effort:
it does not reconstruct lifecycle variables and may fail interpolation. This
integration changes neither that workflow nor the external HTTPS-before-finish
requirement. These checks establish ordinary deployment identity, not replacement
eligibility or external-writer fencing.

## Mounts and durable files

Compose binds `${LIFECYCLE_HOST_ROOT:-/srv/chalktalk/shared/lifecycle}/ROLE/requests`
read-only to `/run/chalktalk-lifecycle/requests`, and `ROLE/evidence` read-write to
`/var/lib/chalktalk-lifecycle/evidence`. Automatic host-path creation is disabled.
Every writer receives at least 150s container grace for the fixed 120s application
budget. No new control port, watcher, admin endpoint, dependency or lease reset.

Writer boot descriptor: `evidence/BOOT_UUID.boot.json`. Terminal receipt:
`evidence/BOOT_UUID.terminal.json`. `.reserved` and `.tmp` files are never proof.
The host stages `requests/BOOT_UUID.json` atomically before SIGTERM, with mode 0600
and writer-readable UID. Its strict schema is in the application lifecycle API
reference. Root may inspect evidence through the private parent directories.

Linux storage must support file fsync, same-directory atomic rename and directory
fsync. Successful files are insufficient without host-observed exit0. Missing
operation means ordinary shutdown and is ineligible for replacement. Keep the
Supabase replacement consumer paused until it verifies the exact producer contract
and all inventoried boots, exits and external writer fences. Production execution
is not authorized by these instructions.

## Consumer coordination fixtures

`tests/fixtures/lifecycle-replacement-evidence.json` supplies synthetic API replicas,
collaboration and worker boot/request/terminal tuples, independent expected host
inventory, observed-exit metadata, and explicit RFC6902 negative-case mutations.
The producer wire test executes real filesystem publication against each tuple.
These fixtures are not a replacement verifier or production evidence. The dependent
Supabase owner must implement and pass the negative mutations in its own namespace,
including omitted replica, observed exit, stale identity, OOM/KILL/restart,
visible-success/nonzero-exit and external-writer fencing cases. Synthetic consumer
compatibility checks do not establish live integration or external-writer fencing;
replacement remains paused pending those proofs.

For historical-release eligibility and the consumer proof boundary, see the
[application lifecycle reference](../../documentation/api/application-lifecycle.md#consumer-boundary-owned-by-replacement-integration).
