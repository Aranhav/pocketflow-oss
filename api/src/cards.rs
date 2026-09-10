//! Credit-card statement cycles.
//!
//! A card with bill day `D` issues a statement on the `D`th. That statement
//! bills what was spent from the `D`th of the month before up to the end of the
//! `D-1`th -- the statement day itself opens the *next* cycle, so a purchase
//! made on the 15th of a card that bills on the 15th is not yet owed.
//!
//! Which statement is current, and what falls either side of it, is settled by
//! the database (`account_card_cycle`, migration 0018) because that is where
//! the ledger lives. What that statement *covers* is worked out here, so the
//! app can say "billed 15 Aug - 14 Sep" rather than leaving the reader to
//! reconstruct the window from a single date.

use chrono::{Datelike, Duration, NaiveDate};

/// The `day`th of `anchor`'s month, clamped to the length of that month.
///
/// The 31st of a 30-day month is the 30th: there is no other day it could be,
/// and rolling into the next month would move a statement past the day it was
/// issued.
pub fn day_in_month(day: i16, anchor: NaiveDate) -> NaiveDate {
    let wanted = day.clamp(1, 31) as u32;
    let last = days_in_month(anchor.year(), anchor.month());
    NaiveDate::from_ymd_opt(anchor.year(), anchor.month(), wanted.min(last))
        .expect("clamped day is always valid")
}

fn days_in_month(year: i32, month: u32) -> u32 {
    let (ny, nm) = if month == 12 {
        (year + 1, 1)
    } else {
        (year, month + 1)
    };
    let first_next = NaiveDate::from_ymd_opt(ny, nm, 1).expect("valid date");
    (first_next - Duration::days(1)).day()
}

/// The first of the month `months` before `date`.
fn month_before(date: NaiveDate, months: u32) -> NaiveDate {
    let total = date.year() * 12 + date.month0() as i32 - months as i32;
    NaiveDate::from_ymd_opt(total.div_euclid(12), total.rem_euclid(12) as u32 + 1, 1)
        .expect("valid date")
}

/// The days a statement covers: `[start, end]`, both ends inclusive.
///
/// The end is the day before the statement was issued, and the start is the
/// previous statement day. For bill day 15 and a statement dated 15 September,
/// that is 15 August through 14 September -- so something dated the 15th is
/// outside it and belongs to the bill still being run up.
pub fn cycle_window(bill_day: i16, statement: NaiveDate) -> (NaiveDate, NaiveDate) {
    let start = day_in_month(bill_day, month_before(statement, 1));
    (start, statement - Duration::days(1))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn d(y: i32, m: u32, day: u32) -> NaiveDate {
        NaiveDate::from_ymd_opt(y, m, day).unwrap()
    }

    #[test]
    fn the_statement_day_opens_the_next_cycle() {
        // The owner's rule, in one assertion: bill day 15, statement on the
        // 15th, and the 14th is the last day it asks for.
        let (start, end) = cycle_window(15, d(2026, 9, 15));
        assert_eq!(start, d(2026, 8, 15));
        assert_eq!(end, d(2026, 9, 14));
    }

    #[test]
    fn a_purchase_on_the_statement_day_is_not_billed() {
        let (_, end) = cycle_window(15, d(2026, 9, 15));
        assert!(d(2026, 9, 14) <= end, "the 14th is billed");
        assert!(d(2026, 9, 15) > end, "the 15th is not");
        assert!(d(2026, 9, 16) > end, "nor is the 16th");
    }

    #[test]
    fn the_first_of_the_month_reaches_back_into_the_last_one() {
        let (start, end) = cycle_window(1, d(2026, 3, 1));
        assert_eq!(start, d(2026, 2, 1));
        assert_eq!(end, d(2026, 2, 28));
    }

    #[test]
    fn a_thirty_first_bill_day_clamps_to_a_short_month() {
        // April has 30 days, so April's statement is issued on the 30th and the
        // cycle it bills began on 31 March.
        let (start, end) = cycle_window(31, d(2026, 4, 30));
        assert_eq!(start, d(2026, 3, 31));
        assert_eq!(end, d(2026, 4, 29));

        // March's own statement is the 31st; February had only 28 days in 2026.
        let (start, end) = cycle_window(31, d(2026, 3, 31));
        assert_eq!(start, d(2026, 2, 28));
        assert_eq!(end, d(2026, 3, 30));
    }

    #[test]
    fn a_leap_february_keeps_its_twenty_ninth() {
        assert_eq!(day_in_month(31, d(2028, 2, 10)), d(2028, 2, 29));
        assert_eq!(day_in_month(30, d(2026, 2, 10)), d(2026, 2, 28));
        assert_eq!(day_in_month(15, d(2026, 2, 10)), d(2026, 2, 15));
    }

    #[test]
    fn january_reaches_back_into_december() {
        let (start, end) = cycle_window(10, d(2026, 1, 10));
        assert_eq!(start, d(2025, 12, 10));
        assert_eq!(end, d(2026, 1, 9));
    }

    #[test]
    fn a_nonsense_bill_day_is_clamped_rather_than_panicking() {
        assert_eq!(day_in_month(0, d(2026, 5, 20)), d(2026, 5, 1));
        assert_eq!(day_in_month(99, d(2026, 5, 20)), d(2026, 5, 31));
    }
}
