pub mod accounts;
pub mod auth;
pub mod budgets;
pub mod calc;
pub mod categories;
pub mod fx;
pub mod households;
pub mod imports;
pub mod investments;
pub mod recurring;
pub mod reports;
pub mod settings;
pub mod transactions;

use axum::routing::{delete, get, patch, post, put};
use axum::Router;

use crate::state::AppState;

pub fn router() -> Router<AppState> {
    Router::new()
        // auth
        .route("/auth/register", post(auth::register))
        .route("/auth/login", post(auth::login))
        .route("/auth/refresh", post(auth::refresh))
        .route("/auth/logout", post(auth::logout))
        .route("/auth/me", get(auth::me))
        .route("/auth/password", put(auth::change_password))
        // accounts
        .route("/accounts", get(accounts::list).post(accounts::create))
        .route(
            "/accounts/{id}",
            patch(accounts::update).delete(accounts::archive),
        )
        .route("/accounts/{id}/restore", post(accounts::restore))
        .route("/accounts/{id}/destroy", delete(accounts::destroy))
        .route(
            "/account-groups",
            get(accounts::list_groups).post(accounts::create_group),
        )
        .route(
            "/account-groups/{id}",
            put(accounts::update_group).delete(accounts::delete_group),
        )
        // categories
        .route("/categories", get(categories::list).post(categories::create))
        .route(
            "/categories/{id}",
            patch(categories::update).delete(categories::archive),
        )
        .route("/categories/{id}/restore", post(categories::restore))
        // transactions
        .route(
            "/transactions",
            get(transactions::list).post(transactions::create),
        )
        // Before the {id} route, or "payees" would be read as an id.
        .route("/transactions/payees", get(transactions::payees))
        .route(
            "/transactions/{id}",
            get(transactions::get)
                .put(transactions::update)
                .delete(transactions::remove),
        )
        // recurring
        .route("/recurring", get(recurring::list).post(recurring::create))
        .route(
            "/recurring/{id}",
            patch(recurring::update).delete(recurring::archive),
        )
        .route("/recurring/run", post(recurring::run_now))
        // budgets
        .route("/budgets", get(budgets::list).post(budgets::create))
        .route("/budgets/{id}", patch(budgets::update).delete(budgets::archive))
        // reports
        .route("/reports/dashboard", get(reports::dashboard))
        .route("/reports/expense-by-category", get(reports::expense_by_category))
        .route("/reports/income-by-category", get(reports::income_by_category))
        .route("/reports/income-vs-expense", get(reports::income_vs_expense))
        .route("/reports/balance-history", get(reports::balance_history))
        // imports
        .route("/imports/preview", post(imports::preview))
        .route("/imports/{id}/commit", post(imports::commit))
        .route("/imports/{id}/discard", post(imports::discard))
        .route("/imports/{id}/undo", post(imports::undo))
        .route("/imports", get(imports::history))
        // investments
        .route("/investments", get(investments::list).post(investments::create))
        .route(
            "/investments/{id}",
            put(investments::update).delete(investments::archive),
        )
        .route("/calc/loan", get(calc::loan))
        // household
        .route("/household", get(households::status).post(households::create))
        .route("/household/invite", post(households::invite))
        .route("/household/join", post(households::join))
        .route("/household/leave", post(households::leave))
        .route(
            "/household/members/{id}",
            patch(households::set_role).delete(households::remove_member),
        )
        // currency
        .route("/fx/rates", get(fx::latest))
        .route("/fx/convert", get(fx::convert))
        .route("/fx/refresh", post(fx::refresh))
        // settings
        .route("/settings", patch(settings::update))
        .route("/settings/export", get(settings::export_csv))
        .route("/settings/currencies", get(settings::currencies))
        .route("/settings/data", delete(settings::clear_data))
}

/// Surfaces the first validator message so the client can show something
/// specific instead of a generic "invalid input".
pub fn first_validation_error(errors: &validator::ValidationErrors) -> String {
    for (field, kind) in errors.errors() {
        if let validator::ValidationErrorsKind::Field(items) = kind {
            if let Some(item) = items.first() {
                if let Some(message) = &item.message {
                    return message.to_string();
                }
                return format!("{field} is not valid");
            }
        }
    }
    "Some fields are not valid".to_string()
}
