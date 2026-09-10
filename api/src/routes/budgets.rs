use axum::extract::{Path, Query, State};
use axum::Json;
use chrono::{Datelike, Utc};
use rust_decimal::Decimal;
use serde::Deserialize;
use uuid::Uuid;
use validator::Validate;

use crate::auth::AuthUser;
use crate::error::{ApiError, ApiResult};
use crate::models::{Budget, BudgetPeriod};
use crate::state::AppState;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BudgetQuery {
    pub year: Option<i32>,
    pub month: Option<i16>,
}

/// Spend is computed in one join against the transactions table, including
/// subcategories, over the window the budget actually covers.
const BUDGET_SELECT: &str = "
    WITH budget_window AS (
        SELECT b.id AS budget_id,
               CASE WHEN b.period = 'monthly'
                    THEN make_date(COALESCE(b.period_year, $2), COALESCE(b.period_month, $3)::int, 1)
                    ELSE make_date(COALESCE(b.period_year, $2), 1, 1)
               END AS starts_on,
               CASE WHEN b.period = 'monthly'
                    THEN (make_date(COALESCE(b.period_year, $2), COALESCE(b.period_month, $3)::int, 1)
                          + INTERVAL '1 month - 1 day')::date
                    ELSE make_date(COALESCE(b.period_year, $2), 12, 31)
               END AS ends_on
        FROM budgets b WHERE b.user_id = $1 AND b.archived_at IS NULL
    )
    SELECT b.id, b.category_id, c.name AS category_name, c.icon AS category_icon,
           c.color AS category_color, b.amount, b.period, b.period_year, b.period_month,
           COALESCE(s.spent, 0) AS spent,
           COALESCE(s.transaction_count, 0) AS transaction_count, b.version
    FROM budgets b
    JOIN categories c ON c.id = b.category_id
    JOIN budget_window w ON w.budget_id = b.id
    LEFT JOIN LATERAL (
        SELECT SUM(t.amount) AS spent, COUNT(*) AS transaction_count
        FROM transactions t
        LEFT JOIN categories tc ON tc.id = t.category_id
        WHERE t.user_id = b.user_id
          AND t.kind = 'expense'
          AND (t.category_id = b.category_id OR tc.parent_id = b.category_id)
          AND t.occurred_on BETWEEN w.starts_on AND w.ends_on
    ) s ON TRUE
    WHERE b.user_id = $1 AND b.archived_at IS NULL
    ORDER BY c.name
";

pub async fn list(
    State(state): State<AppState>,
    user: AuthUser,
    Query(q): Query<BudgetQuery>,
) -> ApiResult<Json<Vec<Budget>>> {
    let now = Utc::now().date_naive();
    let mut tx = state.user_tx(user.id).await?;
    let rows = sqlx::query_as::<_, Budget>(BUDGET_SELECT)
        .bind(user.id)
        .bind(q.year.unwrap_or_else(|| now.year()))
        .bind(q.month.unwrap_or_else(|| now.month() as i16))
        .fetch_all(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(Json(rows))
}

#[derive(Debug, Deserialize, Validate)]
#[serde(rename_all = "camelCase")]
pub struct BudgetBody {
    pub category_id: Uuid,
    pub amount: Decimal,
    #[serde(default = "default_period")]
    pub period: BudgetPeriod,
    pub period_year: Option<i32>,
    pub period_month: Option<i16>,
}

fn default_period() -> BudgetPeriod {
    BudgetPeriod::Monthly
}

pub async fn create(
    State(state): State<AppState>,
    user: AuthUser,
    Json(body): Json<BudgetBody>,
) -> ApiResult<Json<serde_json::Value>> {
    if body.amount <= Decimal::ZERO {
        return Err(ApiError::unprocessable("Budget amount must be greater than zero"));
    }
    if let Some(month) = body.period_month {
        if !(1..=12).contains(&month) {
            return Err(ApiError::unprocessable("Month must be between 1 and 12"));
        }
    }

    let mut tx = state.user_tx(user.id).await?;

    // Budgets only make sense against expense categories.
    let kind: Option<crate::models::FlowKind> = sqlx::query_scalar(
        "SELECT kind FROM categories WHERE id = $1 AND user_id = $2",
    )
    .bind(body.category_id)
    .bind(user.id)
    .fetch_optional(&mut *tx)
    .await?;

    match kind {
        None => return Err(ApiError::NotFound("Category")),
        Some(crate::models::FlowKind::Income) => {
            return Err(ApiError::unprocessable(
                "Budgets can only be set on expense categories",
            ))
        }
        Some(crate::models::FlowKind::Expense) => {}
    }

    // The partial unique index enforces one active budget per category+period,
    // so two concurrent creates cannot both win.
    let id: Uuid = sqlx::query_scalar(
        "INSERT INTO budgets (user_id, category_id, amount, period, period_year, period_month)
         VALUES ($1,$2,$3,$4,$5,$6) RETURNING id",
    )
    .bind(user.id)
    .bind(body.category_id)
    .bind(crate::money::normalize(body.amount))
    .bind(body.period)
    .bind(body.period_year)
    .bind(body.period_month)
    .fetch_one(&mut *tx)
    .await?;

    tx.commit().await?;
    Ok(Json(serde_json::json!({ "id": id })))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BudgetPatch {
    pub amount: Option<Decimal>,
    /// The version this edit was composed against; see the transaction patch.
    pub version: Option<i32>,
}

pub async fn update(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
    Json(body): Json<BudgetPatch>,
) -> ApiResult<Json<serde_json::Value>> {
    if let Some(amount) = body.amount {
        if amount <= Decimal::ZERO {
            return Err(ApiError::unprocessable("Budget amount must be greater than zero"));
        }
    }
    let mut tx = state.user_tx(user.id).await?;
    let affected = sqlx::query(
        "UPDATE budgets SET amount = COALESCE($3, amount), version = version + 1
         WHERE id = $1 AND user_id = $2 AND archived_at IS NULL
           AND ($4::int IS NULL OR version = $4)",
    )
    .bind(id)
    .bind(user.id)
    .bind(body.amount.map(crate::money::normalize))
    .bind(body.version)
    .execute(&mut *tx)
    .await?
    .rows_affected();

    if affected == 0 {
        return Err(ApiError::NotFound("Budget"));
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
        "UPDATE budgets SET archived_at = now()
         WHERE id = $1 AND user_id = $2 AND archived_at IS NULL",
    )
    .bind(id)
    .bind(user.id)
    .execute(&mut *tx)
    .await?
    .rows_affected();
    if affected == 0 {
        return Err(ApiError::NotFound("Budget"));
    }
    tx.commit().await?;
    Ok(Json(serde_json::json!({ "ok": true })))
}
