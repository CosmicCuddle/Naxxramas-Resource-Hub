#!/usr/bin/env bash
set -euo pipefail
base=c898f0f9a057f492608ad6d2d0b24cb2e8c6497b
root=$(git rev-parse --show-toplevel)
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
# A baseline-only bundle is a rehearsal, not a complete owner backup.
git -C "$root" bundle create "$tmp/baseline.bundle" refs/remotes/origin/main
git -C "$root" bundle verify "$tmp/baseline.bundle"
sha256sum "$tmp/baseline.bundle" > "$tmp/checksum"
sha256sum -c "$tmp/checksum"
git init -q "$tmp/restored"
git -C "$tmp/restored" fetch "$tmp/baseline.bundle" refs/remotes/origin/main
git -C "$tmp/restored" checkout --detach "$base"
git -C "$tmp/restored" fsck --full
test "$(git -C "$root" rev-parse "$base^{tree}")" = "$(git -C "$tmp/restored" rev-parse 'HEAD^{tree}')"
git -C "$root" ls-tree -r "$base" > "$tmp/expected"
git -C "$tmp/restored" ls-tree -r HEAD > "$tmp/actual"
cmp "$tmp/expected" "$tmp/actual"
test -z "$(git -C "$tmp/restored" status --porcelain)"
(cd "$tmp/restored" && node "$root/tools/website-revamp/audit-baseline.cjs")
echo 'Disposable baseline recovery verified; no retained owner backup created.'
