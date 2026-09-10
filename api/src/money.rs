use rust_decimal::prelude::*;
use rust_decimal::Decimal;

/// Everything monetary is stored as NUMERIC(20,4) and handled as `Decimal`.
/// The legacy implementation used JS floats, which silently lost cents on
/// repeated balance arithmetic.
pub const SCALE: u32 = 4;

pub fn normalize(value: Decimal) -> Decimal {
    value.round_dp(SCALE)
}

/// Parse an amount the way a human wrote it in a spreadsheet:
/// "1,234.56", "₹1 234,56", "(45.00)" for negatives, "-1234.5", "1.234,56".
pub fn parse_loose(raw: &str) -> Option<Decimal> {
    let mut s = raw.trim().to_string();
    if s.is_empty() {
        return None;
    }

    let mut negative = false;
    if s.starts_with('(') && s.ends_with(')') {
        negative = true;
        s = s[1..s.len() - 1].to_string();
    }

    // Strip currency symbols, spaces (incl. NBSP / thin space) and stray marks.
    s.retain(|c| c.is_ascii_digit() || c == '.' || c == ',' || c == '-' || c == '+');

    if s.starts_with('-') {
        negative = !negative;
    }
    s.retain(|c| c != '-' && c != '+');
    if s.is_empty() {
        return None;
    }

    // Work out which of '.' / ',' is the decimal separator, then strip the other.
    let last_dot = s.rfind('.');
    let last_comma = s.rfind(',');
    let normalized = match (last_dot, last_comma) {
        // Both present: the one that appears last is the decimal separator.
        (Some(d), Some(c)) => {
            if d > c {
                s.replace(',', "")
            } else {
                s.replace('.', "").replace(',', ".")
            }
        }
        // Only commas. "1,234" is grouping; "12,34" is a decimal comma.
        (None, Some(c)) => {
            let tail = s.len() - c - 1;
            if tail == 3 {
                s.replace(',', "")
            } else {
                s.replace(',', ".")
            }
        }
        // Only dots. "1.234.567" is grouping; anything else is a decimal point.
        (Some(_), None) => {
            if s.matches('.').count() > 1 {
                s.replace('.', "")
            } else {
                s.clone()
            }
        }
        (None, None) => s.clone(),
    };

    let mut value = Decimal::from_str(&normalized)
        .ok()
        .or_else(|| Decimal::from_scientific(&normalized).ok())?;
    if negative {
        value.set_sign_negative(true);
    }
    Some(normalize(value))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn d(s: &str) -> Decimal {
        Decimal::from_str(s).unwrap()
    }

    #[test]
    fn parses_plain_and_grouped() {
        assert_eq!(parse_loose("1234.56").unwrap(), d("1234.56"));
        assert_eq!(parse_loose("1,234.56").unwrap(), d("1234.56"));
        assert_eq!(parse_loose("₹ 1,234.56").unwrap(), d("1234.56"));
        assert_eq!(parse_loose("1 234.56").unwrap(), d("1234.56"));
    }

    #[test]
    fn parses_european_decimal_comma() {
        assert_eq!(parse_loose("1234,56").unwrap(), d("1234.56"));
        assert_eq!(parse_loose("12,34").unwrap(), d("12.34"));
    }

    #[test]
    fn parses_negatives() {
        assert_eq!(parse_loose("-45.00").unwrap(), d("-45.00"));
        assert_eq!(parse_loose("(45.00)").unwrap(), d("-45.00"));
    }

    #[test]
    fn rejects_junk() {
        assert!(parse_loose("").is_none());
        assert!(parse_loose("   ").is_none());
        assert!(parse_loose("abc").is_none());
    }
}

/// Serialises money as a fixed 4-decimal string.
///
/// Postgres sends a zero NUMERIC with no digit groups, so the decoder hands
/// back a scale-0 `Decimal` and the same column serialises as "0" in one row
/// and "0.0000" in the next. Pinning the format gives clients one shape to
/// parse instead of two.
pub mod serde_fixed {
    use super::SCALE;
    use rust_decimal::Decimal;
    use serde::Serializer;

    pub fn serialize<S: Serializer>(value: &Decimal, s: S) -> Result<S::Ok, S::Error> {
        s.serialize_str(&format!("{:.*}", SCALE as usize, value))
    }


    pub mod option {
        use super::super::SCALE;
        use rust_decimal::Decimal;
        use serde::Serializer;

        pub fn serialize<S: Serializer>(
            value: &Option<Decimal>,
            s: S,
        ) -> Result<S::Ok, S::Error> {
            match value {
                Some(v) => s.serialize_str(&format!("{:.*}", SCALE as usize, v)),
                None => s.serialize_none(),
            }
        }

    }
}

#[cfg(test)]
mod fixed_tests {
    use rust_decimal::Decimal;
    use serde::Serialize;
    use std::str::FromStr;

    #[derive(Serialize)]
    struct Row {
        #[serde(serialize_with = "super::serde_fixed::serialize")]
        amount: Decimal,
        #[serde(serialize_with = "super::serde_fixed::option::serialize")]
        maybe: Option<Decimal>,
    }

    #[test]
    fn zero_and_non_zero_share_one_shape() {
        let zero = serde_json::to_string(&Row {
            amount: Decimal::ZERO,
            maybe: None,
        })
        .unwrap();
        assert_eq!(zero, r#"{"amount":"0.0000","maybe":null}"#);

        let some = serde_json::to_string(&Row {
            amount: Decimal::from_str("-58").unwrap(),
            maybe: Some(Decimal::from_str("1000.5").unwrap()),
        })
        .unwrap();
        assert_eq!(some, r#"{"amount":"-58.0000","maybe":"1000.5000"}"#);
    }
}
