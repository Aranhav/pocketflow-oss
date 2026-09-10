use axum::extract::{Path, State};
use axum::Json;
use chrono::NaiveDate;
use rust_decimal::Decimal;
use serde::Deserialize;
use uuid::Uuid;
use validator::Validate;

use crate::auth::AuthUser;
use crate::error::{ApiError, ApiResult};
use crate::models::{Account, AccountGroup, AccountKind, TxnKind};
use crate::state::AppState;

/// Kept as a macro so every query built from it stays a compile-time literal,
/// which is what lets sqlx accept it without an injection-audit escape hatch.
macro_rules! account_select {
    () => { "
    SELECT a.id, a.name, a.kind, a.opening_balance, b.current_balance,
           fx_convert(b.current_balance, a.currency,
                      (SELECT default_currency FROM user_settings s WHERE s.user_id = a.user_id),
                      CURRENT_DATE) AS base_balance,
           a.currency, a.description, a.credit_limit, a.bill_day, a.due_day,
           a.archived_at, a.sort_order, a.created_at, a.updated_at, a.version,
           c.billed, c.unbilled, c.statement_date, c.due_date
    FROM accounts a
    JOIN account_balances b ON b.account_id = a.id
    LEFT JOIN account_card_cycle c ON c.account_id = a.id
" };
}

#[derive(Debug, Deserialize, Validate)]
#[serde(rename_all = "camelCase")]
pub struct AccountBody {
    #[validate(length(min = 1, max = 80, message = "Name is required"))]
    pub name: String,
    pub kind: AccountKind,
    #[serde(default)]
    pub opening_balance: Option<Decimal>,
    #[validate(length(equal = 3, message = "Currency must be a 3-letter code"))]
    pub currency: Option<String>,
    pub description: Option<String>,
    pub credit_limit: Option<Decimal>,
    pub bill_day: Option<i16>,
    pub due_day: Option<i16>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ListQuery {
    /// Archived accounts are hidden by default but remain readable, so history
    /// and reports keep working after an account is closed.
    #[serde(default)]
    pub include_archived: bool,
}

pub async fn list(
    State(state): State<AppState>,
    user: AuthUser,
    axum::extract::Query(q): axum::extract::Query<ListQuery>,
) -> ApiResult<Json<Vec<Account>>> {
    let mut tx = state.user_tx(user.id).await?;
    let rows = sqlx::query_as::<_, Account>(concat!(
        account_select!(),
        " WHERE a.user_id = $1 AND ($2 OR a.archived_at IS NULL)
          ORDER BY a.archived_at NULLS FIRST, a.sort_order, a.created_at"
    ))
    .bind(user.id)
    .bind(q.include_archived)
    .fetch_all(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(Json(rows.into_iter().map(with_cycle_window).collect()))
}

/// Fill in the window the current statement covers.
///
/// The view says which statement is current and what falls either side of it;
/// the window it bills -- the previous statement day through the day before
/// this one -- is arithmetic, so it is done here where it is unit-tested.
fn with_cycle_window(mut account: Account) -> Account {
    if let (Some(bill_day), Some(statement)) = (account.bill_day, account.statement_date) {
        let (start, end) = crate::cards::cycle_window(bill_day, statement);
        account.cycle_start = Some(start);
        account.cycle_end = Some(end);
    }
    account
}

pub async fn create(
    State(state): State<AppState>,
    user: AuthUser,
    Json(body): Json<AccountBody>,
) -> ApiResult<Json<Account>> {
    body.validate()
        .map_err(|e| ApiError::unprocessable(super::first_validation_error(&e)))?;

    let currency = body
        .currency
        .clone()
        .unwrap_or_else(|| "INR".into())
        .to_uppercase();

    let mut tx = state.user_tx(user.id).await?;
    let id: Uuid = sqlx::query_scalar(
        "INSERT INTO accounts
            (user_id, name, kind, opening_balance, currency, description, credit_limit, bill_day, due_day, sort_order)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,
                 COALESCE((SELECT MAX(sort_order)+1 FROM accounts WHERE user_id=$1), 0))
         RETURNING id",
    )
    .bind(user.id)
    .bind(body.name.trim())
    .bind(body.kind)
    .bind(body.opening_balance.unwrap_or_default())
    .bind(&currency)
    .bind(body.description.as_deref().map(str::trim).filter(|s| !s.is_empty()))
    .bind(body.credit_limit)
    .bind(body.bill_day)
    .bind(body.due_day)
    .fetch_one(&mut *tx)
    .await?;

    let account = fetch_one(&mut tx, user.id, id).await?;
    tx.commit().await?;
    Ok(Json(account))
}

/// How a balance correction should be recorded.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum BalanceMode {
    /// Add a dated entry for the difference, leaving past balances untouched.
    Adjustment,
    /// Move the opening figure instead, restating the account from day one.
    Opening,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BalanceChange {
    /// What the balance should read once the save completes.
    pub target: Decimal,
    pub mode: BalanceMode,
    /// When the correction happened; today if unsaid.
    pub occurred_on: Option<NaiveDate>,
    pub note: Option<String>,
}

#[derive(Debug, Deserialize, Validate)]
#[serde(rename_all = "camelCase")]
pub struct AccountPatch {
    #[validate(length(min = 1, max = 80))]
    pub name: Option<String>,
    pub kind: Option<AccountKind>,
    pub opening_balance: Option<Decimal>,
    pub currency: Option<String>,
    pub description: Option<String>,
    pub credit_limit: Option<Decimal>,
    pub bill_day: Option<i16>,
    pub due_day: Option<i16>,
    pub sort_order: Option<i32>,
    /// The version this edit was composed against; see the transaction patch.
    pub version: Option<i32>,
    /// Correct the balance in the same save. Applied after the fields above,
    /// so sending both an opening balance and a target still lands on target.
    pub balance: Option<BalanceChange>,
}

pub async fn update(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
    Json(mut body): Json<AccountPatch>,
) -> ApiResult<Json<Account>> {
    body.validate()
        .map_err(|e| ApiError::unprocessable(super::first_validation_error(&e)))?;

    let balance_change = body.balance.take();

    let mut tx = state.user_tx(user.id).await?;
    // COALESCE keeps every unsent field untouched, so a partial update cannot
    // blank out columns the client did not mention.
    let affected = sqlx::query(
        "UPDATE accounts SET
            name            = COALESCE($3, name),
            kind            = COALESCE($4, kind),
            opening_balance = COALESCE($5, opening_balance),
            currency        = COALESCE($6, currency),
            description     = COALESCE($7, description),
            credit_limit    = COALESCE($8, credit_limit),
            bill_day        = COALESCE($9, bill_day),
            due_day         = COALESCE($10, due_day),
            sort_order      = COALESCE($11, sort_order),
            version         = version + 1
         WHERE id = $1 AND user_id = $2
           AND ($12::int IS NULL OR version = $12)",
    )
    .bind(id)
    .bind(user.id)
    .bind(body.name.as_deref().map(str::trim))
    .bind(body.kind)
    .bind(body.opening_balance)
    .bind(body.currency.map(|c| c.to_uppercase()))
    .bind(body.description.as_deref().map(str::trim))
    .bind(body.credit_limit)
    .bind(body.bill_day)
    .bind(body.due_day)
    .bind(body.sort_order)
    .bind(body.version)
    .execute(&mut *tx)
    .await?
    .rows_affected();

    if affected == 0 {
        return Err(match fetch_one(&mut tx, user.id, id).await {
            Ok(current) if body.version.is_some() => ApiError::conflict("account", &current),
            _ => ApiError::NotFound("Account"),
        });
    }
    if let Some(change) = balance_change {
        apply_balance_change(&mut tx, user.id, id, change).await?;
    }
    let account = fetch_one(&mut tx, user.id, id).await?;
    tx.commit().await?;
    Ok(Json(account))
}

/// Bring an account's balance to `target`.
///
/// A balance is derived here, never stored, so there are exactly two ways to
/// move it: change the figure it starts from, or change the entries stacked on
/// top of it. Recording an entry is the honest one -- it dates the correction
/// and leaves every past balance as it was -- so that is what the app offers
/// first. Shifting the opening figure is offered too, because an amount typed
/// wrong on day one is a mistake to erase rather than an event to record.
async fn apply_balance_change(
    tx: &mut crate::state::Tx,
    user_id: Uuid,
    account_id: Uuid,
    change: BalanceChange,
) -> ApiResult<()> {
    // Read the balance inside the same transaction that writes the correction.
    // Computing the difference from a figure fetched earlier would miss by the
    // amount of anything recorded in between.
    let current: Decimal = sqlx::query_scalar(
        "SELECT b.current_balance
         FROM account_balances b
         JOIN accounts a ON a.id = b.account_id
         WHERE b.account_id = $1 AND a.user_id = $2",
    )
    .bind(account_id)
    .bind(user_id)
    .fetch_optional(&mut **tx)
    .await?
    .ok_or(ApiError::NotFound("Account"))?;

    let diff = change.target - current;
    if diff == Decimal::ZERO {
        return Ok(());
    }

    match change.mode {
        BalanceMode::Opening => {
            sqlx::query(
                "UPDATE accounts SET opening_balance = opening_balance + $3, updated_at = now()
                 WHERE id = $1 AND user_id = $2",
            )
            .bind(account_id)
            .bind(user_id)
            .bind(diff)
            .execute(&mut **tx)
            .await?;
        }
        BalanceMode::Adjustment => {
            // Money appearing is income, money missing is an expense. There is
            // no separate "correction" kind: the Money Manager backups this app
            // imports record their own corrections exactly this way, and a new
            // kind would have to be taught to every report and filter.
            let kind = if diff > Decimal::ZERO { TxnKind::Income } else { TxnKind::Expense };
            let note = change
                .note
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .unwrap_or("Balance adjustment");

            // The currency comes from the account rather than the request, so a
            // correction cannot land in a currency the account does not hold.
            sqlx::query(
                "INSERT INTO transactions
                    (user_id, account_id, kind, amount, currency, occurred_on, category_id, notes)
                 SELECT $1, $2, $3, $4, a.currency, COALESCE($5, CURRENT_DATE), NULL, $6
                 FROM accounts a
                 WHERE a.id = $2 AND a.user_id = $1",
            )
            .bind(user_id)
            .bind(account_id)
            .bind(kind)
            .bind(diff.abs())
            .bind(change.occurred_on)
            .bind(note)
            .execute(&mut **tx)
            .await?;
        }
    }
    Ok(())
}

/// Closing an account keeps its transactions -- deleting would silently rewrite
/// past balances and reports. Archived accounts stop appearing in pickers.
pub async fn archive(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
) -> ApiResult<Json<serde_json::Value>> {
    let mut tx = state.user_tx(user.id).await?;
    let affected = sqlx::query(
        "UPDATE accounts SET archived_at = now()
         WHERE id = $1 AND user_id = $2 AND archived_at IS NULL",
    )
    .bind(id)
    .bind(user.id)
    .execute(&mut *tx)
    .await?
    .rows_affected();

    if affected == 0 {
        return Err(ApiError::NotFound("Account"));
    }
    tx.commit().await?;
    Ok(Json(serde_json::json!({ "ok": true })))
}

pub async fn restore(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
) -> ApiResult<Json<Account>> {
    let mut tx = state.user_tx(user.id).await?;
    let affected = sqlx::query(
        "UPDATE accounts SET archived_at = NULL
         WHERE id = $1 AND user_id = $2 AND archived_at IS NOT NULL",
    )
    .bind(id)
    .bind(user.id)
    .execute(&mut *tx)
    .await?
    .rows_affected();

    if affected == 0 {
        return Err(ApiError::NotFound("Archived account"));
    }
    let account = fetch_one(&mut tx, user.id, id).await?;
    tx.commit().await?;
    Ok(Json(account))
}

/// Permanent delete, only when nothing references the account. Refusing rather
/// than cascading means a mis-click cannot erase years of history.
pub async fn destroy(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
) -> ApiResult<Json<serde_json::Value>> {
    let mut tx = state.user_tx(user.id).await?;

    let txn_count: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM transactions
         WHERE user_id = $1 AND (account_id = $2 OR to_account_id = $2)",
    )
    .bind(user.id)
    .bind(id)
    .fetch_one(&mut *tx)
    .await?;

    if txn_count > 0 {
        return Err(ApiError::unprocessable(format!(
            "This account still has {txn_count} transactions. Archive it instead, \
             or delete those transactions first."
        )));
    }

    let affected = sqlx::query("DELETE FROM accounts WHERE id = $1 AND user_id = $2")
        .bind(id)
        .bind(user.id)
        .execute(&mut *tx)
        .await?
        .rows_affected();

    if affected == 0 {
        return Err(ApiError::NotFound("Account"));
    }
    tx.commit().await?;
    Ok(Json(serde_json::json!({ "ok": true })))
}

async fn fetch_one(
    tx: &mut crate::state::Tx,
    user_id: Uuid,
    id: Uuid,
) -> ApiResult<Account> {
    sqlx::query_as::<_, Account>(concat!(
        account_select!(),
        " WHERE a.id = $1 AND a.user_id = $2"
    ))
    .bind(id)
    .bind(user_id)
    .fetch_optional(&mut **tx)
    .await?
    .map(with_cycle_window)
    .ok_or(ApiError::NotFound("Account"))
}

// ------------------------------------------------------------------ groups

#[derive(Debug, Deserialize, Validate)]
#[serde(rename_all = "camelCase")]
pub struct GroupBody {
    #[validate(length(min = 1, max = 80))]
    pub name: String,
    pub description: Option<String>,
    pub color: Option<String>,
    pub icon: Option<String>,
    #[serde(default)]
    pub account_ids: Vec<Uuid>,
}

pub async fn list_groups(
    State(state): State<AppState>,
    user: AuthUser,
) -> ApiResult<Json<Vec<AccountGroup>>> {
    let mut tx = state.user_tx(user.id).await?;
    let rows = sqlx::query_as::<_, AccountGroup>(
        "SELECT g.id, g.name, g.description, g.color, g.icon,
                COALESCE(ARRAY_AGG(m.account_id) FILTER (WHERE m.account_id IS NOT NULL), '{}') AS account_ids,
                COALESCE(SUM(b.current_balance), 0) AS balance
         FROM account_groups g
         LEFT JOIN account_group_members m ON m.group_id = g.id
         LEFT JOIN accounts a ON a.id = m.account_id AND a.archived_at IS NULL
         LEFT JOIN account_balances b ON b.account_id = a.id
         WHERE g.user_id = $1
         GROUP BY g.id
         ORDER BY g.name",
    )
    .bind(user.id)
    .fetch_all(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(Json(rows))
}

pub async fn create_group(
    State(state): State<AppState>,
    user: AuthUser,
    Json(body): Json<GroupBody>,
) -> ApiResult<Json<serde_json::Value>> {
    body.validate()
        .map_err(|e| ApiError::unprocessable(super::first_validation_error(&e)))?;

    let mut tx = state.user_tx(user.id).await?;
    let id: Uuid = sqlx::query_scalar(
        "INSERT INTO account_groups (user_id, name, description, color, icon)
         VALUES ($1,$2,$3,$4,$5) RETURNING id",
    )
    .bind(user.id)
    .bind(body.name.trim())
    .bind(body.description.as_deref())
    .bind(body.color.as_deref())
    .bind(body.icon.as_deref())
    .fetch_one(&mut *tx)
    .await?;

    set_group_members(&mut tx, user.id, id, &body.account_ids).await?;
    tx.commit().await?;

    Ok(Json(serde_json::json!({ "id": id })))
}

pub async fn update_group(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
    Json(body): Json<GroupBody>,
) -> ApiResult<Json<serde_json::Value>> {
    body.validate()
        .map_err(|e| ApiError::unprocessable(super::first_validation_error(&e)))?;

    let mut tx = state.user_tx(user.id).await?;
    let affected = sqlx::query(
        "UPDATE account_groups SET name=$3, description=$4, color=$5, icon=$6
         WHERE id=$1 AND user_id=$2",
    )
    .bind(id)
    .bind(user.id)
    .bind(body.name.trim())
    .bind(body.description.as_deref())
    .bind(body.color.as_deref())
    .bind(body.icon.as_deref())
    .execute(&mut *tx)
    .await?
    .rows_affected();

    if affected == 0 {
        return Err(ApiError::NotFound("Account group"));
    }

    set_group_members(&mut tx, user.id, id, &body.account_ids).await?;
    tx.commit().await?;
    Ok(Json(serde_json::json!({ "ok": true })))
}

pub async fn delete_group(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
) -> ApiResult<Json<serde_json::Value>> {
    let mut tx = state.user_tx(user.id).await?;
    let affected = sqlx::query("DELETE FROM account_groups WHERE id=$1 AND user_id=$2")
        .bind(id)
        .bind(user.id)
        .execute(&mut *tx)
        .await?
        .rows_affected();
    if affected == 0 {
        return Err(ApiError::NotFound("Account group"));
    }
    tx.commit().await?;
    Ok(Json(serde_json::json!({ "ok": true })))
}

/// Membership is replaced wholesale inside the caller's transaction. The
/// `WHERE user_id` guard means another user's account id in the payload is
/// silently dropped rather than linked.
async fn set_group_members(
    tx: &mut crate::state::Tx,
    user_id: Uuid,
    group_id: Uuid,
    account_ids: &[Uuid],
) -> Result<(), sqlx::Error> {
    sqlx::query("DELETE FROM account_group_members WHERE group_id = $1")
        .bind(group_id)
        .execute(&mut **tx)
        .await?;

    if account_ids.is_empty() {
        return Ok(());
    }

    sqlx::query(
        "INSERT INTO account_group_members (group_id, account_id)
         SELECT $1, a.id FROM accounts a
         WHERE a.user_id = $2 AND a.id = ANY($3)
         ON CONFLICT DO NOTHING",
    )
    .bind(group_id)
    .bind(user_id)
    .bind(account_ids)
    .execute(&mut **tx)
    .await?;
    Ok(())
}
