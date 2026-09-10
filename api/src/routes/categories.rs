use axum::extract::{Path, State};
use axum::Json;
use serde::Deserialize;
use uuid::Uuid;
use validator::Validate;

use crate::auth::AuthUser;
use crate::error::{ApiError, ApiResult};
use crate::models::{Category, FlowKind};
use crate::state::AppState;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ListQuery {
    #[serde(default)]
    pub include_archived: bool,
}

pub async fn list(
    State(state): State<AppState>,
    user: AuthUser,
    axum::extract::Query(q): axum::extract::Query<ListQuery>,
) -> ApiResult<Json<Vec<Category>>> {
    let mut tx = state.user_tx(user.id).await?;
    let rows = sqlx::query_as::<_, Category>(
        "SELECT id, parent_id, name, kind, icon, color, is_system, archived_at, sort_order, version
         FROM categories WHERE user_id = $1 AND ($2 OR archived_at IS NULL)
         ORDER BY kind, sort_order, name",
    )
    .bind(user.id)
    .bind(q.include_archived)
    .fetch_all(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(Json(rows))
}

#[derive(Debug, Deserialize, Validate)]
#[serde(rename_all = "camelCase")]
pub struct CategoryBody {
    #[validate(length(min = 1, max = 60, message = "Name is required"))]
    pub name: String,
    pub kind: FlowKind,
    pub parent_id: Option<Uuid>,
    pub icon: Option<String>,
    pub color: Option<String>,
}

pub async fn create(
    State(state): State<AppState>,
    user: AuthUser,
    Json(body): Json<CategoryBody>,
) -> ApiResult<Json<Category>> {
    body.validate()
        .map_err(|e| ApiError::unprocessable(super::first_validation_error(&e)))?;

    let mut tx = state.user_tx(user.id).await?;

    // Categories are two levels deep at most: a subcategory of a subcategory
    // would render as an orphan in every picker in the UI.
    if let Some(parent_id) = body.parent_id {
        let parent = sqlx::query_as::<_, (Option<Uuid>, FlowKind)>(
            "SELECT parent_id, kind FROM categories WHERE id = $1 AND user_id = $2",
        )
        .bind(parent_id)
        .bind(user.id)
        .fetch_optional(&mut *tx)
        .await?
        .ok_or(ApiError::NotFound("Parent category"))?;

        if parent.0.is_some() {
            return Err(ApiError::unprocessable(
                "A subcategory cannot have subcategories of its own",
            ));
        }
        if parent.1 != body.kind {
            return Err(ApiError::unprocessable(
                "A subcategory must be the same type as its parent",
            ));
        }
    }

    let id: Uuid = sqlx::query_scalar(
        "INSERT INTO categories (user_id, parent_id, name, kind, icon, color, sort_order)
         VALUES ($1,$2,$3,$4,$5,$6,
                 COALESCE((SELECT MAX(sort_order)+1 FROM categories WHERE user_id=$1), 0))
         RETURNING id",
    )
    .bind(user.id)
    .bind(body.parent_id)
    .bind(body.name.trim())
    .bind(body.kind)
    .bind(body.icon.as_deref())
    .bind(body.color.as_deref())
    .fetch_one(&mut *tx)
    .await?;

    let created = fetch_one(&mut tx, user.id, id).await?;
    tx.commit().await?;
    Ok(Json(created))
}

#[derive(Debug, Deserialize, Validate)]
#[serde(rename_all = "camelCase")]
pub struct CategoryPatch {
    #[validate(length(min = 1, max = 60))]
    pub name: Option<String>,
    pub icon: Option<String>,
    pub color: Option<String>,
    pub sort_order: Option<i32>,
    /// The version this edit was composed against; see the transaction patch.
    pub version: Option<i32>,
}

pub async fn update(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
    Json(body): Json<CategoryPatch>,
) -> ApiResult<Json<Category>> {
    body.validate()
        .map_err(|e| ApiError::unprocessable(super::first_validation_error(&e)))?;

    let mut tx = state.user_tx(user.id).await?;
    let affected = sqlx::query(
        "UPDATE categories SET
            name       = COALESCE($3, name),
            icon       = COALESCE($4, icon),
            color      = COALESCE($5, color),
            sort_order = COALESCE($6, sort_order),
            version    = version + 1
         WHERE id = $1 AND user_id = $2
           AND ($7::int IS NULL OR version = $7)",
    )
    .bind(id)
    .bind(user.id)
    .bind(body.name.as_deref().map(str::trim))
    .bind(body.icon.as_deref())
    .bind(body.color.as_deref())
    .bind(body.sort_order)
    .bind(body.version)
    .execute(&mut *tx)
    .await?
    .rows_affected();

    if affected == 0 {
        if body.version.is_some() {
            if let Ok(current) = fetch_one(&mut tx, user.id, id).await {
                return Err(ApiError::conflict("category", &current));
            }
        }
        return Err(ApiError::NotFound("Category"));
    }
    let updated = fetch_one(&mut tx, user.id, id).await?;
    tx.commit().await?;
    Ok(Json(updated))
}

pub async fn archive(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
) -> ApiResult<Json<serde_json::Value>> {
    // Archiving rather than deleting keeps historical transactions labelled.
    let mut tx = state.user_tx(user.id).await?;
    let affected = sqlx::query(
        "UPDATE categories SET archived_at = now()
         WHERE id = $1 AND user_id = $2 AND archived_at IS NULL",
    )
    .bind(id)
    .bind(user.id)
    .execute(&mut *tx)
    .await?
    .rows_affected();

    if affected == 0 {
        return Err(ApiError::NotFound("Category"));
    }

    sqlx::query(
        "UPDATE categories SET archived_at = now() WHERE parent_id = $1 AND archived_at IS NULL",
    )
    .bind(id)
    .execute(&mut *tx)
    .await?;

    tx.commit().await?;
    Ok(Json(serde_json::json!({ "ok": true })))
}

/// Restores an archived category and, if its parent is archived too, the parent
/// with it -- otherwise the category would come back invisible.
pub async fn restore(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
) -> ApiResult<Json<Category>> {
    let mut tx = state.user_tx(user.id).await?;
    let affected = sqlx::query(
        "UPDATE categories SET archived_at = NULL
         WHERE id = $1 AND user_id = $2 AND archived_at IS NOT NULL",
    )
    .bind(id)
    .bind(user.id)
    .execute(&mut *tx)
    .await?
    .rows_affected();

    if affected == 0 {
        return Err(ApiError::NotFound("Archived category"));
    }

    sqlx::query(
        "UPDATE categories SET archived_at = NULL
         WHERE id = (SELECT parent_id FROM categories WHERE id = $1) AND user_id = $2",
    )
    .bind(id)
    .bind(user.id)
    .execute(&mut *tx)
    .await?;

    let restored = fetch_one(&mut tx, user.id, id).await?;
    tx.commit().await?;
    Ok(Json(restored))
}

async fn fetch_one(
    tx: &mut crate::state::Tx,
    user_id: Uuid,
    id: Uuid,
) -> ApiResult<Category> {
    sqlx::query_as::<_, Category>(
        "SELECT id, parent_id, name, kind, icon, color, is_system, archived_at, sort_order
         FROM categories WHERE id = $1 AND user_id = $2",
    )
    .bind(id)
    .bind(user_id)
    .fetch_optional(&mut **tx)
    .await?
    .ok_or(ApiError::NotFound("Category"))
}
