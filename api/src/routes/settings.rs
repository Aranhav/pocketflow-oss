use axum::extract::State;
use axum::http::header;
use axum::response::{IntoResponse, Response};
use axum::Json;
use serde::Deserialize;
use uuid::Uuid;
use validator::Validate;

use crate::auth::AuthUser;
use crate::error::{ApiError, ApiResult};
use crate::models::UserSettings;
use crate::state::AppState;

#[derive(Debug, Deserialize, Validate)]
#[serde(rename_all = "camelCase")]
pub struct SettingsPatch {
    #[validate(length(min = 1, max = 80))]
    pub name: Option<String>,
    #[validate(length(equal = 3))]
    pub default_currency: Option<String>,
    #[validate(range(min = 1, max = 28))]
    pub financial_period_start_day: Option<i16>,
    pub theme: Option<String>,
    pub locale: Option<String>,
    pub timezone: Option<String>,
    /// Optional field with a nullable value: `#[serde(default, deserialize_with)]`
    /// would be the purist route, but a paired flag reads plainly. The client
    /// sends `defaultAccountIdSet: true` when it means to change it.
    pub default_account_id: Option<Uuid>,
    #[serde(default)]
    pub default_account_id_set: bool,
}

pub async fn update(
    State(state): State<AppState>,
    user: AuthUser,
    Json(body): Json<SettingsPatch>,
) -> ApiResult<Json<UserSettings>> {
    body.validate()
        .map_err(|e| ApiError::unprocessable(super::first_validation_error(&e)))?;

    if let Some(theme) = &body.theme {
        if !["light", "dark", "system"].contains(&theme.as_str()) {
            return Err(ApiError::unprocessable("Theme must be light, dark or system"));
        }
    }

    let mut tx = state.user_tx(user.id).await?;

    if let Some(name) = body.name.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        sqlx::query("UPDATE users SET name = $2 WHERE id = $1")
            .bind(user.id)
            .bind(name)
            .execute(&mut *tx)
            .await?;
    }

    let settings = sqlx::query_as::<_, UserSettings>(
        "UPDATE user_settings SET
            default_currency           = COALESCE($2, default_currency),
            financial_period_start_day = COALESCE($3, financial_period_start_day),
            theme                      = COALESCE($4, theme),
            locale                     = COALESCE($5, locale),
            timezone                   = COALESCE($6, timezone),
            -- Not COALESCEd: a null here means unset, which the user may choose.
            default_account_id         = CASE WHEN $8 THEN $7 ELSE default_account_id END,
            updated_at                 = now()
         WHERE user_id = $1
         RETURNING default_currency, financial_period_start_day, theme, locale, timezone,
                   default_account_id",
    )
    .bind(user.id)
    .bind(body.default_currency.map(|c| c.to_uppercase()))
    .bind(body.financial_period_start_day)
    .bind(body.theme)
    .bind(body.locale)
    .bind(body.timezone)
    .bind(body.default_account_id)
    .bind(body.default_account_id_set)
    .fetch_one(&mut *tx)
    .await?;

    tx.commit().await?;
    Ok(Json(settings))
}

/// CSV export in the same shape Money Manager uses, so the data can go back out
/// the way it came in.
pub async fn export_csv(
    State(state): State<AppState>,
    user: AuthUser,
) -> ApiResult<Response> {
    let mut tx = state.user_tx(user.id).await?;
    let rows: Vec<(
        chrono::NaiveDate,
        String,
        Option<String>,
        Option<String>,
        Option<String>,
        rust_decimal::Decimal,
        String,
        Option<String>,
    )> = sqlx::query_as(
        "SELECT t.occurred_on,
                a.name,
                CASE WHEN t.kind = 'transfer' THEN ta.name
                     ELSE COALESCE(pc.name, c.name) END,
                CASE WHEN t.kind = 'transfer' THEN NULL
                     WHEN pc.name IS NOT NULL THEN c.name ELSE NULL END,
                t.payee,
                t.amount,
                CASE t.kind WHEN 'income' THEN 'Income'
                            WHEN 'expense' THEN 'Expense'
                            ELSE 'Transfer-Out' END,
                t.notes
         FROM transactions t
         JOIN accounts a ON a.id = t.account_id
         LEFT JOIN accounts ta ON ta.id = t.to_account_id
         LEFT JOIN categories c ON c.id = t.category_id
         LEFT JOIN categories pc ON pc.id = c.parent_id
         WHERE t.user_id = $1
         ORDER BY t.occurred_on DESC, t.created_at DESC",
    )
    .bind(user.id)
    .fetch_all(&mut *tx)
    .await?;
    tx.commit().await?;

    let mut writer = csv::Writer::from_writer(Vec::new());
    writer
        .write_record([
            "Date", "Account", "Category", "Subcategory", "Note", "Amount",
            "Income/Expense", "Description",
        ])
        .map_err(|e| ApiError::Other(e.into()))?;

    for (date, account, category, subcategory, note, amount, kind, description) in rows {
        writer
            .write_record([
                date.format("%Y-%m-%d").to_string(),
                account,
                category.unwrap_or_default(),
                subcategory.unwrap_or_default(),
                note.unwrap_or_default(),
                amount.to_string(),
                kind,
                description.unwrap_or_default(),
            ])
            .map_err(|e| ApiError::Other(e.into()))?;
    }

    let body = writer
        .into_inner()
        .map_err(|e| ApiError::Other(anyhow::anyhow!("{e}")))?;

    Ok((
        [
            (header::CONTENT_TYPE, "text/csv; charset=utf-8"),
            (
                header::CONTENT_DISPOSITION,
                "attachment; filename=\"pocketflow-export.csv\"",
            ),
        ],
        body,
    )
        .into_response())
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DangerBody {
    pub confirm: String,
}

/// Wipes ledger data but keeps the account itself. Requires the literal word
/// DELETE, so a stray click cannot destroy a history.
pub async fn clear_data(
    State(state): State<AppState>,
    user: AuthUser,
    Json(body): Json<DangerBody>,
) -> ApiResult<Json<serde_json::Value>> {
    if body.confirm.trim() != "DELETE" {
        return Err(ApiError::bad_request("Type DELETE to confirm"));
    }

    // Ordered so that foreign keys are satisfied without relying on cascades.
    let mut tx = state.user_tx(user.id).await?;
    for statement in [
        "DELETE FROM transactions WHERE user_id = $1",
        "DELETE FROM recurring_transactions WHERE user_id = $1",
        "DELETE FROM budgets WHERE user_id = $1",
        "DELETE FROM account_groups WHERE user_id = $1",
        "DELETE FROM accounts WHERE user_id = $1",
        "DELETE FROM categories WHERE user_id = $1",
    ] {
        sqlx::query(statement)
            .bind(user.id)
            .execute(&mut *tx)
            .await?;
    }
    crate::seed::seed_default_categories(&mut tx, user.id).await?;
    crate::seed::seed_default_accounts(&mut tx, user.id, "INR").await?;
    tx.commit().await?;

    Ok(Json(serde_json::json!({ "ok": true })))
}

pub async fn currencies() -> Json<serde_json::Value> {
    Json(serde_json::json!(crate::currencies::ALL))
}
