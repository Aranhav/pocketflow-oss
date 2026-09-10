use axum::extract::{Query, State};
use axum::Json;
use chrono::{Datelike, NaiveDate, Utc};
use rust_decimal::Decimal;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::auth::AuthUser;
use crate::error::ApiResult;
use crate::models::Transaction;
use crate::state::AppState;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RangeQuery {
    pub start_date: Option<NaiveDate>,
    pub end_date: Option<NaiveDate>,
    pub period: Option<String>,
    /// "household" combines everyone the caller may see.
    pub scope: Option<String>,
}

impl RangeQuery {
    /// Resolves to an inclusive [start, end] date range.
    fn resolve(&self) -> (NaiveDate, NaiveDate) {
        if let (Some(s), Some(e)) = (self.start_date, self.end_date) {
            return if s <= e { (s, e) } else { (e, s) };
        }
        let today = Utc::now().date_naive();
        match self.period.as_deref().unwrap_or("month") {
            "day" => (today, today),
            "week" => {
                let start = today - chrono::Duration::days(today.weekday().num_days_from_monday() as i64);
                (start, start + chrono::Duration::days(6))
            }
            "year" => (
                NaiveDate::from_ymd_opt(today.year(), 1, 1).unwrap(),
                NaiveDate::from_ymd_opt(today.year(), 12, 31).unwrap(),
            ),
            _ => {
                let start = NaiveDate::from_ymd_opt(today.year(), today.month(), 1).unwrap();
                let end = next_month(start) - chrono::Duration::days(1);
                (start, end)
            }
        }
    }
}

async fn base_currency(tx: &mut crate::state::Tx, user_id: Uuid) -> ApiResult<String> {
    Ok(sqlx::query_scalar::<_, String>(
        "SELECT default_currency FROM user_settings WHERE user_id = $1",
    )
    .bind(user_id)
    .fetch_one(&mut **tx)
    .await?)
}

fn next_month(d: NaiveDate) -> NaiveDate {
    if d.month() == 12 {
        NaiveDate::from_ymd_opt(d.year() + 1, 1, 1).unwrap()
    } else {
        NaiveDate::from_ymd_opt(d.year(), d.month() + 1, 1).unwrap()
    }
}

#[derive(Debug, Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct CategorySlice {
    pub category_id: Option<Uuid>,
    pub category_name: String,
    pub icon: Option<String>,
    pub color: Option<String>,
    #[serde(serialize_with = "crate::money::serde_fixed::serialize")]
    pub amount: Decimal,
    pub transaction_count: i64,
}

#[derive(Debug, Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct TrendPoint {
    pub period: String,
    #[serde(serialize_with = "crate::money::serde_fixed::serialize")]
    pub income: Decimal,
    #[serde(serialize_with = "crate::money::serde_fixed::serialize")]
    pub expenses: Decimal,
}

/// The same window, one period earlier. A number on its own says very little;
/// "spent 12% more than last month" is what people actually act on.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Comparison {
    #[serde(serialize_with = "crate::money::serde_fixed::serialize")]
    pub income: Decimal,
    #[serde(serialize_with = "crate::money::serde_fixed::serialize")]
    pub expenses: Decimal,
    pub start_date: NaiveDate,
    pub end_date: NaiveDate,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Summary {
    #[serde(serialize_with = "crate::money::serde_fixed::serialize")]
    pub net_worth: Decimal,
    #[serde(serialize_with = "crate::money::serde_fixed::serialize")]
    pub assets: Decimal,
    #[serde(serialize_with = "crate::money::serde_fixed::serialize")]
    pub liabilities: Decimal,
    #[serde(serialize_with = "crate::money::serde_fixed::serialize")]
    pub income: Decimal,
    #[serde(serialize_with = "crate::money::serde_fixed::serialize")]
    pub expenses: Decimal,
    #[serde(serialize_with = "crate::money::serde_fixed::serialize")]
    pub net: Decimal,
    pub transaction_count: i64,
}

#[derive(Debug, Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct MemberSlice {
    pub user_id: Uuid,
    pub name: String,
    #[serde(serialize_with = "crate::money::serde_fixed::serialize")]
    pub income: Decimal,
    #[serde(serialize_with = "crate::money::serde_fixed::serialize")]
    pub expenses: Decimal,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Dashboard {
    pub start_date: NaiveDate,
    pub end_date: NaiveDate,
    /// Every figure below is expressed in this currency.
    pub base_currency: String,
    pub summary: Summary,
    pub recent_transactions: Vec<Transaction>,
    pub expense_by_category: Vec<CategorySlice>,
    pub trend: Vec<TrendPoint>,
    /// Populated only in a household view.
    pub by_member: Vec<MemberSlice>,
    pub previous: Comparison,
    /// Net worth day by day, for the sparkline on the headline figure.
    pub net_worth_trend: Vec<BalancePoint>,
}

pub async fn dashboard(
    State(state): State<AppState>,
    user: AuthUser,
    Query(q): Query<RangeQuery>,
) -> ApiResult<Json<Dashboard>> {
    let (start, end) = q.resolve();
    let scope = crate::state::Scope::from_param(q.scope.as_deref());
    let mut tx = state.scoped_tx(user.id, scope).await?;

    // Under household scope the row-level policies decide who is visible, so
    // the queries stop pinning a single owner and let the database answer.
    let owner: Option<Uuid> = match scope {
        crate::state::Scope::Household => None,
        crate::state::Scope::Own => Some(user.id),
    };

    // Credit cards and loans count against net worth rather than towards it.
    let base = base_currency(&mut tx, user.id).await?;

    // Balances live in each account's own currency, so they are converted to
    // the base currency before being added up. COALESCE(...,0) on the
    // conversion keeps an account with no known rate out of the total rather
    // than turning the whole sum into NULL.
    let (assets, liabilities): (Decimal, Decimal) = sqlx::query_as(
        "SELECT
            COALESCE(SUM(COALESCE(fx_convert(b.current_balance, a.currency, $2, CURRENT_DATE), 0))
                     FILTER (WHERE a.kind NOT IN ('credit_card','loan')), 0),
            COALESCE(-SUM(COALESCE(fx_convert(b.current_balance, a.currency, $2, CURRENT_DATE), 0))
                     FILTER (WHERE a.kind IN ('credit_card','loan')), 0)
         FROM accounts a
         JOIN account_balances b ON b.account_id = a.id
         WHERE ($1::uuid IS NULL OR a.user_id = $1) AND a.archived_at IS NULL",
    )
    .bind(owner)
    .bind(&base)
    .fetch_one(&mut *tx)
    .await?;

    // Transfers are excluded: moving your own money is neither income nor spend.
    let (income, expenses, count): (Decimal, Decimal, i64) = sqlx::query_as(
        "SELECT
            COALESCE(SUM(COALESCE(fx_convert(amount, currency, $4, occurred_on), amount))
                     FILTER (WHERE kind = 'income'), 0),
            COALESCE(SUM(COALESCE(fx_convert(amount, currency, $4, occurred_on), amount))
                     FILTER (WHERE kind = 'expense'), 0),
            COUNT(*)
         FROM transactions
         WHERE ($1::uuid IS NULL OR user_id = $1)
           AND occurred_on BETWEEN $2 AND $3 AND kind <> 'transfer'",
    )
    .bind(owner)
    .bind(start)
    .bind(end)
    .bind(&base)
    .fetch_one(&mut *tx)
    .await?;

    let recent = sqlx::query_as::<_, Transaction>(concat!(
        crate::txn_select!(),
        " WHERE ($1::uuid IS NULL OR t.user_id = $1)
          ORDER BY t.occurred_on DESC, t.occurred_time DESC NULLS LAST, t.created_at DESC LIMIT 8"
    ))
    .bind(owner)
    .fetch_all(&mut *tx)
    .await?;

    // The immediately preceding window of the same length.
    let span = (end - start).num_days() + 1;
    let prev_end = start - chrono::Duration::days(1);
    let prev_start = prev_end - chrono::Duration::days(span - 1);
    let (prev_income, prev_expenses): (Decimal, Decimal) = sqlx::query_as(
        "SELECT
            COALESCE(SUM(COALESCE(fx_convert(amount, currency, $4, occurred_on), amount))
                     FILTER (WHERE kind = 'income'), 0),
            COALESCE(SUM(COALESCE(fx_convert(amount, currency, $4, occurred_on), amount))
                     FILTER (WHERE kind = 'expense'), 0)
         FROM transactions
         WHERE ($1::uuid IS NULL OR user_id = $1)
           AND occurred_on BETWEEN $2 AND $3 AND kind <> 'transfer'",
    )
    .bind(owner)
    .bind(prev_start)
    .bind(prev_end)
    .bind(&base)
    .fetch_one(&mut *tx)
    .await?;

    let net_worth_trend = balance_series(&mut tx, owner, 90, None).await?;

    let expense_by_category =
        category_breakdown(&mut tx, owner, start, end, &base, "expense").await?;
    // Twelve months, so the dashboard's bar chart covers a full year.
    let trend = monthly_trend(&mut tx, owner, 12, &base).await?;

    // Who contributed what, so a combined view is more than one big number.
    let by_member = if scope == crate::state::Scope::Household {
        sqlx::query_as::<_, MemberSlice>(
            "SELECT u.id AS user_id, u.name,
                    COALESCE(SUM(COALESCE(fx_convert(t.amount, t.currency, $3, t.occurred_on), t.amount))
                             FILTER (WHERE t.kind = 'income'), 0) AS income,
                    COALESCE(SUM(COALESCE(fx_convert(t.amount, t.currency, $3, t.occurred_on), t.amount))
                             FILTER (WHERE t.kind = 'expense'), 0) AS expenses
             FROM users u
             LEFT JOIN transactions t
                    ON t.user_id = u.id
                   AND t.kind <> 'transfer'
                   AND t.occurred_on BETWEEN $1 AND $2
             GROUP BY u.id, u.name
             ORDER BY expenses DESC",
        )
        .bind(start)
        .bind(end)
        .bind(&base)
        .fetch_all(&mut *tx)
        .await?
    } else {
        Vec::new()
    };

    tx.commit().await?;

    Ok(Json(Dashboard {
        start_date: start,
        end_date: end,
        base_currency: base,
        summary: Summary {
            net_worth: assets - liabilities,
            assets,
            liabilities,
            income,
            expenses,
            net: income - expenses,
            transaction_count: count,
        },
        recent_transactions: recent,
        expense_by_category,
        trend,
        by_member,
        previous: Comparison {
            income: prev_income,
            expenses: prev_expenses,
            start_date: prev_start,
            end_date: prev_end,
        },
        net_worth_trend,
    }))
}

pub async fn expense_by_category(
    State(state): State<AppState>,
    user: AuthUser,
    Query(q): Query<RangeQuery>,
) -> ApiResult<Json<Vec<CategorySlice>>> {
    by_category(state, user, q, "expense").await
}

/// Where the money came from, as the mirror of expense-by-category: the same
/// range parameters, the same top-level rollup, the same colours carried
/// through so a donut and its list agree.
pub async fn income_by_category(
    State(state): State<AppState>,
    user: AuthUser,
    Query(q): Query<RangeQuery>,
) -> ApiResult<Json<Vec<CategorySlice>>> {
    by_category(state, user, q, "income").await
}

async fn by_category(
    state: AppState,
    user: AuthUser,
    q: RangeQuery,
    kind: &str,
) -> ApiResult<Json<Vec<CategorySlice>>> {
    let (start, end) = q.resolve();
    let scope = crate::state::Scope::from_param(q.scope.as_deref());
    let mut tx = state.scoped_tx(user.id, scope).await?;
    // Under household scope the row-level policies decide who is visible, so
    // the query stops pinning a single owner and lets the database answer.
    let owner: Option<Uuid> = match scope {
        crate::state::Scope::Household => None,
        crate::state::Scope::Own => Some(user.id),
    };
    let base = base_currency(&mut tx, user.id).await?;
    let rows = category_breakdown(&mut tx, owner, start, end, &base, kind).await?;
    tx.commit().await?;
    Ok(Json(rows))
}

/// Money rolls up into the top-level category so the chart has a readable
/// number of slices; subcategory detail is available on the category screen.
///
/// `kind` is "expense" or "income" -- the two breakdowns differ by nothing
/// else, so they share one query rather than drifting apart in two.
async fn category_breakdown(
    tx: &mut crate::state::Tx,
    owner: Option<Uuid>,
    start: NaiveDate,
    end: NaiveDate,
    base: &str,
    kind: &str,
) -> ApiResult<Vec<CategorySlice>> {
    // Categories belong to individual people, so a household has one
    // "Food & Drink" per member. Grouping by id in a combined view would list
    // the same category several times; grouping by name merges them into the
    // single line a family actually wants to read.
    //
    // A personal view still groups by id, so two categories that happen to
    // share a name stay distinct.
    let merge_by_name = owner.is_none();

    let rows = sqlx::query_as::<_, CategorySlice>(
        // The grouping key is chosen inside the query: the category id in a
        // personal view, NULL in a combined one. Postgres has no MIN(uuid), so
        // it has to be a GROUP BY column rather than an aggregate.
        "WITH rolled AS (
             SELECT COALESCE(top.id, c.id) AS category_id,
                    COALESCE(top.name, c.name, 'Uncategorised') AS category_name,
                    COALESCE(top.icon, c.icon) AS icon,
                    COALESCE(top.color, c.color) AS color,
                    COALESCE(fx_convert(t.amount, t.currency, $4, t.occurred_on), t.amount) AS amount
             FROM transactions t
             LEFT JOIN categories c ON c.id = t.category_id
             LEFT JOIN categories top ON top.id = c.parent_id
             WHERE ($1::uuid IS NULL OR t.user_id = $1)
               AND t.kind = $6::txn_kind
               AND t.occurred_on BETWEEN $2 AND $3
         ),
         keyed AS (
             SELECT CASE WHEN $5 THEN NULL ELSE category_id END AS group_id,
                    category_name, icon, color, amount
             FROM rolled
         )
         SELECT group_id AS category_id,
                category_name,
                MIN(icon) AS icon,
                MIN(color) AS color,
                SUM(amount) AS amount,
                COUNT(*) AS transaction_count
         FROM keyed
         GROUP BY group_id, category_name
         ORDER BY amount DESC",
    )
    .bind(owner)
    .bind(start)
    .bind(end)
    .bind(base)
    .bind(merge_by_name)
    .bind(kind)
    .fetch_all(&mut **tx)
    .await?;
    Ok(rows)
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TrendQuery {
    pub months: Option<i32>,
}

pub async fn income_vs_expense(
    State(state): State<AppState>,
    user: AuthUser,
    Query(q): Query<TrendQuery>,
) -> ApiResult<Json<Vec<TrendPoint>>> {
    let months = q.months.unwrap_or(6).clamp(1, 36);
    let mut tx = state.user_tx(user.id).await?;
    let base = base_currency(&mut tx, user.id).await?;
    let rows = monthly_trend(&mut tx, Some(user.id), months, &base).await?;
    tx.commit().await?;
    Ok(Json(rows))
}

/// One query with a generated month series, so empty months still appear and
/// the database is not hit once per month the way the legacy loop did.
async fn monthly_trend(
    tx: &mut crate::state::Tx,
    owner: Option<Uuid>,
    months: i32,
    base: &str,
) -> ApiResult<Vec<TrendPoint>> {
    let rows = sqlx::query_as::<_, TrendPoint>(
        "WITH months AS (
            SELECT generate_series(
                date_trunc('month', CURRENT_DATE) - make_interval(months => $2 - 1),
                date_trunc('month', CURRENT_DATE),
                '1 month'
            )::date AS month_start
         )
         SELECT to_char(m.month_start, 'YYYY-MM') AS period,
                COALESCE(SUM(COALESCE(fx_convert(t.amount, t.currency, $3, t.occurred_on), t.amount))
                         FILTER (WHERE t.kind = 'income'), 0) AS income,
                COALESCE(SUM(COALESCE(fx_convert(t.amount, t.currency, $3, t.occurred_on), t.amount))
                         FILTER (WHERE t.kind = 'expense'), 0) AS expenses
         FROM months m
         LEFT JOIN transactions t
                ON ($1::uuid IS NULL OR t.user_id = $1)
               AND t.kind <> 'transfer'
               AND t.occurred_on >= m.month_start
               AND t.occurred_on < (m.month_start + INTERVAL '1 month')::date
         GROUP BY m.month_start
         ORDER BY m.month_start",
    )
    .bind(owner)
    .bind(months)
    .bind(base)
    .fetch_all(&mut **tx)
    .await?;
    Ok(rows)
}

#[derive(Debug, Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct BalancePoint {
    pub day: NaiveDate,
    #[serde(serialize_with = "crate::money::serde_fixed::serialize")]
    pub balance: Decimal,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HistoryQuery {
    pub days: Option<i32>,
    pub account_id: Option<Uuid>,
}

/// Running balance by day, computed as a window function over the ledger
/// instead of the legacy O(days x accounts x transactions) nested loop.
pub async fn balance_history(
    State(state): State<AppState>,
    user: AuthUser,
    Query(q): Query<HistoryQuery>,
) -> ApiResult<Json<Vec<BalancePoint>>> {
    let days = q.days.unwrap_or(30).clamp(1, 365);
    let mut tx = state.user_tx(user.id).await?;
    let rows = balance_series(&mut tx, Some(user.id), days, q.account_id).await?;
    tx.commit().await?;
    Ok(Json(rows))
}

/// Running balance by day, as a window over the ledger rather than the
/// O(days x accounts x transactions) nested loop this replaced.
async fn balance_series(
    tx: &mut crate::state::Tx,
    owner: Option<Uuid>,
    days: i32,
    account_id: Option<Uuid>,
) -> ApiResult<Vec<BalancePoint>> {
    let rows = sqlx::query_as::<_, BalancePoint>(
        "WITH scope AS (
            SELECT a.id, a.opening_balance
            FROM accounts a
            WHERE ($1::uuid IS NULL OR a.user_id = $1) AND a.archived_at IS NULL
              AND ($3::uuid IS NULL OR a.id = $3)
         ),
         opening AS (SELECT COALESCE(SUM(opening_balance), 0) AS total FROM scope),
         days AS (
            SELECT generate_series(CURRENT_DATE - make_interval(days => $2 - 1),
                                   CURRENT_DATE, '1 day')::date AS day
         ),
         moves AS (
            SELECT l.occurred_on, SUM(l.delta) AS delta
            FROM account_ledger l
            JOIN scope s ON s.id = l.account_id
            GROUP BY l.occurred_on
         )
         SELECT d.day,
                (SELECT total FROM opening)
                  + COALESCE((SELECT SUM(m.delta) FROM moves m WHERE m.occurred_on <= d.day), 0)
                AS balance
         FROM days d
         ORDER BY d.day",
    )
    .bind(owner)
    .bind(days)
    .bind(account_id)
    .fetch_all(&mut **tx)
    .await?;
    Ok(rows)
}
