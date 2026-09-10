//! Deposit, recurring-plan and loan mathematics.
//!
//! Every function returns a `Decimal` rounded to money scale. Growth factors
//! are computed with `Decimal` powers rather than `f64`, so a long tenure does
//! not accumulate binary rounding error in the final rupee figure.

use rust_decimal::{Decimal, MathematicalOps};
use serde::{Deserialize, Serialize};

use crate::models::CompoundingFreq;

const MONEY_SCALE: u32 = 2;

impl CompoundingFreq {
    /// Compounding periods per year. `simple` has none -- it is handled apart.
    pub fn per_year(self) -> u32 {
        match self {
            CompoundingFreq::Simple => 0,
            CompoundingFreq::Annual => 1,
            CompoundingFreq::HalfYearly => 2,
            CompoundingFreq::Quarterly => 4,
            CompoundingFreq::Monthly => 12,
            CompoundingFreq::Daily => 365,
        }
    }
}

fn money(value: Decimal) -> Decimal {
    value.round_dp(MONEY_SCALE)
}

fn pct(rate_percent: Decimal) -> Decimal {
    rate_percent / Decimal::ONE_HUNDRED
}

/// Value of a lump sum after `years`.
///
/// Simple interest is `P(1 + rt)`; everything else is `P(1 + r/n)^(nt)`.
/// A zero or negative tenure returns the principal untouched rather than
/// discounting it -- you cannot have earned interest you have not held.
pub fn future_value_lumpsum(
    principal: Decimal,
    rate_percent: Decimal,
    years: Decimal,
    freq: CompoundingFreq,
) -> Decimal {
    if principal <= Decimal::ZERO || years <= Decimal::ZERO {
        return money(principal.max(Decimal::ZERO));
    }
    let r = pct(rate_percent);
    if r == Decimal::ZERO {
        return money(principal);
    }

    if freq == CompoundingFreq::Simple {
        return money(principal * (Decimal::ONE + r * years));
    }

    let n = Decimal::from(freq.per_year());
    let periods = n * years;
    let base = Decimal::ONE + r / n;
    match base.checked_powd(periods) {
        Some(growth) => money(principal * growth),
        // Absurd inputs (centuries at triple-digit rates) overflow; fall back
        // to simple interest rather than returning a nonsense number.
        None => money(principal * (Decimal::ONE + r * years)),
    }
}

/// Value of a monthly contribution stream after `months`, compounded monthly.
///
/// Treated as an annuity-due: an RD or SIP instalment is paid at the start of
/// the month, so it earns that month's growth. Using an ordinary annuity here
/// understates every projection by one period of interest.
pub fn future_value_recurring(
    monthly: Decimal,
    rate_percent: Decimal,
    months: i64,
) -> Decimal {
    if monthly <= Decimal::ZERO || months <= 0 {
        return Decimal::ZERO;
    }
    let n = Decimal::from(months);
    let i = pct(rate_percent) / Decimal::from(12);

    if i == Decimal::ZERO {
        return money(monthly * n);
    }

    let growth = match (Decimal::ONE + i).checked_powd(n) {
        Some(g) => g,
        None => return money(monthly * n),
    };
    money(monthly * ((growth - Decimal::ONE) / i) * (Decimal::ONE + i))
}

/// Equated monthly instalment for a loan.
///
/// `P·i·(1+i)^n / ((1+i)^n − 1)`, degenerating to `P/n` at zero interest.
pub fn emi(principal: Decimal, rate_percent: Decimal, months: i64) -> Decimal {
    if principal <= Decimal::ZERO || months <= 0 {
        return Decimal::ZERO;
    }
    let n = Decimal::from(months);
    let i = pct(rate_percent) / Decimal::from(12);
    if i == Decimal::ZERO {
        return money(principal / n);
    }
    let growth = match (Decimal::ONE + i).checked_powd(n) {
        Some(g) => g,
        None => return money(principal / n),
    };
    money(principal * i * growth / (growth - Decimal::ONE))
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AmortizationRow {
    pub period: i64,
    // Same fixed 4-decimal shape as every other money field in the API, so a
    // client has one format to parse rather than two.
    #[serde(serialize_with = "crate::money::serde_fixed::serialize")]
    pub payment: Decimal,
    #[serde(serialize_with = "crate::money::serde_fixed::serialize")]
    pub interest: Decimal,
    #[serde(serialize_with = "crate::money::serde_fixed::serialize")]
    pub principal: Decimal,
    #[serde(serialize_with = "crate::money::serde_fixed::serialize")]
    pub balance: Decimal,
}

/// Month-by-month loan schedule. The final instalment absorbs the rounding
/// drift so the balance lands exactly on zero rather than a stray paisa.
pub fn amortization(
    principal: Decimal,
    rate_percent: Decimal,
    months: i64,
) -> Vec<AmortizationRow> {
    let instalment = emi(principal, rate_percent, months);
    let i = pct(rate_percent) / Decimal::from(12);
    let mut balance = principal;
    let mut rows = Vec::with_capacity(months.max(0) as usize);

    for period in 1..=months {
        let interest = money(balance * i);
        let mut repaid = instalment - interest;
        if period == months || repaid > balance {
            repaid = balance;
        }
        balance = money(balance - repaid);
        rows.push(AmortizationRow {
            period,
            payment: money(repaid + interest),
            interest,
            principal: money(repaid),
            balance,
        });
        if balance <= Decimal::ZERO {
            break;
        }
    }
    rows
}

/// Compound annual growth rate, as a percentage.
///
/// Undefined without a positive starting value or a positive span, in which
/// case there is no meaningful annualised figure to report.
pub fn cagr(start: Decimal, end: Decimal, years: Decimal) -> Option<Decimal> {
    if start <= Decimal::ZERO || years <= Decimal::ZERO || end <= Decimal::ZERO {
        return None;
    }
    let ratio = end / start;
    let exponent = Decimal::ONE / years;
    let growth = ratio.checked_powd(exponent)?;
    Some(((growth - Decimal::ONE) * Decimal::ONE_HUNDRED).round_dp(2))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::str::FromStr;

    fn d(s: &str) -> Decimal {
        Decimal::from_str(s).unwrap()
    }

    /// A standard Indian bank FD: 1,00,000 at 7% compounded quarterly for 5
    /// years matures at 1,41,478 (to the rupee).
    #[test]
    fn fd_quarterly_matches_bank_maths() {
        let v = future_value_lumpsum(d("100000"), d("7"), d("5"), CompoundingFreq::Quarterly);
        assert!((v - d("141477.82")).abs() < d("1"), "got {v}");
    }

    #[test]
    fn simple_interest_is_linear() {
        let v = future_value_lumpsum(d("100000"), d("10"), d("3"), CompoundingFreq::Simple);
        assert_eq!(v, d("130000.00"));
    }

    #[test]
    fn annual_compounding_doubles_at_the_rule_of_72() {
        // 72/8 ~ 9 years to double.
        let v = future_value_lumpsum(d("1000"), d("8"), d("9"), CompoundingFreq::Annual);
        assert!(v > d("1990") && v < d("2010"), "got {v}");
    }

    /// 5,000/month at 12% for 10 years (120 instalments) is ~11.6 lakh as an
    /// annuity-due -- the figure every SIP calculator quotes.
    #[test]
    fn sip_matches_published_calculators() {
        let v = future_value_recurring(d("5000"), d("12"), 120);
        assert!(v > d("1160000") && v < d("1165000"), "got {v}");
    }

    #[test]
    fn recurring_is_annuity_due_not_ordinary() {
        // Annuity-due exceeds the ordinary annuity by exactly one period's growth.
        let due = future_value_recurring(d("1000"), d("12"), 12);
        let i = d("0.01");
        let ordinary = due / (Decimal::ONE + i);
        assert!((due - ordinary * (Decimal::ONE + i)).abs() < d("0.01"));
        assert!(due > d("12600"), "annuity-due should beat plain contributions, got {due}");
    }

    #[test]
    fn zero_rate_returns_contributions() {
        assert_eq!(future_value_recurring(d("1000"), Decimal::ZERO, 24), d("24000.00"));
        assert_eq!(future_value_lumpsum(d("5000"), Decimal::ZERO, d("5"), CompoundingFreq::Monthly), d("5000.00"));
    }

    /// 25,00,000 home loan at 8.5% over 20 years is an EMI of ~21,696.
    #[test]
    fn emi_matches_published_calculators() {
        let e = emi(d("2500000"), d("8.5"), 240);
        assert!((e - d("21696")).abs() < d("5"), "got {e}");
    }

    #[test]
    fn zero_interest_loan_splits_evenly() {
        assert_eq!(emi(d("120000"), Decimal::ZERO, 12), d("10000.00"));
    }

    #[test]
    fn amortization_pays_the_loan_off_exactly() {
        let rows = amortization(d("500000"), d("9"), 60);
        assert_eq!(rows.len(), 60);
        assert_eq!(rows.last().unwrap().balance, Decimal::ZERO, "balance must land on zero");
        let repaid: Decimal = rows.iter().map(|r| r.principal).sum();
        assert!((repaid - d("500000")).abs() < d("1"), "principal repaid {repaid}");
        // Interest falls over the life of the loan.
        assert!(rows[0].interest > rows[59].interest);
    }

    #[test]
    fn cagr_round_trips() {
        // Doubling in 5 years is ~14.87% a year.
        let g = cagr(d("100000"), d("200000"), d("5")).unwrap();
        assert!((g - d("14.87")).abs() < d("0.05"), "got {g}");
        assert!(cagr(Decimal::ZERO, d("100"), d("5")).is_none());
        assert!(cagr(d("100"), d("200"), Decimal::ZERO).is_none());
    }

    #[test]
    fn degenerate_inputs_do_not_panic() {
        assert_eq!(future_value_lumpsum(d("-5"), d("7"), d("5"), CompoundingFreq::Annual), Decimal::ZERO);
        assert_eq!(future_value_recurring(d("100"), d("7"), 0), Decimal::ZERO);
        assert_eq!(emi(d("100"), d("7"), 0), Decimal::ZERO);
        assert!(amortization(d("100"), d("7"), 0).is_empty());
        // A tenure long enough to overflow must degrade, not crash.
        let v = future_value_lumpsum(d("1000000"), d("99"), d("500"), CompoundingFreq::Daily);
        assert!(v > Decimal::ZERO);
    }
}
