#!/bin/sh
# 1. apply committed migrations (idempotent; safe when several instances start together,
#    Prisma takes an advisory lock), 2. start the API. Seeding of reference data and the
#    admin account happens inside the app at startup and is idempotent.
set -e
cd /app
if [ "${SKIP_MIGRATIONS:-false}" != "true" ]; then
  npx prisma migrate deploy --schema packages/database/prisma/schema.prisma
fi
cd /app/apps/api
exec npx tsx src/main.ts
