#!/usr/bin/env bash
set -uo pipefail
API=http://127.0.0.1:8099/api
PASS=0; FAIL=0; FAILED=()
chk() { if [ "$2" = "$3" ]; then echo "  ok   $1"; PASS=$((PASS+1));
        else echo "  FAIL $1 -- expected [$2] got [$3]  body=$(body)"; FAIL=$((FAIL+1)); FAILED+=("$1"); fi; }
J() { python3 "$(dirname "$0")/pfjson.py" "$@"; }
code() { curl -s -o /tmp/_body -w '%{http_code}' "$@"; }
body() { head -c 200 /tmp/_body 2>/dev/null; }
JSON=(-H 'Content-Type: application/json')
# Unique per run, so the suite can be run repeatedly against a live database.
PF_RUN=$(date +%s)$RANDOM

echo "== auth =="
R=$(curl -s -X POST $API/auth/register "${JSON[@]}" -d '{"email":"alice-'"$PF_RUN"'@pf.test","password":"supersecret1","name":"Alice"}')
A_TOK=$(echo "$R" | J accessToken); A_REF=$(echo "$R" | J refreshToken)
chk "register returns an access token" "yes" "$([ ${#A_TOK} -gt 20 ] && echo yes || echo no)"
chk "register seeds settings"          "INR" "$(echo "$R" | J settings defaultCurrency)"
R=$(curl -s -X POST $API/auth/register "${JSON[@]}" -d '{"email":"bob-'"$PF_RUN"'@pf.test","password":"supersecret2","name":"Bob"}')
B_TOK=$(echo "$R" | J accessToken)
chk "duplicate email rejected" "409" "$(code -X POST $API/auth/register "${JSON[@]}" -d '{"email":"alice-'"$PF_RUN"'@pf.test","password":"supersecret1","name":"A"}')"
chk "short password rejected"  "422" "$(code -X POST $API/auth/register "${JSON[@]}" -d '{"email":"c-'"$PF_RUN"'@pf.test","password":"short","name":"C"}')"
chk "invalid email rejected"   "422" "$(code -X POST $API/auth/register "${JSON[@]}" -d '{"email":"nope","password":"supersecret1","name":"C"}')"
chk "wrong password rejected"  "400" "$(code -X POST $API/auth/login "${JSON[@]}" -d '{"email":"alice-'"$PF_RUN"'@pf.test","password":"wrongwrong"}')"
chk "unknown user rejected"    "400" "$(code -X POST $API/auth/login "${JSON[@]}" -d '{"email":"ghost-'"$PF_RUN"'@pf.test","password":"whatever12"}')"
chk "no token = 401"           "401" "$(code $API/accounts)"
chk "junk token = 401"         "401" "$(code $API/accounts -H 'Authorization: Bearer garbage')"
chk "login works"              "yes" "$(curl -s -X POST $API/auth/login "${JSON[@]}" -d '{"email":"alice-'"$PF_RUN"'@pf.test","password":"supersecret1"}' | J accessToken | awk '{print (length($0)>20)?"yes":"no"}')"

A=(-H "Authorization: Bearer $A_TOK"); B=(-H "Authorization: Bearer $B_TOK")

echo "== seed =="
chk "default categories created" "yes" "$(curl -s $API/categories "${A[@]}" | J --len | awk '{print ($1>20)?"yes":"no"}')"
# New accounts start with cash, bank and card so the app is usable at once.
chk "starter accounts created"   "3"   "$(curl -s $API/accounts "${A[@]}" | J --len)"

echo "== accounts =="
HDFC=$(curl -s -X POST $API/accounts "${A[@]}" "${JSON[@]}" -d '{"name":"HDFC","kind":"bank","openingBalance":"1000.00"}' | J id)
CASH=$(curl -s $API/accounts "${A[@]}" | J --find name Cash id)
bal() { curl -s $API/accounts "${A[@]}" | J --find name "$1" currentBalance; }
chk "opening balance becomes balance" "1000.0000" "$(bal HDFC)"
chk "duplicate account name = 409"    "409" "$(code -X POST $API/accounts "${A[@]}" "${JSON[@]}" -d '{"name":"hdfc","kind":"bank"}')"

echo "== balance correction =="
# An account to correct without disturbing the balances asserted further down.
FIX=$(curl -s -X POST $API/accounts "${A[@]}" "${JSON[@]}" -d '{"name":"Fixups","kind":"cash","openingBalance":"100.00"}' | J id)
txns_on() { curl -s "$API/transactions?accountId=$1&limit=200" "${A[@]}" | J total; }

# Recording the difference: the balance lands on target and an entry explains it.
curl -s -X PATCH $API/accounts/$FIX "${A[@]}" "${JSON[@]}" \
  -d '{"balance":{"target":"175.00","mode":"adjustment","occurredOn":"2026-09-02","note":"Counted the tin"}}' >/dev/null
chk "adjustment reaches the target"  "175.0000" "$(bal Fixups)"
chk "adjustment leaves an entry"     "1"        "$(txns_on $FIX)"
chk "adjustment is a credit"         "income"   "$(curl -s "$API/transactions?accountId=$FIX" "${A[@]}" | J items 0 kind)"
chk "adjustment keeps the note"      "Counted the tin" "$(curl -s "$API/transactions?accountId=$FIX" "${A[@]}" | J items 0 notes)"

# A downward correction is the mirror image.
curl -s -X PATCH $API/accounts/$FIX "${A[@]}" "${JSON[@]}" \
  -d '{"balance":{"target":"150.00","mode":"adjustment"}}' >/dev/null
chk "downward adjustment lands"      "150.0000" "$(bal Fixups)"
chk "downward adjustment is a debit" "expense"  "$(curl -s "$API/transactions?accountId=$FIX" "${A[@]}" | J items 0 kind)"
chk "second entry recorded"          "2"        "$(txns_on $FIX)"

# Moving the opening figure instead: same target, no new entry.
curl -s -X PATCH $API/accounts/$FIX "${A[@]}" "${JSON[@]}" \
  -d '{"balance":{"target":"500.00","mode":"opening"}}' >/dev/null
chk "opening mode reaches target"    "500.0000" "$(bal Fixups)"
chk "opening mode records nothing"   "2"        "$(txns_on $FIX)"
chk "opening figure absorbed it"     "450.0000" "$(curl -s $API/accounts "${A[@]}" | J --find name Fixups openingBalance)"

# Setting the balance to what it already is must not manufacture a zero entry.
curl -s -X PATCH $API/accounts/$FIX "${A[@]}" "${JSON[@]}" \
  -d '{"balance":{"target":"500.00","mode":"adjustment"}}' >/dev/null
chk "no-op correction writes nothing" "2"       "$(txns_on $FIX)"

# Another user cannot correct an account that is not theirs.
chk "correcting someone else's account = 404" "404" \
  "$(code -X PATCH $API/accounts/$FIX "${B[@]}" "${JSON[@]}" -d '{"balance":{"target":"9.00","mode":"opening"}}')"

echo "== transactions & derived balances =="
CAT=$(curl -s $API/categories "${A[@]}" | J --find name Groceries id)
SAL=$(curl -s $API/categories "${A[@]}" | J --find name Salary id)
curl -s -X POST $API/transactions "${A[@]}" "${JSON[@]}" -d "{\"accountId\":\"$HDFC\",\"kind\":\"expense\",\"amount\":\"250.50\",\"occurredOn\":\"2026-09-01\",\"categoryId\":\"$CAT\",\"payee\":\"BigBazaar\"}" >/dev/null
chk "expense lowers balance" "749.5000" "$(bal HDFC)"
TID=$(curl -s -X POST $API/transactions "${A[@]}" "${JSON[@]}" -d "{\"accountId\":\"$HDFC\",\"kind\":\"income\",\"amount\":\"500\",\"occurredOn\":\"2026-09-02\",\"categoryId\":\"$SAL\"}" | J id)
chk "income raises balance"  "1249.5000" "$(bal HDFC)"
curl -s -X PUT $API/transactions/$TID "${A[@]}" "${JSON[@]}" -d "{\"accountId\":\"$HDFC\",\"kind\":\"expense\",\"amount\":\"500\",\"occurredOn\":\"2026-09-02\",\"categoryId\":\"$CAT\"}" >/dev/null
chk "income->expense edit recomputes" "249.5000" "$(bal HDFC)"
curl -s -X PUT $API/transactions/$TID "${A[@]}" "${JSON[@]}" -d "{\"accountId\":\"$CASH\",\"kind\":\"expense\",\"amount\":\"500\",\"occurredOn\":\"2026-09-02\",\"categoryId\":\"$CAT\"}" >/dev/null
chk "moving accounts recomputes both (src)" "749.5000"  "$(bal HDFC)"
chk "moving accounts recomputes both (dst)" "-500.0000" "$(bal Cash)"
curl -s -X DELETE $API/transactions/$TID "${A[@]}" >/dev/null
chk "delete restores balance" "0.0000" "$(bal Cash)"

echo "== transfers =="
curl -s -X POST $API/transactions "${A[@]}" "${JSON[@]}" -d "{\"accountId\":\"$HDFC\",\"toAccountId\":\"$CASH\",\"kind\":\"transfer\",\"amount\":\"200\",\"occurredOn\":\"2026-09-03\"}" >/dev/null
chk "transfer debits source"  "549.5000" "$(bal HDFC)"
chk "transfer credits target" "200.0000" "$(bal Cash)"
chk "self-transfer rejected"        "422" "$(code -X POST $API/transactions "${A[@]}" "${JSON[@]}" -d "{\"accountId\":\"$HDFC\",\"toAccountId\":\"$HDFC\",\"kind\":\"transfer\",\"amount\":\"5\",\"occurredOn\":\"2026-09-03\"}")"
chk "negative amount rejected"      "422" "$(code -X POST $API/transactions "${A[@]}" "${JSON[@]}" -d "{\"accountId\":\"$HDFC\",\"kind\":\"expense\",\"amount\":\"-5\",\"occurredOn\":\"2026-09-03\",\"categoryId\":\"$CAT\"}")"
chk "expense without category = 422" "422" "$(code -X POST $API/transactions "${A[@]}" "${JSON[@]}" -d "{\"accountId\":\"$HDFC\",\"kind\":\"expense\",\"amount\":\"5\",\"occurredOn\":\"2026-09-03\"}")"
chk "transfer not counted as expense" "0" "$(curl -s "$API/reports/dashboard?startDate=2026-09-03&endDate=2026-09-03" "${A[@]}" | J summary expenses | cut -d. -f1)"

echo "== isolation =="
chk "Bob cannot patch Alice's account"  "404" "$(code -X PATCH $API/accounts/$HDFC "${B[@]}" "${JSON[@]}" -d '{"name":"stolen"}')"
chk "Bob cannot delete Alice's account" "404" "$(code -X DELETE $API/accounts/$HDFC "${B[@]}")"
chk "Bob sees only his own accounts"    "3"   "$(curl -s $API/accounts "${B[@]}" | J --len)"
BOBACC=$(curl -s $API/accounts "${B[@]}" | J 0 id)
P1="{\"accountId\":\"$HDFC\",\"kind\":\"expense\",\"amount\":\"1\",\"occurredOn\":\"2026-09-03\",\"categoryId\":\"$CAT\"}"
P2="{\"accountId\":\"$BOBACC\",\"kind\":\"expense\",\"amount\":\"1\",\"occurredOn\":\"2026-09-03\",\"categoryId\":\"$CAT\"}"
RC=$(code -X POST $API/transactions "${B[@]}" "${JSON[@]}" -d "$P1")
chk "Bob cannot post to Alice's account" "404" "$RC"
RC=$(code -X POST $API/transactions "${B[@]}" "${JSON[@]}" -d "$P2")
chk "Bob cannot use Alice's category"    "404" "$RC"
chk "Bob's dashboard is empty"           "0"   "$(curl -s $API/reports/dashboard "${B[@]}" | J summary transactionCount)"
chk "Bob cannot read Alice's transaction" "404" "$(code $API/transactions/$TID "${B[@]}")"

echo "== search & pagination =="
for i in $(seq 1 60); do
  curl -s -X POST $API/transactions "${A[@]}" "${JSON[@]}" -d "{\"accountId\":\"$CASH\",\"kind\":\"expense\",\"amount\":\"1\",\"occurredOn\":\"2026-08-$(printf %02d $((i%28+1)))\",\"categoryId\":\"$CAT\",\"payee\":\"filler$i\"}" >/dev/null
done
chk "search finds a row past page 1"  "1"  "$(curl -s "$API/transactions?search=filler57" "${A[@]}" | J total)"
chk "total counts all matches"        "60" "$(curl -s "$API/transactions?search=filler&limit=10" "${A[@]}" | J total)"
chk "limit is honoured"               "10" "$(curl -s "$API/transactions?search=filler&limit=10" "${A[@]}" | J items)"
chk "offset paginates"                "yes" "$([ "$(curl -s "$API/transactions?search=filler&limit=1&offset=0" "${A[@]}" | J items 0 id)" != "$(curl -s "$API/transactions?search=filler&limit=1&offset=1" "${A[@]}" | J items 0 id)" ] && echo yes || echo no)"
chk "date filter works"               "60" "$(curl -s "$API/transactions?startDate=2026-08-01&endDate=2026-08-31" "${A[@]}" | J total)"

echo "== budgets =="
curl -s -X POST $API/budgets "${A[@]}" "${JSON[@]}" -d "{\"categoryId\":\"$CAT\",\"amount\":\"1000\",\"period\":\"monthly\",\"periodYear\":2026,\"periodMonth\":9}" >/dev/null
chk "budget rolls up spend"      "250.5000" "$(curl -s "$API/budgets?year=2026&month=9" "${A[@]}" | J 0 spent)"
PB="{\"categoryId\":\"$CAT\",\"amount\":\"500\",\"period\":\"monthly\",\"periodYear\":2026,\"periodMonth\":9}"
RC=$(code -X POST $API/budgets "${A[@]}" "${JSON[@]}" -d "$PB")
chk "duplicate budget = 409"     "409" "$RC"
chk "budget on income cat = 422" "422" "$(code -X POST $API/budgets "${A[@]}" "${JSON[@]}" -d "{\"categoryId\":\"$SAL\",\"amount\":\"500\"}")"

echo "== categories =="
SUB=$(curl -s -X POST $API/categories "${A[@]}" "${JSON[@]}" -d "{\"name\":\"Chai\",\"kind\":\"expense\",\"parentId\":\"$CAT\"}" | J id)
chk "subcategory of a subcategory = 422" "422" "$(code -X POST $API/categories "${A[@]}" "${JSON[@]}" -d "{\"name\":\"Deep\",\"kind\":\"expense\",\"parentId\":\"$SUB\"}")"
chk "mismatched kind rejected"           "422" "$(code -X POST $API/categories "${A[@]}" "${JSON[@]}" -d "{\"name\":\"Odd\",\"kind\":\"income\",\"parentId\":\"$CAT\"}")"

echo "== archive / restore =="
curl -s -X DELETE $API/accounts/$HDFC "${A[@]}" >/dev/null
chk "archived hidden by default"   "no"  "$(curl -s $API/accounts "${A[@]}" | J --has name HDFC)"
chk "archived shown on request"    "yes" "$(curl -s "$API/accounts?includeArchived=true" "${A[@]}" | J --has name HDFC)"
chk "restore works"                "200" "$(code -X POST $API/accounts/$HDFC/restore "${A[@]}")"
chk "destroy refuses with history" "422" "$(code -X DELETE $API/accounts/$HDFC/destroy "${A[@]}")"
EMPTY=$(curl -s -X POST $API/accounts "${A[@]}" "${JSON[@]}" -d '{"name":"Scratch","kind":"cash"}' | J id)
chk "destroy works when empty"     "200" "$(code -X DELETE $API/accounts/$EMPTY/destroy "${A[@]}")"

echo "== recurring =="
REC=$(curl -s -X POST $API/recurring "${A[@]}" "${JSON[@]}" -d "{\"accountId\":\"$CASH\",\"kind\":\"expense\",\"amount\":\"99\",\"categoryId\":\"$CAT\",\"frequency\":\"monthly\",\"startDate\":\"2026-07-15\"}" | J id)
chk "recurring created" "yes" "$([ ${#REC} -gt 20 ] && echo yes || echo no)"
chk "run materialises past dues" "yes" "$(curl -s -X POST $API/recurring/run "${A[@]}" | J created | awk '{print ($1>0)?"yes":"no"}')"
curl -s -X DELETE $API/recurring/$REC "${A[@]}" >/dev/null
chk "archived recurring hidden" "0" "$(curl -s $API/recurring "${A[@]}" | J --len)"

echo "== reports =="
# Twelve months now that the reports chart lives on the dashboard.
chk "dashboard has a trend series" "12"   "$(curl -s $API/reports/dashboard "${A[@]}" | J trend)"
chk "expense breakdown non-empty"  "yes" "$(curl -s $API/reports/expense-by-category "${A[@]}" | J --len | awk '{print ($1>0)?"yes":"no"}')"
chk "balance history length"       "30"  "$(curl -s $API/reports/balance-history "${A[@]}" | J --len)"

echo "== settings & export =="
chk "settings patch"    "USD" "$(curl -s -X PATCH $API/settings "${A[@]}" "${JSON[@]}" -d '{"defaultCurrency":"usd"}' | J defaultCurrency)"
chk "bad theme = 422"   "422" "$(code -X PATCH $API/settings "${A[@]}" "${JSON[@]}" -d '{"theme":"neon"}')"
chk "csv export header" "Date,Account,Category,Subcategory,Note,Amount,Income/Expense,Description" "$(curl -s $API/settings/export "${A[@]}" | head -1 | tr -d '\r')"
chk "currencies list"   "yes" "$(curl -s $API/settings/currencies "${A[@]}" | J --len | awk '{print ($1>20)?"yes":"no"}')"

echo "== refresh rotation =="
R=$(curl -s -X POST $API/auth/refresh "${JSON[@]}" -d "{\"refreshToken\":\"$A_REF\"}")
chk "refresh issues a new token" "yes" "$(echo "$R" | J accessToken | awk '{print (length($0)>20)?"yes":"no"}')"
chk "used refresh token is dead" "401" "$(code -X POST $API/auth/refresh "${JSON[@]}" -d "{\"refreshToken\":\"$A_REF\"}")"


echo "== offline replay is idempotent =="
# A queued entry is replayed verbatim when the connection returns. Sending the
# same client reference twice must add the entry once, or a train journey with
# a flaky signal would silently double someone's spending.
IDEM_CAT=$(curl -s $API/categories "${A[@]}" | J --find name Groceries id)
IDEM=$(curl -s -X POST $API/accounts "${A[@]}" "${JSON[@]}" -d '{"name":"Queue","kind":"cash","openingBalance":"0"}' | J id)
REF="offline-$PF_RUN-1"
post_queued() {
  curl -s -X POST $API/transactions "${A[@]}" "${JSON[@]}" \
    -d '{"accountId":"'"$IDEM"'","kind":"expense","amount":"40.00","occurredOn":"2026-09-03","categoryId":"'"$IDEM_CAT"'","clientRef":"'"$REF"'"}'
}
T1=$(post_queued | J id)
T2=$(post_queued | J id)
chk "replayed entry is not duplicated" "1"   "$(curl -s "$API/transactions?accountId=$IDEM" "${A[@]}" | J total)"
chk "replay returns the same entry"    "yes" "$([ "$T1" = "$T2" ] && echo yes || echo no)"
chk "replay did not double the balance" "-40.0000" "$(bal Queue)"

# Two genuinely separate entries still both land when each carries its own ref.
curl -s -X POST $API/transactions "${A[@]}" "${JSON[@]}" \
  -d '{"accountId":"'"$IDEM"'","kind":"expense","amount":"40.00","occurredOn":"2026-09-03","categoryId":"'"$IDEM_CAT"'","clientRef":"offline-'"$PF_RUN"'-2"}' >/dev/null
chk "a different ref is a new entry"   "2"   "$(curl -s "$API/transactions?accountId=$IDEM" "${A[@]}" | J total)"

# Entries typed in normally carry no reference and must never collide.
for _ in 1 2; do
  curl -s -X POST $API/transactions "${A[@]}" "${JSON[@]}" \
    -d '{"accountId":"'"$IDEM"'","kind":"expense","amount":"5.00","occurredOn":"2026-09-04","categoryId":"'"$IDEM_CAT"'"}' >/dev/null
done
chk "entries without a ref both land"  "4"   "$(curl -s "$API/transactions?accountId=$IDEM" "${A[@]}" | J total)"

# One user's reference must not block another user's.
chk "refs are scoped per user" "200" \
  "$(code -X POST $API/transactions "${B[@]}" "${JSON[@]}" -d '{"accountId":"'"$(curl -s $API/accounts "${B[@]}" | J --find name Cash id)"'","kind":"expense","amount":"7.00","occurredOn":"2026-09-03","categoryId":"'"$(curl -s $API/categories "${B[@]}" | J --find name Groceries id)"'","clientRef":"'"$REF"'"}')"


echo "== credit-card statement cycle =="
# A statement dated the Dth covers up to the end of the (D-1)th: something
# bought on the statement day itself belongs to the bill still being run up, not
# the one the bank has already asked for. Dating the card's statement day to
# *today* makes that boundary land between yesterday and today whenever the
# suite is run.
DAY=$(python3 -c 'import datetime; print(datetime.date.today().day)')
TODAY=$(python3 -c 'import datetime; print(datetime.date.today())')
YEST=$(python3 -c 'import datetime; print(datetime.date.today() - datetime.timedelta(days=1))')
TOM=$(python3 -c 'import datetime; print(datetime.date.today() + datetime.timedelta(days=1))')
# The previous statement, clamped to the length of that month.
PREV=$(python3 -c '
import calendar, datetime
t = datetime.date.today()
y, m = (t.year, t.month - 1) if t.month > 1 else (t.year - 1, 12)
print(datetime.date(y, m, min(t.day, calendar.monthrange(y, m)[1])))')

CARD=$(curl -s -X POST $API/accounts "${A[@]}" "${JSON[@]}" \
  -d '{"name":"Card cycle","kind":"credit_card","openingBalance":"0","billDay":'"$DAY"',"dueDay":'"$DAY"'}' | J id)
card() { curl -s $API/accounts "${A[@]}" | J --find id "$CARD" "$1"; }
spend() { # <amount> <date>
  curl -s -X POST $API/transactions "${A[@]}" "${JSON[@]}" \
    -d '{"accountId":"'"$CARD"'","kind":"expense","amount":"'"$1"'","occurredOn":"'"$2"'","categoryId":"'"$CAT"'"}' >/dev/null
}

spend 100.00 "$YEST"
spend 200.00 "$TODAY"
spend 300.00 "$TOM"

chk "the statement is today's"          "$TODAY" "$(card statementDate)"
chk "the cycle ends the day before it"  "$YEST"  "$(card cycleEnd)"
chk "and began at the last statement"   "$PREV"  "$(card cycleStart)"
chk "yesterday's spend is billed"       "100.0000" "$(card billed)"
chk "the statement day is not billed"   "500.0000" "$(card unbilled)"
chk "the bill is due after the statement" "yes" \
  "$([ "$(card dueDate)" \> "$TODAY" ] && echo yes || echo no)"

# Paying the statement clears what is payable without touching new spend.
PAYER=$(curl -s -X POST $API/accounts "${A[@]}" "${JSON[@]}" -d '{"name":"Card payer","kind":"bank","openingBalance":"1000.00"}' | J id)
curl -s -X POST $API/transactions "${A[@]}" "${JSON[@]}" \
  -d '{"accountId":"'"$PAYER"'","toAccountId":"'"$CARD"'","kind":"transfer","amount":"100.00","occurredOn":"'"$TODAY"'"}' >/dev/null
chk "paying the bill leaves nothing payable" "0.0000"   "$(card billed)"
chk "...and does not net off new spend"      "500.0000" "$(card unbilled)"

echo "== payee suggestions follow the entry =="
# Suggestions are ranked for the entry being typed: the account and category on
# the form first, then everything else by how often it has been used. Every
# payee here is tagged with the run so the assertions cannot be disturbed by
# whatever else this user has recorded.
PA=$(curl -s -X POST $API/accounts "${A[@]}" "${JSON[@]}" -d '{"name":"Payee A","kind":"bank","openingBalance":"0"}' | J id)
PB=$(curl -s -X POST $API/accounts "${A[@]}" "${JSON[@]}" -d '{"name":"Payee B","kind":"bank","openingBalance":"0"}' | J id)
PC=$(curl -s -X POST $API/accounts "${A[@]}" "${JSON[@]}" -d '{"name":"Payee C","kind":"bank","openingBalance":"0"}' | J id)
FOOD=$(curl -s $API/categories "${A[@]}" | J --find name Groceries id)
SALARY=$(curl -s $API/categories "${A[@]}" | J --find name Salary id)
pay() { # <account> <category> <payee> <kind>
  curl -s -X POST $API/transactions "${A[@]}" "${JSON[@]}" \
    -d '{"accountId":"'"$1"'","kind":"'"$4"'","amount":"12.00","occurredOn":"2026-09-06","categoryId":"'"$2"'","payee":"'"$3"'"}' >/dev/null
}
# Once on A with the grocery category; three times on B, so frequency alone
# would put it first.
pay "$PA" "$FOOD" "Alpha-$PF_RUN" expense
for _ in 1 2 3; do pay "$PB" "$FOOD" "Beta-$PF_RUN" expense; done
pay "$PA" "$SALARY" "Gamma-$PF_RUN" income

suggest() { curl -s "$API/transactions/payees?q=$PF_RUN&$1" "${A[@]}"; }
chk "the account and category on the form win" "Alpha-$PF_RUN" \
  "$(suggest "accountId=$PA&categoryId=$FOOD&kind=expense" | J 0 payee)"
chk "the other account's payee follows"        "Beta-$PF_RUN" \
  "$(suggest "accountId=$PA&categoryId=$FOOD&kind=expense" | J 1 payee)"
chk "switching account switches the order"     "Beta-$PF_RUN" \
  "$(suggest "accountId=$PB&categoryId=$FOOD&kind=expense" | J 0 payee)"
chk "an unused account falls back to most-used" "Beta-$PF_RUN" \
  "$(suggest "accountId=$PC&kind=expense" | J 0 payee)"
chk "...and still offers the rest"              "2" \
  "$(suggest "accountId=$PC&kind=expense" | J --len)"
chk "an income payee is not offered on an expense" "2" \
  "$(suggest "kind=expense" | J --len)"
chk "the income payee is offered on income"     "Gamma-$PF_RUN" \
  "$(suggest "kind=income" | J 0 payee)"
chk "a picked suggestion carries its category"  "$FOOD" \
  "$(suggest "accountId=$PA&categoryId=$FOOD&kind=expense" | J 0 categoryId)"

echo "== concurrent edits =="
# Two devices, both offline, both holding an edit to the same entry. The one
# that reconnects second must not silently overwrite the first.
VER_ACC=$(curl -s -X POST $API/accounts "${A[@]}" "${JSON[@]}" -d '{"name":"Versioned","kind":"cash","openingBalance":"0"}' | J id)
VER_CAT=$(curl -s $API/categories "${A[@]}" | J --find name Groceries id)
VER_TXN=$(curl -s -X POST $API/transactions "${A[@]}" "${JSON[@]}" \
  -d '{"accountId":"'"$VER_ACC"'","kind":"expense","amount":"10.00","occurredOn":"2026-09-05","categoryId":"'"$VER_CAT"'"}' | J id)
tx_field() { curl -s "$API/transactions?accountId=$VER_ACC" "${A[@]}" | J items 0 "$1"; }

chk "a new entry starts at version 1" "1" "$(tx_field version)"

edit_txn() { # <amount> <version-or-empty>
  local ver="$2"
  local payload='{"accountId":"'"$VER_ACC"'","kind":"expense","amount":"'"$1"'","occurredOn":"2026-09-05","categoryId":"'"$VER_CAT"'"'
  [ -n "$ver" ] && payload="$payload"',"version":'"$ver"
  echo "$payload}"
}

# Device one gets there first and the version moves on.
curl -s -X PUT $API/transactions/$VER_TXN "${A[@]}" "${JSON[@]}" -d "$(edit_txn 20.00 1)" >/dev/null
chk "first edit applies"              "20.0000" "$(tx_field amount)"
chk "applying an edit bumps version"  "2"       "$(tx_field version)"

# Device two was composed against version 1 and must be refused.
STALE=$(curl -s -o /dev/null -w '%{http_code}' -X PUT $API/transactions/$VER_TXN "${A[@]}" "${JSON[@]}" -d "$(edit_txn 99.00 1)")
chk "a stale edit is refused"         "409"     "$STALE"
chk "the refused edit changed nothing" "20.0000" "$(tx_field amount)"
chk "a refused edit does not bump version" "2"  "$(tx_field version)"

# The refusal carries the record as it stands, so the user can compare.
CONFLICT=$(curl -s -X PUT $API/transactions/$VER_TXN "${A[@]}" "${JSON[@]}" -d "$(edit_txn 99.00 1)")
chk "conflict returns the current amount"  "20.0000" "$(echo "$CONFLICT" | J current amount)"
chk "conflict returns the current version" "2"       "$(echo "$CONFLICT" | J current version)"

# Retrying against the version it was told about is how the user keeps theirs.
curl -s -X PUT $API/transactions/$VER_TXN "${A[@]}" "${JSON[@]}" -d "$(edit_txn 99.00 2)" >/dev/null
chk "retry with the fresh version wins" "99.0000" "$(tx_field amount)"

# Omitting the version is still allowed, for imports and scripts that have no
# opinion about what they are replacing.
curl -s -X PUT $API/transactions/$VER_TXN "${A[@]}" "${JSON[@]}" -d "$(edit_txn 5.00 "")" >/dev/null
chk "an edit with no version still applies" "5.0000" "$(tx_field amount)"

# A version that matches nothing on a row that does not exist is a 404, not a
# conflict -- "someone changed it" and "it is gone" are different answers.
chk "editing a missing entry is 404" "404" \
  "$(code -X PUT $API/transactions/00000000-0000-0000-0000-000000000000 "${A[@]}" "${JSON[@]}" -d "$(edit_txn 5.00 1)")"

# Accounts carry the same protection.
AVER=$(curl -s $API/accounts "${A[@]}" | J --find name Versioned version)
chk "account edit needs the right version" "409" \
  "$(code -X PATCH $API/accounts/$VER_ACC "${A[@]}" "${JSON[@]}" -d '{"name":"Versioned","kind":"cash","version":999}')"
curl -s -X PATCH $API/accounts/$VER_ACC "${A[@]}" "${JSON[@]}" -d '{"name":"Versioned two","kind":"cash","version":'"$AVER"'}' >/dev/null
chk "account edit with the right version applies" "Versioned two" \
  "$(curl -s $API/accounts "${A[@]}" | J --find id "$VER_ACC" name)"

echo
echo "PASS=$PASS FAIL=$FAIL"
[ $FAIL -gt 0 ] && printf 'failed: %s\n' "${FAILED[@]}"
exit 0
