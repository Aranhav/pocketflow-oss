use sqlx::{Postgres, Transaction};
use uuid::Uuid;

/// (name, kind, icon, color, subcategories)
type Seed = (&'static str, &'static str, &'static str, &'static str, &'static [&'static str]);

const DEFAULT_CATEGORIES: &[Seed] = &[
    ("Salary", "income", "payments", "#16A34A", &[]),
    ("Business", "income", "storefront", "#0D9488", &[]),
    ("Investments", "income", "trending_up", "#0891B2", &["Dividends", "Interest", "Capital gains"]),
    ("Gifts", "income", "redeem", "#7C3AED", &[]),
    ("Other income", "income", "add_circle", "#64748B", &[]),

    ("Food & Drink", "expense", "restaurant", "#F97316", &["Groceries", "Restaurants", "Coffee", "Delivery"]),
    ("Transport", "expense", "directions_car", "#8B5CF6", &["Fuel", "Public transport", "Taxi", "Parking"]),
    ("Housing", "expense", "home", "#0EA5E9", &["Rent", "Mortgage", "Maintenance"]),
    ("Bills & Utilities", "expense", "receipt_long", "#3B82F6", &["Electricity", "Water", "Internet", "Phone"]),
    ("Shopping", "expense", "shopping_bag", "#EC4899", &["Clothing", "Electronics", "Home goods"]),
    ("Health", "expense", "favorite", "#EF4444", &["Doctor", "Pharmacy", "Insurance", "Fitness"]),
    ("Entertainment", "expense", "movie", "#A855F7", &["Streaming", "Events", "Games", "Hobbies"]),
    ("Education", "expense", "school", "#F59E0B", &["Courses", "Books"]),
    ("Travel", "expense", "flight", "#14B8A6", &["Flights", "Accommodation"]),
    ("Family", "expense", "family_restroom", "#D946EF", &["Childcare", "Education", "Allowance"]),
    ("Fees & Charges", "expense", "account_balance", "#78716C", &["Bank fees", "Taxes", "Interest"]),
    ("Other expense", "expense", "more_horiz", "#64748B", &[]),
];

pub async fn seed_default_categories(
    tx: &mut Transaction<'_, Postgres>,
    user_id: Uuid,
) -> Result<(), sqlx::Error> {
    for (order, (name, kind, icon, color, subs)) in DEFAULT_CATEGORIES.iter().enumerate() {
        let parent_id: Uuid = sqlx::query_scalar(
            "INSERT INTO categories (user_id, name, kind, icon, color, is_system, sort_order)
             VALUES ($1, $2, $3::flow_kind, $4, $5, TRUE, $6) RETURNING id",
        )
        .bind(user_id)
        .bind(name)
        .bind(kind)
        .bind(icon)
        .bind(color)
        .bind(order as i32)
        .fetch_one(&mut **tx)
        .await?;

        for (sub_order, sub) in subs.iter().enumerate() {
            sqlx::query(
                "INSERT INTO categories (user_id, parent_id, name, kind, icon, color, is_system, sort_order)
                 VALUES ($1, $2, $3, $4::flow_kind, $5, $6, TRUE, $7)",
            )
            .bind(user_id)
            .bind(parent_id)
            .bind(sub)
            .bind(kind)
            .bind(icon)
            .bind(color)
            .bind(sub_order as i32)
            .execute(&mut **tx)
            .await?;
        }
    }
    Ok(())
}

/// Every new user starts with the three account types nearly everyone has, so
/// the app is usable immediately and the first transaction does not require a
/// detour through account setup. They are ordinary accounts — rename, retype
/// or archive any of them.
pub async fn seed_default_accounts(
    tx: &mut Transaction<'_, Postgres>,
    user_id: Uuid,
    currency: &str,
) -> Result<(), sqlx::Error> {
    const STARTERS: &[(&str, &str)] = &[
        ("Cash", "cash"),
        ("Bank Account", "bank"),
        ("Credit Card", "credit_card"),
    ];

    for (order, (name, kind)) in STARTERS.iter().enumerate() {
        sqlx::query(
            "INSERT INTO accounts (user_id, name, kind, currency, sort_order)
             VALUES ($1, $2, $3::account_kind, $4, $5)
             ON CONFLICT (user_id, lower(name)) DO NOTHING",
        )
        .bind(user_id)
        .bind(name)
        .bind(kind)
        .bind(currency)
        .bind(order as i32)
        .execute(&mut **tx)
        .await?;
    }
    Ok(())
}
