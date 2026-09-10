# Deploying PocketFlow

PocketFlow is one `docker compose` project: PostgreSQL 17, the Rust API, the
Next.js web app, and a small nginx "edge" that serves both on a single loopback
port (3011 by default). Put that port behind whatever terminates TLS for you —
nginx, Caddy, Traefik, or a Cloudflare Tunnel.

## 1. Configure

```bash
cp ops/.env.example ops/.env
```

Fill in `POSTGRES_PASSWORD`, `APP_DB_PASSWORD` (different from the owner
password), a random `JWT_SECRET`, `CORS_ORIGINS` (your public origin) and
`NEXT_PUBLIC_SITE_URL`. Leave `NEXT_PUBLIC_API_URL` as `/api`.

## 2. Start

```bash
cd ops
docker compose up -d --build
docker compose exec api /app/bootstrap-role.sh   # once, after the first migration run
curl -s http://127.0.0.1:3011/health
```

Migrations run automatically when the API starts, using the owner connection
(`MIGRATION_DATABASE_URL`). The API then serves as the `pocketflow_app` role.

## 3. Two settings that break a deployment silently

1. **The API must serve as `pocketflow_app`, never as the owner role.** The
   owner is a superuser, and superusers bypass row-level security, so serving
   as the owner disables every tenant-isolation policy while the app appears
   to work. `DATABASE_URL` is the app role; `MIGRATION_DATABASE_URL` is the
   owner. `bootstrap-role.sh` sets the app role's password once.
2. **`NEXT_PUBLIC_API_URL=/api` is baked into the browser bundle at build
   time.** It keeps every request same-origin, so CORS never applies. If you
   change it to an absolute URL you must also set `CORS_ORIGINS` to match.

## 4. Reverse proxy

Point your public hostname at `http://127.0.0.1:3011`. Forward `Host`,
`X-Forwarded-For` and `X-Forwarded-Proto`; the edge nginx already trusts them.
Enable HTTP/2 and gzip/brotli at the proxy; the app ships its own cache headers.

## 5. Backups

`ops/backup.sh` writes a compressed `pg_dump` to `BACKUP_DIR` (default
`~/pocketflow/backups`) and keeps the last 14; `ops/restore.sh` restores one
after taking a fresh backup first. Run backup.sh from cron nightly.

## 6. Updating

```bash
git pull
cd ops && docker compose build && docker compose up -d
```

The web service worker versions its shell cache, so installed PWAs pick up a
new build on their next open.
