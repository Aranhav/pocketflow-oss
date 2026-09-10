use anyhow::{bail, Context, Result};
use calamine::{Data, Reader};
use std::io::Cursor;

/// A parsed spreadsheet: a header row plus data rows, all as strings.
#[derive(Debug, Clone)]
pub struct Grid {
    pub headers: Vec<String>,
    pub rows: Vec<Vec<String>>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SourceFormat {
    Excel,
    /// Text with the delimiter that was actually detected in the file.
    Delimited(u8),
}

/// Money Manager labels its exports inconsistently -- a ".xls" that is really
/// tab-separated text is common, and localised builds use semicolons. So the
/// content decides the format and the filename is only a tie-breaker.
pub fn detect_format(filename: &str, bytes: &[u8]) -> SourceFormat {
    // XLSX is a zip; legacy XLS starts with the OLE compound-file magic.
    if bytes.starts_with(b"PK\x03\x04") || bytes.starts_with(&[0xD0, 0xCF, 0x11, 0xE0]) {
        return SourceFormat::Excel;
    }

    let sample = decode(&bytes[..bytes.len().min(64 * 1024)]);
    // Score each candidate on the first few non-empty lines; the delimiter that
    // yields the most consistent, widest split wins.
    let lines: Vec<&str> = sample
        .lines()
        .map(str::trim_end)
        .filter(|l| !l.trim().is_empty())
        .take(10)
        .collect();

    let best = [b'\t', b',', b';', b'|']
        .into_iter()
        .map(|d| (d, score_delimiter(&lines, d as char)))
        .max_by_key(|(_, score)| *score);

    match best {
        Some((delimiter, score)) if score > 0 => SourceFormat::Delimited(delimiter),
        _ => {
            // No delimiter found at all; fall back to the extension.
            let lower = filename.to_lowercase();
            if lower.ends_with(".xls") || lower.ends_with(".xlsx") || lower.ends_with(".xlsm") {
                SourceFormat::Excel
            } else if lower.ends_with(".tsv") {
                SourceFormat::Delimited(b'\t')
            } else {
                SourceFormat::Delimited(b',')
            }
        }
    }
}

/// Rewards a delimiter that splits every sampled line into the same number of
/// fields, and more of them. A delimiter that appears in only one line (say a
/// comma inside a single note) scores near zero.
fn score_delimiter(lines: &[&str], delimiter: char) -> usize {
    let counts: Vec<usize> = lines.iter().map(|l| l.matches(delimiter).count()).collect();
    let Some(&first) = counts.first() else { return 0 };
    if first == 0 {
        return 0;
    }
    let consistent = counts.iter().filter(|&&c| c == first).count();
    // Consistency matters more than raw frequency.
    consistent * 10 + first
}

pub fn parse(filename: &str, bytes: &[u8]) -> Result<Grid> {
    match detect_format(filename, bytes) {
        SourceFormat::Excel => parse_excel(bytes),
        SourceFormat::Delimited(d) => parse_delimited(bytes, d),
    }
}

/// Decodes UTF-8 (with or without BOM) and falls back to UTF-16, which is what
/// Money Manager on some Android builds writes.
fn decode(bytes: &[u8]) -> String {
    if bytes.starts_with(&[0xFF, 0xFE]) || bytes.starts_with(&[0xFE, 0xFF]) {
        let (text, _, _) = encoding_rs::UTF_16LE.decode(bytes);
        return text.into_owned();
    }
    let (text, _, had_errors) = encoding_rs::UTF_8.decode(bytes);
    if had_errors {
        let (fallback, _, _) = encoding_rs::WINDOWS_1252.decode(bytes);
        return fallback.into_owned();
    }
    text.into_owned()
}

fn parse_delimited(bytes: &[u8], delimiter: u8) -> Result<Grid> {
    let text = decode(bytes);
    let mut reader = csv::ReaderBuilder::new()
        .delimiter(delimiter)
        .flexible(true)
        .has_headers(false)
        .from_reader(Cursor::new(text.into_bytes()));

    let mut records: Vec<Vec<String>> = Vec::new();
    for record in reader.records() {
        let record = record.context("could not read a row from the file")?;
        records.push(record.iter().map(|f| f.trim().to_string()).collect());
    }
    build_grid(records)
}

fn parse_excel(bytes: &[u8]) -> Result<Grid> {
    let mut workbook = calamine::open_workbook_auto_from_rs(Cursor::new(bytes.to_vec()))
        .context("could not read that spreadsheet")?;
    let sheet_name = workbook
        .sheet_names()
        .first()
        .cloned()
        .context("the spreadsheet has no sheets")?;
    let range = workbook
        .worksheet_range(&sheet_name)
        .context("could not read the first sheet")?;

    let records: Vec<Vec<String>> = range
        .rows()
        .map(|row| row.iter().map(cell_to_string).collect())
        .collect();
    build_grid(records)
}

fn cell_to_string(cell: &Data) -> String {
    match cell {
        Data::Empty => String::new(),
        Data::String(s) => s.trim().to_string(),
        Data::Float(f) => {
            // Excel stores whole numbers as floats; don't render "5" as "5.0".
            if f.fract() == 0.0 && f.abs() < 1e15 {
                format!("{}", *f as i64)
            } else {
                f.to_string()
            }
        }
        Data::Int(i) => i.to_string(),
        Data::Bool(b) => b.to_string(),
        Data::DateTime(dt) => dt
            .as_datetime()
            .map(|d| d.format("%Y-%m-%d").to_string())
            .unwrap_or_default(),
        Data::DateTimeIso(s) => s.clone(),
        Data::DurationIso(s) => s.clone(),
        Data::Error(_) => String::new(),
    }
}

/// Finds the header row (spreadsheet exports often start with a title or a
/// blank line) and returns everything after it as data.
fn build_grid(records: Vec<Vec<String>>) -> Result<Grid> {
    let header_idx = records
        .iter()
        .position(|row| looks_like_header(row))
        .context("could not find a header row -- expected columns like Date, Amount, Category")?;

    let headers: Vec<String> = records[header_idx]
        .iter()
        .map(|h| h.trim().to_string())
        .collect();

    let width = headers.len();
    let rows: Vec<Vec<String>> = records
        .into_iter()
        .skip(header_idx + 1)
        .map(|mut row| {
            row.resize(width, String::new());
            row
        })
        .filter(|row| row.iter().any(|c| !c.trim().is_empty()))
        .collect();

    if rows.is_empty() {
        bail!("that file has a header but no transactions");
    }
    Ok(Grid { headers, rows })
}

fn looks_like_header(row: &[String]) -> bool {
    let normalized: Vec<String> = row
        .iter()
        .map(|c| c.to_lowercase().replace([' ', '_', '-', '/'], ""))
        .collect();

    let has_date = normalized.iter().any(|c| c == "date" || c == "period" || c == "transactiondate");
    let has_amount = normalized.iter().any(|c| c.contains("amount") || c == "value");
    has_date && has_amount
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_header_after_a_title_row() {
        let csv = "My Export\n\nDate,Account,Category,Amount,Income/Expense\n\
                   01/02/2026,Cash,Food,12.00,Expense\n";
        let grid = parse("x.csv", csv.as_bytes()).unwrap();
        assert_eq!(grid.headers[0], "Date");
        assert_eq!(grid.rows.len(), 1);
    }

    #[test]
    fn detects_tab_separated() {
        let tsv = "Date\tAccount\tCategory\tAmount\tIncome/Expense\n\
                   01/02/2026\tCash\tFood\t12.00\tExpense\n";
        assert_eq!(detect_format("x.txt", tsv.as_bytes()), SourceFormat::Delimited(b'\t'));
        let grid = parse("x.txt", tsv.as_bytes()).unwrap();
        assert_eq!(grid.headers.len(), 5);
    }

    #[test]
    fn content_beats_a_misleading_extension() {
        // Money Manager ships comma-separated data named ".xls" often enough
        // that trusting the extension loses real user files.
        let csv = "Date,Account,Category,Amount,Income/Expense\n\
                   01/02/2026,Cash,Food,12.00,Expense\n";
        assert_eq!(detect_format("export.tsv", csv.as_bytes()), SourceFormat::Delimited(b','));
        let grid = parse("export.tsv", csv.as_bytes()).unwrap();
        assert_eq!(grid.headers.len(), 5);
    }

    #[test]
    fn detects_semicolon_exports() {
        let text = "Date;Account;Category;Amount;Income/Expense\n\
                    01/02/2026;Cash;Food;12,00;Expense\n";
        assert_eq!(detect_format("x.csv", text.as_bytes()), SourceFormat::Delimited(b';'));
    }

    #[test]
    fn rejects_a_file_with_no_header() {
        let csv = "just,some,junk\n1,2,3\n";
        assert!(parse("x.csv", csv.as_bytes()).is_err());
    }
}
