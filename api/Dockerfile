# ---- build ----------------------------------------------------------------
FROM rust:1.96-slim-bookworm AS build
WORKDIR /src

RUN apt-get update && apt-get install -y --no-install-recommends \
      pkg-config libssl-dev && rm -rf /var/lib/apt/lists/*

# Dependencies are their own layer, so editing source does not re-download and
# rebuild the whole crate graph on every deploy.
COPY Cargo.toml Cargo.lock ./
RUN mkdir src && echo 'fn main() {}' > src/main.rs \
 && cargo build --release --locked \
 && rm -rf src

COPY migrations ./migrations
COPY src ./src
# Touch so cargo does not reuse the stub main.rs fingerprint.
RUN touch src/main.rs && cargo build --release --locked

# ---- runtime --------------------------------------------------------------
FROM debian:bookworm-slim AS runtime
RUN apt-get update && apt-get install -y --no-install-recommends \
      ca-certificates curl && rm -rf /var/lib/apt/lists/*

# Runs unprivileged; nothing in the image needs root.
RUN useradd --system --uid 10001 --create-home pocketflow
USER pocketflow
WORKDIR /app

COPY --from=build /src/target/release/pocketflow-api /usr/local/bin/pocketflow-api

ENV PORT=8080
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=4s --start-period=15s --retries=3 \
  CMD curl -fsS http://127.0.0.1:8080/health || exit 1

ENTRYPOINT ["/usr/local/bin/pocketflow-api"]
