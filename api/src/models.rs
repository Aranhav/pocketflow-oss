use chrono::{DateTime, NaiveDate, Utc};
use rust_decimal::Decimal;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, sqlx::Type)]
#[sqlx(type_name = "account_kind", rename_all = "snake_case")]
#[serde(rename_all = "snake_case")]
pub enum AccountKind {
    Cash,
    Wallet,
    Bank,
    BankChecking,
    BankSavings,
    CreditCard,
    Investment,
    Loan,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, sqlx::Type)]
#[sqlx(type_name = "flow_kind", rename_all = "snake_case")]
#[serde(rename_all = "snake_case")]
pub enum FlowKind {
    Income,
    Expense,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, sqlx::Type)]
#[sqlx(type_name = "txn_kind", rename_all = "snake_case")]
#[serde(rename_all = "snake_case")]
pub enum TxnKind {
    Income,
    Expense,
    Transfer,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, sqlx::Type)]
#[sqlx(type_name = "recur_freq", rename_all = "snake_case")]
#[serde(rename_all = "snake_case")]
pub enum RecurFreq {
    Daily,
    Weekly,
    Monthly,
    Yearly,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, sqlx::Type)]
#[sqlx(type_name = "budget_period", rename_all = "snake_case")]
#[serde(rename_all = "snake_case")]
pub enum BudgetPeriod {
    Monthly,
    Yearly,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, sqlx::Type)]
#[sqlx(type_name = "investment_kind", rename_all = "snake_case")]
#[serde(rename_all = "snake_case")]
pub enum InvestmentKind {
    Fd,
    Rd,
    Sip,
    Lumpsum,
    Stock,
    MutualFund,
    Ppf,
    Nps,
    Bond,
    Gold,
    Other,
}

impl InvestmentKind {
    /// Deposits and plans grow by a formula. Market-linked holdings do not, so
    /// their worth has to be stated rather than projected.
    pub fn is_formula_driven(self) -> bool {
        matches!(self, Self::Fd | Self::Rd | Self::Sip | Self::Lumpsum | Self::Ppf | Self::Bond)
    }

    /// Whether the money arrives monthly rather than up front.
    pub fn is_recurring(self) -> bool {
        matches!(self, Self::Rd | Self::Sip | Self::Nps)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, sqlx::Type)]
#[sqlx(type_name = "compounding_freq", rename_all = "snake_case")]
#[serde(rename_all = "snake_case")]
pub enum CompoundingFreq {
    Simple,
    Annual,
    HalfYearly,
    Quarterly,
    Monthly,
    Daily,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, sqlx::Type)]
#[sqlx(type_name = "import_status", rename_all = "snake_case")]
#[serde(rename_all = "snake_case")]
pub enum ImportStatus {
    Pending,
    Committed,
    Discarded,
}

#[derive(Debug, Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct PublicUser {
    pub id: Uuid,
    pub email: String,
    pub name: String,
    pub is_email_verified: bool,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct UserSettings {
    pub default_currency: String,
    /// Preselected on a new entry; None means "first account".
    pub default_account_id: Option<Uuid>,
    pub financial_period_start_day: i16,
    pub theme: String,
    pub locale: String,
    pub timezone: String,
}

#[derive(Debug, Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct Account {
    pub id: Uuid,
    pub name: String,
    pub kind: AccountKind,
    #[serde(serialize_with = "crate::money::serde_fixed::serialize")]
    pub opening_balance: Decimal,
    #[serde(serialize_with = "crate::money::serde_fixed::serialize")]
    pub current_balance: Decimal,
    /// The same balance in the user's base currency; NULL when no rate is
    /// known, so the UI can say so rather than quote a wrong number.
    #[serde(serialize_with = "crate::money::serde_fixed::option::serialize")]
    pub base_balance: Option<Decimal>,
    /// Credit cards only: what the last statement asked for, and when.
    #[serde(serialize_with = "crate::money::serde_fixed::option::serialize")]
    pub billed: Option<Decimal>,
    /// Spend since that statement, not yet demanded.
    #[serde(serialize_with = "crate::money::serde_fixed::option::serialize")]
    pub unbilled: Option<Decimal>,
    pub statement_date: Option<NaiveDate>,
    pub due_date: Option<NaiveDate>,
    /// The days that statement covers, both ends inclusive: from the previous
    /// statement day to the day before this one. Filled in by the handler
    /// rather than the view -- see `crate::cards`.
    #[sqlx(default)]
    pub cycle_start: Option<NaiveDate>,
    #[sqlx(default)]
    pub cycle_end: Option<NaiveDate>,
    pub currency: String,
    pub description: Option<String>,
    #[serde(serialize_with = "crate::money::serde_fixed::option::serialize")]
    pub credit_limit: Option<Decimal>,
    pub bill_day: Option<i16>,
    pub due_day: Option<i16>,
    pub archived_at: Option<DateTime<Utc>>,
    pub sort_order: i32,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
    /// Bumped on every write. A client sends back the version it edited, so a
    /// write built on a copy that is no longer current can be refused rather
    /// than silently overwriting whoever got there first.
    pub version: i32,
}

#[derive(Debug, Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct AccountGroup {
    pub id: Uuid,
    pub name: String,
    pub description: Option<String>,
    pub color: Option<String>,
    pub icon: Option<String>,
    pub account_ids: Vec<Uuid>,
    #[serde(serialize_with = "crate::money::serde_fixed::serialize")]
    pub balance: Decimal,
}

#[derive(Debug, Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct Category {
    pub id: Uuid,
    pub parent_id: Option<Uuid>,
    pub name: String,
    pub kind: FlowKind,
    pub icon: Option<String>,
    pub color: Option<String>,
    pub is_system: bool,
    pub archived_at: Option<DateTime<Utc>>,
    pub sort_order: i32,
    /// Bumped on every write. A client sends back the version it edited, so a
    /// write built on a copy that is no longer current can be refused rather
    /// than silently overwriting whoever got there first.
    pub version: i32,
}

#[derive(Debug, Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct Transaction {
    pub id: Uuid,
    pub account_id: Uuid,
    pub account_name: String,
    pub to_account_id: Option<Uuid>,
    pub to_account_name: Option<String>,
    pub kind: TxnKind,
    #[serde(serialize_with = "crate::money::serde_fixed::serialize")]
    pub amount: Decimal,
    pub currency: String,
    pub occurred_on: NaiveDate,
    /// Local time of day, when it is known.
    pub occurred_time: Option<chrono::NaiveTime>,
    pub category_id: Option<Uuid>,
    pub category_name: Option<String>,
    pub category_icon: Option<String>,
    pub category_color: Option<String>,
    pub parent_category_name: Option<String>,
    /// A subcategory without a colour of its own is shown in its parent's,
    /// which is how the categories page already presents it.
    pub parent_category_color: Option<String>,
    pub payee: Option<String>,
    pub notes: Option<String>,
    pub receipt_url: Option<String>,
    pub recurring_id: Option<Uuid>,
    /// Who recorded it. Only differs from the caller in a household view.
    pub owner_id: Uuid,
    pub owner_name: String,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
    /// Bumped on every write. A client sends back the version it edited, so a
    /// write built on a copy that is no longer current can be refused rather
    /// than silently overwriting whoever got there first.
    pub version: i32,
}

#[derive(Debug, Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct RecurringTransaction {
    pub id: Uuid,
    pub account_id: Uuid,
    pub account_name: String,
    pub to_account_id: Option<Uuid>,
    pub kind: TxnKind,
    #[serde(serialize_with = "crate::money::serde_fixed::serialize")]
    pub amount: Decimal,
    pub currency: String,
    pub category_id: Option<Uuid>,
    pub category_name: Option<String>,
    pub payee: Option<String>,
    pub notes: Option<String>,
    pub frequency: RecurFreq,
    pub interval_n: i32,
    pub start_date: NaiveDate,
    pub end_date: Option<NaiveDate>,
    pub next_due_date: NaiveDate,
    pub archived_at: Option<DateTime<Utc>>,
    /// Bumped on every write. A client sends back the version it edited, so a
    /// write built on a copy that is no longer current can be refused rather
    /// than silently overwriting whoever got there first.
    pub version: i32,
}

#[derive(Debug, Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct Budget {
    pub id: Uuid,
    pub category_id: Uuid,
    pub category_name: String,
    pub category_icon: Option<String>,
    pub category_color: Option<String>,
    #[serde(serialize_with = "crate::money::serde_fixed::serialize")]
    pub amount: Decimal,
    pub period: BudgetPeriod,
    pub period_year: Option<i32>,
    pub period_month: Option<i16>,
    #[serde(serialize_with = "crate::money::serde_fixed::serialize")]
    pub spent: Decimal,
    pub transaction_count: i64,
    /// Bumped on every write. A client sends back the version it edited, so a
    /// write built on a copy that is no longer current can be refused rather
    /// than silently overwriting whoever got there first.
    pub version: i32,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Paginated<T> {
    pub items: Vec<T>,
    pub total: i64,
    pub limit: i64,
    pub offset: i64,
}

#[derive(Debug, sqlx::FromRow)]
pub struct InvestmentRow {
    pub id: Uuid,
    pub account_id: Option<Uuid>,
    pub account_name: Option<String>,
    pub name: String,
    pub kind: InvestmentKind,
    pub currency: String,
    pub principal: Decimal,
    pub monthly_contribution: Decimal,
    pub rate_percent: Decimal,
    pub compounding: CompoundingFreq,
    pub start_date: NaiveDate,
    pub maturity_date: Option<NaiveDate>,
    pub current_value_override: Option<Decimal>,
    pub notes: Option<String>,
    pub archived_at: Option<DateTime<Utc>>,
    pub version: i32,
}

/// An investment plus everything derived from its terms as of today.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Investment {
    pub id: Uuid,
    pub account_id: Option<Uuid>,
    pub account_name: Option<String>,
    pub name: String,
    pub kind: InvestmentKind,
    pub currency: String,
    #[serde(serialize_with = "crate::money::serde_fixed::serialize")]
    pub principal: Decimal,
    #[serde(serialize_with = "crate::money::serde_fixed::serialize")]
    pub monthly_contribution: Decimal,
    pub rate_percent: Decimal,
    pub compounding: CompoundingFreq,
    pub start_date: NaiveDate,
    pub maturity_date: Option<NaiveDate>,
    pub notes: Option<String>,
    pub archived_at: Option<DateTime<Utc>>,

    /// Money actually put in so far.
    #[serde(serialize_with = "crate::money::serde_fixed::serialize")]
    pub invested: Decimal,
    /// What it is worth today.
    #[serde(serialize_with = "crate::money::serde_fixed::serialize")]
    pub current_value: Decimal,
    /// What it will be worth at maturity, when there is one.
    #[serde(serialize_with = "crate::money::serde_fixed::option::serialize")]
    pub maturity_value: Option<Decimal>,
    #[serde(serialize_with = "crate::money::serde_fixed::serialize")]
    pub gain: Decimal,
    pub gain_percent: Option<Decimal>,
    pub annualised_percent: Option<Decimal>,
    /// True when the value is user-stated rather than projected.
    pub is_manual_value: bool,
    pub days_to_maturity: Option<i64>,
    /// Converted into the user's base currency for totals.
    #[serde(serialize_with = "crate::money::serde_fixed::option::serialize")]
    pub base_current_value: Option<Decimal>,
    /// Bumped on every write. A client sends back the version it edited, so a
    /// write built on a copy that is no longer current can be refused rather
    /// than silently overwriting whoever got there first.
    pub version: i32,
}
