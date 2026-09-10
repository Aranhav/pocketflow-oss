use axum::extract::{Query, State};
use axum::Json;
use chrono::NaiveDate;
use rust_decimal::Decimal;
use serde::{Deserialize, Serialize};

use crate::auth::AuthUser;
use crate::error::ApiResult;
use crate::state::AppState;

#[derive(Debug, Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct Rate {
    pub currency: String,
    pub as_of: NaiveDate,
    /// Units of this currency per 1 unit of the caller's base currency.
    pub rate: Decimal,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Rates {
    pub base: String,
    pub as_of: Option<NaiveDate>,
    pub rates: Vec<Rate>,
}

/// Latest rates expressed against the caller's base currency, so the client
/// can convert without knowing about the USD pivot.
pub async fn latest(
    State(state): State<AppState>,
    user: AuthUser,
) -> ApiResult<Json<Rates>> {
    let mut tx = state.user_tx(user.id).await?;

    let base: String = sqlx::query_scalar(
        "SELECT default_currency FROM user_settings WHERE user_id = $1",
    )
    .bind(user.id)
    .fetch_one(&mut *tx)
    .await?;

    let rates = sqlx::query_as::<_, Rate>(
        "SELECT DISTINCT ON (currency)
                currency,
                as_of,
                (usd_rate / NULLIF(fx_usd_rate($1, CURRENT_DATE), 0))::NUMERIC(24,10) AS rate
         FROM exchange_rates
         WHERE as_of <= CURRENT_DATE
         ORDER BY currency, as_of DESC",
    )
    .bind(&base)
    .fetch_all(&mut *tx)
    .await?;

    tx.commit().await?;

    let as_of = rates.iter().map(|r| r.as_of).max();
    Ok(Json(Rates { base, as_of, rates }))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConvertQuery {
    pub amount: Decimal,
    pub from: String,
    pub to: String,
    pub on: Option<NaiveDate>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Converted {
    #[serde(serialize_with = "crate::money::serde_fixed::option::serialize")]
    pub amount: Option<Decimal>,
    pub from: String,
    pub to: String,
    pub on: NaiveDate,
}

pub async fn convert(
    State(state): State<AppState>,
    user: AuthUser,
    Query(q): Query<ConvertQuery>,
) -> ApiResult<Json<Converted>> {
    let on = q.on.unwrap_or_else(|| chrono::Utc::now().date_naive());
    let mut tx = state.user_tx(user.id).await?;

    let amount: Option<Decimal> =
        sqlx::query_scalar("SELECT fx_convert($1, $2, $3, $4)")
            .bind(q.amount)
            .bind(q.from.to_uppercase())
            .bind(q.to.to_uppercase())
            .bind(on)
            .fetch_one(&mut *tx)
            .await?;

    tx.commit().await?;
    Ok(Json(Converted {
        amount: amount.map(|a| a.round_dp(4)),
        from: q.from.to_uppercase(),
        to: q.to.to_uppercase(),
        on,
    }))
}

/// Forces a refresh from the upstream providers. Useful right after changing
/// base currency rather than waiting for the next scheduled poll.
pub async fn refresh(
    State(state): State<AppState>,
    _user: AuthUser,
) -> ApiResult<Json<serde_json::Value>> {
    match crate::fx::refresh(&state.db).await {
        Ok(count) => Ok(Json(serde_json::json!({ "updated": count }))),
        Err(e) => {
            tracing::warn!(error = %e, "manual rate refresh failed");
            Err(crate::error::ApiError::bad_request(
                "Could not reach the exchange rate service. Existing rates are still in use.",
            ))
        }
    }
}
