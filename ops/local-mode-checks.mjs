#!/usr/bin/env node
/**
 * The pure functions behind "This device" mode, checked without a browser.
 *
 * The web app has no test runner, and the two rules below are the ones most
 * worth pinning down because they have to agree with the server exactly:
 *
 *   * the statement cycle -- the statement day opens the next cycle, so a card
 *     billing on the 15th asks only for what was spent up to the 14th
 *     (api/src/cards.rs and migration 0018 are the same rule in Rust and SQL)
 *   * payee ranking -- the account and category on the form come first, and the
 *     overall favourites follow rather than the list going empty
 *
 * Node strips the type annotations itself (23.6+), so these import the very
 * modules the app ships rather than a copy.
 *
 * Run:  node ops/local-mode-checks.mjs
 */

import { fileURLToPath } from "node:url";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));
const lib = path.join(here, "..", "web", "src", "lib");

const { cardCycle, cycleWindow, dayInMonth, splitCardLedger, statementDate } = await import(
  path.join(lib, "card-cycle.ts")
);
const { rankPayees } = await import(path.join(lib, "payee-rank.ts"));

let pass = 0;
const failures = [];

function chk(what, expected, got) {
  const same = JSON.stringify(expected) === JSON.stringify(got);
  if (same) {
    pass += 1;
    console.log(`  ok   ${what}`);
  } else {
    failures.push(what);
    console.log(`  FAIL ${what} -- expected ${JSON.stringify(expected)} got ${JSON.stringify(got)}`);
  }
}

console.log("== statement cycle ==");

// The owner's rule: bill day 15, so the statement issued on the 15th covers
// 15 Aug to 14 Sep, and the 15th itself starts the bill still being run up.
chk("the 15th issues its own statement", "2026-09-15", statementDate(15, "2026-09-15"));
chk("the 14th is still on last month's", "2026-08-15", statementDate(15, "2026-09-14"));
chk("the cycle a 15 Sep statement bills", { start: "2026-08-15", end: "2026-09-14" },
  cycleWindow(15, "2026-09-15"));

// Short months: there is no 31st in April or February.
chk("a 31st bill day clamps to April", "2026-04-30", statementDate(31, "2026-04-30"));
chk("...and is not backdated on the 28th of February", "2026-02-28",
  statementDate(31, "2026-02-28"));
chk("...and February 2028 keeps its 29th", "2028-02-29", dayInMonth(31, 2028, 2));
chk("the cycle a clamped statement bills", { start: "2026-03-31", end: "2026-04-29" },
  cycleWindow(31, "2026-04-30"));

// Due dates land strictly after the statement.
chk("due day after the statement day is the same month",
  { statementDate: "2026-09-15", dueDate: "2026-10-05", cycleStart: "2026-08-15", cycleEnd: "2026-09-14" },
  cardCycle(15, 5, "2026-09-20"));
chk("a due day equal to the statement day waits a month",
  "2026-10-15", cardCycle(15, 15, "2026-09-20").dueDate);
chk("no due day, no due date", null, cardCycle(15, null, "2026-09-20").dueDate);

console.log("== what a card owes ==");

// 100 on the 14th (billed), 200 on the 15th and 300 on the 16th (not yet).
const entries = [
  { occurredOn: "2026-09-14", deltaUnits: -1_000_000 },
  { occurredOn: "2026-09-15", deltaUnits: -2_000_000 },
  { occurredOn: "2026-09-16", deltaUnits: -3_000_000 },
];
chk("the statement day falls on the unbilled side",
  { billedUnits: 1_000_000, unbilledUnits: 5_000_000 },
  splitCardLedger(0, entries, "2026-09-15"));

chk("paying the bill clears what is payable, not the new spend",
  { billedUnits: 0, unbilledUnits: 5_000_000 },
  splitCardLedger(0, [...entries, { occurredOn: "2026-09-17", deltaUnits: 1_000_000 }], "2026-09-15"));

chk("overpaying leaves nothing payable rather than a credit demand",
  { billedUnits: 0, unbilledUnits: 5_000_000 },
  splitCardLedger(0, [...entries, { occurredOn: "2026-09-17", deltaUnits: 9_000_000 }], "2026-09-15"));

console.log("== payee suggestions ==");

const rows = [
  // Used five times, but never with the account or category on the form.
  ...Array.from({ length: 5 }, (_, i) => ({
    payee: "Petrol", accountId: "card", categoryId: "fuel", kind: "expense",
    occurredOn: `2026-09-0${i + 1}`,
  })),
  { payee: "Corner Shop", accountId: "hdfc", categoryId: "groceries", kind: "expense", occurredOn: "2026-09-06" },
  { payee: "Chemist", accountId: "hdfc", categoryId: "health", kind: "expense", occurredOn: "2026-09-07" },
  { payee: "Payroll", accountId: "hdfc", categoryId: "salary", kind: "income", occurredOn: "2026-09-08" },
];

const groceries = rankPayees(rows, "", { accountId: "hdfc", categoryId: "groceries", kind: "expense" });
chk("account and category beat sheer frequency", "Corner Shop", groceries[0].payee);
chk("one of the two comes next", "Chemist", groceries[1].payee);
chk("everything else still follows", "Petrol", groceries[2].payee);
chk("income is not offered while an expense is typed",
  false, groceries.some((p) => p.payee === "Payroll"));

const unseen = rankPayees(rows, "", { accountId: "sbi", categoryId: "travel", kind: "expense" });
chk("a fresh account and category still gets the favourites", "Petrol", unseen[0].payee);
chk("...and the whole list, not an empty one", 3, unseen.length);

chk("the text filter still applies", ["Chemist"],
  rankPayees(rows, "chem", { accountId: "hdfc", categoryId: "groceries" }).map((p) => p.payee));

chk("a picked suggestion carries what it was last filed under", "groceries",
  groceries[0].categoryId);

console.log();
console.log(`PASS=${pass} FAIL=${failures.length}`);
if (failures.length > 0) {
  console.log(`failed: ${failures.join(", ")}`);
  process.exit(1);
}
