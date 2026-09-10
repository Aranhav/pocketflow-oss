use axum::extract::{Path, State};
use axum::Json;
use chrono::NaiveDate;
use rust_decimal::Decimal;
use serde::Deserialize;
use uuid::Uuid;

use crate::auth::AuthUser;
use crate::error::{ApiError, ApiResult};
use crate::models::{RecurFreq, RecurringTransaction, TxnKind};
use crate::state::AppState;

macro_rules! recurring_select {
    () => { "
    SELECT r.id, r.account_id, a.name AS account_name, r.to_account_id, r.kind,
           r.amount, r.currency, r.category_id, c.name AS category_name,
           r.payee, r.notes, r.frequency, r.interval_n, r.start_date,
           r.end_date, r.next_due_date, r.archived_at, r.version
    FROM recurring_transactions r
    JOIN accounts a ON a.id = r.account_id
    LEFT JOIN categories c ON c.id = r.category_id
" };
}

pub async fn list(
    State(state): State<AppState>,
    user: AuthUser,
) -> ApiResult<Json<Vec<RecurringTransaction>>> {
    // Archived rules are excluded. The legacy endpoint soft-deleted them but
    // never filtered, so "deleted" schedules kept showing up in the list.
    let mut tx = state.user_tx(user.id).await?;
    let rows = sqlx::query_as::<_, RecurringTransaction>(concat!(
        recurring_select!(),
        " WHERE r.user_id = $1 AND r.archived_at IS NULL ORDER BY r.next_due_date"
    ))
    .bind(user.id)
    .fetch_all(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(Json(rows))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecurringBody {
    pub account_id: Uuid,
    pub to_account_id: Option<Uuid>,
    pub kind: TxnKind,
    pub amount: Decimal,
    pub category_id: Option<Uuid>,
    pub payee: Option<String>,
    pub notes: Option<String>,
    pub frequency: RecurFreq,
    pub interval_n: Option<i32>,
    pub start_date: NaiveDate,
    pub end_date: Option<NaiveDate>,
}

pub async fn create(
    State(state): State<AppState>,
    user: AuthUser,
    Json(body): Json<RecurringBody>,
) -> ApiResult<Json<serde_json::Value>> {
    if body.amount <= Decimal::ZERO {
        return Err(ApiError::unprocessable("Amount must be greater than zero"));
    }
    let interval = body.interval_n.unwrap_or(1).max(1);

    let mut tx = state.user_tx(user.id).await?;
    let owned: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM accounts WHERE user_id = $1 AND id = ANY($2)",
    )
    .bind(user.id)
    .bind(
        &[Some(body.account_id), body.to_account_id]
            .into_iter()
            .flatten()
            .collect::<Vec<_>>(),
    )
    .fetch_one(&mut *tx)
    .await?;
    let expected = 1 + body.to_account_id.is_some() as i64;
    if owned != expected {
        return Err(ApiError::NotFound("Account"));
    }

    let id: Uuid = sqlx::query_scalar(
        "INSERT INTO recurring_transactions
            (user_id, account_id, to_account_id, kind, amount, currency, category_id,
             payee, notes, frequency, interval_n, start_date, end_date, next_due_date)
         VALUES ($1,$2,$3,$4,$5,
                 (SELECT currency FROM accounts WHERE id = $2),
                 $6,$7,$8,$9,$10,$11,$12,$11)
         RETURNING id",
    )
    .bind(user.id)
    .bind(body.account_id)
    .bind(if matches!(body.kind, TxnKind::Transfer) { body.to_account_id } else { None })
    .bind(body.kind)
    .bind(crate::money::normalize(body.amount))
    .bind(if matches!(body.kind, TxnKind::Transfer) { None } else { body.category_id })
    .bind(body.payee.as_deref())
    .bind(body.notes.as_deref())
    .bind(body.frequency)
    .bind(interval)
    .bind(body.start_date)
    .bind(body.end_date)
    .fetch_one(&mut *tx)
    .await?;

    tx.commit().await?;
    Ok(Json(serde_json::json!({ "id": id })))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecurringPatch {
    pub amount: Option<Decimal>,
    pub payee: Option<String>,
    pub notes: Option<String>,
    pub end_date: Option<NaiveDate>,
    pub next_due_date: Option<NaiveDate>,
    /// The version this edit was composed against; see the transaction patch.
    pub version: Option<i32>,
}

pub async fn update(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
    Json(body): Json<RecurringPatch>,
) -> ApiResult<Json<serde_json::Value>> {
    // Only these fields are settable. The legacy handler spread the raw request
    // body into the document, which let a caller rewrite `userId` and hand the
    // schedule to another account.
    let mut tx = state.user_tx(user.id).await?;
    let affected = sqlx::query(
        "UPDATE recurring_transactions SET
            amount        = COALESCE($3, amount),
            payee         = COALESCE($4, payee),
            notes         = COALESCE($5, notes),
            end_date      = COALESCE($6, end_date),
            next_due_date = COALESCE($7, next_due_date),
            version       = version + 1
         WHERE id = $1 AND user_id = $2 AND archived_at IS NULL
           AND ($8::int IS NULL OR version = $8)",
    )
    .bind(id)
    .bind(user.id)
    .bind(body.amount.map(crate::money::normalize))
    .bind(body.payee.as_deref())
    .bind(body.notes.as_deref())
    .bind(body.end_date)
    .bind(body.next_due_date)
    .bind(body.version)
    .execute(&mut *tx)
    .await?
    .rows_affected();

    if affected == 0 {
        return Err(ApiError::NotFound("Recurring transaction"));
    }
    tx.commit().await?;
    Ok(Json(serde_json::json!({ "ok": true })))
}

pub async fn archive(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
) -> ApiResult<Json<serde_json::Value>> {
    let mut tx = state.user_tx(user.id).await?;
    let affected = sqlx::query(
        "UPDATE recurring_transactions SET archived_at = now()
         WHERE id = $1 AND user_id = $2 AND archived_at IS NULL",
    )
    .bind(id)
    .bind(user.id)
    .execute(&mut *tx)
    .await?
    .rows_affected();
    if affected == 0 {
        return Err(ApiError::NotFound("Recurring transaction"));
    }
    tx.commit().await?;
    Ok(Json(serde_json::json!({ "ok": true })))
}

pub async fn run_now(
    State(state): State<AppState>,
    user: AuthUser,
) -> ApiResult<Json<serde_json::Value>> {
    let created =
        crate::services::recurring::materialise_for_user(&state.db, Some(user.id)).await?;
    Ok(Json(serde_json::json!({ "created": created })))
}
