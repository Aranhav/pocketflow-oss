use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::Json;
use serde_json::json;

#[derive(Debug, thiserror::Error)]
pub enum ApiError {
    #[error("{0}")]
    BadRequest(String),
    #[error("unauthorized")]
    Unauthorized,
    #[error("forbidden")]
    Forbidden,
    #[error("{0} not found")]
    NotFound(&'static str),
    #[error("{0}")]
    UnprocessableEntity(String),
    /// The record changed since the caller last read it. Carries what the
    /// server currently holds, so the client can show both sides rather than
    /// just reporting a failure the user cannot act on.
    #[error("{message}")]
    Conflict {
        message: String,
        current: Option<serde_json::Value>,
    },
    #[error("payload too large")]
    PayloadTooLarge,
    #[error(transparent)]
    Database(#[from] sqlx::Error),
    #[error(transparent)]
    Other(#[from] anyhow::Error),
}

impl ApiError {
    pub fn bad_request(msg: impl Into<String>) -> Self {
        Self::BadRequest(msg.into())
    }
    pub fn unprocessable(msg: impl Into<String>) -> Self {
        Self::UnprocessableEntity(msg.into())
    }
    /// Built from the record as it now stands, so the caller can compare.
    pub fn conflict<T: serde::Serialize>(what: &str, current: &T) -> Self {
        Self::Conflict {
            message: format!(
                "This {} was changed somewhere else since you edited it.",
                what.to_lowercase()
            ),
            current: serde_json::to_value(current).ok(),
        }
    }
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        // Map unique-violation to a 409 so racing writers get a sensible answer
        // instead of a 500 (the legacy read-then-write checks raced silently).
        // A conflict answers with more than a message: the caller needs the
        // record as it stands to show what it would be overwriting.
        if let ApiError::Conflict { message, current } = &self {
            return (
                StatusCode::CONFLICT,
                Json(json!({ "error": message, "current": current })),
            )
                .into_response();
        }

        let (status, message) = match &self {
            ApiError::BadRequest(m) => (StatusCode::BAD_REQUEST, m.clone()),
            ApiError::Unauthorized => (StatusCode::UNAUTHORIZED, "Unauthorized".into()),
            ApiError::Forbidden => (StatusCode::FORBIDDEN, "Forbidden".into()),
            ApiError::NotFound(what) => (StatusCode::NOT_FOUND, format!("{what} not found")),
            ApiError::UnprocessableEntity(m) => (StatusCode::UNPROCESSABLE_ENTITY, m.clone()),
            // Answered above, where the current record is attached.
            ApiError::Conflict { message, .. } => (StatusCode::CONFLICT, message.clone()),
            ApiError::PayloadTooLarge => {
                (StatusCode::PAYLOAD_TOO_LARGE, "File is too large".into())
            }
            ApiError::Database(sqlx::Error::RowNotFound) => {
                (StatusCode::NOT_FOUND, "Not found".into())
            }
            ApiError::Database(e) => {
                if let Some(db) = e.as_database_error() {
                    match db.code().as_deref() {
                        Some("23505") => (StatusCode::CONFLICT, unique_message(db.constraint())),
                        Some("23503") => (
                            StatusCode::UNPROCESSABLE_ENTITY,
                            "Referenced record does not exist".into(),
                        ),
                        Some("23514") => (
                            StatusCode::UNPROCESSABLE_ENTITY,
                            check_message(db.constraint()),
                        ),
                        _ => {
                            tracing::error!(error = %e, "database error");
                            (StatusCode::INTERNAL_SERVER_ERROR, "Something went wrong".into())
                        }
                    }
                } else {
                    tracing::error!(error = %e, "database error");
                    (StatusCode::INTERNAL_SERVER_ERROR, "Something went wrong".into())
                }
            }
            ApiError::Other(e) => {
                tracing::error!(error = ?e, "unhandled error");
                (StatusCode::INTERNAL_SERVER_ERROR, "Something went wrong".into())
            }
        };

        (status, Json(json!({ "error": message }))).into_response()
    }
}

fn unique_message(constraint: Option<&str>) -> String {
    match constraint {
        Some("users_email_normalized_key") => "That email is already registered".into(),
        Some("accounts_user_name_key") => "You already have an account with that name".into(),
        Some("account_groups_user_name_key") => "You already have a group with that name".into(),
        Some("categories_user_parent_name_key") => {
            "You already have a category with that name".into()
        }
        Some("budgets_unique_active") => {
            "A budget already exists for this category and period".into()
        }
        _ => "That record already exists".into(),
    }
}

fn check_message(constraint: Option<&str>) -> String {
    match constraint {
        Some("txn_transfer_shape") => {
            "A transfer needs a different destination account".into()
        }
        Some("txn_category_shape") => "Transfers do not take a category".into(),
        Some("transactions_amount_check") => "Amount must be greater than zero".into(),
        Some("recur_end_after_start") => "End date must be on or after the start date".into(),
        _ => "That value is not allowed".into(),
    }
}

pub type ApiResult<T> = Result<T, ApiError>;
