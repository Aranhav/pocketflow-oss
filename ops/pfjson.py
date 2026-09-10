import sys, json
# Usage: pfjson.py [path...]   e.g. pfjson.py summary expenses  |  pfjson.py items 0 id
# Special: --len, --find <key> <value> <field>, --count
try:
    d = json.load(sys.stdin)
except Exception:
    print("ERR"); sys.exit(0)
args = sys.argv[1:]
try:
    if args and args[0] == "--len":
        print(len(d)); sys.exit(0)
    if args and args[0] == "--find":
        _, key, val, field = args[:4]
        print(next(x[field] for x in d if str(x.get(key)) == val)); sys.exit(0)
    if args and args[0] == "--has":
        _, key, val = args[:3]
        print("yes" if any(str(x.get(key)) == val for x in d) else "no"); sys.exit(0)
    for a in args:
        d = d[int(a)] if a.lstrip("-").isdigit() and isinstance(d, list) else d[a]
    if isinstance(d, (list, dict)):
        print(len(d))
    else:
        print(d)
except Exception:
    print("ERR")
