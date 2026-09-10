use chrono::{Datelike, Duration, NaiveDate, Utc};
use sqlx::PgPool;
use uuid::Uuid;

use crate::models::RecurFreq;

/// Advance a date by one interval. Month and year steps clamp to the last day
/// of the target month, so a rule due on the 31st does not skip February or
/// silently roll into March the way naive date arithmetic does.
pub fn advance(from: NaiveDate, freq: RecurFreq, interval: i32) -> NaiveDate {
    let n = interval.max(1) as i64;
    match freq {
        RecurFreq::Daily => from + Duration::days(n),
        RecurFreq::Weekly => from + Duration::weeks(n),
        RecurFreq::Monthly => add_months(from, n as i32),
        RecurFreq::Yearly => add_months(from, (n * 12) as i32),
    }
}

fn add_months(date: NaiveDate, months: i32) -> NaiveDate {
    let total = date.year() * 12 + (date.month() as i32 - 1) + months;
    let year = total.div_euclid(12);
    let month = total.rem_euclid(12) as u32 + 1;
    let last = days_in_month(year, month);
    NaiveDate::from_ymd_opt(year, month, date.day().min(last)).expect("valid date")
}

fn days_in_month(year: i32, month: u32) -> u32 {
    let (ny, nm) = if month == 12 { (year + 1, 1) } else { (year, month + 1) };
    let first_next = NaiveDate::from_ymd_opt(ny, nm, 1).expect("valid date");
    (first_next - Duration::days(1)).day()
}

/// Turn every due recurring rule into real transactions, catching up if the
/// server was down for a while. Runs in one transaction per rule so a bad rule
/// cannot halt the rest, and is idempotent because `next_due_date` only ever
/// moves forward.
pub async fn materialise_for_user(
    pool: &PgPool,
    user_id: Option<Uuid>,
) -> Result<i64, sqlx::Error> {
    let today = Utc::now().date_naive();

    // Selecting due rules spans users when the worker runs, so this read uses
    // the system role. Every write below is re-scoped to the owning user.
    let mut scan = crate::state::system_tx(pool).await?;
    let rules: Vec<(Uuid, Uuid, Uuid, Option<Uuid>, crate::models::TxnKind, rust_decimal::Decimal,
                    String, Option<Uuid>, Option<String>, Option<String>, RecurFreq, i32,
                    NaiveDate, Option<NaiveDate>)> = sqlx::query_as(
        "SELECT id, user_id, account_id, to_account_id, kind, amount, currency, category_id,
                payee, notes, frequency, interval_n, next_due_date, end_date
         FROM recurring_transactions
         WHERE archived_at IS NULL AND next_due_date <= $1
           AND ($2::uuid IS NULL OR user_id = $2)",
    )
    .bind(today)
    .bind(user_id)
    .fetch_all(&mut *scan)
    .await?;
    scan.commit().await?;

    let mut created = 0i64;

    for rule in rules {
        let (id, owner, account_id, to_account_id, kind, amount, currency, category_id,
             payee, notes, frequency, interval_n, mut due, end_date) = rule;

        let mut tx = crate::state::user_tx(pool, owner).await?;
        let mut guard = 0;

        while due <= today && end_date.map_or(true, |e| due <= e) {
            sqlx::query(
                "INSERT INTO transactions
                    (user_id, account_id, to_account_id, kind, amount, currency,
                     occurred_on, category_id, payee, notes, recurring_id)
                 VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)",
            )
            .bind(owner)
            .bind(account_id)
            .bind(to_account_id)
            .bind(kind)
            .bind(amount)
            .bind(&currency)
            .bind(due)
            .bind(category_id)
            .bind(payee.as_deref())
            .bind(notes.as_deref())
            .bind(id)
            .execute(&mut *tx)
            .await?;

            created += 1;
            due = advance(due, frequency, interval_n);

            // Stop runaway catch-up on a misconfigured rule.
            guard += 1;
            if guard >= 500 {
                break;
            }
        }

        let exhausted = end_date.map_or(false, |e| due > e);
        sqlx::query(
            "UPDATE recurring_transactions
             SET next_due_date = $2, archived_at = CASE WHEN $3 THEN now() ELSE archived_at END
             WHERE id = $1",
        )
        .bind(id)
        .bind(due)
        .bind(exhausted)
        .execute(&mut *tx)
        .await?;

        tx.commit().await?;
    }

    Ok(created)
}

/// Background loop: catch up at boot, then once an hour.
pub fn spawn_worker(pool: PgPool) {
    tokio::spawn(async move {
        loop {
            match materialise_for_user(&pool, None).await {
                Ok(n) if n > 0 => tracing::info!(created = n, "materialised recurring transactions"),
                Ok(_) => {}
                Err(e) => tracing::error!(error = %e, "recurring worker failed"),
            }
            tokio::time::sleep(std::time::Duration::from_secs(3600)).await;
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    fn d(y: i32, m: u32, day: u32) -> NaiveDate {
        NaiveDate::from_ymd_opt(y, m, day).unwrap()
    }

    #[test]
    fn monthly_clamps_to_short_months() {
        assert_eq!(advance(d(2026, 1, 31), RecurFreq::Monthly, 1), d(2026, 2, 28));
        assert_eq!(advance(d(2024, 1, 31), RecurFreq::Monthly, 1), d(2024, 2, 29));
        assert_eq!(advance(d(2026, 3, 31), RecurFreq::Monthly, 1), d(2026, 4, 30));
    }

    #[test]
    fn month_rollover_across_years() {
        assert_eq!(advance(d(2026, 12, 15), RecurFreq::Monthly, 1), d(2027, 1, 15));
        assert_eq!(advance(d(2026, 11, 30), RecurFreq::Monthly, 3), d(2027, 2, 28));
    }

    #[test]
    fn daily_weekly_yearly() {
        assert_eq!(advance(d(2026, 1, 1), RecurFreq::Daily, 10), d(2026, 1, 11));
        assert_eq!(advance(d(2026, 1, 1), RecurFreq::Weekly, 2), d(2026, 1, 15));
        assert_eq!(advance(d(2024, 2, 29), RecurFreq::Yearly, 1), d(2025, 2, 28));
    }
}
