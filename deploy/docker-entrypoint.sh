#!/bin/sh
set -eu

if [ "$(id -u)" = "0" ]; then
  mkdir -p /app/data
  chown -R app:app /app/data
  # gosu 会把 HOME 改成 app 用户的家目录；Chromium 需要可写的 HOME。
  exec gosu app env HOME=/tmp XDG_CACHE_HOME=/tmp/.cache "$@"
fi

if [ ! -w "${HOME:-}" ]; then
  export HOME=/tmp
  export XDG_CACHE_HOME=/tmp/.cache
fi

exec "$@"
