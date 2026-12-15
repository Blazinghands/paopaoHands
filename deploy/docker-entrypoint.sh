#!/bin/sh
set -eu

if [ "$(id -u)" = "0" ]; then
  mkdir -p /app/data
  chown -R app:app /app/data
  # gosu 会把 HOME 改成 /app，而 /app 对 app 不可写；Chromium 需要可写的 HOME。
  exec gosu app env HOME=/tmp XDG_CACHE_HOME=/tmp/.cache "$@"
fi

exec "$@"
