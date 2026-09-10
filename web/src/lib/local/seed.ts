import type { Category } from "../types";
import { newId } from "./db";

/** Mirrors the server's starter set so both modes look identical on day one. */
const SEED: Array<[string, Category["kind"], string, string, string[]]> = [
  ["Salary", "income", "payments", "#16A34A", []],
  ["Business", "income", "storefront", "#0D9488", []],
  ["Investments", "income", "trending_up", "#0891B2", ["Dividends", "Interest", "Capital gains"]],
  ["Gifts", "income", "redeem", "#7C3AED", []],
  ["Other income", "income", "add_circle", "#64748B", []],
  ["Food & Drink", "expense", "restaurant", "#F97316", ["Groceries", "Restaurants", "Coffee", "Delivery"]],
  ["Transport", "expense", "directions_car", "#8B5CF6", ["Fuel", "Public transport", "Taxi", "Parking"]],
  ["Housing", "expense", "home", "#0EA5E9", ["Rent", "Mortgage", "Maintenance"]],
  ["Bills & Utilities", "expense", "receipt_long", "#3B82F6", ["Electricity", "Water", "Internet", "Phone"]],
  ["Shopping", "expense", "shopping_bag", "#EC4899", ["Clothing", "Electronics", "Home goods"]],
  ["Health", "expense", "favorite", "#EF4444", ["Doctor", "Pharmacy", "Insurance", "Fitness"]],
  ["Entertainment", "expense", "movie", "#A855F7", ["Streaming", "Events", "Games", "Hobbies"]],
  ["Education", "expense", "school", "#F59E0B", ["Courses", "Books"]],
  ["Travel", "expense", "flight", "#14B8A6", ["Flights", "Accommodation"]],
  ["Family", "expense", "family_restroom", "#D946EF", ["Childcare", "Education", "Allowance"]],
  ["Fees & Charges", "expense", "account_balance", "#78716C", ["Bank fees", "Taxes", "Interest"]],
  ["Other expense", "expense", "more_horiz", "#64748B", []],
];

export function seedCategories(): Category[] {
  const rows: Category[] = [];
  SEED.forEach(([name, kind, icon, color, subs], order) => {
    const parentId = newId();
    rows.push({
      id: parentId, parentId: null, name, kind, icon, color, version: 1,
      isSystem: true, archivedAt: null, sortOrder: order,
    });
    subs.forEach((sub, subOrder) => {
      rows.push({
        id: newId(), parentId, name: sub, kind, icon, color, version: 1,
        isSystem: true, archivedAt: null, sortOrder: subOrder,
      });
    });
  });
  return rows;
}
