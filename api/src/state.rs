use sqlx::{PgPool, Postgres, Transaction};
use std::sync::Arc;
use uuid::Uuid;

use crate::config::Config;

#[derive(Clone)]
pub struct AppState {
    pub db: PgPool,
    pub config: Arc<Config>,
}

pub type Tx = Transaction<'static, Postgres>;

/// What a request is allowed to read.
///
/// `Self` is the default everywhere. `Household` is only ever set when the
/// caller explicitly asks for it, and the database still decides whether they
/// are entitled to it -- asking is not the same as being allowed.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum Scope {
    #[default]
    Own,
    Household,
}

impl Scope {
    pub fn as_str(self) -> &'static str {
        match self {
            Scope::Own => "self",
            Scope::Household => "household",
        }
    }

    /// Parses the `scope` query parameter. Anything unrecognised means "self",
    /// so a typo narrows visibility rather than widening it.
    pub fn from_param(value: Option<&str>) -> Self {
        match value {
            Some("household") => Scope::Household,
            _ => Scope::Own,
        }
    }
}

impl AppState {
    /// A transaction scoped to one user. `app.user_id` drives the row-level
    /// security policies, so any query that forgets its `WHERE user_id`
    /// returns nothing instead of leaking another user's rows.
    ///
    /// `SET LOCAL` means the setting dies with the transaction, so a pooled
    /// connection can never carry one user's context into another's request.
    pub async fn user_tx(&self, user_id: Uuid) -> Result<Tx, sqlx::Error> {
        self.scoped_tx(user_id, Scope::Own).await
    }

    /// Same, but able to widen to household visibility. The policies decide
    /// whether the widening actually applies -- a child asking for household
    /// scope still sees only their own rows.
    pub async fn scoped_tx(&self, user_id: Uuid, scope: Scope) -> Result<Tx, sqlx::Error> {
        let mut tx = self.db.begin().await?;
        sqlx::query("SELECT set_config('app.user_id', $1::text, true)")
            .bind(user_id)
            .execute(&mut *tx)
            .await?;
        sqlx::query("SELECT set_config('app.scope', $1, true)")
            .bind(scope.as_str())
            .execute(&mut *tx)
            .await?;
        Ok(tx)
    }

    /// A transaction for the few operations that legitimately span users:
    /// registration, login, token refresh and the recurring worker. The role
    /// is granted WITH INHERIT FALSE, so this `SET LOCAL ROLE` is the only way
    /// to reach the bypass and it lasts exactly one transaction.
    pub async fn system_tx(&self) -> Result<Tx, sqlx::Error> {
        let mut tx = self.db.begin().await?;
        sqlx::query("SET LOCAL ROLE pocketflow_system")
            .execute(&mut *tx)
            .await?;
        Ok(tx)
    }
}

/// Same as `AppState::system_tx`, for callers that hold only a pool.
pub async fn system_tx(pool: &PgPool) -> Result<Tx, sqlx::Error> {
    let mut tx = pool.begin().await?;
    sqlx::query("SET LOCAL ROLE pocketflow_system")
        .execute(&mut *tx)
        .await?;
    Ok(tx)
}

/// Same as `AppState::user_tx`, for callers that hold only a pool.
pub async fn user_tx(pool: &PgPool, user_id: Uuid) -> Result<Tx, sqlx::Error> {
    let mut tx = pool.begin().await?;
    sqlx::query("SELECT set_config('app.user_id', $1::text, true)")
        .bind(user_id)
        .execute(&mut *tx)
        .await?;
    Ok(tx)
}
