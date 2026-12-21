#!/bin/sh
# Run manually from a reviewed release directory on an authorized Linux VM.
set -eu
if [ "$#" -ne 3 ] || [ "$1" != "--apply" ]; then
    echo "Usage: sh deploy/release.sh --apply PROJECT ABSOLUTE_ENV_FILE" >&2
    exit 2
fi
project=$2
env_file=$3
case "$project" in *[!a-z0-9_-]*|'') exit 2;; esac
case "$env_file" in /*) ;; *) exit 2;; esac
[ -f "$env_file" ]
compose() { docker compose --env-file "$env_file" -p "$project" "$@"; }
compose config --quiet
compose build --pull
# Operator must have a verified backup and paused incoming traffic.
compose stop proxy api worker
compose up -d --wait database redis
compose run --rm --no-deps migrate
compose up -d --wait --wait-timeout 180
compose exec -T api node dist/scripts/containerHealth.js ready
