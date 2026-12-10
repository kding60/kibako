#!/bin/bash
# usage: run-one.sh <task t1|t2> <cond A|B|C> <rep 1..3>
set -u
SP=$(cd "$(dirname "$0")" && pwd); T=$1; C=$2; R=$3; ID=$T-$C$R; D=$SP/runs/$ID
rm -rf "$D"; cp -R "$SP/base-$C" "$D"; cd "$D"
git init -q && git add -A && git -c user.name=eval -c user.email=eval@example.invalid commit -qm snapshot
pnpm install --offline --frozen-lockfile >/dev/null 2>&1 || { echo "install failed $ID"; exit 1; }
start=$(date +%s)
claude -p "$(cat "$SP/tasks/$T.md")" --model claude-opus-5-5 --output-format stream-json --verbose \
  --strict-mcp-config --setting-sources project,local --no-session-persistence --permission-mode acceptEdits \
  --allowedTools Read Edit Write Glob Grep Skill TodoWrite "Bash(pnpm:*)" "Bash(npx vitest:*)" "Bash(npx tsc:*)" "Bash(npx biome:*)" \
    "Bash(git status:*)" "Bash(git diff:*)" "Bash(git log:*)" "Bash(ls:*)" "Bash(cat:*)" "Bash(grep:*)" "Bash(rg:*)" \
    "Bash(find:*)" "Bash(sed -n:*)" "Bash(head:*)" "Bash(tail:*)" "Bash(wc:*)" \
  --disallowedTools Task Agent Workflow WebFetch WebSearch "Bash(git push:*)" "Bash(gh:*)" "Bash(git commit:*)" \
  > "$SP/runs/$ID.jsonl" 2> "$SP/runs/$ID.err"
echo "$ID exit=$? secs=$(( $(date +%s) - start ))"
