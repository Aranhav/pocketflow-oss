import sys, json
try:
    d = json.load(sys.stdin)
    print(",".join(sorted({t["ownerName"] for t in d["items"]})))
except Exception as e:
    print("ERR:" + type(e).__name__)
