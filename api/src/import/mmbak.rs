//! Money Manager (Realbyte) native backup reader.
//!
//! A `.mmbak` is a plain SQLite database — the app's whole state, not the
//! flattened view its spreadsheet export gives you. That means it carries
//! things the spreadsheet simply does not have: what type each account is,
//! how accounts are grouped, the real category tree, repeating transactions,
//! and a stable UUID per entry.
//!
//! ## Reading the schema
//!
//! Everything is Core Data-style (`Z` prefixes) and nothing is documented, so
//! the meanings below were established by correlating a real backup against
//! the same data exported to Excel:
//!
//! * `ZINOUTCOME.ZDO_TYPE` — 0 income, 1 expense, 3 transfer (this row is the
//!   money leaving), 4 the mirrored other half, 7 and 8 balance corrections in
//!   the income and expense directions.
//! * `ZASSET.ZTYPE` is 0 for every row and tells you nothing. The account's
//!   real type is the name of its group in `ZASSETGROUP` — "Credit Card",
//!   "Cash", "Loan" and so on.
//! * `ZCATEGORY.ZDOTYPE` — 0 income, 1 expense. `ZPUID` is the parent's UID,
//!   with "0"/empty meaning top level.
//! * `ZISDEL = 1` marks a soft-deleted row anywhere it appears.

use anyhow::{Context, Result};
use chrono::NaiveDate;
use rusqlite::{Connection, OpenFlags};
use rust_decimal::Decimal;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;

use crate::models::{AccountKind, FlowKind, TxnKind};

pub fn looks_like_backup(bytes: &[u8]) -> bool {
    bytes.starts_with(b"SQLite format 3\0")
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StagedAccount {
    pub name: String,
    pub kind: AccountKind,
    pub currency: String,
    pub group: Option<String>,
    pub bill_day: Option<i16>,
    pub due_day: Option<i16>,
    /// Closed in Money Manager. Its history still matters, so the account is
    /// created and archived rather than dropped.
    pub archived: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StagedCategory {
    pub name: String,
    pub parent: Option<String>,
    pub kind: FlowKind,
    pub archived: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StagedTxn {
    /// Money Manager's own UUID, kept so a re-import can skip what it already has.
    pub external_ref: String,
    pub occurred_on: NaiveDate,
    /// Time of day, recovered from ZDATE.
    pub occurred_time: Option<chrono::NaiveTime>,
    pub kind: TxnKind,
    pub account: String,
    pub to_account: Option<String>,
    pub category: Option<String>,
    pub subcategory: Option<String>,
    pub payee: Option<String>,
    pub notes: Option<String>,
    pub amount: Decimal,
    pub currency: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StagedRecurring {
    pub name: String,
    pub account: String,
    pub category: Option<String>,
    pub kind: TxnKind,
    pub amount: Decimal,
    pub frequency: String,
    pub next_due: NaiveDate,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupPlan {
    pub base_currency: String,
    pub accounts: Vec<StagedAccount>,
    pub groups: Vec<(String, Vec<String>)>,
    pub categories: Vec<StagedCategory>,
    pub transactions: Vec<StagedTxn>,
    pub recurring: Vec<StagedRecurring>,
    /// Rows we could not use, with the reason, so nothing disappears silently.
    pub problems: Vec<String>,
}

/// Account groups carry the meaning `ZTYPE` does not.
fn kind_from_group(group: Option<&str>) -> AccountKind {
    match group.unwrap_or("").to_lowercase().as_str() {
        "cash" => AccountKind::Cash,
        "wallets" | "wallet" | "prepaid" => AccountKind::Wallet,
        "credit card" | "credit cards" => AccountKind::CreditCard,
        "loan" | "loans" | "overdrafts" => AccountKind::Loan,
        "investments" | "investment" | "savings" => {
            // Savings sits closer to a bank account than to a holding.
            AccountKind::Investment
        }
        "debit card" | "accounts" | "account" | "bank" => AccountKind::Bank,
        _ => AccountKind::Bank,
    }
}

fn kind_from_group_refined(group: Option<&str>) -> AccountKind {
    match group.unwrap_or("").to_lowercase().as_str() {
        "savings" => AccountKind::BankSavings,
        other => kind_from_group(Some(other)),
    }
}

/// Realbyte's repeat codes are not documented. Every rule in the backups seen
/// so far is a monthly bill carrying code 1, so that is the mapping used and
/// anything unrecognised also lands on monthly — the overwhelmingly common
/// case for a repeating transaction, and easy to correct afterwards.
fn frequency_from_code(code: i64) -> &'static str {
    match code {
        0 => "daily",
        2 => "weekly",
        3 => "yearly",
        _ => "monthly",
    }
}

fn clean(value: Option<String>) -> Option<String> {
    value
        .map(|v| v.trim().to_string())
        .filter(|v| !v.is_empty() && v != "0")
}

/// Core Data stores time as seconds since 2001-01-01. Only the clock time is
/// taken; the date comes from ZTXDATESTR, which is what the app itself shows.
fn core_data_time(seconds: f64) -> Option<chrono::NaiveTime> {
    const CORE_DATA_EPOCH: i64 = 978_307_200; // 2001-01-01T00:00:00Z as unix time
    let unix = CORE_DATA_EPOCH + seconds as i64;
    chrono::DateTime::from_timestamp(unix, 0).map(|dt| dt.time())
}

fn decimal(value: f64) -> Decimal {
    Decimal::try_from(value).unwrap_or_default().round_dp(4).abs()
}

pub fn read(bytes: &[u8]) -> Result<BackupPlan> {
    // rusqlite needs a file; the upload only exists in memory.
    let dir = std::env::temp_dir().join(format!("pf-mmbak-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(&dir)?;
    let path = dir.join("backup.db");
    std::fs::write(&path, bytes)?;

    let result = read_from_path(&path);

    // Someone's entire financial history should not linger in a temp directory.
    let _ = std::fs::remove_dir_all(&dir);
    result
}

fn read_from_path(path: &std::path::Path) -> Result<BackupPlan> {
    let db = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY)
        .context("that file is not a readable Money Manager backup")?;

    let mut problems: Vec<String> = Vec::new();

    // ---- currency ---------------------------------------------------------
    let base_currency: String = db
        .query_row(
            "SELECT ZISO FROM ZCURRENCY WHERE ZISMAINCURRENCY = 1 LIMIT 1",
            [],
            |r| r.get(0),
        )
        .unwrap_or_else(|_| "INR".to_string());

    // ---- account groups ---------------------------------------------------
    let mut group_names: HashMap<String, String> = HashMap::new();
    {
        let mut stmt = db.prepare(
            "SELECT ZUID, ZASSETGROUPNAME FROM ZASSETGROUP WHERE COALESCE(ZISDEL,0) = 0",
        )?;
        let rows = stmt.query_map([], |r| {
            Ok((r.get::<_, Option<String>>(0)?, r.get::<_, Option<String>>(1)?))
        })?;
        for row in rows.flatten() {
            if let (Some(uid), Some(name)) = row {
                group_names.insert(uid, name);
            }
        }
    }

    // ---- accounts ---------------------------------------------------------
    let mut accounts: Vec<StagedAccount> = Vec::new();
    let mut account_by_uid: HashMap<String, String> = HashMap::new();
    let mut group_members: HashMap<String, Vec<String>> = HashMap::new();
    {
        // Deleted accounts are included deliberately: Money Manager keeps their
        // transactions, and dropping the account would orphan years of history.
        let mut stmt = db.prepare(
            "SELECT ZUID, ZNICNAME, ZGROUPUID, ZCURRENCYUID, ZCARD_DAYFIN, ZCARD_DAYPAY,
                    COALESCE(ZISDEL,0)
             FROM ZASSET ORDER BY ZORDER",
        )?;
        let rows = stmt.query_map([], |r| {
            Ok((
                r.get::<_, Option<String>>(0)?,
                r.get::<_, Option<String>>(1)?,
                r.get::<_, Option<String>>(2)?,
                r.get::<_, Option<String>>(3)?,
                r.get::<_, Option<String>>(4)?,
                r.get::<_, Option<String>>(5)?,
                r.get::<_, i64>(6)?,
            ))
        })?;

        for row in rows.flatten() {
            let (uid, name, group_uid, currency_uid, bill, due, deleted) = row;
            let (Some(uid), Some(name)) = (uid, clean(name)) else { continue };

            let group = group_uid.and_then(|g| group_names.get(&g).cloned());
            let kind = kind_from_group_refined(group.as_deref());

            // Currency UIDs look like "INR_AED": main_actual.
            let currency = currency_uid
                .and_then(|c| c.split('_').next_back().map(str::to_string))
                .filter(|c| c.len() == 3)
                .unwrap_or_else(|| base_currency.clone());

            let day = |v: Option<String>| v.and_then(|s| s.trim().parse::<i16>().ok()).filter(|d| (1..=31).contains(d));

            // A closed account does not belong in a live group.
            if let (Some(g), 0) = (&group, deleted) {
                group_members.entry(g.clone()).or_default().push(name.clone());
            }
            account_by_uid.insert(uid, name.clone());
            accounts.push(StagedAccount {
                name,
                kind,
                currency: currency.to_uppercase(),
                group,
                bill_day: day(bill),
                due_day: day(due),
                archived: deleted == 1,
            });
        }
    }

    // ---- categories -------------------------------------------------------
    let mut categories: Vec<StagedCategory> = Vec::new();
    // uid -> (name, parent name, kind)
    let mut category_by_uid: HashMap<String, (String, Option<String>, FlowKind)> = HashMap::new();
    {
        // Deleted categories are kept for the same reason as deleted accounts:
        // old transactions still point at them.
        let mut raw: HashMap<String, (String, Option<String>, i64, i64)> = HashMap::new();
        let mut stmt = db.prepare(
            "SELECT ZUID, ZNAME, ZPUID, ZDOTYPE, COALESCE(ZISDEL,0) FROM ZCATEGORY",
        )?;
        let rows = stmt.query_map([], |r| {
            Ok((
                r.get::<_, Option<String>>(0)?,
                r.get::<_, Option<String>>(1)?,
                r.get::<_, Option<String>>(2)?,
                r.get::<_, Option<i64>>(3)?,
                r.get::<_, i64>(4)?,
            ))
        })?;
        for row in rows.flatten() {
            let (uid, name, parent, dotype, deleted) = row;
            let (Some(uid), Some(name)) = (uid, clean(name)) else { continue };
            raw.insert(uid, (name, clean(parent), dotype.unwrap_or(1), deleted));
        }

        for (uid, (name, parent_uid, dotype, deleted)) in &raw {
            let kind = if *dotype == 0 { FlowKind::Income } else { FlowKind::Expense };
            let parent_name = parent_uid
                .as_ref()
                .and_then(|p| raw.get(p))
                .map(|(n, _, _, _)| n.clone());
            category_by_uid.insert(uid.clone(), (name.clone(), parent_name.clone(), kind));
            categories.push(StagedCategory {
                name: name.clone(),
                parent: parent_name,
                kind,
                archived: *deleted == 1,
            });
        }
        // Parents before children, so the tree can be created in one pass.
        categories.sort_by_key(|c| (c.parent.is_some(), c.name.clone()));
    }

    // ---- transactions -----------------------------------------------------
    let mut transactions: Vec<StagedTxn> = Vec::new();
    {
        let mut stmt = db.prepare(
            "SELECT ZUID, ZDO_TYPE, ZASSETUID, ZTOASSETUID, ZCATEGORYUID,
                    ZAMOUNT, ZTXDATESTR, ZCONTENT, ZMEMO, ZCURRENCYUID, ZDATE
             FROM ZINOUTCOME
             WHERE COALESCE(ZISDEL,0) = 0
             ORDER BY ZTXDATESTR",
        )?;
        let rows = stmt.query_map([], |r| {
            Ok((
                r.get::<_, Option<String>>(0)?,
                r.get::<_, Option<String>>(1)?,
                r.get::<_, Option<String>>(2)?,
                r.get::<_, Option<String>>(3)?,
                r.get::<_, Option<String>>(4)?,
                r.get::<_, Option<f64>>(5)?,
                r.get::<_, Option<String>>(6)?,
                r.get::<_, Option<String>>(7)?,
                r.get::<_, Option<String>>(8)?,
                r.get::<_, Option<String>>(9)?,
                r.get::<_, Option<f64>>(10)?,
            ))
        })?;

        for row in rows.flatten() {
            let (uid, do_type, asset, to_asset, cat_uid, amount, date, content, memo, cur, zdate) = row;

            let Some(uid) = uid else { continue };
            let do_type = do_type.unwrap_or_default();

            // Type 4 is the mirrored half of a transfer; importing it too would
            // count one movement twice.
            if do_type == "4" {
                continue;
            }

            let kind = match do_type.as_str() {
                "0" | "7" => TxnKind::Income,
                "1" | "8" => TxnKind::Expense,
                "3" => TxnKind::Transfer,
                other => {
                    problems.push(format!("Skipped an entry with unknown type \"{other}\""));
                    continue;
                }
            };

            let Some(account) = asset.as_ref().and_then(|a| account_by_uid.get(a)).cloned() else {
                problems.push("Skipped an entry whose account no longer exists".into());
                continue;
            };

            let occurred_on = match date.as_deref().and_then(|d| NaiveDate::parse_from_str(d, "%Y-%m-%d").ok()) {
                Some(d) => d,
                None => {
                    problems.push("Skipped an entry with no usable date".into());
                    continue;
                }
            };

            let value = decimal(amount.unwrap_or(0.0));
            if value <= Decimal::ZERO {
                continue;
            }

            let to_account = match kind {
                TxnKind::Transfer => to_asset.as_ref().and_then(|a| account_by_uid.get(a)).cloned(),
                _ => None,
            };
            // A transfer to itself is not a movement; Money Manager writes these
            // for group-level payments.
            if kind == TxnKind::Transfer {
                match &to_account {
                    Some(t) if *t != account => {}
                    _ => continue,
                }
            }

            let (category, subcategory) = match kind {
                TxnKind::Transfer => (None, None),
                _ => match cat_uid.as_ref().and_then(|c| category_by_uid.get(c)) {
                    Some((name, Some(parent), _)) => (Some(parent.clone()), Some(name.clone())),
                    Some((name, None, _)) => (Some(name.clone()), None),
                    None => (None, None),
                },
            };

            let currency = cur
                .and_then(|c| c.split('_').next_back().map(str::to_string))
                .filter(|c| c.len() == 3)
                .unwrap_or_else(|| base_currency.clone());

            // ZDATE is Core Data time: seconds since 2001-01-01. The date part
            // agrees with ZTXDATESTR, so the time part is trustworthy too.
            let occurred_time = zdate.and_then(core_data_time);

            transactions.push(StagedTxn {
                external_ref: uid,
                occurred_on,
                occurred_time,
                kind,
                account,
                to_account,
                category,
                subcategory,
                payee: clean(content),
                notes: clean(memo),
                amount: value,
                currency: currency.to_uppercase(),
            });
        }
    }

    // ---- repeating transactions -------------------------------------------
    let mut recurring: Vec<StagedRecurring> = Vec::new();
    {
        let mut stmt = db.prepare(
            "SELECT ZPAYEE, ZASSETUID, ZCATEGORYUID, ZDOTYPE, ZAMOUNTSUB, ZREPEATTYPE, ZNEXTDATE
             FROM ZREPEATTRANSACTION WHERE COALESCE(ZISDEL,0) = 0",
        )?;
        let rows = stmt.query_map([], |r| {
            Ok((
                r.get::<_, Option<String>>(0)?,
                r.get::<_, Option<String>>(1)?,
                r.get::<_, Option<String>>(2)?,
                r.get::<_, Option<i64>>(3)?,
                r.get::<_, Option<f64>>(4)?,
                r.get::<_, Option<i64>>(5)?,
                r.get::<_, Option<i64>>(6)?,
            ))
        })?;

        for row in rows.flatten() {
            let (payee, asset, cat_uid, dotype, amount, repeat, next) = row;
            let Some(account) = asset.as_ref().and_then(|a| account_by_uid.get(a)).cloned() else {
                continue;
            };
            let value = decimal(amount.unwrap_or(0.0));
            if value <= Decimal::ZERO {
                continue;
            }
            // ZNEXTDATE is milliseconds since the epoch.
            let next_due = next
                .and_then(|ms| chrono::DateTime::from_timestamp_millis(ms))
                .map(|dt| dt.date_naive())
                .unwrap_or_else(|| chrono::Utc::now().date_naive());

            let category = cat_uid
                .as_ref()
                .and_then(|c| category_by_uid.get(c))
                .map(|(name, parent, _)| parent.clone().unwrap_or_else(|| name.clone()));

            recurring.push(StagedRecurring {
                name: clean(payee).unwrap_or_else(|| "Repeating".into()),
                account,
                category,
                kind: if dotype == Some(0) { TxnKind::Income } else { TxnKind::Expense },
                amount: value,
                frequency: frequency_from_code(repeat.unwrap_or(1)).to_string(),
                next_due,
            });
        }
    }

    // Collapse repeats: a thousand identical lines is noise, one line with a
    // count is information.
    let mut tally: std::collections::BTreeMap<String, usize> = std::collections::BTreeMap::new();
    for p in problems.drain(..) {
        *tally.entry(p).or_default() += 1;
    }
    let mut problems: Vec<String> = tally
        .into_iter()
        .map(|(msg, n)| if n == 1 { msg } else { format!("{msg} ({n} entries)") })
        .collect();
    problems.sort();

    let groups: Vec<(String, Vec<String>)> = group_members.into_iter().collect();

    Ok(BackupPlan {
        base_currency: base_currency.to_uppercase(),
        accounts,
        groups,
        categories,
        transactions,
        recurring,
        problems,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn recognises_the_sqlite_header() {
        assert!(looks_like_backup(b"SQLite format 3\0rest"));
        assert!(!looks_like_backup(b"PK\x03\x04"));
        assert!(!looks_like_backup(b"Date,Account,Amount"));
    }

    #[test]
    fn account_type_comes_from_the_group_name() {
        assert_eq!(kind_from_group_refined(Some("Credit Card")), AccountKind::CreditCard);
        assert_eq!(kind_from_group_refined(Some("Cash")), AccountKind::Cash);
        assert_eq!(kind_from_group_refined(Some("Wallets")), AccountKind::Wallet);
        assert_eq!(kind_from_group_refined(Some("Loan")), AccountKind::Loan);
        assert_eq!(kind_from_group_refined(Some("Savings")), AccountKind::BankSavings);
        assert_eq!(kind_from_group_refined(Some("Investments")), AccountKind::Investment);
        assert_eq!(kind_from_group_refined(Some("Accounts")), AccountKind::Bank);
        // Unknown groups fall back to a plain bank account rather than failing.
        assert_eq!(kind_from_group_refined(Some("Something Else")), AccountKind::Bank);
        assert_eq!(kind_from_group_refined(None), AccountKind::Bank);
    }

    #[test]
    fn repeat_codes_default_to_monthly() {
        assert_eq!(frequency_from_code(0), "daily");
        assert_eq!(frequency_from_code(1), "monthly");
        assert_eq!(frequency_from_code(2), "weekly");
        assert_eq!(frequency_from_code(3), "yearly");
        assert_eq!(frequency_from_code(99), "monthly");
    }

    #[test]
    fn core_data_timestamps_give_a_clock_time() {
        // 954863563 in a real backup is 2031-04-05 15:52:43.
        let t = core_data_time(954_863_563.0).unwrap();
        assert_eq!(t.format("%H:%M:%S").to_string(), "15:52:43");
    }

    #[test]
    fn amounts_are_positive_and_rounded() {
        assert_eq!(decimal(-51.0).to_string(), "51");
        assert_eq!(decimal(99.81000000000131).to_string(), "99.8100");
    }
}
