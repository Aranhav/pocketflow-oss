use axum::extract::{Multipart, Path, State};
use axum::Json;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeSet, HashMap};
use uuid::Uuid;

use crate::auth::AuthUser;
use crate::error::{ApiError, ApiResult};
use crate::import::{mmbak, moneymanager, parse};
use crate::models::{FlowKind, TxnKind};
use crate::state::AppState;

const MAX_UPLOAD: usize = 12 * 1024 * 1024;

/// What was staged, so commit knows how to write it.
#[derive(Debug, Serialize, Deserialize)]
#[serde(tag = "kind")]
pub enum StagedPlan {
    /// A spreadsheet export: transactions only.
    Spreadsheet { rows: Vec<moneymanager::StagedRow> },
    /// The app's own backup: accounts, groups, categories, repeats as well.
    Backup(Box<mmbak::BackupPlan>),
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Preview {
    pub batch_id: Uuid,
    pub filename: String,
    pub headers: Vec<String>,
    pub total_rows: usize,
    pub valid_rows: usize,
    pub problem_rows: usize,
    /// Accounts and categories that do not exist yet and will be created.
    pub new_accounts: Vec<String>,
    pub new_categories: Vec<String>,
    pub date_range: Option<(chrono::NaiveDate, chrono::NaiveDate)>,
    /// First 50 rows, so the client can render a table without holding the file.
    pub sample: Vec<moneymanager::StagedRow>,
    pub problems: Vec<moneymanager::StagedRow>,
    /// Set for a native backup, which carries more than transactions.
    pub backup: Option<BackupSummary>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupSummary {
    pub base_currency: String,
    pub account_count: usize,
    pub group_count: usize,
    pub category_count: usize,
    pub recurring_count: usize,
    /// Accounts with their detected type, which a spreadsheet cannot tell us.
    pub accounts: Vec<mmbak::StagedAccount>,
    pub notes: Vec<String>,
}

/// Step 1: parse and stage. Nothing is written to the user's ledger yet -- the
/// staged rows live in `import_batches.payload` until the user confirms.
pub async fn preview(
    State(state): State<AppState>,
    user: AuthUser,
    mut multipart: Multipart,
) -> ApiResult<Json<Preview>> {
    let mut filename = String::from("import");
    let mut bytes: Option<Vec<u8>> = None;

    while let Some(field) = multipart
        .next_field()
        .await
        .map_err(|e| ApiError::bad_request(format!("Could not read the upload: {e}")))?
    {
        if field.name() == Some("file") {
            if let Some(name) = field.file_name() {
                filename = name.to_string();
            }
            let data = field
                .bytes()
                .await
                .map_err(|_| ApiError::PayloadTooLarge)?;
            if data.len() > MAX_UPLOAD {
                return Err(ApiError::PayloadTooLarge);
            }
            bytes = Some(data.to_vec());
        }
    }

    let bytes = bytes.ok_or_else(|| ApiError::bad_request("No file was uploaded"))?;
    if bytes.is_empty() {
        return Err(ApiError::bad_request("That file is empty"));
    }

    // A .mmbak is a SQLite database, not a spreadsheet -- and it carries the
    // account types, groups, category tree and repeats the export drops.
    if mmbak::looks_like_backup(&bytes) {
        return preview_backup(&state, user, filename, &bytes).await;
    }

    let grid = parse::parse(&filename, &bytes)
        .map_err(|e| ApiError::unprocessable(e.to_string()))?;
    let (_mapping, staged) = moneymanager::stage(&grid);

    let valid: Vec<_> = staged.iter().filter(|r| r.is_valid()).collect();
    let problems: Vec<_> = staged.iter().filter(|r| !r.is_valid()).cloned().collect();

    // Work out what would be created, so the preview can say so up front.
    let mut tx = state.user_tx(user.id).await?;
    let existing_accounts = fetch_names(&mut tx, user.id, "accounts").await?;
    let existing_categories = fetch_names(&mut tx, user.id, "categories").await?;

    let mut new_accounts: BTreeSet<String> = BTreeSet::new();
    let mut new_categories: BTreeSet<String> = BTreeSet::new();

    for row in &valid {
        for name in [Some(&row.account), row.to_account.as_ref()].into_iter().flatten() {
            if !existing_accounts.contains(&name.to_lowercase()) {
                new_accounts.insert(name.clone());
            }
        }
        if let Some(cat) = &row.category {
            if !existing_categories.contains(&cat.to_lowercase()) {
                new_categories.insert(cat.clone());
            }
            if let Some(sub) = &row.subcategory {
                let key = format!("{}>{}", cat.to_lowercase(), sub.to_lowercase());
                if !existing_categories.contains(&key) {
                    new_categories.insert(format!("{cat} › {sub}"));
                }
            }
        }
    }

    let dates: Vec<_> = valid.iter().filter_map(|r| r.occurred_on).collect();
    let date_range = dates.iter().min().copied().zip(dates.iter().max().copied());
    let plan = StagedPlan::Spreadsheet { rows: staged.clone() };
    let total_rows = staged.len();
    let valid_rows = valid.len();
    let problem_rows = problems.len();
    let sample: Vec<_> = valid.into_iter().take(50).cloned().collect();
    let problems: Vec<_> = problems.into_iter().take(200).collect();

    let batch_id: Uuid = sqlx::query_scalar(
        "INSERT INTO import_batches (user_id, source, filename, row_count, payload)
         VALUES ($1, 'money_manager', $2, $3, $4) RETURNING id",
    )
    .bind(user.id)
    .bind(&filename)
    .bind(total_rows as i32)
    .bind(serde_json::to_value(&plan).map_err(|e| ApiError::Other(e.into()))?)
    .fetch_one(&mut *tx)
    .await?;
    tx.commit().await?;

    Ok(Json(Preview {
        batch_id,
        filename,
        headers: grid.headers,
        total_rows,
        valid_rows,
        problem_rows,
        new_accounts: new_accounts.into_iter().collect(),
        new_categories: new_categories.into_iter().collect(),
        date_range,
        sample,
        problems,
        backup: None,
    }))
}


/// Staging for a native backup. Nothing is written until the user confirms;
/// this only reads the file and reports what a commit would do.
async fn preview_backup(
    state: &AppState,
    user: AuthUser,
    filename: String,
    bytes: &[u8],
) -> ApiResult<Json<Preview>> {
    let plan = mmbak::read(bytes).map_err(|e| ApiError::unprocessable(e.to_string()))?;

    let mut tx = state.user_tx(user.id).await?;
    let existing_accounts = fetch_names(&mut tx, user.id, "accounts").await?;
    let existing_categories = fetch_names(&mut tx, user.id, "categories").await?;

    // A backup carries stable ids, so a re-import can say how much is genuinely new.
    let refs: Vec<String> = plan.transactions.iter().map(|t| t.external_ref.clone()).collect();
    let already: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM transactions WHERE user_id = $1 AND external_ref = ANY($2)",
    )
    .bind(user.id)
    .bind(&refs)
    .fetch_one(&mut *tx)
    .await?;

    let new_accounts: Vec<String> = plan
        .accounts
        .iter()
        .filter(|a| !existing_accounts.contains(&a.name.to_lowercase()))
        .map(|a| a.name.clone())
        .collect();

    let new_categories: Vec<String> = plan
        .categories
        .iter()
        .filter(|c| {
            let key = match &c.parent {
                Some(p) => format!("{}>{}", p.to_lowercase(), c.name.to_lowercase()),
                None => c.name.to_lowercase(),
            };
            !existing_categories.contains(&key)
        })
        .map(|c| match &c.parent {
            Some(p) => format!("{p} › {}", c.name),
            None => c.name.clone(),
        })
        .collect();

    let dates: Vec<_> = plan.transactions.iter().map(|t| t.occurred_on).collect();
    let date_range = dates.iter().min().copied().zip(dates.iter().max().copied());

    let mut notes = plan.problems.clone();
    if already > 0 {
        notes.insert(
            0,
            format!("{already} of these were imported before and will be skipped."),
        );
    }
    if !plan.recurring.is_empty() {
        notes.push(
            "Repeating transactions are imported as monthly — Money Manager does not              record the interval in a readable form, so check them afterwards."
                .into(),
        );
    }

    // The preview table speaks StagedRow, so backup entries are shown through
    // the same shape rather than a second table the UI would have to learn.
    let sample: Vec<moneymanager::StagedRow> = plan
        .transactions
        .iter()
        .rev()
        .take(50)
        .map(|t| moneymanager::StagedRow {
            line: 0,
            occurred_on: Some(t.occurred_on),
            account: t.account.clone(),
            to_account: t.to_account.clone(),
            category: t.category.clone(),
            subcategory: t.subcategory.clone(),
            payee: t.payee.clone(),
            notes: t.notes.clone(),
            amount: Some(t.amount),
            currency: Some(t.currency.clone()),
            kind: Some(t.kind),
            problem: None,
        })
        .collect();

    let summary = BackupSummary {
        base_currency: plan.base_currency.clone(),
        account_count: plan.accounts.len(),
        group_count: plan.groups.len(),
        category_count: plan.categories.len(),
        recurring_count: plan.recurring.len(),
        accounts: plan.accounts.clone(),
        notes,
    };

    let total = plan.transactions.len();
    let staged_plan = StagedPlan::Backup(Box::new(plan));

    let batch_id: Uuid = sqlx::query_scalar(
        "INSERT INTO import_batches (user_id, source, filename, row_count, payload)
         VALUES ($1, 'money_manager_backup', $2, $3, $4) RETURNING id",
    )
    .bind(user.id)
    .bind(&filename)
    .bind(total as i32)
    .bind(serde_json::to_value(&staged_plan).map_err(|e| ApiError::Other(e.into()))?)
    .fetch_one(&mut *tx)
    .await?;
    tx.commit().await?;

    Ok(Json(Preview {
        batch_id,
        filename,
        headers: vec![],
        total_rows: total,
        valid_rows: total - already as usize,
        problem_rows: 0,
        new_accounts,
        new_categories,
        date_range,
        sample,
        problems: vec![],
        backup: Some(summary),
    }))
}

/// Writes a staged backup. One transaction: a failure part-way leaves the
/// ledger exactly as it was.
async fn commit_backup(
    tx: &mut crate::state::Tx,
    user_id: Uuid,
    batch_id: Uuid,
    plan: &mmbak::BackupPlan,
) -> ApiResult<CommitResult> {
    // Adopt the backup's main currency, since every amount in it is expressed
    // that way and leaving the default would mislabel the lot.
    sqlx::query("UPDATE user_settings SET default_currency = $2 WHERE user_id = $1")
        .bind(user_id)
        .bind(&plan.base_currency)
        .execute(&mut **tx)
        .await?;

    let mut accounts = NameCache::load_accounts(tx, user_id).await?;
    let mut categories = NameCache::load_categories(tx, user_id).await?;
    let accounts_before = accounts.len();
    let categories_before = categories.len();

    // Accounts first, with the type and card dates the spreadsheet never had.
    for account in &plan.accounts {
        let id = accounts
            .ensure_account(tx, user_id, &account.name, &account.currency)
            .await?;
        sqlx::query(
            "UPDATE accounts SET kind = $2, currency = $3, bill_day = $4, due_day = $5
             WHERE id = $1",
        )
        .bind(id)
        .bind(account.kind)
        .bind(&account.currency)
        .bind(account.bill_day)
        .bind(account.due_day)
        .execute(&mut **tx)
        .await?;

        // Closed in Money Manager stays closed here: the history is kept, the
        // account just does not clutter the pickers.
        if account.archived {
            sqlx::query("UPDATE accounts SET archived_at = now() WHERE id = $1 AND archived_at IS NULL")
                .bind(id)
                .execute(&mut **tx)
                .await?;
        }
    }

    // Groups, so "Credit Card" and "Wallets" survive the move.
    for (group, members) in &plan.groups {
        let group_id: Uuid = sqlx::query_scalar(
            "INSERT INTO account_groups (user_id, name) VALUES ($1, $2)
             ON CONFLICT (user_id, lower(name)) DO UPDATE SET name = EXCLUDED.name
             RETURNING id",
        )
        .bind(user_id)
        .bind(group)
        .fetch_one(&mut **tx)
        .await?;

        for member in members {
            if let Some(account_id) = accounts.lookup(member) {
                sqlx::query(
                    "INSERT INTO account_group_members (group_id, account_id)
                     VALUES ($1, $2) ON CONFLICT DO NOTHING",
                )
                .bind(group_id)
                .bind(account_id)
                .execute(&mut **tx)
                .await?;
            }
        }
    }

    // Categories: parents are ordered first by the reader, so a child always
    // finds its parent already present.
    for category in &plan.categories {
        let flow = category.kind;
        let id = match &category.parent {
            None => categories.ensure_category(tx, user_id, &category.name, None, flow).await?,
            Some(parent_name) => {
                let parent = categories
                    .ensure_category(tx, user_id, parent_name, None, flow)
                    .await?;
                categories
                    .ensure_category(tx, user_id, &category.name, Some((parent, parent_name)), flow)
                    .await?
            }
        };
        if category.archived {
            sqlx::query("UPDATE categories SET archived_at = now() WHERE id = $1 AND archived_at IS NULL")
                .bind(id)
                .execute(&mut **tx)
                .await?;
        }
    }

    let mut created = 0i64;
    let mut skipped = 0i64;

    for t in &plan.transactions {
        let Some(account_id) = accounts.lookup(&t.account) else {
            skipped += 1;
            continue;
        };
        let to_account_id = match &t.to_account {
            Some(name) => match accounts.lookup(name) {
                Some(id) if id != account_id => Some(id),
                _ => {
                    skipped += 1;
                    continue;
                }
            },
            None => None,
        };

        let category_id = match (&t.category, &t.subcategory) {
            (Some(parent), Some(child)) => categories.lookup_child(parent, child).or_else(|| categories.lookup(parent)),
            (Some(parent), None) => categories.lookup(parent),
            _ => None,
        };

        // ON CONFLICT on the external reference makes a re-import additive:
        // entries already loaded are left exactly as they are.
        let inserted = sqlx::query(
            "INSERT INTO transactions
                (user_id, account_id, to_account_id, kind, amount, currency,
                 occurred_on, occurred_time, category_id, payee, notes,
                 import_batch_id, external_ref)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
             ON CONFLICT (user_id, external_ref) WHERE external_ref IS NOT NULL
             DO NOTHING",
        )
        .bind(user_id)
        .bind(account_id)
        .bind(to_account_id)
        .bind(t.kind)
        .bind(t.amount)
        .bind(&t.currency)
        .bind(t.occurred_on)
        .bind(t.occurred_time)
        .bind(category_id)
        .bind(t.payee.as_deref())
        .bind(t.notes.as_deref())
        .bind(batch_id)
        .bind(&t.external_ref)
        .execute(&mut **tx)
        .await?
        .rows_affected();

        if inserted > 0 { created += 1 } else { skipped += 1 }
    }

    // Repeating transactions.
    for r in &plan.recurring {
        let Some(account_id) = accounts.lookup(&r.account) else { continue };
        let category_id = r.category.as_ref().and_then(|c| categories.lookup(c));
        sqlx::query(
            "INSERT INTO recurring_transactions
                (user_id, account_id, kind, amount, currency, category_id, payee,
                 frequency, interval_n, start_date, next_due_date)
             VALUES ($1,$2,$3,$4,
                     (SELECT currency FROM accounts WHERE id = $2),
                     $5,$6,$7::recur_freq,1,$8,$8)",
        )
        .bind(user_id)
        .bind(account_id)
        .bind(r.kind)
        .bind(r.amount)
        .bind(category_id)
        .bind(&r.name)
        .bind(&r.frequency)
        .bind(r.next_due)
        .execute(&mut **tx)
        .await?;
    }

    Ok(CommitResult {
        created,
        skipped,
        accounts_created: (accounts.len() - accounts_before) as i64,
        categories_created: (categories.len() - categories_before) as i64,
    })
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CommitResult {
    pub created: i64,
    pub skipped: i64,
    pub accounts_created: i64,
    pub categories_created: i64,
}

/// Step 2: write the staged rows. The whole import is one transaction, so a
/// failure half way through leaves the ledger exactly as it was.
pub async fn commit(
    State(state): State<AppState>,
    user: AuthUser,
    Path(batch_id): Path<Uuid>,
) -> ApiResult<Json<CommitResult>> {
    let mut tx = state.user_tx(user.id).await?;

    let payload: serde_json::Value = sqlx::query_scalar(
        "SELECT payload FROM import_batches
         WHERE id = $1 AND user_id = $2 AND status = 'pending'",
    )
    .bind(batch_id)
    .bind(user.id)
    .fetch_optional(&mut *tx)
    .await?
    .ok_or(ApiError::NotFound("Import"))?;

    let plan: StagedPlan =
        serde_json::from_value(payload).map_err(|e| ApiError::Other(e.into()))?;

    // A native backup brings accounts, groups, categories and repeats too.
    let staged = match plan {
        StagedPlan::Backup(backup) => {
            let result = commit_backup(&mut tx, user.id, batch_id, &backup).await?;
            sqlx::query(
                "UPDATE import_batches
                 SET status = 'committed', created_count = $2, skipped_count = $3,
                     committed_at = now(), payload = NULL
                 WHERE id = $1",
            )
            .bind(batch_id)
            .bind(result.created as i32)
            .bind(result.skipped as i32)
            .execute(&mut *tx)
            .await?;
            tx.commit().await?;
            return Ok(Json(result));
        }
        StagedPlan::Spreadsheet { rows } => rows,
    };

    let default_currency: String = sqlx::query_scalar(
        "SELECT default_currency FROM user_settings WHERE user_id = $1",
    )
    .bind(user.id)
    .fetch_one(&mut *tx)
    .await?;

    let mut accounts = NameCache::load_accounts(&mut tx, user.id).await?;
    let mut categories = NameCache::load_categories(&mut tx, user.id).await?;
    let accounts_before = accounts.len();
    let categories_before = categories.len();

    let mut created = 0i64;
    let mut skipped = 0i64;

    for row in &staged {
        if !row.is_valid() {
            skipped += 1;
            continue;
        }
        let (Some(occurred_on), Some(amount), Some(kind)) =
            (row.occurred_on, row.amount, row.kind)
        else {
            skipped += 1;
            continue;
        };

        let currency = row.currency.clone().unwrap_or_else(|| default_currency.clone());
        let account_id = accounts
            .ensure_account(&mut tx, user.id, &row.account, &currency)
            .await?;

        let to_account_id = match (&kind, &row.to_account) {
            (TxnKind::Transfer, Some(name)) => {
                let id = accounts.ensure_account(&mut tx, user.id, name, &currency).await?;
                // A transfer to itself is not a movement; skip rather than
                // violate the shape constraint and abort the whole import.
                if id == account_id {
                    skipped += 1;
                    continue;
                }
                Some(id)
            }
            _ => None,
        };

        let category_id = match (&kind, &row.category) {
            (TxnKind::Transfer, _) | (_, None) => None,
            (k, Some(name)) => {
                let flow = if matches!(k, TxnKind::Income) {
                    FlowKind::Income
                } else {
                    FlowKind::Expense
                };
                let parent = categories
                    .ensure_category(&mut tx, user.id, name, None, flow)
                    .await?;
                match &row.subcategory {
                    Some(sub) => Some(
                        categories
                            .ensure_category(&mut tx, user.id, sub, Some((parent, name)), flow)
                            .await?,
                    ),
                    None => Some(parent),
                }
            }
        };

        sqlx::query(
            "INSERT INTO transactions
                (user_id, account_id, to_account_id, kind, amount, currency,
                 occurred_on, category_id, payee, notes, import_batch_id)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)",
        )
        .bind(user.id)
        .bind(account_id)
        .bind(to_account_id)
        .bind(kind)
        .bind(amount)
        .bind(&currency)
        .bind(occurred_on)
        .bind(category_id)
        .bind(row.payee.as_deref())
        .bind(row.notes.as_deref())
        .bind(batch_id)
        .execute(&mut *tx)
        .await?;

        created += 1;
    }

    let accounts_created = (accounts.len() - accounts_before) as i64;
    let categories_created = (categories.len() - categories_before) as i64;

    sqlx::query(
        "UPDATE import_batches
         SET status = 'committed', created_count = $2, skipped_count = $3,
             committed_at = now(), payload = NULL
         WHERE id = $1",
    )
    .bind(batch_id)
    .bind(created as i32)
    .bind(skipped as i32)
    .execute(&mut *tx)
    .await?;

    tx.commit().await?;

    Ok(Json(CommitResult {
        created,
        skipped,
        accounts_created,
        categories_created,
    }))
}

pub async fn discard(
    State(state): State<AppState>,
    user: AuthUser,
    Path(batch_id): Path<Uuid>,
) -> ApiResult<Json<serde_json::Value>> {
    let mut tx = state.user_tx(user.id).await?;
    sqlx::query(
        "UPDATE import_batches SET status = 'discarded', payload = NULL
         WHERE id = $1 AND user_id = $2 AND status = 'pending'",
    )
    .bind(batch_id)
    .bind(user.id)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(Json(serde_json::json!({ "ok": true })))
}

/// Undo: removes every transaction a committed batch created. Accounts and
/// categories it introduced are left alone, since the user may already be
/// using them.
pub async fn undo(
    State(state): State<AppState>,
    user: AuthUser,
    Path(batch_id): Path<Uuid>,
) -> ApiResult<Json<serde_json::Value>> {
    let mut tx = state.user_tx(user.id).await?;
    let removed = sqlx::query(
        "DELETE FROM transactions WHERE import_batch_id = $1 AND user_id = $2",
    )
    .bind(batch_id)
    .bind(user.id)
    .execute(&mut *tx)
    .await?
    .rows_affected();

    sqlx::query(
        "UPDATE import_batches SET status = 'discarded' WHERE id = $1 AND user_id = $2",
    )
    .bind(batch_id)
    .bind(user.id)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;

    Ok(Json(serde_json::json!({ "removed": removed })))
}

#[derive(Debug, Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct BatchSummary {
    pub id: Uuid,
    pub filename: Option<String>,
    pub status: crate::models::ImportStatus,
    pub row_count: i32,
    pub created_count: i32,
    pub skipped_count: i32,
    pub created_at: chrono::DateTime<chrono::Utc>,
}

pub async fn history(
    State(state): State<AppState>,
    user: AuthUser,
) -> ApiResult<Json<Vec<BatchSummary>>> {
    let mut tx = state.user_tx(user.id).await?;
    let rows = sqlx::query_as::<_, BatchSummary>(
        "SELECT id, filename, status, row_count, created_count, skipped_count, created_at
         FROM import_batches WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50",
    )
    .bind(user.id)
    .fetch_all(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(Json(rows))
}

async fn fetch_names(
    tx: &mut crate::state::Tx,
    user_id: Uuid,
    table: &str,
) -> ApiResult<std::collections::HashSet<String>> {
    let names: Vec<String> = match table {
        "accounts" => {
            sqlx::query_scalar("SELECT lower(name) FROM accounts WHERE user_id = $1")
                .bind(user_id)
                .fetch_all(&mut **tx)
                .await?
        }
        _ => sqlx::query_scalar(
            "SELECT CASE WHEN c.parent_id IS NULL THEN lower(c.name)
                         ELSE lower(p.name) || '>' || lower(c.name) END
             FROM categories c LEFT JOIN categories p ON p.id = c.parent_id
             WHERE c.user_id = $1",
        )
        .bind(user_id)
        .fetch_all(&mut **tx)
        .await?,
    };
    Ok(names.into_iter().collect())
}

/// Case-insensitive name -> id cache that creates missing rows on demand, so a
/// file naming the same account on 4000 lines costs one lookup.
struct NameCache {
    entries: HashMap<String, Uuid>,
}

impl NameCache {
    fn len(&self) -> usize {
        self.entries.len()
    }

    fn lookup(&self, name: &str) -> Option<Uuid> {
        self.entries.get(&name.to_lowercase()).copied()
    }

    fn lookup_child(&self, parent: &str, child: &str) -> Option<Uuid> {
        self.entries
            .get(&format!("{}>{}", parent.to_lowercase(), child.to_lowercase()))
            .copied()
    }

    async fn load_accounts(
        tx: &mut crate::state::Tx,
        user_id: Uuid,
    ) -> Result<Self, sqlx::Error> {
        let rows: Vec<(String, Uuid)> =
            sqlx::query_as("SELECT lower(name), id FROM accounts WHERE user_id = $1")
                .bind(user_id)
                .fetch_all(&mut **tx)
                .await?;
        Ok(Self { entries: rows.into_iter().collect() })
    }

    async fn load_categories(
        tx: &mut crate::state::Tx,
        user_id: Uuid,
    ) -> Result<Self, sqlx::Error> {
        let rows: Vec<(String, Uuid)> = sqlx::query_as(
            "SELECT CASE WHEN c.parent_id IS NULL THEN lower(c.name)
                         ELSE lower(p.name) || '>' || lower(c.name) END, c.id
             FROM categories c LEFT JOIN categories p ON p.id = c.parent_id
             WHERE c.user_id = $1",
        )
        .bind(user_id)
        .fetch_all(&mut **tx)
        .await?;
        Ok(Self { entries: rows.into_iter().collect() })
    }

    async fn ensure_account(
        &mut self,
        tx: &mut crate::state::Tx,
        user_id: Uuid,
        name: &str,
        currency: &str,
    ) -> Result<Uuid, sqlx::Error> {
        let key = name.to_lowercase();
        if let Some(id) = self.entries.get(&key) {
            return Ok(*id);
        }
        let id: Uuid = sqlx::query_scalar(
            "INSERT INTO accounts (user_id, name, kind, currency) VALUES ($1,$2,'bank',$3)
             ON CONFLICT (user_id, lower(name)) DO UPDATE SET name = EXCLUDED.name
             RETURNING id",
        )
        .bind(user_id)
        .bind(name)
        .bind(currency)
        .fetch_one(&mut **tx)
        .await?;
        self.entries.insert(key, id);
        Ok(id)
    }

    async fn ensure_category(
        &mut self,
        tx: &mut crate::state::Tx,
        user_id: Uuid,
        name: &str,
        parent: Option<(Uuid, &str)>,
        flow: FlowKind,
    ) -> Result<Uuid, sqlx::Error> {
        let key = match parent {
            Some((_, parent_name)) => {
                format!("{}>{}", parent_name.to_lowercase(), name.to_lowercase())
            }
            None => name.to_lowercase(),
        };
        if let Some(id) = self.entries.get(&key) {
            return Ok(*id);
        }
        let id: Uuid = sqlx::query_scalar(
            "INSERT INTO categories (user_id, parent_id, name, kind) VALUES ($1,$2,$3,$4)
             ON CONFLICT (user_id, COALESCE(parent_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(name))
             DO UPDATE SET name = EXCLUDED.name
             RETURNING id",
        )
        .bind(user_id)
        .bind(parent.map(|(id, _)| id))
        .bind(name)
        .bind(flow)
        .fetch_one(&mut **tx)
        .await?;
        self.entries.insert(key, id);
        Ok(id)
    }
}
