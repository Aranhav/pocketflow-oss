use axum::extract::Query;
use axum::Json;
use rust_decimal::Decimal;
use serde::{Deserialize, Serialize};

use crate::auth::AuthUser;
use crate::error::{ApiError, ApiResult};
use crate::finance::{self, AmortizationRow};

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LoanQuery {
    pub principal: Decimal,
    pub rate_percent: Decimal,
    pub months: i64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LoanSchedule {
    #[serde(serialize_with = "crate::money::serde_fixed::serialize")]
    pub emi: Decimal,
    #[serde(serialize_with = "crate::money::serde_fixed::serialize")]
    pub total_payable: Decimal,
    #[serde(serialize_with = "crate::money::serde_fixed::serialize")]
    pub total_interest: Decimal,
    pub schedule: Vec<AmortizationRow>,
}

/// Full amortisation for a loan. The interactive calculator does its own quick
/// maths for the sliders; this is the authoritative month-by-month schedule,
/// computed by the same tested code the app uses everywhere else.
pub async fn loan(_user: AuthUser, Query(q): Query<LoanQuery>) -> ApiResult<Json<LoanSchedule>> {
    if q.principal <= Decimal::ZERO {
        return Err(ApiError::unprocessable("Loan amount must be greater than zero"));
    }
    if !(1..=600).contains(&q.months) {
        return Err(ApiError::unprocessable("Tenure must be between 1 and 600 months"));
    }
    if q.rate_percent < Decimal::ZERO || q.rate_percent > Decimal::from(100) {
        return Err(ApiError::unprocessable("Rate must be between 0 and 100%"));
    }

    let schedule = finance::amortization(q.principal, q.rate_percent, q.months);
    let total_payable: Decimal = schedule.iter().map(|r| r.payment).sum();
    let total_interest: Decimal = schedule.iter().map(|r| r.interest).sum();

    Ok(Json(LoanSchedule {
        emi: finance::emi(q.principal, q.rate_percent, q.months),
        total_payable,
        total_interest,
        schedule,
    }))
}
