use anyhow::Context;

#[derive(Clone, Debug)]
pub struct Config {
    pub database_url: String,
    /// Migrations run as the table owner; the API itself connects as an
    /// unprivileged role so row-level security actually applies to it.
    pub migration_database_url: Option<String>,
    pub jwt_secret: String,
    pub port: u16,
    pub cors_origins: Vec<String>,
    pub access_token_ttl_minutes: i64,
    pub refresh_token_ttl_days: i64,
    pub allow_registration: bool,
}

impl Config {
    pub fn from_env() -> anyhow::Result<Self> {
        let database_url =
            std::env::var("DATABASE_URL").context("DATABASE_URL must be set")?;
        let jwt_secret = std::env::var("JWT_SECRET").context("JWT_SECRET must be set")?;
        // A short secret makes HS256 brute-forceable; refuse to boot rather than
        // pretend to be secure.
        anyhow::ensure!(
            jwt_secret.len() >= 32,
            "JWT_SECRET must be at least 32 characters"
        );

        let port = std::env::var("PORT")
            .ok()
            .and_then(|p| p.parse().ok())
            .unwrap_or(8080u16);

        let cors_origins = std::env::var("CORS_ORIGINS")
            .unwrap_or_else(|_| "http://localhost:3000".to_string())
            .split(',')
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .collect();

        let migration_database_url = std::env::var("MIGRATION_DATABASE_URL").ok();

        Ok(Self {
            database_url,
            migration_database_url,
            jwt_secret,
            port,
            cors_origins,
            access_token_ttl_minutes: env_num("ACCESS_TOKEN_TTL_MINUTES", 30),
            refresh_token_ttl_days: env_num("REFRESH_TOKEN_TTL_DAYS", 30),
            allow_registration: std::env::var("ALLOW_REGISTRATION")
                .map(|v| v != "false" && v != "0")
                .unwrap_or(true),
        })
    }
}

fn env_num(key: &str, default: i64) -> i64 {
    std::env::var(key)
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(default)
}
