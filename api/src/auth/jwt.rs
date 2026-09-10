use chrono::{Duration, Utc};
use jsonwebtoken::{decode, encode, Algorithm, DecodingKey, EncodingKey, Header, Validation};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Debug, Serialize, Deserialize)]
pub struct AccessClaims {
    pub sub: Uuid,
    pub exp: i64,
    pub iat: i64,
    /// Guards against a refresh token being replayed as an access token.
    pub typ: String,
}

pub fn issue_access(
    user_id: Uuid,
    secret: &str,
    ttl_minutes: i64,
) -> anyhow::Result<(String, i64)> {
    let now = Utc::now();
    let exp = now + Duration::minutes(ttl_minutes);
    let claims = AccessClaims {
        sub: user_id,
        exp: exp.timestamp(),
        iat: now.timestamp(),
        typ: "access".into(),
    };
    let token = encode(
        &Header::new(Algorithm::HS256),
        &claims,
        &EncodingKey::from_secret(secret.as_bytes()),
    )?;
    Ok((token, ttl_minutes * 60))
}

pub fn verify_access(token: &str, secret: &str) -> anyhow::Result<AccessClaims> {
    let mut validation = Validation::new(Algorithm::HS256);
    validation.set_required_spec_claims(&["exp", "sub"]);
    let data = decode::<AccessClaims>(
        token,
        &DecodingKey::from_secret(secret.as_bytes()),
        &validation,
    )?;
    anyhow::ensure!(data.claims.typ == "access", "wrong token type");
    Ok(data.claims)
}
