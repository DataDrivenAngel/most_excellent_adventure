#!/usr/bin/env bash
# Fail if any new commit has an author or committer email that is not on the allowed list.
#
# New commits are the ones reachable from HEAD_SHA but not from BASE_SHA and not from
# BASELINE_SHA. BASELINE_SHA is a fixed dev-branch commit that keeps older history, which this
# check cannot fix, from failing every run. If BASE_SHA is all zeros (a push that creates a
# branch) the baseline alone sets the lower bound.
#
# The allowed list is .github/allowed-emails.txt, read from BASE_SHA so that a change cannot
# approve its own addresses. If BASE_SHA has no such file (the change that introduces it) the file
# from HEAD_SHA is used. Any addresses a change adds to the file are printed so a reviewer can
# approve addresses, not a hash. Failures name only the commit and the field, never an address.
#
# The check fails closed: a missing commit (for example a shallow checkout) or a missing list
# stops it with a nonzero exit code. It never passes by default.
#
# Modes. ENFORCE=true (the default) fails the run on any problem. ENFORCE=false is warn-only: every
# problem, including a check that could not run, becomes a ::warning annotation and the script
# exits 0. Annotation text is a fixed message or a short commit hash, never text from a commit.
#
# Inputs (environment): HEAD_SHA, BASE_SHA, BASELINE_SHA. Optional: ENFORCE.
set -euo pipefail

: "${HEAD_SHA:?}" "${BASE_SHA:?}" "${BASELINE_SHA:?}"
LIST=.github/allowed-emails.txt
ENFORCE="${ENFORCE:-true}"
ZEROS=0000000000000000000000000000000000000000

# The check could not run, or found a problem it cannot continue past: exit with code $1.
stop() {
  if [ "$ENFORCE" = true ]; then
    echo "$2" >&2
    exit "$1"
  fi
  echo "::warning title=Commit address check could not run::$2 (warn-only mode, not failing)"
  exit 0
}

# One finding about one commit. Prints only a short hash and a fixed message.
finding() {
  if [ "$ENFORCE" = true ]; then
    echo "commit $1: $2 is not on the allowed list" >&2
  else
    echo "::warning title=Commit address check::commit $1: $2 is not on the allowed list"
  fi
  bad=1
}

if [ "$BASE_SHA" = "$ZEROS" ]; then
  BASE_SHA="$BASELINE_SHA"
fi

for name in HEAD_SHA BASE_SHA BASELINE_SHA; do
  if ! git rev-parse --verify --quiet "${!name}^{commit}" >/dev/null; then
    stop 2 "$name is not a commit in this checkout. Use fetch-depth: 0."
  fi
done

normalize() { { grep -v '^[[:space:]]*#' || true; } | tr 'A-Z' 'a-z' | sed 's/[[:space:]]//g' | { grep -v '^$' || true; } | sort -u; }

head_list="$(mktemp)"
allowed="$(mktemp)"
trap 'rm -f "$head_list" "$allowed"' EXIT

if ! git show "$HEAD_SHA:$LIST" 2>/dev/null | normalize >"$head_list" || [ ! -s "$head_list" ]; then
  : >"$head_list"
fi

if git cat-file -e "$BASE_SHA:$LIST" 2>/dev/null; then
  git show "$BASE_SHA:$LIST" | normalize >"$allowed"
  added="$(comm -13 "$allowed" "$head_list" || true)"
  if [ -n "$added" ]; then
    echo "This change adds addresses to $LIST. A reviewer must approve each one:" >&2
    printf '  %s\n' $added >&2
  fi
else
  echo "Base has no $LIST. Using the list from HEAD_SHA (bootstrap)." >&2
  cp "$head_list" "$allowed"
fi

if [ ! -s "$allowed" ]; then
  stop 2 "The allowed list is empty or missing."
fi

# Write the log to a file first. A failing git log then stops the script (set -e) instead of
# looking like an empty range. Fields are split on tabs so an odd address cannot shift them.
log="$(mktemp)"
trap 'rm -f "$head_list" "$allowed" "$log"' EXIT
git log --format='%h%x09%ae%x09%ce' "$HEAD_SHA" --not "$BASE_SHA" "$BASELINE_SHA" >"$log"

bad=0
checked=0
while IFS=$'\t' read -r sha author committer; do
  [ -n "$sha" ] || continue
  checked=$((checked + 1))
  author="$(printf '%s' "$author" | tr 'A-Z' 'a-z')"
  committer="$(printf '%s' "$committer" | tr 'A-Z' 'a-z')"
  if ! grep -qxF -- "$author" "$allowed"; then finding "$sha" "author email"; fi
  if ! grep -qxF -- "$committer" "$allowed"; then finding "$sha" "committer email"; fi
done <"$log"

echo "checked $checked new commit(s)"
if [ "$bad" -ne 0 ]; then
  if [ "$ENFORCE" = true ]; then
    echo "Use the project identity for new commits. See plans/operations.md." >&2
    exit 1
  fi
  echo "::notice title=Commit address check::Warn-only mode: not failing. See plans/operations.md."
fi
