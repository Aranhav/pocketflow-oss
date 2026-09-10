# Contributing

Thanks for helping. A few things keep this project easy to work on:

- **Both modes must keep working.** Every feature exists in cloud mode (the Rust
  API) and in "This device" mode (`web/src/lib/local`, Dexie). A change to one
  usually needs the same change in the other.
- **Tests first where it matters.** `api`: `cargo test` and `ops/e2e.sh` (re-runnable
  with `PF_RUN=<anything>`); `web`: `npx tsc --noEmit` and `npx next build`.
- **Row-level security is the tenant boundary.** Never query as the owner role
  from request handlers; see `docs/DEPLOY.md`.
- **Money is exact.** Amounts are `NUMERIC` in the database and `Decimal` in the
  API; never floats.
- Small pull requests with a clear description beat large ones. Conventional
  commit messages (`feat(web): …`, `fix(api): …`) are appreciated.
