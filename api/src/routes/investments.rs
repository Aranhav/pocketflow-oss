use axum::extract::{Path, State};
use axum::Json;
use chrono::{Datelike, NaiveDate, Utc};
use rust_decimal::Decimal;
use serde::{Deserialize, Serialize};
use uuid::Uuid;
use validator::Validate;

use crate::auth::AuthUser;
use crate::error::{ApiError, ApiResult};
use crate::finance;
use crate::models::{CompoundingFreq, Investment, InvestmentKind, InvestmentRow};
use crate::state::AppState;

macro_rules! investment_select {
    () => { "
    SELECT i.id, i.account_id, a.name AS account_name, i.name, i.kind, i.currency,
           i.principal, i.monthly_contribution, i.rate_percent, i.compounding,
           i.start_date, i.maturity_date, i.current_value_override, i.notes, i.archived_at, i.version
    FROM investments i
    LEFT JOIN accounts a ON a.id = i.account_id
" };
}

/// Whole months between two dates, not counting a partial final month --
/// an instalment that has not been paid yet must not appear as invested.
fn months_between(from: NaiveDate, to: NaiveDate) -> i64 {
    if to <= from {
        return 0;
    }
    let mut months = (to.year() - from.year()) as i64 * 12 + (to.month() as i64 - from.month() as i64);
    if to.day() < from.day() {
        months -= 1;
    }
    months.max(0)
}

fn years_between(from: NaiveDate, to: NaiveDate) -> Decimal {
    if to <= from {
        return Decimal::ZERO;
    }
    Decimal::from((to - from).num_days()) / Decimal::from(365)
}

/// Projects an investment's worth from its terms.
///
/// Deposits and plans are computed; market-linked holdings use the value the
/// user stated, because there is no formula that knows what a stock is worth.
pub fn project(row: &InvestmentRow, today: NaiveDate) -> Investment {
    let elapsed_years = years_between(row.start_date, today);
    let elapsed_months = months_between(row.start_date, today);

    // Growth stops at maturity -- a matured FD does not keep compounding.
    let effective_today = match row.maturity_date {
        Some(m) if today > m => m,
        _ => today,
    };
    let grown_years = years_between(row.start_date, effective_today);
    let grown_months = months_between(row.start_date, effective_today);

    let recurring = row.kind.is_recurring() || row.monthly_contribution > Decimal::ZERO;

    let invested = if recurring {
        row.principal + row.monthly_contribution * Decimal::from(elapsed_months)
    } else {
        row.principal
    };

    let is_manual = !row.kind.is_formula_driven() || row.current_value_override.is_some();

    let current_value = match row.current_value_override {
        Some(v) => v,
        None if !row.kind.is_formula_driven() => invested,
        None => {
            let lump = finance::future_value_lumpsum(
                row.principal, row.rate_percent, grown_years, row.compounding,
            );
            let stream = finance::future_value_recurring(
                row.monthly_contribution, row.rate_percent, grown_months,
            );
            lump + stream
        }
    };

    let maturity_value = row.maturity_date.map(|m| {
        let total_years = years_between(row.start_date, m);
        let total_months = months_between(row.start_date, m);
        finance::future_value_lumpsum(row.principal, row.rate_percent, total_years, row.compounding)
            + finance::future_value_recurring(row.monthly_contribution, row.rate_percent, total_months)
    });

    let gain = current_value - invested;
    let gain_percent = if invested > Decimal::ZERO {
        Some((gain / invested * Decimal::ONE_HUNDRED).round_dp(2))
    } else {
        None
    };

    // A lump sum has one CAGR; a contribution stream does not, so it is left
    // blank rather than quoting a figure that means nothing.
    let annualised_percent = if recurring {
        None
    } else {
        finance::cagr(invested, current_value, elapsed_years)
    };

    Investment {
        id: row.id,
        account_id: row.account_id,
        account_name: row.account_name.clone(),
        name: row.name.clone(),
        kind: row.kind,
        currency: row.currency.clone(),
        principal: row.principal,
        monthly_contribution: row.monthly_contribution,
        rate_percent: row.rate_percent,
        compounding: row.compounding,
        start_date: row.start_date,
        maturity_date: row.maturity_date,
        notes: row.notes.clone(),
        archived_at: row.archived_at,
        invested,
        current_value,
        maturity_value,
        gain,
        gain_percent,
        annualised_percent,
        is_manual_value: is_manual,
        days_to_maturity: row.maturity_date.map(|m| (m - today).num_days()),
        base_current_value: None,
        version: row.version,
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InvestmentSummary {
    #[serde(serialize_with = "crate::money::serde_fixed::serialize")]
    pub invested: Decimal,
    #[serde(serialize_with = "crate::money::serde_fixed::serialize")]
    pub current_value: Decimal,
    #[serde(serialize_with = "crate::money::serde_fixed::serialize")]
    pub gain: Decimal,
    pub gain_percent: Option<Decimal>,
    pub base_currency: String,
    pub count: usize,
    /// Currencies we could not convert, so the total is honest about gaps.
    pub unconverted: Vec<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InvestmentList {
    pub items: Vec<Investment>,
    pub summary: InvestmentSummary,
}

pub async fn list(
    State(state): State<AppState>,
    user: AuthUser,
) -> ApiResult<Json<InvestmentList>> {
    let today = Utc::now().date_naive();
    let mut tx = state.user_tx(user.id).await?;

    let rows = sqlx::query_as::<_, InvestmentRow>(concat!(
        investment_select!(),
        " WHERE i.user_id = $1 AND i.archived_at IS NULL ORDER BY i.start_date DESC"
    ))
    .bind(user.id)
    .fetch_all(&mut *tx)
    .await?;

    let base: String = sqlx::query_scalar(
        "SELECT default_currency FROM user_settings WHERE user_id = $1",
    )
    .bind(user.id)
    .fetch_one(&mut *tx)
    .await?;

    let mut items: Vec<Investment> = rows.iter().map(|r| project(r, today)).collect();

    // Totals only make sense in one currency, so each holding is converted
    // before being added up.
    let mut invested = Decimal::ZERO;
    let mut current = Decimal::ZERO;
    let mut unconverted: Vec<String> = Vec::new();

    for item in &mut items {
        let (conv_invested, conv_current): (Option<Decimal>, Option<Decimal>) = sqlx::query_as(
            "SELECT fx_convert($1, $2, $3, CURRENT_DATE), fx_convert($4, $2, $3, CURRENT_DATE)",
        )
        .bind(item.invested)
        .bind(&item.currency)
        .bind(&base)
        .bind(item.current_value)
        .fetch_one(&mut *tx)
        .await?;

        item.base_current_value = conv_current;
        match (conv_invested, conv_current) {
            (Some(i), Some(c)) => {
                invested += i;
                current += c;
            }
            _ => {
                if !unconverted.contains(&item.currency) {
                    unconverted.push(item.currency.clone());
                }
            }
        }
    }

    tx.commit().await?;

    let gain = current - invested;
    Ok(Json(InvestmentList {
        summary: InvestmentSummary {
            invested,
            current_value: current,
            gain,
            gain_percent: if invested > Decimal::ZERO {
                Some((gain / invested * Decimal::ONE_HUNDRED).round_dp(2))
            } else {
                None
            },
            base_currency: base,
            count: items.len(),
            unconverted,
        },
        items,
    }))
}

#[derive(Debug, Deserialize, Validate)]
#[serde(rename_all = "camelCase")]
pub struct InvestmentBody {
    #[validate(length(min = 1, max = 80, message = "Give it a name"))]
    pub name: String,
    pub kind: InvestmentKind,
    pub account_id: Option<Uuid>,
    pub currency: Option<String>,
    #[serde(default)]
    pub principal: Decimal,
    #[serde(default)]
    pub monthly_contribution: Decimal,
    #[serde(default)]
    pub rate_percent: Decimal,
    #[serde(default = "default_compounding")]
    pub compounding: CompoundingFreq,
    pub start_date: NaiveDate,
    pub maturity_date: Option<NaiveDate>,
    pub current_value_override: Option<Decimal>,
    pub notes: Option<String>,
    /// The version this edit was composed against; see the transaction patch.
    pub version: Option<i32>,
}

fn default_compounding() -> CompoundingFreq {
    CompoundingFreq::Quarterly
}

impl InvestmentBody {
    fn check(&self) -> ApiResult<()> {
        self.validate()
            .map_err(|e| ApiError::unprocessable(super::first_validation_error(&e)))?;
        if self.principal < Decimal::ZERO || self.monthly_contribution < Decimal::ZERO {
            return Err(ApiError::unprocessable("Amounts cannot be negative"));
        }
        if self.principal == Decimal::ZERO
            && self.monthly_contribution == Decimal::ZERO
            && self.current_value_override.unwrap_or(Decimal::ZERO) == Decimal::ZERO
        {
            return Err(ApiError::unprocessable(
                "Enter a starting amount, a monthly amount, or the current value",
            ));
        }
        if self.rate_percent < Decimal::ZERO || self.rate_percent > Decimal::from(100) {
            return Err(ApiError::unprocessable("Rate must be between 0 and 100%"));
        }
        if let Some(m) = self.maturity_date {
            if m < self.start_date {
                return Err(ApiError::unprocessable("Maturity cannot be before the start date"));
            }
        }
        Ok(())
    }
}

pub async fn create(
    State(state): State<AppState>,
    user: AuthUser,
    Json(body): Json<InvestmentBody>,
) -> ApiResult<Json<Investment>> {
    body.check()?;
    let mut tx = state.user_tx(user.id).await?;

    // Inherit the holding account's currency unless told otherwise, so an FD
    // inside a USD account is not silently recorded in rupees.
    let currency = match (&body.currency, body.account_id) {
        (Some(c), _) => c.to_uppercase(),
        (None, Some(account_id)) => sqlx::query_scalar::<_, String>(
            "SELECT currency FROM accounts WHERE id = $1 AND user_id = $2",
        )
        .bind(account_id)
        .bind(user.id)
        .fetch_optional(&mut *tx)
        .await?
        .ok_or(ApiError::NotFound("Account"))?,
        (None, None) => sqlx::query_scalar::<_, String>(
            "SELECT default_currency FROM user_settings WHERE user_id = $1",
        )
        .bind(user.id)
        .fetch_one(&mut *tx)
        .await?,
    };

    let id: Uuid = sqlx::query_scalar(
        "INSERT INTO investments
            (user_id, account_id, name, kind, currency, principal, monthly_contribution,
             rate_percent, compounding, start_date, maturity_date, current_value_override, notes)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id",
    )
    .bind(user.id)
    .bind(body.account_id)
    .bind(body.name.trim())
    .bind(body.kind)
    .bind(&currency)
    .bind(body.principal)
    .bind(body.monthly_contribution)
    .bind(body.rate_percent)
    .bind(body.compounding)
    .bind(body.start_date)
    .bind(body.maturity_date)
    .bind(body.current_value_override)
    .bind(body.notes.as_deref().map(str::trim).filter(|s| !s.is_empty()))
    .fetch_one(&mut *tx)
    .await?;

    let row = fetch_row(&mut tx, user.id, id).await?;
    tx.commit().await?;
    Ok(Json(project(&row, Utc::now().date_naive())))
}

pub async fn update(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
    Json(body): Json<InvestmentBody>,
) -> ApiResult<Json<Investment>> {
    body.check()?;
    let mut tx = state.user_tx(user.id).await?;

    let affected = sqlx::query(
        "UPDATE investments SET
            account_id = $3, name = $4, kind = $5, principal = $6,
            monthly_contribution = $7, rate_percent = $8, compounding = $9,
            start_date = $10, maturity_date = $11, current_value_override = $12,
            notes = $13, currency = COALESCE($14, currency),
            version = version + 1
         WHERE id = $1 AND user_id = $2
           AND ($15::int IS NULL OR version = $15)",
    )
    .bind(id)
    .bind(user.id)
    .bind(body.account_id)
    .bind(body.name.trim())
    .bind(body.kind)
    .bind(body.principal)
    .bind(body.monthly_contribution)
    .bind(body.rate_percent)
    .bind(body.compounding)
    .bind(body.start_date)
    .bind(body.maturity_date)
    .bind(body.current_value_override)
    .bind(body.notes.as_deref().map(str::trim).filter(|s| !s.is_empty()))
    .bind(body.currency.as_ref().map(|c| c.to_uppercase()))
    .bind(body.version)
    .execute(&mut *tx)
    .await?
    .rows_affected();

    if affected == 0 {
        if body.version.is_some() {
            if let Ok(current) = fetch_row(&mut tx, user.id, id).await {
                let now = Utc::now().date_naive();
                return Err(ApiError::conflict("investment", &project(&current, now)));
            }
        }
        return Err(ApiError::NotFound("Investment"));
    }
    let row = fetch_row(&mut tx, user.id, id).await?;
    tx.commit().await?;
    Ok(Json(project(&row, Utc::now().date_naive())))
}

pub async fn archive(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
) -> ApiResult<Json<serde_json::Value>> {
    let mut tx = state.user_tx(user.id).await?;
    let affected = sqlx::query(
        "UPDATE investments SET archived_at = now()
         WHERE id = $1 AND user_id = $2 AND archived_at IS NULL",
    )
    .bind(id)
    .bind(user.id)
    .execute(&mut *tx)
    .await?
    .rows_affected();
    if affected == 0 {
        return Err(ApiError::NotFound("Investment"));
    }
    tx.commit().await?;
    Ok(Json(serde_json::json!({ "ok": true })))
}

async fn fetch_row(
    tx: &mut crate::state::Tx,
    user_id: Uuid,
    id: Uuid,
) -> ApiResult<InvestmentRow> {
    sqlx::query_as::<_, InvestmentRow>(concat!(
        investment_select!(),
        " WHERE i.id = $1 AND i.user_id = $2"
    ))
        .bind(id)
        .bind(user_id)
        .fetch_optional(&mut **tx)
        .await?
        .ok_or(ApiError::NotFound("Investment"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::str::FromStr;

    fn d(s: &str) -> Decimal {
        Decimal::from_str(s).unwrap()
    }
    fn day(y: i32, m: u32, d: u32) -> NaiveDate {
        NaiveDate::from_ymd_opt(y, m, d).unwrap()
    }

    fn row(kind: InvestmentKind, principal: &str, monthly: &str, rate: &str) -> InvestmentRow {
        InvestmentRow {
            id: Uuid::nil(),
            account_id: None,
            account_name: None,
            name: "test".into(),
            kind,
            currency: "INR".into(),
            principal: d(principal),
            monthly_contribution: d(monthly),
            rate_percent: d(rate),
            compounding: CompoundingFreq::Quarterly,
            start_date: day(2024, 1, 1),
            maturity_date: None,
            current_value_override: None,
            notes: None,
            archived_at: None,
            version: 1,
        }
    }

    #[test]
    fn whole_months_only() {
        // 30 Jan -> 29 Feb is not yet a full month.
        assert_eq!(months_between(day(2024, 1, 30), day(2024, 2, 29)), 0);
        assert_eq!(months_between(day(2024, 1, 15), day(2024, 2, 15)), 1);
        assert_eq!(months_between(day(2024, 1, 1), day(2025, 1, 1)), 12);
        assert_eq!(months_between(day(2025, 1, 1), day(2024, 1, 1)), 0);
    }

    #[test]
    fn fd_grows_and_reports_a_gain() {
        let r = row(InvestmentKind::Fd, "100000", "0", "7");
        let p = project(&r, day(2026, 1, 1));
        assert_eq!(p.invested, d("100000"));
        assert!(p.current_value > d("114000") && p.current_value < d("115500"), "{}", p.current_value);
        assert!(p.gain > Decimal::ZERO);
        assert!(!p.is_manual_value);
        assert!(p.annualised_percent.is_some());
    }

    #[test]
    fn a_matured_deposit_stops_growing() {
        let mut r = row(InvestmentKind::Fd, "100000", "0", "7");
        r.maturity_date = Some(day(2025, 1, 1));
        let at_maturity = project(&r, day(2025, 1, 1)).current_value;
        let long_after = project(&r, day(2030, 1, 1)).current_value;
        assert_eq!(at_maturity, long_after, "a matured FD must not keep compounding");
        assert_eq!(long_after, r.maturity_date.map(|_| long_after).unwrap());
    }

    #[test]
    fn sip_counts_only_instalments_actually_paid() {
        let r = row(InvestmentKind::Sip, "0", "5000", "12");
        let p = project(&r, day(2025, 1, 1));
        // 12 instalments by the first anniversary.
        assert_eq!(p.invested, d("60000"));
        assert!(p.current_value > d("63000"), "{}", p.current_value);
        // An averaged-in stream has no single CAGR.
        assert_eq!(p.annualised_percent, None);
    }

    #[test]
    fn market_holdings_use_the_stated_value() {
        let mut r = row(InvestmentKind::Stock, "50000", "0", "0");
        r.current_value_override = Some(d("72500"));
        let p = project(&r, day(2026, 1, 1));
        assert_eq!(p.current_value, d("72500"));
        assert_eq!(p.gain, d("22500"));
        assert!(p.is_manual_value);
        assert_eq!(p.gain_percent, Some(d("45.00")));
    }

    #[test]
    fn a_stock_with_no_stated_value_shows_no_phantom_gain() {
        let r = row(InvestmentKind::Stock, "50000", "0", "0");
        let p = project(&r, day(2026, 1, 1));
        assert_eq!(p.current_value, d("50000"));
        assert_eq!(p.gain, Decimal::ZERO);
    }

    #[test]
    fn maturity_value_is_projected_to_the_end_date() {
        let mut r = row(InvestmentKind::Fd, "100000", "0", "7");
        r.maturity_date = Some(day(2029, 1, 1));
        let p = project(&r, day(2024, 6, 1));
        let maturity = p.maturity_value.unwrap();
        assert!(maturity > p.current_value);
        assert!(maturity > d("141000") && maturity < d("142000"), "{maturity}");
        assert_eq!(p.days_to_maturity, Some((day(2029, 1, 1) - day(2024, 6, 1)).num_days()));
    }

    #[test]
    fn a_brand_new_investment_has_no_gain_yet() {
        let r = row(InvestmentKind::Fd, "100000", "0", "7");
        let p = project(&r, day(2024, 1, 1));
        assert_eq!(p.current_value, d("100000"));
        assert_eq!(p.gain, Decimal::ZERO);
    }
}
