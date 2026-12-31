#!/bin/sh
# Everything that must hold before a change lands, side by side. CI runs this too.
#   sh build/check.sh
set -u
cd "$(dirname "$0")/.."
[ -d chat/node_modules ] || npm ci --prefix chat --no-audit --no-fund || exit 1
sh build/types.sh || exit 1
tsc=chat/node_modules/.bin/tsc
logs=$(mktemp -d)
trap 'rm -rf "$logs"' EXIT

# The card's page is built from chat/view and committed: a build that changes it means it was stale.
chat() {
  cp chat/src/view.generated.ts "$logs/was"
  npm test --prefix chat || return 1
  cmp -s chat/src/view.generated.ts "$logs/was" || { echo 'chat/src/view.generated.ts was out of date. It is rebuilt now: commit it.'; return 1; }
}
check() {
  name=$1
  shift
  { "$@" > "$logs/$name.log" 2>&1 && touch "$logs/$name.ok"; } &
}
check types "$tsc" -p .
check chat-types "$tsc" -p chat
check manifest claude plugin validate .
check tests claude plugin test .
check chat chat
wait

failed=0
for name in types chat-types manifest tests chat; do
  if [ -f "$logs/$name.ok" ]; then
    echo "ok    $name"
  else
    failed=1
    echo "FAIL  $name"
    # A passing test is a line too: only the rest says what went wrong.
    grep -v '^(pass)' "$logs/$name.log" | sed 's/^/      /'
  fi
done
exit $failed
