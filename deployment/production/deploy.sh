#!/usr/bin/env bash
# Run on the prepared VM from the exact CI checkout: bash -s -- stage|finish SHA.
set -euo pipefail

phase="${1:-}"
sha="${2:-}"
[[ "$phase" == stage || "$phase" == finish ]] || { echo 'Invalid phase' >&2; exit 2; }
[[ "$sha" =~ ^[0-9a-f]{40}$ ]] || { echo 'Expected a full commit SHA' >&2; exit 2; }

root="${CHALKTALK_DEPLOY_ROOT:-/srv/chalktalk}"
shared="$root/shared"
releases="$root/releases"
env_file="$shared/production.env"
repository='https://github.com/drh-14/ChalkTalk.git'
[[ -f "$env_file" && -s "$env_file" ]] || { echo 'Missing shared production.env' >&2; exit 1; }
maintenance_state="${CHALKTALK_MAINTENANCE_STATE:-/var/lib/chalktalk-maintenance}"
assert_stage_not_held() {
  if [[ "$phase" == stage && ( -e "$maintenance_state/deployment.hold" || -L "$maintenance_state/deployment.hold" ) ]]; then
    echo 'Deployment hold blocks new stage work' >&2
    exit 1
  fi
}
assert_stage_not_held
lock_wait="${CHALKTALK_DEPLOY_LOCK_WAIT:-600}"
[[ "$lock_wait" =~ ^[0-9]+([.][0-9]+)?$ ]] && awk -v wait="$lock_wait" 'BEGIN { exit !(wait <= 600) }' || {
  echo 'Invalid deployment lock wait' >&2; exit 2;
}
exec 9>>"$shared/deploy.lock"
flock -x -w "$lock_wait" 9 || { echo 'Timed out waiting for host lock; active work was not interrupted' >&2; exit 1; }
assert_stage_not_held
if [[ "$phase" == stage ]]; then mkdir -p "$releases"; fi

assert_current_main() {
  local current
  current="$(git ls-remote "$repository" refs/heads/main | cut -f1)"
  [[ "$current" == "$sha" ]] || { echo 'Stale deployment SHA; main moved' >&2; exit 1; }
}

assert_current_main
release="$releases/$sha"
export COMPOSE_ENV_FILE="$env_file"
compose() { docker compose --env-file "$env_file" -f "$release/deployment/production/compose.yml" "$@"; }
# Tags are discovery handles only. Runtime expectations come from inspected IDs,
# never from a container's advertised lifecycle environment.
export LIFECYCLE_HOST_ROOT="${LIFECYCLE_HOST_ROOT:-$shared/lifecycle}"
image_for() {
  case "$1" in
    api) printf '%s\n' "$LIFECYCLE_API_IMAGE_DIGEST" ;;
    worker) printf '%s\n' "$LIFECYCLE_WORKER_IMAGE_DIGEST" ;;
    collaboration) printf '%s\n' "$LIFECYCLE_COLLABORATION_IMAGE_DIGEST" ;;
  esac
}
inspect_release_image() {
  local image
  image="$(docker image inspect --format '{{.Id}}' "chalktalk-$1:$sha")" || return 1
  if [[ ! "$image" =~ ^sha256:[0-9a-f]{64}$ || "$image" == "sha256:$(printf '%064d' 0)" ]]; then
    echo "Invalid immutable image ID for $1" >&2
    return 1
  fi
  printf '%s\n' "$image"
}
load_release_images() {
  web_image="$(inspect_release_image web)" || return 1
  LIFECYCLE_API_IMAGE_DIGEST="$(inspect_release_image api)" || return 1
  LIFECYCLE_WORKER_IMAGE_DIGEST="$(inspect_release_image worker)" || return 1
  LIFECYCLE_COLLABORATION_IMAGE_DIGEST="$(inspect_release_image collaboration)" || return 1
  export LIFECYCLE_RELEASE_ID="$sha"
  export LIFECYCLE_API_IMAGE_DIGEST LIFECYCLE_WORKER_IMAGE_DIGEST LIFECYCLE_COLLABORATION_IMAGE_DIGEST
}
release_checkout_is_valid() {
  local checkout_status
  [[ -d "$release" ]] || return 1
  [[ "$(git -C "$release" rev-parse HEAD)" == "$sha" ]] || return 1
  checkout_status="$(git -C "$release" status --porcelain)" || return 1
  [[ -z "$checkout_status" ]] || return 1
}
verify_writer() {
  local service=$1 container_id=$2 expected actual variables
  expected="$(image_for "$service")" || return 1
  actual="$(docker inspect --format '{{.Image}}' "$container_id")" || return 1
  [[ "$actual" == "$expected" ]] || return 1
  variables="$(docker inspect --format '{{range .Config.Env}}{{println .}}{{end}}' "$container_id")" || return 1
  [[ "$(printf '%s\n' "$variables" | grep -c '^LIFECYCLE_RELEASE_ID=' || true)" == 1 ]] || return 1
  [[ "$(printf '%s\n' "$variables" | grep -c '^LIFECYCLE_IMAGE_DIGEST=' || true)" == 1 ]] || return 1
  printf '%s\n' "$variables" | grep -Fxq "LIFECYCLE_RELEASE_ID=$sha" || return 1
  printf '%s\n' "$variables" | grep -Fxq "LIFECYCLE_IMAGE_DIGEST=$expected" || return 1
}
release_is_running() {
  local service container_id container_state
  for service in web api worker collaboration grafana prometheus loki alloy node-exporter node-exporter-network; do
    container_id="$(compose ps -aq "$service")" || return 1
    [[ -n "$container_id" && "$container_id" != *[[:space:]]* ]] || return 1
    container_state="$(docker inspect --format '{{index .Config.Labels "com.docker.compose.project.config_files"}} {{.State.Status}}' "$container_id")" || return 1
    [[ "$container_state" == "$release/deployment/production/compose.yml running" ]] || return 1
    case "$service" in
      api|worker|collaboration) verify_writer "$service" "$container_id" || return 1 ;;
      web) [[ "$(docker inspect --format '{{.Image}}' "$container_id")" == "$web_image" ]] || return 1 ;;
    esac
  done
}

if [[ "$phase" == finish ]]; then
  if [[ -f "$shared/deployed.sha" && "$(cat "$shared/deployed.sha")" == "$sha" ]]; then
    release_checkout_is_valid && load_release_images && release_is_running || { echo 'Marked release is not running' >&2; exit 1; }
    exit 0
  fi
  [[ -f "$shared/pending.sha" && "$(cat "$shared/pending.sha")" == "$sha" ]] || {
    echo 'No successful pending release to mark' >&2; exit 1;
  }
  release_checkout_is_valid && load_release_images && release_is_running || { echo 'Pending release is not running' >&2; exit 1; }
  printf '%s\n' "$sha" > "$shared/deployed.sha.tmp"
  mv -f "$shared/deployed.sha.tmp" "$shared/deployed.sha"
  rm -f "$shared/pending.sha"
  exit 0
fi

# Docker Engine before 28 can expose localhost-published ports to hosts on the
# same L2 network. Grafana relies on its loopback binding for SSH-only access.
docker_engine_version="$(docker version --format '{{.Server.Version}}')"
if [[ ! "$docker_engine_version" =~ ^([0-9]+)\. ]] || (( BASH_REMATCH[1] < 28 )); then
  echo 'Docker Engine 28 or newer is required for private Grafana port publishing' >&2
  exit 1
fi

skip_provider_smoke=false
if [[ -f "$shared/deployed.sha" && "$(cat "$shared/deployed.sha")" == "$sha" ]]; then
  if release_checkout_is_valid && load_release_images && release_is_running; then
    echo 'Release already marked successful; provider smoke skipped'
    exit 0
  fi
  skip_provider_smoke=true
fi
rm -f "$shared/pending.sha"
if [[ ! -d "$release" ]]; then
  incoming="$(mktemp -d "$releases/.incoming.XXXXXX")"
  trap 'rm -rf "$incoming"' EXIT
  git clone --no-checkout --depth=1 --branch main "$repository" "$incoming/checkout"
  git -C "$incoming/checkout" checkout --detach "$sha"
  [[ "$(git -C "$incoming/checkout" rev-parse HEAD)" == "$sha" ]] || {
    echo 'Checked-out commit does not match CI' >&2; exit 1;
  }
  mv "$incoming/checkout" "$release"
  rmdir "$incoming"
  trap - EXIT
fi
[[ "$(git -C "$release" rev-parse HEAD)" == "$sha" ]] || {
  echo 'Release checkout changed unexpectedly' >&2; exit 1;
}
checkout_status="$(git -C "$release" status --porcelain)"
[[ -z "$checkout_status" ]] || {
  echo 'Release checkout has local changes' >&2; exit 1;
}

# Recheck after checkout and while holding the VM lock, immediately before mutation.
assert_current_main
# Do not invoke the runtime Compose model until every required identity exists.
for role in web api collaboration worker; do
  dockerfile="$role"
  [[ "$role" != web ]] || dockerfile=frontend
  docker build -f "$release/deployment/production/Dockerfile.$dockerfile" -t "chalktalk-$role:$sha" "$release" < /dev/null
done
load_release_images
writer_owner=
for role in api worker collaboration; do
  owner="$(docker run --rm --network none --read-only --entrypoint node "$(image_for "$role")" -e 'console.log(process.getuid()+":"+process.getgid())' < /dev/null)"
  if [[ ! "$owner" =~ ^[1-9][0-9]*:[1-9][0-9]*$ ]]; then
    echo "Invalid non-root writer ownership for $role" >&2; exit 1
  fi
  if [[ -n "$writer_owner" && "$writer_owner" != "$owner" ]]; then
    echo 'Writer ownership differs between images' >&2; exit 1
  fi
  writer_owner="$owner"
done
assert_current_main
if (( EUID == 0 )); then
  bash "$release/deployment/production/setup-lifecycle.sh" "$LIFECYCLE_HOST_ROOT" "${writer_owner%:*}" "${writer_owner#*:}" < /dev/null
else
  sudo -n bash "$release/deployment/production/setup-lifecycle.sh" "$LIFECYCLE_HOST_ROOT" "${writer_owner%:*}" "${writer_owner#*:}" < /dev/null
fi
compose config --quiet
assert_current_main
stage_phase='Compose startup'
report_stage_exit() {
  local status=$?
  trap - EXIT
  if (( status != 0 )); then
    printf 'Release failed during %s; current container state follows:\n' "$stage_phase" >&2
    compose ps >&2 || true
  fi
  exit "$status"
}
trap report_stage_exit EXIT
compose up -d --wait --wait-timeout 240 --force-recreate --no-build --pull never

stage_phase='migration check'
migrate_id="$(compose ps -aq migrate)"
[[ -n "$migrate_id" && "$(docker inspect --format '{{.State.Status}} {{.State.ExitCode}}' "$migrate_id")" == 'exited 0' ]] || {
  echo 'Migration did not complete successfully' >&2; exit 1;
}
for service in worker collaboration grafana prometheus loki alloy node-exporter node-exporter-network; do
  stage_phase="$service check"
  container_id="$(compose ps -aq "$service")"
  [[ -n "$container_id" && "$(docker inspect --format '{{.State.Status}}' "$container_id")" == running ]] || {
    echo "$service is not running" >&2; exit 1;
  }
done
stage_phase='release identity check'
release_is_running || { echo 'Release container identity or provenance mismatch' >&2; exit 1; }
stage_phase='provider smoke'
if [[ "$skip_provider_smoke" == false ]]; then
  compose run --rm --no-deps --build=false --pull never api node apps/api/dist/deployment/smoke.js "$sha" < /dev/null
fi
stage_phase='pending release marker'
if [[ "$skip_provider_smoke" == false ]]; then
  printf '%s\n' "$sha" > "$shared/pending.sha.tmp"
  mv -f "$shared/pending.sha.tmp" "$shared/pending.sha"
fi
echo 'Release started; awaiting external HTTPS check'
