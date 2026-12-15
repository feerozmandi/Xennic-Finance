#!/usr/bin/env bash
# Creates a timestamped plain-SQL dump of the local development database.
# The dump is written outside the repository by default so it cannot be
# committed by accident; point ARCHIVE_DIR at a path you control.
set -euo pipefail

DATABASE_URL="${DATABASE_URL:-postgresql://xennic_app:xennic_dev_password@127.0.0.1:5432/xennic_finance?schema=public}"
ARCHIVE_DIR="${ARCHIVE_DIR:-$HOME/xennic-backups}"
NAME="${NAME:-xennic_finance}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"

mkdir -p "$ARCHIVE_DIR"
OUT="$ARCHIVE_DIR/${NAME}-${STAMP}.sql"
PGPASSWORD="${PGPASSWORD:-}" pg_dump --dbname="$DATABASE_URL" --format=plain --no-owner --no-privileges \
  --file "$OUT"

# Fail loudly if the dump is empty or truncated.
if [ ! -s "$OUT" ]; then
  echo "خطا: فایل پشتیبان خالی ایجاد شد: $OUT" >&2
  exit 1
fi

echo "پشتیبان ساخته شد: $OUT ($(wc -c < "$OUT") بایت)"
