#!/usr/bin/env bash
# Only for the job-owned PostgreSQL fixture. No host database URL is accepted.
set -euo pipefail
[[ $1 =~ ^[0-9a-f]{64}$ ]]
id=$(docker run --rm -d --network "container:$1" --entrypoint sh \
  edoburu/pgbouncer:v1.25.1-p0@sha256:4a8371e79d6627e74f553d0aaa8e4c5ace20e30034fb296e569b71c89c99e108 \
  -ec '
    umask 077
    echo "\"rhasia_test\" \"rhasia_test_password\"" > /tmp/users
    printf "%s\n" "[databases]" \
      "rhasia_scret_test = host=127.0.0.1 port=5432 dbname=rhasia_scret_test" \
      "[pgbouncer]" "listen_addr=0.0.0.0" "listen_port=6432" \
      "auth_type=scram-sha-256" "auth_file=/tmp/users" \
      "pool_mode=transaction" "default_pool_size=1" "max_prepared_statements=0" \
      > /tmp/pgbouncer.ini
    exec pgbouncer /tmp/pgbouncer.ini
  ')
trap 'docker rm -fv "$id" >/dev/null' EXIT
for attempt in {1..30}; do
  if docker exec "$id" pg_isready -q -t 1 -h 127.0.0.1 -p 6432 -U rhasia_test -d rhasia_scret_test; then
    echo "$id"
    trap - EXIT
    exit 0
  fi
  sleep 1
done
echo "Disposable PgBouncer did not become ready" >&2
exit 1
