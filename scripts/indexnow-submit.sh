#!/usr/bin/env bash
# Pings IndexNow (Bing, Yandex and others) with the URLs of a site that changed.
#
# Usage:
#   indexnow-submit.sh --snapshot <host> <out-file>
#       Save the live sitemap XML (child sitemaps included) to <out-file>.
#       Run it before a deploy to capture the "before" state.
#   indexnow-submit.sh [--dry-run] <host> <key> <old-sitemap-file> [--all]
#       Fetch the live sitemap and submit the URLs that are new, or whose
#       <lastmod> changed, compared with <old-sitemap-file>. With --all, submit
#       every URL. A missing or empty <old-sitemap-file> submits nothing, so a
#       failed snapshot can never turn into a mass submission.
#
# --dry-run prints the URL count and payload size instead of posting.
# Only URLs on exactly <host> are sent: IndexNow rejects other hosts. The key
# file must be served at https://<host>/<key>.txt (it is public by design).
# Needs only curl, grep, sed and awk.
set -euo pipefail

ENDPOINT="https://api.indexnow.org/indexnow"
BATCH=10000

dry_run=0
all=0
args=()
for a in "$@"; do
  case "$a" in
    --dry-run) dry_run=1 ;;
    --all) all=1 ;;
    *) args+=("$a") ;;
  esac
done
set -- "${args[@]+"${args[@]}"}"

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

fetch() {
  curl -fsS --retry 3 --max-time 60 -H 'Cache-Control: no-cache' "$1"
}

# Print <loc> values found in XML on stdin, one per line, &amp; decoded.
locs() {
  tr '\n' ' ' | sed 's#</loc>#</loc>\n#g' |
    sed -n 's#.*<loc>[[:space:]]*\([^<]*[^<[:space:]]\)[[:space:]]*</loc>.*#\1#p' |
    sed 's/&amp;/\&/g'
}

# Print the sitemap XML for a host. A sitemap index is replaced by the
# concatenated XML of its child sitemaps that live on the same host.
fetch_sitemaps() {
  local host=$1 root child
  root=$(fetch "https://$host/sitemap.xml")
  if grep -q '<sitemapindex' <<<"$root"; then
    locs <<<"$root" | grep -E "^https://$host/" |
      while IFS= read -r child; do
        fetch "$child"
        printf '\n'
      done
  else
    printf '%s\n' "$root"
  fi
}

# Print "<url><TAB><lastmod>" for each <url> entry on the given host.
pairs() {
  local host=$1
  tr '\n' ' ' | sed 's#</url>#</url>\n#g' | awk -v host="$host" '
    function tag(s, name,    open, rest, e) {
      open = "<" name ">"
      if (!match(s, open)) return ""
      rest = substr(s, RSTART + RLENGTH)
      e = index(rest, "</" name ">")
      if (!e) return ""
      rest = substr(rest, 1, e - 1)
      gsub(/^[ \t]+|[ \t]+$/, "", rest)
      return rest
    }
    {
      loc = tag($0, "loc")
      if (loc == "") next
      gsub(/&amp;/, "\\&", loc)
      if (loc != "https://" host && index(loc, "https://" host "/") != 1) next
      print loc "\t" tag($0, "lastmod")
    }'
}

if [ "${1:-}" = "--snapshot" ]; then
  [ $# -eq 3 ] || { echo "usage: $0 --snapshot <host> <out-file>" >&2; exit 2; }
  fetch_sitemaps "$2" > "$work/snapshot.xml"
  if [ "$(locs < "$work/snapshot.xml" | wc -l | tr -d ' ')" -eq 0 ]; then
    echo "IndexNow: sitemap of $2 has no <loc> entries, snapshot not written" >&2
    exit 1
  fi
  cp "$work/snapshot.xml" "$3"
  echo "IndexNow: saved sitemap snapshot of $2 to $3 ($(pairs "$2" < "$3" | wc -l | tr -d ' ') URLs)"
  exit 0
fi

[ $# -eq 3 ] || { echo "usage: $0 [--dry-run] <host> <key> <old-sitemap-file> [--all]" >&2; exit 2; }
host=$1
key=$2
old=$3

fetch_sitemaps "$host" | pairs "$host" > "$work/new.tsv"

if [ "$all" -eq 1 ]; then
  cut -f1 "$work/new.tsv" | sort -u > "$work/urls.txt"
elif [ ! -s "$old" ]; then
  echo "IndexNow: no baseline sitemap at $old, so nothing is submitted (use --all to submit every URL)"
  exit 0
else
  pairs "$host" < "$old" > "$work/old.tsv"
  if [ ! -s "$work/old.tsv" ]; then
    echo "IndexNow: no baseline sitemap entries in $old, so nothing is submitted (use --all to submit every URL)"
    exit 0
  fi
  awk -F '\t' 'NR == FNR { seen[$1] = $2; has[$1] = 1; next }
    !($1 in has) || seen[$1] != $2 { print $1 }' "$work/old.tsv" "$work/new.tsv" |
    sort -u > "$work/urls.txt"
fi

total=$(wc -l < "$work/urls.txt" | tr -d ' ')
if [ "$total" -eq 0 ]; then
  echo "IndexNow: nothing to submit"
  exit 0
fi

split -l "$BATCH" "$work/urls.txt" "$work/batch."

for batch in "$work"/batch.*; do
  count=$(wc -l < "$batch" | tr -d ' ')
  awk -v host="$host" -v key="$key" '
    function esc(s) { gsub(/\\/, "\\\\", s); gsub(/"/, "\\\"", s); return s }
    BEGIN {
      printf "{\"host\":\"%s\",\"key\":\"%s\",\"keyLocation\":\"https://%s/%s.txt\",\"urlList\":[",
        esc(host), esc(key), esc(host), esc(key)
    }
    { printf "%s\"%s\"", (NR > 1 ? "," : ""), esc($0) }
    END { printf "]}" }' "$batch" > "$work/payload.json"

  if [ "$dry_run" -eq 1 ]; then
    echo "IndexNow (dry run): would submit $count URLs, payload $(wc -c < "$work/payload.json" | tr -d ' ') bytes"
    continue
  fi

  status=$(curl -sS --retry 3 --max-time 60 -o "$work/response.txt" -w '%{http_code}' \
    -H 'Content-Type: application/json; charset=utf-8' \
    --data-binary @"$work/payload.json" "$ENDPOINT")
  echo "IndexNow: HTTP $status for $count URLs"
  case "$status" in
    200|202) ;;
    *)
      cat "$work/response.txt" >&2
      echo >&2
      exit 1
      ;;
  esac
done
