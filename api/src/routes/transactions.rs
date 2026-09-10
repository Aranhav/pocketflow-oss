use axum::extract::{Path, Query, State};
use axum::Json;
use chrono::NaiveDate;
use rust_decimal::Decimal;
use serde::{Deserialize, Serialize};
use uuid::Uuid;
use validator::Validate;

use crate::auth::AuthUser;
use crate::error::{ApiError, ApiResult};
use crate::models::{Paginated, Transaction, TxnKind};
use crate::state::AppState;

/// Shared as an exported macro so callers (including the reports module) can
/// `concat!` onto it and keep the final query a `&'static str`.
#[macro_export]
macro_rules! txn_select {
    () => { "
    SELECT t.id, t.account_id, a.name AS account_name,
           t.to_account_id, ta.name AS to_account_name,
           t.kind, t.amount, t.currency, t.occurred_on, t.occurred_time,
           t.category_id, c.name AS category_name, c.icon AS category_icon,
           c.color AS category_color, pc.name AS parent_category_name,
           pc.color AS parent_category_color,
           t.payee, t.notes, t.receipt_url, t.recurring_id,
           t.user_id AS owner_id, owner.name AS owner_name,
           t.created_at, t.updated_at, t.version
    FROM transactions t
    JOIN accounts a ON a.id = t.account_id
    LEFT JOIN accounts ta ON ta.id = t.to_account_id
    LEFT JOIN categories c ON c.id = t.category_id
    LEFT JOIN categories pc ON pc.id = c.parent_id
    JOIN users owner ON owner.id = t.user_id
" };
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ListQuery {
    pub account_id: Option<Uuid>,
    pub category_id: Option<Uuid>,
    pub kind: Option<TxnKind>,
    pub start_date: Option<NaiveDate>,
    pub end_date: Option<NaiveDate>,
    pub search: Option<String>,
    pub limit: Option<i64>,
    pub offset: Option<i64>,
    /// "household" widens the list to everyone the caller may see. Anything
    /// else -- including omitting it -- keeps the list personal.
    pub scope: Option<String>,
}

pub async fn list(
    State(state): State<AppState>,
    user: AuthUser,
    Query(q): Query<ListQuery>,
) -> ApiResult<Json<Paginated<Transaction>>> {
    let limit = q.limit.unwrap_or(50).clamp(1, 200);
    let offset = q.offset.unwrap_or(0).max(0);
    // In household scope the row-level policy already limits what is visible,
    // so the query stops pinning a single owner and lets the database decide.
    let scope = crate::state::Scope::from_param(q.scope.as_deref());
    let owner_filter = match scope {
        crate::state::Scope::Household => None,
        crate::state::Scope::Own => Some(user.id),
    };

    let search = q
        .search
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| format!("%{s}%"));

    // Filtering, sorting, searching and counting all happen in SQL. The legacy
    // handler pulled every transaction into memory, sliced the page, and only
    // then applied the search -- so search never saw past the first page and
    // `total` reported the page size.
    macro_rules! filter {
        () => { "
        WHERE ($1::uuid IS NULL OR t.user_id = $1)
          AND ($2::uuid IS NULL OR t.account_id = $2 OR t.to_account_id = $2)
          AND ($3::uuid IS NULL OR t.category_id = $3 OR c.parent_id = $3)
          AND ($4::txn_kind IS NULL OR t.kind = $4)
          AND ($5::date IS NULL OR t.occurred_on >= $5)
          AND ($6::date IS NULL OR t.occurred_on <= $6)
          AND ($7::text IS NULL OR t.payee ILIKE $7 OR t.notes ILIKE $7)
    " };
    }

    let mut tx = state
        .scoped_tx(user.id, crate::state::Scope::from_param(q.scope.as_deref()))
        .await?;
    let items = sqlx::query_as::<_, Transaction>(concat!(
        txn_select!(), filter!(),
        " ORDER BY t.occurred_on DESC, t.occurred_time DESC NULLS LAST, t.created_at DESC LIMIT $8 OFFSET $9"
    ))
    .bind(owner_filter)
    .bind(q.account_id)
    .bind(q.category_id)
    .bind(q.kind)
    .bind(q.start_date)
    .bind(q.end_date)
    .bind(search.as_deref())
    .bind(limit)
    .bind(offset)
    .fetch_all(&mut *tx)
    .await?;

    let total: i64 = sqlx::query_scalar(concat!(
        "SELECT COUNT(*) FROM transactions t LEFT JOIN categories c ON c.id = t.category_id ",
        filter!()
    ))
    .bind(owner_filter)
    .bind(q.account_id)
    .bind(q.category_id)
    .bind(q.kind)
    .bind(q.start_date)
    .bind(q.end_date)
    .bind(search.as_deref())
    .fetch_one(&mut *tx)
    .await?;

    tx.commit().await?;
    Ok(Json(Paginated { items, total, limit, offset }))
}

#[derive(Debug, Deserialize, Validate)]
#[serde(rename_all = "camelCase")]
pub struct TxnBody {
    pub account_id: Uuid,
    pub to_account_id: Option<Uuid>,
    pub kind: TxnKind,
    pub amount: Decimal,
    pub occurred_on: NaiveDate,
    pub occurred_time: Option<chrono::NaiveTime>,
    pub category_id: Option<Uuid>,
    #[validate(length(max = 120))]
    pub payee: Option<String>,
    #[validate(length(max = 2000))]
    pub notes: Option<String>,
    pub receipt_url: Option<String>,
    /// A id the client made up before sending, so a write that is retried --
    /// after a dropped connection, or when a queued offline entry finally goes
    /// out -- lands once rather than twice. Anything without one is treated as
    /// a fresh entry, which is what a typed-in transaction is.
    #[validate(length(max = 64))]
    pub client_ref: Option<String>,
    /// The version this edit was composed against. Sent on an update so a
    /// write built on a stale copy is refused instead of quietly winning.
    /// Absent means "no opinion", which is what an import or a script wants.
    pub version: Option<i32>,
}

impl TxnBody {
    fn check(&self) -> ApiResult<()> {
        self.validate()
            .map_err(|e| ApiError::unprocessable(super::first_validation_error(&e)))?;
        if self.amount <= Decimal::ZERO {
            return Err(ApiError::unprocessable("Amount must be greater than zero"));
        }
        match self.kind {
            TxnKind::Transfer => {
                let to = self
                    .to_account_id
                    .ok_or_else(|| ApiError::unprocessable("Choose an account to transfer to"))?;
                if to == self.account_id {
                    return Err(ApiError::unprocessable(
                        "Choose two different accounts for a transfer",
                    ));
                }
            }
            _ => {
                if self.category_id.is_none() {
                    return Err(ApiError::unprocessable("Choose a category"));
                }
            }
        }
        Ok(())
    }

    /// Transfers never carry a category, whatever the client sends.
    fn effective_category(&self) -> Option<Uuid> {
        match self.kind {
            TxnKind::Transfer => None,
            _ => self.category_id,
        }
    }

    fn effective_to_account(&self) -> Option<Uuid> {
        match self.kind {
            TxnKind::Transfer => self.to_account_id,
            _ => None,
        }
    }
}

pub async fn create(
    State(state): State<AppState>,
    user: AuthUser,
    Json(body): Json<TxnBody>,
) -> ApiResult<Json<Transaction>> {
    body.check()?;
    let mut tx = state.user_tx(user.id).await?;
    ensure_owned(&mut tx, user.id, &body).await?;

    let currency: String = sqlx::query_scalar(
        "SELECT currency FROM accounts WHERE id = $1 AND user_id = $2",
    )
    .bind(body.account_id)
    .bind(user.id)
    .fetch_optional(&mut *tx)
    .await?
    .ok_or(ApiError::NotFound("Account"))?;

    // Namespaced so a client id can never collide with the reference an
    // importer stores against the same column.
    let external_ref = clean(body.client_ref.as_deref()).map(|r| format!("c:{r}"));

    // DO NOTHING rather than an error: replaying a write that already landed
    // should be a no-op, not a failure the user has to interpret.
    let inserted: Option<Uuid> = sqlx::query_scalar(
        "INSERT INTO transactions
            (user_id, account_id, to_account_id, kind, amount, currency,
             occurred_on, occurred_time, category_id, payee, notes, receipt_url,
             external_ref)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
         ON CONFLICT (user_id, external_ref) WHERE external_ref IS NOT NULL
         DO NOTHING
         RETURNING id",
    )
    .bind(user.id)
    .bind(body.account_id)
    .bind(body.effective_to_account())
    .bind(body.kind)
    .bind(crate::money::normalize(body.amount))
    .bind(&currency)
    .bind(body.occurred_on)
    .bind(body.occurred_time)
    .bind(body.effective_category())
    .bind(clean(body.payee.as_deref()))
    .bind(clean(body.notes.as_deref()))
    .bind(clean(body.receipt_url.as_deref()))
    .bind(external_ref.as_deref())
    .fetch_optional(&mut *tx)
    .await?;

    let id = match inserted {
        Some(id) => id,
        // The row was already here, so hand back the one that landed first.
        None => sqlx::query_scalar::<_, Uuid>(
            "SELECT id FROM transactions WHERE user_id = $1 AND external_ref = $2",
        )
        .bind(user.id)
        .bind(external_ref.as_deref())
        .fetch_optional(&mut *tx)
        .await?
        .ok_or(ApiError::NotFound("Transaction"))?,
    };

    let created = fetch_one(&mut tx, user.id, id).await?;
    tx.commit().await?;
    Ok(Json(created))
}

pub async fn update(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
    Json(body): Json<TxnBody>,
) -> ApiResult<Json<Transaction>> {
    body.check()?;
    let mut tx = state.user_tx(user.id).await?;
    ensure_owned(&mut tx, user.id, &body).await?;

    // The whole row is replaced. Because balances are derived from the ledger
    // rather than incrementally patched, changing an amount, a type, or the
    // account cannot leave a balance stranded -- which is exactly what the
    // legacy incremental `FieldValue.increment` path did.
    let affected = sqlx::query(
        "UPDATE transactions SET
            account_id    = $3,
            to_account_id = $4,
            kind          = $5,
            amount        = $6,
            occurred_on   = $7,
            occurred_time = $8,
            category_id   = $9,
            payee         = $10,
            notes         = $11,
            receipt_url   = $12,
            version       = version + 1
         WHERE id = $1 AND user_id = $2
           AND ($13::int IS NULL OR version = $13)",
    )
    .bind(id)
    .bind(user.id)
    .bind(body.account_id)
    .bind(body.effective_to_account())
    .bind(body.kind)
    .bind(crate::money::normalize(body.amount))
    .bind(body.occurred_on)
    .bind(body.occurred_time)
    .bind(body.effective_category())
    .bind(clean(body.payee.as_deref()))
    .bind(clean(body.notes.as_deref()))
    .bind(clean(body.receipt_url.as_deref()))
    .bind(body.version)
    .execute(&mut *tx)
    .await?
    .rows_affected();

    if affected == 0 {
        // Nothing matched. Either the row is gone, or it moved on since this
        // edit was composed -- and those deserve different answers, so look.
        return Err(match fetch_one(&mut tx, user.id, id).await {
            Ok(current) if body.version.is_some() => ApiError::conflict("transaction", &current),
            _ => ApiError::NotFound("Transaction"),
        });
    }
    let updated = fetch_one(&mut tx, user.id, id).await?;
    tx.commit().await?;
    Ok(Json(updated))
}

pub async fn remove(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
) -> ApiResult<Json<serde_json::Value>> {
    let mut tx = state.user_tx(user.id).await?;
    let affected = sqlx::query("DELETE FROM transactions WHERE id = $1 AND user_id = $2")
        .bind(id)
        .bind(user.id)
        .execute(&mut *tx)
        .await?
        .rows_affected();
    if affected == 0 {
        return Err(ApiError::NotFound("Transaction"));
    }
    tx.commit().await?;
    Ok(Json(serde_json::json!({ "ok": true })))
}

pub async fn get(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
) -> ApiResult<Json<Transaction>> {
    let mut tx = state.user_tx(user.id).await?;
    let found = fetch_one(&mut tx, user.id, id).await?;
    tx.commit().await?;
    Ok(Json(found))
}

async fn fetch_one(
    tx: &mut crate::state::Tx,
    user_id: Uuid,
    id: Uuid,
) -> ApiResult<Transaction> {
    sqlx::query_as::<_, Transaction>(concat!(
        txn_select!(),
        " WHERE t.id = $1 AND t.user_id = $2"
    ))
        .bind(id)
        .bind(user_id)
        .fetch_optional(&mut **tx)
        .await?
        .ok_or(ApiError::NotFound("Transaction"))
}

/// Verifies every referenced account and category belongs to the caller, so a
/// crafted payload cannot attach a transaction to someone else's account.
async fn ensure_owned(
    tx: &mut crate::state::Tx,
    user_id: Uuid,
    body: &TxnBody,
) -> ApiResult<()> {
    let mut account_ids = vec![body.account_id];
    if let Some(to) = body.effective_to_account() {
        account_ids.push(to);
    }

    let owned: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM accounts WHERE user_id = $1 AND id = ANY($2) AND archived_at IS NULL",
    )
    .bind(user_id)
    .bind(&account_ids)
    .fetch_one(&mut **tx)
    .await?;

    if owned as usize != account_ids.len() {
        return Err(ApiError::NotFound("Account"));
    }

    if let Some(category_id) = body.effective_category() {
        let exists: bool = sqlx::query_scalar(
            "SELECT EXISTS(SELECT 1 FROM categories WHERE id = $1 AND user_id = $2)",
        )
        .bind(category_id)
        .bind(user_id)
        .fetch_one(&mut **tx)
        .await?;
        if !exists {
            return Err(ApiError::NotFound("Category"));
        }
    }
    Ok(())
}

fn clean(value: Option<&str>) -> Option<String> {
    value
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
}

#[derive(Debug, Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct PayeeSuggestion {
    pub payee: String,
    pub uses: i64,
    /// What this payee was last filed under, so picking it can fill the rest in.
    pub category_id: Option<Uuid>,
    pub account_id: Option<Uuid>,
    pub kind: TxnKind,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PayeeQuery {
    pub q: Option<String>,
    pub limit: Option<i64>,
    /// The entry being typed, so the answer can be about *this* entry rather
    /// than about the ledger in general. All three are optional.
    pub account_id: Option<Uuid>,
    pub category_id: Option<Uuid>,
    pub kind: Option<TxnKind>,
}

/// Payees this user has typed before, the ones that fit the entry first.
///
/// Ranked in three bands: payees used with both the account and the category
/// currently chosen, then with one of them, then everything else by how often
/// it has been used. The bands order the list rather than filtering it, so an
/// account or category with no history behind it still offers the overall
/// favourites instead of nothing at all.
///
/// Each one carries the category and account it was last filed under, because
/// the point of a suggestion is not saving eight keystrokes -- it is not having
/// to pick the category and account again for a shop you visit every week.
pub async fn payees(
    State(state): State<AppState>,
    user: AuthUser,
    Query(q): Query<PayeeQuery>,
) -> ApiResult<Json<Vec<PayeeSuggestion>>> {
    let limit = q.limit.unwrap_or(8).clamp(1, 50);
    let needle = q
        .q
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| format!("%{s}%"));

    let mut tx = state.user_tx(user.id).await?;
    let rows = sqlx::query_as::<_, PayeeSuggestion>(
        "SELECT payee,
                COUNT(*) AS uses,
                (array_agg(category_id ORDER BY occurred_on DESC, created_at DESC))[1] AS category_id,
                (array_agg(account_id  ORDER BY occurred_on DESC, created_at DESC))[1] AS account_id,
                (array_agg(kind        ORDER BY occurred_on DESC, created_at DESC))[1] AS kind,
                -- 0 = used with this account *and* this category, 1 = one of
                -- the two, 2 = neither. MIN, so a single matching entry lifts
                -- the payee: a shop fits the account you last paid it from even
                -- if you have also paid it from another.
                MIN(CASE
                      WHEN $4::uuid IS NOT NULL AND account_id = $4
                       AND $5::uuid IS NOT NULL AND category_id = $5 THEN 0
                      WHEN ($4::uuid IS NOT NULL AND account_id = $4)
                        OR ($5::uuid IS NOT NULL AND category_id = $5) THEN 1
                      ELSE 2
                    END) AS fit
         FROM transactions
         WHERE user_id = $1
           AND payee IS NOT NULL AND btrim(payee) <> ''
           AND ($2::text IS NULL OR payee ILIKE $2)
           -- Kind is a filter rather than a band: a salary is never a useful
           -- suggestion while an expense is being typed.
           AND ($6::txn_kind IS NULL OR kind = $6)
         GROUP BY payee
         ORDER BY fit, COUNT(*) DESC, MAX(occurred_on) DESC
         LIMIT $3",
    )
    .bind(user.id)
    .bind(needle.as_deref())
    .bind(limit)
    .bind(q.account_id)
    .bind(q.category_id)
    .bind(q.kind)
    .fetch_all(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(Json(rows))
}
