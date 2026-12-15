#!/usr/bin/env bash
# Restores a plain-SQL dump produced by backup.sh. The target database is
# emptied first; this is destructive and refuses to run without a confirmation
# flag. Never run this against the production database.
set -euo pipefail

if [ "${1:-}" != "--yes" ]; then
  echo "usage: $0 <backup.sql> --yes" >&2
  echo "این دستور پایگاه مقصد را خالی می‌کند؛ فقط روی دیتابیس محلی استفاده شود." >&2
  exit 2
fi

DUMP="$1"
DATABASE_URL="${DATABASE_URL:-postgresql://xennic_app:xennic_dev_password@127.0.0.1:5432/xennic_finance?schema=public}"

if [ ! -s "$DUMP" ]; then
  echo "خطا: فایل پشتیبان یافت نشد: $DUMP" >&2
  exit 1
fi

psql --dbname="$DATABASE_URL" --set ON_ERROR_STOP=1 --file "$DUMP"
echo "بازیابی از $DUMP انجام شد."
