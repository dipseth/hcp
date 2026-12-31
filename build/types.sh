#!/bin/sh
# Writes this Claude Code's types to .claude-plugin/types, unless they are there.
# They can't be committed or installed: Claude Code writes them itself, and only
# from an interactive session that loads this folder. So this starts one with an
# empty home (no login, none of your settings or plugins) and stops it once they
# are written.
set -eu
cd "$(dirname "$0")/.."
root=$(pwd -P)
types=.claude-plugin/types/claude-code/index.d.ts
version=$(claude --version | cut -d' ' -f1)
is_current() { [ -f "$types" ] && [ "$(head -n 1 "$types")" = "// Written by Claude Code $version." ]; }
is_current && exit 0

home=$(mktemp -d)
session=
trap 'if [ -n "$session" ]; then kill "$session" 2>/dev/null || true; wait "$session" 2>/dev/null || true; fi; rm -rf "$home"' EXIT
printf '{"hasCompletedOnboarding":true,"theme":"dark","projects":{"%s":{"hasTrustDialogAccepted":true}}}' "$root" > "$home/.claude.json"
# A session draws only on a terminal: `script` lends it one, and is spelled differently on a Mac.
if [ "$(uname)" = Darwin ]; then
  env -i HOME="$home" TERM=xterm-256color PATH="$PATH" script -q /dev/null claude --plugin-dir "$root" < /dev/null > /dev/null 2>&1 &
else
  env -i HOME="$home" TERM=xterm-256color PATH="$PATH" SHELL=/bin/sh script -qec "claude --plugin-dir '$root'" /dev/null < /dev/null > /dev/null 2>&1 &
fi
session=$!
tries=0
until is_current && [ -f .claude-plugin/types/tsconfig.json ]; do
  tries=$((tries + 1))
  if [ "$tries" -gt 120 ]; then
    echo "Claude Code $version wrote no types in a minute. Open this folder once with: claude --plugin-dir $root" >&2
    exit 1
  fi
  sleep 0.5
done
# The files beside the first one land just after it.
sleep 1
echo "types: Claude Code $version"
