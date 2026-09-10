#!/usr/bin/env bash
set -uo pipefail
API=${API:-http://127.0.0.1:8099/api}
PASS=0; FAIL=0; FAILED=()
chk(){ if [ "$2" = "$3" ]; then echo "  ok   $1"; PASS=$((PASS+1));
       else echo "  FAIL $1 -- expected [$2] got [$3]  body=$(head -c 160 /tmp/_b2 2>/dev/null)"; FAIL=$((FAIL+1)); FAILED+=("$1"); fi; }
J(){ python3 "$(dirname "$0")/pfjson.py" "$@"; }
code(){ curl -s -o /tmp/_b2 -w '%{http_code}' "$@"; }
JSON=(-H 'Content-Type: application/json')
# Unique per run, so the suite can be run repeatedly against a live database.
PF_RUN=$(date +%s)$RANDOM

R=$(curl -s -X POST $API/auth/register "${JSON[@]}" -d '{"email":"inv-'"$PF_RUN"'@pf.test","password":"supersecret1","name":"Inv"}')
TOK=$(echo "$R" | J accessToken); A=(-H "Authorization: Bearer $TOK")
chk "register" "yes" "$([ ${#TOK} -gt 20 ] && echo yes || echo no)"

echo "== currency =="
chk "rates endpoint"        "yes" "$(curl -s $API/fx/rates "${A[@]}" | J rates | awk '{print ($1>20)?"yes":"no"}')"
chk "rates are base-relative (INR base => INR rate 1)" "1.0000000000" "$(curl -s $API/fx/rates "${A[@]}" | python3 -c "
import sys,json
d=json.load(sys.stdin)
print(next(r['rate'] for r in d['rates'] if r['currency']=='INR'))")"
chk "convert USD->INR is plausible" "yes" "$(curl -s "$API/fx/convert?amount=100&from=USD&to=INR" "${A[@]}" | J amount | awk -F. '{print ($1>5000 && $1<15000)?"yes":"no"}')"
chk "same-currency convert is identity" "100.0000" "$(curl -s "$API/fx/convert?amount=100&from=INR&to=INR" "${A[@]}" | J amount)"
chk "unknown currency returns null not a wrong number" "None" "$(curl -s "$API/fx/convert?amount=100&from=ZZZ&to=INR" "${A[@]}" | J amount)"

echo "== multi-currency net worth =="
INR_ACC=$(curl -s $API/accounts "${A[@]}" | J --find name Cash id)
USD_ACC=$(curl -s -X POST $API/accounts "${A[@]}" "${JSON[@]}" -d '{"name":"US Bank","kind":"bank","openingBalance":"1000","currency":"USD"}' | J id)
chk "USD account keeps its own currency" "USD" "$(curl -s $API/accounts "${A[@]}" | J --find name "US Bank" currency)"
chk "USD account exposes a base-converted balance" "yes" "$(curl -s $API/accounts "${A[@]}" | python3 -c "
import sys,json
a=[x for x in json.load(sys.stdin) if x['name']=='US Bank'][0]
b=a['baseBalance']
print('yes' if b and 50000 < float(b) < 150000 else 'no:'+str(b))")"
chk "net worth sums across currencies" "yes" "$(curl -s $API/reports/dashboard "${A[@]}" | python3 -c "
import sys,json
d=json.load(sys.stdin)
nw=float(d['summary']['netWorth'])
print('yes' if 50000 < nw < 150000 else 'no:'+str(nw))")"
chk "dashboard states its base currency" "INR" "$(curl -s $API/reports/dashboard "${A[@]}" | J baseCurrency)"

echo "== investments =="
FD=$(curl -s -X POST $API/investments "${A[@]}" "${JSON[@]}" -d "{\"name\":\"HDFC FD\",\"kind\":\"fd\",\"principal\":\"100000\",\"ratePercent\":\"7\",\"compounding\":\"quarterly\",\"startDate\":\"2024-01-01\",\"maturityDate\":\"2029-01-01\",\"accountId\":\"$INR_ACC\"}" | J id)
chk "FD created" "yes" "$([ ${#FD} -gt 20 ] && echo yes || echo no)"
chk "FD has grown since 2024" "yes" "$(curl -s $API/investments "${A[@]}" | python3 -c "
import sys,json
i=json.load(sys.stdin)['items'][0]
cv=float(i['currentValue'])
print('yes' if cv > 110000 and cv < 125000 else 'no:'+str(cv))")"
chk "FD reports a maturity value" "yes" "$(curl -s $API/investments "${A[@]}" | python3 -c "
import sys,json
i=json.load(sys.stdin)['items'][0]
mv=float(i['maturityValue'])
print('yes' if 140000 < mv < 143000 else 'no:'+str(mv))")"
chk "FD annualised return is near the coupon" "yes" "$(curl -s $API/investments "${A[@]}" | python3 -c "
import sys,json
i=json.load(sys.stdin)['items'][0]
a=float(i['annualisedPercent'])
print('yes' if 6.5 < a < 7.5 else 'no:'+str(a))")"

SIP=$(curl -s -X POST $API/investments "${A[@]}" "${JSON[@]}" -d '{"name":"Index SIP","kind":"sip","monthlyContribution":"5000","ratePercent":"12","startDate":"2024-01-01"}' | J id)
chk "SIP invested counts only paid instalments" "yes" "$(curl -s $API/investments "${A[@]}" | python3 -c "
import sys,json
s=[x for x in json.load(sys.stdin)['items'] if x['name']=='Index SIP'][0]
inv=float(s['invested'])
print('yes' if inv >= 100000 and inv % 5000 == 0 else 'no:'+str(inv))")"
chk "SIP quotes no single CAGR" "None" "$(curl -s $API/investments "${A[@]}" | python3 -c "
import sys,json
s=[x for x in json.load(sys.stdin)['items'] if x['name']=='Index SIP'][0]
print(s['annualisedPercent'])")"

STK=$(curl -s -X POST $API/investments "${A[@]}" "${JSON[@]}" -d '{"name":"Infosys","kind":"stock","principal":"50000","currentValueOverride":"72500","startDate":"2024-06-01"}' | J id)
chk "stock uses the stated value" "72500.0000" "$(curl -s $API/investments "${A[@]}" | python3 -c "
import sys,json
s=[x for x in json.load(sys.stdin)['items'] if x['name']=='Infosys'][0]
print(s['currentValue'])")"
chk "stock is flagged as manually valued" "True" "$(curl -s $API/investments "${A[@]}" | python3 -c "
import sys,json
s=[x for x in json.load(sys.stdin)['items'] if x['name']=='Infosys'][0]
print(s['isManualValue'])")"
chk "portfolio summary totals up" "3" "$(curl -s $API/investments "${A[@]}" | J summary count)"
chk "summary reports base currency" "INR" "$(curl -s $API/investments "${A[@]}" | J summary baseCurrency)"

echo "== investment validation =="
chk "empty investment rejected"   "422" "$(code -X POST $API/investments "${A[@]}" "${JSON[@]}" -d '{"name":"Nothing","kind":"fd","startDate":"2024-01-01"}')"
chk "negative amount rejected"    "422" "$(code -X POST $API/investments "${A[@]}" "${JSON[@]}" -d '{"name":"Neg","kind":"fd","principal":"-5","startDate":"2024-01-01"}')"
chk "maturity before start = 422" "422" "$(code -X POST $API/investments "${A[@]}" "${JSON[@]}" -d '{"name":"Back","kind":"fd","principal":"100","startDate":"2026-01-01","maturityDate":"2024-01-01"}')"
chk "silly rate rejected"         "422" "$(code -X POST $API/investments "${A[@]}" "${JSON[@]}" -d '{"name":"Moon","kind":"fd","principal":"100","ratePercent":"900","startDate":"2024-01-01"}')"
chk "archive investment"          "200" "$(code -X DELETE $API/investments/$STK "${A[@]}")"
chk "archived hidden from list"   "2"   "$(curl -s $API/investments "${A[@]}" | J summary count)"

echo "== loan schedule =="
chk "EMI matches published figure" "yes" "$(curl -s "$API/calc/loan?principal=2500000&ratePercent=8.5&months=240" "${A[@]}" | python3 -c "
import sys,json
d=json.load(sys.stdin)
e=float(d['emi'])
print('yes' if 21690 < e < 21702 else 'no:'+str(e))")"
chk "schedule has one row per month"  "240" "$(curl -s "$API/calc/loan?principal=2500000&ratePercent=8.5&months=240" "${A[@]}" | J schedule)"
chk "loan ends at exactly zero"       "0.0000" "$(curl -s "$API/calc/loan?principal=2500000&ratePercent=8.5&months=240" "${A[@]}" | J schedule 239 balance)"
chk "absurd tenure rejected"          "422" "$(code "$API/calc/loan?principal=100&ratePercent=5&months=9999" "${A[@]}")"

echo "== isolation still holds for the new tables =="
R2=$(curl -s -X POST $API/auth/register "${JSON[@]}" -d '{"email":"inv2-'"$PF_RUN"'@pf.test","password":"supersecret2","name":"Inv2"}')
B=(-H "Authorization: Bearer $(echo "$R2" | J accessToken)")
chk "other user sees no investments" "0"   "$(curl -s $API/investments "${B[@]}" | J summary count)"
chk "other user cannot edit yours"   "404" "$(code -X PUT $API/investments/$FD "${B[@]}" "${JSON[@]}" -d '{"name":"stolen","kind":"fd","principal":"1","startDate":"2024-01-01"}')"
chk "other user cannot archive yours" "404" "$(code -X DELETE $API/investments/$FD "${B[@]}")"

echo; echo "PASS=$PASS FAIL=$FAIL"
[ $FAIL -gt 0 ] && printf 'failed: %s\n' "${FAILED[@]}"
exit 0
