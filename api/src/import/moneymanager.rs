use chrono::NaiveDate;
use rust_decimal::Decimal;
use serde::{Deserialize, Serialize};

use super::parse::Grid;
use crate::models::TxnKind;

/// One transaction recognised in an uploaded file, plus anything that looked
/// wrong about it. Rows with problems are reported rather than dropped, so the
/// preview screen can show exactly what will and will not be imported.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StagedRow {
    pub line: usize,
    pub occurred_on: Option<NaiveDate>,
    pub account: String,
    pub to_account: Option<String>,
    pub category: Option<String>,
    pub subcategory: Option<String>,
    pub payee: Option<String>,
    pub notes: Option<String>,
    pub amount: Option<Decimal>,
    pub currency: Option<String>,
    pub kind: Option<TxnKind>,
    pub problem: Option<String>,
}

impl StagedRow {
    pub fn is_valid(&self) -> bool {
        self.problem.is_none()
            && self.occurred_on.is_some()
            && self.amount.is_some()
            && self.kind.is_some()
            && !self.account.is_empty()
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Mapping {
    pub date: Option<usize>,
    pub account: Option<usize>,
    pub category: Option<usize>,
    pub subcategory: Option<usize>,
    pub note: Option<usize>,
    pub amount: Option<usize>,
    pub kind: Option<usize>,
    pub description: Option<usize>,
    pub currency: Option<usize>,
}

fn norm(header: &str) -> String {
    header
        .to_lowercase()
        .replace(['(', ')', '.', '·'], "")
        .replace([' ', '_', '-', '/'], "")
}

/// Maps the header row onto known Money Manager columns. Realbyte has shipped
/// several layouts over the years (and localised builds rename columns), so
/// matching is by synonym rather than by fixed position.
pub fn map_headers(headers: &[String]) -> Mapping {
    let find = |candidates: &[&str]| -> Option<usize> {
        headers
            .iter()
            .position(|h| candidates.contains(&norm(h).as_str()))
    };

    Mapping {
        date: find(&["date", "period", "transactiondate", "일자", "날짜"]),
        account: find(&["account", "accounts", "asset", "assets", "wallet", "자산"]),
        category: find(&["category", "maincategory", "categoryname", "분류"]),
        subcategory: find(&["subcategory", "subcategories", "소분류"]),
        note: find(&["note", "notes", "contents", "content", "memo", "title", "내용"]),
        amount: find(&["amount", "value", "금액"]),
        kind: find(&[
            "incomeexpense", "income", "expense", "type", "transactiontype", "flow", "수입지출",
        ]),
        description: find(&["description", "details", "detail", "remark", "remarks", "메모"]),
        currency: find(&["currency", "cur", "통화"]),
    }
}

fn cell(row: &[String], idx: Option<usize>) -> Option<String> {
    idx.and_then(|i| row.get(i))
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .map(str::to_string)
}

/// Realbyte's type column, in every spelling its exports actually use.
///
/// Real files say "Exp." rather than "Expense", and carry two extra kinds --
/// "Income Balance" and "Expense Balance" -- for the correction entries the app
/// writes when you adjust an account's balance by hand. Those are genuine
/// movements: dropping them leaves every imported balance short by the
/// corrections, so they map to ordinary income and expense.
///
/// The bool marks the mirrored half of a transfer, which is dropped so one
/// movement is not counted twice.
fn parse_kind(raw: &str) -> Option<(TxnKind, bool)> {
    // Periods matter here: "Exp." is the common form, not "Expense".
    let k = raw.to_lowercase().replace([' ', '_', '-', '.', '/'], "");
    match k.as_str() {
        "income" | "in" | "deposit" | "credit" | "incomebalance" => {
            Some((TxnKind::Income, false))
        }
        "expense" | "exp" | "out" | "withdrawal" | "debit" | "expensebalance" => {
            Some((TxnKind::Expense, false))
        }
        "transferout" | "transfer" | "transferexpense" => Some((TxnKind::Transfer, false)),
        "transferin" | "transferincome" => Some((TxnKind::Transfer, true)),
        _ => None,
    }
}

/// Money Manager writes dates in the phone's locale, so the same export can be
/// MM/DD/YYYY or DD/MM/YYYY. We detect which by scanning the whole column: if
/// any row has a first component above 12 it must be day-first.
pub fn detect_day_first(grid: &Grid, date_col: Option<usize>) -> bool {
    let Some(col) = date_col else { return false };
    let mut day_first_evidence = false;
    let mut month_first_evidence = false;

    for row in &grid.rows {
        let Some(raw) = row.get(col) else { continue };
        let parts: Vec<&str> = raw.trim().split(['/', '-', '.']).collect();
        if parts.len() != 3 {
            continue;
        }
        // An ISO date (YYYY-MM-DD) tells us nothing about day/month order.
        if parts[0].len() == 4 {
            continue;
        }
        let (Ok(a), Ok(b)) = (parts[0].parse::<u32>(), parts[1].parse::<u32>()) else {
            continue;
        };
        if a > 12 && b <= 12 {
            day_first_evidence = true;
        }
        if b > 12 && a <= 12 {
            month_first_evidence = true;
        }
    }

    // Ambiguous files default to month-first, matching Realbyte's own docs.
    day_first_evidence && !month_first_evidence
}

pub fn parse_date(raw: &str, day_first: bool) -> Option<NaiveDate> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    // Drop a trailing time component if the export included one.
    let head = trimmed.split_whitespace().next().unwrap_or(trimmed);

    let ordered: &[&str] = if day_first {
        &["%d/%m/%Y", "%d-%m-%Y", "%d.%m.%Y", "%Y-%m-%d", "%Y/%m/%d", "%d/%m/%y", "%m/%d/%Y"]
    } else {
        &["%m/%d/%Y", "%m-%d-%Y", "%Y-%m-%d", "%Y/%m/%d", "%m/%d/%y", "%d/%m/%Y"]
    };

    for fmt in ordered {
        if let Ok(d) = NaiveDate::parse_from_str(head, fmt) {
            return Some(d);
        }
    }
    None
}

pub fn stage(grid: &Grid) -> (Mapping, Vec<StagedRow>) {
    let mapping = map_headers(&grid.headers);
    let day_first = detect_day_first(grid, mapping.date);
    let mut staged = Vec::with_capacity(grid.rows.len());

    for (i, row) in grid.rows.iter().enumerate() {
        // +2: one for the header row, one because humans count from 1.
        let line = i + 2;

        let raw_kind = cell(row, mapping.kind);
        let parsed_kind = raw_kind.as_deref().and_then(parse_kind);

        // The "Transfer-In" row is the mirror of a "Transfer-Out" already in
        // the file; importing both would double the movement.
        if let Some((TxnKind::Transfer, true)) = parsed_kind {
            continue;
        }

        let amount_raw = cell(row, mapping.amount);
        let amount = amount_raw
            .as_deref()
            .and_then(crate::money::parse_loose)
            .map(|a| a.abs());

        let date_raw = cell(row, mapping.date);
        let occurred_on = date_raw.as_deref().and_then(|d| parse_date(d, day_first));

        let account = cell(row, mapping.account).unwrap_or_default();
        let kind = parsed_kind.map(|(k, _)| k);

        // For a transfer Realbyte puts the destination account in the category
        // column rather than a category name.
        let category_cell = cell(row, mapping.category);
        let (category, to_account) = match kind {
            Some(TxnKind::Transfer) => (None, category_cell),
            _ => (category_cell, None),
        };

        let problem = if account.is_empty() {
            Some("No account name in this row".to_string())
        } else if occurred_on.is_none() {
            Some(match date_raw {
                Some(d) => format!("Could not read the date \"{d}\""),
                None => "No date in this row".to_string(),
            })
        } else if amount.is_none() {
            Some(match amount_raw {
                Some(a) => format!("Could not read the amount \"{a}\""),
                None => "No amount in this row".to_string(),
            })
        } else if amount == Some(Decimal::ZERO) {
            Some("Amount is zero".to_string())
        } else if kind.is_none() {
            Some(match raw_kind {
                Some(k) => format!("Unrecognised type \"{k}\""),
                None => "No Income/Expense column value".to_string(),
            })
        } else if kind == Some(TxnKind::Transfer) && to_account.is_none() {
            Some("Transfer row has no destination account".to_string())
        } else {
            None
        };

        staged.push(StagedRow {
            line,
            occurred_on,
            account,
            to_account,
            category,
            subcategory: cell(row, mapping.subcategory),
            payee: cell(row, mapping.note),
            notes: cell(row, mapping.description),
            amount,
            currency: cell(row, mapping.currency).map(|c| c.to_uppercase()),
            kind,
            problem,
        });
    }

    (mapping, staged)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::import::parse;

    const CLASSIC: &str = "Date\tAccount\tCategory\tSubcategory\tNote\tAmount\tIncome/Expense\tDescription
09/07/2026\tCash\tFood & Drink\tGroceries\tBig Bazaar\t1,250.50\tExpense\tweekly shop
09/08/2026\tHDFC\tSalary\t\tAugust pay\t85000\tIncome\t
09/09/2026\tCash\tHDFC\t\tmoved cash\t500\tTransfer-Out\t
09/09/2026\tHDFC\tCash\t\tmoved cash\t500\tTransfer-In\t
";

    fn grid(text: &str) -> parse::Grid {
        parse::parse("export.tsv", text.as_bytes()).unwrap()
    }

    #[test]
    fn maps_the_classic_eight_column_layout() {
        let g = grid(CLASSIC);
        let (m, rows) = stage(&g);
        assert_eq!(m.date, Some(0));
        assert_eq!(m.amount, Some(5));
        assert_eq!(m.kind, Some(6));
        // Transfer-In is folded into its Transfer-Out pair.
        assert_eq!(rows.len(), 3);
        assert!(rows.iter().all(|r| r.is_valid()), "{rows:#?}");
    }

    #[test]
    fn reads_grouped_amounts_and_categories() {
        let (_, rows) = stage(&grid(CLASSIC));
        let first = &rows[0];
        assert_eq!(first.amount.unwrap().to_string(), "1250.50");
        assert_eq!(first.category.as_deref(), Some("Food & Drink"));
        assert_eq!(first.subcategory.as_deref(), Some("Groceries"));
        assert_eq!(first.kind, Some(TxnKind::Expense));
    }

    #[test]
    fn transfer_destination_comes_from_the_category_column() {
        let (_, rows) = stage(&grid(CLASSIC));
        let transfer = rows.iter().find(|r| r.kind == Some(TxnKind::Transfer)).unwrap();
        assert_eq!(transfer.account, "Cash");
        assert_eq!(transfer.to_account.as_deref(), Some("HDFC"));
        assert_eq!(transfer.category, None);
    }

    #[test]
    fn detects_day_first_dates() {
        let text = "Date,Account,Category,Amount,Income/Expense\n\
                    25/12/2026,Cash,Food,10,Expense\n\
                    01/02/2026,Cash,Food,10,Expense\n";
        let g = grid(text);
        let (_, rows) = stage(&g);
        assert_eq!(rows[1].occurred_on.unwrap(), NaiveDate::from_ymd_opt(2026, 2, 1).unwrap());
    }

    #[test]
    fn defaults_to_month_first_when_ambiguous() {
        let text = "Date,Account,Category,Amount,Income/Expense\n\
                    01/02/2026,Cash,Food,10,Expense\n";
        let (_, rows) = stage(&grid(text));
        assert_eq!(rows[0].occurred_on.unwrap(), NaiveDate::from_ymd_opt(2026, 1, 2).unwrap());
    }

    #[test]
    fn flags_bad_rows_instead_of_dropping_them() {
        let text = "Date,Account,Category,Amount,Income/Expense\n\
                    not-a-date,Cash,Food,10,Expense\n\
                    09/07/2026,Cash,Food,abc,Expense\n\
                    09/07/2026,Cash,Food,10,Wibble\n";
        let (_, rows) = stage(&grid(text));
        assert_eq!(rows.len(), 3);
        assert!(rows.iter().all(|r| !r.is_valid()));
        assert!(rows[0].problem.as_ref().unwrap().contains("date"));
        assert!(rows[1].problem.as_ref().unwrap().contains("amount"));
        assert!(rows[2].problem.as_ref().unwrap().contains("Wibble"));
    }

    /// Verbatim from a real Realbyte export: abbreviated types, balance
    /// corrections, and the sub-currency column layout.
    const REALBYTE_EXPORT: &str = "Period\tAccounts\tCategory\tSubcategory\tNote\tINR\tIncome/Expense\tDescription\tAmount\tCurrency\tAccounts
09/08/2026\tKiwi Credit Card\tTransportation\tCabs & Transit\tCab to home\t51\tExp.\t\t51\tINR\t51
09/08/2026\tICICI 5310\tFood & Dining\tDining Out\tOffice snacks\t415\tExp.\t\t415\tINR\t415
09/08/2026\tICICI 5310\tHSBC Travel One\t\tPayment\t17322\tTransfer-Out\t\t17322\tINR\t17322
09/08/2026\tHSBC Travel One\tICICI 5310\t\tPayment\t17322\tTransfer-In\t\t17322\tINR\t17322
06/21/2026\tCash\tModified Bal.\t\tDifference\t99.81\tIncome Balance\t\t99.81000000000131\tINR\t99.81
05/08/2026\tICICI 0533\tModified Bal.\t\tDifference\t117551.37\tExpense Balance\t\t117551.37\tINR\t117551.37
09/07/2026\tFederal Bank\tSalary\t\tSeptember\t185000\tIncome\t\t185000\tINR\t185000
";

    #[test]
    fn reads_a_real_realbyte_export() {
        let (m, rows) = stage(&grid(REALBYTE_EXPORT));
        // The layout uses "Period"/"Accounts", and there are two Accounts
        // columns -- the first is the real one.
        assert_eq!(m.date, Some(0));
        assert_eq!(m.account, Some(1));
        assert_eq!(m.amount, Some(8));
        assert_eq!(m.kind, Some(6));
        assert_eq!(m.currency, Some(9));

        // Seven data rows, minus the mirrored Transfer-In.
        assert_eq!(rows.len(), 6);
        assert!(rows.iter().all(|r| r.is_valid()), "{:#?}", rows);
    }

    #[test]
    fn abbreviated_expense_is_understood() {
        let (_, rows) = stage(&grid(REALBYTE_EXPORT));
        let cab = rows.iter().find(|r| r.payee.as_deref() == Some("Cab to home")).unwrap();
        assert_eq!(cab.kind, Some(TxnKind::Expense), "\"Exp.\" must read as an expense");
        assert_eq!(cab.category.as_deref(), Some("Transportation"));
        assert_eq!(cab.subcategory.as_deref(), Some("Cabs & Transit"));
    }

    /// Balance corrections are real movements. Skipping them would leave every
    /// imported account short by exactly the corrections the user made.
    #[test]
    fn balance_corrections_are_imported() {
        let (_, rows) = stage(&grid(REALBYTE_EXPORT));
        let corrections: Vec<_> = rows
            .iter()
            .filter(|r| r.category.as_deref() == Some("Modified Bal."))
            .collect();
        assert_eq!(corrections.len(), 2);
        assert_eq!(corrections[0].kind, Some(TxnKind::Income));
        assert_eq!(corrections[1].kind, Some(TxnKind::Expense));
        assert!(corrections.iter().all(|r| r.is_valid()));
    }

    #[test]
    fn floating_point_noise_is_rounded_away() {
        let (_, rows) = stage(&grid(REALBYTE_EXPORT));
        let fixed = rows.iter().find(|r| r.amount.map(|a| a.to_string().starts_with("99.81")).unwrap_or(false)).unwrap();
        // 99.81000000000131 in the file, not 99.8100000000013 in the ledger.
        assert_eq!(fixed.amount.unwrap().to_string(), "99.8100");
    }

    #[test]
    fn handles_alternate_column_names() {
        let text = "Period,Assets,Main Category,Sub Category,Contents,Amount,Type,Details\n\
                    09/07/2026,Wallet,Food,Snacks,chai,25,Expense,\n";
        let (m, rows) = stage(&grid(text));
        assert_eq!(m.account, Some(1));
        assert_eq!(m.note, Some(4));
        assert!(rows[0].is_valid());
        assert_eq!(rows[0].account, "Wallet");
    }
}
