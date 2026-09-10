use axum::extract::State;
use axum::Json;
use chrono::{Duration, Utc};
use rand::TryRngCore;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use uuid::Uuid;
use validator::Validate;

use crate::auth::{jwt, password, AuthUser};
use crate::error::{ApiError, ApiResult};
use crate::models::{PublicUser, UserSettings};
use crate::seed;
use crate::state::AppState;

#[derive(Debug, Deserialize, Validate)]
#[serde(rename_all = "camelCase")]
pub struct RegisterBody {
    #[validate(email(message = "Enter a valid email address"))]
    pub email: String,
    #[validate(length(min = 8, message = "Password must be at least 8 characters"))]
    pub password: String,
    #[validate(length(min = 1, message = "Name is required"))]
    pub name: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LoginBody {
    pub email: String,
    pub password: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RefreshBody {
    pub refresh_token: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Session {
    pub user: PublicUser,
    pub settings: UserSettings,
    pub access_token: String,
    pub refresh_token: String,
    pub expires_in: i64,
}

fn hash_refresh(token: &str) -> String {
    hex::encode(Sha256::digest(token.as_bytes()))
}

fn random_token() -> String {
    let mut bytes = [0u8; 32];
    rand::rngs::OsRng
        .try_fill_bytes(&mut bytes)
        .expect("system RNG unavailable");
    hex::encode(bytes)
}

async fn issue_session(
    state: &AppState,
    user: PublicUser,
    settings: UserSettings,
) -> ApiResult<Session> {
    let (access_token, expires_in) = jwt::issue_access(
        user.id,
        &state.config.jwt_secret,
        state.config.access_token_ttl_minutes,
    )
    .map_err(ApiError::Other)?;

    let refresh_token = random_token();
    let expires_at = Utc::now() + Duration::days(state.config.refresh_token_ttl_days);

    let mut tx = state.user_tx(user.id).await?;
    sqlx::query(
        "INSERT INTO refresh_tokens (user_id, token_hash, expires_at) VALUES ($1, $2, $3)",
    )
    .bind(user.id)
    .bind(hash_refresh(&refresh_token))
    .bind(expires_at)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;

    Ok(Session {
        user,
        settings,
        access_token,
        refresh_token,
        expires_in,
    })
}

async fn load_settings(state: &AppState, user_id: Uuid) -> ApiResult<UserSettings> {
    let mut tx = state.user_tx(user_id).await?;
    let settings = sqlx::query_as::<_, UserSettings>(
        "SELECT default_currency, financial_period_start_day, theme, locale, timezone,
                default_account_id
         FROM user_settings WHERE user_id = $1",
    )
    .bind(user_id)
    .fetch_one(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(settings)
}

pub async fn register(
    State(state): State<AppState>,
    Json(body): Json<RegisterBody>,
) -> ApiResult<Json<Session>> {
    if !state.config.allow_registration {
        return Err(ApiError::Forbidden);
    }
    body.validate()
        .map_err(|e| ApiError::unprocessable(crate::routes::first_validation_error(&e)))?;

    let hashed = password::hash(&body.password).map_err(ApiError::Other)?;

    // Creating a user cannot be scoped to that user yet, so this runs under
    // the system role. It is the only write path that does.
    let mut tx = state.system_tx().await?;

    let user = sqlx::query_as::<_, PublicUser>(
        "INSERT INTO users (email, name, password_hash) VALUES ($1, $2, $3)
         RETURNING id, email, name, is_email_verified, created_at",
    )
    .bind(body.email.trim())
    .bind(body.name.trim())
    .bind(&hashed)
    .fetch_one(&mut *tx)
    .await?;

    sqlx::query("INSERT INTO user_settings (user_id) VALUES ($1)")
        .bind(user.id)
        .execute(&mut *tx)
        .await?;

    seed::seed_default_categories(&mut tx, user.id).await?;
    seed::seed_default_accounts(&mut tx, user.id, "INR").await?;

    tx.commit().await?;

    let settings = load_settings(&state, user.id).await?;
    Ok(Json(issue_session(&state, user, settings).await?))
}

pub async fn login(
    State(state): State<AppState>,
    Json(body): Json<LoginBody>,
) -> ApiResult<Json<Session>> {
    // Looking a user up by email happens before we know whose row it is.
    let mut tx = state.system_tx().await?;
    let row = sqlx::query_as::<_, (Uuid, String, String, bool, chrono::DateTime<Utc>, Option<String>)>(
        "SELECT id, email, name, is_email_verified, created_at, password_hash
         FROM users WHERE email_normalized = lower($1)",
    )
    .bind(body.email.trim())
    .fetch_optional(&mut *tx)
    .await?;
    tx.commit().await?;

    // Always run a real Argon2 verification so that a missing user and a wrong
    // password cost the same, and the endpoint does not leak which emails exist.
    static DUMMY_HASH: std::sync::LazyLock<String> = std::sync::LazyLock::new(|| {
        password::hash("pocketflow-timing-equaliser").expect("failed to build dummy hash")
    });
    let (user, stored) = match row {
        Some((id, email, name, verified, created_at, hash)) => (
            Some(PublicUser {
                id,
                email,
                name,
                is_email_verified: verified,
                created_at,
            }),
            hash,
        ),
        None => (None, None),
    };

    let ok = password::verify(&body.password, stored.as_deref().unwrap_or(DUMMY_HASH.as_str()));
    let user = match (ok, user) {
        (true, Some(u)) => u,
        _ => return Err(ApiError::bad_request("Incorrect email or password")),
    };

    let settings = load_settings(&state, user.id).await?;
    Ok(Json(issue_session(&state, user, settings).await?))
}

pub async fn refresh(
    State(state): State<AppState>,
    Json(body): Json<RefreshBody>,
) -> ApiResult<Json<Session>> {
    let token_hash = hash_refresh(&body.refresh_token);

    // The presented token is the only thing identifying the user here.
    let mut tx = state.system_tx().await?;

    // Rotate: the presented token is revoked and a fresh one is issued, so a
    // stolen refresh token is usable at most once.
    let user_id = sqlx::query_scalar::<_, Uuid>(
        "UPDATE refresh_tokens SET revoked_at = now()
         WHERE token_hash = $1 AND revoked_at IS NULL AND expires_at > now()
         RETURNING user_id",
    )
    .bind(&token_hash)
    .fetch_optional(&mut *tx)
    .await?
    .ok_or(ApiError::Unauthorized)?;

    let user = sqlx::query_as::<_, PublicUser>(
        "SELECT id, email, name, is_email_verified, created_at FROM users WHERE id = $1",
    )
    .bind(user_id)
    .fetch_one(&mut *tx)
    .await?;

    tx.commit().await?;

    let settings = load_settings(&state, user_id).await?;
    Ok(Json(issue_session(&state, user, settings).await?))
}

pub async fn logout(
    State(state): State<AppState>,
    user: AuthUser,
    Json(body): Json<RefreshBody>,
) -> ApiResult<Json<serde_json::Value>> {
    let mut tx = state.user_tx(user.id).await?;
    sqlx::query(
        "UPDATE refresh_tokens SET revoked_at = now()
         WHERE user_id = $1 AND token_hash = $2 AND revoked_at IS NULL",
    )
    .bind(user.id)
    .bind(hash_refresh(&body.refresh_token))
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(Json(serde_json::json!({ "ok": true })))
}

pub async fn me(
    State(state): State<AppState>,
    user: AuthUser,
) -> ApiResult<Json<serde_json::Value>> {
    let mut tx = state.user_tx(user.id).await?;
    let profile = sqlx::query_as::<_, PublicUser>(
        "SELECT id, email, name, is_email_verified, created_at FROM users WHERE id = $1",
    )
    .bind(user.id)
    .fetch_one(&mut *tx)
    .await?;
    tx.commit().await?;
    let settings = load_settings(&state, user.id).await?;
    Ok(Json(serde_json::json!({ "user": profile, "settings": settings })))
}

#[derive(Debug, Deserialize, Validate)]
#[serde(rename_all = "camelCase")]
pub struct ChangePasswordBody {
    pub current_password: String,
    #[validate(length(min = 8, message = "Password must be at least 8 characters"))]
    pub new_password: String,
}

pub async fn change_password(
    State(state): State<AppState>,
    user: AuthUser,
    Json(body): Json<ChangePasswordBody>,
) -> ApiResult<Json<serde_json::Value>> {
    body.validate()
        .map_err(|e| ApiError::unprocessable(crate::routes::first_validation_error(&e)))?;

    let mut tx = state.user_tx(user.id).await?;
    let current = sqlx::query_scalar::<_, Option<String>>(
        "SELECT password_hash FROM users WHERE id = $1",
    )
    .bind(user.id)
    .fetch_one(&mut *tx)
    .await?;

    let stored = current.ok_or_else(|| ApiError::bad_request("This account has no password set"))?;
    if !password::verify(&body.current_password, &stored) {
        return Err(ApiError::bad_request("Current password is incorrect"));
    }

    let hashed = password::hash(&body.new_password).map_err(ApiError::Other)?;

    sqlx::query("UPDATE users SET password_hash = $1 WHERE id = $2")
        .bind(&hashed)
        .bind(user.id)
        .execute(&mut *tx)
        .await?;
    // Changing a password ends every other session.
    sqlx::query(
        "UPDATE refresh_tokens SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL",
    )
    .bind(user.id)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;

    Ok(Json(serde_json::json!({ "ok": true })))
}
