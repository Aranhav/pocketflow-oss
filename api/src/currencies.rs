use serde::Serialize;

#[derive(Serialize)]
pub struct Currency {
    pub code: &'static str,
    pub name: &'static str,
    pub symbol: &'static str,
}

pub const ALL: &[Currency] = &[
    Currency { code: "INR", name: "Indian Rupee", symbol: "₹" },
    Currency { code: "USD", name: "US Dollar", symbol: "$" },
    Currency { code: "EUR", name: "Euro", symbol: "€" },
    Currency { code: "GBP", name: "British Pound", symbol: "£" },
    Currency { code: "AED", name: "UAE Dirham", symbol: "د.إ" },
    Currency { code: "AUD", name: "Australian Dollar", symbol: "A$" },
    Currency { code: "CAD", name: "Canadian Dollar", symbol: "C$" },
    Currency { code: "SGD", name: "Singapore Dollar", symbol: "S$" },
    Currency { code: "JPY", name: "Japanese Yen", symbol: "¥" },
    Currency { code: "CNY", name: "Chinese Yuan", symbol: "¥" },
    Currency { code: "CHF", name: "Swiss Franc", symbol: "Fr" },
    Currency { code: "HKD", name: "Hong Kong Dollar", symbol: "HK$" },
    Currency { code: "NZD", name: "New Zealand Dollar", symbol: "NZ$" },
    Currency { code: "ZAR", name: "South African Rand", symbol: "R" },
    Currency { code: "SAR", name: "Saudi Riyal", symbol: "﷼" },
    Currency { code: "MYR", name: "Malaysian Ringgit", symbol: "RM" },
    Currency { code: "THB", name: "Thai Baht", symbol: "฿" },
    Currency { code: "IDR", name: "Indonesian Rupiah", symbol: "Rp" },
    Currency { code: "PHP", name: "Philippine Peso", symbol: "₱" },
    Currency { code: "VND", name: "Vietnamese Dong", symbol: "₫" },
    Currency { code: "KRW", name: "South Korean Won", symbol: "₩" },
    Currency { code: "BRL", name: "Brazilian Real", symbol: "R$" },
    Currency { code: "MXN", name: "Mexican Peso", symbol: "$" },
    Currency { code: "SEK", name: "Swedish Krona", symbol: "kr" },
    Currency { code: "NOK", name: "Norwegian Krone", symbol: "kr" },
    Currency { code: "DKK", name: "Danish Krone", symbol: "kr" },
    Currency { code: "PLN", name: "Polish Zloty", symbol: "zł" },
    Currency { code: "TRY", name: "Turkish Lira", symbol: "₺" },
    Currency { code: "LKR", name: "Sri Lankan Rupee", symbol: "Rs" },
    Currency { code: "NPR", name: "Nepalese Rupee", symbol: "Rs" },
    Currency { code: "BDT", name: "Bangladeshi Taka", symbol: "৳" },
    Currency { code: "PKR", name: "Pakistani Rupee", symbol: "Rs" },
];
