#!/usr/bin/env bash
set -uo pipefail
API=${API:-http://127.0.0.1:8099/api}
PASS=0; FAIL=0; FAILED=()
chk(){ if [ "$2" = "$3" ]; then echo "  ok   $1"; PASS=$((PASS+1));
       else echo "  FAIL $1 -- expected [$2] got [$3]  $(head -c 140 /tmp/_b3 2>/dev/null)"; FAIL=$((FAIL+1)); FAILED+=("$1"); fi; }
J(){ python3 "$(dirname "$0")/pfjson.py" "$@"; }
code(){ curl -s -o /tmp/_b3 -w '%{http_code}' "$@"; }
JSON=(-H 'Content-Type: application/json')

# Unique per run, so re-running against a live database cannot collide with
# users left behind by the previous run.
RUN=$(date +%s)$RANDOM
reg(){ curl -s -X POST $API/auth/register "${JSON[@]}" -d "{\"email\":\"$1-$RUN@hh.test\",\"password\":\"supersecret1\",\"name\":\"$2\"}" | J accessToken; }
seed(){ # token, payee, amount
  local t=$1
  local acc=$(curl -s $API/accounts -H "Authorization: Bearer $t" | J 0 id)
  local cat=$(curl -s $API/categories -H "Authorization: Bearer $t" | J --find name Groceries id)
  curl -s -X POST $API/transactions -H "Authorization: Bearer $t" "${JSON[@]}" \
    -d "{\"accountId\":\"$acc\",\"kind\":\"expense\",\"amount\":\"$3\",\"occurredOn\":\"2026-09-01\",\"categoryId\":\"$cat\",\"payee\":\"$2\"}" >/dev/null
}

PARENT=$(reg "parent" "Parent"); P=(-H "Authorization: Bearer $PARENT")
CHILD=$(reg "child" "Child");    C=(-H "Authorization: Bearer $CHILD")
SOLO=$(reg "solo" "Solo");       S=(-H "Authorization: Bearer $SOLO")
seed "$PARENT" "ParentShop" "5000"
seed "$CHILD"  "ChildShop"  "300"
seed "$SOLO"   "SoloShop"   "999"

echo "== individual mode is the default and unchanged =="
chk "no household by default"        "None" "$(curl -s $API/household "${P[@]}" | J household)"
chk "parent sees only own txns"      "1"    "$(curl -s $API/transactions "${P[@]}" | J total)"
chk "solo sees only own txns"        "1"    "$(curl -s $API/transactions "${S[@]}" | J total)"
chk "asking for household without one changes nothing" "1" "$(curl -s "$API/transactions?scope=household" "${P[@]}" | J total)"
chk "dashboard has no member split when individual" "0" "$(curl -s $API/reports/dashboard "${P[@]}" | J byMember)"

echo "== forming a household =="
chk "create household" "200" "$(code -X POST $API/household "${P[@]}" "${JSON[@]}" -d '{"name":"Singh family"}')"
chk "creator is owner"  "owner" "$(curl -s $API/household "${P[@]}" | J household role)"
chk "owner can manage"  "True"  "$(curl -s $API/household "${P[@]}" | J household canManage)"
CODE=$(curl -s -X POST $API/household/invite "${P[@]}" "${JSON[@]}" -d '{"role":"child"}' | J code)
chk "invite code issued" "8" "${#CODE}"
chk "child joins"       "200" "$(code -X POST $API/household/join "${C[@]}" "${JSON[@]}" -d "{\"code\":\"$CODE\"}")"
chk "household has 2 members" "2" "$(curl -s $API/household "${P[@]}" | J household members)"
chk "child role is child" "child" "$(curl -s $API/household "${C[@]}" | J household role)"
chk "child cannot manage" "False" "$(curl -s $API/household "${C[@]}" | J household canManage)"
chk "code cannot be reused" "400" "$(code -X POST $API/household/join "${S[@]}" "${JSON[@]}" -d "{\"code\":\"$CODE\"}")"
chk "bogus code refused"    "400" "$(code -X POST $API/household/join "${S[@]}" "${JSON[@]}" -d '{"code":"ZZZZZZZZ"}')"

echo "== the visibility rules =="
chk "parent personal view stays personal" "1" "$(curl -s $API/transactions "${P[@]}" | J total)"
chk "parent combined view sees both"      "2" "$(curl -s "$API/transactions?scope=household" "${P[@]}" | J total)"
OWNERS=$(curl -s "$API/transactions?scope=household" "${P[@]}" | python3 "$(dirname "$0")/pf_owners.py")
chk "combined rows are attributed" "Child,Parent" "$OWNERS"
chk "CHILD combined view still shows only their own" "1" "$(curl -s "$API/transactions?scope=household" "${C[@]}" | J total)"
chk "child cannot see parent's payee" "no" "$(curl -s "$API/transactions?scope=household" "${C[@]}" | python3 -c "
import sys,json
print('yes' if any(t['payee']=='ParentShop' for t in json.load(sys.stdin)['items']) else 'no')")"
chk "outsider unaffected" "1" "$(curl -s "$API/transactions?scope=household" "${S[@]}" | J total)"
chk "outsider never appears in the household" "no" "$(curl -s "$API/transactions?scope=household" "${P[@]}" | python3 -c "
import sys,json
print('yes' if any(t['payee']=='SoloShop' for t in json.load(sys.stdin)['items']) else 'no')")"

echo "== combined dashboard =="
chk "combined spend adds up"   "5300" "$(curl -s "$API/reports/dashboard?scope=household&startDate=2026-09-01&endDate=2026-09-01" "${P[@]}" | J summary expenses | cut -d. -f1)"
chk "personal spend unchanged" "5000" "$(curl -s "$API/reports/dashboard?startDate=2026-09-01&endDate=2026-09-01" "${P[@]}" | J summary expenses | cut -d. -f1)"
chk "member breakdown present" "2"    "$(curl -s "$API/reports/dashboard?scope=household" "${P[@]}" | J byMember)"
chk "child combined = child only" "300" "$(curl -s "$API/reports/dashboard?scope=household&startDate=2026-09-01&endDate=2026-09-01" "${C[@]}" | J summary expenses | cut -d. -f1)"

echo "== writes stay personal even for a parent =="
CHILD_TXN=$(curl -s "$API/transactions?scope=household" "${P[@]}" | python3 -c "
import sys,json
print(next(t['id'] for t in json.load(sys.stdin)['items'] if t['payee']=='ChildShop'))")
CACC=$(curl -s $API/accounts "${C[@]}" | J 0 id)
CCAT=$(curl -s $API/categories "${C[@]}" | J --find name Groceries id)
PAY="{\"accountId\":\"$CACC\",\"kind\":\"expense\",\"amount\":\"1\",\"occurredOn\":\"2026-09-02\",\"categoryId\":\"$CCAT\"}"
chk "parent cannot edit child's transaction"   "404" "$(code -X PUT $API/transactions/$CHILD_TXN "${P[@]}" "${JSON[@]}" -d "$PAY")"
chk "parent cannot delete child's transaction" "404" "$(code -X DELETE $API/transactions/$CHILD_TXN "${P[@]}")"
chk "parent cannot post into child's account"  "404" "$(code -X POST $API/transactions "${P[@]}" "${JSON[@]}" -d "$PAY")"
chk "child's transaction survived"             "1"   "$(curl -s $API/transactions "${C[@]}" | J total)"

echo "== management =="
chk "child cannot invite"        "403" "$(code -X POST $API/household/invite "${C[@]}" "${JSON[@]}" -d '{"role":"adult"}')"
chk "child cannot remove parent" "403" "$(code -X DELETE $API/household/members/$(curl -s $API/household "${C[@]}" | python3 -c "
import sys,json
print(next(m['userId'] for m in json.load(sys.stdin)['household']['members'] if m['role']=='owner'))") "${C[@]}")"
chk "cannot join two households" "422" "$(code -X POST $API/household "${C[@]}" "${JSON[@]}" -d '{"name":"Second"}')"
CHILD_ID=$(curl -s $API/household "${P[@]}" | python3 -c "
import sys,json
print(next(m['userId'] for m in json.load(sys.stdin)['household']['members'] if m['role']=='child'))")
chk "owner promotes child to adult" "200" "$(code -X PATCH $API/household/members/$CHILD_ID "${P[@]}" "${JSON[@]}" -d '{"role":"adult"}')"
chk "promoted member now sees everyone" "2" "$(curl -s "$API/transactions?scope=household" "${C[@]}" | J total)"
chk "owner removes member"          "200" "$(code -X DELETE $API/household/members/$CHILD_ID "${P[@]}")"
chk "removed member loses access"   "1"   "$(curl -s "$API/transactions?scope=household" "${C[@]}" | J total)"
chk "removed member has no household" "None" "$(curl -s $API/household "${C[@]}" | J household)"
chk "owner can leave when alone"    "200" "$(code -X POST $API/household/leave "${P[@]}")"
chk "parent back to individual"     "None" "$(curl -s $API/household "${P[@]}" | J household)"
chk "parent data intact after leaving" "1" "$(curl -s $API/transactions "${P[@]}" | J total)"

echo; echo "PASS=$PASS FAIL=$FAIL"
[ $FAIL -gt 0 ] && printf 'failed: %s\n' "${FAILED[@]}"
exit 0
