#!/bin/sh
set -eu
mkdir -p /data/tmp
if [ "$(stat -c %u /data)" != "10001" ]; then
  chown -R appuser:appuser /data
fi
export TMPDIR=/data/tmp
exec gosu appuser "$@"
