use axum::extract::{Path, State};
use axum::Json;
use chrono::{DateTime, Duration, Utc};
use rand::Rng;
use serde::{Deserialize, Serialize};
use uuid::Uuid;
use validator::Validate;

use crate::auth::AuthUser;
use crate::error::{ApiError, ApiResult};
use crate::state::AppState;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, sqlx::Type)]
#[sqlx(type_name = "household_role", rename_all = "snake_case")]
#[serde(rename_all = "snake_case")]
pub enum HouseholdRole {
    Owner,
    Adult,
    Child,
}

impl HouseholdRole {
    /// Owners and adults see the whole household; children see themselves.
    fn sees_everyone(self) -> bool {
        matches!(self, Self::Owner | Self::Adult)
    }
}

#[derive(Debug, Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct Member {
    pub user_id: Uuid,
    pub name: String,
    pub email: String,
    pub role: HouseholdRole,
    pub joined_at: DateTime<Utc>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Household {
    pub id: Uuid,
    pub name: String,
    pub role: HouseholdRole,
    /// Whether this member may view the combined household view at all.
    pub can_view_all: bool,
    pub can_manage: bool,
    pub members: Vec<Member>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HouseholdStatus {
    pub household: Option<Household>,
}

async fn load(state: &AppState, user_id: Uuid) -> ApiResult<Option<Household>> {
    let mut tx = state.user_tx(user_id).await?;

    let row: Option<(Uuid, String, HouseholdRole)> = sqlx::query_as(
        "SELECT h.id, h.name, m.role
         FROM household_members m
         JOIN households h ON h.id = m.household_id
         WHERE m.user_id = $1",
    )
    .bind(user_id)
    .fetch_optional(&mut *tx)
    .await?;

    let Some((id, name, role)) = row else {
        tx.commit().await?;
        return Ok(None);
    };

    // Reading the roster needs the names of other members, which only the
    // household scope exposes.
    tx.commit().await?;
    let mut tx = state
        .scoped_tx(user_id, crate::state::Scope::Household)
        .await?;

    let members = sqlx::query_as::<_, Member>(
        "SELECT m.user_id, u.name, u.email, m.role, m.joined_at
         FROM household_members m
         JOIN users u ON u.id = m.user_id
         WHERE m.household_id = $1
         ORDER BY m.role, u.name",
    )
    .bind(id)
    .fetch_all(&mut *tx)
    .await?;

    tx.commit().await?;

    Ok(Some(Household {
        id,
        name,
        role,
        can_view_all: role.sees_everyone(),
        can_manage: role == HouseholdRole::Owner,
        members,
    }))
}

pub async fn status(
    State(state): State<AppState>,
    user: AuthUser,
) -> ApiResult<Json<HouseholdStatus>> {
    Ok(Json(HouseholdStatus {
        household: load(&state, user.id).await?,
    }))
}

#[derive(Debug, Deserialize, Validate)]
#[serde(rename_all = "camelCase")]
pub struct CreateBody {
    #[validate(length(min = 1, max = 60, message = "Give the household a name"))]
    pub name: String,
}

pub async fn create(
    State(state): State<AppState>,
    user: AuthUser,
    Json(body): Json<CreateBody>,
) -> ApiResult<Json<HouseholdStatus>> {
    body.validate()
        .map_err(|e| ApiError::unprocessable(super::first_validation_error(&e)))?;

    // Creating a household and joining it as owner must happen together, or a
    // failure would leave an orphan household nobody can reach.
    let mut tx = state.system_tx().await?;

    let existing: Option<Uuid> =
        sqlx::query_scalar("SELECT household_id FROM household_members WHERE user_id = $1")
            .bind(user.id)
            .fetch_optional(&mut *tx)
            .await?;
    if existing.is_some() {
        return Err(ApiError::unprocessable(
            "You are already in a household. Leave it before starting another.",
        ));
    }

    let id: Uuid = sqlx::query_scalar(
        "INSERT INTO households (name, created_by) VALUES ($1, $2) RETURNING id",
    )
    .bind(body.name.trim())
    .bind(user.id)
    .fetch_one(&mut *tx)
    .await?;

    sqlx::query(
        "INSERT INTO household_members (household_id, user_id, role) VALUES ($1, $2, 'owner')",
    )
    .bind(id)
    .bind(user.id)
    .execute(&mut *tx)
    .await?;

    tx.commit().await?;

    Ok(Json(HouseholdStatus {
        household: load(&state, user.id).await?,
    }))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InviteBody {
    pub role: HouseholdRole,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Invite {
    pub code: String,
    pub role: HouseholdRole,
    pub expires_at: DateTime<Utc>,
}

/// Unambiguous alphabet: no O/0, I/1, so a code read aloud or copied off a
/// screen cannot be mistyped into someone else's household.
const CODE_ALPHABET: &[u8] = b"ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

fn invite_code() -> String {
    let mut rng = rand::rng();
    (0..8)
        .map(|_| CODE_ALPHABET[rng.random_range(0..CODE_ALPHABET.len())] as char)
        .collect()
}

pub async fn invite(
    State(state): State<AppState>,
    user: AuthUser,
    Json(body): Json<InviteBody>,
) -> ApiResult<Json<Invite>> {
    let household = load(&state, user.id)
        .await?
        .ok_or_else(|| ApiError::unprocessable("You are not in a household"))?;
    if !household.can_manage {
        return Err(ApiError::Forbidden);
    }

    let code = invite_code();
    let expires_at = Utc::now() + Duration::days(7);

    let mut tx = state.user_tx(user.id).await?;
    sqlx::query(
        "INSERT INTO household_invites (household_id, code, role, created_by, expires_at)
         VALUES ($1, $2, $3, $4, $5)",
    )
    .bind(household.id)
    .bind(&code)
    .bind(body.role)
    .bind(user.id)
    .bind(expires_at)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;

    Ok(Json(Invite {
        code,
        role: body.role,
        expires_at,
    }))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct JoinBody {
    pub code: String,
}

pub async fn join(
    State(state): State<AppState>,
    user: AuthUser,
    Json(body): Json<JoinBody>,
) -> ApiResult<Json<HouseholdStatus>> {
    // Redeeming an invite means reading a row that belongs to a household the
    // caller is not yet in, so it runs under the system role. The code itself
    // is the authorisation.
    let mut tx = state.system_tx().await?;

    let already: Option<Uuid> =
        sqlx::query_scalar("SELECT household_id FROM household_members WHERE user_id = $1")
            .bind(user.id)
            .fetch_optional(&mut *tx)
            .await?;
    if already.is_some() {
        return Err(ApiError::unprocessable(
            "You are already in a household. Leave it first.",
        ));
    }

    // Claim the invite atomically so a code cannot be redeemed twice.
    let claimed: Option<(Uuid, HouseholdRole)> = sqlx::query_as(
        "UPDATE household_invites
         SET accepted_by = $2, accepted_at = now()
         WHERE upper(code) = upper($1) AND accepted_by IS NULL AND expires_at > now()
         RETURNING household_id, role",
    )
    .bind(body.code.trim())
    .bind(user.id)
    .fetch_optional(&mut *tx)
    .await?;

    let (household_id, role) = claimed.ok_or_else(|| {
        ApiError::bad_request("That invite code is not valid, or it has already been used")
    })?;

    sqlx::query("INSERT INTO household_members (household_id, user_id, role) VALUES ($1,$2,$3)")
        .bind(household_id)
        .bind(user.id)
        .bind(role)
        .execute(&mut *tx)
        .await?;

    tx.commit().await?;

    Ok(Json(HouseholdStatus {
        household: load(&state, user.id).await?,
    }))
}

pub async fn leave(
    State(state): State<AppState>,
    user: AuthUser,
) -> ApiResult<Json<serde_json::Value>> {
    let household = load(&state, user.id)
        .await?
        .ok_or_else(|| ApiError::unprocessable("You are not in a household"))?;

    // The last owner leaving would strand everyone else with no one able to
    // manage the household.
    if household.role == HouseholdRole::Owner {
        let other_owners = household
            .members
            .iter()
            .filter(|m| m.role == HouseholdRole::Owner && m.user_id != user.id)
            .count();
        if other_owners == 0 && household.members.len() > 1 {
            return Err(ApiError::unprocessable(
                "Make someone else an owner before you leave, or remove the others first.",
            ));
        }
    }

    let mut tx = state.system_tx().await?;
    sqlx::query("DELETE FROM household_members WHERE user_id = $1")
        .bind(user.id)
        .execute(&mut *tx)
        .await?;
    // A household with nobody left in it serves no purpose.
    sqlx::query(
        "DELETE FROM households h
         WHERE h.id = $1 AND NOT EXISTS (
             SELECT 1 FROM household_members m WHERE m.household_id = h.id
         )",
    )
    .bind(household.id)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;

    Ok(Json(serde_json::json!({ "ok": true })))
}

pub async fn remove_member(
    State(state): State<AppState>,
    user: AuthUser,
    Path(member_id): Path<Uuid>,
) -> ApiResult<Json<serde_json::Value>> {
    let household = load(&state, user.id)
        .await?
        .ok_or_else(|| ApiError::unprocessable("You are not in a household"))?;
    if !household.can_manage {
        return Err(ApiError::Forbidden);
    }
    if member_id == user.id {
        return Err(ApiError::unprocessable(
            "Use 'leave household' to remove yourself.",
        ));
    }

    let mut tx = state.system_tx().await?;
    let affected = sqlx::query(
        "DELETE FROM household_members WHERE household_id = $1 AND user_id = $2",
    )
    .bind(household.id)
    .bind(member_id)
    .execute(&mut *tx)
    .await?
    .rows_affected();
    tx.commit().await?;

    if affected == 0 {
        return Err(ApiError::NotFound("Member"));
    }
    Ok(Json(serde_json::json!({ "ok": true })))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RoleBody {
    pub role: HouseholdRole,
}

pub async fn set_role(
    State(state): State<AppState>,
    user: AuthUser,
    Path(member_id): Path<Uuid>,
    Json(body): Json<RoleBody>,
) -> ApiResult<Json<serde_json::Value>> {
    let household = load(&state, user.id)
        .await?
        .ok_or_else(|| ApiError::unprocessable("You are not in a household"))?;
    if !household.can_manage {
        return Err(ApiError::Forbidden);
    }
    if member_id == user.id {
        return Err(ApiError::unprocessable("You cannot change your own role."));
    }

    let mut tx = state.system_tx().await?;
    let affected = sqlx::query(
        "UPDATE household_members SET role = $3 WHERE household_id = $1 AND user_id = $2",
    )
    .bind(household.id)
    .bind(member_id)
    .bind(body.role)
    .execute(&mut *tx)
    .await?
    .rows_affected();
    tx.commit().await?;

    if affected == 0 {
        return Err(ApiError::NotFound("Member"));
    }
    Ok(Json(serde_json::json!({ "ok": true })))
}
