#!/bin/bash
# usage: grade-one.sh <run id e.g. t1-A1>  → grading/<id>.json (+ .diff); never sees condition in judge input
set -u
SP=$(cd "$(dirname "$0")" && pwd); ID=$1; T=${ID%%-*}; D=$SP/runs/$ID; G=$SP/grading; mkdir -p $G
cd "$D" || exit 1
git add -A -N . >/dev/null 2>&1
# Judge diff: code only (docs edits would reveal the condition); no paths outside repo, no SHAs.
git diff --no-color --no-prefix -U3 HEAD -- . ':(exclude)*.md' ':(exclude).claude' ':(exclude)pnpm-lock.yaml' \
  | grep -v '^index [0-9a-f]' > "$G/$ID.diff"
git diff --stat HEAD -- '*.md' > "$G/$ID.mdstat"
# 1. pnpm check (agent's own tests + repo checks), before probes are added
pnpm check > "$G/$ID.check.log" 2>&1; CHECK=$?
# 2. hidden probes
cp "$SP/probes/$T/domain.test.ts" packages/domain/test/zz-probe.test.ts
cp "$SP/probes/$T/db.test.ts" packages/db/test/services/zz-probe.test.ts
(cd packages/domain && npx vitest run test/zz-probe.test.ts --reporter=json --outputFile="$G/$ID.probe-domain.json" >/dev/null 2>&1)
(cd packages/db && npx vitest run test/services/zz-probe.test.ts --reporter=json --outputFile="$G/$ID.probe-db.json" >/dev/null 2>&1)
rm -f packages/domain/test/zz-probe.test.ts packages/db/test/services/zz-probe.test.ts
# 3. production build
(cd apps/web && env NODE_ENV=production NEXT_DIST_DIR=.next-grade NEXT_TELEMETRY_DISABLED=1 \
  DATABASE_URL=postgres://app_user:x@127.0.0.1:1/postgres BETTER_AUTH_SECRET=grade-only-secret-0123456789abcdefghijklmnop \
  BETTER_AUTH_URL=http://localhost:1 APP_URL=http://localhost:1 MEDIA_STORE=local MEDIA_LOCAL_DIR=/tmp/kibako-grade LINK_PREVIEWS=off COVERS=off \
  npx next build > "$G/$ID.build.log" 2>&1); BUILD=$?
python3 - "$G" "$ID" $CHECK $BUILD <<'PY'
import json,sys
g,i,check,build=sys.argv[1:]
p=f=0
for k in ("domain","db"):
    try:
        d=json.load(open(f"{g}/{i}.probe-{k}.json")); p+=d["numPassedTests"]; f+=d["numTotalTests"]-d["numPassedTests"]
    except Exception: f+=1
json.dump({"id":i,"check":int(check)==0,"build":int(build)==0,"probe_pass":p,"probe_total":p+f},open(f"{g}/{i}.json","w"))
print(i,"check",int(check)==0,"build",int(build)==0,"probes",f"{p}/{p+f}")
PY
