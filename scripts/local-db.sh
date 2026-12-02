#!/usr/bin/env bash
# A throwaway local Postgres for development and tests.
#
#   scripts/local-db.sh start    create the cluster if needed, start it, create the databases
#   scripts/local-db.sh stop
#   scripts/local-db.sh url      print the connection URL for ural_dev
#
# Works where Postgres binaries are installed but no server is running, which
# is the case in Claude Code cloud sessions and on a plain Debian/Ubuntu box
# with the postgresql package. Production uses Neon, not this.
set -euo pipefail

PORT="${URAL_PG_PORT:-54330}"
DATA="${URAL_PG_DATA:-/var/tmp/ural-pg}"

BIN="$(dirname "$(command -v pg_ctl 2>/dev/null || true)")"
if [ -z "$BIN" ] || [ "$BIN" = "." ]; then
  BIN="$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1)"
fi
[ -x "$BIN/pg_ctl" ] || { echo "Postgres binaries not found" >&2; exit 1; }

# Postgres refuses to run as root, so drop to the postgres user when we are root.
as_pg() {
  if [ "$(id -u)" = "0" ]; then runuser -u postgres -- "$@"; else "$@"; fi
}

case "${1:-}" in
  start)
    mkdir -p "$DATA"
    if [ "$(id -u)" = "0" ]; then chown postgres:postgres "$DATA"; fi
    chmod 700 "$DATA"
    if [ ! -f "$DATA/PG_VERSION" ]; then
      as_pg "$BIN/initdb" -D "$DATA" -A trust -U postgres -E UTF8 --locale=C.UTF-8 >/dev/null
    fi
    if ! as_pg "$BIN/pg_ctl" -D "$DATA" status >/dev/null 2>&1; then
      as_pg "$BIN/pg_ctl" -D "$DATA" -l "$DATA/server.log" -w \
        -o "-p $PORT -c listen_addresses=127.0.0.1 -c unix_socket_directories=/tmp" start >/dev/null
    fi
    for name in ural_dev ural_test ural_test_e2e; do
      psql "postgres://postgres@127.0.0.1:$PORT/postgres" -tAc \
        "select 1 from pg_database where datname = '$name'" | grep -q 1 ||
        psql "postgres://postgres@127.0.0.1:$PORT/postgres" -qc "create database $name"
    done
    echo "postgres://postgres@127.0.0.1:$PORT/ural_dev"
    ;;
  stop)
    as_pg "$BIN/pg_ctl" -D "$DATA" -m fast stop >/dev/null
    ;;
  url)
    echo "postgres://postgres@127.0.0.1:$PORT/ural_dev"
    ;;
  *)
    echo "usage: $0 start|stop|url" >&2
    exit 1
    ;;
esac
