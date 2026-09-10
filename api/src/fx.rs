//! Exchange-rate refresh.
//!
//! Rates are stored against USD as a pivot, so one row per currency per day
//! covers every pair. Two independent free sources are tried in order; neither
//! needs an API key, and a failure is logged rather than fatal -- stale rates
//! are far better than an app that will not start.

use chrono::{NaiveDate, Utc};
use rust_decimal::prelude::*;
use rust_decimal::Decimal;
use serde::Deserialize;
use sqlx::PgPool;
use std::collections::BTreeMap;
use std::time::Duration;

/// Currencies we keep quotes for. Anything outside this list still works with
/// a manually inserted rate; this is just what gets refreshed automatically.
pub const TRACKED: &[&str] = &[
    "USD", "INR", "EUR", "GBP", "AED", "AUD", "CAD", "SGD", "JPY", "CNY", "CHF",
    "HKD", "NZD", "ZAR", "SAR", "MYR", "THB", "IDR", "PHP", "VND", "KRW", "BRL",
    "MXN", "SEK", "NOK", "DKK", "PLN", "TRY", "LKR", "NPR", "BDT", "PKR", "QAR",
    "KWD", "OMR", "BHD", "RUB", "EGP", "NGN", "KES", "ILS", "CZK", "HUF", "RON",
];

#[derive(Deserialize)]
struct ErApiResponse {
    result: String,
    rates: BTreeMap<String, f64>,
}

#[derive(Deserialize)]
struct JsDelivrResponse {
    date: String,
    usd: BTreeMap<String, f64>,
}

pub struct RateSnapshot {
    pub as_of: NaiveDate,
    pub source: &'static str,
    /// Units of the currency per 1 USD.
    pub rates: BTreeMap<String, Decimal>,
}

fn client() -> reqwest::Result<reqwest::Client> {
    reqwest::Client::builder()
        .timeout(Duration::from_secs(20))
        .user_agent("pocketflow/1.0")
        .build()
}

async fn from_er_api(http: &reqwest::Client) -> anyhow::Result<RateSnapshot> {
    let body: ErApiResponse = http
        .get("https://open.er-api.com/v6/latest/USD")
        .send()
        .await?
        .error_for_status()?
        .json()
        .await?;

    anyhow::ensure!(body.result == "success", "provider reported {}", body.result);

    let rates = body
        .rates
        .into_iter()
        .filter(|(code, _)| TRACKED.contains(&code.as_str()))
        .filter_map(|(code, rate)| Decimal::from_f64(rate).map(|r| (code, r.round_dp(10))))
        .filter(|(_, rate)| *rate > Decimal::ZERO)
        .collect::<BTreeMap<_, _>>();

    anyhow::ensure!(rates.len() > 10, "provider returned too few currencies");
    Ok(RateSnapshot {
        as_of: Utc::now().date_naive(),
        source: "open.er-api.com",
        rates,
    })
}

async fn from_jsdelivr(http: &reqwest::Client) -> anyhow::Result<RateSnapshot> {
    let body: JsDelivrResponse = http
        .get("https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/usd.min.json")
        .send()
        .await?
        .error_for_status()?
        .json()
        .await?;

    let as_of = body.as_of_date();
    let rates = body
        .usd
        .into_iter()
        // The feed also carries crypto and metals; keep to real currencies.
        .map(|(code, rate)| (code.to_uppercase(), rate))
        .filter(|(code, _)| TRACKED.contains(&code.as_str()))
        .filter_map(|(code, rate)| Decimal::from_f64(rate).map(|r| (code, r.round_dp(10))))
        .filter(|(_, rate)| *rate > Decimal::ZERO)
        .collect::<BTreeMap<_, _>>();

    anyhow::ensure!(rates.len() > 10, "fallback returned too few currencies");
    Ok(RateSnapshot {
        as_of,
        source: "jsdelivr/currency-api",
        rates,
    })
}

impl JsDelivrResponse {
    fn as_of_date(&self) -> NaiveDate {
        NaiveDate::parse_from_str(&self.date, "%Y-%m-%d").unwrap_or_else(|_| Utc::now().date_naive())
    }
}

pub async fn fetch() -> anyhow::Result<RateSnapshot> {
    let http = client()?;
    match from_er_api(&http).await {
        Ok(snapshot) => Ok(snapshot),
        Err(primary) => {
            tracing::warn!(error = %primary, "primary rate source failed, trying fallback");
            from_jsdelivr(&http).await
        }
    }
}

/// Upserts a snapshot. Re-running on the same day refreshes that day's row
/// rather than accumulating duplicates.
pub async fn store(pool: &PgPool, snapshot: &RateSnapshot) -> Result<u64, sqlx::Error> {
    let mut tx = crate::state::system_tx(pool).await?;
    let mut written = 0;

    for (currency, rate) in &snapshot.rates {
        sqlx::query(
            "INSERT INTO exchange_rates (currency, as_of, usd_rate, source)
             VALUES ($1, $2, $3, $4)
             ON CONFLICT (currency, as_of)
             DO UPDATE SET usd_rate = EXCLUDED.usd_rate,
                           source = EXCLUDED.source,
                           fetched_at = now()",
        )
        .bind(currency)
        .bind(snapshot.as_of)
        .bind(rate)
        .bind(snapshot.source)
        .execute(&mut *tx)
        .await?;
        written += 1;
    }

    tx.commit().await?;
    Ok(written)
}

pub async fn refresh(pool: &PgPool) -> anyhow::Result<u64> {
    let snapshot = fetch().await?;
    let written = store(pool, &snapshot).await?;
    tracing::info!(
        currencies = written,
        as_of = %snapshot.as_of,
        source = snapshot.source,
        "exchange rates refreshed"
    );
    Ok(written)
}

/// Refreshes at boot, then hourly.
///
/// The upstream feeds publish about once a day, so most of these polls find
/// the same numbers; hourly simply means a new rate is picked up within the
/// hour instead of waiting for the next long cycle. The upsert is keyed on
/// (currency, day), so repeat polls overwrite the day's row rather than
/// accumulating duplicates.
pub fn spawn_worker(pool: PgPool) {
    tokio::spawn(async move {
        loop {
            if let Err(e) = refresh(&pool).await {
                tracing::error!(error = %e, "could not refresh exchange rates");
            }
            tokio::time::sleep(Duration::from_secs(3600)).await;
        }
    });
}
